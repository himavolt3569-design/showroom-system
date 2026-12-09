import "server-only";
import { nepalToday } from "./batches";
import { getMyPermissions } from "./permissions";
import { loadPictures } from "./pictures";
import type { QtyPrice, Unit } from "./product-rules";
import { createClient } from "./supabase/server";

// Scanning (T17): find_by_code() says what a code is (batch → size → maker's
// barcode → product). Anyone logged in may scan; stock on hand comes back
// only for people with "See stock" or "Move stock"; never cost.

export type ScanBatch = {
  id: string;
  code: string;
  batchNo: string;
  /** AD "2027-06-30", or null. */
  expiresOn: string | null;
  warrantyMonths: number | null;
  /** On hand in this batch, or null without stock permission. */
  qty: number | null;
};

export type ScanSize = {
  id: string;
  code: string;
  size: string | null;
  unit: Unit;
  /** Paisa, or null. */
  mrp: number | null;
  price: number | null;
  qtyPrices: QtyPrice[];
  barcode: string | null;
  /** Null without stock permission. */
  onHand: number | null;
  /** The earliest expiry still on the shelf (AD), or null. */
  nextExpiry: string | null;
  batches: ScanBatch[];
};

export type ScanFound = {
  match: "batch" | "size" | "maker" | "product";
  code: string;
  variantId: string | null;
  batchId: string | null;
  seeStock: boolean;
  product: { id: string; code: string; name: string; photoUrl: string | null; warnDays: number };
  sizes: ScanSize[];
};

export type ScanResult = ScanFound | { match: "deleted"; code: string; productName: string } | { match: null; code: string };

/** What the scan card may offer, from the person's permissions. */
export type ScanAllowed = { openProduct: boolean; printLabels: boolean; moveStock: boolean; addBarcode: boolean; /** T23b: "Make sales" opens the counter with the item. */ sell: boolean };

type Row = {
  match: ScanResult["match"]; code: string; product_name?: string; variant_id?: string | null; batch_id?: string | null; see_stock?: boolean;
  product?: { id: string; code: string; name: string; photo_path: string | null; expiry_warn_days: number };
  sizes?: {
    id: string; code: string; size: string | null; unit: Unit; mrp_paisa: number | null; price_paisa: number | null;
    qty_prices: QtyPrice[]; barcode: string | null; on_hand: number | null; next_expiry: string | null;
    batches: { id: string; code: string; batch_no: string; expires_on: string | null; warranty_months: number | null; qty: number | null }[];
  }[];
};

const num = (v: number | string | null | undefined) => (v === null || v === undefined ? null : Number(v));

/** Looks a tidied code up. */
export async function findByCode(code: string): Promise<ScanResult> {
  const supabase = await createClient();
  const [{ data, error }, picture] = await Promise.all([supabase.rpc("find_by_code", { p_code: code }), loadPictures()]);
  if (error) throw new Error(`Couldn't look the code up: ${error.message}`);
  const r = data as Row | null;
  if (!r || r.match === null) return { match: null, code };
  if (r.match === "deleted") return { match: "deleted", code: r.code, productName: r.product_name ?? "" };
  const p = r.product!;
  return {
    match: r.match,
    code: r.code,
    variantId: r.variant_id ?? null,
    batchId: r.batch_id ?? null,
    seeStock: Boolean(r.see_stock),
    product: { id: p.id, code: p.code, name: p.name, photoUrl: picture(p.id), warnDays: p.expiry_warn_days },
    sizes: (r.sizes ?? []).map((s) => ({
      id: s.id, code: s.code, size: s.size, unit: s.unit, mrp: num(s.mrp_paisa), price: num(s.price_paisa),
      qtyPrices: s.qty_prices ?? [], barcode: s.barcode, onHand: num(s.on_hand), nextExpiry: s.next_expiry,
      batches: s.batches.map((b) => ({
        id: b.id, code: b.code, batchNo: b.batch_no, expiresOn: b.expires_on, warrantyMonths: b.warranty_months, qty: num(b.qty),
      })),
    })),
  };
}

export async function scanAllowed(): Promise<ScanAllowed> {
  const mine = await getMyPermissions();
  return {
    openProduct: mine.has("products.view") || mine.has("products.edit"),
    printLabels: mine.has("barcodes.print"),
    moveStock: mine.has("stock.move"),
    addBarcode: mine.has("products.edit"),
    sell: mine.has("sales.create"),
  };
}

export { nepalToday };
