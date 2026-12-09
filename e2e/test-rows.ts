import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Soft-deletes what earlier test runs left behind: every row named "E2E …",
 * and anything inside an "E2E …" category (a size picked as a sub-category,
 * such as "1L", has no "E2E" in its name). Products go first, because a
 * category, sub-category or brand with live products can't be deleted (T9).
 * One update per table would fail whole if a single row were still in use,
 * so categories go one at a time.
 */
export async function clearTestRows(db: SupabaseClient) {
  const now = new Date().toISOString();
  const gone = { deleted_at: now };
  const { data: categories } = await db.from("categories").select("id").ilike("name", "E2E %").is("deleted_at", null);
  const ids = (categories ?? []).map((c: { id: string }) => c.id);

  await emptyTestStock(db, ids);
  await db.from("products").update(gone).ilike("name", "E2E %").is("deleted_at", null);
  if (ids.length) await db.from("products").update(gone).in("category_id", ids).is("deleted_at", null);
  await db.from("sub_categories").update(gone).ilike("name", "E2E %").is("deleted_at", null);
  if (ids.length) await db.from("sub_categories").update(gone).in("category_id", ids).is("deleted_at", null);
  for (const id of ids) {
    const { error } = await db.from("categories").update(gone).eq("id", id);
    if (error) console.warn(`Couldn't clear a test category: ${error.message}`);
  }
  await db.from("brands").update(gone).ilike("name", "E2E %").is("deleted_at", null);
}

/**
 * A product that still has stock can't be deleted (T13), and stock lines are
 * never changed. So test stock is taken out with new lines first ("Other",
 * note "E2E cleanup"), the way a person would fix it.
 */
async function emptyTestStock(db: SupabaseClient, categoryIds: string[]) {
  const live = [
    await db.from("products").select("id").ilike("name", "E2E %").is("deleted_at", null),
    ...(categoryIds.length ? [await db.from("products").select("id").in("category_id", categoryIds).is("deleted_at", null)] : []),
  ];
  const productIds = [...new Set(live.flatMap((r) => (r.data ?? []).map((p: { id: string }) => p.id)))];
  if (!productIds.length) return;
  const { data: sizes } = await db.from("product_variants").select("id").in("product_id", productIds);
  const sizeIds = (sizes ?? []).map((v: { id: string }) => v.id);
  if (!sizeIds.length) return;
  const { data: piles } = await db.from("stock_on_hand").select("location_id, variant_id, batch_id, qty").in("variant_id", sizeIds);
  for (const p of (piles ?? []) as { location_id: string; variant_id: string; batch_id: string | null; qty: number }[]) {
    if (p.qty <= 0) continue;
    const { error } = await db.from("stock_movements").insert({
      location_id: p.location_id, variant_id: p.variant_id, batch_id: p.batch_id, qty: -p.qty, kind: "out", reason: "other", note: "E2E cleanup",
    });
    if (error) console.warn(`Couldn't empty test stock: ${error.message}`);
  }
}
