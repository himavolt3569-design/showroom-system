import { describe, expect, it } from "vitest";
import { addMonths, bsPicker, bsYears, CAL_COOKIE, clampBs, DEFAULT_CAL, formatDay, formatDayShort, formatWhen, isCal, monthLabel, monthStart, pickBs } from "./dates";
import { dayText, parseDay } from "./expiry";
import { adToBs, BS_LAST_YEAR, bsMonthLength, bsToAd, type CalendarDate } from "./nepali-date";

const d = (year: number, month: number, day: number): CalendarDate => ({ year, month, day });
const TODAY = d(2026, 12, 11); // 25 Mangsir 2083
const BS = { en: { lang: "en", cal: "bs" }, ne: { lang: "ne", cal: "bs" } } as const;
const AD = { en: { lang: "en", cal: "ad" }, ne: { lang: "ne", cal: "ad" } } as const;

describe("calendar choice", () => {
  it("knows its values", () => {
    expect(isCal("bs")).toBe(true);
    expect(isCal("ad")).toBe(true);
    expect(isCal("x")).toBe(false);
    expect(DEFAULT_CAL).toBe("bs");
    expect(CAL_COOKIE).toBe("cal");
  });
});

describe("formatDay", () => {
  it("writes a date in the chosen language and calendar", () => {
    expect(formatDay(TODAY, BS.en)).toBe("25 Mangsir 2083");
    expect(formatDay(TODAY, AD.en)).toBe("11 Dec 2026");
    expect(formatDay(TODAY, BS.ne)).toBe("25 मंसिर 2083");
    expect(formatDay(TODAY, AD.ne)).toBe("11 डिसेम्बर 2026");
  });
});

describe("formatDayShort", () => {
  it("writes the day and month without the year", () => {
    expect(formatDayShort(TODAY, BS.en)).toBe("25 Mangsir");
    expect(formatDayShort(TODAY, AD.en)).toBe("11 Dec");
    expect(formatDayShort(TODAY, BS.ne)).toBe("25 मंसिर");
    expect(formatDayShort(TODAY, AD.ne)).toBe("11 डिसेम्बर");
  });
});

describe("formatWhen", () => {
  it("adds Nepal time (UTC+5:45)", () => {
    expect(formatWhen("2026-12-11T08:45:00Z", AD.en)).toBe("11 Dec 2026, 14:30");
    expect(formatWhen("2026-12-11T08:45:00Z", BS.en)).toBe("25 Mangsir 2083, 14:30");
  });
  it("uses the Nepal day, not the UTC day", () => {
    expect(formatWhen("2026-12-11T20:00:00Z", AD.en)).toBe("12 Dec 2026, 01:45");
    expect(formatWhen("2026-12-09T20:00:00Z", BS.en)).toBe("24 Mangsir 2083, 01:45");
  });
});

describe("monthLabel", () => {
  it("names the month the date is in", () => {
    expect(monthLabel(TODAY, BS.en)).toBe("Mangsir 2083");
    expect(monthLabel(TODAY, AD.en)).toBe("Dec 2026");
    expect(monthLabel(TODAY, BS.ne)).toBe("मंसिर 2083");
    expect(monthLabel(TODAY, AD.ne)).toBe("डिसेम्बर 2026");
  });
});

describe("dates outside the BS table", () => {
  // The table covers 1943–2033 AD. An old date typed in a box or carried in
  // an address must show as AD text, never break the page.
  const OLD = d(1930, 1, 5);
  const LATE = d(2100, 6, 1);

  it("formatDay and formatDayShort fall back to AD", () => {
    expect(formatDay(OLD, BS.en)).toBe("5 Jan 1930");
    expect(formatDay(LATE, BS.ne)).toBe("1 जुन 2100");
    expect(formatDayShort(OLD, BS.en)).toBe("5 Jan");
  });

  it("formatWhen falls back to AD", () => {
    expect(formatWhen("1930-01-05T08:45:00Z", BS.en)).toBe("5 Jan 1930, 14:30");
  });

  it("monthLabel falls back to AD", () => {
    expect(monthLabel(OLD, BS.en)).toBe("Jan 1930");
    expect(monthLabel(LATE, BS.ne)).toBe("जुन 2100");
  });
});

describe("monthStart and addMonths", () => {
  it("finds the first of the month", () => {
    expect(monthStart(TODAY, "bs")).toEqual(d(2026, 11, 17)); // 1 Mangsir 2083
    expect(monthStart(TODAY, "ad")).toEqual(d(2026, 12, 1));
  });
  it("moves AD months, across a year", () => {
    expect(addMonths(d(2026, 12, 1), 1, "ad")).toEqual(d(2027, 1, 1));
    expect(addMonths(d(2027, 1, 1), -1, "ad")).toEqual(d(2026, 12, 1));
    expect(addMonths(d(2026, 12, 1), 0, "ad")).toEqual(d(2026, 12, 1));
  });
  it("moves BS months, across a year", () => {
    const chaitra1 = d(2027, 3, 15); // 1 Chaitra 2083
    expect(addMonths(chaitra1, 1, "bs")).toEqual(d(2027, 4, 14)); // 1 Baisakh 2084
    expect(addMonths(d(2027, 4, 14), -1, "bs")).toEqual(chaitra1);
    expect(addMonths(chaitra1, 13, "bs")).toEqual(addMonths(addMonths(chaitra1, 12, "bs"), 1, "bs"));
  });
});

describe("clampBs", () => {
  it("pulls a day past the month end back to the last day", () => {
    expect(clampBs(d(2083, 4, 32))).toEqual(d(2083, 4, bsMonthLength(2083, 4)));
    expect(clampBs(d(2083, 4, 31))).toEqual(d(2083, 4, 31));
  });
  it("never goes after the latest date", () => {
    expect(clampBs(d(2084, 1, 5), null, TODAY)).toEqual({ year: 2083, month: 8, day: 25 });
  });
  it("never goes before the earliest date", () => {
    expect(clampBs(d(2083, 1, 1), TODAY, null)).toEqual({ year: 2083, month: 8, day: 25 });
  });
  it("leaves a date inside the range alone", () => {
    expect(clampBs(d(2083, 8, 10), d(2026, 1, 1), TODAY)).toEqual(d(2083, 8, 10));
  });
});

describe("bsYears", () => {
  it("runs from 2075 to the BS year of the latest date", () => {
    const years = bsYears(null, TODAY);
    expect(years[0]).toBe(2075);
    expect(years.at(-1)).toBe(2083);
    expect(years).toHaveLength(9);
  });
  it("starts at the earliest date's year if later than 2075", () => {
    expect(bsYears(TODAY, d(2028, 1, 1))[0]).toBe(2083);
  });
  it("with no latest date, goes one year past today", () => {
    expect(bsYears(null, null, TODAY).at(-1)).toBe(2084);
  });
  it("stays inside the calendar table", () => {
    expect(bsYears(null, null, d(2033, 1, 1)).at(-1)).toBeLessThanOrEqual(BS_LAST_YEAR);
  });
});

describe("pickBs", () => {
  const MAX = "2026-12-11"; // 25 Mangsir 2083
  const ad = (bs: CalendarDate) => dayText(bsToAd(bs));
  const bs = (text: string) => adToBs(parseDay(text)!);

  it("gives the AD date of the chosen BS day", () => {
    expect(pickBs(ad(d(2083, 8, 1)), { day: 25 }, "", "", TODAY)).toBe("2026-12-11");
  });
  it("changes just the part that was picked", () => {
    expect(bs(pickBs(MAX, { day: 10 }, "", MAX, TODAY))).toEqual(d(2083, 8, 10));
    expect(bs(pickBs(MAX, { month: 5 }, "", MAX, TODAY))).toEqual(d(2083, 5, 25));
    expect(bs(pickBs(MAX, { year: 2081 }, "", MAX, TODAY))).toEqual(d(2081, 8, 25));
  });
  it("pulls the day back when the new month is shorter", () => {
    expect(bsMonthLength(2083, 3)).toBe(32);
    expect(bs(pickBs(ad(d(2083, 3, 32)), { month: 4 }, "", "", TODAY))).toEqual(d(2083, 4, 31));
  });
  it("pulls the day back when the year changes from a 32-day month", () => {
    expect(bsMonthLength(2081, 2)).toBe(32);
    expect(bsMonthLength(2082, 2)).toBe(31);
    expect(bs(pickBs(ad(d(2081, 2, 32)), { year: 2082 }, "", "", TODAY))).toEqual(d(2082, 2, 31));
  });
  it("never goes after the latest date (no future bill dates)", () => {
    expect(pickBs(ad(d(2082, 10, 5)), { year: 2083 }, "", MAX, TODAY)).toBe(MAX);
    expect(pickBs(MAX, { month: 12 }, "", MAX, TODAY)).toBe(MAX);
  });
  it("never goes before the earliest date", () => {
    expect(pickBs(ad(d(2083, 9, 5)), { month: 8 }, MAX, "", TODAY)).toBe(MAX);
  });
  it("starts from today when no date is set yet", () => {
    expect(bs(pickBs("", { year: 2082 }, "", "", TODAY))).toEqual(d(2082, 8, 25));
    expect(bs(pickBs("", { day: 3 }, "", "", TODAY))).toEqual(d(2083, 8, 3));
    expect(bs(pickBs("not a date", { month: 1 }, "", "", TODAY))).toEqual(d(2083, 1, 25));
  });
  it("starts from today when the date is outside the BS table", () => {
    expect(bs(pickBs("1930-01-01", { day: 3 }, "", "", TODAY))).toEqual(d(2083, 8, 3));
    expect(bs(pickBs("2060-01-01", { month: 1 }, "1930-01-01", "2200-12-31", TODAY))).toEqual(d(2083, 1, 25));
  });
  it("\"Any\" clears the date", () => {
    expect(pickBs(MAX, "any", "", "", TODAY)).toBe("");
    expect(pickBs("", "any", "", "", TODAY)).toBe("");
  });
});

describe("bsPicker", () => {
  it("shows the BS date and the days its month has", () => {
    const picker = bsPicker("2026-12-11", "", "2026-12-11", TODAY);
    expect(picker.bs).toEqual(d(2083, 8, 25));
    expect(picker.days).toBe(bsMonthLength(2083, 8));
    expect(picker.years).toEqual(bsYears(null, TODAY, TODAY));
  });
  it("with no date, shows nothing chosen and every day up to 32", () => {
    const picker = bsPicker("", "", "", TODAY);
    expect(picker.bs).toBeNull();
    expect(picker.days).toBe(32);
    expect(picker.years.at(-1)).toBe(2084);
  });
  it("keeps the year of an old date in the list", () => {
    const old = dayText(bsToAd(d(2070, 1, 1)));
    expect(bsPicker(old, "", "", TODAY).years.slice(0, 2)).toEqual([2070, 2075]);
  });
  it("treats a date outside the BS table as no date, without throwing", () => {
    for (const text of ["1930-01-01", "2060-01-01", "2200-12-31"]) {
      expect(() => bsPicker(text, "", "", TODAY)).not.toThrow();
      expect(bsPicker(text, "", "", TODAY).bs).toBeNull();
    }
  });
  it("ignores an earliest or latest date outside the BS table", () => {
    expect(bsPicker("", "1930-01-01", "2200-12-31", TODAY).years).toEqual(bsPicker("", "", "", TODAY).years);
  });
  it("starts the years at the earliest date's year", () => {
    expect(bsPicker("", "2026-12-11", "", TODAY).years[0]).toBe(2083);
  });
});
