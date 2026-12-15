import "server-only";
import { loadItemPreviews, loadPictures, type ItemPreview } from "./pictures";
import { loadPeopleNames } from "./purchases";
import { counterItemOf, type CounterRow } from "./sales";
import { billState, type BillState, type PriceFrom, type ShopItem, type ShopMethod, type ShopMoney } from "./shop-bill-rules";
import { normalShopPct } from "./shops";
import { warnIfCut } from "./supabase/max-rows";
import { createClient } from "./supabase/server";

// Shop bills (T35): what the New bill screen reads. The database works every
// price and balance out itself (…_shop_bills.sql); these only read them.

/**
 * Every size at Company, at this shop's price (shop_bill_items(); empty
 * without "Sell to shops"). A size with no shop price has `priceFrom` null.
 */
export async function loadShopItems(shopId: string, shopPct: number | null): Promise<ShopItem[]> {
  const supabase = await createClient();
  const [{ data, error }, picture, normal] = await Promise.all([
    supabase.rpc("shop_bill_items", { p_shop: shopId }),
    loadPictures(),
    normalShopPct(),
  ]);
  if (error) throw new Error(`Couldn't read the items for the shop: ${error.message}`);
  warnIfCut("shop_bill_items", data);
  return (data as (CounterRow & { price_from: PriceFrom | null })[]).map((r) => {
    const priceFrom = r.price_paisa === null ? null : r.price_from;
    return {
      ...counterItemOf(r, picture),
      priceFrom,
      offPct: priceFrom === "shop" ? shopPct : priceFrom === "normal" ? normal : null,
    };
  });
}

/** What the shop owes now, and its oldest late bill for the red warning. */
export async function loadShopMoney(shopId: string): Promise<ShopMoney & { lateDays: number; lateCode: string | null }> {
  const supabase = await createClient();
  const [total, bills] = await Promise.all([
    supabase.rpc("shop_balances", { p_shop: shopId }),
    supabase.rpc("shop_bill_balances", { p_shop: shopId }),
  ]);
  if (total.error) throw new Error(`Couldn't read what the shop owes: ${total.error.message}`);
  if (bills.error) throw new Error(`Couldn't read the shop's bills: ${bills.error.message}`);
  const row = (total.data as { owes_paisa: number | string; late_paisa: number | string; account_paisa: number | string }[])[0];
  const oldest = (bills.data as { sale_id: string; late_days: number }[])
    .filter((b) => b.late_days > 0)
    .sort((a, b) => b.late_days - a.late_days)[0];
  let lateCode: string | null = null;
  if (oldest) {
    const { data } = await supabase.from("sales").select("code").eq("id", oldest.sale_id).maybeSingle<{ code: string }>();
    lateCode = data?.code ?? null;
  }
  return {
    owes: Number(row?.owes_paisa ?? 0),
    late: Number(row?.late_paisa ?? 0),
    account: Number(row?.account_paisa ?? 0),
    lateDays: oldest?.late_days ?? 0,
    lateCode,
  };
}

// ---------------------------------------------------------------- What a shop owes (T37)

export type ShopBill = {
  id: string; code: string; createdAt: string; dueOn: string; items: ItemPreview[];
  total: number; stillOwed: number; lateDays: number; state: BillState; cancelReason: string | null;
};

export type ShopPayment = {
  id: string; kind: "payment" | "given_back"; paidOn: string; amount: number; method: ShopMethod;
  reference: string | null; note: string | null; billCode: string | null; /** Its bill was cancelled: the money is on the shop's account. */ billCancelled: boolean;
  byName: string | null; cancelReason: string | null; cancelled: boolean;
};

type Num = number | string;

/** A shop's bills, newest first, with what each still owes today (shop_bill_balances()). */
export async function loadShopBills(shopId: string): Promise<ShopBill[]> {
  const supabase = await createClient();
  const [{ data, error }, balances] = await Promise.all([
    supabase.from("sales").select("id, code, created_at, due_on, total_paisa, cancelled_at, cancel_reason")
      .eq("shop_id", shopId).order("created_at", { ascending: false }),
    supabase.rpc("shop_bill_balances", { p_shop: shopId }),
  ]);
  if (error) throw new Error(`Couldn't read the shop's bills: ${error.message}`);
  if (balances.error) throw new Error(`Couldn't read the shop's bills: ${balances.error.message}`);
  warnIfCut("loadShopBills", data);
  const rows = data as { id: string; code: string; created_at: string; due_on: string; total_paisa: Num; cancelled_at: string | null; cancel_reason: string | null }[];
  const owed = new Map((balances.data as { sale_id: string; still_owed_paisa: Num; late_days: number }[]).map((b) => [b.sale_id, b]));
  const items = await loadItemPreviews({ table: "sale_items", parent: "sale_id" }, rows.map((r) => r.id));
  return rows.map((r) => {
    const total = Number(r.total_paisa);
    const cancelled = r.cancelled_at !== null;
    const b = owed.get(r.id);
    const stillOwed = cancelled ? 0 : Number(b?.still_owed_paisa ?? 0);
    const lateDays = cancelled ? 0 : (b?.late_days ?? 0);
    return {
      id: r.id, code: r.code, createdAt: r.created_at, dueOn: r.due_on, items: items.get(r.id) ?? [],
      total, stillOwed, lateDays, state: billState({ total, stillOwed, lateDays, cancelled }), cancelReason: r.cancel_reason,
    };
  });
}

/** A shop's payments and money given back, newest first, cancelled ones too. */
export async function loadShopPayments(shopId: string): Promise<ShopPayment[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("shop_payments")
    .select("id, kind, paid_on, amount_paisa, method, reference, note, created_by, cancelled_at, cancel_reason, sales(code, cancelled_at)")
    .eq("shop_id", shopId).order("paid_on", { ascending: false }).order("created_at", { ascending: false });
  if (error) throw new Error(`Couldn't read the shop's payments: ${error.message}`);
  warnIfCut("loadShopPayments", data);
  const rows = data as unknown as {
    id: string; kind: ShopPayment["kind"]; paid_on: string; amount_paisa: Num; method: ShopMethod; reference: string | null; note: string | null;
    created_by: string | null; cancelled_at: string | null; cancel_reason: string | null; sales: { code: string; cancelled_at: string | null } | null;
  }[];
  const names = await loadPeopleNames(rows.map((r) => r.created_by));
  return rows.map((r) => ({
    id: r.id, kind: r.kind, paidOn: r.paid_on, amount: Number(r.amount_paisa), method: r.method, reference: r.reference, note: r.note,
    billCode: r.sales?.code ?? null, billCancelled: Boolean(r.sales?.cancelled_at),
    byName: r.created_by ? (names.get(r.created_by) ?? null) : null, cancelReason: r.cancel_reason, cancelled: r.cancelled_at !== null,
  }));
}

/** What every external shop owes, for the Branches list. Empty for people who may not see shops' money. */
export async function loadBalances(): Promise<Map<string, ShopMoney>> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("shop_balances", { p_shop: null });
  if (error) throw new Error(`Couldn't read what shops owe: ${error.message}`);
  return new Map((data as { shop_id: string; owes_paisa: Num; late_paisa: Num; account_paisa: Num }[]).map((r) => [
    r.shop_id, { owes: Number(r.owes_paisa), late: Number(r.late_paisa), account: Number(r.account_paisa) },
  ]));
}
