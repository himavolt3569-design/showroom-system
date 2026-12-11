import { describe, expect, it } from "vitest";
import { billTotals, monthRange, lineTotal, vatOn } from "./purchase-rules";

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

describe("monthRange: this Nepali month in AD", () => {
  it("Mangsir 2083 (29 days) runs 17 Nov to 15 Dec 2026", () => {
    expect(monthRange("2026-12-09", "bs")).toEqual({ from: "2026-11-17", to: "2026-12-15" });
    expect(monthRange("2026-11-17", "bs")).toEqual({ from: "2026-11-17", to: "2026-12-15" });
    expect(monthRange("2026-12-15", "bs")).toEqual({ from: "2026-11-17", to: "2026-12-15" });
  });

  it("Chaitra runs into the next BS year", () => {
    const { from, to } = monthRange("2027-04-01", "bs");
    expect(from < "2027-04-01" && to >= "2027-04-01").toBe(true);
  });
});

describe("monthRange: this AD month", () => {
  it("runs from the 1st to the last day, in any month", () => {
    expect(monthRange("2026-12-31", "ad")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(monthRange("2027-02-10", "ad")).toEqual({ from: "2027-02-01", to: "2027-02-28" });
    expect(monthRange("2028-02-10", "ad")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
  });
});

describe("monthRange: pinned on the month boundaries, in both calendars", () => {
  const cases: [string, "bs" | "ad", string, string][] = [
    ["2026-12-16", "bs", "2026-12-16", "2027-01-14"],
    ["2026-12-16", "ad", "2026-12-01", "2026-12-31"],
    ["2026-12-31", "bs", "2026-12-16", "2027-01-14"],
    ["2026-12-31", "ad", "2026-12-01", "2026-12-31"],
    ["2027-01-01", "bs", "2026-12-16", "2027-01-14"],
    ["2027-01-01", "ad", "2027-01-01", "2027-01-31"],
    ["2027-04-14", "bs", "2027-04-14", "2027-05-14"],
    ["2027-04-14", "ad", "2027-04-01", "2027-04-30"],
  ];
  it.each(cases)("%s (%s)", (day, cal, from, to) => {
    expect(monthRange(day, cal)).toEqual({ from, to });
  });
});
