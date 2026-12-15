import { describe, expect, it } from "vitest";
import { checkCredit, checkPct, shopPrice } from "./shop-bill-rules";

describe("shopPrice", () => {
  it("the typed price wins, then the shop's percentage, then the normal one", () => {
    expect(shopPrice(20000, 15500, 28, 25)).toEqual({ price: 15500, from: "typed" });
    expect(shopPrice(20000, null, 28, 25)).toEqual({ price: 14400, from: "shop" });
    expect(shopPrice(20000, null, null, 25)).toEqual({ price: 15000, from: "normal" });
  });

  it("keeps the paisa, and 0% is a real percentage", () => {
    expect(shopPrice(19900, null, null, 25)?.price).toBe(14925);
    expect(shopPrice(20000, null, 0, 25)).toEqual({ price: 20000, from: "shop" });
  });

  it("no MRP needs a typed price", () => {
    expect(shopPrice(null, null, 28, 25)).toBeNull();
    expect(shopPrice(null, 9000, null, 25)).toEqual({ price: 9000, from: "typed" });
  });

  it("half a paisa goes up, as in the database", () => {
    expect(shopPrice(4950, null, null, 25)?.price).toBe(3713); // 3712.5
    expect(shopPrice(10000, null, 28.35, 25)?.price).toBe(7165);
  });
});

describe("checkPct (T34)", () => {
  it("takes 0 up to under 100, with at most 2 decimals", () => {
    expect(checkPct("27.5")).toBe(27.5);
    expect(checkPct(" 28 ")).toBe(28);
    expect(checkPct("0")).toBe(0);
    expect(checkPct("99.99")).toBe(99.99);
  });

  it("refuses 100 and more, below 0, 3 decimals and empty", () => {
    for (const bad of ["100", "-1", "25.555", "", "abc", "1e1"]) expect(checkPct(bad)).toBeNull();
  });
});

describe("checkCredit (T34)", () => {
  it("turns a limit in rupees and days into paisa and a whole number", () => {
    expect(checkCredit("20,000", "30")).toEqual({ limit: 2000000, days: 30 });
    expect(checkCredit("Rs 500.50", " 365 ")).toEqual({ limit: 50050, days: 365 });
  });

  it("refuses an empty or 0 limit, and days outside 1 to 365", () => {
    for (const [limit, days] of [["0", "30"], ["", "30"], ["20000", "0"], ["20000", "366"], ["20000", ""], ["20000", "2.5"], ["abc", "30"]]) {
      expect(checkCredit(limit, days)).toBeNull();
    }
  });
});
