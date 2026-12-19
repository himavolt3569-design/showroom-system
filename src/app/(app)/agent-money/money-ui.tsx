import { ArrowDownLeft, ArrowUpRight, Ban, Clock, HandCoins, Undo2, Wallet } from "lucide-react";
import type { ReactNode } from "react";
import { SplitBar } from "@/components/visual";
import type { AgentBalance } from "@/lib/agent-money";
import type { Handover, MoneyLine } from "@/lib/agent-money-rules";
import { formatWhen, type Dates } from "@/lib/dates";
import { fill, type Messages } from "@/lib/i18n";
import { rs } from "../suppliers/supplier-ui";
import { ConfirmButton, HandoverButton, WaitingLine } from "./handover-dialog";

// Agent money's pictures (T52, drawings "1 · Agent's Home" and "1 · My money"),
// shared by his Home, his money page and the office's (T53).

type Text = Messages["agentMoney"];

/** "Cash with you Rs X" (or "The company owes you Rs X") and where his cash went. */
export function CashCard({ balance, title, dates, text, children }: {
  balance: AgentBalance; title?: ReactNode; dates: Dates; text: Text; children?: ReactNode;
}) {
  const owed = balance.holds < 0;
  return (
    <section aria-labelledby="cash-with-you" className="flex flex-col gap-3 rounded-card bg-surface p-4 shadow-card">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="cash-with-you" className="text-heading">{title ?? (owed ? text.companyOwes : text.withYou)}</h2>
        <b className={`text-title ${owed ? "text-green" : ""}`}>{rs(Math.abs(balance.holds))}</b>
      </div>
      {balance.cash > 0 && (
        <SplitBar label={fill(text.whereItWent, { amount: rs(balance.cash) })} parts={[
          { label: text.commission, value: balance.earned, tone: "orange", text: rs(balance.earned) },
          { label: text.handedOver, value: balance.toOffice, tone: "green", text: rs(balance.toOffice) },
          { label: text.withYouShort, value: Math.max(balance.holds, 0), tone: "blue", text: rs(Math.max(balance.holds, 0)) },
        ]} />
      )}
      <p className="text-caption text-text-muted">
        {balance.lastHandoverAt ? fill(text.lastHandover, { when: formatWhen(balance.lastHandoverAt, dates) }) : text.noHandoverYet}
      </p>
      {children}
    </section>
  );
}

const LOOK: Record<MoneyLine["kind"], { icon: typeof Wallet; tone: string }> = {
  cash: { icon: ArrowDownLeft, tone: "bg-card-blue-box text-card-blue-ink" },
  commission: { icon: ArrowUpRight, tone: "bg-card-sand-box text-card-sand-ink" },
  to_office: { icon: HandCoins, tone: "bg-green-tint text-green" },
  to_agent: { icon: Wallet, tone: "bg-green-tint text-green" },
  waiting: { icon: Clock, tone: "bg-warning-bg text-warning" },
  withdrawn: { icon: Undo2, tone: "bg-surface-muted text-text-muted" },
  cancelled: { icon: Ban, tone: "bg-danger-bg text-danger" },
};

/** Newest first: what happened, the amount, and "with you" after it. */
export function MoneyList({ lines, dates, text }: { lines: MoneyLine[]; dates: Dates; text: Text }) {
  if (lines.length === 0) return <p className="py-6 text-center text-body-sm text-text-muted">{text.nothingYet}</p>;
  const when = (at: string) => (at ? formatWhen(at, dates) : "—");
  const words = (l: MoneyLine): [string, string] => {
    const h = l.handover;
    switch (l.kind) {
      case "cash": return [fill(text.lineCash, { code: l.code ?? text.onAccount }), `${l.shop} · ${when(l.at)}`];
      case "cancelled": return [fill(text.lineCash, { code: l.code ?? text.onAccount }), fill(text.lineCancelled, { shop: l.shop ?? "" })];
      case "commission": return [fill(text.lineCommission, { code: l.code ?? "" }), `${l.shop} · ${when(l.at)}`];
      case "to_office": return [text.lineHandover, fill(text.lineConfirmed, { when: when(l.at), name: h?.by ?? "—", amount: rs(h?.counted ?? 0) })];
      case "to_agent": return [text.linePaid, fill(text.lineConfirmedByYou, { when: when(l.at), name: h?.startedBy ?? "—" })];
      case "waiting": return [h?.direction === "to_agent" ? text.linePaid : text.lineHandover, fill(text.lineWaiting, { when: when(h?.at ?? l.at) })];
      case "withdrawn": return [h?.direction === "to_agent" ? text.linePaid : text.lineHandover, fill(text.lineWithdrawn, { when: when(l.at) })];
    }
  };
  const shown = (l: MoneyLine) => {
    if (l.kind === "waiting" || l.kind === "withdrawn") return rs(l.handover?.sent ?? 0);
    if (l.kind === "cancelled") return "—";
    return `${l.amount < 0 ? "− " : "+ "}${rs(Math.abs(l.amount))}`;
  };
  return (
    <ul className="divide-y divide-divider">
      {lines.map((l, i) => {
        const { icon: Icon, tone } = LOOK[l.kind];
        const [what, sub] = words(l);
        return (
          <li key={i} className="flex items-center gap-3 py-2.5">
            <span aria-hidden="true" className={`flex size-9 shrink-0 items-center justify-center rounded-full ${tone}`}><Icon size={18} strokeWidth={1.9} /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-body-sm font-semibold">{what}</span>
              <span className={`block text-caption ${l.kind === "cancelled" ? "text-danger" : "text-text-muted"}`}>{sub}</span>
            </span>
            <span className="text-right text-body-sm whitespace-nowrap">
              <b className={l.kind === "waiting" ? "text-warning" : l.kind === "withdrawn" || l.kind === "cancelled" ? "font-medium text-text-muted line-through" : ""}>{shown(l)}</b>
              {l.left !== null && <span className="block text-caption text-text-muted">{fill(text.leftAfter, { amount: rs(l.left) })}</span>}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * What can be done now, under the card: for the agent, Hand over (or his
 * waiting one with Withdraw) and "I got it: Confirm" for money paid to him;
 * for the office (T53), Confirm his hand-over and Pay him when owed.
 */
export function CashActions({ balance, waiting, meId, canConfirm, dates, text }: {
  balance: AgentBalance; waiting: Handover[]; meId: string; canConfirm: boolean; dates: Dates; text: Text;
}) {
  const mine = balance.agentId === meId;
  const toOffice = waiting.find((h) => h.direction === "to_office");
  const toAgent = waiting.find((h) => h.direction === "to_agent");
  const sent = (h: Handover) => fill(text.sentWhen, { when: formatWhen(h.at, dates), name: h.startedBy ?? "—" });
  return (
    <div className="flex flex-col gap-2.5">
      {toOffice && (
        <>
          <WaitingLine id={toOffice.id} title={fill(text.waitingTitle, { amount: rs(toOffice.sent) })} sub={mine ? text.waitingSub : sent(toOffice)} canWithdraw={mine} text={text} />
          {!mine && canConfirm && (
            <ConfirmButton id={toOffice.id} label={text.confirm} title={fill(text.confirmTitle, { name: balance.name })}
              sub={fill(text.confirmSub, { amount: rs(toOffice.sent), when: formatWhen(toOffice.at, dates) })}
              sent={toOffice.sent} should={balance.holds} text={text} />
          )}
        </>
      )}
      {toAgent && (
        <>
          <WaitingLine id={toAgent.id} title={fill(mine ? text.paidToYou : text.paidTo, { amount: rs(toAgent.sent), name: balance.name })}
            sub={mine ? fill(text.paidBy, { name: toAgent.startedBy ?? "—" }) : sent(toAgent)} canWithdraw={toAgent.startedById === meId} text={text} />
          {mine && (
            <ConfirmButton id={toAgent.id} label={fill(text.gotIt, { amount: rs(toAgent.sent) })} title={text.gotItTitle}
              sub={fill(text.paidBy, { name: toAgent.startedBy ?? "—" })} sent={toAgent.sent} should={null} text={text} />
          )}
        </>
      )}
      {mine && !toOffice && balance.holds > 0 && <HandoverButton direction="to_office" suggest={balance.holds} most={null} text={text} />}
      {!mine && canConfirm && !toAgent && balance.holds < 0 && (
        <HandoverButton direction="to_agent" agentId={balance.agentId} name={balance.name} suggest={-balance.holds} most={-balance.holds} text={text} />
      )}
    </div>
  );
}
