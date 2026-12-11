import { Banknote, Boxes, LayoutDashboard, ReceiptText, TrendingUp, UsersRound } from "lucide-react";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { NumberCard } from "@/components/number-card";
import { PlacePicker } from "@/components/place-picker";
import { getCurrentUser } from "@/lib/auth";
import { loadExpiryList, nepalToday } from "@/lib/batches";
import { canApproveCounts, loadCounts } from "@/lib/counts";
import { loadProductProfit } from "@/lib/dashboard";
import { changePct, methodShares, previousRange, trendPoints } from "@/lib/dashboard-rules";
import { alertOrder, expiryState, parseDay } from "@/lib/expiry";
import { moneyCard } from "@/lib/format";
import { fill, messagesFor } from "@/lib/i18n";
import { getDates } from "@/lib/i18n-server";
import { can } from "@/lib/permissions";
import { canPurchase, loadPurchaseSummary, purchasesOn } from "@/lib/purchases";
import { PERIODS, pctLabel, periodStart, type Period } from "@/lib/receipt-rules";
import { loadSales, loadSalesSummary } from "@/lib/sales";
import { loadPlaces, loadStockSummary } from "@/lib/stock";
import { stockAlertOrder, stockValue } from "@/lib/stock-rules";
import { canApproveWriteOffs, loadWriteOffs } from "@/lib/write-offs";
import { BoxRow, ExpiringList, PlacesTable, ProfitTable, StockAlerts, TopTiles, WAITING_ICONS, WaitingBox, type WaitingItem } from "./dashboard-ui";
import { PaymentMethods, RecentSales, SalesChart } from "./sales/dashboard-ui";

// The Super Admin dashboard (T20), copying project/Main.dc.html box by box.
// Developer's answers, 2026-12-11:
//   * Prem Sir sees all of it. Staff see only the boxes their permissions
//     allow (sales with "See everyone's sales" or their own with "See own
//     sales", stock with "See stock", expiry with "See expiry alerts"), never
//     cost, profit or stock value.
//   * Today by default, with the Sales Dashboard's period picker.
//   * Stock value at cost and at selling price, for the place picked.
//   * "Top Products by Profit" (Rs and % on cost) and overall profit in a card.
//   * Low stock and expiring: 5 rows each with "View All"; one "Needs Your OK" box.
// Customers and more branches come in Phase 2 and say so in place.

const ROWS = 5;

export default function DashboardPage({ searchParams }: PageProps<"/">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <DashboardContent searchParams={searchParams} />
    </Suspense>
  );
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

async function DashboardContent({ searchParams }: Pick<PageProps<"/">, "searchParams">) {
  const [me, dates, params, seesAllSales, viewOwn, seeExpiry, approveWriteOffs, approveCounts, buys, suppliersOn] = await Promise.all([
    getCurrentUser(), getDates(), searchParams, can("sales.view_all"), can("sales.view_own"), can("expiry.view"),
    canApproveWriteOffs(), canApproveCounts(), canPurchase(), purchasesOn(),
  ]);
  const messages = messagesFor(dates.lang);
  const text = messages.dashboard;
  const salesText = messages.salesDashboard;
  const isAdmin = me.role === "super_admin";
  // Whose sales: everyone's, their own, or none.
  const salesOf: "all" | "own" | null = isAdmin || seesAllSales ? "all" : viewOwn ? "own" : null;
  const person = salesOf === "own" ? me.id : null;

  const asked = one(params.period);
  const period: Period = PERIODS.includes(asked as Period) ? (asked as Period) : "today";
  const places = await loadPlaces();
  const place = places.find((p) => p.id === one(params.place)) ?? null;
  const sellingPlaces = places.filter((p) => p.sellingOn || p.kind !== "warehouse");

  const today = await nepalToday();
  const now = new Date().toISOString();
  const from = periodStart(period, today, dates.cal);
  const before = previousRange(period, today, now, dates.cal);
  const where = { person, place: place?.id ?? null };

  const [summary, previous, recent, profit, stock, expiry, writeOffs, counts, purchases] = await Promise.all([
    salesOf ? loadSalesSummary({ from, ...where, bucket: period === "today" ? "hour" : "day" }) : null,
    salesOf && before ? loadSalesSummary({ from: before.from, to: before.to, ...where }) : null,
    salesOf ? loadSales(from, place?.id ?? null, { person, limit: ROWS }) : [],
    isAdmin ? loadProductProfit({ from, place: place?.id ?? null }) : null,
    loadStockSummary(place?.id ?? "all"),
    seeExpiry ? loadExpiryList() : null,
    approveWriteOffs ? loadWriteOffs() : null,
    approveCounts ? loadCounts() : null,
    suppliersOn && buys ? loadPurchaseSummary(dates.cal) : null,
  ]);

  const href = (over: { period?: Period; place?: string | null }) => {
    const q = new URLSearchParams();
    const p = over.period ?? period;
    const pl = over.place === undefined ? (place?.id ?? null) : over.place;
    if (p !== "today") q.set("period", p);
    if (pl) q.set("place", pl);
    const s = q.toString();
    return s ? `/?${s}` : "/";
  };

  // ------------------------------------------------ number cards
  const vs = period === "all" ? null : salesText.vs[period];
  const note = (nowValue: number, beforeValue: number | undefined | null) => {
    if (!vs || beforeValue === undefined || beforeValue === null) return undefined;
    const pct = changePct(nowValue, beforeValue);
    return pct === null ? undefined : `${pct >= 0 ? "↑" : "↓"} ${Math.abs(pct)}% ${vs}`;
  };
  // Each card opens its page, keeping the period and place picked here.
  const placeQ = place ? `place=${place.id}` : "";
  const withQ = (base: string, ...parts: string[]) => {
    const q = parts.filter(Boolean).join("&");
    return q ? `${base}?${q}` : base;
  };
  // The Sales Dashboard opens on "This month": say the period unless it is that.
  const salesHref = withQ("/sales", period === "month" ? "" : `period=${period}`, placeQ);
  const billsHref = withQ("/sales/bills", period === "today" ? "" : `period=${period}`, placeQ);
  const stockHref = withQ("/inventory/stock", placeQ);
  const atPrice = stock && isAdmin ? stockValue(stock.sizes.map((s) => ({ onHand: s.onHand, unitPaisa: s.price }))).paisa : null;

  // ------------------------------------------------ boxes
  const periodName = messages.sales.periods[period];
  const points = summary ? trendPoints(period, summary.trend, today, now, dates.cal, { weekdays: salesText.weekdays, months: salesText.monthsShort, adMonths: salesText.monthsShortAd }) : [];
  const placeRows = summary
    ? sellingPlaces
      .filter((p) => !place || p.id === place.id)
      .map((p) => {
        const total = summary.places.find((s) => s.id === p.id)?.total ?? 0;
        const was = previous?.places.find((s) => s.id === p.id)?.total;
        return { id: p.id, name: p.name, total, growth: was === undefined ? null : changePct(total, was) };
      })
      .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name))
    : [];

  const stockPlace = place ? `&place=${place.id}` : "";
  const stockRows = stock
    ? [...stock.out, ...stock.low]
      .map((s) => ({ ...s, name: `${s.productName} · ${s.size ?? messages.sales.oneSize}` }))
      .sort(stockAlertOrder)
      .slice(0, ROWS)
      .map((s) => ({ variantId: s.variantId, productId: s.productId, name: s.name, photoUrl: s.photoUrl, onHand: s.onHand, state: s.state as "low" | "out" }))
    : null;

  const todayDay = parseDay(today)!;
  const expiringRows = expiry
    ? expiry
      .map((r) => ({ ...r, ...expiryState(parseDay(r.expiresOn)!, todayDay, r.warnDays) }))
      .filter((r) => r.state !== "ok")
      .sort(alertOrder)
      .slice(0, ROWS)
      .map((r) => ({
        id: r.id, productId: r.productId, name: `${r.productName} · ${r.size ?? messages.sales.oneSize}`,
        batchNo: r.batchNo, photoUrl: r.photoUrl, state: r.state, daysLeft: r.daysLeft,
      }))
    : null;

  const waiting: WaitingItem[] = [
    ...(writeOffs ? [{ key: "writeOffs", icon: WAITING_ICONS.writeOffs, label: text.waitingWriteOffs, value: String(writeOffs.filter((w) => w.status === "pending").length), href: "/inventory/write-offs" }] : []),
    ...(counts ? [{ key: "counts", icon: WAITING_ICONS.counts, label: text.waitingCounts, value: String(counts.filter((c) => c.status === "waiting").length), href: "/inventory/counts" }] : []),
    ...(purchases ? [{ key: "toPay", icon: WAITING_ICONS.toPay, label: text.toPay, value: moneyCard(purchases.toPay), href: "/suppliers" }] : []),
  ];

  const viewAll = (h: string) => ({ href: h, label: text.viewAll });
  const salesLink = viewAll(salesOf === "all" ? `/sales${period === "month" ? "" : `?period=${period}`}` : "/sales");
  const nothing = !summary && !stock && !expiringRows && waiting.length === 0;

  return (
    <>
      <div className="mt-2 mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3.5">
          <span aria-hidden="true" className="flex size-13.5 shrink-0 items-center justify-center rounded-card bg-green-tint text-green max-sm:hidden">
            <LayoutDashboard size={30} strokeWidth={2.2} />
          </span>
          <div>
            <h1 className="text-title">{fill(text.welcome, { name: me.name.split(" ")[0] })}</h1>
            <p className="text-body-sm text-text-muted">{isAdmin ? text.subtitleAdmin : text.subtitleStaff}</p>
          </div>
        </div>
        <div className="flex w-full flex-wrap items-center gap-3 sm:w-auto">
          {summary && (
            <PlacePicker
              icon="period"
              label={salesText.period}
              value={period}
              places={PERIODS.map((p) => ({ id: p, name: messages.sales.periods[p], href: href({ period: p }) }))}
            />
          )}
          {places.length > 1 && (summary || stock) && (
            <PlacePicker
              label={text.place}
              value={place?.id ?? "all"}
              places={[{ id: "all", name: text.allPlaces, href: href({ place: null }) }, ...places.map((p) => ({ id: p.id, name: p.name, href: href({ place: p.id }) }))]}
            />
          )}
        </div>
      </div>

      {nothing ? (
        <section className="rounded-card bg-surface p-6 shadow-card"><p className="text-body text-text-muted">{text.nothingToShow}</p></section>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:gap-3.5 xl:grid-cols-4">
            {summary && (
              <NumberCard icon={Banknote} label={text.cardSales} value={moneyCard(summary.total)} note={note(summary.total, previous?.total)} tone="green" href={salesHref} />
            )}
            {stock && (isAdmin ? (
              <NumberCard icon={Boxes} label={text.cardStockValue} value={moneyCard(stock.value)}
                note={atPrice !== null ? fill(text.stockAtPrice, { amount: moneyCard(atPrice) }) : text.stockAtCost} tone="blue" href={stockHref} />
            ) : (
              <NumberCard icon={Boxes} label={text.cardStock} value={stock.sizes.reduce((n, s) => n + Math.max(s.onHand, 0), 0).toLocaleString("en-IN")}
                note={fill(text.stockNote, { low: stock.low.length, out: stock.out.length })} tone="blue" href={stockHref} />
            ))}
            <NumberCard icon={UsersRound} label={text.cardCustomers} value="—" note={messages.page.comingPhase2} tone="sand" href="/customers" />
            {profit ? (
              <NumberCard icon={TrendingUp} label={text.cardProfit} value={moneyCard(profit.profit)}
                note={profit.pct !== null ? fill(text.profitPct, { pct: pctLabel(profit.pct) }) : salesText.profitNote} tone="sage" href={salesHref} />
            ) : summary && (
              <NumberCard icon={ReceiptText} label={text.cardBills} value={summary.bills.toLocaleString("en-IN")} note={note(summary.bills, previous?.bills)} tone="sage" href={billsHref} />
            )}
          </div>

          {/* Row 2: the mockup's banner + Branch Performance. */}
          <BoxRow
            full={2}
            className="xl:grid-cols-[868fr_480fr]"
            boxes={[
              summary && (profit
                ? <ProfitTable items={profit.top} noCost={profit.noCost} text={text} />
                : <PaymentMethods shares={methodShares(summary.methods)} methods={messages.pos.methods} text={salesText} />),
              summary && <PlacesTable rows={placeRows} period={periodName} link={salesLink} comingText={text.morePlaces} text={text} />,
            ]}
          />

          {/* Row 3: Top Selling Products, Sales Overview, Inventory Alerts. */}
          <BoxRow
            full={3}
            className="md:grid-cols-2 md:[&>*:nth-child(3)]:col-span-2 2xl:grid-cols-[565fr_440fr_340fr] 2xl:[&>*:nth-child(3)]:col-span-1"
            boxes={[
              summary && <TopTiles items={summary.top} oneSize={messages.sales.oneSize} link={salesLink} emptyText={salesText.noSales} text={text} />,
              summary && <SalesChart points={points} title={salesText.overview} label={fill(salesText.chartLabel, { period: periodName })} text={salesText} />,
              stockRows && <StockAlerts rows={stockRows} link={viewAll(`/inventory/stock?show=${stock!.out.length ? "out" : "low"}${stockPlace}`)} text={text} />,
            ]}
          />

          {/* Row 4: Expiring Soon, Recent Transactions, Needs Your OK. */}
          <BoxRow
            full={3}
            className="md:grid-cols-2 md:[&>*:nth-child(3)]:col-span-2 2xl:grid-cols-[415fr_585fr_340fr] 2xl:[&>*:nth-child(3)]:col-span-1"
            boxes={[
              expiringRows && <ExpiringList rows={expiringRows} link={viewAll("/inventory/expiry")} text={text} expiryText={messages.expiry} />,
              summary && (
                <RecentSales
                  sales={recent}
                  cancelled={summary.cancelled}
                  showPlace={!place && sellingPlaces.length > 1}
                  link={viewAll("/sales/bills")}
                  dates={dates}
                  text={salesText}
                  saleText={messages.sales}
                  methods={messages.pos.methods}
                />
              ),
              waiting.length > 0 && <WaitingBox items={waiting} text={text} />,
            ]}
          />
        </>
      )}
    </>
  );
}
