import { describe, expect, it } from "vitest";
import { overallProfit, pctOnCost, profitOnCost } from "./profit";

// Spec section "Profit": profit % is "profit on cost" = (selling − cost) ÷ cost × 100.
// Money is whole paisa (Rs 50 = 5000).

describe("profitOnCost", () => {
  it("bought Rs 50, sold Rs 70 → Rs 20, 40%", () => {
    expect(profitOnCost(5000, 7000)).toEqual({ profit: 2000, pct: 40 });
  });

  it("gives % with one decimal: bought Rs 30, sold Rs 40 → 33.3%", () => {
    expect(profitOnCost(3000, 4000)).toEqual({ profit: 1000, pct: 33.3 });
  });

  it("rounds half up: 2/3 of a % → 0.7", () => {
    expect(profitOnCost(15000, 15100)?.pct).toBe(0.7);
  });

  it("shows a loss as minus", () => {
    expect(profitOnCost(10000, 8000)).toEqual({ profit: -2000, pct: -20 });
  });

  it("selling at cost is 0", () => {
    expect(profitOnCost(10000, 10000)).toEqual({ profit: 0, pct: 0 });
  });

  it("no cost → no profit (never 100%)", () => {
    expect(profitOnCost(null, 7000)).toBeNull();
    expect(profitOnCost(0, 7000)).toBeNull();
    expect(profitOnCost(Number.NaN, 7000)).toBeNull();
  });

  it("no selling price, or a zero one → no profit", () => {
    expect(profitOnCost(5000, null)).toBeNull();
    expect(profitOnCost(5000, 0)).toBeNull();
    expect(profitOnCost(5000, Number.NaN)).toBeNull();
  });

  it("never sees a negative cost or price as real", () => {
    expect(profitOnCost(-5000, 7000)).toBeNull();
    expect(profitOnCost(5000, -7000)).toBeNull();
  });
});

describe("overallProfit", () => {
  it("is weighted by money, not the average of the %", () => {
    // 10 × (50 → 70) = cost 500, profit 200; 1 × (100 → 110) = cost 100, profit 10.
    // Weighted: 210 ÷ 600 = 35%. The plain average of 40% and 10% would be 25%.
    expect(overallProfit([
      { cost: 5000, price: 7000, qty: 10 },
      { cost: 10000, price: 11000, qty: 1 },
    ])).toEqual({ profit: 21000, cost: 60000, sales: 81000, pct: 35, counted: 2, skipped: 0 });
  });

  it("one item is the same as profitOnCost", () => {
    expect(overallProfit([{ cost: 5000, price: 7000, qty: 1 }])).toMatchObject({ profit: 2000, pct: 40 });
  });

  it("qty defaults to 1", () => {
    expect(overallProfit([{ cost: 5000, price: 7000 }, { cost: 5000, price: 6000 }])).toMatchObject({ profit: 3000, cost: 10000, pct: 30 });
  });

  it("leaves out items with no cost or price, and says how many", () => {
    expect(overallProfit([
      { cost: 5000, price: 7000, qty: 2 },
      { cost: null, price: 9000, qty: 5 },
      { cost: 4000, price: null, qty: 1 },
    ])).toEqual({ profit: 4000, cost: 10000, sales: 14000, pct: 40, counted: 1, skipped: 2 });
  });

  it("leaves out items with no quantity", () => {
    expect(overallProfit([{ cost: 5000, price: 7000, qty: 0 }, { cost: 5000, price: 6000, qty: 1 }])).toMatchObject({ pct: 20, counted: 1, skipped: 1 });
  });

  it("takes part quantities (1.5 kg)", () => {
    expect(overallProfit([{ cost: 10000, price: 12000, qty: 1.5 }])).toMatchObject({ profit: 3000, cost: 15000, pct: 20 });
  });

  it("counts a loss against the profit", () => {
    expect(overallProfit([
      { cost: 5000, price: 7000, qty: 1 },
      { cost: 5000, price: 4000, qty: 1 },
    ])).toMatchObject({ profit: 1000, pct: 10 });
  });

  it("nothing with a cost and a price → null", () => {
    expect(overallProfit([])).toBeNull();
    expect(overallProfit([{ cost: null, price: 7000, qty: 1 }])).toBeNull();
  });
});

describe("pctOnCost", () => {
  it("is profit ÷ cost × 100, one decimal", () => {
    expect(pctOnCost(2000, 5000)).toBe(40);
    expect(pctOnCost(1000, 3000)).toBe(33.3);
  });
  it("shows a loss as minus", () => {
    expect(pctOnCost(-1000, 9000)).toBe(-11.1);
  });
  it("has no % without a cost", () => {
    expect(pctOnCost(500, 0)).toBeNull();
    expect(pctOnCost(500, -1)).toBeNull();
  });
});
