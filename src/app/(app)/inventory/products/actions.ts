"use server";

import { revalidatePath } from "next/cache";
import { canSeeCosts } from "@/lib/costs";
import { can } from "@/lib/permissions";
import { isUuid } from "@/lib/staff";
import { createClient } from "@/lib/supabase/server";
import { checkProduct, type ProductForm, type ProductProblem, type SizeProblem } from "@/lib/validation/product";

// Products and their sizes (T9). Needs "Add and edit products" (products.edit);
// prices need "Change prices" (prices.edit) too; cost prices are Super Admin
// only (T11), saved in the same call. Everything runs as the
// logged-in person, so RLS checks it again and the change log names them.

export type SaveProblem =
  | "notAllowed" | "categoryGone" | "subMismatch" | "brandGone" | "barcodeTaken" | "sizeTaken" | "pricesNotAllowed"
  | "badQtyPrices" | "sizeHasStock" | "gone" | "failed";

export type SaveResult =
  /** `stockFailed`: the product is saved, but stock typed for a new size isn't (all or some of it). */
  | { ok: true; id: string; code: string; sizes: { id: string; code: string }[]; stockFailed: boolean }
  | { ok: false; reason?: SaveProblem; problems: ProductProblem[]; sizeProblems: SizeProblem[][] };

export type DeleteResult = { ok: true } | { ok: false; reason: "notAllowed" | "hasStock" | "failed" };

function saveProblem(error: { code?: string; message: string }): SaveProblem {
  const m = error.message;
  if (error.code === "42501") return "notAllowed";
  if (error.code === "23505") return m.includes("barcode") ? "barcodeTaken" : "sizeTaken";
  if (m.includes("category_deleted")) return "categoryGone";
  if (m.includes("sub_category_mismatch")) return "subMismatch";
  if (m.includes("brand_deleted")) return "brandGone";
  if (m.includes("prices_not_allowed")) return "pricesNotAllowed";
  if (m.includes("bad_qty_prices")) return "badQtyPrices";
  if (m.includes("size_has_stock")) return "sizeHasStock";
  if (m.includes("not_found")) return "gone";
  console.error("saveProduct:", error.code, m);
  return "failed";
}

/**
 * Adds a product (no `id`) or saves one, with all its sizes. Sizes left off the
 * form are deleted. Stock typed for a new size goes in right after, as on the
 * Stock page ("Move stock").
 */
export async function saveProduct(form: ProductForm): Promise<SaveResult> {
  const [canEdit, prices, costs, stock] = await Promise.all([can("products.edit"), can("prices.edit"), canSeeCosts(), can("stock.move")]);
  const none = { problems: [], sizeProblems: [] };
  if (!canEdit) return { ok: false, reason: "notAllowed", ...none };

  const check = checkProduct(form, { prices, costs, stock });
  if (!check.ok) return { ok: false, problems: check.problems, sizeProblems: check.sizeProblems };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_product", { p: check.payload });
  if (error) return { ok: false, reason: saveProblem(error), ...none };

  const saved = data as { id: string; code: string };
  // The live sizes in form order (save_product stores the form order in sort),
  // so the form learns the ids and codes of sizes it just added.
  const { data: sizes, error: sizesError } = await supabase
    .from("product_variants")
    .select("id, code")
    .eq("product_id", saved.id)
    .is("deleted_at", null)
    .order("sort");
  if (sizesError) console.error("saveProduct: sizes", sizesError.message);
  const live = (sizes ?? []) as { id: string; code: string }[];

  let stockFailed = false;
  for (const [i, first] of (check.stock ?? []).entries()) {
    if (!first) continue;
    // The ids only match the form's rows when every size came back.
    const { error: stockError } = live.length === form.sizes.length
      ? await supabase.rpc("move_stock", { p: { kind: "in", variant_id: live[i].id, ...first } })
      : { error: { message: "the sizes didn't come back" } };
    if (stockError) {
      console.error("saveProduct: stock", stockError.message);
      stockFailed = true;
    }
  }

  revalidatePath("/inventory", "layout");
  return { ok: true, id: saved.id, code: saved.code, sizes: live, stockFailed };
}

/** Moves a product (and so its sizes) to Deleted items. */
export async function deleteProduct(id: string): Promise<DeleteResult> {
  if (!isUuid(id)) return { ok: false, reason: "failed" };
  if (!(await can("products.edit"))) return { ok: false, reason: "notAllowed" };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("products")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", id)
    .is("deleted_at", null)
    .select("id");
  if (error) {
    if (error.code === "42501") return { ok: false, reason: "notAllowed" };
    if (error.message.includes("product_has_stock")) return { ok: false, reason: "hasStock" };
    console.error("deleteProduct:", error.code, error.message);
    return { ok: false, reason: "failed" };
  }
  if (!data?.length) return { ok: false, reason: "failed" };
  revalidatePath("/inventory", "layout");
  return { ok: true };
}
