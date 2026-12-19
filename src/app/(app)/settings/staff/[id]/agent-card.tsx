"use client";

import { CircleAlert } from "lucide-react";
import Link from "next/link";
import { useOptimistic, useState, useTransition, type FormEvent } from "react";
import type { AgentProblem } from "@/lib/agents";
import { fill, type Messages } from "@/lib/i18n";
import { SplitBar } from "@/components/visual";
import { setAgent, setAgentCommission } from "../actions";

/**
 * The Agent switch on a staff member's page (T46, drawing "Settings, Staff").
 * On: they get a bag and see only their own shops. Off is refused while the
 * bag holds goods or they still have shops; the refusal says what to do.
 * `bag` and `shops` are null while they aren't an agent.
 */
export function AgentCard({ profileId, bag, shops, pct, name, shopPct, text, moneyText }: {
  profileId: string;
  bag: { id: string; name: string; pieces: number } | null;
  shops: { count: number; owes: string } | null;
  /** His own commission % (T51); null = each product's own. */
  pct: number | null;
  name: string;
  /** The normal shop %, for the example bar. */
  shopPct: number;
  text: Messages["agents"];
  moneyText: Messages["agentMoney"];
}) {
  const [pending, startTransition] = useTransition();
  const [problem, setProblem] = useState<AgentProblem | null>(null);
  const [on, setOn] = useOptimistic(bag !== null);

  const flip = () => {
    const next = !on;
    setProblem(null);
    startTransition(async () => {
      setOn(next);
      const result = await setAgent(profileId, next);
      if (!result.ok) setProblem(result.problem);
    });
  };

  const shopsText = !shops || shops.count === 0 ? text.shopsNone
    : fill(shops.count === 1 ? text.shopsOne : text.shopsCount, { count: shops.count, amount: shops.owes });

  return (
    <section aria-labelledby="agent-title" aria-busy={pending || undefined} className="rounded-card bg-surface p-5 shadow-card md:p-6 lg:col-span-2">
      <div className="flex items-center gap-3.5">
        <div className="min-w-0 flex-1">
          <h2 id="agent-title" className="text-body font-semibold">{text.switchTitle}</h2>
          <p className="text-body-sm text-text-muted">{text.switchText}</p>
        </div>
        <button
          type="button" role="switch" aria-checked={on} aria-label={text.switchLabel} disabled={pending} onClick={flip}
          className="flex h-11 w-14 shrink-0 items-center justify-center disabled:cursor-wait"
        >
          <span aria-hidden="true" className={`relative h-7.5 w-13 rounded-full transition-colors duration-150 ${on ? "bg-green" : "bg-input-border"}`}>
            <span className={`absolute top-0.75 left-0.75 size-6 rounded-full bg-white shadow-card transition-transform duration-150 motion-reduce:transition-none ${on ? "translate-x-5.5" : ""}`} />
          </span>
        </button>
      </div>

      {bag && (
        <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
          <Link href={`/inventory/stock?place=${bag.id}&show=in`} className="rounded-control bg-surface-muted px-3 py-2.5 hover:bg-green-tint">
            <span className="block text-caption text-text-muted">{text.bag}</span>
            <b className="text-body-sm font-semibold">{fill(text.bagPieces, { name: bag.name, count: bag.pieces.toLocaleString("en-IN") })}</b>
          </Link>
          <Link href={`/branches?agent=${profileId}`} className="rounded-control bg-surface-muted px-3 py-2.5 hover:bg-green-tint">
            <span className="block text-caption text-text-muted">{text.shops}</span>
            <b className="text-body-sm font-semibold">{shopsText}</b>
          </Link>
        </div>
      )}

      {bag && <CommissionBox profileId={profileId} pct={pct} name={name} shopPct={shopPct} text={moneyText} />}

      {problem ? (
        <p role="alert" className="mt-3 flex gap-2 rounded-control bg-warning-bg px-3 py-2.5 text-body-sm text-warning">
          <CircleAlert size={18} strokeWidth={1.9} aria-hidden="true" className="mt-0.5 shrink-0" />
          {text.fails[problem]}
        </p>
      ) : bag && (
        <p className="mt-3 text-caption text-text-muted">{text.offNote}</p>
      )}
    </section>
  );
}

/** "Agent's commission %" (T51, drawing "Settings → Staff"): % of MRP on his new bills; empty = each product's own. */
function CommissionBox({ profileId, pct, name, shopPct, text }: {
  profileId: string; pct: number | null; name: string; shopPct: number; text: Messages["agentMoney"];
}) {
  const [value, setValue] = useState(pct === null ? "" : String(pct));
  const [state, setState] = useState<"idle" | "saved" | "bad_pct" | "failed">("idle");
  const [pending, startTransition] = useTransition();
  const save = (e: FormEvent) => {
    e.preventDefault();
    setState("idle");
    startTransition(async () => {
      const result = await setAgentCommission(profileId, value);
      setState(result.ok ? "saved" : result.problem === "bad_pct" ? "bad_pct" : "failed");
    });
  };
  // The example: an item with MRP Rs 200, split between the shop, him and the company.
  const typed = Number(value);
  const agentPct = value.trim() !== "" && Number.isFinite(typed) && typed >= 0 && typed <= 100 ? typed : 0;
  const shop = Math.round(200 * shopPct) / 100;
  const agent = Math.round(200 * agentPct) / 100;
  const company = Math.max(200 - shop - agent, 0);
  const rupees = (n: number) => `Rs ${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

  return (
    <form onSubmit={save} className="mt-4 border-t border-divider pt-4">
      <label htmlFor="agent-pct" className="block text-body-sm font-semibold">{text.pctLabel}</label>
      <div className="mt-1.5 flex flex-wrap items-center gap-2.5">
        <input
          id="agent-pct" inputMode="decimal" value={value} maxLength={6}
          onChange={(e) => { setValue(e.target.value); setState("idle"); }}
          aria-describedby="agent-pct-hint" aria-invalid={state === "bad_pct" || undefined}
          className="h-11 w-24 rounded-control border border-input-border bg-white px-3 text-body"
        />
        <span id="agent-pct-hint" className="text-body-sm text-text-muted">{text.pctHint}</span>
        <button type="submit" disabled={pending} className="ml-auto h-11 rounded-control bg-green px-5 font-semibold text-white disabled:cursor-wait disabled:opacity-70">
          {pending ? text.saving : text.save}
        </button>
      </div>
      <p aria-live="polite" className="mt-1.5 text-body-sm empty:hidden">
        {state === "saved" && <span className="text-good">{text.saved}</span>}
        {state === "bad_pct" && <span className="text-danger">{text.badPct}</span>}
        {state === "failed" && <span className="text-danger">{text.failed}</span>}
      </p>
      <div className="mt-3">
        <SplitBar label={text.pctExample} parts={[
          { label: text.pctShop, value: shop, tone: "blue", text: rupees(shop) },
          { label: name, value: agent, tone: "orange", text: rupees(agent) },
          { label: text.pctCompany, value: company, tone: "green", text: rupees(company) },
        ]} />
      </div>
      <p className="mt-2 text-caption text-text-muted">{text.pctNote}</p>
    </form>
  );
}
