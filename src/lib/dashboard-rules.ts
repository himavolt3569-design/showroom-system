import { addMonths, monthStart, type Cal } from "./dates";
import { dayText, parseDay } from "./expiry";
import { adToBs, bsToAd, fiscalYearOf, type CalendarDate } from "./nepali-date";
import { periodStart, type Period } from "./receipt-rules";
import { SHOP_METHODS, type ShopMethod } from "./shop-bill-rules";

// The sales dashboard (T24): comparing with the period before, the chart's
// points, and the shares in the donut and the payment card. No server-only
// imports, so they can be unit-tested. Money is whole paisa.

const DAY_MS = 86_400_000;
const NEPAL_MS = (5 * 60 + 45) * 60_000;

const midnight = (day: CalendarDate) => `${dayText(day)}T00:00:00+05:45`;
const addDays = (day: CalendarDate, n: number): CalendarDate => {
  const d = new Date(Date.UTC(day.year, day.month - 1, day.day + n));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
};

/**
 * The period before this one, up to the same point (so "this week so far" is
 * compared with "last week until the same day and time"), never running into
 * this period. Null for "all".
 */
export function previousRange(period: Period, todayAd: string, nowIso: string, cal: Cal): { from: string; to: string } | null {
  const thisFrom = periodStart(period, todayAd, cal);
  const today = parseDay(todayAd);
  if (!thisFrom || !today) return null;
  const start = parseDay(thisFrom.slice(0, 10))!;
  let from: CalendarDate;
  if (period === "today") from = addDays(today, -1);
  else if (period === "week") from = addDays(start, -7);
  else if (period === "month") from = addMonths(start, -1, cal);
  else from = bsToAd({ year: adToBs(start).year - 1, month: 4, day: 1 });
  const fromIso = midnight(from);
  const elapsed = Date.parse(nowIso) - Date.parse(thisFrom);
  const to = Math.min(Date.parse(fromIso) + elapsed, Date.parse(thisFrom));
  return { from: fromIso, to: new Date(to).toISOString() };
}

/** The rise (+) or fall (−) from `before` to `now`, in percent to one decimal; null when there was nothing before. */
export function changePct(now: number, before: number): number | null {
  if (before <= 0) return null;
  return Math.round(((now - before) / before) * 1000) / 10;
}

/** `part` as a percent of `whole`, to one decimal; 0 when the whole is 0. */
export const shareOf = (part: number, whole: number): number => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);

/** One row of the summary's trend: `at` is "2026-12-10" (a day) or "2026-12-10T09" (an hour), in Nepal time. */
export type TrendRow = { at: string; total: number; profit: number | null };
/** One point on the chart. A null total is still to come (the line stops). */
export type TrendPoint = { label: string; total: number | null; profit: number | null };
export type TrendNames = {
  weekdays: readonly string[];
  /** BS months, Baisakh first. */
  months: readonly string[];
  /** AD months, January first. */
  adMonths: readonly string[];
};

/**
 * The chart's points for a period: today by hour, this week by day (Sunday
 * first), this month by day of the person's month (BS or AD), this fiscal year by BS
 * month (Shrawan first, whatever the calendar), all time by month in the
 * person's calendar from the first sale (by fiscal year past two years).
 */
export function trendPoints(period: Period, rows: readonly TrendRow[], todayAd: string, nowIso: string, cal: Cal, names: TrendNames): TrendPoint[] {
  const today = parseDay(todayAd);
  if (!today) return [];
  const withProfit = rows.some((r) => r.profit !== null);
  const point = (label: string, list: readonly TrendRow[], future: boolean): TrendPoint => ({
    label,
    total: future ? null : list.reduce((s, r) => s + r.total, 0),
    profit: future || !withProfit ? null : list.reduce((s, r) => s + (r.profit ?? 0), 0),
  });

  if (period === "today") {
    const hourNow = new Date(Date.parse(nowIso) + NEPAL_MS).getUTCHours();
    return Array.from({ length: 24 }, (_, h) =>
      point(String(h), rows.filter((r) => r.at === `${todayAd}T${String(h).padStart(2, "0")}`), h > hourNow));
  }

  // Days, then grouped.
  const byDay = (day: CalendarDate) => rows.filter((r) => r.at.slice(0, 10) === dayText(day));
  const isFuture = (day: CalendarDate) => dayText(day) > todayAd;

  if (period === "week") {
    const start = parseDay(periodStart("week", todayAd, cal)!.slice(0, 10))!;
    return names.weekdays.map((label, i) => {
      const day = addDays(start, i);
      return point(label, byDay(day), isFuture(day));
    });
  }

  const bsOf = (r: TrendRow) => adToBs(parseDay(r.at.slice(0, 10))!);
  const todayBs = adToBs(today);

  if (period === "month") {
    const startAd = monthStart(today, cal);
    const length = Math.round((Date.parse(dayText(addMonths(startAd, 1, cal))) - Date.parse(dayText(startAd))) / DAY_MS);
    return Array.from({ length }, (_, i) => {
      const day = addDays(startAd, i);
      return point(String(i + 1), byDay(day), isFuture(day));
    });
  }

  const monthKey = (bs: CalendarDate) => bs.year * 12 + bs.month - 1;
  const inMonth = (key: number) => rows.filter((r) => monthKey(bsOf(r)) === key);
  const nowKey = monthKey(todayBs);

  if (period === "year") {
    const startYear = fiscalYearOf(todayBs).startYear;
    return Array.from({ length: 12 }, (_, i) => {
      const key = startYear * 12 + 3 + i; // Shrawan = month 4
      return point(names.months[key % 12], inMonth(key), key > nowKey);
    });
  }

  // All time.
  if (rows.length === 0) return [];
  if (cal === "ad") {
    const adKey = (day: CalendarDate) => day.year * 12 + day.month - 1;
    const adOf = (r: TrendRow) => parseDay(r.at.slice(0, 10))!;
    const firstAd = Math.min(...rows.map((r) => adKey(adOf(r))));
    const nowAd = adKey(today);
    if (nowAd - firstAd + 1 <= 24) {
      return Array.from({ length: nowAd - firstAd + 1 }, (_, i) => {
        const key = firstAd + i;
        return point(`${names.adMonths[key % 12]} ${Math.floor(key / 12)}`, rows.filter((r) => adKey(adOf(r)) === key), false);
      });
    }
  } else {
    const firstKey = Math.min(...rows.map((r) => monthKey(bsOf(r))));
    if (nowKey - firstKey + 1 <= 24) {
      return Array.from({ length: nowKey - firstKey + 1 }, (_, i) => {
        const key = firstKey + i;
        return point(`${names.months[key % 12]} ${Math.floor(key / 12)}`, inMonth(key), false);
      });
    }
  }
  const fyOf = (r: TrendRow) => fiscalYearOf(bsOf(r)).startYear;
  const firstFy = Math.min(...rows.map(fyOf));
  const nowFy = fiscalYearOf(todayBs).startYear;
  return Array.from({ length: nowFy - firstFy + 1 }, (_, i) => {
    const fy = firstFy + i;
    return point(`${fy}/${String((fy + 1) % 100).padStart(2, "0")}`, rows.filter((r) => fyOf(r) === fy), false);
  });
}

export type Slice = { id: string | null; name: string | null; amount: number; pct: number };

/** The donut: the `max` biggest categories, then the rest added up as Others (id and name null). */
export function donutSlices(categories: readonly { id: string | null; name: string | null; amount: number }[], max: number): Slice[] {
  const list = categories.filter((c) => c.amount > 0).toSorted((a, b) => b.amount - a.amount);
  const whole = list.reduce((s, c) => s + c.amount, 0);
  const kept = list.length > max + 1 ? list.slice(0, max) : list;
  const rest = list.slice(kept.length).reduce((s, c) => s + c.amount, 0);
  const slices: Slice[] = kept.map((c) => ({ id: c.id, name: c.name, amount: c.amount, pct: shareOf(c.amount, whole) }));
  if (rest > 0) slices.push({ id: null, name: null, amount: rest, pct: shareOf(rest, whole) });
  return slices;
}

/**
 * Money received by way, in the shops' order, with each one's share. Cheque
 * shows only when there is some. Money given back can leave a way below 0: it
 * gets no width, and the rest share the money that came in.
 */
export function methodShares(methods: Partial<Record<ShopMethod, number>>): { method: ShopMethod; amount: number; pct: number }[] {
  const ways = SHOP_METHODS.filter((m) => m !== "cheque" || (methods.cheque ?? 0) !== 0);
  const whole = ways.reduce((s, m) => s + Math.max(0, methods[m] ?? 0), 0);
  return ways.map((m) => ({ method: m, amount: methods[m] ?? 0, pct: shareOf(Math.max(0, methods[m] ?? 0), whole) }));
}

/** A chart axis amount, short: "0", "500", "5K", "2.5L", "1.2Cr" (from paisa). */
export function axisRs(paisa: number): string {
  const rs = Math.round(paisa / 100);
  const short = (v: number) => String(Math.round(v * 10) / 10);
  if (rs >= 1_00_00_000) return `${short(rs / 1_00_00_000)}Cr`;
  if (rs >= 1_00_000) return `${short(rs / 1_00_000)}L`;
  if (rs >= 1000) return `${short(rs / 1000)}K`;
  return String(rs);
}

/** A round top for a chart's scale: 4 equal, round steps (paisa, at least Rs 100). */
export function niceTop(value: number): number {
  const step = Math.max(value, 10000) / 4;
  const power = 10 ** Math.floor(Math.log10(step));
  return [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((m) => m * power >= step)! * power * 4;
}

type PlaceTotal = { id: string; name: string; total: number };

/** Branch Performance: every selling place, and any switched-off one with sales, so the rows add up to the total. */
export function branchRows(selling: readonly { id: string; name: string }[], now: readonly PlaceTotal[], before: readonly PlaceTotal[]): (PlaceTotal & { growth: number | null })[] {
  const off = now.filter((s) => !selling.some((p) => p.id === s.id));
  return [...selling, ...off]
    .map(({ id, name }) => {
      const total = now.find((s) => s.id === id)?.total ?? 0;
      const was = before.find((s) => s.id === id)?.total;
      return { id, name, total, growth: was === undefined ? null : changePct(total, was) };
    })
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
}

/** Must a list of bills name each one's place? With several places, or when one is from a switched-off place. */
export function namesPlaces(places: readonly { name: string }[], sales: readonly { placeName: string }[]): boolean {
  return places.length > 1 || sales.some((s) => s.placeName !== places[0]?.name);
}

// ---------------------------------------------------------------- Bar charts (D1)

const nepalDayOf = (iso: string) => dayText(parseDay(new Date(Date.parse(iso) + NEPAL_MS).toISOString().slice(0, 10))!);

/** The last `n` days up to today (Nepal), each with the sum of the rows made on it. Rows: an ISO time and paisa. */
export function lastDays(todayAd: string, n: number, rows: readonly { at: string; value: number }[]): { day: CalendarDate; value: number }[] {
  const today = parseDay(todayAd);
  if (!today) return [];
  return Array.from({ length: n }, (_, i) => {
    const day = addDays(today, i - n + 1);
    const key = dayText(day);
    return { day, value: rows.filter((r) => nepalDayOf(r.at) === key).reduce((s, r) => s + r.value, 0) };
  });
}

/** The last `n` months (BS or AD) up to this one, each with its first AD day and the sum of the rows made in it. */
export function lastMonths(todayAd: string, n: number, cal: Cal, rows: readonly { at: string; value: number }[]): { start: CalendarDate; value: number }[] {
  const today = parseDay(todayAd);
  if (!today) return [];
  const first = monthStart(today, cal);
  return Array.from({ length: n }, (_, i) => {
    const start = addMonths(first, i - n + 1, cal);
    const from = dayText(start);
    const to = dayText(addMonths(start, 1, cal));
    return { start, value: rows.filter((r) => { const d = nepalDayOf(r.at); return d >= from && d < to; }).reduce((s, r) => s + r.value, 0) };
  });
}
