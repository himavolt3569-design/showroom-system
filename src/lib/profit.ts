// Profit on cost (T11, spec section "Profit"). Super Admin only: the callers
// decide who sees it; this file only does the maths, so it can be unit-tested.
//
//   Profit (Rs)      = selling price − cost
//   Profit on cost % = profit ÷ cost × 100   (bought Rs 50, sold Rs 70 → Rs 20, 40%)
//   Overall %        = total profit ÷ total cost × 100, weighted by money.
//
// Always labelled "profit on cost", so it is never mixed up with the "% of MRP"
// used for commission. Money is whole paisa, as in the database.
// No cost (or no price) → no profit at all, never a made-up 100%.

export type Profit = {
  /** Paisa; minus is a loss. */
  profit: number;
  /** % on cost, one decimal. */
  pct: number;
};

const real = (paisa: number | null | undefined): paisa is number =>
  typeof paisa === "number" && Number.isFinite(paisa) && paisa > 0;

/** % with one decimal, halves rounded up (away from zero for losses). */
const pctOf = (profit: number, cost: number) => {
  const tenths = (profit / cost) * 1000;
  return (Math.sign(tenths) * Math.round(Math.abs(tenths))) / 10 || 0;
};

/** Profit as % on cost, one decimal. Null when there is no cost to divide by. */
export function pctOnCost(profit: number, cost: number): number | null {
  if (!real(cost) || !Number.isFinite(profit)) return null;
  return pctOf(profit, cost);
}

/** Profit on one piece. Null when the cost or the selling price is missing or zero. */
export function profitOnCost(cost: number | null | undefined, price: number | null | undefined): Profit | null {
  if (!real(cost) || !real(price)) return null;
  const profit = price - cost;
  return { profit, pct: pctOf(profit, cost) };
}

export type ProfitItem = { cost: number | null | undefined; price: number | null | undefined; qty?: number };

export type OverallProfit = Profit & {
  /** Total cost and total sales of the items counted, in paisa. */
  cost: number;
  sales: number;
  /** Items counted, and items left out for want of a cost, a price or a quantity. */
  counted: number;
  skipped: number;
};

/**
 * Profit across many items, weighted by money: 10 × (Rs 50 → 70) and
 * 1 × (Rs 100 → 110) is 35%, not the 25% average of 40% and 10%.
 * Items without a cost, a price or a quantity are left out and counted in
 * `skipped`. Null when nothing could be counted.
 */
export function overallProfit(items: readonly ProfitItem[]): OverallProfit | null {
  let cost = 0;
  let sales = 0;
  let counted = 0;
  for (const item of items) {
    const qty = item.qty ?? 1;
    if (!real(item.cost) || !real(item.price) || !(Number.isFinite(qty) && qty > 0)) continue;
    cost += Math.round(item.cost * qty);
    sales += Math.round(item.price * qty);
    counted++;
  }
  if (!counted) return null;
  const profit = sales - cost;
  return { profit, cost, sales, pct: pctOf(profit, cost), counted, skipped: items.length - counted };
}
