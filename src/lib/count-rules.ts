/**
 * Stock counts (T18). No server-only imports, so they can be tested.
 *
 * The database has the same rules (20261210090149_stock_counts.sql:
 * count_line(), send_count(), decide_count()). The count screen matches codes
 * here at once, so scanning is quick; the database checks every count again.
 *
 * Developer's answers (2026-12-10): one place (and optionally one category)
 * per count; only what was counted is compared; blind while scanning; each
 * scan adds 1, a typed number replaces it; per batch where there are batches;
 * the books' number is the one when the line was last counted; differences
 * wait for approval like write-offs; Prem Sir sees their value at cost.
 */
import { codeTwins } from "./sale-rules";
import type { Unit } from "./product-rules";

export const COUNT_STATUSES = ["open", "waiting", "approved", "refused", "cancelled"] as const;
export type CountStatus = (typeof COUNT_STATUSES)[number];

export const isCountStatus = (v: string): v is CountStatus => (COUNT_STATUSES as readonly string[]).includes(v);

/** Most a pile can be counted at (as count_line()). */
export const COUNT_QTY_MAX = 1_000_000;
export const COUNT_NOTE_MAX = 300;

/** A live batch of a size, as count_items() gives it (no quantities: the count is blind). */
export type CountBatch = { id: string; code: string; batchNo: string; expiresOn: string | null };

/** A size that can be counted, loaded once when the count screen opens. */
export type CountItem = {
  variantId: string;
  variantCode: string;
  barcode: string | null;
  size: string | null;
  unit: Unit;
  productId: string;
  productCode: string;
  productName: string;
  photoUrl: string | null;
  /** First-expiring first, undated last. */
  batches: CountBatch[];
  /** The pile with no batch may be counted (no dated batches, or that pile still has stock). */
  looseOk: boolean;
};

/** What a scan or a tap leads to. */
export type CountMatch =
  /** Count this pile now. */
  | { kind: "pile"; item: CountItem; batchId: string | null }
  /** The size has batches: ask which one. */
  | { kind: "pickBatch"; item: CountItem }
  /** A product code with several sizes: ask which size. */
  | { kind: "pickSize"; items: CountItem[] };

/** The piles of a size that can be counted: its batches, then "no batch" where allowed. */
export function batchChoices(item: Pick<CountItem, "batches" | "looseOk">): (string | null)[] {
  return [...item.batches.map((b) => b.id), ...(item.looseOk ? [null] : [])];
}

/**
 * A size picked by its own code, its maker's barcode or a tap: count it at
 * once when there is only one pile it can be (no batches, or one batch and no
 * loose stock allowed); else ask which batch.
 */
export function sizeMatch(item: CountItem): CountMatch {
  const choices = batchChoices(item);
  if (choices.length === 1) return { kind: "pile", item, batchId: choices[0] };
  if (choices.length === 0) return { kind: "pile", item, batchId: null }; // count_line() will say "batch_needed"
  return { kind: "pickBatch", item };
}

/**
 * A scanned or typed code among the count's items: our batch code (that
 * batch), our size code or the maker's barcode (with its UPC/EAN twin), or our
 * product code. Upper or lower case, spaces trimmed. Null when not found.
 */
export function matchCountCode(items: readonly CountItem[], raw: string): CountMatch | null {
  const code = raw.trim().toUpperCase();
  if (!code) return null;
  for (const item of items) {
    const batch = item.batches.find((b) => b.code.toUpperCase() === code);
    if (batch) return { kind: "pile", item, batchId: batch.id };
  }
  const size = items.find((i) => i.variantCode.toUpperCase() === code);
  if (size) return sizeMatch(size);
  const twins = codeTwins(code);
  const made = items.find((i) => i.barcode !== null && twins.includes(i.barcode.toUpperCase()));
  if (made) return sizeMatch(made);
  const sizes = items.filter((i) => i.productCode.toUpperCase() === code);
  if (sizes.length === 1) return sizeMatch(sizes[0]);
  if (sizes.length > 1) return { kind: "pickSize", items: sizes };
  return null;
}

/** Items whose name, size or codes have the typed text (at most `max`). */
export function searchCountItems(items: readonly CountItem[], query: string, max = 30): CountItem[] {
  const key = query.trim().toLowerCase();
  if (!key) return [];
  return items
    .filter((i) =>
      [`${i.productName} ${i.size ?? ""}`, i.variantCode, i.productCode, i.barcode ?? "", ...i.batches.map((b) => b.batchNo)]
        .some((v) => v.toLowerCase().includes(key)))
    .slice(0, max);
}

/** A number typed for a line: whole, 0 to a million. Null when it won't do. */
export function parseCount(text: string): number | null {
  const t = text.trim().replace(/,/g, "");
  if (!/^\d{1,7}$/.test(t)) return null;
  const n = Number(t);
  return n <= COUNT_QTY_MAX ? n : null;
}

/** "size|batch" or "size|none": one pile. */
export const pileKey = (variantId: string, batchId: string | null) => `${variantId}|${batchId ?? "none"}`;

// ---------------------------------------------------------------- the count screen

/** A line as the count screen shows it: what was counted, never the books' number. */
export type ScreenLine = {
  /** null until the database has it. */
  id: string | null;
  variantId: string;
  batchId: string | null;
  counted: number;
  countedByName: string | null;
  countedAt: string;
};

/** A change waiting to reach the database, in order. */
export type CountOp = { seq: number; variantId: string; batchId: string | null } & ({ add: number } | { set: number });

/**
 * What the screen shows: the database's lines with the changes still on their
 * way laid over them (a scan shows at once). Newest counted first.
 */
export function screenLines(saved: readonly ScreenLine[], waiting: readonly CountOp[], me: string, now: string): ScreenLine[] {
  const byPile = new Map(saved.map((l) => [pileKey(l.variantId, l.batchId), { ...l }]));
  for (const op of waiting) {
    const key = pileKey(op.variantId, op.batchId);
    const line = byPile.get(key) ?? { id: null, variantId: op.variantId, batchId: op.batchId, counted: 0, countedByName: me, countedAt: now };
    line.counted = "set" in op ? op.set : Math.min(COUNT_QTY_MAX, line.counted + op.add);
    line.countedByName = me;
    line.countedAt = now;
    byPile.set(key, line);
  }
  return [...byPile.values()].sort((a, b) => b.countedAt.localeCompare(a.countedAt) || pileKey(a.variantId, a.batchId).localeCompare(pileKey(b.variantId, b.batchId)));
}

/** The database's answer to one change: its line now (counted by others too). */
export function savedLine(saved: readonly ScreenLine[], line: ScreenLine): ScreenLine[] {
  const key = pileKey(line.variantId, line.batchId);
  const others = saved.filter((l) => pileKey(l.variantId, l.batchId) !== key);
  return [...others, line];
}

// ---------------------------------------------------------------- the review

/** A counted line on the review: counted vs the books when it was counted. */
export type ReviewLine = { variantId: string; counted: number; system: number; difference: number };

/** "+2", "−3" or "0" (a real minus sign). */
export const diffText = (n: number): string => (n > 0 ? `+${n.toLocaleString("en-IN")}` : n < 0 ? `−${(-n).toLocaleString("en-IN")}` : "0");

/** A difference's value at cost (paisa), or null with no cost price. */
export function diffValue(line: Pick<ReviewLine, "variantId" | "difference">, costs: ReadonlyMap<string, number | null>): number | null {
  const cost = costs.get(line.variantId);
  return cost === undefined || cost === null ? null : cost * line.difference;
}

export type CountTotals = {
  lines: number;
  pieces: number;
  /** Lines that match the books. */
  matching: number;
  /** Lines that don't. */
  differing: number;
  /** Pieces found over the books, and short of them. */
  extra: number;
  missing: number;
};

export function countTotals(lines: readonly ReviewLine[]): CountTotals {
  const t: CountTotals = { lines: lines.length, pieces: 0, matching: 0, differing: 0, extra: 0, missing: 0 };
  for (const l of lines) {
    t.pieces += l.counted;
    if (l.difference === 0) t.matching++;
    else t.differing++;
    if (l.difference > 0) t.extra += l.difference;
    else t.missing -= l.difference;
  }
  return t;
}

/**
 * Prem Sir's Rs value of the differences, at today's cost (like the write-off
 * loss): extra and missing apart, and the net. Lines with no cost are left
 * out and counted.
 */
export function countValue(lines: readonly ReviewLine[], costs: ReadonlyMap<string, number | null>):
  { extra: number; missing: number; net: number; noCost: number } {
  const v = { extra: 0, missing: 0, net: 0, noCost: 0 };
  for (const l of lines) {
    if (l.difference === 0) continue;
    const value = diffValue(l, costs);
    if (value === null) {
      v.noCost++;
      continue;
    }
    if (value > 0) v.extra += value;
    else v.missing -= value;
    v.net += value;
  }
  return v;
}

/** Differences first, the biggest first; then the matching lines. */
export function reviewOrder<T extends { difference: number; countedAt: string }>(a: T, b: T): number {
  const big = Math.abs(b.difference) - Math.abs(a.difference);
  if (big) return big;
  return b.countedAt.localeCompare(a.countedAt);
}

/** Open and waiting counts first, then newest started (as stock_count_list() orders them). */
export function countOrder(a: { status: CountStatus; startedAt: string; code: string }, b: typeof a): number {
  const live = (s: CountStatus) => Number(s === "open" || s === "waiting");
  const first = live(b.status) - live(a.status);
  if (first) return first;
  return b.startedAt.localeCompare(a.startedAt) || b.code.localeCompare(a.code);
}

/** "Refuse" needs a note; approve doesn't. The tidy note, or null when it won't do. */
export function checkCountDecision(approve: boolean, noteText: string): { ok: true; note: string | null } | { ok: false } {
  const t = noteText.trim().replace(/\s+/g, " ");
  const note = t === "" ? null : t;
  if (note && note.length > COUNT_NOTE_MAX) return { ok: false };
  if (!approve && !note) return { ok: false };
  return { ok: true, note };
}
