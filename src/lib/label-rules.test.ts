import { describe, expect, it } from "vitest";
import {
  A4_SHEET, MAX_LABELS, ROLLS, checkCount, defaultCount, expandLabels, labelPrices, pagesOf, printersOn, sortLabelItems,
} from "./label-rules";

describe("A4_SHEET", () => {
  it("is 65 stickers, 5 × 13 of 38.1 × 21.2 mm, that fill an A4 page", () => {
    expect(A4_SHEET.cols * A4_SHEET.rows).toBe(65);
    const width = 2 * A4_SHEET.left + A4_SHEET.cols * A4_SHEET.labelW + (A4_SHEET.cols - 1) * A4_SHEET.gapX;
    const height = 2 * A4_SHEET.top + A4_SHEET.rows * A4_SHEET.labelH;
    expect(width).toBeCloseTo(210, 0);
    expect(height).toBeCloseTo(297, 0);
  });
});

describe("ROLLS", () => {
  it("print inside the roll's width", () => {
    expect(ROLLS["58"].printable).toBeLessThan(58);
    expect(ROLLS["80"].printable).toBeLessThan(80);
  });
});

describe("printersOn", () => {
  it("lists the switched-on printers, A4 first", () => {
    expect(printersOn({ a4: true, r58: false, r80: true })).toEqual(["a4", "80"]);
    expect(printersOn({ a4: false, r58: true, r80: true })).toEqual(["80", "58"]);
    expect(printersOn({ a4: false, r58: false, r80: false })).toEqual([]);
  });
});

describe("defaultCount", () => {
  it("starts at what is on hand, 1 if none, never above the limit", () => {
    expect(defaultCount(24)).toBe(24);
    expect(defaultCount(0)).toBe(1);
    expect(defaultCount(-3)).toBe(1);
    expect(defaultCount(50_000)).toBe(MAX_LABELS);
  });
});

describe("checkCount", () => {
  it("takes a whole number from 0 to the limit", () => {
    expect(checkCount("12")).toEqual({ ok: true, count: 12 });
    expect(checkCount(" 0 ")).toEqual({ ok: true, count: 0 });
    expect(checkCount("")).toEqual({ ok: true, count: 0 });
    expect(checkCount("2.5").ok).toBe(false);
    expect(checkCount("-1").ok).toBe(false);
    expect(checkCount("abc").ok).toBe(false);
    expect(checkCount(String(MAX_LABELS + 1)).ok).toBe(false);
  });
});

describe("expandLabels", () => {
  it("repeats each item by its count, in order", () => {
    const a = { code: "P0001-1" };
    const b = { code: "P0001-1-B1" };
    expect(expandLabels([{ item: a, count: 2 }, { item: b, count: 0 }, { item: b, count: 1 }]).map((x) => x.code))
      .toEqual(["P0001-1", "P0001-1", "P0001-1-B1"]);
  });
});

describe("pagesOf", () => {
  it("splits labels into full sheets, the last one partly used", () => {
    const labels = Array.from({ length: 131 }, (_, i) => i);
    const pages = pagesOf(labels, 65);
    expect(pages.map((p) => p.length)).toEqual([65, 65, 1]);
    expect(pagesOf([], 65)).toEqual([]);
  });
});

describe("labelPrices", () => {
  it("shows the selling price, and the MRP only when it is higher", () => {
    expect(labelPrices(15000, 16000)).toEqual({ price: 15000, mrp: 16000 });
    expect(labelPrices(15000, 15000)).toEqual({ price: 15000, mrp: null });
    expect(labelPrices(null, 16000)).toEqual({ price: 16000, mrp: null });
    expect(labelPrices(null, null)).toEqual({ price: null, mrp: null });
  });
});

describe("sortLabelItems", () => {
  it("orders by product name, then code with numbers in order", () => {
    const items = [
      { productName: "Harpic", code: "P0001-1-B10" },
      { productName: "Harpic", code: "P0001-1-B2" },
      { productName: "Dettol", code: "P0002-1" },
      { productName: "Harpic", code: "P0001-1" },
    ];
    expect(sortLabelItems(items).map((i) => i.code)).toEqual(["P0002-1", "P0001-1", "P0001-1-B2", "P0001-1-B10"]);
  });
});
