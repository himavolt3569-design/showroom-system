import { describe, expect, it } from "vitest";
import { bestPrice, compareSizes, discountPct, paisaToText, rsToPaisa, unitFromSize } from "./product-rules";

// Harpic, as Prem Sir described it (2026-12-08): 1 for Rs 150, 2 for Rs 280, 3 for Rs 400.
const HARPIC = [{ qty: 2, price: 28000 }, { qty: 3, price: 40000 }];

describe("bestPrice", () => {
  it("prices 1, 2 and 3 pieces at their set prices", () => {
    expect(bestPrice(1, 15000, HARPIC).total).toBe(15000);
    expect(bestPrice(2, 15000, HARPIC).total).toBe(28000);
    expect(bestPrice(3, 15000, HARPIC).total).toBe(40000);
  });

  it("picks the cheapest mix: 5 = 3 + 2 = Rs 680", () => {
    expect(bestPrice(5, 15000, HARPIC)).toEqual({
      total: 68000,
      parts: [{ qty: 3, count: 1, price: 40000 }, { qty: 2, count: 1, price: 28000 }],
    });
  });

  it("4 = 3 + 1 (Rs 550), not 2 + 2 (Rs 560)", () => {
    // 3 + 1 = 400 + 150 = 550; 2 + 2 = 560. The customer pays the lower one.
    expect(bestPrice(4, 15000, HARPIC).total).toBe(55000);
  });

  it("is never worse than greedy biggest-set-first", () => {
    // Greedy for 6 with sets of 4 (Rs 500) and 3 (Rs 330): 4 + 1 + 1 = 800; best is 3 + 3 = 660.
    const sets = [{ qty: 4, price: 50000 }, { qty: 3, price: 33000 }];
    expect(bestPrice(6, 15000, sets).total).toBe(66000);
  });

  it("uses single pieces when there are no set prices", () => {
    expect(bestPrice(7, 15000)).toEqual({ total: 105000, parts: [{ qty: 1, count: 7, price: 15000 }] });
  });

  it("ignores a set that costs more than buying singly", () => {
    expect(bestPrice(2, 15000, [{ qty: 2, price: 35000 }]).total).toBe(30000);
  });

  it("never goes above MRP × qty", () => {
    // A bad price list (single piece above MRP) is still capped at MRP.
    expect(bestPrice(3, 20000, [], 16000).total).toBe(48000);
  });

  it("stays in whole paisa for big quantities", () => {
    const { total } = bestPrice(1000, 15050, HARPIC);
    expect(Number.isInteger(total)).toBe(true);
    // 333 sets of 3 + 1 single: 333 × 400 + 150.50
    expect(total).toBe(333 * 40000 + 15050);
  });

  it("is 0 for 0 pieces and refuses nonsense", () => {
    expect(bestPrice(0, 15000, HARPIC)).toEqual({ total: 0, parts: [] });
    expect(() => bestPrice(1.5, 15000)).toThrow();
    expect(() => bestPrice(2, 0)).toThrow();
  });
});

describe("rsToPaisa", () => {
  it("reads rupees as typed", () => {
    expect(rsToPaisa("150")).toBe(15000);
    expect(rsToPaisa("1,500.5")).toBe(150050);
    expect(rsToPaisa(" Rs 99.99 ")).toBe(9999);
    expect(rsToPaisa("रु 10")).toBe(1000);
    expect(rsToPaisa("0")).toBe(0);
  });

  it("is null when empty, NaN when not money", () => {
    expect(rsToPaisa("  ")).toBeNull();
    expect(rsToPaisa("abc")).toBeNaN();
    expect(rsToPaisa("1.234")).toBeNaN();
    expect(rsToPaisa("-5")).toBeNaN();
    expect(rsToPaisa("9".repeat(15))).toBeNaN();
  });

  it("goes back to the same text", () => {
    for (const text of ["150", "150.50", "0.05", "28000"]) expect(paisaToText(rsToPaisa(text))).toBe(text);
    expect(paisaToText(null)).toBe("");
  });
});

describe("discountPct", () => {
  it("is the % off MRP, one decimal", () => {
    expect(discountPct(16000, 15000)).toBe(6.3);
    expect(discountPct(20000, 15000)).toBe(25);
  });
  it("is null with no discount or no prices", () => {
    expect(discountPct(16000, 16000)).toBeNull();
    expect(discountPct(null, 15000)).toBeNull();
    expect(discountPct(16000, null)).toBeNull();
  });
});

describe("compareSizes", () => {
  it("puts sizes smallest first, across ml and litres, g and kg", () => {
    const sizes = ["1 liter", "500 ml", "50 ml", "Family pack", "2kg", "100ml", "1L", "250 g", "1.5 Ltr"];
    expect([...sizes].sort(compareSizes)).toEqual(["50 ml", "100ml", "500 ml", "1 liter", "1L", "1.5 Ltr", "250 g", "2kg", "Family pack"]);
  });
});

describe("unitFromSize", () => {
  it("reads how a size is sold from its name", () => {
    expect(unitFromSize("500 ml")).toEqual({ unit: "ml" });
    expect(unitFromSize("50ML")).toEqual({ unit: "ml" });
    expect(unitFromSize("1 liter")).toEqual({ unit: "litre" });
    expect(unitFromSize("1L")).toEqual({ unit: "litre" });
    expect(unitFromSize("1.5 Ltr")).toEqual({ unit: "litre" });
    expect(unitFromSize("2kg")).toEqual({ unit: "kg" });
    expect(unitFromSize("250 g")).toEqual({ unit: "g" });
    expect(unitFromSize("10 m")).toEqual({ unit: "metre" });
    expect(unitFromSize("Bottle")).toEqual({ unit: "bottle" });
    expect(unitFromSize("Single piece")).toEqual({ unit: "piece" });
  });

  it("takes the pieces inside a carton, box or packet when the name says", () => {
    expect(unitFromSize("Carton of 24")).toEqual({ unit: "carton", packSize: 24 });
    expect(unitFromSize("Box x 12")).toEqual({ unit: "box", packSize: 12 });
    expect(unitFromSize("Packet (10 pcs)")).toEqual({ unit: "packet", packSize: 10 });
    expect(unitFromSize("Carton")).toEqual({ unit: "carton" });
    expect(unitFromSize("1 Dozen")).toEqual({ unit: "dozen", packSize: 12 });
  });

  it("says nothing when the name doesn't", () => {
    expect(unitFromSize("Family pack size")).toEqual({ unit: "packet" });
    expect(unitFromSize("Large")).toBeNull();
    expect(unitFromSize("Blue")).toBeNull();
  });
});
