import "server-only";
import { loadItemPreviews, loadPictures, type ItemPreview } from "./pictures";
import type { Unit } from "./product-rules";
import { loadPlaces, loadStockPiles, loadStockSizes, type Place, type StockPile, type StockSize } from "./stock";
import { createClient } from "./supabase/server";

// Transfer slips (T23): stock sent from one place to another, e.g. Main
// warehouse → Showroom. The database functions return nothing without "See
// stock" or "Move stock"; sending needs "Move stock" (transfer_stock()).

export type Transfer = {
  id: string;
  code: string;
  at: string;
  fromId: string;
  fromName: string;
  toId: string;
  toName: string;
  note: string | null;
  itemCount: number;
  qtyTotal: number;
  byName: string | null;
  /** What the slip carries, in its own order (name, size, picture). */
  items: ItemPreview[];
};

export type TransferLine = {
  id: string;
  variantId: string;
  variantCode: string;
  size: string | null;
  unit: Unit;
  productId: string;
  productCode: string;
  productName: string;
  photoUrl: string | null;
  /** The product's "warn before expiry" days (T12). */
  warnDays: number;
  batchId: string | null;
  batchNo: string | null;
  batchCode: string | null;
  expiresOn: string | null;
  qty: number;
};

type TransferRow = {
  id: string; code: string; created_at: string; from_id: string; from_name: string; to_id: string; to_name: string;
  note: string | null; item_count: number; qty_total: number | string; created_by_name: string | null;
};

const toTransfer = (r: TransferRow): Transfer => ({
  id: r.id, code: r.code, at: r.created_at, fromId: r.from_id, fromName: r.from_name, toId: r.to_id, toName: r.to_name,
  note: r.note, itemCount: r.item_count, qtyTotal: Number(r.qty_total), byName: r.created_by_name, items: [],
});

/** The newest slips first. */
export async function loadTransfers(limit = 100): Promise<Transfer[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("stock_transfer_list", { p_limit: limit });
  if (error) throw new Error(`Couldn't read transfers: ${error.message}`);
  const transfers = (data as TransferRow[]).map(toTransfer);
  const items = await loadItemPreviews({ table: "stock_transfer_items", parent: "transfer_id" }, transfers.map((t) => t.id));
  return transfers.map((t) => ({ ...t, items: items.get(t.id) ?? [] }));
}

type LineRow = {
  item_id: string; variant_id: string; variant_code: string; size: string | null; unit: Unit;
  product_id: string; product_code: string; product_name: string; photo_path: string | null; expiry_warn_days: number;
  batch_id: string | null; batch_no: string | null; batch_code: string | null; expires_on: string | null; qty: number;
};

/** One slip and its items, or null if there is no such slip (or no permission). */
export async function loadTransfer(id: string): Promise<{ transfer: Transfer; lines: TransferLine[] } | null> {
  const supabase = await createClient();
  const [head, lines, picture] = await Promise.all([
    supabase.rpc("stock_transfer_list", { p_limit: 1, p_id: id }),
    supabase.rpc("stock_transfer_lines", { p_id: id }),
    loadPictures(),
  ]);
  if (head.error) throw new Error(`Couldn't read the transfer: ${head.error.message}`);
  if (lines.error) throw new Error(`Couldn't read the transfer: ${lines.error.message}`);
  const row = (head.data as TransferRow[])[0];
  if (!row) return null;
  return {
    transfer: toTransfer(row),
    lines: (lines.data as LineRow[]).map((r) => ({
      id: r.item_id, variantId: r.variant_id, variantCode: r.variant_code, size: r.size, unit: r.unit,
      productId: r.product_id, productCode: r.product_code, productName: r.product_name, photoUrl: picture(r.product_id), warnDays: r.expiry_warn_days,
      batchId: r.batch_id, batchNo: r.batch_no, batchCode: r.batch_code, expiresOn: r.expires_on, qty: r.qty,
    })),
  };
}

/** For the New transfer form: the places, every size, and the piles at each place. */
export async function loadTransferChoices(): Promise<{ places: Place[]; sizes: StockSize[]; piles: Record<string, StockPile[]> }> {
  const [places, sizes] = await Promise.all([loadPlaces(), loadStockSizes("all")]);
  const piles = await Promise.all(places.map((p) => loadStockPiles(p.id)));
  return { places, sizes, piles: Object.fromEntries(places.map((p, i) => [p.id, piles[i]])) };
}
