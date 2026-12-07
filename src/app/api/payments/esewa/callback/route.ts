import { NextResponse, type NextRequest } from "next/server";
import {
  getGatewayTransactionByUuid,
  updateGatewayTransaction,
} from "@/lib/finance/store";
import {
  recordAndVerifyGatewaySettlement,
  verifyEsewaCallbackPayload,
  verifyEsewaTransactionStatus,
} from "@/lib/payments/esewa";
import type { Json } from "@/types/database";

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

function extractEsewaDataParam(request: NextRequest): string | null {
  const direct = request.nextUrl.searchParams.get("data");
  if (direct) return direct;

  // Defensive parse if eSewa concatenated `?data=...` onto a URL that already had `?`
  const rawSearch = request.nextUrl.search;
  const marker = "?data=";
  const idx = rawSearch.indexOf(marker, 1);
  if (idx !== -1) {
    const tail = rawSearch.slice(idx + marker.length);
    const ampIdx = tail.indexOf("&");
    return decodeURIComponent(ampIdx === -1 ? tail : tail.slice(0, ampIdx));
  }
  return null;
}

export async function GET(request: NextRequest) {
  const origin = request.nextUrl.origin;
  const searchParams = request.nextUrl.searchParams;
  const encodedData = extractEsewaDataParam(request);
  const isFailureFlag = searchParams.get("failed") === "1";
  const txQueryParam = searchParams.get("tx")?.split("?")[0]?.trim() || null;

  if (!encodedData) {
    const existingTx = txQueryParam
      ? await getGatewayTransactionByUuid(txQueryParam)
      : null;
    const targetPath =
      existingTx?.purpose === "POS_SALE" ? "/pos" : "/settlements";

    if (existingTx?.status === "COMPLETED") {
      return NextResponse.redirect(
        buildRedirectUrl(origin, targetPath, {
          payment: "success",
          provider: "esewa",
          tx: existingTx.transaction_uuid,
        })
      );
    }

    if (existingTx && existingTx.status === "INITIATED") {
      await updateGatewayTransaction(existingTx.transaction_uuid, {
        status: "FAILED",
        raw_response: {
          ...((existingTx.raw_response as Record<string, unknown>) ?? {}),
          failureRedirect: true,
          failedAt: new Date().toISOString(),
        } as Json,
      });
    }

    return NextResponse.redirect(
      buildRedirectUrl(origin, targetPath, {
        payment: isFailureFlag ? "cancelled" : "failed",
        provider: "esewa",
        tx: existingTx?.transaction_uuid ?? txQueryParam,
        reason: isFailureFlag ? "user_cancelled_or_failed" : "missing_data",
      })
    );
  }

  const verification = verifyEsewaCallbackPayload(encodedData);
  const txUuid = verification.transactionUuid ?? txQueryParam;

  if (!txUuid) {
    return NextResponse.redirect(
      buildRedirectUrl(origin, "/settlements", {
        payment: "failed",
        provider: "esewa",
        reason: verification.error ?? "missing_transaction_uuid",
      })
    );
  }

  const existingTx = await getGatewayTransactionByUuid(txUuid);
  if (!existingTx) {
    return NextResponse.redirect(
      buildRedirectUrl(origin, "/settlements", {
        payment: "failed",
        provider: "esewa",
        tx: txUuid,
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
        provider: "esewa",
        tx: existingTx.transaction_uuid,
      })
    );
  }

  if (!verification.valid) {
    if (existingTx.status === "INITIATED") {
      await updateGatewayTransaction(existingTx.transaction_uuid, {
        status: "FAILED",
        raw_response: {
          ...((existingTx.raw_response as Record<string, unknown>) ?? {}),
          callbackPayload: verification.rawPayload,
          error: verification.error ?? "Callback verification failed",
        } as Json,
      });
    }

    return NextResponse.redirect(
      buildRedirectUrl(origin, targetPath, {
        payment: "failed",
        provider: "esewa",
        tx: existingTx.transaction_uuid,
        reason: verification.error ?? "signature_invalid",
      })
    );
  }

  if (
    verification.totalAmount === null ||
    Math.abs(verification.totalAmount - existingTx.amount) > 0.01
  ) {
    await updateGatewayTransaction(existingTx.transaction_uuid, {
      status: "FAILED",
      raw_response: {
        ...((existingTx.raw_response as Record<string, unknown>) ?? {}),
        callbackPayload: verification.rawPayload,
        error: `Amount mismatch: expected ${existingTx.amount}, got ${verification.totalAmount}`,
      } as Json,
    });

    return NextResponse.redirect(
      buildRedirectUrl(origin, targetPath, {
        payment: "failed",
        provider: "esewa",
        tx: existingTx.transaction_uuid,
        reason: "amount_mismatch",
      })
    );
  }

  const rawMeta = (existingTx.raw_response as Record<string, unknown>) ?? {};
  const statusTotalAmount =
    typeof rawMeta.formattedAmount === "string" && rawMeta.formattedAmount
      ? rawMeta.formattedAmount
      : existingTx.amount;

  const statusCheck = await verifyEsewaTransactionStatus({
    totalAmount: statusTotalAmount,
    transactionUuid: existingTx.transaction_uuid,
    productCode: verification.productCode ?? undefined,
  });

  if (
    !statusCheck.verified ||
    (statusCheck.totalAmount !== null &&
      Math.abs(statusCheck.totalAmount - existingTx.amount) > 0.01)
  ) {
    await updateGatewayTransaction(existingTx.transaction_uuid, {
      status: "FAILED",
      raw_response: {
        ...((existingTx.raw_response as Record<string, unknown>) ?? {}),
        callbackPayload: verification.rawPayload,
        statusCheck: statusCheck.raw,
        error: statusCheck.error ?? "Server status verification failed",
      } as Json,
    });

    return NextResponse.redirect(
      buildRedirectUrl(origin, targetPath, {
        payment: "failed",
        provider: "esewa",
        tx: existingTx.transaction_uuid,
        reason: statusCheck.error ?? "status_verification_failed",
      })
    );
  }

  const gatewayRefId =
    statusCheck.refId ||
    verification.transactionCode ||
    existingTx.transaction_uuid;

  let settlementResult: Record<string, unknown> | null = null;
  if (existingTx.purpose === "SETTLEMENT_COLLECTION") {
    const settled = await recordAndVerifyGatewaySettlement({
      idempotencyKey: `ESEWA-${existingTx.transaction_uuid}`,
      payerOrgId: existingTx.org_id,
      receiverOrgId: existingTx.counterparty_org_id,
      amount: existingTx.amount,
      paymentMethod: "ESEWA_KHALTI",
      referenceNumber: gatewayRefId,
      bankName: "eSewa ePay v2",
      notes: `Verified eSewa payment (${existingTx.transaction_uuid}, ref ${gatewayRefId})`,
      autoVerify: true,
    });

    settlementResult = settled;
    if (!settled.ok) {
      await updateGatewayTransaction(existingTx.transaction_uuid, {
        gateway_ref_id: gatewayRefId,
        raw_response: {
          ...((existingTx.raw_response as Record<string, unknown>) ?? {}),
          callbackPayload: verification.rawPayload,
          statusCheck: statusCheck.raw,
          settlementError: settled.error ?? "Settlement ledger posting failed",
        } as Json,
      });

      return NextResponse.redirect(
        buildRedirectUrl(origin, targetPath, {
          payment: "failed",
          provider: "esewa",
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
      callbackPayload: verification.rawPayload,
      statusCheck: statusCheck.raw,
      settlement: settlementResult,
      completedAt: new Date().toISOString(),
    } as Json,
  });

  return NextResponse.redirect(
    buildRedirectUrl(origin, targetPath, {
      payment: "success",
      provider: "esewa",
      tx: existingTx.transaction_uuid,
    })
  );
}
