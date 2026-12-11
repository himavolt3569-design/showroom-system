import "server-only";
import { getCurrentUser } from "./auth";
import type { CountItem, CountStatus } from "./count-rules";
import { can } from "./permissions";
import { loadPictures, type ItemPreview } from "./pictures";
import type { Unit } from "./product-rules";
import { createClient } from "./supabase/server";

// Stock counts (T18). Counted by people with "Count stock" (stock.count);
// approved by Super Admin or someone given "Approve write-offs"
// (writeoffs.approve). The database decides who reads what
// (stock_count_list(), stock_count_lines(), stock_count_missing(),
// count_items()).

/** May the logged-in person start and scan counts? */
export const canCount = () => can("stock.count");
/** May they approve or refuse counts (never their own)? Super Admin always may. */
export const canApproveCounts = () => can("writeoffs.approve");

export type StockCount = {
  id: string;
  code: string;
  status: CountStatus;
  note: string | null;
  placeId: string;
  placeName: string;
  categoryId: string | null;
  categoryName: string | null;
  startedBy: string | null;
  startedByName: string | null;
  startedAt: string;
  sentBy: string | null;
  sentByName: string | null;
  sentAt: string | null;
  decidedBy: string | null;
  decidedByName: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  /** Piles counted, pieces counted, piles that differ from the books, pieces over and short. */
  lines: number;
  pieces: number;
  differences: number;
  extra: number;
  missing: number;
  /** The newest three counted, with pictures, for the list. */
  preview: ItemPreview[];
};

type CountRow = {
  id: string; code: string; status: CountStatus; note: string | null;
  location_id: string; location_name: string; category_id: string | null; category_name: string | null;
  started_by: string | null; started_by_name: string | null; started_at: string;
  sent_by: string | null; sent_by_name: string | null; sent_at: string | null;
  decided_by: string | null; decided_by_name: string | null; decided_at: string | null; decision_note: string | null;
  lines: number; pieces: number | string; differences: number; extra: number | string; missing: number | string;
  preview: { product_id: string; product_name: string; size: string | null; unit: Unit; qty: number }[];
};

async function readList(limit: number, id?: string): Promise<StockCount[]> {
  await getCurrentUser();
  const supabase = await createClient();
  const [{ data, error }, picture] = await Promise.all([
    supabase.rpc("stock_count_list", { p_limit: limit, ...(id ? { p_id: id } : {}) }),
    loadPictures(),
  ]);
  if (error) throw new Error(`Couldn't read stock counts: ${error.message}`);
  return (data as CountRow[]).map((r) => ({
    id: r.id, code: r.code, status: r.status, note: r.note,
    placeId: r.location_id, placeName: r.location_name, categoryId: r.category_id, categoryName: r.category_name,
    startedBy: r.started_by, startedByName: r.started_by_name, startedAt: r.started_at,
    sentBy: r.sent_by, sentByName: r.sent_by_name, sentAt: r.sent_at,
    decidedBy: r.decided_by, decidedByName: r.decided_by_name, decidedAt: r.decided_at, decisionNote: r.decision_note,
    lines: r.lines, pieces: Number(r.pieces), differences: r.differences, extra: Number(r.extra), missing: Number(r.missing),
    preview: r.preview.map((p) => ({ productName: p.product_name, size: p.size, qty: p.qty, photoUrl: picture(p.product_id) })),
  }));
}

/** Counts the person may read: open and waiting first, then newest started. */
export const loadCounts = (limit = 500) => readList(limit);

/** How many counts wait for a decision (the Dashboard's "Needs Your OK"): a count, not the rows. */
export async function countWaitingCounts(): Promise<number> {
  await getCurrentUser();
  const supabase = await createClient();
  const { count, error } = await supabase.from("stock_counts").select("id", { count: "exact", head: true }).eq("status", "waiting");
  if (error) throw new Error(`Couldn't count stock counts: ${error.message}`);
  return count ?? 0;
}

/** One count, or null if it isn't there (or not theirs to read). */
export async function loadCount(id: string): Promise<StockCount | null> {
  const [count] = await readList(1, id);
  return count ?? null;
}

/** A counted pile, with the books' number when it was last counted. */
export type CountLine = {
  id: string;
  variantId: string;
  variantCode: string;
  size: string | null;
  unit: Unit;
  productId: string;
  productCode: string;
  productName: string;
  photoUrl: string | null;
  batchId: string | null;
  batchNo: string | null;
  batchCode: string | null;
  expiresOn: string | null;
  counted: number;
  system: number;
  difference: number;
  countedBy: string | null;
  countedByName: string | null;
  countedAt: string;
  /** Its "adjust" stock line is in (approved, with a difference). */
  adjusted: boolean;
};

type LineRow = {
  id: string; variant_id: string; variant_code: string; size: string | null; unit: Unit;
  product_id: string; product_code: string; product_name: string;
  batch_id: string | null; batch_no: string | null; batch_code: string | null; expires_on: string | null;
  counted_qty: number; system_qty: number | string; difference: number | string;
  counted_by: string | null; counted_by_name: string | null; counted_at: string; adjusted: boolean;
};

const day = (v: string | null) => (v ? v.slice(0, 10) : null);

/** The live lines of a count, newest counted first. */
export async function loadCountLines(countId: string): Promise<CountLine[]> {
  await getCurrentUser();
  const supabase = await createClient();
  const [{ data, error }, picture] = await Promise.all([
    supabase.rpc("stock_count_lines", { p_count: countId }),
    loadPictures(),
  ]);
  if (error) throw new Error(`Couldn't read the count's lines: ${error.message}`);
  return (data as LineRow[]).map((r) => ({
    id: r.id, variantId: r.variant_id, variantCode: r.variant_code, size: r.size, unit: r.unit,
    productId: r.product_id, productCode: r.product_code, productName: r.product_name, photoUrl: picture(r.product_id),
    batchId: r.batch_id, batchNo: r.batch_no, batchCode: r.batch_code, expiresOn: day(r.expires_on),
    counted: r.counted_qty, system: Number(r.system_qty), difference: Number(r.difference),
    countedBy: r.counted_by, countedByName: r.counted_by_name, countedAt: r.counted_at, adjusted: r.adjusted,
  }));
}

/** A pile with stock at the count's place that wasn't counted (yet). */
export type MissingPile = {
  variantId: string;
  variantCode: string;
  size: string | null;
  unit: Unit;
  productId: string;
  productName: string;
  photoUrl: string | null;
  batchId: string | null;
  batchNo: string | null;
  expiresOn: string | null;
  qty: number;
};

type MissingRow = {
  variant_id: string; variant_code: string; size: string | null; unit: Unit;
  product_id: string; product_code: string; product_name: string;
  batch_id: string | null; batch_no: string | null; batch_code: string | null; expires_on: string | null; qty: number | string;
};

/** What wasn't counted: empty once the count is closed. */
export async function loadCountMissing(countId: string): Promise<MissingPile[]> {
  await getCurrentUser();
  const supabase = await createClient();
  const [{ data, error }, picture] = await Promise.all([
    supabase.rpc("stock_count_missing", { p_count: countId }),
    loadPictures(),
  ]);
  if (error) throw new Error(`Couldn't read what wasn't counted: ${error.message}`);
  return (data as MissingRow[]).map((r) => ({
    variantId: r.variant_id, variantCode: r.variant_code, size: r.size, unit: r.unit,
    productId: r.product_id, productName: r.product_name, photoUrl: picture(r.product_id),
    batchId: r.batch_id, batchNo: r.batch_no, expiresOn: day(r.expires_on), qty: Number(r.qty),
  }));
}

type ItemRow = {
  variant_id: string; variant_code: string; barcode: string | null; size: string | null; unit: Unit; sort: number;
  product_id: string; product_code: string; product_name: string;
  batches: { id: string; code: string; batch_no: string; expires_on: string | null }[];
  loose_ok: boolean;
};

/** Every size that can be counted in this count, with its codes and batches. No quantities. */
export async function loadCountItems(countId: string): Promise<CountItem[]> {
  await getCurrentUser();
  const supabase = await createClient();
  const [{ data, error }, picture] = await Promise.all([
    supabase.rpc("count_items", { p_count: countId }),
    loadPictures(),
  ]);
  if (error) throw new Error(`Couldn't read the items to count: ${error.message}`);
  return (data as ItemRow[]).map((r) => ({
    variantId: r.variant_id, variantCode: r.variant_code, barcode: r.barcode, size: r.size, unit: r.unit,
    productId: r.product_id, productCode: r.product_code, productName: r.product_name, photoUrl: picture(r.product_id),
    batches: r.batches.map((b) => ({ id: b.id, code: b.code, batchNo: b.batch_no, expiresOn: day(b.expires_on) })),
    looseOk: r.loose_ok,
  }));
}
