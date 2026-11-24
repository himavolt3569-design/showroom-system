"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireErpSession } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { PaymentVerificationStatus } from "@/types/database";

export interface SettlementActionResult {
  ok: boolean;
  error?: string;
  message?: string;
}

const recordPaymentSchema = z.object({
  payerOrgId: z.string().uuid("Select a valid paying shop."),
  receiverOrgId: z.string().uuid("Select a valid receiving organization."),
  amount: z.coerce.number().positive("Payment amount must be greater than zero."),
  paymentMethod: z.enum([
    "CASH",
    "BANK_TRANSFER",
    "CHEQUE",
    "CONNECT_IPS",
    "FONEPAY",
    "ESEWA_KHALTI",
  ]),
  referenceNumber: z.string().trim().optional().nullable(),
  bankName: z.string().trim().optional().nullable(),
  chequeDate: z.string().trim().optional().nullable(),
  notes: z.string().trim().optional().nullable(),
  autoVerify: z.boolean().optional(),
});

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
  const supabase = await createSupabaseServerClient();
  const idemKey = `COL-${crypto.randomUUID()}`;

  const { data, error } = await supabase.rpc("record_payment_collection", {
    p_idempotency_key: idemKey,
    p_payer_org_id: d.payerOrgId,
    p_receiver_org_id: d.receiverOrgId,
    p_amount: d.amount,
    p_payment_method: d.paymentMethod,
    p_reference_number: d.referenceNumber || null,
    p_bank_name: d.bankName || null,
    p_cheque_date: d.chequeDate || null,
    p_notes: d.notes || null,
  });

  if (error) {
    return { ok: false, error: error.message };
  }

  const res = (data ?? {}) as {
    collection_id?: string;
    collection_number?: string;
  };

  if (
    d.autoVerify &&
    res.collection_id &&
    (session.role === "SUPER_ADMIN" || session.role === "SHOWROOM_ADMIN")
  ) {
    const { error: verErr } = await supabase.rpc("verify_payment_collection", {
      p_collection_id: res.collection_id,
      p_decision: "VERIFIED",
      p_rejection_reason: null,
    });
    if (verErr) {
      return {
        ok: true,
        message: `Payment ${res.collection_number ?? ""} recorded, but auto-verify failed: ${verErr.message}`,
      };
    }
    revalidatePath("/settlements");
    revalidatePath("/dashboard");
    return {
      ok: true,
      message: `Payment ${res.collection_number ?? ""} recorded & verified into ledger.`,
    };
  }

  revalidatePath("/settlements");
  revalidatePath("/dashboard");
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
  await requireErpSession(["SUPER_ADMIN", "SHOWROOM_ADMIN", "SHOPKEEPER"]);

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("verify_payment_collection", {
    p_collection_id: collectionId,
    p_decision: decision,
    p_rejection_reason: rejectionReason?.trim() || null,
  });

  if (error) {
    return { ok: false, error: error.message };
  }

  revalidatePath("/settlements");
  revalidatePath("/dashboard");
  return {
    ok: true,
    message: `Collection marked as ${decision}.`,
  };
}
