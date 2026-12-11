/**
 * Expiry rules for batches (T12). No server-only imports, so they can be tested.
 *
 * A batch is usable up to and including its expiry date. "Today" is always the
 * date in Nepal, so a server on UTC can't make a batch expire a day early.
 *   - Expired:        the expiry date is before today.
 *   - Expiring soon:  today up to the product's warning days ahead (default 30).
 *   - OK:             later than that.
 */
import type { Dates } from "./dates";
import { adToBsOrNull, formatBs, nepalDate, type CalendarDate } from "./nepali-date";

export const DEFAULT_WARN_DAYS = 30;
export const MAX_WARN_DAYS = 365;

export type ExpiryState = "expired" | "soon" | "ok";

const DAY_MS = 86_400_000;
const DAY_TEXT = /^(\d{4})-(\d{2})-(\d{2})$/;

const utc = ({ year, month, day }: CalendarDate) => Date.UTC(year, month - 1, day);

/** "2026-12-09" → a date; null if it isn't a real date in that form (years 1900–2200). */
export function parseDay(text: string): CalendarDate | null {
  const match = DAY_TEXT.exec(text.trim());
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(Number);
  if (year < 1900 || year > 2200) return null;
  const back = new Date(Date.UTC(year, month - 1, day));
  if (back.getUTCFullYear() !== year || back.getUTCMonth() !== month - 1 || back.getUTCDate() !== day) return null;
  return { year, month, day };
}

/** A date → "2026-12-09" (as the database and date inputs write it). */
export function dayText({ year, month, day }: CalendarDate): string {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Whole days from one date to another (negative if `to` is earlier). */
export function daysBetween(from: CalendarDate, to: CalendarDate): number {
  return Math.round((utc(to) - utc(from)) / DAY_MS);
}

/** Today's date in Nepal. */
export function todayInNepal(now: Date): CalendarDate {
  return nepalDate(now);
}

/** Where a batch stands today, and how many days it has left (negative once expired). */
export function expiryState(expiresOn: CalendarDate, today: CalendarDate, warnDays: number): { state: ExpiryState; daysLeft: number } {
  const days = Number.isInteger(warnDays) && warnDays >= 0 ? warnDays : DEFAULT_WARN_DAYS;
  const daysLeft = daysBetween(today, expiresOn);
  const state: ExpiryState = daysLeft < 0 ? "expired" : daysLeft <= days ? "soon" : "ok";
  return { state, daysLeft };
}

/** For sorting alerts: the longest-expired first, then the soonest to expire. */
export const alertOrder = (a: { daysLeft: number }, b: { daysLeft: number }) => a.daysLeft - b.daysLeft;

const AD_MONTHS = {
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  ne: ["जनवरी", "फेब्रुअरी", "मार्च", "अप्रिल", "मे", "जुन", "जुलाई", "अगस्ट", "सेप्टेम्बर", "अक्टोबर", "नोभेम्बर", "डिसेम्बर"],
} as const;

/** "9 Dec 2026" (English digits in both languages, see DESIGN-SYSTEM section 6). */
export function formatAd({ year, month, day }: CalendarDate, lang: "en" | "ne"): string {
  return `${day} ${AD_MONTHS[lang][month - 1]} ${year}`;
}

/**
 * BS first: "21 Mangsir 2083 (7 Dec 2026)"; AD first: "7 Dec 2026 (21 Mangsir 2083)".
 * Only the AD date for a date outside the BS table (an old year typed in a box).
 */
export function formatExpiry(ad: CalendarDate, { lang, cal }: Dates): string {
  const adText = formatAd(ad, lang);
  const bsDate = adToBsOrNull(ad);
  if (!bsDate) return adText;
  const bs = formatBs(bsDate, lang);
  return cal === "bs" ? `${bs} (${adText})` : `${adText} (${bs})`;
}
