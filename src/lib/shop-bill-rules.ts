// Rules for selling to external shops (T32). No server-only imports, so they
// can be unit-tested. The database works out every price itself with
// shop_price() (supabase/migrations/*_shop_prices.sql); keep them alike.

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
