import "server-only";
import { loadPictures } from "./pictures";
import { counterItemOf, type CounterRow } from "./sales";
import type { PriceFrom, ShopItem, ShopMoney } from "./shop-bill-rules";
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
