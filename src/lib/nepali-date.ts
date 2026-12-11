/**
 * Bikram Sambat (BS) ↔ Gregorian (AD) dates, and the Nepali fiscal year.
 *
 * The month lengths come from the `nepali-date-converter` package's published
 * table (BS 2000–2090), so a package update brings new calendar years. The maths
 * here uses plain calendar dates, never local time, so the server's time zone
 * can't shift a date by a day. Tests check every day against a second converter.
 */
import { dateConfigMap } from "nepali-date-converter";

/** A calendar date with no time. `month` is 1–12. */
export type CalendarDate = { year: number; month: number; day: number };

const TABLE_KEYS = [
  "Baisakh", "Jestha", "Asar", "Shrawan", "Bhadra", "Aswin",
  "Kartik", "Mangsir", "Poush", "Magh", "Falgun", "Chaitra",
] as const;

/** BS month names, Baisakh first. */
export const MONTH_NAMES = {
  en: ["Baisakh", "Jestha", "Asar", "Shrawan", "Bhadra", "Asoj", "Kartik", "Mangsir", "Poush", "Magh", "Falgun", "Chaitra"],
  ne: ["बैशाख", "जेठ", "असार", "साउन", "भदौ", "असोज", "कार्तिक", "मंसिर", "पुस", "माघ", "फागुन", "चैत"],
} as const;

const DAY_MS = 86_400_000;
/** BS 2000-01-01 is AD 1943-04-14. Days are counted from here. */
const EPOCH_DAY = Date.UTC(1943, 3, 14) / DAY_MS;
const FIRST_YEAR = 2000;

/** Month lengths for each BS year, from FIRST_YEAR on. */
const MONTH_LENGTHS: number[][] = [];
for (let year = FIRST_YEAR; dateConfigMap[String(year)]; year++) {
  const months = dateConfigMap[String(year)];
  MONTH_LENGTHS.push(TABLE_KEYS.map((key) => months[key]));
}
const LAST_YEAR = FIRST_YEAR + MONTH_LENGTHS.length - 1;

export const BS_FIRST_YEAR = FIRST_YEAR;
export const BS_LAST_YEAR = LAST_YEAR;

/** Days in a BS month (1–12). Throws a RangeError if the year isn't in the table. */
export function bsMonthLength(year: number, month: number): number {
  const months = MONTH_LENGTHS[year - FIRST_YEAR];
  if (months === undefined || !Number.isInteger(month) || month < 1 || month > 12) {
    throw new RangeError(`Not a BS month in the ${FIRST_YEAR}–${LAST_YEAR} table: ${year}-${month}`);
  }
  return months[month - 1];
}

/** Days from the epoch to Baisakh 1 of each BS year; the last entry is the day after the table ends. */
const YEAR_START: number[] = [0];
for (const months of MONTH_LENGTHS) {
  YEAR_START.push(YEAR_START.at(-1)! + months.reduce((a, b) => a + b, 0));
}

const show = ({ year, month, day }: CalendarDate) => `${year}-${month}-${day}`;

function toCalendarDate(utcMs: number): CalendarDate {
  const date = new Date(utcMs);
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
}

/** AD date → BS date. Throws a RangeError for a date that doesn't exist or isn't in the table. */
export function adToBs(ad: CalendarDate): CalendarDate {
  const utcMs = Date.UTC(ad.year, ad.month - 1, ad.day);
  const back = toCalendarDate(utcMs);
  if (back.year !== ad.year || back.month !== ad.month || back.day !== ad.day) {
    throw new RangeError(`Not a real AD date: ${show(ad)}`);
  }

  let offset = utcMs / DAY_MS - EPOCH_DAY;
  if (offset < 0 || offset >= YEAR_START.at(-1)!) {
    throw new RangeError(`AD date outside the BS ${FIRST_YEAR}–${LAST_YEAR} table: ${show(ad)}`);
  }

  let index = 0;
  while (offset >= YEAR_START[index + 1]) index++;
  offset -= YEAR_START[index];

  const months = MONTH_LENGTHS[index];
  let month = 0;
  while (offset >= months[month]) offset -= months[month++];

  return { year: FIRST_YEAR + index, month: month + 1, day: offset + 1 };
}

/** adToBs, or null for a date it can't convert (outside the table, or not a real date). */
export function adToBsOrNull(ad: CalendarDate): CalendarDate | null {
  try {
    return adToBs(ad);
  } catch {
    return null;
  }
}

/** BS date → AD date. Throws a RangeError for a date that doesn't exist or isn't in the table. */
export function bsToAd(bs: CalendarDate): CalendarDate {
  const months = MONTH_LENGTHS[bs.year - FIRST_YEAR];
  const valid =
    months !== undefined &&
    Number.isInteger(bs.month) && bs.month >= 1 && bs.month <= 12 &&
    Number.isInteger(bs.day) && bs.day >= 1 && bs.day <= months[bs.month - 1];
  if (!valid) throw new RangeError(`Not a BS date in the ${FIRST_YEAR}–${LAST_YEAR} table: ${show(bs)}`);

  let offset = YEAR_START[bs.year - FIRST_YEAR] + bs.day - 1;
  for (let m = 0; m < bs.month - 1; m++) offset += months[m];
  return toCalendarDate((EPOCH_DAY + offset) * DAY_MS);
}

/**
 * The AD calendar date in Nepal at a given moment. Nepal is UTC+5:45 all year
 * (no daylight saving), so this is the same on a UTC server and on a phone.
 */
export function nepalDate(instant: Date): CalendarDate {
  return toCalendarDate(instant.getTime() + (5 * 60 + 45) * 60_000);
}

/** The Nepali fiscal year runs from Shrawan 1 to the end of Asar: e.g. "2083/84". */
export function fiscalYearOf(bs: CalendarDate): { startYear: number; label: string } {
  const startYear = bs.month >= 4 ? bs.year : bs.year - 1;
  return { startYear, label: `${startYear}/${String((startYear + 1) % 100).padStart(2, "0")}` };
}

/** "21 Mangsir 2083", or "21 मंसिर 2083" in Nepali (English digits, see DESIGN-SYSTEM section 6). */
export function formatBs(bs: CalendarDate, lang: "en" | "ne"): string {
  return `${bs.day} ${MONTH_NAMES[lang][bs.month - 1]} ${bs.year}`;
}
