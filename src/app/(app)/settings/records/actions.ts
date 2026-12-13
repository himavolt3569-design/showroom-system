"use server";

import { revalidatePath } from "next/cache";
import { requireSuperAdmin } from "@/lib/auth";
import { isUuid } from "@/lib/staff";
import { createClient } from "@/lib/supabase/server";

// Deleted items (T7): only Super Admin restores, as himself (RLS checks it, and
// the change log names him).

export type RestoreResult = { ok: true } | { ok: false; reason: "nameTaken" | "parentDeleted" | "tooMany" | "failed" };

/** The tables whose deleted rows can be brought back. Grows with each new table. */
const RESTORABLE = new Set(["roles", "categories", "sub_categories", "brands", "products", "product_variants", "product_batches", "suppliers", "shop_documents"]);

export async function restoreItem(table: string, id: string): Promise<RestoreResult> {
  await requireSuperAdmin();
  if (!RESTORABLE.has(table) || !isUuid(id)) return { ok: false, reason: "failed" };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from(table)
    .update({ deleted_at: null })
    .eq("id", id)
    .not("deleted_at", "is", null)
    .select("id");
  if (error) {
    // A live row already has this name (names are unique among live rows).
    if (error.code === "23505") return { ok: false, reason: "nameTaken" };
    // What it belongs to is still deleted: a sub-category's category, a
    // product's category, sub-category or brand, a size's product, a batch's size.
    if (/category_deleted|sub_category_mismatch|brand_deleted|product_deleted|size_deleted/.test(error.message)) {
      return { ok: false, reason: "parentDeleted" };
    }
    // The branch already has 10 papers.
    if (/too_many_documents/.test(error.message)) return { ok: false, reason: "tooMany" };
    console.error("restoreItem:", error.code, error.message);
    return { ok: false, reason: "failed" };
  }
  if (!data?.length) return { ok: false, reason: "failed" };
  revalidatePath("/settings", "layout");
  revalidatePath("/inventory", "layout");
  revalidatePath("/suppliers", "layout");
  revalidatePath("/branches", "layout");
  return { ok: true };
}
