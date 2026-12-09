import { describe, expect, it } from "vitest";
import { billTotals, bsMonthRange, lineTotal, vatOn } from "./purchase-rules";

describe("vatOn: 13% of an amount in paisa, to the nearest paisa", () => {
  it("Rs 1,000 → Rs 130", () => expect(vatOn(100000)).toBe(13000));
  it("rounds half a paisa up", () => {
    expect(vatOn(50)).toBe(7); // 6.5 → 7
    expect(vatOn(49)).toBe(6); // 6.37 → 6
    expect(vatOn(1)).toBe(0); // 0.13 → 0
  });
  it("nothing on nothing", () => expect(vatOn(0)).toBe(0));
});

describe("lineTotal", () => {
  it("qty × unit cost", () => expect(lineTotal(24, 5050)).toBe(121200));
});

describe("billTotals", () => {
  const items = [
    { qty: 24, unitCost: 5000 }, // Rs 1,200
    { qty: 10, unitCost: 12550 }, // Rs 1,255
  ];

  it("adds the lines; no discount, no VAT", () => {
    expect(billTotals(items, 0, false)).toEqual({ subtotal: 245500, discount: 0, taxable: 245500, vat: 0, total: 245500 });
  });

  it("takes the discount off before VAT", () => {
    expect(billTotals(items, 5500, true)).toEqual({ subtotal: 245500, discount: 5500, taxable: 240000, vat: 31200, total: 271200 });
  });

  it("an empty bill is zero", () => {
    expect(billTotals([], 0, true)).toEqual({ subtotal: 0, discount: 0, taxable: 0, vat: 0, total: 0 });
  });
});

describe("bsMonthRange: this Nepali month in AD", () => {
  it("Mangsir 2083 (29 days) runs 17 Nov to 15 Dec 2026", () => {
    expect(bsMonthRange("2026-12-09")).toEqual({ from: "2026-11-17", to: "2026-12-15" });
    expect(bsMonthRange("2026-11-17")).toEqual({ from: "2026-11-17", to: "2026-12-15" });
    expect(bsMonthRange("2026-12-15")).toEqual({ from: "2026-11-17", to: "2026-12-15" });
  });

  it("Chaitra runs into the next BS year", () => {
    const { from, to } = bsMonthRange("2027-04-01");
    expect(from < "2027-04-01" && to >= "2027-04-01").toBe(true);
  });
});
