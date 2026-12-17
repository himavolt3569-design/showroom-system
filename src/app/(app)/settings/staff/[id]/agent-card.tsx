"use client";

import { CircleAlert } from "lucide-react";
import Link from "next/link";
import { useOptimistic, useState, useTransition } from "react";
import type { AgentProblem } from "@/lib/agents";
import { fill, type Messages } from "@/lib/i18n";
import { setAgent } from "../actions";

/**
 * The Agent switch on a staff member's page (T46, drawing "Settings, Staff").
 * On: they get a bag and see only their own shops. Off is refused while the
 * bag holds goods or they still have shops; the refusal says what to do.
 * `bag` and `shops` are null while they aren't an agent.
 */
export function AgentCard({ profileId, bag, shops, text }: {
  profileId: string;
  bag: { id: string; name: string; pieces: number } | null;
  shops: { count: number; owes: string } | null;
  text: Messages["agents"];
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
