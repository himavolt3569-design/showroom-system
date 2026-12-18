import { Boxes, Package, ReceiptText } from "lucide-react";
import { describe, expect, it } from "vitest";
import { navIconFor } from "./shell/nav";
import { barWidths, initials, stockLevel, toneOf } from "./visual";

describe("initials", () => {
  it("takes the first and last word", () => expect(initials("Ram Bahadur Thapa")).toBe("RT"));
  it("takes two letters of one word", () => expect(initials("sita")).toBe("SI"));
  it("copes with Nepali and blanks", () => {
    expect(initials("  ")).toBe("?");
    expect(initials("राम थापा")).toHaveLength(2);
  });
});

describe("toneOf", () => {
  it("is the same for the same name", () => expect(toneOf("Ram")).toBe(toneOf("Ram")));
});

describe("barWidths", () => {
  it("splits by share", () => expect(barWidths([{ value: 1 }, { value: 3 }])).toEqual([25, 75]));
  it("ignores minus and an empty total", () => {
    expect(barWidths([{ value: -5 }, { value: 5 }])).toEqual([0, 100]);
    expect(barWidths([{ value: 0 }])).toEqual([0]);
  });
});

describe("stockLevel", () => {
  it("matches the stock badge's states", () => {
    expect(stockLevel(0, 10).tone).toBe("red");
    expect(stockLevel(5, 10).tone).toBe("orange");
    expect(stockLevel(10, 10).tone).toBe("orange");
    expect(stockLevel(11, 10).tone).toBe("green");
    expect(stockLevel(3, 0)).toEqual({ pct: 100, tone: "green" });
  });
  it("stays between 0 and 100", () => expect(stockLevel(1000, 10).pct).toBe(100));
});

describe("navIconFor", () => {
  it("finds the deepest menu entry", () => {
    expect(navIconFor("/inventory/products/abc")).toBe(Boxes);
    expect(navIconFor("/inventory/stock")).toBe(Package);
    expect(navIconFor("/inventory/productsX")).toBeUndefined();
  });
  it("only matches Home exactly", () => {
    expect(navIconFor("/scan")).toBeUndefined();
    expect(navIconFor("/")).not.toBe(ReceiptText);
  });
});
