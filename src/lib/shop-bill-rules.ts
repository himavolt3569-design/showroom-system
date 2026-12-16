// Rules for selling to external shops (T32). No server-only imports, so they
// can be unit-tested. The database works out every price itself with
// shop_price() (supabase/migrations/*_shop_prices.sql); keep them alike.

import { rsToPaisa } from "./product-rules";
import type { CounterItem } from "./sale-rules";

/** Where a price came from: typed on the size, the shop's own percentage, or the normal one. */
export type PriceFrom = "typed" | "shop" | "normal";

/** What a shop pays, in paisa: the typed price, or MRP minus a percentage. Null: no MRP and no typed price. */
export function shopPrice(
  mrp: number | null, typed: number | null, shopPct: number | null, normalPct: number,
): { price: number; from: PriceFrom } | null {
  if (typed !== null) return { price: typed, from: "typed" };
  if (mrp === null) return null;
  // Whole numbers only: 28.35% is 2835 of 10,000. Half a paisa goes up.
  const off = Math.round((shopPct ?? normalPct) * 100);
  return { price: Math.floor((mrp * (10_000 - off) + 5_000) / 10_000), from: shopPct === null ? "normal" : "shop" };
}

const PCT = /^\d{1,2}(\.\d{1,2})?$/;

/** A percentage off MRP as typed (T34): 0 up to under 100, at most 2 decimals. Null when bad or empty. */
export function checkPct(text: string): number | null {
  const clean = text.trim();
  return PCT.test(clean) ? Number(clean) : null;
}

/** Credit as typed (T34): a limit in rupees ("20,000") to paisa, and 1 to 365 days. Null when either is bad. */
export function checkCredit(limit: string, days: string): { limit: number; days: number } | null {
  const paisa = rsToPaisa(limit);
  const dayText = days.trim();
  const n = /^\d{1,3}$/.test(dayText) ? Number(dayText) : NaN;
  if (paisa === null || !(paisa >= 1) || !(n >= 1 && n <= 365)) return null;
  return { limit: paisa, days: n };
}

// ---------------------------------------------------------------- Making a shop bill (T35)

/** Ways a shop pays (save_shop_bill() and shop_payments). */
export const SHOP_METHODS = ["cash", "cheque", "bank", "esewa", "khalti"] as const;
export type ShopMethod = (typeof SHOP_METHODS)[number];

/** A size on the shop bill screen, at the shop's price. `priceFrom` null: no shop price, it can't be added. */
export type ShopItem = CounterItem & { priceFrom: PriceFrom | null; /** The % off MRP the price is, or null for a typed price. */ offPct: number | null };

/** What a shop owes (late is part of it), and money of its own waiting on its account. Paisa. */
export type ShopMoney = { owes: number; late: number; account: number };

/**
 * The money side of a new bill, as save_shop_bill() works it out: the shop's
 * account pays first, then what is paid now; the rest is baki. Baki needs
 * credit and must stay within the limit; a bill paid in full is always allowed.
 */
export function billMoney(total: number, paidNow: number, money: ShopMoney, credit: { on: boolean; limit: number | null }): {
  fromAccount: number; left: number; baki: number; owesAfter: number;
  block: null | { reason: "overpaid" | "noCredit" | "overLimit"; by: number };
} {
  const fromAccount = Math.min(money.account, total);
  const left = total - fromAccount;
  const baki = Math.max(left - paidNow, 0);
  const owesAfter = money.owes + baki;
  const over = credit.limit === null ? 0 : owesAfter - credit.limit;
  const block = paidNow > left ? { reason: "overpaid" as const, by: paidNow - left }
    : baki === 0 ? null
    : !credit.on ? { reason: "noCredit" as const, by: baki }
    : over > 0 ? { reason: "overLimit" as const, by: over }
    : null;
  return { fromAccount, left, baki, owesAfter, block };
}

// ---------------------------------------------------------------- What a shop owes (T37)

/** A shop bill's state today. Late beats part and baki. */
export type BillState = "paid" | "part" | "baki" | "late" | "cancelled";

export function billState(b: { total: number; stillOwed: number; lateDays: number; cancelled: boolean }): BillState {
  if (b.cancelled) return "cancelled";
  if (b.stillOwed <= 0) return "paid";
  if (b.lateDays > 0) return "late";
  return b.stillOwed < b.total ? "part" : "baki";
}

/**
 * Which bills a payment pays, as shop_bill_balances() will: the oldest first.
 * `bills` oldest first; only the bills it reaches are listed.
 */
export function paysBills(amount: number, bills: { code: string; stillOwed: number }[]): { code: string; pays: number; left: number }[] {
  const out: { code: string; pays: number; left: number }[] = [];
  let rest = amount;
  for (const b of bills) {
    if (rest <= 0) break;
    if (b.stillOwed <= 0) continue;
    const pays = Math.min(rest, b.stillOwed);
    out.push({ code: b.code, pays, left: b.stillOwed - pays });
    rest -= pays;
  }
  return out;
}

// ---------------------------------------------------------------- Cards that filter (T42)

/** Which bills a shop's money card shows (`?bills=`): still owed, late, or this month's (not cancelled). Null: all. */
export function pickBills<T extends { stillOwed: number; lateDays: number; state: string; createdAt: string }>(
  bills: T[], show: "owing" | "late" | "month" | null, monthStartKey: number, keyOf: (iso: string) => number,
): T[] {
  if (show === "owing") return bills.filter((b) => b.stillOwed > 0);
  if (show === "late") return bills.filter((b) => b.lateDays > 0);
  if (show === "month") return bills.filter((b) => b.state !== "cancelled" && keyOf(b.createdAt) >= monthStartKey);
  return bills;
}
