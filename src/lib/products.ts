import "server-only";
import type { QtyPrice, Unit } from "./product-rules";
import { photoUrl, type PhotoCredit } from "./photo-search";
import { pickPicture } from "./pictures";
import { createClient } from "./supabase/server";
import { warnIfCut } from "./supabase/max-rows";

// Reading products and their sizes (T9). Runs as the logged-in person, so RLS
// decides: "See products" or "Add and edit products" (T6). Only live rows;
// deleted ones are under Settings → Records → Deleted items.

export type ProductSize = {
  id: string;
  code: string;
  size: string | null;
  unit: Unit;
  packSize: number;
  mrp: number | null;
  price: number | null;
  qtyPrices: QtyPrice[];
  barcode: string | null;
  /** Low on stock at or below this many (T13). */
  lowStockAt: number;
  /** The rupee price every external shop pays (T34); null = MRP minus a percentage. */
  shopPrice: number | null;
};

export type Product = {
  id: string;
  code: string;
  name: string;
  categoryId: string;
  categoryName: string;
  subCategoryId: string | null;
  subCategoryName: string | null;
  brandId: string | null;
  brandName: string | null;
  description: string | null;
  commissionPct: number | null;
  /** Batches show as "Expiring soon" this many days before they expire (T12). */
  expiryWarnDays: number;
  /** Public link to its photo, or null. */
  photoUrl: string | null;
  /** What lists show: its own photo, else its category's (pictures.ts). */
  pictureUrl: string | null;
  /** Where an online photo came from; null for an upload or no photo. */
  photoCredit: PhotoCredit | null;
  sizes: ProductSize[];
};

type SizeRow = {
  id: string; code: string; size: string | null; unit: Unit; pack_size: number; mrp_paisa: number | null;
  price_paisa: number | null; qty_prices: QtyPrice[]; barcode: string | null; sort: number; low_stock_at: number;
  shop_price_paisa: number | null;
};
type ProductRow = {
  id: string; code: string; name: string; category_id: string; sub_category_id: string | null; brand_id: string | null;
  description: string | null; commission_pct: number | string | null; expiry_warn_days: number; photo_path: string | null; photo_credit: PhotoCredit | null;
  categories: { name: string; photo_path: string | null } | null; sub_categories: { name: string } | null; brands: { name: string } | null;
  product_variants: SizeRow[];
};

const COLUMNS = `id, code, name, category_id, sub_category_id, brand_id, description, commission_pct, expiry_warn_days, photo_path, photo_credit,
  categories(name, photo_path), sub_categories(name), brands(name),
  product_variants(id, code, size, unit, pack_size, mrp_paisa, price_paisa, qty_prices, barcode, sort, low_stock_at, shop_price_paisa)`;

function toProduct(row: ProductRow): Product {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    categoryId: row.category_id,
    categoryName: row.categories?.name ?? "—",
    subCategoryId: row.sub_category_id,
    subCategoryName: row.sub_categories?.name ?? null,
    brandId: row.brand_id,
    brandName: row.brands?.name ?? null,
    description: row.description,
    commissionPct: row.commission_pct === null ? null : Number(row.commission_pct),
    expiryWarnDays: row.expiry_warn_days,
    photoUrl: photoUrl(row.photo_path, "products"),
    pictureUrl: pickPicture(row.photo_path, row.categories?.photo_path ?? null),
    photoCredit: row.photo_credit,
    sizes: [...row.product_variants]
      .sort((a, b) => a.sort - b.sort)
      .map((v) => ({
        id: v.id, code: v.code, size: v.size, unit: v.unit, packSize: v.pack_size,
        mrp: v.mrp_paisa === null ? null : Number(v.mrp_paisa),
        price: v.price_paisa === null ? null : Number(v.price_paisa),
        qtyPrices: v.qty_prices, barcode: v.barcode, lowStockAt: v.low_stock_at,
        shopPrice: v.shop_price_paisa === null ? null : Number(v.shop_price_paisa),
      })),
  };
}

/** Every live product with its live sizes, A–Z. */
export async function loadProducts(): Promise<Product[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("products")
    .select(COLUMNS)
    .is("deleted_at", null)
    .is("product_variants.deleted_at", null)
    .order("name");
  if (error) throw new Error(`Couldn't read products: ${error.message}`);
  return (data as unknown as ProductRow[]).map(toProduct);
}

export async function loadProduct(id: string): Promise<Product | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("products")
    .select(COLUMNS)
    .eq("id", id)
    .is("deleted_at", null)
    .is("product_variants.deleted_at", null)
    .maybeSingle();
  if (error) throw new Error(`Couldn't read the product: ${error.message}`);
  return data ? toProduct(data as unknown as ProductRow) : null;
}

/** Live products per category, sub-category and brand (one map, ids don't clash). */
export async function productCounts(): Promise<Map<string, number>> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("products").select("category_id, sub_category_id, brand_id").is("deleted_at", null);
  if (error) throw new Error(`Couldn't count products: ${error.message}`);
  warnIfCut("productCounts", data);
  const counts = new Map<string, number>();
  const add = (id: string | null) => {
    if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
  };
  for (const p of data as { category_id: string; sub_category_id: string | null; brand_id: string | null }[]) {
    add(p.category_id);
    add(p.sub_category_id);
    add(p.brand_id);
  }
  return counts;
}

/** Lowest and highest selling price of a product's sizes, in paisa; null when none is priced. */
export function priceRange(product: Pick<Product, "sizes">): { low: number; high: number } | null {
  const prices = product.sizes.map((s) => s.price).filter((p): p is number => p !== null);
  if (!prices.length) return null;
  return { low: Math.min(...prices), high: Math.max(...prices) };
}

/** A row of the Product List: plain values only, so it can go to the browser. */
export type ListedProduct = {
  id: string;
  code: string;
  name: string;
  categoryId: string;
  categoryName: string;
  subCategoryId: string | null;
  brandId: string | null;
  brandName: string | null;
  sizeCount: number;
  photoUrl: string | null;
  /** Lowest and highest selling price, in paisa; null when no size is priced. */
  low: number | null;
  high: number | null;
  /** All its sizes on hand at the warehouse (T13); null when the person can't see stock. */
  stock: number | null;
};

/** `stock`: on hand per size id (from loadStockSummary), or null when the person can't see stock. */
export function listed(products: Product[], stock: Map<string, number> | null = null): ListedProduct[] {
  return products.map((p) => {
    const range = priceRange(p);
    return {
      id: p.id, code: p.code, name: p.name, categoryId: p.categoryId, categoryName: p.categoryName,
      subCategoryId: p.subCategoryId, brandId: p.brandId, brandName: p.brandName,
      sizeCount: p.sizes.length, photoUrl: p.pictureUrl, low: range?.low ?? null, high: range?.high ?? null,
      stock: stock ? p.sizes.reduce((sum, s) => sum + (stock.get(s.id) ?? 0), 0) : null,
    };
  });
}
