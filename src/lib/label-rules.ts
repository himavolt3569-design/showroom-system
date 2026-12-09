// Label maths for "Print barcodes" (T16; developer's answers 2026-12-09):
// 65 stickers on an A4 sheet, or one label per row on a 58mm or 80mm roll, as
// tall as its content. Plain functions, tested; the page draws them.

/** A common A4 sticker sheet: 5 × 13 labels of 38.1 × 21.2 mm (sizes in mm). */
export const A4_SHEET = { cols: 5, rows: 13, labelW: 38.1, labelH: 21.2, top: 10.7, left: 4.7, gapX: 2.5 } as const;

/** Roll printers: paper width and the width they can print on (mm). */
export const ROLLS = { "58": { width: 58, printable: 48 }, "80": { width: 80, printable: 72 } } as const;

export type Printer = "a4" | keyof typeof ROLLS;

/** Most labels in one print (about 15 A4 sheets): keeps the page quick. */
export const MAX_LABELS = 1000;

/** Printer types switched on in Settings → General (company_settings). */
export type PrinterSwitches = { a4: boolean; r58: boolean; r80: boolean };

/** The printers switched on in Settings → General, A4 first, then 80mm, then 58mm. */
export function printersOn(on: PrinterSwitches): Printer[] {
  const list: Printer[] = [];
  if (on.a4) list.push("a4");
  if (on.r80) list.push("80");
  if (on.r58) list.push("58");
  return list;
}

/** How many labels an item starts with: what is on hand, or 1. */
export function defaultCount(onHand: number): number {
  return Math.min(Math.max(Math.trunc(onHand), 1), MAX_LABELS);
}

/** A typed count: a whole number from 0 to MAX_LABELS (empty = 0). */
export function checkCount(text: string): { ok: true; count: number } | { ok: false } {
  const t = text.trim();
  if (t === "") return { ok: true, count: 0 };
  if (!/^\d+$/.test(t)) return { ok: false };
  const count = Number(t);
  return count <= MAX_LABELS ? { ok: true, count } : { ok: false };
}

/** Each item repeated by its count, in order. */
export function expandLabels<T>(rows: readonly { item: T; count: number }[]): T[] {
  return rows.flatMap(({ item, count }) => Array.from({ length: Math.max(count, 0) }, () => item));
}

/** Labels split into pages (A4 sheets). */
export function pagesOf<T>(labels: readonly T[], perPage: number): T[][] {
  const pages: T[][] = [];
  for (let i = 0; i < labels.length; i += perPage) pages.push(labels.slice(i, i + perPage));
  return pages;
}

/** The price on a label: the selling price, with the MRP crossed out only when it's higher. */
export function labelPrices(price: number | null, mrp: number | null): { price: number | null; mrp: number | null } {
  if (price === null) return { price: mrp, mrp: null };
  return { price, mrp: mrp !== null && mrp > price ? mrp : null };
}

const byNumbers = new Intl.Collator("en", { numeric: true });

/** Product name A–Z, then code (P0001-1-B2 before P0001-1-B10). */
export function sortLabelItems<T extends { productName: string; code: string }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => byNumbers.compare(a.productName, b.productName) || byNumbers.compare(a.code, b.code));
}
