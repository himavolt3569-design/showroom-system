import { ChevronDown } from "lucide-react";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { Person, Title } from "@/components/visual";
import { loadAgentMoney } from "@/lib/agent-money";
import { getCurrentUser } from "@/lib/auth";
import { messagesFor } from "@/lib/i18n";
import { getDates } from "@/lib/i18n-server";
import { can } from "@/lib/permissions";
import { isUuid } from "@/lib/staff";
import { BackLink } from "../../suppliers/supplier-ui";
import { CashActions, CashCard, MoneyList } from "../money-ui";

// One agent's money (T52, drawing "1 · My money"): his number, then every cash
// payment, commission and hand-over, newest first, with "with you" after each.
// The agent opens only his own; the office needs "See agent money". Anyone
// else, or another agent, gets "not found" (agent_balances() decides).

const SHOWN = 30;

export default function AgentMoneyPage({ params }: PageProps<"/agent-money/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <AgentMoneyContent params={params} />
    </Suspense>
  );
}

async function AgentMoneyContent({ params }: Pick<PageProps<"/agent-money/[id]">, "params">) {
  const [{ id }, me, dates] = await Promise.all([params, getCurrentUser(), getDates()]);
  if (!isUuid(id)) notFound();
  const [money, canConfirm] = await Promise.all([loadAgentMoney(id), can("cash.confirm_handover")]);
  if (!money) notFound();
  const text = messagesFor(dates.lang).agentMoney;
  const mine = id === me.id;

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-3.5">
      <BackLink href={mine ? "/" : "/agent-money"} text={mine ? text.backHome : text.backAll} />
      <Title path="/agent-money" className="text-title">{mine ? text.myMoney : <Person name={money.balance.name} size="md" />}</Title>
      <CashCard balance={money.balance} dates={dates} text={text}>
        <CashActions balance={money.balance} waiting={money.waiting} meId={me.id} canConfirm={canConfirm} dates={dates} text={text} />
      </CashCard>
      <section aria-labelledby="money-lines" className="rounded-card bg-surface p-4 shadow-card">
        <h2 id="money-lines" className="text-heading">{text.whatHappened}</h2>
        <MoneyList lines={money.lines.slice(0, SHOWN)} dates={dates} text={text} />
        {money.lines.length > SHOWN && (
          <details className="group">
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1 text-body-sm font-medium text-green group-open:hidden">
              {text.showOlder}<ChevronDown size={16} strokeWidth={1.9} aria-hidden="true" />
            </summary>
            <MoneyList lines={money.lines.slice(SHOWN)} dates={dates} text={text} />
          </details>
        )}
        <p className="mt-2 text-caption text-text-muted">{text.listNote}</p>
      </section>
    </div>
  );
}
