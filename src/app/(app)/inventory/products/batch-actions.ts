"use server";

import { revalidatePath } from "next/cache";
import { can } from "@/lib/permissions";
import { isUuid } from "@/lib/staff";
import { createClient } from "@/lib/supabase/server";
import { checkBatch, type BatchForm, type BatchProblem } from "@/lib/validation/batch";

// Batches (T12): add, change and delete. Needs "Add and edit products" or "Move
// stock". Runs as the logged-in person, so RLS checks it again and the change
// log names them.

export type BatchReason = "notAllowed" | "batchTaken" | "sizeGone" | "hasStock" | "gone" | "failed";
export type BatchResult = { ok: true } | { ok: false; reason?: BatchReason; problems: BatchProblem[] };

async function mayEditBatches(): Promise<boolean> {
  const [products, stock] = await Promise.all([can("products.edit"), can("stock.move")]);
  return products || stock;
}

function reasonOf(error: { code?: string; message: string }, where: string): BatchReason {
  if (error.code === "42501") return "notAllowed";
  if (error.code === "23505") return "batchTaken";
  if (error.message.includes("size_deleted")) return "sizeGone";
  if (error.message.includes("batch_has_stock")) return "hasStock";
  console.error(`${where}:`, error.code, error.message);
  return "failed";
}

/** Adds a batch (no `id`) or changes one. A batch never moves to another size. */
export async function saveBatch(form: BatchForm & { id?: string }): Promise<BatchResult> {
  if (!(await mayEditBatches())) return { ok: false, reason: "notAllowed", problems: [] };
  const check = checkBatch(form);
  if (!check.ok) return { ok: false, problems: check.problems };

  const supabase = await createClient();
  const { variant_id, ...values } = check.payload;
  if (form.id) {
    if (!isUuid(form.id)) return { ok: false, reason: "failed", problems: [] };
    const { data, error } = await supabase
      .from("product_batches")
      .update(values)
      .eq("id", form.id)
      .eq("variant_id", variant_id)
      .is("deleted_at", null)
      .select("id");
    if (error) return { ok: false, reason: reasonOf(error, "saveBatch"), problems: [] };
    if (!data?.length) return { ok: false, reason: "gone", problems: [] };
  } else {
    const { error } = await supabase.from("product_batches").insert(check.payload);
    if (error) return { ok: false, reason: reasonOf(error, "saveBatch"), problems: [] };
  }
  revalidatePath("/inventory", "layout");
  return { ok: true };
}

/** Moves a batch to Deleted items. */
export async function deleteBatch(id: string): Promise<{ ok: true } | { ok: false; reason: BatchReason }> {
  if (!isUuid(id)) return { ok: false, reason: "failed" };
  if (!(await mayEditBatches())) return { ok: false, reason: "notAllowed" };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("product_batches")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", id)
    .is("deleted_at", null)
    .select("id");
  if (error) return { ok: false, reason: reasonOf(error, "deleteBatch") };
  if (!data?.length) return { ok: false, reason: "gone" };
  revalidatePath("/inventory", "layout");
  return { ok: true };
}
