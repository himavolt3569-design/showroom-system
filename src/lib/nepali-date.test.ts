import { describe, expect, it } from "vitest";
import { adToBs as otherAdToBs } from "@sbmdkl/nepali-date-converter";
import {
  adToBs,
  BS_FIRST_YEAR,
  BS_LAST_YEAR,
  bsMonthLength,
  bsToAd,
  fiscalYearOf,
  formatBs,
  nepalDate,
  type CalendarDate,
} from "./nepali-date";

const d = (year: number, month: number, day: number): CalendarDate => ({ year, month, day });
const iso = ({ year, month, day }: CalendarDate) =>
  `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

// Known dates from the published Nepali calendar.
const KNOWN: Array<[bs: string, ad: string, what: string]> = [
  ["2000-01-01", "1943-04-14", "Baisakh 1, 2000"],
  ["2079-01-01", "2022-04-14", "New Year 2079"],
  ["2080-01-01", "2023-04-14", "New Year 2080"],
  ["2081-01-01", "2024-04-13", "New Year 2081"],
  ["2082-01-01", "2025-04-14", "New Year 2082"],
  ["2083-01-01", "2026-04-14", "New Year 2083"],
  ["2080-04-01", "2023-07-17", "Shrawan 1, 2080 (fiscal year start)"],
  ["2081-04-01", "2024-07-16", "Shrawan 1, 2081 (fiscal year start)"],
  ["2082-04-01", "2025-07-17", "Shrawan 1, 2082 (fiscal year start)"],
  ["2083-04-01", "2026-07-17", "Shrawan 1, 2083 (fiscal year start)"],
  ["2083-08-21", "2026-12-07", "7 Dec 2026"],
];

const parse = (s: string) => {
  const [y, m, day] = s.split("-").map(Number);
  return d(y, m, day);
};

describe("BS ↔ AD for known dates", () => {
  it.each(KNOWN)("BS %s is AD %s (%s)", (bs, ad) => {
    expect(iso(bsToAd(parse(bs)))).toBe(ad);
    expect(iso(adToBs(parse(ad)))).toBe(bs);
  });
});

describe("BS ↔ AD for every day", () => {
  // Walk every AD day the converter covers (BS 2000 to the end of BS 2090).
  const first = Date.UTC(1943, 3, 14);
  const last = Date.UTC(2034, 3, 13);
  const DAY = 86_400_000;

  it("agrees with a second, independent converter", () => {
    const mismatches: string[] = [];
    for (let t = first; t <= last; t += DAY) {
      const date = new Date(t);
      const ad = d(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
      const ours = iso(adToBs(ad));
      const theirs = otherAdToBs(iso(ad));
      if (ours !== theirs) mismatches.push(`${iso(ad)}: ours ${ours}, other ${String(theirs)}`);
    }
    expect(mismatches.slice(0, 5)).toEqual([]);
  });

  it("converts back to the same date", () => {
    for (let t = first; t <= last; t += DAY) {
      const date = new Date(t);
      const ad = d(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
      expect(bsToAd(adToBs(ad))).toEqual(ad);
    }
  });
});

describe("invalid dates", () => {
  it("rejects a BS month that doesn't exist", () => {
    expect(() => bsToAd(d(2083, 13, 1))).toThrow(RangeError);
  });

  it("rejects a day past the end of the BS month", () => {
    // Mangsir 2083 has 29 days.
    expect(() => bsToAd(d(2083, 8, 30))).toThrow(RangeError);
  });

  it("rejects an AD date that doesn't exist", () => {
    expect(() => adToBs(d(2026, 2, 30))).toThrow(RangeError);
  });

  it("rejects years the calendar table doesn't cover", () => {
    expect(() => bsToAd(d(1999, 12, 1))).toThrow(RangeError);
    expect(() => adToBs(d(1943, 4, 13))).toThrow(RangeError);
    expect(() => adToBs(d(2040, 1, 1))).toThrow(RangeError);
  });
});

describe("nepalDate", () => {
  it("uses Nepal time (UTC+5:45), not the server's time zone", () => {
    expect(nepalDate(new Date("2026-12-06T18:14:59Z"))).toEqual(d(2026, 12, 6));
    expect(nepalDate(new Date("2026-12-06T18:15:00Z"))).toEqual(d(2026, 12, 7));
  });
});

describe("fiscalYearOf", () => {
  it("is 2083/84 on 7 Dec 2026", () => {
    expect(fiscalYearOf(adToBs(d(2026, 12, 7)))).toEqual({ startYear: 2083, label: "2083/84" });
  });

  it("starts on Shrawan 1", () => {
    expect(fiscalYearOf(d(2083, 4, 1)).label).toBe("2083/84");
  });

  it("still belongs to the previous year on the last day of Asar", () => {
    expect(fiscalYearOf(d(2083, 3, 32)).label).toBe("2082/83");
  });

  it("writes the end year as two digits across a century", () => {
    expect(fiscalYearOf(d(2099, 5, 1)).label).toBe("2099/00");
  });
});

describe("formatBs", () => {
  it("writes the month name in English", () => {
    expect(formatBs(d(2083, 8, 21), "en")).toBe("21 Mangsir 2083");
  });

  it("writes the month name in Nepali, with English digits", () => {
    expect(formatBs(d(2083, 8, 21), "ne")).toBe("21 मंसिर 2083");
  });
});

describe("bsMonthLength", () => {
  it("gives month lengths from the table", () => {
    expect(bsMonthLength(2083, 3)).toBe(32); // Asar
    expect(bsMonthLength(2083, 4)).toBe(31); // Shrawan
    expect(bsMonthLength(2083, 8)).toBe(29); // Mangsir
    expect(bsMonthLength(2000, 2)).toBe(32); // Jestha, first year
  });
  it("knows the table's first and last year", () => {
    expect(BS_FIRST_YEAR).toBe(2000);
    expect(BS_LAST_YEAR).toBe(2090);
    expect(bsMonthLength(BS_FIRST_YEAR, 1)).toBe(30);
    expect(bsMonthLength(BS_LAST_YEAR, 12)).toBeGreaterThan(0);
  });
  it("throws a RangeError for a year outside the table or a bad month", () => {
    for (const [y, m] of [[1999, 1], [2091, 1], [2083, 0], [2083, 13], [2083, 1.5]]) {
      expect(() => bsMonthLength(y, m)).toThrow(RangeError);
    }
  });
});
