import { bestPrice, type BestPrice, type QtyPrice, type Unit } from "./product-rules";

// Counter sales (T23b): the rules the counter screen uses while the bill is
// being made. No server-only imports, so they can be unit-tested. The
// database works every number out again in save_sale() (…_sales.sql) with the
// same rules, and never trusts the browser's totals. Money is whole paisa.

/** VAT in Nepal, as a whole percent. Prices already include it. */
export const VAT_PCT = 13;

/** The VAT already inside a price that includes it: Rs 150 → Rs 17.26 (150 × 13/113), to the paisa. */
export const vatInside = (total: number): number => Math.round((total * VAT_PCT) / (100 + VAT_PCT));

export const PAY_METHODS = ["cash", "esewa", "khalti", "bank"] as const;
export type PayMethod = (typeof PAY_METHODS)[number];

/** A batch of a size at the selling place, with what it holds there. */
export type CounterBatch = {
  id: string;
  code: string;
  batchNo: string;
  /** AD "YYYY-MM-DD", or null when it doesn't expire. */
  expiresOn: string | null;
  qty: number;
  /** The batch's number inside its size (P0001-1-B3 → 3): older batches first among undated ones. */
  seq: number;
};

/** A size the counter can sell, loaded once when the counter opens (counter_items()). */
export type CounterItem = {
  variantId: string;
  variantCode: string;
  barcode: string | null;
  size: string | null;
  unit: Unit;
  productId: string;
  productCode: string;
  productName: string;
  photoUrl: string | null;
  /** Selling price of one, VAT included. */
  price: number;
  mrp: number | null;
  qtyPrices: QtyPrice[];
  /** The product's "warn before expiry" days (T12). */
  warnDays: number;
  /** Stock at the place with no batch. */
  looseQty: number;
  /** Batches with stock at the place. */
  batches: CounterBatch[];
};

/** A line on the bill being made: one per size. */
export type BillLine = {
  variantId: string;
  qty: number;
  /** Batches whose own label was scanned, sold first (oldest scan first). */
  pinned: { batchId: string; qty: number }[];
  /** A price typed by someone with "Give discounts", for each piece. */
  typedPrice: number | null;
  /** Set when someone with "Sell expired stock" allowed expired stock on this line. */
  expiredReason: string | null;
};

/** The line's total: quantity prices (T9), or the typed price for each piece. */
export function lineTotal(item: Pick<CounterItem, "price" | "mrp" | "qtyPrices">, qty: number, typedPrice: number | null = null): BestPrice {
  if (qty === 0) return { total: 0, parts: [] };
  if (typedPrice !== null) return { total: typedPrice * qty, parts: [{ qty: 1, count: qty, price: typedPrice }] };
  return bestPrice(qty, item.price, item.qtyPrices, item.mrp);
}

/** The bill's totals. The discount is one Rs amount for the whole bill, never more than the subtotal. */
export function billTotals(lineTotals: readonly number[], discount: number, vatCharged: boolean) {
  const subtotal = lineTotals.reduce((sum, n) => sum + n, 0);
  const off = Math.min(Math.max(0, discount), subtotal);
  const total = subtotal - off;
  return { subtotal, discount: off, total, vat: vatCharged ? vatInside(total) : 0 };
}

export type Payment = { method: PayMethod; amount: number };

export type PaymentCheck =
  | { ok: true; cashPart: number; change: number }
  /** notTotal: the parts don't add up to the total (short < 0 = too much); short: cash received is less than the cash part. */
  | { ok: false; reason: "notTotal" | "short"; short: number }
  | { ok: false; reason: "badPayment" };

/**
 * The payment parts must add up to the total, one part per method. Cash
 * received may be more than the cash part: the change is given back. Without
 * cash received, the cash part was paid exactly.
 */
export function checkPayments(total: number, payments: readonly Payment[], cashReceived: number | null): PaymentCheck {
  const methods = new Set<string>();
  for (const p of payments) {
    if (!(PAY_METHODS as readonly string[]).includes(p.method) || methods.has(p.method) || !Number.isInteger(p.amount) || p.amount <= 0) {
      return { ok: false, reason: "badPayment" };
    }
    methods.add(p.method);
  }
  const cashPart = payments.find((p) => p.method === "cash")?.amount ?? 0;
  if (cashReceived !== null && (!Number.isInteger(cashReceived) || cashReceived < 0 || cashPart === 0)) {
    return { ok: false, reason: "badPayment" };
  }
  const paid = payments.reduce((sum, p) => sum + p.amount, 0);
  if (paid !== total) return { ok: false, reason: "notTotal", short: total - paid };
  const received = cashReceived ?? cashPart;
  if (received < cashPart) return { ok: false, reason: "short", short: cashPart - received };
  return { ok: true, cashPart, change: received - cashPart };
}

const expired = (b: CounterBatch, today: string) => b.expiresOn !== null && b.expiresOn < today;

/** Piles in the order they are sold: dated batches by expiry, then undated batches oldest first, then stock with no batch. */
function fefoOrder(item: CounterItem): { batchId: string | null; qty: number; expiresOn: string | null }[] {
  const batches = [...item.batches].sort((a, b) => {
    if (a.expiresOn !== b.expiresOn) {
      if (a.expiresOn === null) return 1;
      if (b.expiresOn === null) return -1;
      return a.expiresOn < b.expiresOn ? -1 : 1;
    }
    return a.seq - b.seq;
  });
  const piles = batches.map((b) => ({ batchId: b.id as string | null, qty: b.qty, expiresOn: b.expiresOn }));
  if (item.looseQty > 0) piles.push({ batchId: null, qty: item.looseQty, expiresOn: null });
  return piles;
}

/** How many can be sold: good stock only, or every pile when expired stock is allowed. */
export function usableQty(item: CounterItem, allowExpired: boolean, today: string): number {
  return item.looseQty + item.batches.filter((b) => allowExpired || !expired(b, today)).reduce((sum, b) => sum + b.qty, 0);
}

export type BatchPick = { batchId: string | null; qty: number };

/**
 * Which piles a line is sold from: the scanned batches first, then
 * first-expiring first, splitting when one runs out. Expired batches are
 * skipped unless allowed. "expired" when only expired stock is left.
 */
export function pickBatches(
  item: CounterItem,
  qty: number,
  pinned: readonly { batchId: string; qty: number }[],
  allowExpired: boolean,
  today: string,
): { ok: true; picks: BatchPick[] } | { ok: false; reason: "notEnough"; usable: number } | { ok: false; reason: "expired" } {
  const left = new Map(fefoOrder(item).map((p) => [p.batchId, p.qty]));
  const picks: BatchPick[] = [];
  const take = (batchId: string | null, n: number) => {
    left.set(batchId, (left.get(batchId) ?? 0) - n);
    const last = picks.find((p) => p.batchId === batchId);
    if (last) last.qty += n;
    else picks.push({ batchId, qty: n });
  };

  let need = qty;
  for (const pin of pinned) {
    const batch = item.batches.find((b) => b.id === pin.batchId);
    if (batch && expired(batch, today) && !allowExpired) return { ok: false, reason: "expired" };
    const n = Math.min(pin.qty, need);
    if (!batch || (left.get(pin.batchId) ?? 0) < n) return { ok: false, reason: "notEnough", usable: usableQty(item, allowExpired, today) };
    take(pin.batchId, n);
    need -= n;
  }

  for (const pile of fefoOrder(item)) {
    if (need === 0) break;
    if (!allowExpired && pile.expiresOn !== null && pile.expiresOn < today) continue;
    const n = Math.min(left.get(pile.batchId) ?? 0, need);
    if (n > 0) {
      take(pile.batchId, n);
      need -= n;
    }
  }
  if (need > 0) {
    const usable = usableQty(item, allowExpired, today);
    if (usable === 0 && usableQty(item, true, today) > 0) return { ok: false, reason: "expired" };
    return { ok: false, reason: "notEnough", usable };
  }
  return { ok: true, picks };
}

/** A maker's barcode and its twin: a 12-digit UPC-A is the 13-digit EAN-13 with a leading 0 (as find_by_code()). */
export function codeTwins(code: string): string[] {
  if (/^[0-9]{12}$/.test(code)) return [code, `0${code}`];
  if (/^0[0-9]{12}$/.test(code)) return [code, code.slice(1)];
  return [code];
}

/**
 * A scanned code among the counter's items: batch code (sells that batch),
 * size code, maker's barcode (with its twin), or a product code with only one
 * size. Null when not found here: the counter then asks find_by_code().
 */
export function matchCode(items: readonly CounterItem[], raw: string): { item: CounterItem; batchId: string | null } | null {
  const code = raw.trim().toUpperCase();
  for (const item of items) {
    const batch = item.batches.find((b) => b.code.toUpperCase() === code);
    if (batch) return { item, batchId: batch.id };
  }
  const size = items.find((i) => i.variantCode.toUpperCase() === code);
  if (size) return { item: size, batchId: null };
  const twins = codeTwins(code);
  const made = items.find((i) => i.barcode !== null && twins.includes(i.barcode.toUpperCase()));
  if (made) return { item: made, batchId: null };
  const sizes = items.filter((i) => i.productCode.toUpperCase() === code);
  return sizes.length === 1 ? { item: sizes[0], batchId: null } : null;
}

/** One more of a size on the bill: a new line, or 1 added to its line (and the batch remembered when its label was scanned). */
export function addScan(lines: readonly BillLine[], variantId: string, batchId: string | null): BillLine[] {
  const found = lines.find((l) => l.variantId === variantId);
  const pin = (pinned: BillLine["pinned"]) => {
    if (!batchId) return pinned;
    return pinned.some((p) => p.batchId === batchId)
      ? pinned.map((p) => (p.batchId === batchId ? { ...p, qty: p.qty + 1 } : p))
      : [...pinned, { batchId, qty: 1 }];
  };
  if (!found) return [...lines, { variantId, qty: 1, pinned: pin([]), typedPrice: null, expiredReason: null }];
  return lines.map((l) => (l === found ? { ...l, qty: l.qty + 1, pinned: pin(l.pinned) } : l));
}

/** A new quantity for a line; 0 takes the line off. Remembered batches are dropped from the last one. */
export function setLineQty(lines: readonly BillLine[], variantId: string, qty: number): BillLine[] {
  if (qty <= 0) return lines.filter((l) => l.variantId !== variantId);
  return lines.map((l) => {
    if (l.variantId !== variantId) return l;
    let room = qty;
    const pinned: BillLine["pinned"] = [];
    for (const p of l.pinned) {
      if (room === 0) break;
      const n = Math.min(p.qty, room);
      pinned.push({ batchId: p.batchId, qty: n });
      room -= n;
    }
    return { ...l, qty, pinned };
  });
}

const PHONE = /^\+?[0-9][0-9 -]{4,18}[0-9]$/;

/** The optional customer on a counter bill (developer, 2026-12-09): both empty = walk-in. */
export function checkCustomer(name: string, phone: string):
  | { ok: true; name: string | null; phone: string | null }
  | { ok: false; field: "name" | "phone" } {
  const n = name.trim().replace(/\s+/g, " ");
  const p = phone.trim().replace(/\s+/g, " ");
  if (n.length > 80) return { ok: false, field: "name" };
  if (p && (!PHONE.test(p) || p.replace(/\D/g, "").length < 6)) return { ok: false, field: "phone" };
  return { ok: true, name: n || null, phone: p || null };
}

/** Quick "cash received" amounts above the cash to pay: the next Rs 100, Rs 500 and Rs 1,000 (no repeats). */
export function quickCash(cashPart: number): number[] {
  const out: number[] = [];
  for (const step of [10000, 50000, 100000]) {
    const next = Math.ceil(cashPart / step) * step;
    if (next > cashPart && !out.includes(next)) out.push(next);
  }
  return out;
}

/**
 * A discount typed as a percent of the subtotal (developer, 2026-12-09:
 * "not just Rs, add % as well"), in paisa, to the paisa. The sale keeps the Rs
 * amount. Null when it isn't a percent from 0 to 100 with at most 2 decimals.
 */
export function discountFromPct(subtotal: number, pctText: string): number | null {
  const pct = parsePct(pctText);
  if (pct === null) return null;
  // In hundredths of a percent, so the answer is exact (as save_sale() works it out).
  return Math.round((subtotal * Math.round(pct * 100)) / 10000);
}

/**
 * The percent typed (12.5 for "12.5%"): 0 for an empty box, null when it
 * isn't a percent from 0 to 100 with at most 2 decimals. Sent with the sale
 * so the receipt can say "Discount (12.5%)" (T23c).
 */
export function parsePct(pctText: string): number | null {
  const clean = pctText.trim().replace(/%$/, "").trim();
  if (!clean) return 0;
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(clean)) return null;
  const pct = Number(clean);
  return pct > 100 ? null : pct;
}
