import "server-only";
import { canSeeCosts } from "./costs";
import { loadPictures } from "./pictures";
import { pctOnCost } from "./profit";
import { createClient } from "./supabase/server";

// The Super Admin dashboard (T20). Profit per product is Prem Sir's only: the
// database refuses everyone else (profit_by_product()), and this never asks
// for anyone else, so no cost or profit is ever read for them.

export type ProductProfit = {
  productId: string;
  productName: string;
  photoUrl: string | null;
  qty: number;
  /** Paisa: what the lines brought in (after discount and VAT), their cost, and the difference. */
  sales: number;
  cost: number;
  profit: number;
  /** % on cost, one decimal; null when the cost is 0. */
  pct: number | null;
};

export type ProfitSummary = {
  sales: number;
  cost: number;
  profit: number;
  pct: number | null;
  /** Lines left out because their size has no cost. */
  noCost: number;
  /** Agents' commission already taken off the profit (T50, step C), paisa. */
  commission: number;
  top: ProductProfit[];
};

type ProfitJson = {
  sales: number | string; cost: number | string; profit: number | string; no_cost: number | string; commission?: number | string;
  top: { product_id: string; product_name: string; qty: number | string; sales: number | string; cost: number | string; profit: number | string }[];
};

/**
 * Profit at today's cost for sales from `from` to `to` (ISO; null = no limit)
 * at one place (null = all), with the `limit` products that made the most.
 * Null for anyone but Super Admin.
 */
export async function loadProductProfit(opts: { from: string | null; to?: string | null; place: string | null; limit?: number }): Promise<ProfitSummary | null> {
  if (!(await canSeeCosts())) return null;
  const supabase = await createClient();
  const [{ data, error }, picture] = await Promise.all([
    supabase.rpc("profit_by_product", { p_from: opts.from, p_to: opts.to ?? null, p_location: opts.place, p_limit: opts.limit ?? 5 }),
    loadPictures(),
  ]);
  if (error) throw new Error(`Couldn't read profit by product: ${error.message}`);
  const r = data as ProfitJson;
  const profit = Number(r.profit);
  const cost = Number(r.cost);
  return {
    sales: Number(r.sales),
    cost,
    profit,
    pct: pctOnCost(profit, cost),
    noCost: Number(r.no_cost),
    commission: Number(r.commission ?? 0),
    top: r.top.map((t) => ({
      productId: t.product_id,
      productName: t.product_name,
      photoUrl: picture(t.product_id),
      qty: Number(t.qty),
      sales: Number(t.sales),
      cost: Number(t.cost),
      profit: Number(t.profit),
      pct: pctOnCost(Number(t.profit), Number(t.cost)),
    })),
  };
}
