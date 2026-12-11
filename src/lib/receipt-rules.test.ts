import { describe, expect, it } from "vitest";
import { adToBs, bsToAd } from "./nepali-date";
import { dayText } from "./expiry";
import { amount, fiscalYearAt, isSaleCode, lineText, nepalTime, pctLabel, periodStart, receiptPrinters } from "./receipt-rules";
import { discountFromPct, parsePct } from "./sale-rules";

describe("receipt amounts", () => {
  it("prints figures without Rs, lakh-grouped, paisa only when there are some", () => {
    expect(amount(12000)).toBe("120");
    expect(amount(12000000)).toBe("1,20,000");
    expect(amount(1726)).toBe("17.26");
    expect(amount(0)).toBe("0");
  });
  it("prints percents short", () => {
    expect(pctLabel(10)).toBe("10%");
    expect(pctLabel(12.5)).toBe("12.5%");
    expect(pctLabel(3.33)).toBe("3.33%");
  });
});

describe("lineText", () => {
  it("single pieces: qty x price, as the brand board", () => {
    expect(lineText(1, [{ qty: 1, count: 1, price: 12000 }])).toEqual({ qtyPrice: "1 x 120", setNote: null });
    expect(lineText(3, [{ qty: 1, count: 3, price: 15000 }])).toEqual({ qtyPrice: "3 x 150", setNote: null });
  });
  it("set prices: the quantity, and how it was priced under the name", () => {
    // Harpic: 5 = 3 for Rs 400 + 2 for Rs 280 = Rs 680.
    expect(lineText(5, [{ qty: 3, count: 1, price: 40000 }, { qty: 2, count: 1, price: 28000 }]))
      .toEqual({ qtyPrice: "5 x", setNote: "3 for 400 + 2 for 280" });
    expect(lineText(7, [{ qty: 3, count: 2, price: 40000 }, { qty: 1, count: 1, price: 15000 }]))
      .toEqual({ qtyPrice: "7 x", setNote: "2 x 3 for 400 + 1 x 150" });
  });
});

describe("when a sale was made", () => {
  it("is in Nepal time", () => {
    expect(nepalTime("2026-12-10T08:45:00Z")).toBe("14:30");
    expect(nepalTime("2026-12-10T18:20:00Z")).toBe("00:05");
  });
  it("names its fiscal year (Shrawan to Asar)", () => {
    expect(fiscalYearAt("2026-12-10T08:45:00Z")).toBe("2083/84");
    expect(fiscalYearAt("2026-07-16T12:00:00Z")).toBe("2082/83"); // Asar 32, 2083: still the old year
    expect(fiscalYearAt("2026-07-16T18:30:00Z")).toBe("2083/84"); // past midnight in Nepal: Shrawan 1
  });
});

describe("periodStart", () => {
  it("starts at midnight in Nepal", () => {
    expect(periodStart("today", "2026-12-10", "bs")).toBe("2026-12-10T00:00:00+05:45");
  });
  it("a week runs from Sunday", () => {
    expect(periodStart("week", "2026-12-10", "bs")).toBe("2026-12-06T00:00:00+05:45"); // a Thursday
    expect(periodStart("week", "2026-12-06", "bs")).toBe("2026-12-06T00:00:00+05:45"); // Sunday itself
    expect(periodStart("week", "2027-01-02", "bs")).toBe("2026-12-27T00:00:00+05:45"); // across the year
  });
  it("a month is the Nepali month", () => {
    expect(periodStart("month", "2026-12-10", "bs")).toBe("2026-11-17T00:00:00+05:45"); // Mangsir 1, 2083
  });
  it("all: no start", () => {
    expect(periodStart("all", "2026-12-10", "bs")).toBeNull();
  });
  it("AD people: the month is the AD month", () => {
    expect(periodStart("month", "2026-12-11", "ad")).toBe("2026-12-01T00:00:00+05:45");
    expect(periodStart("month", "2026-12-11", "bs")).toBe(`${dayText(bsToAd({ year: 2083, month: 8, day: 1 }))}T00:00:00+05:45`); // 1 Mangsir 2083
  });
  it("the year stays the fiscal year whatever the calendar", () => {
    for (const day of ["2026-12-16", "2026-12-31", "2027-01-01", "2027-04-14"]) {
      expect(periodStart("year", day, "ad")).toBe(periodStart("year", day, "bs"));
    }
  });
  it("month starts on the boundary dates, in both calendars", () => {
    const first = (day: string, cal: "bs" | "ad") => {
      const [year, month, d] = day.split("-").map(Number);
      if (cal === "ad") return `${year}-${String(month).padStart(2, "0")}-01T00:00:00+05:45`;
      const bs = adToBs({ year, month, day: d });
      return `${dayText(bsToAd({ year: bs.year, month: bs.month, day: 1 }))}T00:00:00+05:45`;
    };
    for (const day of ["2026-12-16", "2026-12-31", "2027-01-01", "2027-04-14"]) {
      expect(periodStart("month", day, "bs")).toBe(first(day, "bs"));
      expect(periodStart("month", day, "ad")).toBe(first(day, "ad"));
    }
    expect(periodStart("month", "2026-12-16", "bs")).toBe("2026-12-16T00:00:00+05:45"); // Poush 1
    expect(periodStart("month", "2027-04-14", "bs")).toBe("2027-04-14T00:00:00+05:45"); // Baisakh 1, 2084
  });
});

describe("receiptPrinters", () => {
  it("80mm first, then 58mm, then A4", () => {
    expect(receiptPrinters({ a4: true, r58: true, r80: true })).toEqual(["80", "58", "a4"]);
    expect(receiptPrinters({ a4: true, r58: true, r80: false })).toEqual(["58", "a4"]);
  });
  it("80mm when none is on", () => {
    expect(receiptPrinters({ a4: false, r58: false, r80: false })).toEqual(["80"]);
  });
});

describe("sale codes", () => {
  it("knows S0001 from item codes", () => {
    expect(isSaleCode("S0001")).toBe(true);
    expect(isSaleCode("S12345")).toBe(true);
    expect(isSaleCode("P0001")).toBe(false);
    expect(isSaleCode("S01")).toBe(false);
  });
});

describe("discount percent (the same answer as save_sale())", () => {
  it("parses the percent typed", () => {
    expect(parsePct("12.5%")).toBe(12.5);
    expect(parsePct("")).toBe(0);
    expect(parsePct("101")).toBeNull();
  });
  it("is exact in hundredths of a percent", () => {
    // 12.35% of Rs 1,000.10: 12,351.235 paisa → 12,351.
    expect(discountFromPct(100010, "12.35")).toBe(12351);
    // A half paisa rounds up, as Postgres' round() does: 0.5% of 100 paisa = 0.5 → 1.
    expect(discountFromPct(100, "0.5")).toBe(1);
  });
});
