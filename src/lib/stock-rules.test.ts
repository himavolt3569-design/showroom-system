import { describe, expect, it } from "vitest";
import { DEFAULT_LOW_STOCK, groupOnHand, mayTakeOut, placeTotals, stockAlertOrder, stockState, stockValue, sumMovements } from "./stock-rules";

describe("sumMovements", () => {
  it("stock on hand is the sum of every in and out", () => {
    expect(sumMovements([])).toBe(0);
    expect(sumMovements([{ qty: 100 }, { qty: -24 }, { qty: 50 }, { qty: -6 }])).toBe(120);
  });
});

describe("groupOnHand", () => {
  it("adds up per size and batch; no batch is its own pile", () => {
    const moves = [
      { variantId: "a", batchId: "b1", qty: 10 },
      { variantId: "a", batchId: "b1", qty: -4 },
      { variantId: "a", batchId: null, qty: 7 },
      { variantId: "a", batchId: "b2", qty: 5 },
      { variantId: "c", batchId: null, qty: 3 },
      { variantId: "c", batchId: null, qty: -3 },
    ];
    const piles = groupOnHand(moves);
    expect(piles).toEqual([
      { variantId: "a", batchId: "b1", qty: 6 },
      { variantId: "a", batchId: null, qty: 7 },
      { variantId: "a", batchId: "b2", qty: 5 },
      { variantId: "c", batchId: null, qty: 0 },
    ]);
  });
});

describe("mayTakeOut", () => {
  it("never lets stock go below zero", () => {
    expect(mayTakeOut(12, 12)).toBe(true);
    expect(mayTakeOut(12, 1)).toBe(true);
    expect(mayTakeOut(12, 13)).toBe(false);
    expect(mayTakeOut(0, 1)).toBe(false);
  });

  it("takes out whole positive amounts only", () => {
    expect(mayTakeOut(12, 0)).toBe(false);
    expect(mayTakeOut(12, -2)).toBe(false);
    expect(mayTakeOut(12, 1.5)).toBe(false);
  });
});

describe("stockState", () => {
  it("the default low level is 10", () => {
    expect(DEFAULT_LOW_STOCK).toBe(10);
  });

  it("0 or less is out, at or below the low level is low, above it is fine", () => {
    expect(stockState(0, 10)).toBe("out");
    expect(stockState(1, 10)).toBe("low");
    expect(stockState(10, 10)).toBe("low");
    expect(stockState(11, 10)).toBe("ok");
  });

  it("a low level of 0 only warns when out", () => {
    expect(stockState(0, 0)).toBe("out");
    expect(stockState(1, 0)).toBe("ok");
  });
});

describe("stockAlertOrder", () => {
  it("out of stock first, then the fewest left, then by name", () => {
    const rows = [
      { state: "low" as const, onHand: 8, name: "Tea" },
      { state: "ok" as const, onHand: 90, name: "Milk" },
      { state: "out" as const, onHand: 0, name: "Rice" },
      { state: "low" as const, onHand: 3, name: "Oil" },
      { state: "low" as const, onHand: 3, name: "Bread" },
    ];
    expect([...rows].sort(stockAlertOrder).map((r) => r.name)).toEqual(["Rice", "Bread", "Oil", "Tea", "Milk"]);
  });
});

describe("stockValue", () => {
  it("is on hand × the unit price, in paisa, and counts sizes with stock but no price", () => {
    expect(
      stockValue([
        { onHand: 10, unitPaisa: 15000 },
        { onHand: 3, unitPaisa: 28000 },
        { onHand: 5, unitPaisa: null },
        { onHand: 0, unitPaisa: 99900 },
        { onHand: 0, unitPaisa: null },
      ]),
    ).toEqual({ paisa: 234000, unpriced: 1 });
  });

  it("is zero with no stock", () => {
    expect(stockValue([])).toEqual({ paisa: 0, unpriced: 0 });
  });
});

describe("placeTotals", () => {
  const places = [
    { id: "co", name: "Company" },
    { id: "ktm", name: "Kathmandu" },
    { id: "pkr", name: "Pokhara" },
  ];
  const sizes = new Map([
    ["co", [{ productId: "p", onHand: 10 }, { productId: "p", onHand: 5 }, { productId: "x", onHand: 99 }]],
    ["ktm", [{ productId: "p", onHand: -2 }]],
  ]);
  it("adds a product's sizes per place, 0 where nothing, in the places' order", () => {
    expect(placeTotals(places, sizes, "p")).toEqual([
      { id: "co", name: "Company", onHand: 15 },
      { id: "ktm", name: "Kathmandu", onHand: -2 },
      { id: "pkr", name: "Pokhara", onHand: 0 },
    ]);
  });
  it("ignores other products", () => {
    expect(placeTotals(places, sizes, "nope").map((p) => p.onHand)).toEqual([0, 0, 0]);
  });
});
