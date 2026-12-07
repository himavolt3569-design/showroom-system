"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireErpSession } from "@/lib/auth/session";
import {
  normalizeTenantIdempotencyKey,
  validateSettlementCounterparty,
} from "@/lib/auth/tenant";
import {
  getGatewayTransactionByUuid,
  insertShopExpenseIdempotent,
  removeShopExpense,
  updateGatewayTransaction,
  upsertShopPaymentProfile,
} from "@/lib/finance/store";
import { recordAndVerifyGatewaySettlement } from "@/lib/payments/esewa";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  ExpenseCategory,
  Json,
  PaymentMethod,
  PaymentVerificationStatus,
} from "@/types/database";

export interface SettlementActionResult {
  ok: boolean;
  error?: string;
  message?: string;
  idempotentReplay?: boolean;
}

const PAYMENT_METHODS = [
  "CASH",
  "BANK_TRANSFER",
  "CHEQUE",
  "CONNECT_IPS",
  "FONEPAY",
  "ESEWA_KHALTI",
] as const;

const EXPENSE_CATEGORIES = [
  "RENT",
  "SALARY",
  "UTILITIES",
  "TRANSPORT_FREIGHT",
  "PACKAGING_SUPPLIES",
  "MARKETING",
  "MAINTENANCE",
  "OTHER",
] as const;

const recordPaymentSchema = z.object({
  payerOrgId: z.string().uuid("Select a valid paying shop."),
  receiverOrgId: z.string().uuid("Select a valid receiving organization."),
  amount: z.coerce.number().finite().positive("Payment amount must be greater than zero."),
  paymentMethod: z.enum(PAYMENT_METHODS),
  referenceNumber: z.string().trim().max(120).optional().nullable(),
  bankName: z.string().trim().max(120).optional().nullable(),
  chequeDate: z.string().trim().optional().nullable(),
  notes: z.string().trim().max(300).optional().nullable(),
  autoVerify: z.boolean().optional(),
});

const recordExpenseSchema = z.object({
  orgId: z.string().uuid("Select a valid organization.").optional().or(z.literal("")),
  category: z.enum(EXPENSE_CATEGORIES),
  amount: z.coerce.number().finite().positive("Expense amount must be greater than zero."),
  paymentMethod: z.enum(PAYMENT_METHODS),
  description: z
    .string()
    .trim()
    .min(2, "Enter a brief description for this expense.")
    .max(300, "Description cannot exceed 300 characters."),
  referenceNumber: z.string().trim().max(120).optional().nullable(),
  incurredAt: z.string().trim().optional().nullable(),
});

const paymentProfileSchema = z.object({
  orgId: z.string().uuid("Select a valid organization."),
  merchantDisplayName: z.string().trim().max(120).optional().nullable(),
  esewaId: z.string().trim().max(80).optional().nullable(),
  khaltiId: z.string().trim().max(80).optional().nullable(),
  fonepayMerchantId: z.string().trim().max(80).optional().nullable(),
  bankName: z.string().trim().max(120).optional().nullable(),
  bankAccountName: z.string().trim().max(120).optional().nullable(),
  bankAccountNumber: z.string().trim().max(80).optional().nullable(),
  bankBranch: z.string().trim().max(120).optional().nullable(),
  qrNote: z.string().trim().max(200).optional().nullable(),
});

const confirmDynamicQrSchema = z.object({
  transactionUuid: z.string().trim().min(4, "Missing Dynamic QR transaction UUID."),
  gatewayRefId: z.string().trim().max(120).optional().nullable(),
  notes: z.string().trim().max(240).optional().nullable(),
});

function emptyToNull(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function revalidateFinancePaths() {
  revalidatePath("/settlements");
  revalidatePath("/dashboard");
  revalidatePath("/pos");
}

export async function recordPaymentCollectionAction(
  _prevState: SettlementActionResult,
  formData: FormData
): Promise<SettlementActionResult> {
  const session = await requireErpSession([
    "SUPER_ADMIN",
    "SHOWROOM_ADMIN",
    "PROVINCE_MANAGER",
    "SHOPKEEPER",
    "SUB_DEALER",
  ]);

  const parsed = recordPaymentSchema.safeParse({
    payerOrgId: formData.get("payerOrgId"),
    receiverOrgId: formData.get("receiverOrgId"),
    amount: formData.get("amount"),
    paymentMethod: formData.get("paymentMethod"),
    referenceNumber: formData.get("referenceNumber")?.toString() ?? "",
    bankName: formData.get("bankName")?.toString() ?? "",
    chequeDate: formData.get("chequeDate")?.toString() ?? "",
    notes: formData.get("notes")?.toString() ?? "",
    autoVerify: formData.get("autoVerify") === "on",
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid payment details.",
    };
  }

  const d = parsed.data;
  if (d.payerOrgId === d.receiverOrgId) {
    return {
      ok: false,
      error: "Paying and receiving organizations cannot be the same.",
    };
  }

  const admin = createSupabaseAdminClient();
  const [{ data: payerOrg }, { data: receiverOrg }] = await Promise.all([
    admin
      .from("organizations")
      .select("id, org_type, province_id, parent_org_id, is_active, deleted_at")
      .eq("id", d.payerOrgId)
      .is("deleted_at", null)
      .maybeSingle(),
    admin
      .from("organizations")
      .select("id, is_active, deleted_at")
      .eq("id", d.receiverOrgId)
      .is("deleted_at", null)
      .maybeSingle(),
  ]);

  if (!payerOrg || !payerOrg.is_active) {
    return { ok: false, error: "Paying shop not found or inactive." };
  }
  if (!receiverOrg || !receiverOrg.is_active) {
    return { ok: false, error: "Receiving organization not found or inactive." };
  }

  const counterpartyCheck = await validateSettlementCounterparty({
    session,
    payerOrg,
    receiverOrgId: d.receiverOrgId,
    admin,
  });
  if (!counterpartyCheck.ok) {
    return { ok: false, error: counterpartyCheck.error };
  }

  const rawIdemKey = formData.get("idempotencyKey")?.toString();
  const idem = normalizeTenantIdempotencyKey(d.payerOrgId, rawIdemKey, "COL");

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("record_payment_collection", {
    p_idempotency_key: idem.key,
    p_payer_org_id: d.payerOrgId,
    p_receiver_org_id: counterpartyCheck.receiverOrgId,
    p_amount: d.amount,
    p_payment_method: d.paymentMethod,
    p_reference_number: emptyToNull(d.referenceNumber),
    p_bank_name: emptyToNull(d.bankName),
    p_cheque_date: emptyToNull(d.chequeDate),
    p_notes: emptyToNull(d.notes),
  });

  if (error) {
    return { ok: false, error: error.message };
  }

  const res = (data ?? {}) as {
    status?: string;
    collection_id?: string;
    collection_number?: string;
    verification_status?: string;
  };

  if (res.status === "DUPLICATE_IGNORED") {
    return {
      ok: true,
      idempotentReplay: true,
      message: `Payment ${res.collection_number ?? ""} already recorded (duplicate submission safely ignored).`,
    };
  }

  const canAutoVerify =
    session.role === "SUPER_ADMIN" ||
    session.role === "SHOWROOM_ADMIN" ||
    (session.role === "SHOPKEEPER" &&
      counterpartyCheck.receiverOrgId === session.orgId);

  if (d.autoVerify && res.collection_id && canAutoVerify) {
    const { error: verErr } = await supabase.rpc("verify_payment_collection", {
      p_collection_id: res.collection_id,
      p_decision: "VERIFIED",
      p_rejection_reason: null,
    });
    if (verErr) {
      revalidateFinancePaths();
      return {
        ok: true,
        message: `Payment ${res.collection_number ?? ""} recorded, but auto-verify failed: ${verErr.message}`,
      };
    }
    revalidateFinancePaths();
    return {
      ok: true,
      message: `Payment ${res.collection_number ?? ""} recorded & verified into ledger.`,
    };
  }

  revalidateFinancePaths();
  return {
    ok: true,
    message: `Payment ${res.collection_number ?? ""} submitted for verification.`,
  };
}

export async function verifyPaymentCollectionAction(
  collectionId: string,
  decision: Extract<PaymentVerificationStatus, "VERIFIED" | "REJECTED" | "BOUNCED">,
  rejectionReason?: string
): Promise<SettlementActionResult> {
  const session = await requireErpSession([
    "SUPER_ADMIN",
    "SHOWROOM_ADMIN",
    "SHOPKEEPER",
  ]);

  if (!z.string().uuid().safeParse(collectionId).success) {
    return { ok: false, error: "Invalid payment collection ID." };
  }

  if (!["VERIFIED", "REJECTED", "BOUNCED"].includes(decision)) {
    return { ok: false, error: "Invalid verification decision." };
  }

  const trimmedReason = rejectionReason?.trim() ?? "";
  if (decision !== "VERIFIED" && trimmedReason.length < 2) {
    return {
      ok: false,
      error:
        decision === "BOUNCED"
          ? "Please enter a cheque bounce reference or remark."
          : "Please enter a rejection reason.",
    };
  }

  const admin = createSupabaseAdminClient();
  const { data: collection, error: fetchErr } = await admin
    .from("payment_collections")
    .select("id, receiver_org_id, status, collection_number")
    .eq("id", collectionId)
    .maybeSingle();

  if (fetchErr || !collection) {
    return { ok: false, error: "Payment collection record not found." };
  }

  if (
    session.role === "SHOPKEEPER" &&
    collection.receiver_org_id !== session.orgId
  ) {
    return {
      ok: false,
      error: "Payment collection record not found or unauthorized.",
    };
  }

  if (collection.status === decision) {
    return {
      ok: true,
      idempotentReplay: true,
      message: `Collection ${collection.collection_number} is already ${decision}.`,
    };
  }

  if (collection.status !== "PENDING_VERIFICATION") {
    return {
      ok: false,
      error: `Payment ${collection.collection_number} is already ${collection.status}.`,
    };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("verify_payment_collection", {
    p_collection_id: collectionId,
    p_decision: decision,
    p_rejection_reason: decision === "VERIFIED" ? null : trimmedReason,
  });

  if (error) {
    return { ok: false, error: error.message };
  }

  revalidateFinancePaths();
  return {
    ok: true,
    message: `Collection ${collection.collection_number} marked as ${decision}.`,
  };
}

export async function recordShopExpenseAction(
  _prevState: SettlementActionResult,
  formData: FormData
): Promise<SettlementActionResult> {
  const session = await requireErpSession([
    "SUPER_ADMIN",
    "SHOWROOM_ADMIN",
    "PROVINCE_MANAGER",
    "SHOPKEEPER",
    "SUB_DEALER",
  ]);

  const parsed = recordExpenseSchema.safeParse({
    orgId: formData.get("orgId")?.toString() ?? "",
    category: formData.get("category"),
    amount: formData.get("amount"),
    paymentMethod: formData.get("paymentMethod"),
    description: formData.get("description")?.toString() ?? "",
    referenceNumber: formData.get("referenceNumber")?.toString() ?? "",
    incurredAt: formData.get("incurredAt")?.toString() ?? "",
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid expense entry.",
    };
  }

  const d = parsed.data;
  const isScopedSelf =
    session.role === "SHOPKEEPER" || session.role === "SUB_DEALER";

  if (isScopedSelf && d.orgId && d.orgId !== session.orgId) {
    return {
      ok: false,
      error: "Unauthorized: you can only record expenses for your own shop.",
    };
  }

  const targetOrgId = isScopedSelf
    ? session.orgId
    : d.orgId || session.orgId;

  const admin = createSupabaseAdminClient();
  const { data: org, error: orgErr } = await admin
    .from("organizations")
    .select("id, name, province_id, is_active, deleted_at")
    .eq("id", targetOrgId)
    .is("deleted_at", null)
    .maybeSingle();

  if (orgErr || !org || !org.is_active) {
    return { ok: false, error: "Selected shop or store organization is inactive." };
  }

  if (
    session.role === "PROVINCE_MANAGER" &&
    (session.provinceId === null || org.province_id !== session.provinceId)
  ) {
    return {
      ok: false,
      error: "Unauthorized: selected shop is outside your assigned province.",
    };
  }

  let incurredIso = new Date().toISOString();
  if (d.incurredAt) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(d.incurredAt)) {
      incurredIso = new Date(`${d.incurredAt}T12:00:00+05:45`).toISOString();
    } else {
      const parsedDate = new Date(d.incurredAt);
      if (Number.isNaN(parsedDate.getTime())) {
        return { ok: false, error: "Invalid expense date." };
      }
      incurredIso = parsedDate.toISOString();
    }
  }

  const rawIdemKey = formData.get("idempotencyKey")?.toString();
  const idem = normalizeTenantIdempotencyKey(targetOrgId, rawIdemKey, "EXP");

  try {
    const { row: created, idempotentReplay } =
      await insertShopExpenseIdempotent({
        org_id: targetOrgId,
        category: d.category as ExpenseCategory,
        amount: Number(d.amount.toFixed(2)),
        payment_method: d.paymentMethod as PaymentMethod,
        description: d.description,
        reference_number: emptyToNull(d.referenceNumber),
        idempotency_key: idem.key,
        incurred_at: incurredIso,
        recorded_by: session.user.id,
      });

    if (idempotentReplay) {
      return {
        ok: true,
        idempotentReplay: true,
        message: `Expense already recorded for ${org.name} (duplicate submission safely ignored).`,
      };
    }

    revalidateFinancePaths();
    return {
      ok: true,
      message: `Recorded ${created.category} expense (${org.name}).`,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Failed to save expense.",
    };
  }
}

export async function deleteShopExpenseAction(
  expenseId: string,
  orgId: string
): Promise<SettlementActionResult> {
  const session = await requireErpSession([
    "SUPER_ADMIN",
    "SHOWROOM_ADMIN",
    "PROVINCE_MANAGER",
    "SHOPKEEPER",
    "SUB_DEALER",
  ]);

  if (!z.string().uuid().safeParse(expenseId).success) {
    return { ok: false, error: "Invalid expense ID." };
  }
  if (!z.string().uuid().safeParse(orgId).success) {
    return { ok: false, error: "Invalid organization ID." };
  }

  if (
    (session.role === "SHOPKEEPER" || session.role === "SUB_DEALER") &&
    orgId !== session.orgId
  ) {
    return {
      ok: false,
      error: "Unauthorized: you can only delete expenses belonging to your own shop.",
    };
  }

  if (session.role === "PROVINCE_MANAGER") {
    const admin = createSupabaseAdminClient();
    const { data: org } = await admin
      .from("organizations")
      .select("id, province_id")
      .eq("id", orgId)
      .is("deleted_at", null)
      .maybeSingle();

    if (!org || session.provinceId === null || org.province_id !== session.provinceId) {
      return {
        ok: false,
        error: "Unauthorized: expense belongs to an organization outside your province.",
      };
    }
  }

  try {
    const removed = await removeShopExpense(expenseId, orgId);
    if (!removed) {
      return {
        ok: true,
        idempotentReplay: true,
        message: "Expense already removed from cashbook.",
      };
    }
    revalidateFinancePaths();
    return { ok: true, message: "Expense deleted from cashbook." };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Failed to delete expense.",
    };
  }
}

export async function saveShopPaymentProfileAction(
  _prevState: SettlementActionResult,
  formData: FormData
): Promise<SettlementActionResult> {
  const session = await requireErpSession([
    "SUPER_ADMIN",
    "SHOWROOM_ADMIN",
    "SHOPKEEPER",
    "SUB_DEALER",
  ]);

  const parsed = paymentProfileSchema.safeParse({
    orgId: formData.get("orgId"),
    merchantDisplayName: formData.get("merchantDisplayName")?.toString() ?? "",
    esewaId: formData.get("esewaId")?.toString() ?? "",
    khaltiId: formData.get("khaltiId")?.toString() ?? "",
    fonepayMerchantId: formData.get("fonepayMerchantId")?.toString() ?? "",
    bankName: formData.get("bankName")?.toString() ?? "",
    bankAccountName: formData.get("bankAccountName")?.toString() ?? "",
    bankAccountNumber: formData.get("bankAccountNumber")?.toString() ?? "",
    bankBranch: formData.get("bankBranch")?.toString() ?? "",
    qrNote: formData.get("qrNote")?.toString() ?? "",
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid payment profile fields.",
    };
  }

  const d = parsed.data;
  const isScopedSelf =
    session.role === "SHOPKEEPER" || session.role === "SUB_DEALER";

  if (isScopedSelf && d.orgId !== session.orgId) {
    return {
      ok: false,
      error: "Unauthorized: you can only update your own merchant payment profile.",
    };
  }

  const targetOrgId = isScopedSelf ? session.orgId : d.orgId;
  const admin = createSupabaseAdminClient();
  const { data: org } = await admin
    .from("organizations")
    .select("id, name, deleted_at")
    .eq("id", targetOrgId)
    .is("deleted_at", null)
    .maybeSingle();

  if (!org) {
    return { ok: false, error: "Target organization not found." };
  }

  try {
    await upsertShopPaymentProfile({
      org_id: targetOrgId,
      merchant_display_name: emptyToNull(d.merchantDisplayName),
      esewa_id: emptyToNull(d.esewaId),
      khalti_id: emptyToNull(d.khaltiId),
      fonepay_merchant_id: emptyToNull(d.fonepayMerchantId),
      bank_name: emptyToNull(d.bankName),
      bank_account_name: emptyToNull(d.bankAccountName),
      bank_account_number: emptyToNull(d.bankAccountNumber),
      bank_branch: emptyToNull(d.bankBranch),
      qr_note: emptyToNull(d.qrNote),
    });

    revalidateFinancePaths();
    return {
      ok: true,
      message: `Saved merchant QR & bank profile for ${org.name}.`,
    };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error ? err.message : "Failed to save payment profile.",
    };
  }
}

export async function confirmDynamicQrSettlementAction(input: {
  transactionUuid: string;
  gatewayRefId?: string;
  notes?: string;
}): Promise<SettlementActionResult> {
  const session = await requireErpSession([
    "SUPER_ADMIN",
    "SHOWROOM_ADMIN",
    "PROVINCE_MANAGER",
    "SHOPKEEPER",
    "SUB_DEALER",
  ]);

  const parsed = confirmDynamicQrSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ?? "Invalid Dynamic QR settlement input.",
    };
  }

  const existingTx = await getGatewayTransactionByUuid(
    parsed.data.transactionUuid
  );
  if (!existingTx) {
    return { ok: false, error: "Dynamic QR gateway transaction not found." };
  }

  if (existingTx.provider !== "DYNAMIC_QR") {
    return {
      ok: false,
      error:
        "Only Dynamic Merchant QR transactions can be confirmed manually; eSewa/Khalti require gateway callback verification.",
    };
  }

  const admin = createSupabaseAdminClient();
  if (session.role === "SUB_DEALER" && existingTx.org_id !== session.orgId) {
    return { ok: false, error: "Unauthorized for this QR transaction." };
  }
  if (session.role === "SHOPKEEPER") {
    const involvesOwnOrg =
      existingTx.org_id === session.orgId ||
      existingTx.counterparty_org_id === session.orgId;
    if (!involvesOwnOrg) {
      const { data: child } = await admin
        .from("organizations")
        .select("id")
        .eq("id", existingTx.org_id)
        .eq("parent_org_id", session.orgId)
        .is("deleted_at", null)
        .maybeSingle();
      if (!child) {
        return { ok: false, error: "Unauthorized for this QR transaction." };
      }
    }
  }
  if (session.role === "PROVINCE_MANAGER") {
    const { data: payer } = await admin
      .from("organizations")
      .select("id, province_id")
      .eq("id", existingTx.org_id)
      .is("deleted_at", null)
      .maybeSingle();
    if (
      !payer ||
      session.provinceId === null ||
      payer.province_id !== session.provinceId
    ) {
      return {
        ok: false,
        error: "Unauthorized: transaction is outside your assigned province.",
      };
    }
  }

  if (existingTx.status === "COMPLETED") {
    return {
      ok: true,
      idempotentReplay: true,
      message: "Dynamic QR settlement was already confirmed.",
    };
  }

  if (existingTx.status === "CANCELLED" || existingTx.status === "FAILED") {
    return {
      ok: false,
      error: `Cannot confirm a ${existingTx.status.toLowerCase()} QR transaction.`,
    };
  }

  const existingRaw =
    (existingTx.raw_response as Record<string, unknown>) ?? {};
  const rail =
    typeof existingRaw.rail === "string" ? existingRaw.rail : "FONEPAY";
  const gatewayRefId =
    emptyToNull(parsed.data.gatewayRefId) ||
    existingTx.gateway_ref_id ||
    existingTx.transaction_uuid;

  const paymentMethod: PaymentMethod =
    rail === "BANK_TRANSFER"
      ? "BANK_TRANSFER"
      : rail === "ESEWA" || rail === "KHALTI"
        ? "ESEWA_KHALTI"
        : "FONEPAY";

  const canAutoVerify =
    session.role === "SUPER_ADMIN" ||
    session.role === "SHOWROOM_ADMIN" ||
    (session.role === "SHOPKEEPER" &&
      existingTx.counterparty_org_id === session.orgId);

  let settlement: Record<string, unknown> | null = null;
  let collectionNumber: string | undefined;
  let wasVerified = false;

  if (existingTx.purpose === "SETTLEMENT_COLLECTION") {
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
        emptyToNull(parsed.data.notes) ||
        `Dynamic Merchant QR settlement (${existingTx.transaction_uuid}, ref ${gatewayRefId})`,
      autoVerify: canAutoVerify,
    });

    if (!settled.ok) {
      return {
        ok: false,
        error: settled.error ?? "Failed to record QR settlement collection.",
      };
    }
    settlement = settled;
    collectionNumber = settled.collectionNumber;
    wasVerified = Boolean(settled.verified);
  }

  await updateGatewayTransaction(existingTx.transaction_uuid, {
    status: "COMPLETED",
    gateway_ref_id: gatewayRefId,
    raw_response: {
      ...existingRaw,
      settlement,
      updatedBy: session.user.id,
      updatedAt: new Date().toISOString(),
      notes: emptyToNull(parsed.data.notes),
    } as Json,
  });

  revalidateFinancePaths();
  return {
    ok: true,
    message: collectionNumber
      ? wasVerified
        ? `Dynamic QR payment confirmed & verified (${collectionNumber}).`
        : `Dynamic QR payment ${collectionNumber} submitted for verification.`
      : `Dynamic QR transaction ${existingTx.transaction_uuid} marked COMPLETED.`,
  };
}
