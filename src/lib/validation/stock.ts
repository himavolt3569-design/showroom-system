// Checks for the Stock in / Stock out form (T13). The database has the same
// rules (supabase/migrations/*_stock.sql: stock_movement_check, move_stock).
// The form sends text as typed; this turns it into what move_stock() takes.

import { DEFAULT_LOW_STOCK, MAX_MOVE_QTY, mayTakeOut } from "../stock-rules";
import { checkBatch } from "./batch";

export const NOTE_MAX = 300;
export const OUT_REASONS = ["showroom", "given", "other"] as const;
export type OutReason = (typeof OUT_REASONS)[number];

export type StockMoveForm = {
  kind: "in" | "out";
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
  | "noSize" | "badQty" | "needBatch" | "noPile" | "badBatchNo" | "badExpiry" | "badWarranty"
  | "noReason" | "needNote" | "badNote" | "notEnough";

export type StockPayload = {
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
 */
export function checkStockMove(
  form: StockMoveForm,
  { needsBatch, onHand }: { needsBatch: boolean; onHand?: number },
): { ok: true; payload: StockPayload } | { ok: false; problems: StockProblem[] } {
  const problems: StockProblem[] = [];
  const kind = form.kind === "out" ? "out" : "in";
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
    else if (reason === "other" && !note) problems.push("needNote");

    if (qtyOk && onHand !== undefined && !mayTakeOut(onHand, qty)) problems.push("notEnough");
  }

  if (problems.length) return { ok: false, problems };
  return {
    ok: true,
    payload: {
      variant_id: variantId, kind, qty, batch_id: batchId, ...(newBatch ? { new_batch: newBatch } : {}),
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
