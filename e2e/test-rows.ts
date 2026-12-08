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
