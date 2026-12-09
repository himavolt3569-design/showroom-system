// Checks for the Stock in / Stock out form (T13). The database has the same
// rules (supabase/migrations/*_stock.sql: stock_movement_check, move_stock).
// The form sends text as typed; this turns it into what move_stock() takes.

import { DEFAULT_LOW_STOCK, MAX_MOVE_QTY, mayTakeOut } from "../stock-rules";
import { checkBatch } from "./batch";

export const NOTE_MAX = 300;
/**
 * Stock out reasons for new lines. "Sent to showroom" (old lines only) is a
 * transfer since T23; "Sold" only where the place doesn't sell at the counter.
 */
export const OUT_REASONS = ["given", "sold", "other"] as const;
export type OutReason = (typeof OUT_REASONS)[number];

export type StockMoveForm = {
  kind: "in" | "out";
  /** The place (T23): the Main warehouse or the Showroom. */
  locationId: string;
  variantId: string;
  /**
   * Stock in: "" (no batch), a batch id, or "new" (add one with the fields below).
   * Stock out: "none" (the pile with no batch) or a batch id.
   */
  batch: string;
  newBatchNo: string;
  newExpiresOn: string;
  newWarranty: string;
  qty: string;
  reason: string;
  note: string;
};

export type StockProblem =
  | "noPlace" | "noSize" | "badQty" | "needBatch" | "noPile" | "badBatchNo" | "badExpiry" | "badWarranty"
  | "noReason" | "useCounter" | "needNote" | "badNote" | "notEnough";

export type StockPayload = {
  location_id: string;
  variant_id: string;
  kind: "in" | "out";
  /** Always positive; the database stores stock out as minus. */
  qty: number;
  batch_id: string | null;
  new_batch?: { batch_no: string; expires_on: string | null; warranty_months: number | null };
  reason: OutReason | null;
  note: string | null;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WHOLE = /^\d+$/;

/**
 * `needsBatch`: the size has batches with an expiry date, so stock in must name
 * one (developer, 2026-12-09). `onHand`: what the chosen pile holds, for stock out.
 * `sellingOn`: the place sells at the counter, so "Sold" by hand is refused (T23).
 */
export function checkStockMove(
  form: StockMoveForm,
  { needsBatch, onHand, sellingOn = false }: { needsBatch: boolean; onHand?: number; sellingOn?: boolean },
): { ok: true; payload: StockPayload } | { ok: false; problems: StockProblem[] } {
  const problems: StockProblem[] = [];
  const kind = form.kind === "out" ? "out" : "in";
  const locationId = (form.locationId ?? "").trim();
  if (!UUID.test(locationId)) problems.push("noPlace");
  const variantId = (form.variantId ?? "").trim();
  if (!UUID.test(variantId)) problems.push("noSize");

  const qtyText = (form.qty ?? "").trim();
  const qty = WHOLE.test(qtyText) ? Number(qtyText) : NaN;
  const qtyOk = qty >= 1 && qty <= MAX_MOVE_QTY;
  if (!qtyOk) problems.push("badQty");

  const note = (form.note ?? "").trim().replace(/\s+/g, " ");
  if (note.length > NOTE_MAX) problems.push("badNote");

  const batch = (form.batch ?? "").trim();
  let batchId: string | null = null;
  let newBatch: StockPayload["new_batch"];
  let reason: OutReason | null = null;

  if (kind === "in") {
    if (batch === "new") {
      const check = checkBatch({ variantId: variantId || "00000000-0000-4000-8000-000000000000", batchNo: form.newBatchNo, expiresOn: form.newExpiresOn, warrantyMonths: form.newWarranty });
      if (check.ok) {
        const { batch_no, expires_on, warranty_months } = check.payload;
        newBatch = { batch_no, expires_on, warranty_months };
      } else problems.push(...(check.problems.filter((p) => p !== "noSize") as StockProblem[]));
    } else if (UUID.test(batch)) batchId = batch;
    else if (needsBatch) problems.push("needBatch");
  } else {
    if (batch === "none") batchId = null;
    else if (UUID.test(batch)) batchId = batch;
    else problems.push("noPile");

    reason = OUT_REASONS.find((r) => r === form.reason) ?? null;
    if (!reason) problems.push("noReason");
    else if (reason === "sold" && sellingOn) problems.push("useCounter");
    else if (reason === "other" && !note) problems.push("needNote");

    if (qtyOk && onHand !== undefined && !mayTakeOut(onHand, qty)) problems.push("notEnough");
  }

  if (problems.length) return { ok: false, problems };
  return {
    ok: true,
    payload: {
      location_id: locationId, variant_id: variantId, kind, qty, batch_id: batchId, ...(newBatch ? { new_batch: newBatch } : {}),
      reason, note: note || null,
    },
  };
}

/** A size's "Low stock at" as typed: empty → the default (10); 0–10,00,000; anything else → null. */
export function checkLowStock(text: string): number | null {
  const value = (text ?? "").trim();
  if (!value) return DEFAULT_LOW_STOCK;
  if (!WHOLE.test(value)) return null;
  const n = Number(value);
  return n <= MAX_MOVE_QTY ? n : null;
}
