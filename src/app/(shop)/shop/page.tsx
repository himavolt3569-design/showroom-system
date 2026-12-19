import { CircleCheck, TriangleAlert, Wallet } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { PartBar, SplitBar } from "@/components/visual";
import { nepalToday } from "@/lib/batches";
import { lastMonths } from "@/lib/dashboard-rules";
import { adToBs } from "@/lib/nepali-date";
import { MoneyBars } from "../../(app)/sales/dashboard-ui";
import { getShopUser } from "@/lib/auth";
import { fill, messagesFor } from "@/lib/i18n";
import { getDates, getLang } from "@/lib/i18n-server";
import { loadMyBills, loadMyPayments, loadMyShopHome, myShopSwitches } from "@/lib/my-shop";
import { rs } from "../../(app)/suppliers/supplier-ui";
import { BillRows, Card, PaymentRows, SeeAll } from "./shop-ui";

// The shop's Home (T58): what it owes as a bar (paid / not late yet / late),
// its late bills in red, the bills waiting for "I received it", and its last
// three payments. Every number comes from the myshop_* functions.

export async function generateMetadata(): Promise<Metadata> {
  return { title: messagesFor(await getLang()).shopApp.tabs.home };
}

export default function ShopHomePage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ShopHome />
    </Suspense>
  );
}

async function ShopHome() {
  const [me, dates, home, on, bills, payments, today] = await Promise.all([
    getShopUser(), getDates(), loadMyShopHome(), myShopSwitches(), loadMyBills(), loadMyPayments(), nepalToday(),
  ]);
  const { shopApp: text, shopMoney: money, salesDashboard } = messagesFor(dates.lang);
  if (!home) return null;
  const live = bills.filter((b) => !b.cancelled);
  const paid = live.reduce((sum, b) => sum + b.total - b.stillOwed, 0);
  const late = live.filter((b) => b.state === "late");
  const waiting = live.filter((b) => b.answer === null);
  // D1: what it bought each month, the last 6 months, from the bills it already sees.
  const monthBars = lastMonths(today, 6, dates.cal, live.map((b) => ({ at: b.createdAt, value: b.total }))).map((m) => ({
    label: dates.cal === "bs" ? salesDashboard.monthsShort[adToBs(m.start).month - 1] : salesDashboard.monthsShortAd[m.start.month - 1],
    value: m.value,
  }));
  const creditPct = home.creditOn && home.creditLimit ? (home.owes / home.creditLimit) * 100 : null;

  return (
    <div className="flex flex-col gap-4">
      <p className="text-body">{fill(text.hello, { name: me.name })}</p>

      <section aria-labelledby="shop-owes" className={`rounded-card p-5 shadow-card ${home.late > 0 ? "bg-card-red-box" : "bg-surface"}`}>
        {home.account > 0 ? (
          <>
            <h2 id="shop-owes" className="flex items-center gap-2 text-heading"><Wallet size={22} strokeWidth={1.9} aria-hidden="true" className="text-green" />{text.onAccount}</h2>
            <p className="mt-1 text-[2rem] leading-tight font-bold text-green">{rs(home.account)}</p>
            <p className="text-body-sm text-text-muted">{text.onAccountNote}</p>
          </>
        ) : home.owes > 0 ? (
          <>
            <h2 id="shop-owes" className="text-heading">{text.youOwe}</h2>
            <p className={`mt-1 text-[2rem] leading-tight font-bold ${home.late > 0 ? "text-danger" : ""}`}>{rs(home.owes)}</p>
            {home.late > 0 && (
              <p className="mt-1 flex items-center gap-1.5 text-body-sm font-semibold text-danger">
                <TriangleAlert size={18} strokeWidth={2} aria-hidden="true" />{fill(text.lateNote, { amount: rs(home.late) })}
              </p>
            )}
          </>
        ) : (
          <h2 id="shop-owes" className="flex items-center gap-2 text-heading text-good"><CircleCheck size={22} strokeWidth={1.9} aria-hidden="true" />{text.owesNothing}</h2>
        )}
        {paid + home.owes > 0 && (
          <div className="mt-4">
            <SplitBar label={text.moneySplit} parts={[
              { label: money.states.paid, value: paid, tone: "green", text: rs(paid) },
              { label: money.notLateYet, value: home.owes - home.late, tone: "orange", text: rs(home.owes - home.late) },
              { label: money.late, value: home.late, tone: "red", text: rs(home.late) },
            ]} />
          </div>
        )}
        {home.creditOn && home.creditLimit !== null && (
          <div className="mt-3">
            {creditPct !== null && (
              <>
                <p className="mb-1 text-body-sm font-medium">{fill(text.creditUsed, { pct: Math.round(creditPct) })}</p>
                <PartBar pct={creditPct} tone={creditPct >= 100 ? "red" : creditPct >= 80 ? "orange" : "green"} className="h-2.5! bg-divider!" />
              </>
            )}
            <p className="mt-1 text-body-sm text-text-muted">{fill(text.creditLeft, { amount: rs(Math.max(home.creditLimit - home.owes, 0)), limit: rs(home.creditLimit) })}</p>
          </div>
        )}
      </section>

      {on.bills && live.length > 0 && (
        <Card id="shop-months" title={text.boughtTitle}>
          <MoneyBars bars={monthBars} label={text.boughtTitle} />
        </Card>
      )}

      {on.bills && late.length > 0 && (
        <Card id="shop-late" title={text.lateBills}>
          <BillRows bills={late} dates={dates} text={text} money={money} empty="" />
        </Card>
      )}

      {on.bills && (
        <Card id="shop-waiting" title={text.waitingTitle} action={<SeeAll href="/shop/bills" text={text.allBills} />}>
          {waiting.length > 0 && <p className="mt-1 text-body-sm text-text-muted">{text.waitingText}</p>}
          <BillRows bills={waiting.slice(0, 5)} dates={dates} text={text} money={money} empty={text.noWaiting} />
        </Card>
      )}

      {on.payments && (
        <Card id="shop-last-payments" title={text.lastPayments} action={payments.length > 3 ? <SeeAll href="/shop/payments" text={text.seeAll} /> : undefined}>
          <PaymentRows payments={payments.slice(0, 3)} dates={dates} text={text} money={money} empty={money.noPayments} />
        </Card>
      )}
    </div>
  );
}
