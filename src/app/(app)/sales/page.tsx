import { Banknote, ChartColumn, HandCoins, ReceiptText, Store, TrendingUp, Wallet } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { NumberCard } from "@/components/number-card";
import { PlacePicker } from "@/components/place-picker";
import { getCurrentUser } from "@/lib/auth";
import { nepalToday } from "@/lib/batches";
import { changePct, donutSlices, methodShares, namesPlaces, previousRange, trendPoints } from "@/lib/dashboard-rules";
import { moneyCard } from "@/lib/format";
import { fill, messagesFor } from "@/lib/i18n";
import { getDates } from "@/lib/i18n-server";
import { can } from "@/lib/permissions";
import { loadPeopleNames } from "@/lib/purchases";
import { PERIODS, periodStart, type Period } from "@/lib/receipt-rules";
import { loadSales, loadSalesSummary } from "@/lib/sales";
import { loadBalances } from "@/lib/shop-bills";
import { canSeeShopMoney } from "@/lib/shops";
import { loadPlaces } from "@/lib/stock";
import { CategoryDonut, PaymentMethods, RecentSales, SalesBars, SalesChart, TopProducts } from "./dashboard-ui";
import { Title } from "@/components/visual";

// The Sales Dashboard (T24, "My sales"), copying project/SalesDashboard.dc.html
// (developer's answers, 2026-12-10): it is the Sales page, the bills moved to
// /sales/bills ("View All"). A seller with "See own sales" sees their own
// sales; "See everyone's sales" and Super Admin see everyone's, side by side
// in "Sales by Person", and can open one person (`?person=`). Cancelled sales
// are left out of every total. Profit is Prem Sir's only (the database gives
// it to no one else); everyone else gets the average bill in that card.
// T38 (drawing "7 · Sold and received"): sold and received are two cards,
// then Shops owe us (today, with the late part) for those who may see shops'
// money, or the Bills card for everyone else. Payment Methods is money
// received, so it adds up to Received.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export default function SalesDashboardPage({ searchParams }: PageProps<"/sales">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <DashboardContent searchParams={searchParams} />
    </Suspense>
  );
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

async function DashboardContent({ searchParams }: Pick<PageProps<"/sales">, "searchParams">) {
  const [me, dates, params, viewOwn, viewAll, canSell, canCancel, canSellShops, seesShopMoney] = await Promise.all([
    getCurrentUser(), getDates(), searchParams, can("sales.view_own"), can("sales.view_all"), can("sales.create"), can("sales.cancel"), can("shops.sell"), canSeeShopMoney(),
  ]);
  const messages = messagesFor(dates.lang);
  const text = messages.salesDashboard;
  const isAdmin = me.role === "super_admin";
  const seesAll = isAdmin || viewAll;

  if (!seesAll && !viewOwn) {
    // Sellers without the dashboard still have their bills.
    if (canSell || canCancel) redirect("/sales/bills");
    return (
      <>
        <Title path="/sales" className="mt-2 mb-4 text-title">{text.title}</Title>
        <section className="rounded-card bg-surface p-6 shadow-card"><p className="text-body text-text-muted">{text.noAccess}</p></section>
      </>
    );
  }

  const asked = one(params.period);
  const period: Period = PERIODS.includes(asked as Period) ? (asked as Period) : "month";
  const places = (await loadPlaces()).filter((p) => p.sellingOn || p.kind !== "warehouse");
  const place = places.find((p) => p.id === one(params.place)) ?? null;
  const askedPerson = one(params.person);
  const person = seesAll ? (askedPerson && UUID.test(askedPerson) ? askedPerson : null) : me.id;

  const today = await nepalToday();
  const now = new Date().toISOString();
  const from = periodStart(period, today, dates.cal);
  const before = previousRange(period, today, now, dates.cal);
  const where = { person, place: place?.id ?? null };
  const [summary, previous, recent, balances] = await Promise.all([
    loadSalesSummary({ from, ...where, bucket: period === "today" ? "hour" : "day" }),
    before ? loadSalesSummary({ from: before.from, to: before.to, ...where }) : null,
    loadSales(from, place?.id ?? null, { person, limit: 5 }),
    seesShopMoney ? loadBalances() : null,
  ]);
  const owed = balances ? [...balances.values()].reduce((sum, b) => ({ owes: sum.owes + b.owes, late: sum.late + b.late }), { owes: 0, late: 0 }) : null;
  const everyone = summary.people ?? [];
  const missing = person && !everyone.some((p) => p.id === person) ? [person] : [];
  const extraNames = await loadPeopleNames(missing);
  const personName = (id: string | null) =>
    everyone.find((p) => p.id === id)?.name ?? (id ? extraNames.get(id) : null) ?? text.unknownPerson;

  const href = (over: { period?: Period; place?: string | null; person?: string | null }, base = "/sales") => {
    const q = new URLSearchParams();
    const p = over.period ?? period;
    const pl = over.place === undefined ? (place?.id ?? null) : over.place;
    const pe = over.person === undefined ? (seesAll ? person : null) : over.person;
    if (p !== (base === "/sales" ? "month" : "today")) q.set("period", p);
    if (pl) q.set("place", pl);
    if (pe) q.set("person", pe);
    const s = q.toString();
    return s ? `${base}?${s}` : base;
  };
  const billsHref = href({}, "/sales/bills");

  // The cards: the change from the period before, up to the same point.
  const vs = period === "all" ? null : text.vs[period];
  const note = (nowValue: number, beforeValue: number | undefined) => {
    if (!vs || beforeValue === undefined) return undefined;
    const pct = changePct(nowValue, beforeValue);
    return pct === null ? undefined : `${pct >= 0 ? "↑" : "↓"} ${Math.abs(pct)}% ${vs}`;
  };
  const average = summary.bills ? Math.round(summary.total / summary.bills) : 0;
  const previousAverage = previous?.bills ? Math.round(previous.total / previous.bills) : undefined;

  const periodName = messages.sales.periods[period];
  const points = trendPoints(period, summary.trend, today, now, dates.cal, { weekdays: text.weekdays, months: text.monthsShort, adMonths: text.monthsShortAd });
  const byPerson = seesAll && person === null;
  const bars = byPerson
    ? everyone.map((p) => ({ key: p.id ?? "none", name: p.name ?? text.unknownPerson, total: p.total, href: p.id ? href({ person: p.id }) : undefined }))
    : summary.places.map((p) => ({ key: p.id, name: p.name, total: p.total }));

  const subtitle = !seesAll ? text.subtitleOwn : person ? fill(text.subtitlePerson, { name: personName(person) }) : text.subtitleAll;
  const peopleOptions = [
    { id: "all", name: text.everyone, href: href({ person: null }) },
    ...[...everyone.filter((p) => p.id).map((p) => ({ id: p.id!, name: p.name ?? text.unknownPerson })), ...missing.map((id) => ({ id, name: personName(id) }))]
      .map((p) => ({ id: p.id, name: p.id === me.id ? fill(text.you, { name: p.name }) : p.name, href: href({ person: p.id }) })),
  ];

  return (
    <>
      <div className="mt-2 mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3.5">
          <span aria-hidden="true" className="flex size-13.5 shrink-0 items-center justify-center rounded-card bg-green-tint text-green max-sm:hidden">
            <ChartColumn size={30} strokeWidth={2.4} />
          </span>
          <div>
            <Title className="text-title">{text.title}</Title>
            <p className="text-body-sm text-text-muted">{subtitle}</p>
          </div>
        </div>
        <div className="flex w-full flex-wrap items-center gap-3 sm:w-auto">
          <PlacePicker
            icon="period"
            label={text.period}
            value={period}
            places={PERIODS.map((p) => ({ id: p, name: messages.sales.periods[p], href: href({ period: p }) }))}
          />
          {places.length > 1 && (
            <PlacePicker
              label={messages.sales.place}
              value={place?.id ?? "all"}
              places={[{ id: "all", name: messages.sales.allPlaces, href: href({ place: null }) }, ...places.map((p) => ({ id: p.id, name: p.name, href: href({ place: p.id }) }))]}
            />
          )}
          {seesAll && <PlacePicker icon="person" label={text.person} value={person ?? "all"} places={peopleOptions} />}
          <Link href={billsHref} className="inline-flex h-11 items-center justify-center gap-2 rounded-control bg-green px-4 text-body font-semibold whitespace-nowrap text-white hover:bg-green-hover max-sm:w-full">
            <ReceiptText size={20} strokeWidth={1.9} aria-hidden="true" />
            {text.bills}
          </Link>
          {canSellShops && (
            <Link href="/sales/shop/new" className="inline-flex h-11 items-center justify-center gap-2 rounded-control bg-tangerine px-4 text-body font-semibold whitespace-nowrap text-charcoal hover:brightness-95 max-sm:w-full">
              <Store size={20} strokeWidth={1.9} aria-hidden="true" />
              {text.sellToShop}
            </Link>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:gap-3.5 xl:grid-cols-4">
        <NumberCard icon={Banknote} label={text.cardTotal} value={moneyCard(summary.total)} note={note(summary.total, previous?.total) ?? text.totalNote} tone="green" href={billsHref} />
        <NumberCard icon={HandCoins} label={text.cardReceived} value={moneyCard(summary.received)} note={note(summary.received, previous?.received) ?? text.receivedNote} tone="blue"
          part={summary.total > 0 ? { pct: (summary.received / summary.total) * 100, tone: "blue" } : undefined} />
        {owed ? (
          <NumberCard icon={Wallet} label={text.cardOwed} value={moneyCard(owed.owes)} href="/branches?show=owing"
            note={owed.late > 0 ? fill(text.owedLate, { amount: moneyCard(owed.late) }) : text.owedNote} tone="sand"
            part={owed.owes > 0 && owed.late > 0 ? { pct: (owed.late / owed.owes) * 100, tone: "red" } : undefined} />
        ) : (
          <NumberCard icon={ReceiptText} label={text.cardBills} value={summary.bills.toLocaleString("en-IN")} note={note(summary.bills, previous?.bills)} tone="sand" href={billsHref} />
        )}
        {summary.profit !== null ? (
          <NumberCard
            icon={TrendingUp}
            label={text.cardProfit}
            value={moneyCard(summary.profit)}
            note={summary.noCost ? fill(text.noCostNote, { count: summary.noCost }) : (note(summary.profit, previous?.profit ?? undefined) ?? text.profitNote)}
            tone="sage"
          />
        ) : (
          <NumberCard icon={TrendingUp} label={text.cardAverage} value={summary.bills ? moneyCard(average) : "—"} note={note(average, previousAverage)} tone="sage" />
        )}
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3.5 md:grid-cols-2 2xl:grid-cols-[580fr_412fr_345fr]">
        <SalesChart points={points} title={text.overview} label={fill(text.chartLabel, { period: periodName })} text={text} />
        <CategoryDonut slices={donutSlices(summary.categories, 6)} total={summary.total} text={text} />
        <TopProducts items={summary.top} linesTotal={summary.linesTotal} oneSize={messages.sales.oneSize} text={text} />
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3.5 md:grid-cols-2 2xl:grid-cols-[475fr_517fr_337fr]">
        <SalesBars bars={bars} byPerson={byPerson} text={text} />
        <RecentSales
          sales={recent}
          cancelled={summary.cancelled}
          showPlace={!place && namesPlaces(places, recent)}
          link={{ href: billsHref, label: text.viewAll }}
          dates={dates}
          text={text}
          saleText={messages.sales}
          methods={messages.pos.methods}
          stateText={messages.shopMoney}
        />
        <PaymentMethods shares={methodShares(summary.methods)} received={summary.received} methods={messages.pos.methods} text={text} />
      </div>
    </>
  );
}
