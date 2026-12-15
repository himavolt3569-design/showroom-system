"use server";

import { revalidatePath } from "next/cache";
import { can } from "@/lib/permissions";
import { isUuid } from "@/lib/staff";
import { createClient } from "@/lib/supabase/server";

// An external shop's own price and credit (T34). Each action checks the
// permission; set_shop_pct() and set_shop_credit() (T32) check it again,
// and the change log names the person.

export type ShopMoneyFail = "notAllowed" | "shopGone" | "notExternal" | "badPct" | "badCredit" | "failed";
export type ShopMoneyResult = { ok: true } | { ok: false; reason: ShopMoneyFail; detail: number | null };

// shortcut: only T32's names; T35–T37 add T33's when their actions call its functions.
const REASONS: [string, ShopMoneyFail][] = [
  ["not_allowed", "notAllowed"], ["shop_gone", "shopGone"], ["not_external", "notExternal"], ["bad_pct", "badPct"], ["bad_credit", "badCredit"],
];

function fail(where: string, error: { code?: string; message: string }): ShopMoneyResult {
  const found = REASONS.find(([key]) => error.message.includes(key));
  if (found) return { ok: false, reason: found[1], detail: null };
  if (error.code === "42501") return { ok: false, reason: "notAllowed", detail: null };
  console.error(`${where}:`, error.code, error.message);
  return { ok: false, reason: "failed", detail: null };
}

const refused = (reason: ShopMoneyFail): ShopMoneyResult => ({ ok: false, reason, detail: null });
const isPct = (n: unknown) => typeof n === "number" && n >= 0 && n < 100 && Math.round(n * 100) === n * 100;

/** This shop's own % off MRP; null = back to the normal one. Needs "Change prices". */
export async function saveShopPct(shopId: string, pct: number | null): Promise<ShopMoneyResult> {
  if (!isUuid(shopId)) return refused("shopGone");
  if (!(await can("prices.edit"))) return refused("notAllowed");
  if (pct !== null && !isPct(pct)) return refused("badPct");
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_shop_pct", { p_shop: shopId, p_pct: pct });
  if (error) return fail("saveShopPct", error);
  revalidatePath(`/branches/${shopId}`);
  return { ok: true };
}

/** Credit on (with a limit in paisa and days) or off. Off keeps the limit and days. Needs "Manage shop credit". */
export async function saveShopCredit(shopId: string, on: boolean, limit: number | null, days: number | null): Promise<ShopMoneyResult> {
  if (!isUuid(shopId)) return refused("shopGone");
  if (!(await can("shops.credit"))) return refused("notAllowed");
  if (typeof on !== "boolean") return refused("badCredit");
  if (on && !(Number.isSafeInteger(limit) && limit! >= 1 && Number.isInteger(days) && days! >= 1 && days! <= 365)) return refused("badCredit");
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_shop_credit", {
    p_shop: shopId, p_on: on, p_limit_paisa: on ? limit : null, p_days: on ? days : null,
  });
  if (error) return fail("saveShopCredit", error);
  revalidatePath(`/branches/${shopId}`);
  return { ok: true };
}
