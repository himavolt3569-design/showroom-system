import "server-only";
import { canSeeCosts, loadCosts } from "./costs";
import { can } from "./permissions";
import { photoUrl } from "./photo-search";
import type { Unit } from "./product-rules";
import { stockState, stockValue, type StockState } from "./stock-rules";
import { createClient } from "./supabase/server";

// Reading stock (T13). The database functions return nothing without "See
// stock" or "Move stock" (Super Admin has both), so a page can call them and
// show what comes back. Stock is at the Main warehouse for now (the default
// place); showrooms and shops come in Phase 2.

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
  reason: "showroom" | "given" | "other" | null;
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
  batchNo: string | null;
  byName: string | null;
  /** For a purchase line (T15): our number of the bill it came from. */
  billCode: string | null;
};

type SizeRow = {
  variant_id: string; variant_code: string; size: string | null; unit: Unit; pack_size: number; low_stock_at: number;
  price_paisa: number | null; product_id: string; product_code: string; product_name: string; photo_path: string | null;
  category_id: string; category_name: string; on_hand: number | string; dated_batches: boolean;
};

export async function loadStockSizes(): Promise<StockSize[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("stock_sizes");
  if (error) throw new Error(`Couldn't read stock: ${error.message}`);
  return (data as SizeRow[]).map((r) => {
    const onHand = Number(r.on_hand);
    return {
      variantId: r.variant_id, variantCode: r.variant_code, size: r.size, unit: r.unit, packSize: r.pack_size,
      lowAt: r.low_stock_at, price: r.price_paisa === null ? null : Number(r.price_paisa),
      productId: r.product_id, productCode: r.product_code, productName: r.product_name,
      photoUrl: photoUrl(r.photo_path, "products"), categoryId: r.category_id, categoryName: r.category_name,
      onHand, datedBatches: r.dated_batches, state: stockState(onHand, r.low_stock_at),
    };
  });
}

type PileRow = { variant_id: string; batch_id: string | null; batch_no: string | null; batch_code: string | null; expires_on: string | null; qty: number | string };

/** Every pile at the warehouse: soonest expiry first (no date and no batch last). */
export async function loadStockPiles(): Promise<StockPile[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("stock_piles");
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
  product_id: string; product_code: string; product_name: string; batch_no: string | null; created_by_name: string | null; bill_code: string | null;
};

/** The newest stock lines first. */
export async function loadMovements(limit = 50): Promise<Movement[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("stock_movement_list", { p_limit: limit });
  if (error) throw new Error(`Couldn't read stock movements: ${error.message}`);
  return (data as MovementRow[]).map((r) => ({
    id: r.id, at: r.created_at, kind: r.kind, reason: r.reason, note: r.note, qty: r.qty, locationName: r.location_name,
    variantId: r.variant_id, variantCode: r.variant_code, size: r.size, unit: r.unit,
    productId: r.product_id, productCode: r.product_code, productName: r.product_name, batchNo: r.batch_no, byName: r.created_by_name, billCode: r.bill_code,
  }));
}

/** The name of the place the Stock page shows (Main warehouse). */
export async function loadDefaultLocationName(): Promise<string | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("locations").select("name").eq("is_default", true).is("deleted_at", null).maybeSingle();
  if (error) throw new Error(`Couldn't read the warehouse: ${error.message}`);
  return (data as { name: string } | null)?.name ?? null;
}

/** May the logged-in person see stock? "See stock" or "Move stock". */
export async function canSeeStock(): Promise<boolean> {
  const [view, move] = await Promise.all([can("stock.view"), can("stock.move")]);
  return view || move;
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

/** Stock for the number cards (Products, Categories, Stock pages); null without "See stock" or "Move stock". */
export async function loadStockSummary(): Promise<StockSummary | null> {
  if (!(await canSeeStock())) return null;
  const [sizes, atCost] = await Promise.all([loadStockSizes(), canSeeCosts()]);
  const costs = atCost ? await loadCosts(sizes.map((s) => s.variantId)) : null;
  const value = stockValue(sizes.map((s) => ({ onHand: s.onHand, unitPaisa: costs ? (costs.get(s.variantId) ?? null) : s.price })));
  return {
    sizes, value: value.paisa, atCost, unpriced: value.unpriced,
    low: sizes.filter((s) => s.state === "low"), out: sizes.filter((s) => s.state === "out"),
  };
}
