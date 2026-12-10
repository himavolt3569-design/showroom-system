// Rules of the price list (T19): discounts, deal texts, filters in the address,
// grouping, the cards and the Excel rows. Plain functions with no server or
// database imports. Money is paisa, except in the Excel rows (rupees).

import { formatAd } from "./expiry";
import { formatRs } from "./format";
import { adToBs, formatBs, nepalDate, type CalendarDate } from "./nepali-date";
import type { QtyPrice, Unit } from "./product-rules";

export type PriceRow = {
  variantId: string;
  variantCode: string;
  size: string | null;
  unit: Unit;
  packSize: number;
  mrp: number;
  price: number;
  qtyPrices: QtyPrice[];
  productId: string;
  productCode: string;
  productName: string;
  photoUrl: string | null;
  categoryId: string;
  categoryName: string;
  brandId: string | null;
  brandName: string | null;
};

/** The discount from MRP to selling price: paisa and percent (one decimal). Null when there is none. */
export function discountOf(mrp: number, price: number): { paisa: number; pct: number } | null {
  const paisa = mrp - price;
  if (paisa <= 0 || mrp <= 0) return null;
  return { paisa, pct: Math.round((paisa / mrp) * 1000) / 10 };
}

/** "2 for Rs 280" for each set price, smallest quantity first. */
export function dealTexts(qtyPrices: readonly QtyPrice[], words: { for: string }): string[] {
  return [...qtyPrices]
    .sort((a, b) => a.qty - b.qty)
    .map((d) => `${d.qty} ${words.for} ${formatRs(d.price / 100)}`);
}

export type PriceFilters = { category: string | null; brand: string | null; q: string };

type Params = Record<string, string | string[] | undefined>;

const ID = /^[0-9a-f-]{36}$/i;
const MAX_Q = 60;

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function id(value: string | string[] | undefined): string | null {
  const text = first(value);
  return text && ID.test(text) ? text.toLowerCase() : null;
}

/** Reads the filters from the address. Anything odd is ignored, never an error. */
export function readPriceFilters(params: Params): PriceFilters {
  return {
    category: id(params.category),
    brand: id(params.brand),
    q: (first(params.q) ?? "").trim().slice(0, MAX_Q),
  };
}

/**
 * The link for the current filters with some changed; empty filters are left
 * out. Anything else the path already asks for (the public page's ?lang=ne)
 * is kept.
 */
export function priceFiltersHref(current: PriceFilters, change: Partial<PriceFilters>, path: string): string {
  const next = { ...current, ...change };
  const [base, kept = ""] = path.split("?", 2);
  const query = new URLSearchParams(kept);
  for (const key of ["category", "brand", "q"]) query.delete(key);
  if (next.category) query.set("category", next.category);
  if (next.brand) query.set("brand", next.brand);
  if (next.q) query.set("q", next.q);
  const text = query.toString();
  return text ? `${base}?${text}` : base;
}

export function filterPriceRows(rows: readonly PriceRow[], f: PriceFilters): PriceRow[] {
  const q = f.q.trim().toLowerCase();
  return rows.filter(
    (r) =>
      (!f.category || r.categoryId === f.category) &&
      (!f.brand || r.brandId === f.brand) &&
      (!q ||
        [r.productName, r.productCode, r.size, r.variantCode, r.brandName].some((t) => t?.toLowerCase().includes(q))),
  );
}

/** Groups neighbouring rows of one category, keeping the order given. */
export function groupByCategory(rows: readonly PriceRow[]): { categoryId: string; categoryName: string; rows: PriceRow[] }[] {
  const groups: { categoryId: string; categoryName: string; rows: PriceRow[] }[] = [];
  for (const r of rows) {
    const last = groups[groups.length - 1];
    if (last && last.categoryId === r.categoryId) last.rows.push(r);
    else groups.push({ categoryId: r.categoryId, categoryName: r.categoryName, rows: [r] });
  }
  return groups;
}

export function priceCards(rows: readonly PriceRow[]): { items: number; categories: number; discounted: number; withDeals: number } {
  return {
    items: rows.length,
    categories: new Set(rows.map((r) => r.categoryId)).size,
    discounted: rows.filter((r) => discountOf(r.mrp, r.price)).length,
    withDeals: rows.filter((r) => r.qtyPrices.length > 0).length,
  };
}

const TOKEN = /^[0-9a-f]{64}$/;

/** The public link's token: 64 small hex letters. Anything else is turned away before the database. */
export function isPriceToken(token: string): boolean {
  return TOKEN.test(token);
}

const PUBLIC_PAGE = /^\/p\/price-list\/([^/]+)$/;

/**
 * The request header the proxy puts the visitor's ?lang in when it rewrites a
 * dead link to the "not available" page: that page answers 404, so Next takes
 * its <title> from the layouts and its words from not-found.tsx, and neither
 * can see the address's ?lang.
 */
export const PRICE_LINK_LANG_HEADER = "x-price-list-lang";

/** The token in a public price list page's address (/p/price-list/<token>), or null for any other address. */
export function priceLinkTokenOf(pathname: string): string | null {
  return PUBLIC_PAGE.exec(pathname)?.[1] ?? null;
}

/** Today in Nepal: the AD and BS dates, and "24 Mangsir 2083 (10 Dec 2026)" for the top of the list. */
export function priceListToday(now: Date, lang: "en" | "ne"): { ad: CalendarDate; bs: CalendarDate; text: string } {
  const ad = nepalDate(now);
  const bs = adToBs(ad);
  return { ad, bs, text: `${formatBs(bs, lang)} (${formatAd(ad, lang)})` };
}

// The cell shape of write-excel-file (v4), declared here so this file stays free of the package.
type Cell = string | number | null | { value: string | number; format?: string; fontWeight?: "bold" };
export type SheetData = Cell[][];

const MONEY = "#,##0.00";

const rupees = (paisa: number): Cell => ({ value: paisa / 100, format: MONEY });

export function excelRows(
  rows: readonly PriceRow[],
  head: { company: string; title: string; date: string; columns: string[]; dealWord: string; oneSize: string },
): SheetData {
  const sheet: SheetData = [
    [{ value: head.company, fontWeight: "bold" }],
    [head.title],
    [head.date],
    [],
    head.columns.map((value) => ({ value, fontWeight: "bold" as const })),
  ];
  for (const r of rows) {
    const d = discountOf(r.mrp, r.price);
    const deals = dealTexts(r.qtyPrices, { for: head.dealWord });
    sheet.push([
      r.categoryName,
      r.productName,
      r.size ?? head.oneSize,
      r.variantCode,
      rupees(r.mrp),
      rupees(r.price),
      d ? rupees(d.paisa) : null,
      d ? { value: d.pct, format: "0.0" } : null,
      deals.length ? deals.join(", ") : null,
    ]);
  }
  return sheet;
}

const pad = (n: number, width: number) => String(n).padStart(width, "0");

/** price-list-<BS yyyy-mm-dd>.xlsx */
export function priceListFileName(bs: CalendarDate, ext: "xlsx"): string {
  return `price-list-${pad(bs.year, 4)}-${pad(bs.month, 2)}-${pad(bs.day, 2)}.${ext}`;
}
