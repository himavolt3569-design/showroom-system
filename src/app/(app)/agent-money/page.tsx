import { Wallet } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { PlacePicker } from "@/components/place-picker";
import { EmptyState, Person, Title } from "@/components/visual";
import { loadAgentCashDays, loadAgentRows, loadWaitingHandovers, type AgentRow } from "@/lib/agent-money";
import { daysHolding } from "@/lib/agent-money-rules";
import { getCurrentUser } from "@/lib/auth";
import { nepalToday } from "@/lib/batches";
import { formatWhen, type Dates } from "@/lib/dates";
import { fill, messagesFor, type Messages } from "@/lib/i18n";
import { getDates } from "@/lib/i18n-server";
import { can } from "@/lib/permissions";
import { PERIODS, periodStart, type Period } from "@/lib/receipt-rules";
import { rs } from "../suppliers/supplier-ui";
import { ConfirmButton, HandoverButton, WaitingLine } from "./handover-dialog";

// The office's Agent money (T53, drawings "2 · Office: Agent money" and
// "2 · Office: confirm a hand-over"): hand-overs waiting to be confirmed, then
// one row per agent with the period's numbers, what he holds now (an orange
// bar to compare), and days since his last hand-over. Needs "See agent money".

export default function AgentMoneyPage({ searchParams }: PageProps<"/agent-money">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <AgentMoneyContent searchParams={searchParams} />
    </Suspense>
  );
}

async function AgentMoneyContent({ searchParams }: Pick<PageProps<"/agent-money">, "searchParams">) {
  const [params, me, dates, allowed, canConfirm] = await Promise.all([
    searchParams, getCurrentUser(), getDates(), can("cash.view_agents"), can("cash.confirm_handover"),
  ]);
  const messages = messagesFor(dates.lang);
  const text = messages.agentMoney;
  if (!allowed) {
    return (
      <>
        <Title path="/agent-money" className="mt-2 mb-4 text-title">{text.title}</Title>
        <section className="rounded-card bg-surface p-6 shadow-card"><p className="text-body text-text-muted">{text.noAccess}</p></section>
      </>
    );
  }

  const asked = Array.isArray(params.period) ? params.period[0] : params.period;
  const period: Period = PERIODS.includes(asked as Period) ? (asked as Period) : "month";
  const from = periodStart(period, await nepalToday(), dates.cal);
  const [rows, waiting, warnDays] = await Promise.all([loadAgentRows(from), loadWaitingHandovers(), loadAgentCashDays()]);
  const byId = new Map(rows.map((r) => [r.agentId, r]));
  const most = Math.max(...rows.map((r) => r.holds), 1);
  const now = new Date();

  return (
    <>
      <div className="mt-2 mb-4 flex flex-wrap items-center justify-between gap-3">
        <Title path="/agent-money" className="text-title">{text.title}</Title>
        <PlacePicker icon="period" label={text.period} value={period}
          places={PERIODS.map((p) => ({ id: p, name: messages.sales.periods[p], href: p === "month" ? "/agent-money" : `/agent-money?period=${p}` }))} />
      </div>

      {waiting.length > 0 && (
        <section aria-labelledby="waiting-title" className="mb-4 rounded-card bg-surface p-4 shadow-card md:p-5">
          <h2 id="waiting-title" className="mb-2 text-heading">{text.waitingToConfirm}</h2>
          <ul className="flex flex-col gap-2.5">
            {waiting.map((h) => {
              const agent = byId.get(h.agentId);
              const name = h.agentName;
              return (
                <li key={h.id} className="flex flex-wrap items-center gap-3 border-b border-divider pb-2.5 last:border-b-0 last:pb-0">
                  {h.direction === "to_office" ? (
                    <>
                      <span className="min-w-0 flex-1 text-body-sm">
                        <b className="block"><Person name={name} /></b>
                        <span className="text-text-muted">{fill(text.sentAmount, { amount: rs(h.sent) })} · {formatWhen(h.at, dates)}</span>
                      </span>
                      {canConfirm && h.agentId !== me.id && (
                        <ConfirmButton id={h.id} label={text.confirm} title={fill(text.confirmTitle, { name })}
                          sub={fill(text.confirmSub, { amount: rs(h.sent), when: formatWhen(h.at, dates) })}
                          sent={h.sent} should={agent?.holds ?? null} text={text} />
                      )}
                    </>
                  ) : (
                    <div className="min-w-0 flex-1">
                      <WaitingLine id={h.id} title={fill(text.paidTo, { name, amount: rs(h.sent) })}
                        sub={fill(text.sentWhen, { when: formatWhen(h.at, dates), name: h.startedBy ?? "—" })} canWithdraw={h.startedById === me.id} text={text} />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section aria-labelledby="agents-title" className="rounded-card bg-surface p-4 shadow-card md:p-5">
        <h2 id="agents-title" className="sr-only">{text.title}</h2>
        {rows.length === 0 && <EmptyState icon={Wallet} className="">{text.noAgents}</EmptyState>}

        {rows.length > 0 && (
          <div className="overflow-x-auto max-lg:hidden">
            <table className="w-full border-collapse text-left text-body-sm">
              <thead>
                <tr className="bg-surface-muted text-label font-semibold whitespace-nowrap">
                  <th className="px-3 py-2">{text.colAgent}</th>
                  <th className="px-2.5 py-2 text-right">{text.colSold}</th>
                  <th className="px-2.5 py-2 text-right">{text.colCash}</th>
                  <th className="px-2.5 py-2 text-right">{text.colCommission}</th>
                  <th className="px-2.5 py-2 text-right">{text.colHanded}</th>
                  <th className="px-2.5 py-2">{text.colHolds}</th>
                  <th className="px-2.5 py-2">{text.colLast}</th>
                  <th className="px-2.5 py-2"><span className="sr-only">{text.pay}</span></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.agentId} className="border-b border-divider last:border-b-0">
                    <td className="px-3 py-2.5"><Link href={`/agent-money/${r.agentId}`} className="font-semibold hover:text-green hover:underline"><Person name={r.name} /></Link></td>
                    <td className="px-2.5 py-2.5 text-right whitespace-nowrap">{rs(r.sold)}</td>
                    <td className="px-2.5 py-2.5 text-right whitespace-nowrap">{rs(r.periodCash)}</td>
                    <td className="px-2.5 py-2.5 text-right whitespace-nowrap">{rs(r.periodCommission)}</td>
                    <td className="px-2.5 py-2.5 text-right whitespace-nowrap">{rs(r.periodHanded)}</td>
                    <td className="px-2.5 py-2.5"><Holds row={r} most={most} text={text} /></td>
                    <td className="px-2.5 py-2.5"><LastHandover row={r} now={now} warnDays={warnDays} dates={dates} text={text} /></td>
                    <td className="px-2.5 py-2.5">{canConfirm && <PayAgent row={r} waiting={waiting.some((h) => h.agentId === r.agentId && h.direction === "to_agent")} text={text} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <ul className="flex flex-col lg:hidden">
          {rows.map((r) => (
            <li key={r.agentId} className="flex flex-col gap-2 border-b border-divider py-3 first:pt-0 last:border-b-0">
              <div className="flex items-center justify-between gap-3">
                <Link href={`/agent-money/${r.agentId}`} className="flex min-h-11 min-w-0 items-center font-semibold hover:text-green"><Person name={r.name} /></Link>
                <Holds row={r} most={most} text={text} />
              </div>
              <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-body-sm">
                <div className="flex justify-between gap-2"><dt className="text-text-muted">{text.colSold}</dt><dd>{rs(r.sold)}</dd></div>
                <div className="flex justify-between gap-2"><dt className="text-text-muted">{text.colCash}</dt><dd>{rs(r.periodCash)}</dd></div>
                <div className="flex justify-between gap-2"><dt className="text-text-muted">{text.colCommission}</dt><dd>{rs(r.periodCommission)}</dd></div>
                <div className="flex justify-between gap-2"><dt className="text-text-muted">{text.colHanded}</dt><dd>{rs(r.periodHanded)}</dd></div>
              </dl>
              <div className="text-body-sm"><span className="text-text-muted">{text.colLast}: </span><LastHandover row={r} now={now} warnDays={warnDays} dates={dates} text={text} /></div>
              {canConfirm && <PayAgent row={r} waiting={waiting.some((h) => h.agentId === r.agentId && h.direction === "to_agent")} text={text} />}
            </li>
          ))}
        </ul>
        <p className="mt-3 text-caption text-text-muted">{fill(text.pageNote, { days: warnDays })}</p>
      </section>
    </>
  );
}

type Text = Messages["agentMoney"];

/** What he holds now, with an orange bar against the agent who holds most; "owed" when the company owes him. */
function Holds({ row, most, text }: { row: AgentRow; most: number; text: Text }) {
  if (row.holds < 0) return <b className="shrink-0 text-body-sm whitespace-nowrap text-green">{fill(text.owedShort, { amount: rs(-row.holds) })}</b>;
  return (
    <span className="flex min-w-28 shrink-0 flex-col gap-1">
      <b className="text-body-sm whitespace-nowrap">{rs(row.holds)}</b>
      <span aria-hidden="true" className="block h-1.5 w-full overflow-hidden rounded-full bg-divider">
        <span className="block h-full rounded-full bg-tangerine" style={{ width: `${Math.max((row.holds / most) * 100, row.holds > 0 ? 4 : 0)}%` }} />
      </span>
    </span>
  );
}

/** "3 days ago" and four marks: orange from the warning day, red after it. */
function LastHandover({ row, now, warnDays, dates, text }: { row: AgentRow; now: Date; warnDays: number; dates: Dates; text: Text }) {
  const days = daysHolding(row, now);
  const tone = days > warnDays ? "bg-danger" : days >= warnDays ? "bg-tangerine" : "bg-green";
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <span className={`whitespace-nowrap ${days > warnDays ? "font-semibold text-danger" : ""}`}>
        {row.lastHandoverAt ? fill(text.daysAgo, { days: Math.floor((now.getTime() - new Date(row.lastHandoverAt).getTime()) / 86_400_000) }) : text.never}
        <span className="sr-only">{row.lastHandoverAt ? ` (${formatWhen(row.lastHandoverAt, dates)})` : ""}</span>
      </span>
      {row.holds > 0 && (
        <span aria-hidden="true" className="inline-flex gap-0.5">
          {[1, 2, 3, 4].map((d) => <span key={d} className={`size-2 rounded-full ${d <= days ? tone : "bg-divider"}`} />)}
        </span>
      )}
    </span>
  );
}

function PayAgent({ row, waiting, text }: { row: AgentRow; waiting: boolean; text: Text }) {
  if (row.holds >= 0 || waiting) return null;
  return <HandoverButton direction="to_agent" agentId={row.agentId} name={row.name} suggest={-row.holds} most={-row.holds} text={text} />;
}
