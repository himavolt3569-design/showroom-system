import { describe, expect, it } from "vitest";
import { shopPrice } from "./shop-bill-rules";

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
