import "server-only";
import { myBag } from "./agents";
import { getCurrentUser } from "./auth";
import { canSeeCosts, loadAllCosts } from "./costs";
import { loadProductProfit } from "./dashboard";
import type { Cal, Dates } from "./dates";
import { nepalToday } from "./batches";
import { monthRange } from "./purchase-rules";
import { formatIsoDay } from "./dates";
import { nepalDayRange } from "./audit-rules";
import type { Messages } from "./i18n";
import { can } from "./permissions";
import { canPurchase, loadSuppliers } from "./purchases";
import { lateGroup, totalRow, type Cell, type Column, type Table } from "./report-rules";
import { loadSalesSummary } from "./sales";
import { canSeeShopMoney, loadShops } from "./shops";
import { canSeeStock, loadPlaces, loadStockSizes, type Place } from "./stock";
import { createClient } from "./supabase/server";

/** What each shop owes, split not late / 1–30 / 31–60 / 60+ days late, most owed first (the shop-money switches; the database checks them). */
export async function loadOwedByShop(): Promise<{ id: string; name: string | null; owed: number; groups: [number, number, number, number] }[]> {
  const supabase = await createClient();
  const [{ data, error }, shops] = await Promise.all([supabase.rpc("shop_bill_balances", { p_shop: null }), loadShops()]);
  if (error) throw new Error(`Couldn't read what shops owe: ${error.message}`);
  const byShop = new Map<string, [number, number, number, number]>();
  for (const b of data as { shop_id: string; still_owed_paisa: number | string; late_days: number | null }[]) {
    const owed = Number(b.still_owed_paisa);
    if (owed <= 0) continue;
    const groups = byShop.get(b.shop_id) ?? [0, 0, 0, 0];
    groups[lateGroup(b.late_days)] += owed;
    byShop.set(b.shop_id, groups);
  }
  const name = new Map(shops.map((s) => [s.id, s.name]));
  return [...byShop]
    .map(([id, groups]) => ({ id, name: name.get(id) ?? null, owed: groups[0] + groups[1] + groups[2] + groups[3], groups }))
    .sort((a, b) => b.owed - a.owed);
}

// Reports (2026-12-19-reports-design.md). Every number is read with the
// person's own login, so the database's own checks decide what they may see;
// the checks here only keep a page from asking for what it would be refused.

export const REPORTS = ["sales", "profit", "stock-value", "shops-owe", "suppliers"] as const;
export type ReportKind = (typeof REPORTS)[number];
export const isReport = (v: string): v is ReportKind => (REPORTS as readonly string[]).includes(v);

/** Filters from the address: AD days "YYYY-MM-DD" (broken ones are ignored) and a place id. */
export type ReportFilter = { from: string; to: string; place: string | null };

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The filters from the address; a missing or broken date means this month's first or last day. */
export async function reportFilter(params: URLSearchParams, cal: Cal): Promise<ReportFilter> {
  const month = monthRange(await nepalToday(), cal);
  const day = (key: "from" | "to") => {
    const v = params.get(key) ?? "";
    return DAY.test(v) && !Number.isNaN(Date.parse(v)) ? v : month[key];
  };
  const [from, to] = [day("from"), day("to")].sort();
  return { from, to, place: params.get("place") || null };
}

export type ReportCard = { label: string; value: number; kind: "money" | "count"; note?: string };
export type Report = {
  title: string;
  /** Which filters the page shows. */
  dates: boolean;
  places: Place[] | null;
  cards: ReportCard[];
  tables: Table[];
};

/** May the logged-in person open this report? Agents never (their menu has no Reports). */
export async function mayOpenReport(kind: ReportKind): Promise<boolean> {
  const [me, bag] = await Promise.all([getCurrentUser(), myBag()]);
  if (bag) return false;
  switch (kind) {
    case "sales": return me.role === "super_admin" || (await can("sales.view_all")) || (await can("sales.view_own"));
    case "profit": return canSeeCosts();
    case "stock-value": return (await canSeeCosts()) && (await canSeeStock());
    case "shops-owe": return canSeeShopMoney();
    case "suppliers": return canPurchase();
  }
}

const col = (label: string, kind: Column["kind"] = "text"): Column => ({ label, kind });
function table(title: string, columns: Column[], rows: Cell[][], totalLabel?: string): Table {
  return { title, columns, rows, total: totalLabel && rows.length > 1 ? totalRow(totalLabel, columns, rows) : undefined };
}
const sizeName = (name: string, size: string | null) => (size ? `${name} ${size}` : name);

/** The report, or null if the person may not open it. */
export async function loadReport(kind: ReportKind, filter: ReportFilter, messages: Messages, dates: Dates): Promise<Report | null> {
  if (!(await mayOpenReport(kind))) return null;
  const t = messages.reports;
  const range = nepalDayRange(filter.from, filter.to);
  const from = range.from ?? null;
  const to = range.to ?? null;

  if (kind === "sales") {
    const me = await getCurrentUser();
    const seesAll = me.role === "super_admin" || (await can("sales.view_all"));
    const places = (await loadPlaces()).filter((p) => p.sellingOn || p.kind !== "warehouse");
    const place = places.find((p) => p.id === filter.place)?.id ?? null;
    const s = await loadSalesSummary({ from, to, person: seesAll ? null : me.id, place, bucket: "day" });
    const admin = s.profit !== null;
    const dayCols = [col(t.day), col(t.sales, "money"), ...(admin ? [col(t.profit, "money")] : [])];
    return {
      title: t.salesTitle, dates: true, places,
      cards: [
        { label: t.cardSales, value: s.total, kind: "money" },
        { label: t.cardReceived, value: s.received, kind: "money" },
        { label: t.cardBills, value: s.bills, kind: "count" },
        ...(admin ? [{ label: t.cardProfit, value: s.profit!, kind: "money" as const, note: s.noCost ? t.noCost.replace("{count}", String(s.noCost)) : undefined }] : []),
      ],
      tables: [
        table(t.byDay, dayCols, s.trend.map((d) => [formatIsoDay(d.at, dates), d.total, ...(admin ? [d.profit] : [])]), t.total),
        table(t.byPlace, [col(t.place), col(t.bills, "count"), col(t.sales, "money")], s.places.map((p) => [p.name, p.bills, p.total]), t.total),
        ...(s.people ? [table(t.byPerson, [col(t.person), col(t.bills, "count"), col(t.sales, "money")], s.people.map((p) => [p.name ?? t.unknown, p.bills, p.total]), t.total)] : []),
        table(t.byCategoryLines, [col(t.category), col(t.sales, "money")], s.categories.map((c) => [c.name ?? t.unknown, c.amount]), t.total),
        table(t.byMethod, [col(t.method), col(t.received, "money")],
          Object.entries(s.methods).map(([m, a]) => [messages.pos.methods[m as keyof Messages["pos"]["methods"]] ?? m, a ?? 0]), t.total),
      ],
    };
  }

  if (kind === "profit") {
    const places = (await loadPlaces()).filter((p) => p.sellingOn || p.kind !== "warehouse");
    const place = places.find((p) => p.id === filter.place)?.id ?? null;
    const p = await loadProductProfit({ from, to, place, limit: 50 });
    if (!p) return null;
    return {
      title: t.profitTitle, dates: true, places,
      cards: [
        { label: t.cardSales, value: p.sales, kind: "money" },
        { label: t.cardCost, value: p.cost, kind: "money" },
        { label: t.cardProfit, value: p.profit, kind: "money", note: p.noCost ? t.noCost.replace("{count}", String(p.noCost)) : undefined },
        { label: t.cardCommission, value: p.commission, kind: "money" },
      ],
      tables: [table(t.byProduct,
        [col(t.product), col(t.qty, "count"), col(t.sales, "money"), col(t.cost, "money"), col(t.profit, "money"), col(t.pct, "pct")],
        p.top.map((r) => [r.productName, r.qty, r.sales, r.cost, r.profit, r.pct]), t.total)],
    };
  }

  if (kind === "stock-value") {
    const places = await loadPlaces();
    const place = places.find((p) => p.id === filter.place)?.id ?? "all";
    const [sizes, costs] = await Promise.all([loadStockSizes(place), loadAllCosts()]);
    const held = sizes.filter((s) => s.onHand > 0);
    const rows = held.map((s) => {
      const cost = costs.get(s.variantId) ?? null;
      return [sizeName(s.productName, s.size), s.categoryName, s.onHand, cost, cost === null ? null : cost * s.onHand] as Cell[];
    });
    const byCategory = new Map<string, number>();
    for (const r of rows) byCategory.set(r[1] as string, (byCategory.get(r[1] as string) ?? 0) + ((r[4] as number | null) ?? 0));
    const noCost = rows.filter((r) => r[3] === null).length;
    const value = rows.reduce((sum, r) => sum + ((r[4] as number | null) ?? 0), 0);
    return {
      title: t.stockTitle, dates: false, places,
      cards: [
        { label: t.cardValue, value, kind: "money" },
        { label: t.cardSizes, value: held.length, kind: "count", note: noCost ? t.noCostSizes.replace("{count}", String(noCost)) : undefined },
      ],
      tables: [
        table(t.byCategory, [col(t.category), col(t.value, "money")], [...byCategory].sort((a, b) => b[1] - a[1]), t.total),
        table(t.bySize, [col(t.product), col(t.category), col(t.qty, "count"), col(t.costEach, "money"), col(t.value, "money")], rows, t.total),
      ],
    };
  }

  if (kind === "shops-owe") {
    const rows: Cell[][] = (await loadOwedByShop()).map((s) => [s.name ?? t.unknown, s.owed, ...s.groups]);
    const total = (i: number) => rows.reduce((sum, r) => sum + (r[i] as number), 0);
    return {
      title: t.shopsTitle, dates: false, places: null,
      cards: [
        { label: t.cardOwed, value: total(1), kind: "money" },
        { label: t.late3, value: total(5), kind: "money" },
      ],
      tables: [table(t.byShop,
        [col(t.shop), col(t.owed, "money"), col(t.notLate, "money"), col(t.late1, "money"), col(t.late2, "money"), col(t.late3, "money")], rows, t.total)],
    };
  }

  // suppliers
  const suppliers = (await loadSuppliers()).filter((s) => s.balance !== 0).sort((a, b) => b.balance - a.balance);
  return {
    title: t.suppliersTitle, dates: false, places: null,
    cards: [{ label: t.cardSuppliers, value: suppliers.reduce((sum, s) => sum + Math.max(s.balance, 0), 0), kind: "money" }],
    tables: [table(t.bySupplier, [col(t.supplier), col(t.billed, "money"), col(t.paid, "money"), col(t.owed, "money")],
      suppliers.map((s) => [s.name, s.billed, s.paid, s.balance]), t.total)],
  };
}
