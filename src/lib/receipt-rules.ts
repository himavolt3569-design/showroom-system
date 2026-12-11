import { dayText, parseDay } from "./expiry";
import { formatRs } from "./format";
import type { Printer, PrinterSwitches } from "./label-rules";
import { monthStart, type Cal } from "./dates";
import { adToBs, bsToAd, fiscalYearOf, nepalDate } from "./nepali-date";
import type { BestPrice } from "./product-rules";
import type { PayMethod } from "./sale-rules";

// Receipts and the sales list (T23c). No server-only imports, so they can be
// unit-tested. Money is whole paisa.

/** A price part of a line: `count` sets of `qty` pieces for `price` each set. */
export type SetPart = BestPrice["parts"][number];

/** Everything a printed receipt shows (copies the brand board's receipt). */
export type ReceiptData = {
  code: string;
  /** When it was sold (ISO). */
  createdAt: string;
  place: string;
  company: { name: string | null; address: string | null; phone: string | null; pan: string | null };
  lines: { name: string; qty: number; parts: SetPart[]; line: number }[];
  subtotal: number;
  discount: number;
  /** The percent typed for the discount, or null when it was typed in Rs. */
  discountPct: number | null;
  total: number;
  vatCharged: boolean;
  /** The VAT inside the total. */
  vat: number;
  payments: { method: PayMethod; amount: number }[];
  cashReceived: number | null;
  change: number;
  seller: string | null;
  customerName: string | null;
  customerPhone: string | null;
  cancelled: boolean;
  /** The QR holding the bill number, as SVG. */
  qrSvg: string;
};

/** A receipt amount: "1,20,000" or "17.26" (the brand board prints the figures without "Rs"). */
export const amount = (paisa: number): string => formatRs(paisa / 100).replace("Rs ", "");

/** "10%", "12.5%". */
export const pctLabel = (pct: number): string => `${Number(pct.toFixed(2))}%`;

/**
 * The middle column of a receipt line. Single pieces: "2 x 120". With set
 * prices the column says the quantity and the note under the name says how
 * it was priced: "3 for 400 + 2 for 280".
 */
export function lineText(qty: number, parts: readonly SetPart[]): { qtyPrice: string; setNote: string | null } {
  if (parts.length === 1 && parts[0].qty === 1) return { qtyPrice: `${parts[0].count} x ${amount(parts[0].price)}`, setNote: null };
  if (parts.length === 0) return { qtyPrice: String(qty), setNote: null };
  const note = parts
    .map((p) => (p.qty === 1 ? `${p.count} x ${amount(p.price)}` : `${p.count > 1 ? `${p.count} x ` : ""}${p.qty} for ${amount(p.price)}`))
    .join(" + ");
  return { qtyPrice: `${qty} x`, setNote: note };
}

/** The bill's fiscal year, from when it was sold: "2083/84". */
export function fiscalYearAt(iso: string): string {
  return fiscalYearOf(adToBs(nepalDate(new Date(iso)))).label;
}

/** The time in Nepal, "14:30". */
export function nepalTime(iso: string): string {
  const nepal = new Date(new Date(iso).getTime() + (5 * 60 + 45) * 60_000);
  return `${String(nepal.getUTCHours()).padStart(2, "0")}:${String(nepal.getUTCMinutes()).padStart(2, "0")}`;
}

/** Receipt printers in order: 80mm first, then 58mm, then A4. 80mm when none is switched on. */
export function receiptPrinters(on: PrinterSwitches): Printer[] {
  const list: Printer[] = [];
  if (on.r80) list.push("80");
  if (on.r58) list.push("58");
  if (on.a4) list.push("a4");
  return list.length ? list : ["80"];
}

export const PERIODS = ["today", "week", "month", "year", "all"] as const;
export type Period = (typeof PERIODS)[number];

/**
 * When a period starts, as an ISO moment (midnight in Nepal), from Nepal's
 * today ("2026-12-10"): today; this week (from Sunday); this month in the
 * person's calendar (from its 1st, BS or AD); this fiscal year (from Shrawan 1, T24). Null for "all".
 */
export function periodStart(period: Period, todayAd: string, cal: Cal): string | null {
  const today = parseDay(todayAd);
  if (!today || period === "all") return null;
  let day = today;
  if (period === "week") {
    const weekday = new Date(Date.UTC(today.year, today.month - 1, today.day)).getUTCDay(); // 0 = Sunday
    const start = new Date(Date.UTC(today.year, today.month - 1, today.day - weekday));
    day = { year: start.getUTCFullYear(), month: start.getUTCMonth() + 1, day: start.getUTCDate() };
  } else if (period === "month") {
    day = monthStart(today, cal);
  } else if (period === "year") {
    day = bsToAd({ year: fiscalYearOf(adToBs(today)).startYear, month: 4, day: 1 });
  }
  return `${dayText(day)}T00:00:00+05:45`;
}

/** The sale codes printed in receipt QRs: S0001. */
export const isSaleCode = (code: string): boolean => /^S\d{4,}$/.test(code);
