import "server-only";
import { io } from "next/cache";
import { cache } from "react";
import { canSeeCosts, loadAllCosts } from "./costs";
import { can } from "./permissions";
import { loadPictures } from "./pictures";
import type { Unit } from "./product-rules";
import { placeTotals, stockState, stockValue, type StockState } from "./stock-rules";
import { createClient } from "./supabase/server";
import { warnIfCut } from "./supabase/max-rows";

// Reading stock (T13). The database functions return nothing without "See
// stock" or "Move stock" (Super Admin has both), so a page can call them and
// show what comes back. Since T23 there are two places, the Main warehouse
// and the Showroom: the Stock page shows one, the Products and Categories
// pages add them up ("all").

/** A place that holds stock (T13, T23). Anyone logged in may read them. */
export type Place = {
  id: string;
  name: string;
  kind: "warehouse" | "showroom" | "shop" | "bag";
  isDefault: boolean;
  /** It sells at the counter (T23). */
  sellingOn: boolean;
  /** It charges VAT on sales, while the company switch is on (T23). */
  vatOn: boolean;
};

/** One place's id, or "all" for every place added up. */
export type PlaceChoice = string | "all";

/** One live size with its stock at the warehouse: plain values, so it can go to the browser. */
export type StockSize = {
  variantId: string;
  variantCode: string;
  size: string | null;
  unit: Unit;
  packSize: number;
  lowAt: number;
  /** Selling price in paisa, or null. */
  price: number | null;
  productId: string;
  productCode: string;
  productName: string;
  photoUrl: string | null;
  categoryId: string;
  categoryName: string;
  onHand: number;
  /** It has batches with an expiry date, so stock in must name one. */
  datedBatches: boolean;
  state: StockState;
};

/** A pile: one batch of a size (0 if empty), or the size's stock with no batch. */
export type StockPile = {
  variantId: string;
  batchId: string | null;
  batchNo: string | null;
  batchCode: string | null;
  expiresOn: string | null;
  qty: number;
};

export type Movement = {
  id: string;
  at: string;
  kind: "in" | "out" | "purchase" | "transfer" | "sale" | "return" | "adjust" | "write_off";
  /** "showroom" only on lines from before T23 (a transfer since). */
  reason: "showroom" | "given" | "sold" | "other" | null;
  note: string | null;
  qty: number;
  locationName: string;
  variantId: string;
  variantCode: string;
  size: string | null;
  unit: Unit;
  productId: string;
  productCode: string;
  productName: string;
  /** The product's photo, or its category's (pictures.ts). */
  photoUrl: string | null;
  batchNo: string | null;
  byName: string | null;
  /** For a purchase line (T15): our number of the bill it came from. */
  billId: string | null;
  billCode: string | null;
  /** For a transfer line (T23): the slip, and the place at its other end. */
  transferId: string | null;
  transferCode: string | null;
  otherPlace: string | null;
  /** For a sale line (T23b): the sale's bill number. */
  saleId: string | null;
  saleCode: string | null;
  /** For a write-off line (T14): the write-off's number. */
  writeOffId: string | null;
  writeOffCode: string | null;
  /** For a count correction (T18, kind "adjust"): the count's number. */
  countId: string | null;
  countCode: string | null;
};

type SizeRow = {
  variant_id: string; variant_code: string; size: string | null; unit: Unit; pack_size: number; low_stock_at: number;
  price_paisa: number | null; product_id: string; product_code: string; product_name: string; photo_path: string | null;
  category_id: string; category_name: string; on_hand: number | string; dated_batches: boolean;
};

export async function loadStockSizes(place: PlaceChoice): Promise<StockSize[]> {
  const supabase = await createClient();
  const [{ data, error }, picture] = await Promise.all([
    supabase.rpc("stock_sizes", place === "all" ? { p_all: true } : { p_location: place }),
    loadPictures(),
  ]);
  if (error) throw new Error(`Couldn't read stock: ${error.message}`);
  warnIfCut("stock_sizes", data);
  return (data as SizeRow[]).map((r) => {
    const onHand = Number(r.on_hand);
    return {
      variantId: r.variant_id, variantCode: r.variant_code, size: r.size, unit: r.unit, packSize: r.pack_size,
      lowAt: r.low_stock_at, price: r.price_paisa === null ? null : Number(r.price_paisa),
      productId: r.product_id, productCode: r.product_code, productName: r.product_name,
      photoUrl: picture(r.product_id), categoryId: r.category_id, categoryName: r.category_name,
      onHand, datedBatches: r.dated_batches, state: stockState(onHand, r.low_stock_at),
    };
  });
}

type PileRow = { variant_id: string; batch_id: string | null; batch_no: string | null; batch_code: string | null; expires_on: string | null; qty: number | string };

/** Every pile at one place: soonest expiry first (no date and no batch last). */
export async function loadStockPiles(place: string): Promise<StockPile[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("stock_piles", { p_location: place });
  if (error) throw new Error(`Couldn't read stock: ${error.message}`);
  return (data as PileRow[])
    .map((r) => ({
      variantId: r.variant_id, batchId: r.batch_id, batchNo: r.batch_no, batchCode: r.batch_code,
      expiresOn: r.expires_on, qty: Number(r.qty),
    }))
    .sort((a, b) => order(a).localeCompare(order(b)));
}

const order = (p: StockPile) => `${p.batchId === null ? "2" : p.expiresOn ? "0" + p.expiresOn : "1"}${p.batchCode ?? ""}`;

type MovementRow = {
  id: string; created_at: string; kind: Movement["kind"]; reason: Movement["reason"]; note: string | null; qty: number;
  location_name: string; variant_id: string; variant_code: string; size: string | null; unit: Unit;
  product_id: string; product_code: string; product_name: string; batch_no: string | null; created_by_name: string | null; bill_id: string | null; bill_code: string | null;
  transfer_id: string | null; transfer_code: string | null; other_place: string | null;
  sale_id: string | null; sale_code: string | null;
  write_off_id: string | null; write_off_code: string | null;
  count_id: string | null; count_code: string | null;
};

/** The newest stock lines first, at one place or all; of one product when given (T41). */
export async function loadMovements(limit = 50, place: PlaceChoice = "all", productId?: string): Promise<Movement[]> {
  const supabase = await createClient();
  const [{ data, error }, picture] = await Promise.all([
    supabase.rpc("stock_movement_list", {
      p_limit: limit,
      ...(place === "all" ? {} : { p_location: place }),
      ...(productId ? { p_product: productId } : {}),
    }),
    loadPictures(),
  ]);
  if (error) throw new Error(`Couldn't read stock movements: ${error.message}`);
  return (data as MovementRow[]).map((r) => ({
    id: r.id, at: r.created_at, kind: r.kind, reason: r.reason, note: r.note, qty: r.qty, locationName: r.location_name,
    variantId: r.variant_id, variantCode: r.variant_code, size: r.size, unit: r.unit,
    productId: r.product_id, productCode: r.product_code, productName: r.product_name, photoUrl: picture(r.product_id), batchNo: r.batch_no, byName: r.created_by_name, billId: r.bill_id, billCode: r.bill_code,
    transferId: r.transfer_id, transferCode: r.transfer_code, otherPlace: r.other_place,
    saleId: r.sale_id, saleCode: r.sale_code,
    writeOffId: r.write_off_id, writeOffCode: r.write_off_code,
    countId: r.count_id, countCode: r.count_code,
  }));
}

type PlaceRow = { id: string; name: string; kind: Place["kind"]; is_default: boolean; selling_on: boolean; vat_on: boolean; deleted_at: string | null };

/**
 * Every place, deleted ones too, read once per request: the live list
 * (loadPlaces) and old records' place names (loadPlaceNames) both come from it.
 */
const loadAllPlaces = cache(async (): Promise<PlaceRow[]> => {
  // The Supabase client reads the clock: render at request time (Settings has no other wait before it).
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("locations")
    .select("id, name, kind, is_default, selling_on, vat_on, deleted_at")
    .order("is_default", { ascending: false })
    .order("name");
  if (error) throw new Error(`Couldn't read the places: ${error.message}`);
  return data as PlaceRow[];
});

/** Every live place: the Main warehouse first, then by name. */
export async function loadPlaces(): Promise<Place[]> {
  return (await loadAllPlaces())
    .filter((r) => r.deleted_at === null)
    .map((r) => ({ id: r.id, name: r.name, kind: r.kind, isDefault: r.is_default, sellingOn: r.selling_on, vatOn: r.vat_on }));
}

/** Every place's name, deleted ones too (old sales and slips keep theirs). */
export async function loadPlaceNames(): Promise<Map<string, string>> {
  return new Map((await loadAllPlaces()).map((r) => [r.id, r.name]));
}

/**
 * One product's stock at each place that holds company stock (T41): the
 * default place and the showrooms that are on; external shops hold none.
 */
export async function loadProductStock(productId: string): Promise<{ id: string; name: string; onHand: number }[]> {
  const places = (await loadPlaces()).filter((p) => p.kind !== "shop");
  // shortcut: one stock_sizes call per place; make it one query when there are many showrooms.
  const sizes = await Promise.all(places.map((p) => loadStockSizes(p.id)));
  return placeTotals(places, new Map(places.map((p, i) => [p.id, sizes[i]])), productId);
}

/** May the logged-in person see stock? "See stock" or "Move stock". */
export async function canSeeStock(): Promise<boolean> {
  const [view, move] = await Promise.all([can("stock.view"), can("stock.move")]);
  return view || move;
}

/**
 * The sizes that ever came into a branch: the others aren't "out of stock"
 * there, they were never sent (the bell has the same rule). Null for Company
 * and for every place together, where every size counts.
 */
async function loadSeenAt(place: PlaceChoice): Promise<Set<string> | null> {
  if (place === "all" || (await loadPlaces()).some((p) => p.id === place && p.isDefault)) return null;
  const supabase = await createClient();
  // shortcut: reads every line that came in here, fine up to 10,000 lines at one branch; then make it a database function.
  const { data, error } = await supabase.from("stock_movements").select("variant_id").eq("location_id", place).gt("qty", 0);
  if (error) throw new Error(`Couldn't read stock: ${error.message}`);
  warnIfCut("loadSeenAt", data);
  return new Set(data.map((r) => r.variant_id as string));
}

export type StockSummary = {
  sizes: StockSize[];
  /** Total stock value in paisa: at cost for Prem Sir, at selling price for everyone else. */
  value: number;
  atCost: boolean;
  /** Sizes with stock but no price (left out of the value). */
  unpriced: number;
  low: StockSize[];
  out: StockSize[];
};

/**
 * Stock for the number cards; null without "See stock" or "Move stock". The
 * Stock page asks for one place, the Products and Categories pages for "all".
 */
export async function loadStockSummary(place: PlaceChoice = "all"): Promise<StockSummary | null> {
  if (!(await canSeeStock())) return null;
  const [sizes, atCost, allCosts, seen] = await Promise.all([loadStockSizes(place), canSeeCosts(), loadAllCosts(), loadSeenAt(place)]);
  const costs = atCost ? allCosts : null;
  const value = stockValue(sizes.map((s) => ({ onHand: s.onHand, unitPaisa: costs ? (costs.get(s.variantId) ?? null) : s.price })));
  return {
    sizes, value: value.paisa, atCost, unpriced: value.unpriced,
    low: sizes.filter((s) => s.state === "low"), out: sizes.filter((s) => s.state === "out" && (!seen || seen.has(s.variantId))),
  };
}
