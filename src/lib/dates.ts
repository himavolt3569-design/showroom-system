/**
 * How dates are written and picked (T21). Each person chooses a language and a
 * calendar (BS or AD). No server-only imports, so it can be tested.
 */
import { dayText, formatAd, parseDay } from "./expiry";
import type { Lang } from "./i18n";
import {
  adToBs, adToBsOrNull, bsMonthLength, bsToAd, BS_FIRST_YEAR, BS_LAST_YEAR, formatBs, MONTH_NAMES, nepalDate,
  type CalendarDate,
} from "./nepali-date";

export type Cal = "bs" | "ad";
export const CALS: readonly Cal[] = ["bs", "ad"];
export const DEFAULT_CAL: Cal = "bs";
export const CAL_COOKIE = "cal";

export function isCal(v: unknown): v is Cal {
  return v === "bs" || v === "ad";
}

export type Dates = { lang: Lang; cal: Cal };

/**
 * "25 Mangsir 2083" or "11 Dec 2026" (English digits in both languages). A date
 * outside the BS table (an old year typed in a box) is written in AD.
 */
export function formatDay(ad: CalendarDate, d: Dates): string {
  const bs = d.cal === "bs" ? adToBsOrNull(ad) : null;
  return bs ? formatBs(bs, d.lang) : formatAd(ad, d.lang);
}

/** formatDay() of an AD "YYYY-MM-DD" (a date column); the text itself when it isn't one. */
export function formatIsoDay(ad: string, d: Dates): string {
  const day = parseDay(ad);
  return day ? formatDay(day, d) : ad;
}

/** The day and month without the year: "25 Mangsir" or "11 Dec". */
export function formatDayShort(ad: CalendarDate, d: Dates): string {
  return formatDay(ad, d).replace(/ \d+$/, "");
}

/** A moment as "25 Mangsir 2083, 14:30" in Nepal time. */
export function formatWhen(iso: string, d: Dates): string {
  const instant = new Date(iso);
  const nepal = new Date(instant.getTime() + (5 * 60 + 45) * 60_000);
  const time = `${String(nepal.getUTCHours()).padStart(2, "0")}:${String(nepal.getUTCMinutes()).padStart(2, "0")}`;
  return `${formatDay(nepalDate(instant), d)}, ${time}`;
}

/** "Mangsir 2083" or "Dec 2026": the month the date is in (AD outside the BS table). */
export function monthLabel(ad: CalendarDate, d: Dates): string {
  const bs = d.cal === "bs" ? adToBsOrNull(ad) : null;
  if (bs) return `${MONTH_NAMES[d.lang][bs.month - 1]} ${bs.year}`;
  return formatAd(ad, d.lang).split(" ").slice(1).join(" ");
}

/** The AD date of the 1st of the month `ad` is in, in the chosen calendar. */
export function monthStart(ad: CalendarDate, cal: Cal): CalendarDate {
  if (cal === "ad") return { year: ad.year, month: ad.month, day: 1 };
  const bs = adToBs(ad);
  return bsToAd({ year: bs.year, month: bs.month, day: 1 });
}

/** The AD date of the 1st of the month `n` months after (or before) the month starting `firstAd`. */
export function addMonths(firstAd: CalendarDate, n: number, cal: Cal): CalendarDate {
  const from = cal === "bs" ? adToBs(firstAd) : firstAd;
  const index = from.year * 12 + (from.month - 1) + n;
  const to = { year: Math.floor(index / 12), month: (index % 12 + 12) % 12 + 1, day: 1 };
  return cal === "bs" ? bsToAd(to) : to;
}

const key = ({ year, month, day }: CalendarDate) => year * 10_000 + month * 100 + day;

/** BS years to offer in a picker: 2075 (or the earliest date's year) up to the latest date's year. */
export function bsYears(minAd: CalendarDate | null, maxAd: CalendarDate | null, today: CalendarDate = nepalDate(new Date())): number[] {
  const first = Math.max(2075, minAd ? adToBs(minAd).year : 2075);
  const last = Math.min(BS_LAST_YEAR, (maxAd ? adToBs(maxAd) : adToBs(today)).year + (maxAd ? 0 : 1));
  const years: number[] = [];
  for (let year = Math.max(first, BS_FIRST_YEAR); year <= last; year++) years.push(year);
  return years;
}

/** Make a BS date real: the day no later than the month's last, then inside the earliest/latest dates. */
export function clampBs(bs: CalendarDate, minAd?: CalendarDate | null, maxAd?: CalendarDate | null): CalendarDate {
  let out = { ...bs, day: Math.max(1, Math.min(bs.day, bsMonthLength(bs.year, bs.month))) };
  if (minAd && key(bsToAd(out)) < key(minAd)) out = adToBs(minAd);
  if (maxAd && key(bsToAd(out)) > key(maxAd)) out = adToBs(maxAd);
  return out;
}

/** One dropdown of the BS picker changed: a year, a month or a day, or "Any" (no date). */
export type BsChange = { year: number } | { month: number } | { day: number } | "any";

/**
 * The BS picker's rule (T21): the AD "YYYY-MM-DD" after one dropdown changes,
 * or "" for no date. A date not set yet starts from today; the result is always
 * a real day inside the earliest/latest dates (AD text, "" = no limit).
 */
export function pickBs(current: string, change: BsChange, min = "", max = "", today: CalendarDate = nepalDate(new Date())): string {
  if (change === "any") return "";
  const from = adToBs(inTable(current) ?? today);
  return dayText(bsToAd(clampBs({ ...from, ...change }, inTable(min), inTable(max))));
}

/**
 * An AD "YYYY-MM-DD" the BS table can convert, or null. Addresses can carry
 * any date (?from=1930-01-01), and adToBs throws outside the table.
 */
function inTable(text: string): CalendarDate | null {
  const ad = parseDay(text);
  return ad && adToBsOrNull(ad) ? ad : null;
}

/** What the BS picker shows for an AD date: the BS date (null = none), the years to offer and the days in its month. */
export function bsPicker(value: string, min = "", max = "", today: CalendarDate = nepalDate(new Date())): { bs: CalendarDate | null; years: number[]; days: number } {
  const ad = inTable(value);
  const bs = ad ? adToBs(ad) : null;
  const years = bsYears(inTable(min), inTable(max), today);
  if (bs && !years.includes(bs.year)) years.push(bs.year);
  return { bs, years: years.sort((a, b) => a - b), days: bs ? bsMonthLength(bs.year, bs.month) : 32 };
}
