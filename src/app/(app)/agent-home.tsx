import { Backpack, Banknote, ChevronDown, ChevronRight, Plus, ReceiptText, Store } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { StatePill } from "@/components/bill-state";
import { getCurrentUser } from "@/lib/auth";
import { loadAgentMoney } from "@/lib/agent-money";
import { loadAgentToday, loadBagItems, loadLateDays } from "@/lib/agents";
import { nepalToday } from "@/lib/batches";
import { formatIsoDay, monthLabel } from "@/lib/dates";
import { dayText, parseDay } from "@/lib/expiry";
import { lastDays } from "@/lib/dashboard-rules";
import { loadSales } from "@/lib/sales";
import { SplitBar } from "@/components/visual";
import { MoneyBars } from "./sales/dashboard-ui";
import { fill, messagesFor } from "@/lib/i18n";
import { getDates } from "@/lib/i18n-server";
import { loadBalances } from "@/lib/shop-bills";
import { loadShops } from "@/lib/shops";
import { rs, SupplierPhoto } from "./suppliers/supplier-ui";
import { EmptyState } from "@/components/visual";
import { CashActions, CashCard } from "./agent-money/money-ui";

// The agent's Home (T48), copying drawing "1 · Agent Home": his bag, his
// shops, today. Phone first; on a laptop the same column, centred. Every row
// opens its page. He has no Stock page, so "See all in my bag" opens the rest
// of the bag here, and a bag row opens its product's page.

const BAG_ROWS = 5;
const box = "flex flex-col rounded-card bg-surface p-4 shadow-card";
const row = "flex min-h-11 items-center gap-3 border-t border-divider py-2 text-charcoal";

export async function AgentHome({ bag }: { bag: { id: string; name: string } }) {
  const [me, dates, today] = await Promise.all([getCurrentUser(), getDates(), nepalToday()]);
  // D1: his own shop bills of the last 7 days, the same query as "Today" over a week.
  const weekStart = dayText(lastDays(today, 7, [])[0].day);
  const [items, shops, balances, lateDays, day, money, week] = await Promise.all([
    loadBagItems(bag.id), loadShops(), loadBalances(), loadLateDays(), loadAgentToday(me.id, today), loadAgentMoney(me.id),
    loadSales(`${weekStart}T00:00:00+05:45`, null, { kind: "shop", agent: me.id }),
  ]);
  const messages = messagesFor(dates.lang);
  const text = messages.agents.home;
  const mine = shops.filter((s) => s.kind === "external" && s.agentId === me.id);
  const owes = (id: string) => balances.get(id)?.owes ?? 0;
  const theyOwe = mine.reduce((sum, s) => sum + owes(s.id), 0);
  const lateTotal = mine.reduce((sum, s) => sum + (balances.get(s.id)?.late ?? 0), 0);
  const weekDays = messages.salesDashboard.weekdays;
  const weekBars = lastDays(today, 7, week.filter((b) => !b.cancelled).map((b) => ({ at: b.createdAt, value: b.total })))
    .map((d) => ({ label: weekDays[new Date(Date.UTC(d.day.year, d.day.month - 1, d.day.day)).getUTCDay()], value: d.value }));
  const pieces = items.reduce((sum, i) => sum + i.qty, 0);
  const todayDay = parseDay(today)!;
  const weekday = messages.salesDashboard.weekdays[new Date(Date.UTC(todayDay.year, todayDay.month - 1, todayDay.day)).getUTCDay()];

  const bagRow = (i: (typeof items)[number]) => (
    <Link key={i.variantId} href={`/inventory/products/${i.productId}`} className={row}>
      <SupplierPhoto name={i.name} url={i.picture} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body-sm font-semibold">{i.size ? `${i.name} · ${i.size}` : i.name}</span>
        {i.expiresOn && <span className="block text-caption text-text-muted">{fill(text.expires, { date: monthLabel(parseDay(i.expiresOn)!, dates) })}</span>}
      </span>
      <b className="text-heading">{i.qty.toLocaleString("en-IN")}</b>
    </Link>
  );

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-3.5 pt-1">
      <div>
        <h1 className="text-title">{fill(text.hello, { name: me.name.split(" ")[0] })}</h1>
        <p className="text-body-sm text-text-muted">{weekday}, {formatIsoDay(today, dates)}</p>
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <Link href="/sales/shop/new" className="flex h-13 items-center justify-center gap-2 rounded-xl bg-tangerine px-2 text-center leading-tight font-semibold text-charcoal max-sm:text-body-sm">
          <Plus size={20} strokeWidth={2} aria-hidden="true" />{text.newBill}
        </Link>
        <Link href="/branches?show=owing" className="flex h-13 items-center justify-center gap-2 rounded-xl border border-green bg-surface px-2 text-center leading-tight font-semibold text-green max-sm:text-body-sm">
          <Banknote size={20} strokeWidth={1.9} aria-hidden="true" />{text.takePayment}
        </Link>
      </div>

      {money && (
        // Step C (T52): what cash he holds, and Hand over.
        <CashCard balance={money.balance} dates={dates} text={messages.agentMoney} title={
          <Link href={`/agent-money/${me.id}`} className="inline-flex min-h-11 items-center gap-1 text-charcoal hover:text-green">
            {money.balance.holds < 0 ? messages.agentMoney.companyOwes : messages.agentMoney.withYou}
            <ChevronRight size={18} strokeWidth={1.9} aria-hidden="true" />
          </Link>
        }>
          <CashActions balance={money.balance} waiting={money.waiting} meId={me.id} canConfirm={false} dates={dates} text={messages.agentMoney} />
        </CashCard>
      )}

      <Box id="my-bag" title={text.myBag} side={items.length > 0 && fill(text.bagCount, { items: items.length, pieces: pieces.toLocaleString("en-IN") })}>
        {items.length === 0 && <EmptyState icon={Backpack} className="">{text.bagEmpty}</EmptyState>}
        {items.slice(0, BAG_ROWS).map(bagRow)}
        {items.length > BAG_ROWS && (
          <details className="group">
            <summary className="mt-1 flex min-h-11 cursor-pointer list-none items-center gap-1 text-body-sm font-medium text-green group-open:hidden">
              {text.seeAllBag}<ChevronDown size={16} strokeWidth={1.9} aria-hidden="true" />
            </summary>
            {items.slice(BAG_ROWS).map(bagRow)}
          </details>
        )}
      </Box>

      <Box id="my-shops" title={text.myShops} side={mine.length > 0 && <>{text.theyOwe} <b className="text-charcoal">{rs(theyOwe)}</b></>}>
        {mine.length === 0 && <EmptyState icon={Store} className="">{text.shopsEmpty}</EmptyState>}
        {theyOwe > 0 && (
          <div className="mb-2">
            <SplitBar parts={[
              { label: messages.shopMoney.notLateYet, value: theyOwe - lateTotal, tone: "orange", text: rs(theyOwe - lateTotal) },
              { label: messages.shopMoney.late, value: lateTotal, tone: "red", text: rs(lateTotal) },
            ]} />
          </div>
        )}
        {mine.map((s) => {
          const late = balances.get(s.id)?.late ?? 0;
          const note = late > 0
            ? fill(text.lateFor, { amount: rs(late), days: lateDays.get(s.id) ?? 0 })
            : s.creditOn ? fill(text.creditLeft, { amount: rs(Math.max((s.creditLimit ?? 0) - owes(s.id), 0)) }) : text.cashOnly;
          return (
            <Link key={s.id} href={`/branches/${s.id}`} className={row}>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-body font-semibold">{s.name}</span>
                <span className={`block text-caption ${late > 0 ? "font-semibold text-danger" : "text-text-muted"}`}>{note}</span>
              </span>
              <span className="text-right text-body-sm whitespace-nowrap">{text.owes}<b className="block text-body">{rs(owes(s.id))}</b></span>
            </Link>
          );
        })}
        <div className="mt-1 flex justify-between text-body-sm font-medium text-green">
          <Link href="/branches/new" className="flex min-h-11 items-center gap-1"><Plus size={16} strokeWidth={2} aria-hidden="true" />{text.addShop}</Link>
          <Link href="/branches" className="flex min-h-11 items-center">{text.seeAll}</Link>
        </div>
      </Box>

      <Box id="today" title={text.today}>
        <div className="mb-1 grid grid-cols-3 gap-2">
          <TodayNumber href="/sales/bills?period=today" label={text.bills} value={day.numbers.bills.toLocaleString("en-IN")} />
          <TodayNumber href="/sales/bills?period=today" label={text.sold} value={rs(day.numbers.soldPaisa)} />
          <TodayNumber href="/branches" label={text.cashTaken} value={rs(day.numbers.cashPaisa)} green />
        </div>
        {day.bills.length === 0 && <EmptyState icon={ReceiptText} className="">{text.noBillsToday}</EmptyState>}
        {day.bills.map((b) => (
          <Link key={b.id} href={`/sales/${b.code}`} className={`${row} text-body-sm`}>
            <b className="w-14 shrink-0">{b.code}</b>
            <span className="min-w-0 flex-1 truncate">{b.customerName}</span>
            <span className="whitespace-nowrap">{rs(b.total)}</span>
            {b.state && <StatePill bill={{ state: b.state, lateDays: b.lateDays }} text={messages.shopMoney} />}
          </Link>
        ))}
      </Box>

      <Box id="my-week" title={text.last7}>
        <MoneyBars bars={weekBars} label={text.last7} />
      </Box>
    </div>
  );
}

function Box({ id, title, side, children }: { id: string; title: string; side?: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className={box}>
      <div className="mb-1.5 flex items-baseline justify-between gap-2">
        <h2 id={id} className="text-heading">{title}</h2>
        {side && <span className="text-body-sm text-text-muted">{side}</span>}
      </div>
      {children}
    </section>
  );
}

function TodayNumber({ href, label, value, green = false }: { href: string; label: string; value: string; green?: boolean }) {
  return (
    <Link href={href} className={`rounded-xl p-2.5 text-charcoal ${green ? "bg-green-tint" : "bg-surface-muted"}`}>
      <span className={`block text-caption ${green ? "text-green-hover" : "text-text-muted"}`}>{label}</span>
      <b className="block truncate text-body">{value}</b>
    </Link>
  );
}
