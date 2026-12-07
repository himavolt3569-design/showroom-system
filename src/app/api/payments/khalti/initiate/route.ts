import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getCurrentErpSession } from "@/lib/auth/session";
import { normalizeTenantIdempotencyKey } from "@/lib/auth/tenant";
import {
  createGatewayTransactionIdempotent,
  getGatewayTransactionByIdempotencyKey,
  updateGatewayTransaction,
} from "@/lib/finance/store";
import {
  authorizeGatewayOrgAccess,
  resolveSafeAppOrigin,
} from "@/lib/payments/esewa";
import { getKhaltiConfig, initiateKhaltiPayment } from "@/lib/payments/khalti";
import type { Json } from "@/types/database";

const initiateKhaltiSchema = z.object({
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
  customerInfo: z
    .object({
      name: z.string().trim().optional(),
      email: z.string().trim().optional(),
      phone: z.string().trim().optional(),
    })
    .optional(),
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
    const parsed = initiateKhaltiSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          ok: false,
          error:
            parsed.error.issues[0]?.message ?? "Invalid Khalti payment payload.",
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

    const khaltiConfig = getKhaltiConfig();
    if (!khaltiConfig.configured || !khaltiConfig.secretKey) {
      return NextResponse.json(
        {
          ok: false,
          configured: false,
          error:
            "Khalti ePayment v2 gateway is not configured on the server. Configure KHALTI_SECRET_KEY (and optional KHALTI_ENV=sandbox|production), or use Dynamic Merchant QR.",
        },
        { status: 400 }
      );
    }

    const amountNpr = Number(parsed.data.amount.toFixed(2));
    const amountPaisa = Math.round(amountNpr * 100);
    if (amountPaisa < 1000) {
      return NextResponse.json(
        {
          ok: false,
          error: "Khalti ePayment requires a minimum amount of Rs. 10.00 (1000 paisa).",
        },
        { status: 400 }
      );
    }

    const rawIdemHeader = request.headers.get("Idempotency-Key");
    const idem = normalizeTenantIdempotencyKey(
      access.org.id,
      parsed.data.idempotencyKey || rawIdemHeader,
      "KHALTI"
    );

    if (idem.wasProvided) {
      const existing = await getGatewayTransactionByIdempotencyKey(
        access.org.id,
        idem.key
      );
      if (existing && existing.provider === "KHALTI" && existing.status === "INITIATED") {
        const rawResp = (existing.raw_response as Record<string, unknown>) ?? {};
        const paymentUrl =
          typeof rawResp.paymentUrl === "string" ? rawResp.paymentUrl : null;
        if (paymentUrl) {
          return NextResponse.json({
            ok: true,
            idempotentReplay: true,
            env: khaltiConfig.env,
            paymentUrl,
            pidx: existing.gateway_ref_id,
            transactionUuid: existing.transaction_uuid,
          });
        }
      }
    }

    const transactionUuid = `KHL-${Date.now()}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const appOrigin = resolveSafeAppOrigin(
      request.nextUrl.origin,
      parsed.data.originUrl
    );
    const returnUrl = `${appOrigin}/api/payments/khalti/callback`;

    const orderName =
      parsed.data.productName?.trim() ||
      (parsed.data.purpose === "SETTLEMENT_COLLECTION"
        ? `Settlement ${access.org.code}`
        : `POS Sale ${parsed.data.invoiceNumber || transactionUuid}`);

    const { row: createdTx, idempotentReplay } =
      await createGatewayTransactionIdempotent({
        provider: "KHALTI",
        purpose: parsed.data.purpose,
        org_id: access.org.id,
        counterparty_org_id: access.counterpartyOrgId,
        reference_id:
          parsed.data.referenceId || parsed.data.invoiceNumber || null,
        idempotency_key: idem.key,
        transaction_uuid: transactionUuid,
        amount: amountNpr,
        status: "INITIATED",
        raw_response: {
          env: khaltiConfig.env,
          orderName,
          invoiceNumber: parsed.data.invoiceNumber ?? null,
        },
        initiated_by: session.user.id,
      });

    if (idempotentReplay) {
      const rawResp = (createdTx.raw_response as Record<string, unknown>) ?? {};
      const existingUrl =
        typeof rawResp.paymentUrl === "string" ? rawResp.paymentUrl : null;
      if (existingUrl) {
        return NextResponse.json({
          ok: true,
          idempotentReplay: true,
          env: khaltiConfig.env,
          paymentUrl: existingUrl,
          pidx: createdTx.gateway_ref_id,
          transactionUuid: createdTx.transaction_uuid,
        });
      }
    }

    const initiated = await initiateKhaltiPayment({
      returnUrl,
      websiteUrl: appOrigin,
      amountPaisa,
      purchaseOrderId: createdTx.transaction_uuid,
      purchaseOrderName: orderName,
      customerInfo: parsed.data.customerInfo ?? {
        name: access.org.contact_person || session.profile.full_name,
        email: session.profile.email || undefined,
        phone: access.org.phone || undefined,
      },
    });

    if (!initiated.ok) {
      await updateGatewayTransaction(createdTx.transaction_uuid, {
        status: "FAILED",
        raw_response: {
          env: khaltiConfig.env,
          error: initiated.error,
          apiResponse: (initiated.raw ?? null) as Json,
        } as Json,
      });

      return NextResponse.json(
        { ok: false, error: initiated.error },
        { status: initiated.statusCode && initiated.statusCode >= 400 ? 400 : 502 }
      );
    }

    await updateGatewayTransaction(createdTx.transaction_uuid, {
      gateway_ref_id: initiated.pidx,
      raw_response: {
        env: khaltiConfig.env,
        pidx: initiated.pidx,
        paymentUrl: initiated.paymentUrl,
        expiresAt: initiated.expiresAt,
        apiResponse: (initiated.raw ?? null) as Json,
      } as Json,
    });

    return NextResponse.json({
      ok: true,
      idempotentReplay: false,
      env: khaltiConfig.env,
      paymentUrl: initiated.paymentUrl,
      pidx: initiated.pidx,
      transactionUuid: createdTx.transaction_uuid,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : "Failed to initiate Khalti payment.",
      },
      { status: 500 }
    );
  }
}
