import { NextResponse, type NextRequest } from "next/server";
import {
  getGatewayTransactionByUuid,
  listGatewayTransactions,
  updateGatewayTransaction,
} from "@/lib/finance/store";
import { recordAndVerifyGatewaySettlement } from "@/lib/payments/esewa";
import { lookupKhaltiPayment } from "@/lib/payments/khalti";
import type { Json, PaymentGatewayTransactionRow } from "@/types/database";

function buildRedirectUrl(
  origin: string,
  basePath: "/pos" | "/settlements",
  params: Record<string, string | null | undefined>
): URL {
  const url = new URL(basePath, origin);
  for (const [key, val] of Object.entries(params)) {
    if (val) {
      url.searchParams.set(key, val);
    }
  }
  return url;
}

async function resolveTransactionFromCallback(
  purchaseOrderId: string | null,
  pidx: string | null
): Promise<PaymentGatewayTransactionRow | null> {
  if (purchaseOrderId) {
    const byUuid = await getGatewayTransactionByUuid(purchaseOrderId);
    if (byUuid) return byUuid;
  }
  if (pidx) {
    const recent = await listGatewayTransactions();
    return recent.find((t) => t.gateway_ref_id === pidx) ?? null;
  }
  return null;
}

export async function GET(request: NextRequest) {
  const origin = request.nextUrl.origin;
  const searchParams = request.nextUrl.searchParams;

  const pidx = searchParams.get("pidx")?.trim() || null;
  const purchaseOrderId =
    searchParams.get("purchase_order_id")?.trim() || null;
  const statusHint = searchParams.get("status")?.trim() || null;

  const existingTx = await resolveTransactionFromCallback(
    purchaseOrderId,
    pidx
  );

  if (!existingTx) {
    return NextResponse.redirect(
      buildRedirectUrl(origin, "/settlements", {
        payment: "failed",
        provider: "khalti",
        tx: purchaseOrderId ?? undefined,
        reason: "transaction_not_found",
      })
    );
  }

  const targetPath =
    existingTx.purpose === "POS_SALE" ? "/pos" : "/settlements";

  if (existingTx.status === "COMPLETED") {
    return NextResponse.redirect(
      buildRedirectUrl(origin, targetPath, {
        payment: "success",
        provider: "khalti",
        tx: existingTx.transaction_uuid,
      })
    );
  }

  const effectivePidx = pidx || existingTx.gateway_ref_id;
  if (!effectivePidx) {
    if (existingTx.status === "INITIATED") {
      await updateGatewayTransaction(existingTx.transaction_uuid, {
        status: "FAILED",
        raw_response: {
          ...((existingTx.raw_response as Record<string, unknown>) ?? {}),
          error: "Missing Khalti pidx in callback.",
        } as Json,
      });
    }
    return NextResponse.redirect(
      buildRedirectUrl(origin, targetPath, {
        payment: "failed",
        provider: "khalti",
        tx: existingTx.transaction_uuid,
        reason: "missing_pidx",
      })
    );
  }

  if (
    existingTx.gateway_ref_id &&
    pidx &&
    existingTx.gateway_ref_id !== pidx
  ) {
    await updateGatewayTransaction(existingTx.transaction_uuid, {
      status: "FAILED",
      raw_response: {
        ...((existingTx.raw_response as Record<string, unknown>) ?? {}),
        error: "Khalti pidx mismatch against stored transaction.",
      } as Json,
    });
    return NextResponse.redirect(
      buildRedirectUrl(origin, targetPath, {
        payment: "failed",
        provider: "khalti",
        tx: existingTx.transaction_uuid,
        reason: "pidx_mismatch",
      })
    );
  }

  const lookup = await lookupKhaltiPayment(effectivePidx);
  const expectedPaisa = Math.round(existingTx.amount * 100);
  const amountMatches =
    lookup.totalAmountPaisa !== null &&
    Math.abs(lookup.totalAmountPaisa - expectedPaisa) <= 1;

  if (!lookup.verified || !amountMatches) {
    const isUserCancelled =
      lookup.status.toLowerCase().includes("cancel") ||
      (statusHint ?? "").toLowerCase().includes("cancel");

    if (existingTx.status === "INITIATED") {
      await updateGatewayTransaction(existingTx.transaction_uuid, {
        status: isUserCancelled ? "CANCELLED" : "FAILED",
        raw_response: {
          ...((existingTx.raw_response as Record<string, unknown>) ?? {}),
          lookup: (lookup.raw ?? null) as Json,
          error: !amountMatches
            ? `Amount mismatch: expected ${expectedPaisa} paisa, got ${lookup.totalAmountPaisa}`
            : lookup.error ?? "Khalti verification failed",
        } as Json,
      });
    }

    return NextResponse.redirect(
      buildRedirectUrl(origin, targetPath, {
        payment: isUserCancelled ? "cancelled" : "failed",
        provider: "khalti",
        tx: existingTx.transaction_uuid,
        reason: !amountMatches
          ? "amount_mismatch"
          : lookup.error ?? "verification_failed",
      })
    );
  }

  const gatewayRefId = lookup.transactionId || effectivePidx;

  let settlementResult: Record<string, unknown> | null = null;
  if (existingTx.purpose === "SETTLEMENT_COLLECTION") {
    const settled = await recordAndVerifyGatewaySettlement({
      idempotencyKey: `KHALTI-${existingTx.transaction_uuid}`,
      payerOrgId: existingTx.org_id,
      receiverOrgId: existingTx.counterparty_org_id,
      amount: existingTx.amount,
      paymentMethod: "ESEWA_KHALTI",
      referenceNumber: gatewayRefId,
      bankName: "Khalti ePayment v2",
      notes: `Verified Khalti payment (${existingTx.transaction_uuid}, pidx ${effectivePidx}, txn ${gatewayRefId})`,
      autoVerify: true,
    });

    settlementResult = settled;
    if (!settled.ok) {
      await updateGatewayTransaction(existingTx.transaction_uuid, {
        gateway_ref_id: gatewayRefId,
        raw_response: {
          ...((existingTx.raw_response as Record<string, unknown>) ?? {}),
          lookup: (lookup.raw ?? null) as Json,
          settlementError: settled.error ?? "Settlement ledger posting failed",
        } as Json,
      });

      return NextResponse.redirect(
        buildRedirectUrl(origin, targetPath, {
          payment: "failed",
          provider: "khalti",
          tx: existingTx.transaction_uuid,
          reason: settled.error ?? "settlement_posting_failed",
        })
      );
    }
  }

  await updateGatewayTransaction(existingTx.transaction_uuid, {
    gateway_ref_id: gatewayRefId,
    status: "COMPLETED",
    raw_response: {
      ...((existingTx.raw_response as Record<string, unknown>) ?? {}),
      pidx: effectivePidx,
      lookup: (lookup.raw ?? null) as Json,
      settlement: settlementResult,
      completedAt: new Date().toISOString(),
    } as Json,
  });

  return NextResponse.redirect(
    buildRedirectUrl(origin, targetPath, {
      payment: "success",
      provider: "khalti",
      tx: existingTx.transaction_uuid,
    })
  );
}
