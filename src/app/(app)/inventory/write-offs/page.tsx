import { CircleCheck, CircleOff, Clock, PackageCheck, PackageMinus, Plus, TrendingDown } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { NumberCard } from "@/components/number-card";
import { getCurrentUser } from "@/lib/auth";
import { nepalToday } from "@/lib/batches";
import { canSeeCosts, loadCosts } from "@/lib/costs";
import { moneyCard } from "@/lib/format";
import { formatWhen, type Dates } from "@/lib/dates";
import { fill, messagesFor, type Messages } from "@/lib/i18n";
import { getDates } from "@/lib/i18n-server";
import { monthRange } from "@/lib/purchase-rules";
import { lossOf, lossOne, nepalDayOf } from "@/lib/write-off-rules";
import { canApproveWriteOffs, canAskWriteOffs, loadWriteOffs, type WriteOff } from "@/lib/write-offs";
import { heroButton } from "../../settings/staff/staff-ui";
import { monthLabelOf, rs } from "../../suppliers/supplier-ui";
import { Photo } from "../products/product-table";
import { qtyText } from "../stock/stock-ui";
import { itemLine, WriteOffTable } from "./write-off-ui";
import { EmptyState, Title } from "@/components/visual";

// Write-offs (T14). No mockup has this page, so it copies the Purchase page:
// number cards, then a white card with the list (pictures and "name · size ×
// qty" in each row). Waiting ones come first. Prem Sir also sees each
// approved write-off's loss at his cost, a loss card and the loss list.

export default function WriteOffsPage({ searchParams }: PageProps<"/inventory/write-offs">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <WriteOffsContent searchParams={searchParams} />
    </Suspense>
  );
}

async function WriteOffsContent({ searchParams }: Pick<PageProps<"/inventory/write-offs">, "searchParams">) {
  const [me, dates, params, canAsk, canApprove] = await Promise.all([
    getCurrentUser(), getDates(), searchParams, canAskWriteOffs(), canApproveWriteOffs(),
  ]);
  const messages = messagesFor(dates.lang);
  const text = messages.writeOffs;
  const isAdmin = me.role === "super_admin";

  const header = (
    <div className="mt-2 mb-4 flex flex-wrap items-center justify-between gap-3">
      <div>
        <Title path="/inventory/write-offs" className="text-title">{text.title}</Title>
        <p className="text-body-sm text-text-muted">{isAdmin ? text.subtitleAdmin : text.subtitle}</p>
      </div>
      {canAsk && (
        <Link href="/inventory/write-offs/new" className={heroButton}>
          <Plus size={20} strokeWidth={2} aria-hidden="true" />
          {text.newWriteOff}
        </Link>
      )}
    </div>
  );

  if (!canAsk && !canApprove) {
    return (
      <>
        {header}
        <section className="rounded-card bg-surface p-6 shadow-card">
          <p className="text-body text-text-muted">{text.noAccess}</p>
        </section>
      </>
    );
  }

  const [rows, today, showLoss] = await Promise.all([loadWriteOffs(), nepalToday(), canSeeCosts()]);
  const costs = showLoss ? await loadCosts([...new Set(rows.map((r) => r.variantId))]) : null;
  const month = monthRange(today, dates.cal);
  const thisMonth = (w: WriteOff) => w.decidedAt !== null && nepalDayOf(w.decidedAt) >= month.from && nepalDayOf(w.decidedAt) <= month.to;
  const waiting = rows.filter((w) => w.status === "pending");
  const approved = rows.filter((w) => w.status === "approved" && thisMonth(w));
  const refused = rows.filter((w) => w.status === "refused" && thisMonth(w));
  const monthName = monthLabelOf(today, dates);
  const monthLoss = costs ? lossOf(approved, costs) : null;

  // ?show=pending, approved or refused (the last two this month, as their cards count); anything else: all.
  const lists = { pending: waiting, approved, refused };
  const show = params.show === "pending" || params.show === "approved" || params.show === "refused" ? params.show : null;
  const shown = show ? lists[show] : rows;
  const href = (s: keyof typeof lists) => (s === show ? "/inventory/write-offs" : `/inventory/write-offs?show=${s}`);
  const hint = (s: keyof typeof lists) => (s === show ? text.showAllAgain : text.showOnly);
  // A card filters only when it has rows to show, or is on. (Its note, the month, shows instead of a hint.)
  const filter = (s: keyof typeof lists) => (lists[s].length || s === show ? { href: href(s), active: s === show } : {});

  return (
    <>
      {header}
      <div className={`grid grid-cols-2 gap-3 md:gap-3.5 ${monthLoss ? "xl:grid-cols-4" : "xl:grid-cols-3"}`}>
        <NumberCard
          icon={Clock} label={text.waitingCard} value={String(waiting.length)} tone="green"
          href={href("pending")} active={show === "pending"} hint={hint("pending")}
        />
        <NumberCard icon={CircleCheck} label={text.approvedCard} value={String(approved.length)} tone="blue" note={monthName} {...filter("approved")} />
        <NumberCard icon={CircleOff} label={text.refusedCard} value={String(refused.length)} tone="sand" note={monthName} {...filter("refused")} />
        {monthLoss && (
          <NumberCard
            icon={TrendingDown} label={text.lossCard} value={moneyCard(monthLoss.total)} tone="sage"
            note={monthLoss.noCost ? fill(text.noCostNote, { count: monthLoss.noCost }) : monthName}
          />
        )}
      </div>

      <section aria-labelledby="write-off-list" className="mt-4 rounded-card bg-surface p-4 shadow-card md:p-5">
        <h2 id="write-off-list" className="text-heading">
          {show === "pending" ? text.listWaiting : show ? `${show === "approved" ? text.approvedCard : text.refusedCard} · ${monthName}` : text.listAll}
        </h2>
        {shown.length === 0 ? (
          <EmptyState icon={PackageMinus}>{show === "pending" ? text.noneWaiting : show ? text.noneThisMonth : text.none}</EmptyState>
        ) : (
          <WriteOffTable rows={shown} loss={costs ? (w) => lossOne(w, costs) : null} dates={dates} text={text} stock={messages.stock} />
        )}
      </section>

      {costs && <LossList rows={rows.filter((w) => w.status === "approved")} costs={costs} dates={dates} messages={messages} />}
    </>
  );
}

/** Prem Sir's loss list: approved write-offs at today's cost, newest approved first. */
function LossList({ rows, costs, dates, messages }: {
  rows: WriteOff[]; costs: ReadonlyMap<string, number | null>; dates: Dates; messages: Messages;
}) {
  const text = messages.writeOffs;
  const sorted = [...rows].sort((a, b) => (b.decidedAt ?? "").localeCompare(a.decidedAt ?? ""));
  const { total, noCost } = lossOf(sorted, costs);
  const cost = (w: WriteOff) => costs.get(w.variantId) ?? null;
  return (
    <section aria-labelledby="loss-list" className="mt-4 rounded-card bg-surface p-4 shadow-card md:p-5">
      <h2 id="loss-list" className="text-heading">{text.lossTitle}</h2>
      <p className="text-body-sm text-text-muted">{text.lossText}</p>
      {sorted.length === 0 ? (
        <EmptyState icon={PackageCheck}>{text.lossNone}</EmptyState>
      ) : (
        <>
          <div className="mt-2.5 overflow-x-auto max-md:hidden">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="bg-surface-muted text-label font-semibold whitespace-nowrap">
                  <th className="px-3.5 py-2">{text.colApproved}</th>
                  <th className="px-2.5 py-2">{text.colWriteOff}</th>
                  <th className="px-2.5 py-2">{text.colItem}</th>
                  <th className="px-2.5 py-2 text-right">{text.colQty}</th>
                  <th className="px-2.5 py-2 text-right">{text.colCost}</th>
                  <th className="px-2.5 py-2 text-right">{text.colLoss}</th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((w) => (
                  <tr key={w.id} className="border-b border-divider text-body-sm last:border-b-0">
                    <td className="px-3.5 py-2 whitespace-nowrap">{w.decidedAt ? formatWhen(w.decidedAt, dates) : "—"}</td>
                    <td className="px-2.5 py-2">
                      <Link href={`/inventory/write-offs/${w.id}`} className="font-medium hover:text-green hover:underline">{w.code}</Link>
                      <span className="block text-caption text-text-muted">{text.reasons[w.reason]}</span>
                    </td>
                    <td className="px-2.5 py-2">
                      <span className="flex items-center gap-2.5">
                        <Photo url={w.pictureUrl} size="size-9" contain />
                        <span>{w.productName} · {w.size ?? text.oneSize}</span>
                      </span>
                    </td>
                    <td className="px-2.5 py-2 text-right whitespace-nowrap">{qtyText(w.qty, w.unit, messages.stock)}</td>
                    <td className="px-2.5 py-2 text-right whitespace-nowrap">{cost(w) === null ? "—" : rs(cost(w)!)}</td>
                    <td className="px-2.5 py-2 text-right font-semibold whitespace-nowrap">{lossOne(w, costs) === null ? "—" : rs(lossOne(w, costs)!)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="mt-2 md:hidden">
            {sorted.map((w) => (
              <li key={w.id} className="flex items-center gap-3 border-b border-divider py-2.5 last:border-b-0">
                <Photo url={w.pictureUrl} size="size-10" contain />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-body-sm font-semibold">{w.code} · {text.reasons[w.reason]}</span>
                  <span className="block truncate text-caption">{itemLine(w, text, messages.stock)}</span>
                  <span className="block truncate text-caption text-text-muted">{w.decidedAt ? formatWhen(w.decidedAt, dates) : "—"}</span>
                </span>
                <span className="text-body-sm font-semibold whitespace-nowrap">{lossOne(w, costs) === null ? "—" : rs(lossOne(w, costs)!)}</span>
              </li>
            ))}
          </ul>
          <dl className="mt-4 ml-auto flex max-w-sm justify-between gap-3 rounded-card bg-surface-muted p-4 text-body font-semibold">
            <dt>{text.lossTotal}</dt>
            <dd>{rs(total)}</dd>
          </dl>
          {noCost > 0 && <p className="mt-2 text-right text-caption text-text-muted">{fill(text.noCostLine, { count: noCost })}</p>}
        </>
      )}
    </section>
  );
}
