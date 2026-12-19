import { Banknote, CalendarClock, HandCoins, Package, Tags, TrendingUp, Truck, Wallet } from "lucide-react";
import { Suspense } from "react";
import { PageHeader, PageSkeleton } from "@/components/coming-soon";
import { NumberCard, type CardTone } from "@/components/number-card";
import { nepalToday } from "@/lib/batches";
import { moneyCard } from "@/lib/format";
import { fill, messagesFor } from "@/lib/i18n";
import { getDates } from "@/lib/i18n-server";
import { can } from "@/lib/permissions";
import { monthRange } from "@/lib/purchase-rules";
import { loadReport, type ReportKind } from "@/lib/reports";
import type { LucideIcon } from "lucide-react";

// Reports → Overview (2026-12-19-reports-design.md): one card per report the
// person may open, with this month's (or today's) headline number.

export default function ReportsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ReportsContent />
    </Suspense>
  );
}

async function ReportsContent() {
  const dates = await getDates();
  const messages = messagesFor(dates.lang);
  const { nav, page, reports: t } = messages;
  const month = { ...monthRange(await nepalToday(), dates.cal), place: null };

  const headline = (kind: ReportKind) => loadReport(kind, month, messages, dates);
  const [sales, profit, stock, shops, suppliers, agentMoney, expiry, priceList] = await Promise.all([
    headline("sales"), headline("profit"), headline("stock-value"), headline("shops-owe"), headline("suppliers"),
    can("cash.view_agents"), can("expiry.view"), can("pricelist.view"),
  ]);
  const late = shops?.cards[1]?.value ?? 0;

  const cards: { show: boolean; icon: LucideIcon; label: string; value: string; note: string; tone: CardTone; href: string }[] = [
    { show: !!sales, icon: Banknote, label: t.salesTitle, value: moneyCard(sales?.cards[0].value ?? 0), note: t.salesNote, tone: "green", href: "/reports/sales" },
    { show: !!profit, icon: TrendingUp, label: t.profitTitle, value: moneyCard(profit?.cards[2].value ?? 0), note: t.profitNote, tone: "sage", href: "/reports/profit" },
    { show: !!stock, icon: Package, label: t.stockTitle, value: moneyCard(stock?.cards[0].value ?? 0), note: t.stockNote, tone: "blue", href: "/reports/stock-value" },
    { show: !!shops, icon: Wallet, label: t.shopsTitle, value: moneyCard(shops?.cards[0].value ?? 0),
      note: late > 0 ? fill(t.shopsLate, { amount: moneyCard(late) }) : t.shopsNoLate, tone: late > 0 ? "red" : "sand", href: "/reports/shops-owe" },
    { show: !!suppliers, icon: Truck, label: t.suppliersTitle, value: moneyCard(suppliers?.cards[0].value ?? 0), note: t.suppliersNote, tone: "sand", href: "/reports/suppliers" },
    { show: agentMoney, icon: HandCoins, label: nav.agentMoney, value: page.openPage, note: t.openNote, tone: "green", href: "/agent-money" },
    { show: expiry, icon: CalendarClock, label: nav.expiry, value: page.openPage, note: t.openNote, tone: "blue", href: "/inventory/expiry" },
    { show: priceList, icon: Tags, label: nav.priceList, value: page.openPage, note: t.openNote, tone: "sage", href: "/reports/price-list" },
  ];

  return (
    <>
      <PageHeader title={nav.reportsOverview} subtitle={t.overviewSubtitle} repeatsMenuName />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {cards.filter((c) => c.show).map((c) => <NumberCard key={c.href} icon={c.icon} label={c.label} value={c.value} note={c.note} tone={c.tone} href={c.href} />)}
      </div>
    </>
  );
}
