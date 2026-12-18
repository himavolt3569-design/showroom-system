import { CircleCheck, CircleOff, ClipboardCheck, Clock, Plus, ScanBarcode, TrendingDown } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { NumberCard } from "@/components/number-card";
import { getCurrentUser } from "@/lib/auth";
import { nepalToday } from "@/lib/batches";
import { canSeeCosts, loadCosts } from "@/lib/costs";
import { countValue } from "@/lib/count-rules";
import { canApproveCounts, canCount, loadCountLines, loadCounts, type StockCount } from "@/lib/counts";
import { moneyCard } from "@/lib/format";
import { fill, messagesFor } from "@/lib/i18n";
import { getDates } from "@/lib/i18n-server";
import { monthRange } from "@/lib/purchase-rules";
import { nepalDayOf } from "@/lib/write-off-rules";
import { heroButton } from "../../settings/staff/staff-ui";
import { monthLabelOf } from "../../suppliers/supplier-ui";
import { CountTable } from "./count-ui";
import { EmptyState, Title } from "@/components/visual";

// Stock counts (T18). No mockup has this page, so it copies the Write-offs
// page: number cards (two of them filter), then a white card with the list
// (pictures and "name · size × qty" in each row). Open and waiting counts
// come first. Prem Sir also sees the difference at his cost.

type Show = "all" | "open" | "waiting" | "approved" | "refused";

export default function CountsPage({ searchParams }: PageProps<"/inventory/counts">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <CountsContent searchParams={searchParams} />
    </Suspense>
  );
}

async function CountsContent({ searchParams }: Pick<PageProps<"/inventory/counts">, "searchParams">) {
  const [me, dates, params, mayCount, mayApprove] = await Promise.all([
    getCurrentUser(), getDates(), searchParams, canCount(), canApproveCounts(),
  ]);
  const messages = messagesFor(dates.lang);
  const text = messages.counts;
  const isAdmin = me.role === "super_admin";

  const header = (
    <div className="mt-2 mb-4 flex flex-wrap items-center justify-between gap-3">
      <div>
        <Title path="/inventory/counts" className="text-title">{text.title}</Title>
        <p className="text-body-sm text-text-muted">{isAdmin ? text.subtitleAdmin : text.subtitle}</p>
      </div>
      {mayCount && (
        <Link href="/inventory/counts/new" className={heroButton}>
          <Plus size={20} strokeWidth={2} aria-hidden="true" />
          {text.newCount}
        </Link>
      )}
    </div>
  );

  if (!mayCount && !mayApprove) {
    return (
      <>
        {header}
        <section className="rounded-card bg-surface p-6 shadow-card">
          <p className="text-body text-text-muted">{text.noAccess}</p>
        </section>
      </>
    );
  }

  const [rows, today, showValue] = await Promise.all([loadCounts(), nepalToday(), canSeeCosts()]);
  const month = monthRange(today, dates.cal);
  const thisMonth = (c: StockCount) => c.decidedAt !== null && nepalDayOf(c.decidedAt) >= month.from && nepalDayOf(c.decidedAt) <= month.to;
  const open = rows.filter((c) => c.status === "open");
  const waiting = rows.filter((c) => c.status === "waiting");
  const approved = rows.filter((c) => c.status === "approved" && thisMonth(c));
  const refused = rows.filter((c) => c.status === "refused" && thisMonth(c));
  const monthName = monthLabelOf(today, dates);

  // Prem Sir: each sent count's difference at today's cost (counts with differences only).
  let value: ((c: StockCount) => number | null) | null = null;
  let monthValue: ReturnType<typeof countValue> | null = null;
  if (showValue) {
    const priced = rows.filter((c) => c.status !== "open" && c.status !== "cancelled" && c.differences > 0);
    const lines = new Map(await Promise.all(priced.map(async (c) => [c.id, await loadCountLines(c.id)] as const)));
    const costs = await loadCosts([...new Set([...lines.values()].flat().map((l) => l.variantId))]);
    const byCount = new Map([...lines].map(([id, ls]) => [id, countValue(ls, costs)]));
    value = (c) => (c.differences === 0 ? 0 : (byCount.get(c.id)?.net ?? null));
    monthValue = { extra: 0, missing: 0, net: 0, noCost: 0 };
    for (const c of approved) {
      const v = byCount.get(c.id);
      if (!v) continue;
      monthValue.extra += v.extra;
      monthValue.missing += v.missing;
      monthValue.net += v.net;
      monthValue.noCost += v.noCost;
    }
  }

  // Approved and refused: this month, as their cards count. Anything else in the address: all.
  const lists = { all: rows, open, waiting, approved, refused };
  const show: Show = (["open", "waiting", "approved", "refused"] as const).find((s) => s === params.show) ?? "all";
  const shown = lists[show];
  const href = (s: Show) => (s === show ? "/inventory/counts" : `/inventory/counts?show=${s}`);
  const hint = (s: Show) => (s === show ? text.showAllAgain : text.showOnly);
  // Approved and Refused filter only when they have rows to show, or are on.
  const filter = (s: "approved" | "refused") => (lists[s].length || s === show ? { href: href(s), active: s === show } : {});
  const decided = show === "approved" || show === "refused";

  return (
    <>
      {header}
      <div className="grid grid-cols-2 gap-3 md:gap-3.5 xl:grid-cols-4">
        <NumberCard
          icon={ScanBarcode} label={text.openCard} value={String(open.length)} tone="green"
          href={href("open")} active={show === "open"} hint={hint("open")}
        />
        <NumberCard
          icon={Clock} label={text.waitingCard} value={String(waiting.length)} tone="blue"
          href={href("waiting")} active={show === "waiting"} hint={hint("waiting")}
        />
        <NumberCard icon={CircleCheck} label={text.approvedCard} value={String(approved.length)} tone="sand" note={monthName} {...filter("approved")} />
        {monthValue ? (
          <NumberCard
            icon={TrendingDown} label={text.valueCard} tone="sage"
            value={`${monthValue.net < 0 ? "−" : ""}${moneyCard(Math.abs(monthValue.net))}`}
            note={monthValue.noCost ? fill(text.noCostNote, { count: monthValue.noCost }) : monthName}
          />
        ) : (
          <NumberCard icon={CircleOff} label={text.refusedCard} value={String(refused.length)} tone="sage" note={monthName} {...filter("refused")} />
        )}
      </div>

      <section aria-labelledby="count-list" className="mt-4 rounded-card bg-surface p-4 shadow-card md:p-5">
        <h2 id="count-list" className="text-heading">
          {show === "open" ? text.listOpen : show === "waiting" ? text.listWaiting
            : decided ? `${show === "approved" ? text.approvedCard : text.refusedCard} · ${monthName}` : text.listAll}
        </h2>
        {shown.length === 0 ? (
          <EmptyState icon={ClipboardCheck}>{show === "open" ? text.noneOpen : show === "waiting" ? text.noneWaiting : decided ? text.noneThisMonth : text.none}</EmptyState>
        ) : (
          <CountTable rows={shown} value={value} dates={dates} text={text} />
        )}
      </section>
    </>
  );
}
