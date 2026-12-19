import { describe, expect, it } from "vitest";
import { axisRs, branchRows, changePct, donutSlices, lastDays, lastMonths, niceTop, methodShares, namesPlaces, previousRange, shareOf, trendPoints } from "./dashboard-rules";
import { adToBs, bsToAd } from "./nepali-date";
import { dayText } from "./expiry";
import { periodStart } from "./receipt-rules";

describe("periodStart: this fiscal year", () => {
  it("starts on Shrawan 1 at midnight in Nepal", () => {
    expect(periodStart("year", "2026-12-10", "bs")).toBe("2026-07-17T00:00:00+05:45"); // Shrawan 1, 2083
    expect(periodStart("year", "2026-07-17", "bs")).toBe("2026-07-17T00:00:00+05:45"); // the first day itself
    expect(periodStart("year", "2026-07-16", "bs")).toBe("2025-07-17T00:00:00+05:45"); // Asar 32, 2083: last year
    expect(periodStart("year", "2027-05-01", "bs")).toBe("2026-07-17T00:00:00+05:45"); // Baisakh 2084: same year
  });
});

describe("previousRange: the period before, up to the same point", () => {
  const now = "2026-12-10T04:15:00.000Z"; // Thursday 10:00 in Nepal
  it("today → yesterday until the same time", () => {
    expect(previousRange("today", "2026-12-10", now, "bs")).toEqual({ from: "2026-12-09T00:00:00+05:45", to: "2026-12-09T04:15:00.000Z" });
  });
  it("this week → last week (from Sunday) until the same day and time", () => {
    expect(previousRange("week", "2026-12-10", now, "bs")).toEqual({ from: "2026-11-29T00:00:00+05:45", to: "2026-12-03T04:15:00.000Z" });
  });
  it("this BS month → the BS month before", () => {
    // Mangsir 24, 2083 → Kartik 1 (2026-10-18) + 23 days 10 hours.
    expect(previousRange("month", "2026-12-10", now, "bs")).toEqual({ from: "2026-10-18T00:00:00+05:45", to: "2026-11-10T04:15:00.000Z" });
  });
  it("never runs into this period when the month before was shorter", () => {
    // Poush 1, 2083 is 2026-12-16; Mangsir has 29 days. On Poush 30 the elapsed time is longer than Mangsir.
    const late = "2027-01-14T12:00:00.000Z";
    expect(previousRange("month", "2027-01-14", late, "bs")).toEqual({ from: "2026-11-17T00:00:00+05:45", to: "2026-12-15T18:15:00.000Z" });
  });
  it("this fiscal year → the one before", () => {
    expect(previousRange("year", "2026-12-10", now, "bs")).toEqual({ from: "2025-07-17T00:00:00+05:45", to: "2025-12-10T04:15:00.000Z" });
  });
  it("this AD month → the AD month before", () => {
    // 10 Dec 10:00 is 9 days 10 hours into December → 1 Nov + the same.
    expect(previousRange("month", "2026-12-10", now, "ad")).toEqual({ from: "2026-11-01T00:00:00+05:45", to: "2026-11-10T04:15:00.000Z" });
  });
  it("AD month across the year turn never runs past the 1st", () => {
    const r = previousRange("month", "2027-01-05", "2027-01-05T04:15:00.000Z", "ad")!;
    expect(r.from).toBe("2026-12-01T00:00:00+05:45");
    expect(Date.parse(r.to)).toBeLessThanOrEqual(Date.parse("2027-01-01T00:00:00+05:45"));
  });
  it("AD month never runs into this month when the month before was shorter", () => {
    // 31 March is later than all of February.
    const r = previousRange("month", "2027-03-31", "2027-03-31T12:00:00.000Z", "ad")!;
    expect(r.from).toBe("2027-02-01T00:00:00+05:45");
    expect(Date.parse(r.to)).toBe(Date.parse("2027-03-01T00:00:00+05:45"));
  });
  it("the year before is the fiscal year in both calendars", () => {
    expect(previousRange("year", "2026-12-10", now, "ad")).toEqual(previousRange("year", "2026-12-10", now, "bs"));
  });
  it("all → nothing to compare", () => {
    expect(previousRange("all", "2026-12-10", now, "bs")).toBeNull();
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

describe("previousRange month: pinned on the month boundaries, in both calendars", () => {
  // Each day at 10:00 in Nepal. Values worked out with the app's converter.
  const cases: [string, "bs" | "ad", string, string][] = [
    ["2026-12-16", "bs", "2026-11-17T00:00:00+05:45", "2026-11-17T04:15:00.000Z"],
    ["2026-12-16", "ad", "2026-11-01T00:00:00+05:45", "2026-11-16T04:15:00.000Z"],
    ["2026-12-31", "bs", "2026-11-17T00:00:00+05:45", "2026-12-02T04:15:00.000Z"],
    ["2026-12-31", "ad", "2026-11-01T00:00:00+05:45", "2026-11-30T18:15:00.000Z"],
    ["2027-01-01", "bs", "2026-11-17T00:00:00+05:45", "2026-12-03T04:15:00.000Z"],
    ["2027-01-01", "ad", "2026-12-01T00:00:00+05:45", "2026-12-01T04:15:00.000Z"],
    ["2027-04-14", "bs", "2027-03-15T00:00:00+05:45", "2027-03-15T04:15:00.000Z"],
    ["2027-04-14", "ad", "2027-03-01T00:00:00+05:45", "2027-03-14T04:15:00.000Z"],
  ];
  it.each(cases)("%s (%s)", (day, cal, from, to) => {
    expect(previousRange("month", day, `${day}T04:15:00.000Z`, cal)).toEqual({ from, to });
  });
});

const names = {
  weekdays: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
  months: ["Bai", "Jes", "Asa", "Shr", "Bha", "Aso", "Kar", "Man", "Pou", "Mag", "Fal", "Cha"],
  adMonths: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
};

describe("trendPoints", () => {
  const now = "2026-12-10T04:15:00.000Z"; // Thursday 10:00 in Nepal
  it("today: 24 hours, nothing after this hour", () => {
    const p = trendPoints("today", [{ at: "2026-12-10T09", total: 500, profit: null }], "2026-12-10", now, "bs", names);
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
    ], "2026-12-10", now, "bs", names);
    expect(p.map((x) => x.label)).toEqual(names.weekdays);
    expect(p.map((x) => x.total)).toEqual([100, 0, 0, 300, 0, null, null]);
    expect(p.map((x) => x.profit)).toEqual([10, 0, 0, 30, 0, null, null]);
  });
  it("this month: each day of the BS month", () => {
    const p = trendPoints("month", [{ at: "2026-11-17", total: 700, profit: null }], "2026-12-10", now, "bs", names);
    expect(p).toHaveLength(29); // Mangsir 2083
    expect(p[0]).toEqual({ label: "1", total: 700, profit: null });
    expect(p[23].total).toBe(0); // the 24th: today
    expect(p[24].total).toBeNull();
  });
  it("this AD month: each day of the AD month", () => {
    const p = trendPoints("month", [{ at: "2027-02-03", total: 70, profit: null }], "2027-02-10", "2027-02-10T04:15:00.000Z", "ad", names);
    expect(p).toHaveLength(28);
    expect(p.map((x) => x.label)).toEqual(Array.from({ length: 28 }, (_, i) => String(i + 1)));
    expect(p[2].total).toBe(70);
    expect(p[9].total).toBe(0); // the 10th: today
    expect(p[10].total).toBeNull();
  });
  it("this BS month has the BS month's length", () => {
    // 2027-02-10 is Magh 27, 2083; Magh 2083 has a length of its own.
    const bs = adToBs({ year: 2027, month: 2, day: 10 });
    const first = bsToAd({ year: bs.year, month: bs.month, day: 1 });
    const next = bsToAd({ year: bs.year, month: bs.month + 1, day: 1 });
    const length = Math.round((Date.UTC(next.year, next.month - 1, next.day) - Date.UTC(first.year, first.month - 1, first.day)) / 86_400_000);
    const p = trendPoints("month", [], "2027-02-10", "2027-02-10T04:15:00.000Z", "bs", names);
    expect(p).toHaveLength(length);
  });
  it("the fiscal year chart is the same in both calendars, in the matching names", () => {
    const rows = [{ at: "2026-12-15", total: 100, profit: null }];
    const bs = trendPoints("year", rows, "2026-12-20", "2026-12-20T04:15:00.000Z", "bs", names);
    const ad = trendPoints("year", rows, "2026-12-20", "2026-12-20T04:15:00.000Z", "ad", names);
    expect(ad.map((x) => x.total)).toEqual(bs.map((x) => x.total));
  });
  it("all time, AD: months from the first sale, named Nov 2026, Dec 2026, Jan 2027", () => {
    const rows = [{ at: "2026-11-05", total: 100, profit: null }, { at: "2026-12-31", total: 40, profit: null }, { at: "2027-01-02", total: 5, profit: null }];
    const p = trendPoints("all", rows, "2027-01-10", "2027-01-10T04:15:00.000Z", "ad", names);
    expect(p.map((x) => x.label)).toEqual(["Nov 2026", "Dec 2026", "Jan 2027"]);
    expect(p.map((x) => x.total)).toEqual([100, 40, 5]);
  });
  it("this fiscal year: Shrawan to Asar, days added up by BS month", () => {
    const p = trendPoints("year", [
      { at: "2026-12-15", total: 100, profit: null }, // Mangsir 29
      { at: "2026-12-16", total: 200, profit: null }, // Poush 1
      { at: "2026-12-01", total: 400, profit: null }, // Mangsir 15
    ], "2026-12-20", "2026-12-20T04:15:00.000Z", "bs", names);
    expect(p.map((x) => x.label)).toEqual(["Shr", "Bha", "Aso", "Kar", "Man", "Pou", "Mag", "Fal", "Cha", "Bai", "Jes", "Asa"]);
    expect(p.map((x) => x.total)).toEqual([0, 0, 0, 0, 500, 200, null, null, null, null, null, null]);
  });
  it("all time: BS months from the first sale to now", () => {
    const p = trendPoints("all", [{ at: "2026-10-20", total: 100, profit: null }], "2026-12-20", "2026-12-20T04:15:00.000Z", "bs", names);
    expect(p.map((x) => x.label)).toEqual(["Kar 2083", "Man 2083", "Pou 2083"]);
    expect(p.map((x) => x.total)).toEqual([100, 0, 0]);
  });
  it("all time: fiscal years when it's more than two years", () => {
    const p = trendPoints("all", [{ at: "2023-08-01", total: 100, profit: null }, { at: "2026-12-01", total: 50, profit: null }], "2026-12-20", "2026-12-20T04:15:00.000Z", "bs", names);
    expect(p.map((x) => x.label)).toEqual(["2080/81", "2081/82", "2082/83", "2083/84"]);
    expect(p.map((x) => x.total)).toEqual([100, 0, 0, 50]);
  });
  it("all time with no sales: nothing", () => {
    expect(trendPoints("all", [], "2026-12-20", "2026-12-20T04:15:00.000Z", "bs", names)).toEqual([]);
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
  it("lists the ways in the shops' order; Cheque only when there is some", () => {
    expect(methodShares({ esewa: 300, cash: 700 })).toEqual([
      { method: "cash", amount: 700, pct: 70 },
      { method: "bank", amount: 0, pct: 0 },
      { method: "esewa", amount: 300, pct: 30 },
      { method: "khalti", amount: 0, pct: 0 },
    ]);
    expect(methodShares({ cash: 500, cheque: 500 }).map((m) => m.method)).toEqual(["cash", "cheque", "bank", "esewa", "khalti"]);
  });

  it("money given back (a minus amount) is 0% wide; the rest share the money that came in", () => {
    expect(methodShares({ cash: 3000, esewa: -1000 })).toEqual([
      { method: "cash", amount: 3000, pct: 100 },
      { method: "bank", amount: 0, pct: 0 },
      { method: "esewa", amount: -1000, pct: 0 },
      { method: "khalti", amount: 0, pct: 0 },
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

describe("branchRows", () => {
  const company = { id: "c", name: "Company" };
  const shop = { id: "s", name: "Showroom" };
  it("lists every selling place, best first, with its growth", () => {
    expect(branchRows([company, shop], [{ ...shop, total: 300 }], [{ ...shop, total: 200 }])).toEqual([
      { ...shop, total: 300, growth: 50 }, { ...company, total: 0, growth: null },
    ]);
  });
  it("keeps a switched-off showroom's sales, so the rows add up to the total", () => {
    const rows = branchRows([company], [{ ...company, total: 500 }, { ...shop, total: 100 }], []);
    expect(rows.map((r) => [r.name, r.total])).toEqual([["Company", 500], ["Showroom", 100]]);
  });
});

describe("namesPlaces", () => {
  const company = [{ name: "Company" }];
  it("names the place with several places, or when a bill is from a switched-off one", () => {
    expect(namesPlaces(company, [{ placeName: "Company" }])).toBe(false);
    expect(namesPlaces(company, [{ placeName: "Company" }, { placeName: "Showroom" }])).toBe(true);
    expect(namesPlaces([...company, { name: "Showroom" }], [])).toBe(true);
  });
});

describe("lastDays (D1)", () => {
  it("gives n days ending today, summing rows by Nepal day", () => {
    const days = lastDays("2026-12-19", 3, [
      { at: "2026-12-18T18:30:00Z", value: 100 }, // 00:15 on the 19th in Nepal
      { at: "2026-12-18T18:00:00Z", value: 50 }, // 23:45 on the 18th
      { at: "2026-12-10T05:00:00Z", value: 999 }, // too old
    ]);
    expect(days.map((d) => [dayText(d.day), d.value])).toEqual([["2026-12-17", 0], ["2026-12-18", 50], ["2026-12-19", 100]]);
  });
});

describe("lastMonths (D1)", () => {
  it("AD: months ending this month", () => {
    const m = lastMonths("2026-12-19", 3, "ad", [{ at: "2026-10-01T00:00:00Z", value: 7 }, { at: "2026-12-01T00:00:00Z", value: 5 }]);
    expect(m.map((x) => [dayText(x.start), x.value])).toEqual([["2026-10-01", 7], ["2026-11-01", 0], ["2026-12-01", 5]]);
  });
  it("BS: each month starts on its BS 1st", () => {
    const m = lastMonths("2026-12-19", 2, "bs", []);
    expect(m.map((x) => adToBs(x.start).day)).toEqual([1, 1]);
    expect(adToBs(m[1].start).month).toBe(adToBs({ year: 2026, month: 12, day: 19 }).month);
  });
});
