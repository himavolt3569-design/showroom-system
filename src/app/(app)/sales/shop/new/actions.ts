"use server";

import { revalidatePath } from "next/cache";
import { can } from "@/lib/permissions";
import { SHOP_METHODS, type ShopItem, type ShopMethod } from "@/lib/shop-bill-rules";
import { loadShopItems, loadShopMoney } from "@/lib/shop-bills";
import { loadShop } from "@/lib/shops";
import { isUuid } from "@/lib/staff";
import { createClient } from "@/lib/supabase/server";

// A bill for an external shop (T35). Needs "Sell to shops". Runs as the
// logged-in person through save_shop_bill() (T33), which works out every
// price, total, batch and limit again and checks the permissions. The screen
// gives the bill its id, so Save pressed again after the internet dropped
// returns the first bill instead of making a second one.

export type ShopBillPayload = {
  id: string;
  shopId: string;
  lines: { variantId: string; qty: number; batches: { batchId: string; qty: number }[] }[];
  payments: { method: ShopMethod; amount: number }[];
  expectedTotal: number;
  expectedAccount: number;
  deliveredBy: string | null;
  allowOverLimit: boolean;
};

export type ShopBillFail =
  | "notAllowed" | "shopGone" | "shopOff" | "notExternal" | "placeGone" | "sizeGone" | "noShopPrice" | "expired" | "notEnough"
  | "priceChanged" | "accountChanged" | "badPayment" | "overpaid" | "noCredit" | "overLimit" | "noOverLimit" | "badInput" | "failed";

/** The shop as the bill screen needs it. */
export type BillShop = { id: string; name: string; active: boolean; creditOn: boolean; creditLimit: number | null; creditDays: number | null };
export type ShopSide = { shop: BillShop; items: ShopItem[]; money: Awaited<ReturnType<typeof loadShopMoney>> };

export type ShopBillResult =
  | { ok: true; code: string }
  | { ok: false; reason: ShopBillFail; detail: number | null; /** Fresh items, money and credit: the screen may be out of date. */ side: ShopSide | null };

// no_over_limit before over_limit: the names are matched as parts of the message.
const REASONS: [string, ShopBillFail][] = [
  ["not_allowed", "notAllowed"], ["shop_gone", "shopGone"], ["shop_off", "shopOff"], ["not_external", "notExternal"],
  ["location_deleted", "placeGone"], ["size_deleted", "sizeGone"], ["batch_mismatch", "sizeGone"], ["no_shop_price", "noShopPrice"],
  ["expired", "expired"], ["not_enough", "notEnough"], ["price_changed", "priceChanged"], ["account_changed", "accountChanged"],
  ["bad_payments", "badPayment"], ["overpaid", "overpaid"], ["no_credit", "noCredit"], ["no_over_limit", "noOverLimit"],
  ["over_limit", "overLimit"], ["no_items", "badInput"], ["too_many_items", "badInput"], ["same_size_twice", "badInput"],
  ["bad_qty", "badInput"], ["bad_delivered_by", "badInput"], ["bad_note", "badInput"],
];

function reasonOf(error: { code?: string; message: string }): ShopBillFail {
  const found = REASONS.find(([key]) => error.message.includes(key));
  if (found) return found[1];
  if (error.code === "42501") return "notAllowed";
  console.error("saveShopBill:", error.code, error.message);
  return "failed";
}

/** A shop's items at its price, what it owes and its credit. Null when it isn't an external shop that is on. */
export async function shopBillData(shopId: string): Promise<ShopSide | null> {
  if (!isUuid(shopId) || !(await can("shops.sell"))) return null;
  const shop = await loadShop(shopId);
  if (!shop || shop.kind !== "external" || !shop.active) return null;
  const [items, money] = await Promise.all([loadShopItems(shop.id, shop.pricePct), loadShopMoney(shop.id)]);
  return {
    shop: { id: shop.id, name: shop.name, active: shop.active, creditOn: shop.creditOn, creditLimit: shop.creditLimit, creditDays: shop.creditDays },
    items, money,
  };
}

const whole = (n: unknown, min: number) => Number.isSafeInteger(n) && (n as number) >= min;

export async function saveShopBill(p: ShopBillPayload): Promise<ShopBillResult> {
  const refused = (reason: ShopBillFail): ShopBillResult => ({ ok: false, reason, detail: null, side: null });
  if (!isUuid(p.id) || !isUuid(p.shopId)) return refused("shopGone");
  if (!(await can("shops.sell"))) return refused("notAllowed");
  if (!Array.isArray(p.lines) || !Array.isArray(p.payments)
    || !p.lines.every((l) => isUuid(l.variantId) && whole(l.qty, 1) && Array.isArray(l.batches) && l.batches.every((b) => isUuid(b.batchId) && whole(b.qty, 1)))
    || !p.payments.every((x) => (SHOP_METHODS as readonly string[]).includes(x.method) && whole(x.amount, 1))
    || !whole(p.expectedTotal, 0) || !whole(p.expectedAccount, 0)
    || (p.deliveredBy !== null && (typeof p.deliveredBy !== "string" || p.deliveredBy.length > 80))) {
    return refused("badInput");
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_shop_bill", {
    p: {
      id: p.id,
      shop_id: p.shopId,
      lines: p.lines.map((l) => ({ variant_id: l.variantId, qty: l.qty, batches: l.batches.map((b) => ({ batch_id: b.batchId, qty: b.qty })) })),
      payments: p.payments.map((x) => ({ method: x.method, amount_paisa: x.amount })),
      expected_total_paisa: p.expectedTotal,
      expected_account_paisa: p.expectedAccount,
      delivered_by: p.deliveredBy,
      allow_over_limit: p.allowOverLimit === true,
    },
  });
  if (error) {
    const detail = error.details && /^-?\d+$/.test(error.details) ? Number(error.details) : null;
    // Prices, stock, money or credit may have changed since the screen opened: send them again.
    return { ok: false, reason: reasonOf(error), detail, side: await shopBillData(p.shopId) };
  }
  revalidatePath("/inventory", "layout");
  revalidatePath("/sales", "layout");
  revalidatePath(`/branches/${p.shopId}`);
  return { ok: true, code: (data as { code: string }).code };
}
