"use server";

import { revalidatePath } from "next/cache";
import { nepalToday } from "@/lib/batches";
import { canSeeCosts } from "@/lib/costs";
import { can } from "@/lib/permissions";
import { loadPurchaseChoices, purchasesOn } from "@/lib/purchases";
import { isUuid } from "@/lib/staff";
import { createClient } from "@/lib/supabase/server";
import { checkBill, checkCancelReason, type BillForm, type BillProblem, type ItemProblem } from "@/lib/validation/purchase";
import { MAX_PAISA } from "@/lib/product-rules";

// Purchase bills (T15). Checks the switch and "Manage purchases" first, then
// saves through save_purchase_bill() as the logged-in person: the bill, its
// items and their stock lines go in together, or not at all.

export type BillFail =
  | "off" | "notAllowed" | "billNoTaken" | "batchTaken" | "batchNeeded" | "sizeGone" | "batchGone" | "supplierGone" | "failed";
export type SaveBillResult =
  | { ok: true; id: string }
  | { ok: false; problems: BillProblem[]; itemProblems: ItemProblem[][]; reason?: BillFail };

async function blocked(): Promise<"off" | "notAllowed" | null> {
  const [on, allowed] = await Promise.all([purchasesOn(), can("purchase.manage")]);
  return !on ? "off" : !allowed ? "notAllowed" : null;
}

function billFail(error: { code?: string; message: string }): BillFail {
  const m = error.message;
  if (m.includes("purchases_off")) return "off";
  if (error.code === "42501") return "notAllowed";
  if (error.code === "23505") return m.includes("purchase_bills_no_key") ? "billNoTaken" : "batchTaken";
  if (m.includes("batch_needed")) return "batchNeeded";
  if (m.includes("size_deleted")) return "sizeGone";
  if (m.includes("batch_deleted") || m.includes("batch_mismatch")) return "batchGone";
  if (m.includes("supplier_deleted")) return "supplierGone";
  console.error("saveBill:", error.code, m);
  return "failed";
}

export async function saveBill(form: BillForm): Promise<SaveBillResult> {
  const stop = await blocked();
  if (stop) return { ok: false, problems: [], itemProblems: [], reason: stop };

  const [today, choices] = await Promise.all([nepalToday(), loadPurchaseChoices()]);
  const datedSizes = new Set(choices.sizes.filter((s) => s.datedBatches).map((s) => s.variantId));
  const check = checkBill(form, { today, datedSizes });
  if (!check.ok) return { ok: false, problems: check.problems, itemProblems: check.itemProblems };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_purchase_bill", { p: check.payload });
  if (error) {
    if (error.message.includes("bad_date")) return { ok: false, problems: ["futureDate"], itemProblems: [] };
    if (error.message.includes("bad_discount")) return { ok: false, problems: ["badDiscount"], itemProblems: [] };
    return { ok: false, problems: [], itemProblems: [], reason: billFail(error) };
  }
  revalidatePath("/purchase", "layout");
  revalidatePath("/suppliers", "layout");
  revalidatePath("/inventory", "layout");
  return { ok: true, id: (data as { id: string }).id };
}

export type CancelFail = "off" | "notAllowed" | "notEnough" | "alreadyCancelled" | "badReason" | "failed";

/** Cancels a bill: its stock goes back out, refused if that stock is gone. */
export async function cancelBill(id: string, reasonText: string): Promise<{ ok: true } | { ok: false; reason: CancelFail }> {
  const stop = await blocked();
  if (stop) return { ok: false, reason: stop };
  const reason = checkCancelReason(reasonText);
  if (!reason) return { ok: false, reason: "badReason" };
  if (!isUuid(id)) return { ok: false, reason: "failed" };

  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_purchase_bill", { p_id: id, p_reason: reason });
  if (error) {
    const m = error.message;
    if (m.includes("purchases_off")) return { ok: false, reason: "off" };
    if (error.code === "42501") return { ok: false, reason: "notAllowed" };
    // A stock line refused: not enough left, or the size was deleted after it went out.
    if (m.includes("not_enough") || m.includes("size_deleted")) return { ok: false, reason: "notEnough" };
    if (m.includes("already_cancelled")) return { ok: false, reason: "alreadyCancelled" };
    console.error("cancelBill:", error.code, m);
    return { ok: false, reason: "failed" };
  }
  revalidatePath("/purchase", "layout");
  revalidatePath("/suppliers", "layout");
  revalidatePath("/inventory", "layout");
  return { ok: true };
}

/**
 * Prem Sir's "Use as my cost": copies a bill's unit cost to his own cost price
 * for the size (T11). Super Admin only; a bill never changes it by itself.
 */
export async function copyCost(variantId: string, costPaisa: number): Promise<{ ok: boolean }> {
  if (!(await canSeeCosts())) return { ok: false };
  if (!isUuid(variantId) || !Number.isSafeInteger(costPaisa) || costPaisa < 1 || costPaisa > MAX_PAISA) return { ok: false };
  const supabase = await createClient();
  // Update, then add if there is no row (an upsert would need every column's grant).
  const { data, error } = await supabase.from("product_costs").update({ cost_paisa: costPaisa }).eq("variant_id", variantId).select("variant_id");
  if (error) {
    console.error("copyCost:", error.code, error.message);
    return { ok: false };
  }
  if (!data?.length) {
    const { error: insertError } = await supabase.from("product_costs").insert({ variant_id: variantId, cost_paisa: costPaisa });
    if (insertError) {
      console.error("copyCost:", insertError.code, insertError.message);
      return { ok: false };
    }
  }
  revalidatePath("/purchase", "layout");
  revalidatePath("/inventory", "layout");
  return { ok: true };
}
