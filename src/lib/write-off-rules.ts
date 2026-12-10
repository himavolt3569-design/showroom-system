/**
 * Write-offs (T14). No server-only imports, so they can be tested.
 *
 * The database has the same rules (20261210081751_write_offs.sql:
 * request_write_off(), decide_write_off()). The form sends text as typed; this
 * turns it into what request_write_off() takes, and works out Prem Sir's loss.
 */

export const WRITE_OFF_REASONS = ["damaged", "expired", "lost", "other"] as const;
export type WriteOffReason = (typeof WRITE_OFF_REASONS)[number];

export const WRITE_OFF_STATUSES = ["pending", "approved", "refused", "withdrawn"] as const;
export type WriteOffStatus = (typeof WRITE_OFF_STATUSES)[number];

export const WRITE_OFF_NOTE_MAX = 300;
export const WRITE_OFF_QTY_MAX = 1_000_000;

/** The form as typed. `pile` is "none" (the stock with no batch) or a batch id. */
export type WriteOffForm = {
  locationId: string;
  variantId: string;
  pile: string;
  qty: string;
  reason: string;
  note: string;
};

export type WriteOffProblem =
  | "noPlace" | "noSize" | "noPile" | "badQty" | "notEnough" | "noReason" | "needNote" | "badNote" | "noPhoto";

export type WriteOffPayload = {
  location_id: string;
  variant_id: string;
  batch_id: string | null;
  qty: number;
  reason: WriteOffReason;
  note: string | null;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WHOLE = /^\d+$/;

/** Spaces trimmed and squeezed; "" → null (as the database does). */
export const tidyNote = (text: string): string | null => {
  const t = text.trim().replace(/\s+/g, " ");
  return t === "" ? null : t;
};

export const isWriteOffReason = (v: string): v is WriteOffReason => (WRITE_OFF_REASONS as readonly string[]).includes(v);
export const isWriteOffStatus = (v: string): v is WriteOffStatus => (WRITE_OFF_STATUSES as readonly string[]).includes(v);

/**
 * Checks the form. `available`: what the chosen pile holds now, less what is
 * already waiting to be written off from it (undefined = not known yet).
 * `hasPhoto`: a photo was chosen (every write-off needs one).
 */
export function checkWriteOff(
  form: WriteOffForm,
  { available, hasPhoto }: { available?: number; hasPhoto: boolean },
): { ok: true; payload: WriteOffPayload } | { ok: false; problems: WriteOffProblem[] } {
  const problems: WriteOffProblem[] = [];
  if (!UUID.test(form.locationId)) problems.push("noPlace");
  if (!UUID.test(form.variantId)) problems.push("noSize");
  else if (form.pile !== "none" && !UUID.test(form.pile)) problems.push("noPile");

  const qtyText = form.qty.trim();
  const qty = WHOLE.test(qtyText) ? Number(qtyText) : NaN;
  if (!Number.isSafeInteger(qty) || qty < 1 || qty > WRITE_OFF_QTY_MAX) problems.push("badQty");
  else if (available !== undefined && qty > available) problems.push("notEnough");

  const reason = form.reason;
  if (!isWriteOffReason(reason)) problems.push("noReason");
  const note = tidyNote(form.note);
  if (note && note.length > WRITE_OFF_NOTE_MAX) problems.push("badNote");
  else if (reason === "other" && !note) problems.push("needNote");

  if (!hasPhoto) problems.push("noPhoto");

  if (problems.length) return { ok: false, problems };
  return {
    ok: true,
    payload: {
      location_id: form.locationId,
      variant_id: form.variantId,
      batch_id: form.pile === "none" ? null : form.pile,
      qty,
      reason: reason as WriteOffReason,
      note,
    },
  };
}

/** Approve needs nothing; refuse needs a note (why). Returns the tidy note, or null when it won't do. */
export function checkDecision(approve: boolean, noteText: string): { ok: true; note: string | null } | { ok: false } {
  const note = tidyNote(noteText);
  if (note && note.length > WRITE_OFF_NOTE_MAX) return { ok: false };
  if (!approve && !note) return { ok: false };
  return { ok: true, note };
}

/** What one write-off can still take from its pile: on hand less what already waits. Never below 0. */
export const availableQty = (pile: { qty: number; waiting: number }): number => Math.max(0, pile.qty - pile.waiting);

/**
 * Prem Sir's loss on approved write-offs, at today's cost per size (like the
 * Sales Dashboard's profit). Sizes with no cost are left out and counted.
 */
export function lossOf(
  rows: readonly { variantId: string; qty: number; status: WriteOffStatus }[],
  costs: ReadonlyMap<string, number | null>,
): { total: number; noCost: number } {
  let total = 0;
  let noCost = 0;
  for (const r of rows) {
    if (r.status !== "approved") continue;
    const cost = costs.get(r.variantId);
    if (cost === undefined || cost === null) noCost++;
    else total += cost * r.qty;
  }
  return { total, noCost };
}

/** One write-off's loss in paisa, or null with no cost (or not approved). */
export function lossOne(r: { variantId: string; qty: number; status: WriteOffStatus }, costs: ReadonlyMap<string, number | null>): number | null {
  if (r.status !== "approved") return null;
  const cost = costs.get(r.variantId);
  return cost === undefined || cost === null ? null : cost * r.qty;
}

/** Waiting ones first, then newest asked first (as write_off_list() orders them). */
export function writeOffOrder(a: { status: WriteOffStatus; requestedAt: string; code: string }, b: typeof a): number {
  const wait = Number(b.status === "pending") - Number(a.status === "pending");
  if (wait) return wait;
  return b.requestedAt.localeCompare(a.requestedAt) || b.code.localeCompare(a.code);
}

/** The Nepal day ("YYYY-MM-DD") of a moment, for "this month" cards. */
export function nepalDayOf(iso: string): string {
  return new Date(new Date(iso).getTime() + (5 * 60 + 45) * 60_000).toISOString().slice(0, 10);
}
