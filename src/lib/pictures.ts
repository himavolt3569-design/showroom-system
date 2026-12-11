import "server-only";
import { cache } from "react";
import { getCurrentUser } from "./auth";
import { photoUrl } from "./photo-search";
import type { Unit } from "./product-rules";
import { createAdminClient } from "./supabase/admin";
import { createClient } from "./supabase/server";
import { warnIfCut } from "./supabase/max-rows";

// The picture shown beside a product wherever it is listed (developer,
// 2026-12-09: "if there is product and category, show the image"): the
// product's own photo, or else its category's photo, or else none. Photos are
// public files of the catalog (never cost or stock), so they are read with the
// secret key for anyone logged in, once per request.

/** By product id or product code (P0001). */
export type PictureOf = (productIdOrCode: string) => string | null;

/** The product's own photo, else its category's (null when neither has one). */
export function pickPicture(own: string | null, category: string | null): string | null {
  return photoUrl(own, "products") ?? photoUrl(category, "categories");
}

/** productId → picture, for every product (deleted ones too, for old lines). */
export const loadPictures = cache(async (): Promise<PictureOf> => {
  await getCurrentUser();
  const admin = createAdminClient();
  const { data, error } = await admin.from("products").select("id, code, photo_path, categories(photo_path)");
  if (error) throw new Error(`Couldn't read product photos: ${error.message}`);
  warnIfCut("loadPictures", data);
  const map = new Map<string, string | null>();
  for (const p of data as unknown as { id: string; code: string; photo_path: string | null; categories: { photo_path: string | null } | null }[]) {
    const picture = pickPicture(p.photo_path, p.categories?.photo_path ?? null);
    map.set(p.id, picture);
    map.set(p.code, picture);
  }
  return (key) => map.get(key) ?? null;
});

// ------------------------------------------------- What a slip or bill holds

/** One item of a slip or bill, for showing in a list row (name, size, picture). */
export type ItemPreview = { productName: string; size: string | null; qty: number; photoUrl: string | null };

export type SizeName = { productId: string; productName: string; size: string | null; code: string; unit: Unit };

/** sizeId → product name, size, code and unit, for every size (deleted ones too, for old slips, bills and sales). */
export const loadSizeNames = cache(async (): Promise<Map<string, SizeName>> => {
  await getCurrentUser();
  const admin = createAdminClient();
  const { data, error } = await admin.from("product_variants").select("id, code, size, unit, product_id, products(name)");
  if (error) throw new Error(`Couldn't read product names: ${error.message}`);
  warnIfCut("loadSizeNames", data);
  const map = new Map<string, SizeName>();
  for (const v of data as unknown as { id: string; code: string; size: string | null; unit: Unit; product_id: string; products: { name: string } | null }[]) {
    map.set(v.id, { productId: v.product_id, productName: v.products?.name ?? "—", size: v.size, code: v.code, unit: v.unit });
  }
  return map;
});

/**
 * The items of each listed slip or bill, in their own order. The item rows are
 * read as the logged-in person, so the table's own rules (RLS) decide who sees
 * them; only the names and pictures come from the catalog.
 */
export async function loadItemPreviews(
  from:
    | { table: "stock_transfer_items"; parent: "transfer_id" }
    | { table: "purchase_bill_items"; parent: "bill_id" }
    | { table: "sale_items"; parent: "sale_id" },
  ids: string[],
): Promise<Map<string, ItemPreview[]>> {
  const out = new Map<string, ItemPreview[]>();
  if (ids.length === 0) return out;
  const supabase = await createClient();
  const [items, preview] = await Promise.all([
    supabase.from(from.table).select(`${from.parent}, variant_id, qty, sort`).in(from.parent, ids).order("sort"),
    itemPreviewer(),
  ]);
  if (items.error) throw new Error(`Couldn't read the items: ${items.error.message}`);
  for (const row of items.data as unknown as Record<string, string | number>[]) {
    const parent = String(row[from.parent]);
    out.set(parent, [...(out.get(parent) ?? []), ...preview([{ variant_id: String(row.variant_id), qty: row.qty }])]);
  }
  return out;
}

/** Turns item rows (size and quantity) into list previews with names and pictures. */
export async function itemPreviewer(): Promise<(rows: readonly { variant_id: string; qty: number | string }[]) => ItemPreview[]> {
  const [names, picture] = await Promise.all([loadSizeNames(), loadPictures()]);
  return (rows) =>
    rows.map((row) => {
      const name = names.get(row.variant_id);
      return { productName: name?.productName ?? "—", size: name?.size ?? null, qty: Number(row.qty), photoUrl: name ? picture(name.productId) : null };
    });
}
