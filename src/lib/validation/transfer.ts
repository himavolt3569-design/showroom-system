// Checks for the New transfer form (T23). The database has the same rules
// (supabase/migrations/*_showroom.sql: transfer_stock). The form sends text as
// typed; this turns it into what transfer_stock() takes.

import { MAX_MOVE_QTY } from "../stock-rules";

export const TRANSFER_NOTE_MAX = 300;
export const MAX_TRANSFER_ITEMS = 100;

export type TransferRowForm = {
  variantId: string;
  /** The pile at the "from" place: a batch id, or "none" for the stock with no batch. */
  pile: string;
  qty: string;
};

export type TransferForm = { fromId: string; toId: string; note: string; items: TransferRowForm[] };

export type TransferProblem = "noFrom" | "noTo" | "samePlace" | "noItems" | "tooMany" | "badNote";
export type TransferItemProblem = "noSize" | "noPile" | "badQty" | "notEnough";

export type TransferPayload = {
  from_location_id: string;
  to_location_id: string;
  note: string | null;
  items: { variant_id: string; batch_id: string | null; qty: number }[];
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WHOLE = /^\d+$/;

/** A row with nothing chosen or typed: left out of the slip. */
export function isEmptyTransferRow(row: TransferRowForm): boolean {
  return !row.variantId && !row.pile && !(row.qty ?? "").trim();
}

/** The key `have` uses: `${size id}:${batch id or ""}`. */
export const pileKey = (variantId: string, batchId: string | null) => `${variantId}:${batchId ?? ""}`;

/**
 * `have`: what each pile holds at the "from" place (pileKey → quantity). Rows of
 * the same pile are added up, as the database does. `itemProblems` lines up with
 * the rows that aren't empty.
 */
export function checkTransfer(
  form: TransferForm,
  have: ReadonlyMap<string, number>,
):
  | { ok: true; payload: TransferPayload }
  | { ok: false; problems: TransferProblem[]; itemProblems?: TransferItemProblem[][] } {
  const problems: TransferProblem[] = [];
  const fromId = (form.fromId ?? "").trim();
  const toId = (form.toId ?? "").trim();
  if (!UUID.test(fromId)) problems.push("noFrom");
  if (!UUID.test(toId)) problems.push("noTo");
  if (UUID.test(fromId) && fromId === toId) problems.push("samePlace");

  const note = (form.note ?? "").trim().replace(/\s+/g, " ");
  if (note.length > TRANSFER_NOTE_MAX) problems.push("badNote");

  const rows = (form.items ?? []).filter((r) => !isEmptyTransferRow(r));
  if (rows.length === 0) problems.push("noItems");
  if (rows.length > MAX_TRANSFER_ITEMS) problems.push("tooMany");
  if (problems.length) return { ok: false, problems };

  const items: TransferPayload["items"] = [];
  const itemProblems: TransferItemProblem[][] = rows.map((row) => {
    const own: TransferItemProblem[] = [];
    const variantId = (row.variantId ?? "").trim();
    if (!UUID.test(variantId)) own.push("noSize");
    const pile = (row.pile ?? "").trim();
    const batchId = pile === "none" ? null : UUID.test(pile) ? pile : undefined;
    if (batchId === undefined) own.push("noPile");
    const qtyText = (row.qty ?? "").trim();
    const qty = WHOLE.test(qtyText) ? Number(qtyText) : NaN;
    if (!(qty >= 1 && qty <= MAX_MOVE_QTY)) own.push("badQty");
    items.push({ variant_id: variantId, batch_id: batchId ?? null, qty });
    return own;
  });

  // Enough in each pile, every row of one pile added up.
  const wanted = new Map<string, number>();
  items.forEach((item, i) => {
    if (itemProblems[i].length === 0) {
      const key = pileKey(item.variant_id, item.batch_id);
      wanted.set(key, (wanted.get(key) ?? 0) + item.qty);
    }
  });
  items.forEach((item, i) => {
    if (itemProblems[i].length) return;
    const key = pileKey(item.variant_id, item.batch_id);
    if ((wanted.get(key) ?? 0) > (have.get(key) ?? 0)) itemProblems[i].push("notEnough");
  });

  if (itemProblems.some((p) => p.length)) return { ok: false, problems: [], itemProblems };
  return { ok: true, payload: { from_location_id: fromId, to_location_id: toId, note: note || null, items } };
}
