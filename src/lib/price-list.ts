import "server-only";
import { io } from "next/cache";
import { pickPicture } from "./pictures";
import { isPriceToken, type PriceRow } from "./price-list-rules";
import type { QtyPrice, Unit } from "./product-rules";
import { createClient } from "./supabase/server";
import { warnIfCut } from "./supabase/max-rows";

// Readers for the price list (T19). The SQL functions never return cost, stock,
// supplier or commission, so none can leak from here.

type DbRow = {
  variant_id: string; variant_code: string; size: string | null; unit: Unit; pack_size: number | string;
  mrp_paisa: number | string; price_paisa: number | string; qty_prices: QtyPrice[] | null;
  product_id: string; product_code: string; product_name: string; product_photo: string | null;
  category_id: string; category_name: string; category_photo: string | null;
  brand_id: string | null; brand_name: string | null;
};

function toRows(data: DbRow[] | null): PriceRow[] {
  // Keep the reader's order: it is already sorted by category.
  return (data ?? []).map((r) => ({
    variantId: r.variant_id,
    variantCode: r.variant_code,
    size: r.size,
    unit: r.unit,
    packSize: Number(r.pack_size),
    mrp: Number(r.mrp_paisa),
    price: Number(r.price_paisa),
    qtyPrices: r.qty_prices ?? [],
    productId: r.product_id,
    productCode: r.product_code,
    productName: r.product_name,
    photoUrl: pickPicture(r.product_photo, r.category_photo),
    categoryId: r.category_id,
    categoryName: r.category_name,
    brandId: r.brand_id,
    brandName: r.brand_name,
  }));
}

/** The whole price list, for someone logged in with See price list (the database checks it). */
export async function loadPriceList(): Promise<PriceRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("price_list_items");
  if (error) throw new Error(`Couldn't load the price list: ${error.message}`);
  warnIfCut("price_list_items", data);
  return toRows(data as DbRow[] | null);
}

export type PublicPriceList = {
  rows: PriceRow[];
  company: { name: string | null; address: string | null; phone: string | null };
};

/** The list behind the public link. No login needed. Null when the link is wrong or switched off. */
export async function loadPublicPriceList(token: string): Promise<PublicPriceList | null> {
  if (!isPriceToken(token)) return null;
  // A logged-in visitor's Supabase client reads the clock (token expiry) as it
  // is created: render at request time (Next.js docs: functions/io.md).
  await io();
  const supabase = await createClient();
  const [items, company] = await Promise.all([
    supabase.rpc("public_price_list", { p_token: token }),
    supabase.rpc("public_price_company", { p_token: token }),
  ]);
  if (items.error || company.error) {
    console.error("loadPublicPriceList:", items.error?.message ?? company.error?.message);
    return null;
  }
  warnIfCut("public_price_list", items.data);
  const rows = toRows(items.data as DbRow[] | null);
  const c = (company.data as { name: string | null; address: string | null; phone: string | null }[] | null)?.[0];
  // A wrong or switched-off link gives no company row.
  if (!c) return null;
  return { rows, company: { name: c.name, address: c.address, phone: c.phone } };
}

/** The share link's state. The token is null for staff while the link is off. */
export async function loadPriceLink(): Promise<{ token: string | null; isOn: boolean }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("price_link");
  if (error) throw new Error(`Couldn't load the price link: ${error.message}`);
  const r = (data as { token: string | null; is_on: boolean }[] | null)?.[0];
  return { token: r?.token ?? null, isOn: r?.is_on ?? false };
}
