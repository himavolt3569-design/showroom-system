/**
 * Purchase bill maths (T15). No server-only imports, so they can be tested.
 * The database works out the same totals (supabase/migrations/*_purchases.sql:
 * save_purchase_bill); this is for the form, so the person sees them as they type.
 *
 * Money is whole paisa (Rs 150 = 15000).
 */

import { dayText, parseDay } from "./expiry";
import { adToBs, bsToAd } from "./nepali-date";

/** VAT in Nepal, % (developer, 2026-12-09: VAT is a tick box per bill). */
export const VAT_PCT = 13;
export const MAX_BILL_ITEMS = 100;

/** 13% of an amount, to the nearest paisa (half a paisa goes up). Same as the database's (x * 13 + 50) / 100. */
export function vatOn(paisa: number): number {
  return Math.floor((paisa * VAT_PCT + 50) / 100);
}

export function lineTotal(qty: number, unitCost: number): number {
  return qty * unitCost;
}

export type BillTotals = { subtotal: number; discount: number; taxable: number; vat: number; total: number };

/** The items added up, the discount taken off, then VAT on what is left (when ticked). */
export function billTotals(items: readonly { qty: number; unitCost: number }[], discount: number, withVat: boolean): BillTotals {
  const subtotal = items.reduce((sum, i) => sum + lineTotal(i.qty, i.unitCost), 0);
  const taxable = subtotal - discount;
  const vat = withVat ? vatOn(taxable) : 0;
  return { subtotal, discount, taxable, vat, total: taxable + vat };
}

/** First and last AD day of this Nepali (BS) month, "YYYY-MM-DD". */
export function bsMonthRange(todayAd: string): { from: string; to: string } {
  const today = parseDay(todayAd);
  if (!today) throw new Error(`Not a date: ${todayAd}`);
  const bs = adToBs(today);
  const from = bsToAd({ year: bs.year, month: bs.month, day: 1 });
  const nextStart = bsToAd(bs.month === 12 ? { year: bs.year + 1, month: 1, day: 1 } : { year: bs.year, month: bs.month + 1, day: 1 });
  const last = new Date(Date.UTC(nextStart.year, nextStart.month - 1, nextStart.day - 1));
  return { from: dayText(from), to: dayText({ year: last.getUTCFullYear(), month: last.getUTCMonth() + 1, day: last.getUTCDate() }) };
}

