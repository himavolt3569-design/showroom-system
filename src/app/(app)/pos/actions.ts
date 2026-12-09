"use server";

import { revalidatePath } from "next/cache";
import { can } from "@/lib/permissions";
import { loadCounterItems } from "@/lib/sales";
import type { CounterItem, PayMethod } from "@/lib/sale-rules";
import { createClient } from "@/lib/supabase/server";

// Selling at the counter (T23b). Needs "Make sales". Runs as the logged-in
// person through save_sale(), which works out every price, total and batch
// again, checks the permissions and writes the sale, its payments and its
// ledger lines in one go. The browser's totals are never trusted: it sends
// the total it showed, and a changed price is refused (priceChanged).

export type SalePayload = {
  locationId: string;
  expectedTotal: number;
  discount: number;
  lines: { variantId: string; qty: number; typedPrice: number | null; expiredReason: string | null; batches: { batchId: string; qty: number }[] }[];
  payments: { method: PayMethod; amount: number }[];
  cashReceived: number | null;
  customerName: string | null;
  customerPhone: string | null;
};

export type SaleFail =
  | "notAllowed" | "sellingOff" | "placeGone" | "sizeGone" | "noPrice" | "notEnough" | "expired" | "priceChanged"
  | "noDiscount" | "badDiscount" | "noPriceChange" | "overMrp" | "noExpired" | "notPaid" | "cashShort" | "badPayment" | "badCustomer" | "failed";

export type SaleResult =
  | { ok: true; id: string; code: string; total: number; change: number; items: CounterItem[] }
  | { ok: false; reason: SaleFail; detail: number | null; items: CounterItem[] | null };

const REASONS: [string, SaleFail][] = [
  ["selling_off", "sellingOff"], ["location_deleted", "placeGone"], ["size_deleted", "sizeGone"], ["batch_mismatch", "sizeGone"],
  ["no_price_change", "noPriceChange"], ["no_price", "noPrice"], ["not_enough", "notEnough"], ["no_expired", "noExpired"], ["expired", "expired"],
  ["price_changed", "priceChanged"], ["no_discount", "noDiscount"], ["bad_discount", "badDiscount"], ["over_mrp", "overMrp"],
  ["not_paid", "notPaid"], ["cash_short", "cashShort"], ["bad_payments", "badPayment"],
  ["bad_customer", "badCustomer"], ["not_allowed", "notAllowed"],
];

function reasonOf(error: { code?: string; message: string }): SaleFail {
  const found = REASONS.find(([key]) => error.message.includes(key));
  if (found) return found[1];
  if (error.code === "42501") return "notAllowed";
  console.error("sell:", error.code, error.message);
  return "failed";
}

/** The counter's items again, e.g. after a sale or when stock may have changed. */
export async function refreshCounter(placeId: string): Promise<CounterItem[] | null> {
  if (!(await can("sales.create"))) return null;
  return loadCounterItems(placeId);
}

export async function sell(p: SalePayload): Promise<SaleResult> {
  if (!(await can("sales.create"))) return { ok: false, reason: "notAllowed", detail: null, items: null };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_sale", {
    p: {
      location_id: p.locationId,
      expected_total_paisa: p.expectedTotal,
      discount_paisa: p.discount,
      customer_name: p.customerName,
      customer_phone: p.customerPhone,
      lines: p.lines.map((l) => ({
        variant_id: l.variantId,
        qty: l.qty,
        typed_price_paisa: l.typedPrice,
        expired_reason: l.expiredReason,
        batches: l.batches.map((b) => ({ batch_id: b.batchId, qty: b.qty })),
      })),
      payments: p.payments.map((x) => ({ method: x.method, amount_paisa: x.amount })),
      cash_received_paisa: p.cashReceived,
    },
  });
  if (error) {
    const detail = error.details && /^-?\d+$/.test(error.details) ? Number(error.details) : null;
    // Stock or prices may have changed since the counter opened: send them again.
    return { ok: false, reason: reasonOf(error), detail, items: await loadCounterItems(p.locationId) };
  }
  revalidatePath("/inventory", "layout");
  const saved = data as { id: string; code: string; total_paisa: number; change_paisa: number };
  return { ok: true, id: saved.id, code: saved.code, total: Number(saved.total_paisa), change: Number(saved.change_paisa), items: await loadCounterItems(p.locationId) };
}
