import { Banknote, Calculator, Package, ReceiptText, ShoppingCart } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { NumberCard } from "@/components/number-card";
import { PlacePicker } from "@/components/place-picker";
import { loadAgents, myBag } from "@/lib/agents";
import { getCurrentUser } from "@/lib/auth";
import { nepalToday } from "@/lib/batches";
import { namesPlaces } from "@/lib/dashboard-rules";
import { dayText, parseDay } from "@/lib/expiry";
import { moneyCard } from "@/lib/format";
import { fill, messagesFor } from "@/lib/i18n";
import { getDates } from "@/lib/i18n-server";
import { can } from "@/lib/permissions";
import { formatDay } from "@/lib/dates";
import { PERIODS, periodStart, type Period } from "@/lib/receipt-rules";
import { loadPeopleNames } from "@/lib/purchases";
import { SALES_LIST_MAX, loadSales } from "@/lib/sales";
import { canSeeShopMoney } from "@/lib/shops";
import { loadPlaces } from "@/lib/stock";
import { heroButton } from "../../settings/staff/staff-ui";
import { BackLink } from "../../suppliers/supplier-ui";
import { SaleTable } from "../sale-ui";
import { EmptyState, Title } from "@/components/visual";

// The bills (T23c): every bill from the counter. The developer's answer
// (2026-12-10): in the menu as "Sales" and as a button on the counter. No
// mockup has this page, so it copies the Purchase page: number cards, then a
// white card with the list. Today / this week (from Sunday) / this Nepali
// month / this fiscal year / all, and a place. A seller sees their own sales;
// "Cancel sales", "See everyone's sales" and Super Admin see everyone's (RLS
// decides), and may pick one person (`?person=`). Since T24 it lives at
// /sales/bills, under the Sales Dashboard (the dashboard's "View All").
// `?day=2026-12-15` shows one day's bills (T25: the bell's daily sales summary).
// T38: for people who may see shops' money, a filter All / Counter / Shops
// (`?kind=counter|shop`); shop bills show the shop and their state.
// T47: the office sees each shop bill's agent and may pick one agent's bills,
// or the office's own (`?agent=<id>|none`). An agent gets neither: his list
// is his own bills already.

const KINDS = ["all", "counter", "shop"] as const;
type Kind = (typeof KINDS)[number];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export default function BillsPage({ searchParams }: PageProps<"/sales/bills">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <SalesContent searchParams={searchParams} />
    </Suspense>
  );
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

async function SalesContent({ searchParams }: Pick<PageProps<"/sales/bills">, "searchParams">) {
  const [me, dates, params, canSell, canCancel, viewOwn, viewAll, seesShopMoney, bag] = await Promise.all([
    getCurrentUser(), getDates(), searchParams, can("sales.create"), can("sales.cancel"), can("sales.view_own"), can("sales.view_all"), canSeeShopMoney(), myBag(),
  ]);
  const messages = messagesFor(dates.lang);
  const text = messages.sales;
  const seesAll = canCancel || viewAll || me.role === "super_admin";
  const hasDashboard = viewOwn || viewAll || me.role === "super_admin";

  const header = (
    <div className="mt-2 mb-4 flex flex-wrap items-center justify-between gap-3">
      {hasDashboard && <div className="w-full"><BackLink href="/sales" text={messages.salesDashboard.title} /></div>}
      <div>
        <Title path="/sales/bills" className="text-title">{text.title}</Title>
        <p className="text-body-sm text-text-muted">{seesAll ? text.subtitle : `${text.subtitle} ${text.ownOnly}`}</p>
      </div>
      {canSell && (
        <Link href="/pos" className={heroButton}>
          <ShoppingCart size={20} strokeWidth={2} aria-hidden="true" />
          {text.newSale}
        </Link>
      )}
    </div>
  );
  // An agent opens his own bills from his menu (T48); the database gives him only those.
  if (!canSell && !canCancel && !hasDashboard && !bag) {
    return (
      <>
        {header}
        <section className="rounded-card bg-surface p-6 shadow-card"><p className="text-body text-text-muted">{text.noAccess}</p></section>
      </>
    );
  }

  const asked = one(params.period);
  const period: Period = PERIODS.includes(asked as Period) ? (asked as Period) : "today";
  const places = (await loadPlaces()).filter((p) => p.sellingOn || p.kind !== "warehouse");
  const place = places.find((p) => p.id === one(params.place)) ?? null;
  const askedPerson = one(params.person);
  const person = seesAll && askedPerson && UUID.test(askedPerson) ? askedPerson : null;
  // Own sales only: RLS also lets shops' money people read every shop bill (T33), so ask for theirs.
  const whose = seesAll ? person : me.id;
  const askedKind = one(params.kind);
  const kind: Kind = seesShopMoney && KINDS.includes(askedKind as Kind) ? (askedKind as Kind) : "all";
  const only = kind === "all" ? null : kind;
  const agents = seesShopMoney && !bag ? await loadAgents() : [];
  const askedAgent = one(params.agent);
  const agent = askedAgent === "none" || agents.some((a) => a.id === askedAgent) ? askedAgent! : null;
  const today = await nepalToday();
  // One day (Nepal time), from the bell; not after today.
  const askedDay = one(params.day);
  const dayAd = askedDay ? parseDay(askedDay) : null;
  const day = dayAd && dayText(dayAd) <= today ? dayText(dayAd) : null;
  const nextDay = dayAd ? new Date(Date.UTC(dayAd.year, dayAd.month - 1, dayAd.day + 1)).toISOString().slice(0, 10) : null;
  const [sales, personName] = await Promise.all([
    day ? loadSales(`${day}T00:00:00+05:45`, place?.id ?? null, { person: whose, to: `${nextDay}T00:00:00+05:45`, kind: only, agent })
      : loadSales(periodStart(period, today, dates.cal), place?.id ?? null, { person: whose, kind: only, agent }),
    person ? loadPeopleNames([person]).then((names) => names.get(person) ?? messages.salesDashboard.unknownPerson) : null,
  ]);

  // A period tab leaves the day; the place picker and the kind keep it.
  const href = (p: Period, placeId: string | null, keepDay = false, k: Kind = kind, a: string | null = agent) => {
    const q = new URLSearchParams();
    if (keepDay && day) q.set("day", day);
    else if (p !== "today") q.set("period", p);
    if (placeId) q.set("place", placeId);
    if (person) q.set("person", person);
    if (k !== "all") q.set("kind", k);
    if (a) q.set("agent", a);
    const s = q.toString();
    return s ? `/sales/bills?${s}` : "/sales/bills";
  };

  const kept = sales.filter((s) => !s.cancelled);
  const total = kept.reduce((sum, s) => sum + s.total, 0);
  const pieces = kept.reduce((sum, s) => sum + s.pieces, 0);
  const cancelled = sales.length - kept.length;

  return (
    <>
      {header}
      {personName && <p className="-mt-2 mb-3 text-body-sm font-medium">{fill(messages.salesDashboard.subtitlePerson, { name: personName })}</p>}

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <nav aria-label={text.period} className="flex max-w-full gap-1 overflow-x-auto rounded-control border border-divider bg-surface p-1">
          {PERIODS.map((p) => (
            <Link
              key={p}
              href={href(p, place?.id ?? null)}
              aria-current={p === period && !day ? "page" : undefined}
              className={`rounded-[8px] px-3.5 py-1.5 text-body-sm font-medium whitespace-nowrap ${p === period && !day ? "bg-green text-white" : "text-charcoal hover:bg-green-tint"}`}
            >
              {text.periods[p]}
            </Link>
          ))}
        </nav>
        {seesShopMoney && (
          <nav aria-label={text.kind} className="flex max-w-full gap-1 overflow-x-auto rounded-control border border-divider bg-surface p-1">
            {KINDS.map((k) => (
              <Link
                key={k}
                href={href(period, place?.id ?? null, true, k)}
                aria-current={k === kind ? "page" : undefined}
                className={`rounded-[8px] px-3.5 py-1.5 text-body-sm font-medium whitespace-nowrap ${k === kind ? "bg-green text-white" : "text-charcoal hover:bg-green-tint"}`}
              >
                {text.kinds[k]}
              </Link>
            ))}
          </nav>
        )}
        {agents.length > 0 && (
          <PlacePicker
            places={[
              { id: "all", name: messages.agents.everyAgent, href: href(period, place?.id ?? null, true, kind, null) },
              ...agents.map((a) => ({ id: a.id, name: a.name, href: href(period, place?.id ?? null, true, kind, a.id) })),
              { id: "none", name: messages.agents.noAgentFilter, href: href(period, place?.id ?? null, true, kind, "none") },
            ]}
            value={agent ?? "all"}
            label={messages.agents.filterLabel}
            icon="person"
          />
        )}
        {places.length > 1 && (
          <PlacePicker
            places={[{ id: "all", name: text.allPlaces, href: href(period, null, true) }, ...places.map((p) => ({ id: p.id, name: p.name, href: href(period, p.id, true) }))]}
            value={place?.id ?? "all"}
            label={text.place}
          />
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 md:gap-3.5 xl:grid-cols-4">
        <NumberCard icon={Banknote} label={text.cardTotal} value={moneyCard(total)} tone="green" />
        <NumberCard icon={ReceiptText} label={text.cardBills} value={kept.length.toLocaleString("en-IN")} note={cancelled ? fill(text.cardBillsNote, { count: cancelled }) : undefined} tone="blue" />
        <NumberCard icon={Package} label={text.cardPieces} value={pieces.toLocaleString("en-IN")} tone="sand" />
        <NumberCard icon={Calculator} label={text.cardAverage} value={kept.length ? moneyCard(Math.round(total / kept.length)) : "—"} tone="sage" />
      </div>

      <section aria-labelledby="sales-list" className="mt-4 rounded-card bg-surface p-4 shadow-card md:p-5">
        <h2 id="sales-list" className="text-heading">{day && dayAd ? fill(text.dayTitle, { date: formatDay(dayAd, dates) }) : text.listTitle}</h2>
        {sales.length === 0 ? (
          <EmptyState icon={ReceiptText}>{text.noSales}</EmptyState>
        ) : (
          <>
            <SaleTable sales={sales} showPlace={!place && namesPlaces(places, sales)} showAgent={agents.length > 0 && sales.some((s) => s.shopId)} agentText={messages.agents} dates={dates} text={text} methods={messages.pos.methods} stateText={messages.shopMoney} />
            {sales.length >= SALES_LIST_MAX && <p className="mt-3 text-caption text-text-muted">{fill(text.tooMany, { count: SALES_LIST_MAX })}</p>}
          </>
        )}
      </section>
    </>
  );
}
