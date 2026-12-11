import { describe, expect, it } from "vitest";
import {
  alertOrder,
  daysBetween,
  dayText,
  DEFAULT_WARN_DAYS,
  expiryState,
  formatAd,
  formatExpiry,
  parseDay,
  todayInNepal,
} from "./expiry";
import type { CalendarDate } from "./nepali-date";

const d = (year: number, month: number, day: number): CalendarDate => ({ year, month, day });
const TODAY = d(2026, 12, 9);

describe("parseDay and dayText", () => {
  it("reads a real YYYY-MM-DD date", () => {
    expect(parseDay("2026-12-09")).toEqual(TODAY);
    expect(parseDay(" 2027-02-28 ")).toEqual(d(2027, 2, 28));
  });

  it("refuses dates that don't exist or aren't in that form", () => {
    for (const bad of ["", "2026-02-30", "2027-13-01", "9/12/2026", "2026-1-5", "20261209", "abc", "1899-01-01", "2201-01-01"]) {
      expect(parseDay(bad), bad).toBeNull();
    }
  });

  it("writes a date back as YYYY-MM-DD", () => {
    expect(dayText(d(2027, 1, 5))).toBe("2027-01-05");
    expect(dayText(parseDay("2026-12-09")!)).toBe("2026-12-09");
  });
});

describe("daysBetween", () => {
  it("counts whole days, across months and years", () => {
    expect(daysBetween(TODAY, TODAY)).toBe(0);
    expect(daysBetween(TODAY, d(2026, 12, 29))).toBe(20);
    expect(daysBetween(TODAY, d(2027, 1, 8))).toBe(30);
    expect(daysBetween(TODAY, d(2026, 12, 8))).toBe(-1);
    expect(daysBetween(d(2028, 2, 28), d(2028, 3, 1))).toBe(2); // leap year
  });
});

describe("todayInNepal", () => {
  it("uses Nepal's date, not the server's", () => {
    // 18:30 UTC on 8 Dec is 00:15 on 9 Dec in Nepal (UTC+5:45).
    expect(todayInNepal(new Date("2026-12-08T18:30:00Z"))).toEqual(TODAY);
    expect(todayInNepal(new Date("2026-12-08T18:00:00Z"))).toEqual(d(2026, 12, 8));
  });
});

describe("expiryState", () => {
  it("a batch expiring in 20 days is Expiring soon", () => {
    expect(expiryState(d(2026, 12, 29), TODAY, DEFAULT_WARN_DAYS)).toEqual({ state: "soon", daysLeft: 20 });
  });

  it("a batch whose date has passed is Expired", () => {
    expect(expiryState(d(2026, 12, 8), TODAY, 30)).toEqual({ state: "expired", daysLeft: -1 });
    expect(expiryState(d(2025, 1, 1), TODAY, 30).state).toBe("expired");
  });

  it("the expiry day itself is still usable: Expiring soon, 0 days left", () => {
    expect(expiryState(TODAY, TODAY, 30)).toEqual({ state: "soon", daysLeft: 0 });
  });

  it("the warning starts exactly the warning days before", () => {
    expect(expiryState(d(2027, 1, 8), TODAY, 30)).toEqual({ state: "soon", daysLeft: 30 });
    expect(expiryState(d(2027, 1, 9), TODAY, 30)).toEqual({ state: "ok", daysLeft: 31 });
  });

  it("uses the product's own warning days", () => {
    expect(expiryState(d(2027, 2, 1), TODAY, 30).state).toBe("ok");
    expect(expiryState(d(2027, 2, 1), TODAY, 60).state).toBe("soon");
    expect(expiryState(d(2026, 12, 12), TODAY, 1).state).toBe("ok");
  });

  it("a broken warning-days value falls back to the default", () => {
    expect(expiryState(d(2026, 12, 29), TODAY, Number.NaN).state).toBe("soon");
    expect(expiryState(d(2026, 12, 29), TODAY, -5).state).toBe("soon");
  });
});

describe("alertOrder", () => {
  it("puts the longest-expired first, then the soonest to expire", () => {
    const rows = [{ daysLeft: 12 }, { daysLeft: -3 }, { daysLeft: 0 }, { daysLeft: -40 }];
    expect([...rows].sort(alertOrder).map((r) => r.daysLeft)).toEqual([-40, -3, 0, 12]);
  });
});

describe("showing dates", () => {
  it("AD in English and Nepali month names", () => {
    expect(formatAd(d(2026, 12, 9), "en")).toBe("9 Dec 2026");
    expect(formatAd(d(2027, 1, 8), "ne")).toBe("8 जनवरी 2027");
  });

  it("an expiry date shows BS first, then AD", () => {
    expect(formatExpiry(d(2026, 12, 7), { lang: "en", cal: "bs" })).toBe("21 Mangsir 2083 (7 Dec 2026)");
    expect(formatExpiry(d(2026, 12, 7), { lang: "ne", cal: "bs" })).toBe("21 मंसिर 2083 (7 डिसेम्बर 2026)");
  });

  it("a date outside the BS table (1943–2033 AD) shows as AD only", () => {
    expect(formatExpiry(d(1930, 1, 5), { lang: "en", cal: "bs" })).toBe("5 Jan 1930");
    expect(formatExpiry(d(2100, 6, 1), { lang: "ne", cal: "ad" })).toBe("1 जुन 2100");
  });

  it("with AD chosen, the AD date comes first", () => {
    expect(formatExpiry(d(2026, 12, 7), { lang: "en", cal: "ad" })).toBe("7 Dec 2026 (21 Mangsir 2083)");
    expect(formatExpiry(d(2026, 12, 7), { lang: "ne", cal: "ad" })).toBe("7 डिसेम्बर 2026 (21 मंसिर 2083)");
  });
});
