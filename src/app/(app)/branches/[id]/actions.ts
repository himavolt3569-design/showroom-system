"use server";

import { revalidatePath } from "next/cache";
import { agentFail, myBag, type AgentResult } from "@/lib/agents";
import { can } from "@/lib/permissions";
import { SHOP_METHODS, type ShopMethod } from "@/lib/shop-bill-rules";
import { isUuid } from "@/lib/staff";
import { createClient } from "@/lib/supabase/server";

// An external shop's own price and credit (T34), and its payments (T37).
// Each action checks the permission; the database functions (T32, T33)
// check it again, and the change log names the person.

export type ShopMoneyFail =
  | "notAllowed" | "shopGone" | "notExternal" | "badPct" | "badCredit"
  | "badDate" | "futureDate" | "badAmount" | "badMethod" | "badReference" | "badNote"
  | "overOwed" | "overAccount" | "givenBack" | "alreadyCancelled" | "badReason" | "notFound" | "failed";
export type ShopMoneyResult = { ok: true } | { ok: false; reason: ShopMoneyFail; detail: number | null };

/** save_shop_payment()'s and give_money_back()'s `p`, in camelCase. Amount in paisa, date as YYYY-MM-DD. */
export type ShopPaymentPayload = {
  id: string; shopId: string; paidOn: string; amountPaisa: number; method: ShopMethod; reference?: string; note?: string;
};

const REASONS: [string, ShopMoneyFail][] = [
  ["not_allowed", "notAllowed"], ["shop_gone", "shopGone"], ["not_external", "notExternal"], ["bad_pct", "badPct"], ["bad_credit", "badCredit"],
  ["bad_date", "badDate"], ["future_date", "futureDate"], ["bad_amount", "badAmount"], ["bad_method", "badMethod"],
  ["bad_reference", "badReference"], ["bad_note", "badNote"], ["over_owed", "overOwed"], ["over_account", "overAccount"],
  ["given_back", "givenBack"], ["already_cancelled", "alreadyCancelled"], ["bad_reason", "badReason"], ["not_found", "notFound"],
];

function fail(where: string, error: { code?: string; message: string; details?: string | null }): ShopMoneyResult {
  const found = REASONS.find(([key]) => error.message.includes(key));
  const detail = error.details && /^\d+$/.test(error.details) ? Number(error.details) : null;
  if (found) return { ok: false, reason: found[1], detail };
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

/** Checks a payment's shape before the database sees it; the database checks it all again. */
function badPayment(p: ShopPaymentPayload): ShopMoneyFail | null {
  if (!p || !isUuid(p.id) || !isUuid(p.shopId)) return "shopGone";
  if (typeof p.paidOn !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(p.paidOn)) return "badDate";
  if (!Number.isSafeInteger(p.amountPaisa) || p.amountPaisa < 1) return "badAmount";
  if (!SHOP_METHODS.includes(p.method)) return "badMethod";
  if (p.reference !== undefined && (typeof p.reference !== "string" || p.reference.length > 60)) return "badReference";
  if (p.note !== undefined && (typeof p.note !== "string" || p.note.length > 300)) return "badNote";
  return null;
}

async function shopMoney(fn: "save_shop_payment" | "give_money_back", p: ShopPaymentPayload): Promise<ShopMoneyResult> {
  const bad = badPayment(p);
  if (bad) return refused(bad);
  const supabase = await createClient();
  const { error } = await supabase.rpc(fn, {
    p: { id: p.id, shop_id: p.shopId, paid_on: p.paidOn, amount_paisa: p.amountPaisa, method: p.method, reference: p.reference ?? null, note: p.note ?? null },
  });
  if (error) return fail(fn, error);
  revalidatePath(`/branches/${p.shopId}`);
  return { ok: true };
}

/** A payment taken later; it pays the oldest bills first. Needs "Collect cash". The same `id` again saves nothing new. */
export async function takePayment(p: ShopPaymentPayload): Promise<ShopMoneyResult> {
  if (!(await can("cash.collect"))) return refused("notAllowed");
  return shopMoney("save_shop_payment", p);
}

/** Money on the shop's account paid back to it. Needs "Cancel sales". */
export async function giveMoneyBack(p: ShopPaymentPayload): Promise<ShopMoneyResult> {
  if (!(await can("sales.cancel"))) return refused("notAllowed");
  return shopMoney("give_money_back", p);
}

/** Cancels a payment or money given back, once, with a reason. Needs "Cancel sales". */
export async function cancelShopPayment(id: string, reason: string): Promise<ShopMoneyResult> {
  if (!isUuid(id)) return refused("notFound");
  if (!(await can("sales.cancel"))) return refused("notAllowed");
  const why = typeof reason === "string" ? reason.trim() : "";
  if (!why || why.length > 300) return refused("badReason");
  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_shop_payment", { p_id: id, p_reason: why });
  if (error) return fail("cancelShopPayment", error);
  revalidatePath("/branches", "layout");
  return { ok: true };
}

/**
 * An external shop's agent (T46); null = no agent, the office serves it.
 * "Add and edit shops", never an agent: set_shop_agent() checks both again.
 * Old bills and payments keep the agent who made them.
 */
export async function setShopAgent(shopId: string, agentId: string | null): Promise<AgentResult> {
  if (!isUuid(shopId) || (agentId !== null && !isUuid(agentId))) return { ok: false, problem: "not_allowed" };
  if (!(await can("shops.manage")) || (await myBag())) return { ok: false, problem: "not_allowed" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_shop_agent", { p_shop: shopId, p_agent: agentId });
  if (error) return agentFail("setShopAgent", error);
  revalidatePath("/branches", "layout");
  revalidatePath("/settings/staff", "layout");
  return { ok: true };
}
