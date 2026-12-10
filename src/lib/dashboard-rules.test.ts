import { describe, expect, it } from "vitest";
import { axisRs, changePct, donutSlices, niceTop, methodShares, previousRange, shareOf, trendPoints } from "./dashboard-rules";
import { periodStart } from "./receipt-rules";

describe("periodStart: this fiscal year", () => {
  it("starts on Shrawan 1 at midnight in Nepal", () => {
    expect(periodStart("year", "2026-12-10")).toBe("2026-07-17T00:00:00+05:45"); // Shrawan 1, 2083
    expect(periodStart("year", "2026-07-17")).toBe("2026-07-17T00:00:00+05:45"); // the first day itself
    expect(periodStart("year", "2026-07-16")).toBe("2025-07-17T00:00:00+05:45"); // Asar 32, 2083: last year
    expect(periodStart("year", "2027-05-01")).toBe("2026-07-17T00:00:00+05:45"); // Baisakh 2084: same year
  });
});

describe("previousRange: the period before, up to the same point", () => {
  const now = "2026-12-10T04:15:00.000Z"; // Thursday 10:00 in Nepal
  it("today → yesterday until the same time", () => {
    expect(previousRange("today", "2026-12-10", now)).toEqual({ from: "2026-12-09T00:00:00+05:45", to: "2026-12-09T04:15:00.000Z" });
  });
  it("this week → last week (from Sunday) until the same day and time", () => {
    expect(previousRange("week", "2026-12-10", now)).toEqual({ from: "2026-11-29T00:00:00+05:45", to: "2026-12-03T04:15:00.000Z" });
  });
  it("this BS month → the BS month before", () => {
    // Mangsir 24, 2083 → Kartik 1 (2026-10-18) + 23 days 10 hours.
    expect(previousRange("month", "2026-12-10", now)).toEqual({ from: "2026-10-18T00:00:00+05:45", to: "2026-11-10T04:15:00.000Z" });
  });
  it("never runs into this period when the month before was shorter", () => {
    // Poush 1, 2083 is 2026-12-16; Mangsir has 29 days. On Poush 30 the elapsed time is longer than Mangsir.
    const late = "2027-01-14T12:00:00.000Z";
    expect(previousRange("month", "2027-01-14", late)).toEqual({ from: "2026-11-17T00:00:00+05:45", to: "2026-12-15T18:15:00.000Z" });
  });
  it("this fiscal year → the one before", () => {
    expect(previousRange("year", "2026-12-10", now)).toEqual({ from: "2025-07-17T00:00:00+05:45", to: "2025-12-10T04:15:00.000Z" });
  });
  it("all → nothing to compare", () => {
    expect(previousRange("all", "2026-12-10", now)).toBeNull();
  });
});

describe("changePct", () => {
  it("is the rise or fall, to one decimal", () => {
    expect(changePct(11250, 10000)).toBe(12.5);
    expect(changePct(5000, 10000)).toBe(-50);
    expect(changePct(10000, 10000)).toBe(0);
    expect(changePct(1, 3)).toBe(-66.7);
  });
  it("is null when there was nothing before", () => {
    expect(changePct(5000, 0)).toBeNull();
    expect(changePct(0, 0)).toBeNull();
  });
});

describe("shareOf", () => {
  it("is a percent to one decimal, 0 of nothing", () => {
    expect(shareOf(185, 1000)).toBe(18.5);
    expect(shareOf(1, 3)).toBe(33.3);
    expect(shareOf(5, 0)).toBe(0);
  });
});

const names = {
  weekdays: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
  months: ["Bai", "Jes", "Asa", "Shr", "Bha", "Aso", "Kar", "Man", "Pou", "Mag", "Fal", "Cha"],
};

describe("trendPoints", () => {
  const now = "2026-12-10T04:15:00.000Z"; // Thursday 10:00 in Nepal
  it("today: 24 hours, nothing after this hour", () => {
    const p = trendPoints("today", [{ at: "2026-12-10T09", total: 500, profit: null }], "2026-12-10", now, names);
    expect(p).toHaveLength(24);
    expect(p[0]).toEqual({ label: "0", total: 0, profit: null });
    expect(p[9].total).toBe(500);
    expect(p[10].total).toBe(0); // this hour
    expect(p[11].total).toBeNull(); // still to come
  });
  it("this week: Sunday to Saturday", () => {
    const p = trendPoints("week", [
      { at: "2026-12-06", total: 100, profit: 10 },
      { at: "2026-12-09", total: 300, profit: 30 },
    ], "2026-12-10", now, names);
    expect(p.map((x) => x.label)).toEqual(names.weekdays);
    expect(p.map((x) => x.total)).toEqual([100, 0, 0, 300, 0, null, null]);
    expect(p.map((x) => x.profit)).toEqual([10, 0, 0, 30, 0, null, null]);
  });
  it("this month: each day of the BS month", () => {
    const p = trendPoints("month", [{ at: "2026-11-17", total: 700, profit: null }], "2026-12-10", now, names);
    expect(p).toHaveLength(29); // Mangsir 2083
    expect(p[0]).toEqual({ label: "1", total: 700, profit: null });
    expect(p[23].total).toBe(0); // the 24th: today
    expect(p[24].total).toBeNull();
  });
  it("this fiscal year: Shrawan to Asar, days added up by BS month", () => {
    const p = trendPoints("year", [
      { at: "2026-12-15", total: 100, profit: null }, // Mangsir 29
      { at: "2026-12-16", total: 200, profit: null }, // Poush 1
      { at: "2026-12-01", total: 400, profit: null }, // Mangsir 15
    ], "2026-12-20", "2026-12-20T04:15:00.000Z", names);
    expect(p.map((x) => x.label)).toEqual(["Shr", "Bha", "Aso", "Kar", "Man", "Pou", "Mag", "Fal", "Cha", "Bai", "Jes", "Asa"]);
    expect(p.map((x) => x.total)).toEqual([0, 0, 0, 0, 500, 200, null, null, null, null, null, null]);
  });
  it("all time: BS months from the first sale to now", () => {
    const p = trendPoints("all", [{ at: "2026-10-20", total: 100, profit: null }], "2026-12-20", "2026-12-20T04:15:00.000Z", names);
    expect(p.map((x) => x.label)).toEqual(["Kar 2083", "Man 2083", "Pou 2083"]);
    expect(p.map((x) => x.total)).toEqual([100, 0, 0]);
  });
  it("all time: fiscal years when it's more than two years", () => {
    const p = trendPoints("all", [{ at: "2023-08-01", total: 100, profit: null }, { at: "2026-12-01", total: 50, profit: null }], "2026-12-20", "2026-12-20T04:15:00.000Z", names);
    expect(p.map((x) => x.label)).toEqual(["2080/81", "2081/82", "2082/83", "2083/84"]);
    expect(p.map((x) => x.total)).toEqual([100, 0, 0, 50]);
  });
  it("all time with no sales: nothing", () => {
    expect(trendPoints("all", [], "2026-12-20", "2026-12-20T04:15:00.000Z", names)).toEqual([]);
  });
});

describe("donutSlices", () => {
  it("keeps the biggest and adds up the rest as Others", () => {
    const cats = Array.from({ length: 8 }, (_, i) => ({ id: `c${i}`, name: `Cat ${i}`, amount: 800 - i * 100 }));
    const s = donutSlices(cats, 6);
    expect(s).toHaveLength(7);
    expect(s[0]).toEqual({ id: "c0", name: "Cat 0", amount: 800, pct: 22.2 });
    expect(s[6]).toEqual({ id: null, name: null, amount: 200 + 100, pct: 8.3 });
  });
  it("needs no Others when they all fit", () => {
    expect(donutSlices([{ id: "a", name: "A", amount: 3 }, { id: "b", name: "B", amount: 1 }], 6).map((x) => x.pct)).toEqual([75, 25]);
  });
  it("leaves out empty amounts", () => {
    expect(donutSlices([{ id: "a", name: "A", amount: 0 }], 6)).toEqual([]);
  });
});

describe("methodShares", () => {
  it("lists every method in the counter's order", () => {
    expect(methodShares({ esewa: 300, cash: 700 })).toEqual([
      { method: "cash", amount: 700, pct: 70 },
      { method: "esewa", amount: 300, pct: 30 },
      { method: "khalti", amount: 0, pct: 0 },
      { method: "bank", amount: 0, pct: 0 },
    ]);
  });
});

describe("axisRs", () => {
  it("is short, Nepali style", () => {
    expect(axisRs(0)).toBe("0");
    expect(axisRs(50000)).toBe("500");
    expect(axisRs(500000)).toBe("5K");
    expect(axisRs(250000000 / 10)).toBe("2.5L");
    expect(axisRs(1200000000)).toBe("1.2Cr");
  });
});

describe("niceTop", () => {
  it("rounds up to 4 even steps", () => {
    expect(niceTop(0)).toBe(10000);
    expect(niceTop(68000)).toBe(80000);
    expect(niceTop(4875320 * 100)).toBe(600000000);
    expect(niceTop(90000)).toBe(100000);
  });
});
