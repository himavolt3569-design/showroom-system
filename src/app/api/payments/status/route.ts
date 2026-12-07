import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getCurrentErpSession } from "@/lib/auth/session";
import { normalizeTenantIdempotencyKey } from "@/lib/auth/tenant";
import {
  createGatewayTransactionIdempotent,
  getGatewayTransactionByIdempotencyKey,
  getGatewayTransactionByUuid,
  getShopPaymentProfile,
  listGatewayTransactions,
  updateGatewayTransaction,
} from "@/lib/finance/store";
import {
  authorizeGatewayOrgAccess,
  getEsewaConfig,
  getScopedGatewayOrgIds,
  recordAndVerifyGatewaySettlement,
} from "@/lib/payments/esewa";
import { getKhaltiConfig } from "@/lib/payments/khalti";
import {
  buildMerchantPaymentQrPayload,
  generatePaymentQrDataUrl,
  type MerchantQrRail,
} from "@/lib/payments/qr";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { Json, PaymentMethod, ShopPaymentProfileRow } from "@/types/database";

const createDynamicQrSchema = z.object({
  idempotencyKey: z.string().trim().min(4).max(160).optional().nullable(),
  amount: z.coerce
    .number()
    .finite()
    .positive("Payment amount must be greater than zero."),
  purpose: z.enum(["POS_SALE", "SETTLEMENT_COLLECTION"]),
  orgId: z.string().uuid("Valid organization ID is required."),
  counterpartyOrgId: z.string().uuid().optional().nullable(),
  merchantProfileOrgId: z.string().uuid().optional().nullable(),
  providerRail: z
    .enum([
      "FONEPAY",
      "NEPALPAY",
      "ESEWA",
      "KHALTI",
      "BANK_TRANSFER",
      "DYNAMIC_QR",
    ])
    .optional(),
  referenceId: z.string().trim().max(100).optional().nullable(),
  invoiceNumber: z.string().trim().max(64).optional().nullable(),
  note: z.string().trim().max(120).optional().nullable(),
});

const patchDynamicQrSchema = z.object({
  transactionUuid: z.string().trim().min(4, "transactionUuid is required."),
  status: z.enum(["COMPLETED", "CANCELLED", "FAILED"]),
  gatewayRefId: z.string().trim().max(100).optional().nullable(),
  notes: z.string().trim().max(240).optional().nullable(),
});

function selectQrRailAndAccount(
  profile: ShopPaymentProfileRow | null,
  requestedRail?: MerchantQrRail
): {
  rail: MerchantQrRail | null;
  accountId: string | null;
  missingSpecificRail: boolean;
} {
  if (!profile) {
    return { rail: null, accountId: null, missingSpecificRail: Boolean(requestedRail) };
  }

  const fonepay = profile.fonepay_merchant_id?.trim() || null;
  const esewa = profile.esewa_id?.trim() || null;
  const khalti = profile.khalti_id?.trim() || null;
  const bankAcc = profile.bank_account_number?.trim() || null;

  if (requestedRail === "ESEWA") {
    return esewa
      ? { rail: "ESEWA", accountId: esewa, missingSpecificRail: false }
      : { rail: null, accountId: null, missingSpecificRail: true };
  }
  if (requestedRail === "KHALTI") {
    return khalti
      ? { rail: "KHALTI", accountId: khalti, missingSpecificRail: false }
      : { rail: null, accountId: null, missingSpecificRail: true };
  }
  if (requestedRail === "BANK_TRANSFER") {
    return bankAcc
      ? { rail: "BANK_TRANSFER", accountId: bankAcc, missingSpecificRail: false }
      : { rail: null, accountId: null, missingSpecificRail: true };
  }
  if (requestedRail === "FONEPAY" || requestedRail === "NEPALPAY") {
    return fonepay
      ? { rail: requestedRail, accountId: fonepay, missingSpecificRail: false }
      : { rail: null, accountId: null, missingSpecificRail: true };
  }

  if (fonepay) return { rail: "FONEPAY", accountId: fonepay, missingSpecificRail: false };
  if (esewa) return { rail: "ESEWA", accountId: esewa, missingSpecificRail: false };
  if (khalti) return { rail: "KHALTI", accountId: khalti, missingSpecificRail: false };
  if (bankAcc) return { rail: "BANK_TRANSFER", accountId: bankAcc, missingSpecificRail: false };

  return { rail: null, accountId: null, missingSpecificRail: false };
}

export async function GET(request: NextRequest) {
  const esewa = getEsewaConfig();
  const khalti = getKhaltiConfig();
  const session = await getCurrentErpSession().catch(() => null);

  if (!session) {
    return NextResponse.json({
      ok: true,
      authenticated: false,
      esewaConfigured: esewa.configured,
      khaltiConfigured: khalti.configured,
      dynamicQrAvailable: true,
      esewaEnv: esewa.env,
      khaltiEnv: khalti.env,
      transactions: [],
    });
  }

  const scopedOrgIds = await getScopedGatewayOrgIds(session);
  const requestedOrgId = request.nextUrl.searchParams.get("orgId")?.trim();

  let filterOrgIds = scopedOrgIds;
  let paymentProfile: ShopPaymentProfileRow | null | undefined = undefined;

  if (requestedOrgId) {
    const inScope = !scopedOrgIds || scopedOrgIds.includes(requestedOrgId);
    if (!inScope) {
      return NextResponse.json(
        { ok: false, error: "Forbidden for requested organization." },
        { status: 403 }
      );
    }
    filterOrgIds = [requestedOrgId];
    paymentProfile = await getShopPaymentProfile(requestedOrgId);
  }

  const transactions = await listGatewayTransactions(filterOrgIds);

  return NextResponse.json({
    ok: true,
    authenticated: true,
    esewaConfigured: esewa.configured,
    khaltiConfigured: khalti.configured,
    dynamicQrAvailable: true,
    esewaEnv: esewa.env,
    khaltiEnv: khalti.env,
    transactions,
    ...(paymentProfile !== undefined ? { paymentProfile } : {}),
  });
}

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
    const parsed = createDynamicQrSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          ok: false,
          error:
            parsed.error.issues[0]?.message ?? "Invalid Dynamic QR payload.",
        },
        { status: 400 }
      );
    }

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

    const expectedReceiverOrgId =
      parsed.data.purpose === "SETTLEMENT_COLLECTION"
        ? (access.counterpartyOrgId ?? access.org.id)
        : access.org.id;

    const isGlobalAdmin =
      session.role === "SUPER_ADMIN" || session.role === "SHOWROOM_ADMIN";
    const requestedProfileOrgId =
      parsed.data.merchantProfileOrgId?.trim() || null;

    if (
      requestedProfileOrgId &&
      requestedProfileOrgId !== expectedReceiverOrgId &&
      !isGlobalAdmin
    ) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Forbidden: you cannot access another organization's merchant payment profile.",
        },
        { status: 403 }
      );
    }

    const receiverOrgId =
      isGlobalAdmin && requestedProfileOrgId
        ? requestedProfileOrgId
        : expectedReceiverOrgId;

    const rawIdemHeader = request.headers.get("Idempotency-Key");
    const idem = normalizeTenantIdempotencyKey(
      access.org.id,
      parsed.data.idempotencyKey || rawIdemHeader,
      "DQR"
    );

    if (idem.wasProvided) {
      const existingTx = await getGatewayTransactionByIdempotencyKey(
        access.org.id,
        idem.key
      );
      if (existingTx && existingTx.provider === "DYNAMIC_QR") {
        const existingRaw =
          (existingTx.raw_response as Record<string, unknown>) ?? {};
        const payload =
          typeof existingRaw.payload === "string"
            ? existingRaw.payload
            : existingTx.transaction_uuid;
        const qrDataUrl = await generatePaymentQrDataUrl({ payload });
        return NextResponse.json({
          ok: true,
          idempotentReplay: true,
          profileMissing: false,
          transactionUuid: existingTx.transaction_uuid,
          rail: typeof existingRaw.rail === "string" ? existingRaw.rail : "FONEPAY",
          merchantName:
            typeof existingRaw.merchantName === "string"
              ? existingRaw.merchantName
              : access.org.name,
          accountId:
            typeof existingRaw.accountId === "string" ? existingRaw.accountId : "",
          receiverOrgId:
            typeof existingRaw.receiverOrgId === "string"
              ? existingRaw.receiverOrgId
              : receiverOrgId,
          amount: existingTx.amount,
          reference:
            typeof existingRaw.reference === "string"
              ? existingRaw.reference
              : existingTx.reference_id ?? existingTx.transaction_uuid,
          payload,
          qrDataUrl,
          bankDetails: existingRaw.bankName
            ? {
                bankName:
                  typeof existingRaw.bankName === "string"
                    ? existingRaw.bankName
                    : null,
                accountName:
                  typeof existingRaw.bankAccountName === "string"
                    ? existingRaw.bankAccountName
                    : null,
                accountNumber:
                  typeof existingRaw.bankAccountNumber === "string"
                    ? existingRaw.bankAccountNumber
                    : null,
                branch:
                  typeof existingRaw.bankBranch === "string"
                    ? existingRaw.bankBranch
                    : null,
              }
            : null,
        });
      }
    }

    const admin = createSupabaseAdminClient();
    const [{ data: receiverOrg }, profile] = await Promise.all([
      admin
        .from("organizations")
        .select("id, name, code, address_detail")
        .eq("id", receiverOrgId)
        .is("deleted_at", null)
        .maybeSingle(),
      getShopPaymentProfile(receiverOrgId),
    ]);

    if (!receiverOrg) {
      return NextResponse.json(
        { ok: false, error: "Merchant profile organization not found." },
        { status: 404 }
      );
    }

    const selected = selectQrRailAndAccount(profile, parsed.data.providerRail);

    if (!selected.rail || !selected.accountId) {
      return NextResponse.json({
        ok: false,
        profileMissing: true,
        transactionUuid: null,
        qrDataUrl: null,
        payload: null,
        receiverOrgId,
        receiverOrgName: receiverOrg.name,
        error: selected.missingSpecificRail
          ? `Selected payment rail (${parsed.data.providerRail}) is not configured in ${receiverOrg.name}'s Payment Profile.`
          : `No merchant QR / bank details configured for ${receiverOrg.name}. Add an eSewa ID, Khalti ID, Fonepay Merchant ID, or Bank Account under Settlements -> Payment Settings.`,
      });
    }

    const amountNpr = Number(parsed.data.amount.toFixed(2));
    const transactionUuid = `DQR-${Date.now()}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const merchantName =
      profile?.merchant_display_name?.trim() ||
      receiverOrg.name ||
      "Showroom Merchant";
    const reference =
      parsed.data.invoiceNumber?.trim() ||
      parsed.data.referenceId?.trim() ||
      transactionUuid;

    const payload = buildMerchantPaymentQrPayload({
      provider: selected.rail,
      merchantName,
      accountId: selected.accountId,
      amount: amountNpr,
      reference,
      bankName: profile?.bank_name ?? null,
      accountName: profile?.bank_account_name ?? null,
      city: receiverOrg.address_detail ?? "Kathmandu",
      note: parsed.data.note?.trim() || profile?.qr_note || null,
    });

    const { row: createdTx, idempotentReplay } =
      await createGatewayTransactionIdempotent({
        provider: "DYNAMIC_QR",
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
          rail: selected.rail,
          accountId: selected.accountId,
          merchantName,
          receiverOrgId,
          reference,
          payload,
          bankName: profile?.bank_name ?? null,
          bankAccountName: profile?.bank_account_name ?? null,
          bankAccountNumber: profile?.bank_account_number ?? null,
          bankBranch: profile?.bank_branch ?? null,
        },
        initiated_by: session.user.id,
      });

    const createdRaw =
      (createdTx.raw_response as Record<string, unknown>) ?? {};
    const finalPayload =
      typeof createdRaw.payload === "string" ? createdRaw.payload : payload;
    const qrDataUrl = await generatePaymentQrDataUrl({ payload: finalPayload });

    return NextResponse.json({
      ok: true,
      idempotentReplay,
      profileMissing: false,
      transactionUuid: createdTx.transaction_uuid,
      rail:
        typeof createdRaw.rail === "string" ? createdRaw.rail : selected.rail,
      merchantName:
        typeof createdRaw.merchantName === "string"
          ? createdRaw.merchantName
          : merchantName,
      accountId:
        typeof createdRaw.accountId === "string"
          ? createdRaw.accountId
          : selected.accountId,
      receiverOrgId,
      amount: createdTx.amount,
      reference:
        typeof createdRaw.reference === "string"
          ? createdRaw.reference
          : reference,
      payload: finalPayload,
      qrDataUrl,
      bankDetails: profile
        ? {
            bankName: profile.bank_name,
            accountName: profile.bank_account_name,
            accountNumber: profile.bank_account_number,
            branch: profile.bank_branch,
          }
        : null,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : "Failed to generate Dynamic Merchant QR.",
      },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const session = await getCurrentErpSession();
    if (!session) {
      return NextResponse.json(
        { ok: false, error: "Authentication required." },
        { status: 401 }
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = patchDynamicQrSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          ok: false,
          error:
            parsed.error.issues[0]?.message ?? "Invalid QR update payload.",
        },
        { status: 400 }
      );
    }

    const existingTx = await getGatewayTransactionByUuid(
      parsed.data.transactionUuid
    );
    if (!existingTx) {
      return NextResponse.json(
        { ok: false, error: "Gateway transaction not found." },
        { status: 404 }
      );
    }

    if (existingTx.provider !== "DYNAMIC_QR") {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Only DYNAMIC_QR transactions can be updated via this endpoint; eSewa/Khalti require gateway callback verification.",
        },
        { status: 400 }
      );
    }

    const scopedOrgIds = await getScopedGatewayOrgIds(session);
    const hasAccess =
      !scopedOrgIds ||
      scopedOrgIds.includes(existingTx.org_id) ||
      (existingTx.counterparty_org_id !== null &&
        scopedOrgIds.includes(existingTx.counterparty_org_id));

    if (!hasAccess) {
      return NextResponse.json(
        { ok: false, error: "Forbidden for this payment transaction." },
        { status: 403 }
      );
    }

    if (existingTx.status === "COMPLETED") {
      return NextResponse.json({
        ok: true,
        alreadyCompleted: true,
        idempotentReplay: true,
        transaction: existingTx,
      });
    }

    const existingRaw =
      (existingTx.raw_response as Record<string, unknown>) ?? {};
    const rail = typeof existingRaw.rail === "string" ? existingRaw.rail : "FONEPAY";
    const gatewayRefId =
      parsed.data.gatewayRefId?.trim() ||
      existingTx.gateway_ref_id ||
      existingTx.transaction_uuid;

    let settlement: Record<string, unknown> | null = null;
    if (
      parsed.data.status === "COMPLETED" &&
      existingTx.purpose === "SETTLEMENT_COLLECTION"
    ) {
      const canAutoVerify =
        session.role === "SUPER_ADMIN" ||
        session.role === "SHOWROOM_ADMIN" ||
        (session.role === "SHOPKEEPER" &&
          existingTx.counterparty_org_id === session.orgId);

      const paymentMethod: PaymentMethod =
        rail === "BANK_TRANSFER"
          ? "BANK_TRANSFER"
          : rail === "ESEWA" || rail === "KHALTI"
            ? "ESEWA_KHALTI"
            : "FONEPAY";

      const settled = await recordAndVerifyGatewaySettlement({
        idempotencyKey: `DYNAMICQR-${existingTx.transaction_uuid}`,
        payerOrgId: existingTx.org_id,
        receiverOrgId: existingTx.counterparty_org_id,
        amount: existingTx.amount,
        paymentMethod,
        referenceNumber: gatewayRefId,
        bankName:
          typeof existingRaw.bankName === "string" && existingRaw.bankName
            ? existingRaw.bankName
            : `Dynamic QR (${rail})`,
        notes:
          parsed.data.notes ||
          `Dynamic Merchant QR settlement (${existingTx.transaction_uuid}, ref ${gatewayRefId})`,
        autoVerify: canAutoVerify,
      });

      settlement = settled;
      if (!settled.ok) {
        return NextResponse.json(
          {
            ok: false,
            error: settled.error ?? "Failed to record QR settlement collection.",
          },
          { status: 400 }
        );
      }
    }

    const updated = await updateGatewayTransaction(existingTx.transaction_uuid, {
      status: parsed.data.status,
      gateway_ref_id: gatewayRefId,
      raw_response: {
        ...existingRaw,
        settlement,
        updatedBy: session.user.id,
        updatedAt: new Date().toISOString(),
        notes: parsed.data.notes ?? null,
      } as Json,
    });

    return NextResponse.json({
      ok: true,
      transaction: updated,
      settlement,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : "Failed to update Dynamic QR transaction.",
      },
      { status: 500 }
    );
  }
}
