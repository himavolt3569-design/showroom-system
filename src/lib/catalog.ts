import "server-only";
import type { PhotoCredit } from "./photo-search";
import { photoUrl } from "./photo-search";
import { productCounts } from "./products";
import { createClient } from "./supabase/server";

// Reading categories, sub-categories and brands (T8). Runs as the logged-in
// person, so RLS decides: "See products" or "Add and edit products" (T6).
// Only live rows; deleted ones are under Settings → Records → Deleted items.

export type Category = {
  id: string;
  name: string;
  isMain: boolean;
  sort: number;
  subCount: number;
  /** Live products in it. */
  productCount: number;
  /** Public link to its photo, or null. */
  photoUrl: string | null;
  /** Where an online photo came from; null for an upload or no photo. */
  photoCredit: PhotoCredit | null;
};

type CategoryRow = { id: string; name: string; is_main: boolean; sort: number; photo_path: string | null; photo_credit: PhotoCredit | null };
const CATEGORY_COLUMNS = "id, name, is_main, sort, photo_path, photo_credit";

function toCategory(c: CategoryRow, subCount: number, productCount: number): Category {
  return {
    id: c.id, name: c.name, isMain: c.is_main, sort: c.sort, subCount, productCount,
    photoUrl: photoUrl(c.photo_path), photoCredit: c.photo_credit,
  };
}

export type SubCategory = { id: string; name: string; productCount: number };
export type Brand = { id: string; name: string; productCount: number };

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" });

export async function loadCategories(): Promise<Category[]> {
  const supabase = await createClient();
  const [cats, subs, products] = await Promise.all([
    supabase.from("categories").select(CATEGORY_COLUMNS).is("deleted_at", null),
    supabase.from("sub_categories").select("category_id").is("deleted_at", null),
    productCounts(),
  ]);
  if (cats.error) throw new Error(`Couldn't read categories: ${cats.error.message}`);
  if (subs.error) throw new Error(`Couldn't read sub-categories: ${subs.error.message}`);

  const counts = new Map<string, number>();
  for (const s of subs.data as { category_id: string }[]) counts.set(s.category_id, (counts.get(s.category_id) ?? 0) + 1);

  return (cats.data as CategoryRow[]).map((c) => toCategory(c, counts.get(c.id) ?? 0, products.get(c.id) ?? 0)).sort(byName);
}

/** The big photo tiles: main categories, in their order, at most 10 (the mockup's two rows of 5). */
export function tileCategories(categories: Category[]): Category[] {
  return categories
    .filter((c) => c.isMain)
    .sort((a, b) => a.sort - b.sort || byName(a, b))
    .slice(0, 10);
}

export async function loadCategory(id: string): Promise<(Category & { subs: SubCategory[] }) | null> {
  const supabase = await createClient();
  const [cat, subs, products] = await Promise.all([
    supabase.from("categories").select(CATEGORY_COLUMNS).eq("id", id).is("deleted_at", null).maybeSingle(),
    supabase.from("sub_categories").select("id, name").eq("category_id", id).is("deleted_at", null),
    productCounts(),
  ]);
  if (cat.error) throw new Error(`Couldn't read the category: ${cat.error.message}`);
  if (subs.error) throw new Error(`Couldn't read sub-categories: ${subs.error.message}`);
  if (!cat.data) return null;
  const list = (subs.data as { id: string; name: string }[]).map((s) => ({ ...s, productCount: products.get(s.id) ?? 0 })).sort(byName);
  return { ...toCategory(cat.data as CategoryRow, list.length, products.get(id) ?? 0), subs: list };
}

export async function loadBrands(): Promise<Brand[]> {
  const supabase = await createClient();
  const [{ data, error }, products] = await Promise.all([
    supabase.from("brands").select("id, name").is("deleted_at", null),
    productCounts(),
  ]);
  if (error) throw new Error(`Couldn't read brands: ${error.message}`);
  return (data as { id: string; name: string }[]).map((b) => ({ ...b, productCount: products.get(b.id) ?? 0 })).sort(byName);
}

/** Every live sub-category with its category, for the product form's sub-category box. */
export async function loadSubCategories(): Promise<(SubCategory & { categoryId: string })[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("sub_categories").select("id, name, category_id").is("deleted_at", null);
  if (error) throw new Error(`Couldn't read sub-categories: ${error.message}`);
  return (data as { id: string; name: string; category_id: string }[])
    .map((s) => ({ id: s.id, name: s.name, categoryId: s.category_id, productCount: 0 }))
    .sort(byName);
}
