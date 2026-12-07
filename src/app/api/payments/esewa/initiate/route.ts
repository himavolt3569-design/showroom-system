import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getCurrentErpSession } from "@/lib/auth/session";
import { normalizeTenantIdempotencyKey } from "@/lib/auth/tenant";
import {
  createGatewayTransactionIdempotent,
  getGatewayTransactionByIdempotencyKey,
} from "@/lib/finance/store";
import {
  authorizeGatewayOrgAccess,
  formatEsewaAmount,
  getEsewaConfig,
  resolveSafeAppOrigin,
  signEsewaPayload,
} from "@/lib/payments/esewa";

const initiateEsewaSchema = z.object({
  idempotencyKey: z.string().trim().min(4).max(160).optional().nullable(),
  amount: z.coerce
    .number()
    .finite()
    .positive("Payment amount must be greater than zero."),
  purpose: z.enum(["POS_SALE", "SETTLEMENT_COLLECTION"]),
  orgId: z.string().uuid("Valid organization ID is required."),
  counterpartyOrgId: z.string().uuid().optional().nullable(),
  referenceId: z.string().trim().max(100).optional().nullable(),
  invoiceNumber: z.string().trim().max(64).optional().nullable(),
  productName: z.string().trim().max(120).optional().nullable(),
  originUrl: z.string().trim().optional().nullable(),
});

export async function POST(request: NextRequest) {
  try {
    const session = await getCurrentErpSession();
    if (!session) {
      return NextResponse.json(
        { ok: false, error: "Authentication required." },
        { status: 401 }
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = initiateEsewaSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          ok: false,
          error:
            parsed.error.issues[0]?.message ?? "Invalid eSewa payment payload.",
        },
        { status: 400 }
      );
    }

    // Authorize org & counterparty BEFORE checking gateway config so cross-tenant probes get 403
    const access = await authorizeGatewayOrgAccess({
      session,
      orgId: parsed.data.orgId,
      counterpartyOrgId: parsed.data.counterpartyOrgId,
      purpose: parsed.data.purpose,
    });
    if (!access.ok) {
      return NextResponse.json(
        { ok: false, error: access.error },
        { status: access.status }
      );
    }

    const esewaConfig = getEsewaConfig();
    if (
      !esewaConfig.configured ||
      !esewaConfig.productCode ||
      !esewaConfig.secretKey
    ) {
      return NextResponse.json(
        {
          ok: false,
          configured: false,
          error:
            "eSewa ePay v2 gateway is not configured on the server. Configure ESEWA_MERCHANT_CODE and ESEWA_SECRET_KEY (and optional ESEWA_ENV=sandbox|production), or use Dynamic Merchant QR.",
        },
        { status: 400 }
      );
    }

    const appOrigin = resolveSafeAppOrigin(
      request.nextUrl.origin,
      parsed.data.originUrl
    );
    const rawIdemHeader = request.headers.get("Idempotency-Key");
    const idem = normalizeTenantIdempotencyKey(
      access.org.id,
      parsed.data.idempotencyKey || rawIdemHeader,
      "ESEWA"
    );

    if (idem.wasProvided) {
      const existing = await getGatewayTransactionByIdempotencyKey(
        access.org.id,
        idem.key
      );
      if (existing && existing.provider === "ESEWA" && existing.status === "INITIATED") {
        const existingAmountStr = formatEsewaAmount(existing.amount);
        const signature = signEsewaPayload({
          totalAmount: existingAmountStr,
          transactionUuid: existing.transaction_uuid,
          productCode: esewaConfig.productCode,
        });
        return NextResponse.json({
          ok: true,
          idempotentReplay: true,
          env: esewaConfig.env,
          formUrl: esewaConfig.formUrl,
          transactionUuid: existing.transaction_uuid,
          fields: {
            amount: existingAmountStr,
            tax_amount: "0",
            total_amount: existingAmountStr,
            transaction_uuid: existing.transaction_uuid,
            product_code: esewaConfig.productCode,
            product_service_charge: "0",
            product_delivery_charge: "0",
            success_url: `${appOrigin}/api/payments/esewa/callback`,
            failure_url: `${appOrigin}/api/payments/esewa/callback?failed=1&tx=${encodeURIComponent(existing.transaction_uuid)}`,
            signed_field_names: "total_amount,transaction_uuid,product_code",
            signature,
          },
        });
      }
    }

    const totalAmountStr = formatEsewaAmount(parsed.data.amount);
    const transactionUuid = `SRA-${Date.now()}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;

    const { row: createdTx, idempotentReplay } =
      await createGatewayTransactionIdempotent({
        provider: "ESEWA",
        purpose: parsed.data.purpose,
        org_id: access.org.id,
        counterparty_org_id: access.counterpartyOrgId,
        reference_id:
          parsed.data.referenceId || parsed.data.invoiceNumber || null,
        idempotency_key: idem.key,
        transaction_uuid: transactionUuid,
        amount: Number(totalAmountStr),
        status: "INITIATED",
        raw_response: {
          env: esewaConfig.env,
          productCode: esewaConfig.productCode,
          formattedAmount: totalAmountStr,
          invoiceNumber: parsed.data.invoiceNumber ?? null,
          productName: parsed.data.productName ?? null,
        },
        initiated_by: session.user.id,
      });

    const finalUuid = createdTx.transaction_uuid;
    const finalAmountStr = formatEsewaAmount(createdTx.amount);
    const signature = signEsewaPayload({
      totalAmount: finalAmountStr,
      transactionUuid: finalUuid,
      productCode: esewaConfig.productCode,
    });
    const successUrl = `${appOrigin}/api/payments/esewa/callback`;
    const failureUrl = `${appOrigin}/api/payments/esewa/callback?failed=1&tx=${encodeURIComponent(finalUuid)}`;

    return NextResponse.json({
      ok: true,
      idempotentReplay,
      env: esewaConfig.env,
      formUrl: esewaConfig.formUrl,
      transactionUuid: finalUuid,
      fields: {
        amount: finalAmountStr,
        tax_amount: "0",
        total_amount: finalAmountStr,
        transaction_uuid: finalUuid,
        product_code: esewaConfig.productCode,
        product_service_charge: "0",
        product_delivery_charge: "0",
        success_url: successUrl,
        failure_url: failureUrl,
        signed_field_names: "total_amount,transaction_uuid,product_code",
        signature,
      },
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : "Failed to initiate eSewa payment.",
      },
      { status: 500 }
    );
  }
}
