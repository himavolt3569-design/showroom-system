"use client";

import { Check, Clock, HandCoins, Wallet, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useRef, useState, useTransition, type ReactNode } from "react";
import { Steps } from "@/components/visual";
import { fill, type Messages } from "@/lib/i18n";
import { handoverMismatch } from "@/lib/agent-money-rules";
import { paisaToText, rsToPaisa } from "@/lib/product-rules";
import { Note } from "../inventory/categories/catalog-ui";
import { primaryButton, secondaryButton } from "../settings/staff/staff-ui";
import { rs } from "../suppliers/supplier-ui";
import { confirmHandover, startHandover, withdrawHandover, type HandoverProblem } from "./actions";

// Hand-overs (T52, T53; drawings "1 · Hand over" and "2 · Office: confirm a
// hand-over"). A bottom sheet on a phone. Each opening has its own id, so
// Send pressed twice starts one.

type Text = Messages["agentMoney"];

const input = "h-12 w-full rounded-control border border-input-border bg-surface px-4 text-body text-charcoal aria-invalid:border-danger md:h-11";
const sheet = "m-auto max-h-[calc(100dvh-2rem)] w-[min(32.5rem,calc(100vw-2rem))] overflow-y-auto rounded-card bg-surface p-5 text-charcoal shadow-sheet backdrop:bg-charcoal/40 max-sm:mb-0 max-sm:w-full max-sm:max-w-none max-sm:rounded-b-none md:p-6";

function Sheet({ label, buttonClass, buttonContent, children }: {
  label: string; buttonClass: string; buttonContent: ReactNode; children: (close: () => void) => ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [round, setRound] = useState(0);
  return (
    <>
      <button
        type="button"
        className={buttonClass}
        onClick={() => {
          setRound((r) => r + 1); // a fresh form each opening
          dialog.current?.showModal();
        }}
      >
        {buttonContent}
      </button>
      <dialog ref={dialog} aria-label={label} className={sheet}>
        {round > 0 && <SheetBody key={round} render={children} onClose={() => dialog.current?.close()} />}
      </dialog>
    </>
  );
}

function SheetBody({ render, onClose }: { render: (close: () => void) => ReactNode; onClose: () => void }) {
  return render(onClose);
}

function Head({ title, sub, onClose, text }: { title: string; sub?: string; onClose: () => void; text: Text }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-heading">{title}</h2>
        {sub && <p className="text-body-sm break-words text-text-muted">{sub}</p>}
      </div>
      <button type="button" onClick={onClose} aria-label={text.close} className="flex size-11 shrink-0 items-center justify-center rounded-control bg-surface-muted">
        <X size={20} strokeWidth={1.9} aria-hidden="true" />
      </button>
    </div>
  );
}

/**
 * "Hand over" (the agent, to the office) or "Pay <name>" (the office, to an
 * agent the company owes). The amount starts at what he holds (or is owed).
 */
export function HandoverButton({ direction, agentId, name, suggest, most, text }: {
  direction: "to_office" | "to_agent"; agentId?: string; name?: string; suggest: number; most: number | null; text: Text;
}) {
  const toOffice = direction === "to_office";
  const title = toOffice ? text.handOverTitle : fill(text.payTitle, { name: name ?? "" });
  return (
    <Sheet
      label={title}
      buttonClass={`${toOffice ? primaryButton : secondaryButton} h-12 w-full md:h-12`}
      buttonContent={<>
        {toOffice ? <HandCoins size={20} strokeWidth={1.9} aria-hidden="true" /> : <Wallet size={20} strokeWidth={1.9} aria-hidden="true" />}
        {toOffice ? text.handOver : fill(text.pay, { name: name ?? "" })}
      </>}
    >
      {(close) => <HandoverForm direction={direction} agentId={agentId} title={title} suggest={suggest} most={most} text={text} onClose={close} />}
    </Sheet>
  );
}

function HandoverForm({ direction, agentId, title, suggest, most, text, onClose }: {
  direction: "to_office" | "to_agent"; agentId?: string; title: string; suggest: number; most: number | null; text: Text; onClose: () => void;
}) {
  const id = useId();
  const router = useRouter();
  const [handoverId] = useState(() => crypto.randomUUID());
  const [amount, setAmount] = useState(suggest > 0 ? paisaToText(suggest) : "");
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<HandoverProblem | null>(null);
  const [pending, start] = useTransition();
  const toOffice = direction === "to_office";
  const paisa = rsToPaisa(amount);

  function send() {
    if (paisa === null || Number.isNaN(paisa) || paisa < 1) return setProblem("bad_amount");
    if (most !== null && paisa > most) return setProblem("over_owed");
    start(async () => {
      const result = await startHandover({ id: handoverId, direction, agentId, amountPaisa: paisa, note });
      if (!result.ok) {
        setProblem(result.problem);
        router.refresh();
        return;
      }
      onClose();
      router.refresh();
    });
  }

  return (
    <form noValidate className="flex flex-col gap-3.5" onSubmit={(e) => { e.preventDefault(); send(); }}>
      <Head title={title} onClose={onClose} text={text} />
      <Steps label={text.stepsLabel} at={0} steps={toOffice ? [text.stepSend, text.stepCount, text.stepConfirmed] : [text.stepPay, text.stepAgentConfirms, text.stepConfirmed]} />
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-amount`} className="text-label">{toOffice ? text.howMuch : text.howMuchPay}</label>
        <input id={`${id}-amount`} inputMode="decimal" autoComplete="off" value={amount}
          onChange={(e) => { setProblem(null); setAmount(e.target.value); }}
          aria-invalid={problem === "bad_amount" || problem === "over_owed" || undefined} className={input} />
        <p className="text-caption text-text-muted">{toOffice ? text.mayGiveLess : fill(text.mostPay, { amount: rs(most ?? 0) })}</p>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-note`} className="text-label">{text.note}</label>
        <input id={`${id}-note`} autoComplete="off" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder={toOffice ? text.notePlaceholder : undefined} className={input} />
      </div>
      <p className="text-body-sm text-text-muted">{toOffice ? text.handOverNote : text.payNote}</p>
      <div aria-live="polite">{problem && <Note note={{ good: false, text: fill(text.fails[problem], { amount: rs(most ?? 0) }) }} />}</div>
      <button type="submit" disabled={pending} className={`${primaryButton} h-12 md:h-12`}>
        <Check size={20} strokeWidth={1.9} aria-hidden="true" />
        {pending ? text.saving : fill(toOffice ? text.send : text.payButton, { amount: paisa && !Number.isNaN(paisa) ? rs(paisa) : "" })}
      </button>
    </form>
  );
}

/** A waiting hand-over: who sent it and when, with Withdraw for its starter. */
export function WaitingLine({ id, title, sub, canWithdraw, text }: { id: string; title: string; sub: string; canWithdraw: boolean; text: Text }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [problem, setProblem] = useState<HandoverProblem | null>(null);
  return (
    <div className="rounded-control bg-warning-bg px-3 py-2.5">
      <div className="flex items-center gap-3">
        <Clock size={20} strokeWidth={1.9} aria-hidden="true" className="shrink-0 text-warning" />
        <span className="min-w-0 flex-1 text-body-sm">
          <b className="block">{title}</b>
          <span className="block text-caption text-text-muted">{sub}</span>
        </span>
        {canWithdraw && (
          <button type="button" disabled={pending} className="min-h-11 shrink-0 px-2 text-body-sm font-semibold text-green disabled:opacity-60"
            onClick={() => start(async () => {
              const result = await withdrawHandover(id);
              if (!result.ok) setProblem(result.problem);
              router.refresh();
            })}>
            {text.withdraw}
          </button>
        )}
      </div>
      {problem && <Note note={{ good: false, text: text.fails[problem] }} />}
    </div>
  );
}

/**
 * Confirm what was counted: the office for an agent's hand-over (with the
 * red note when it doesn't match), the agent for money paid to him.
 */
export function ConfirmButton({ id, label, title, sub, sent, should, text }: {
  id: string; label: string; title: string; sub: string; sent: number; should: number | null; text: Text;
}) {
  return (
    <Sheet
      label={title}
      buttonClass={`${primaryButton} h-11 max-sm:w-full md:h-11`}
      buttonContent={<><Check size={20} strokeWidth={1.9} aria-hidden="true" />{label}</>}
    >
      {(close) => <ConfirmForm id={id} title={title} sub={sub} sent={sent} should={should} text={text} onClose={close} />}
    </Sheet>
  );
}

function ConfirmForm({ id, title, sub, sent, should, text, onClose }: {
  id: string; title: string; sub: string; sent: number; should: number | null; text: Text; onClose: () => void;
}) {
  const field = useId();
  const router = useRouter();
  const [counted, setCounted] = useState(paisaToText(sent));
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<HandoverProblem | null>(null);
  const [pending, start] = useTransition();
  const paisa = rsToPaisa(counted);
  const valid = paisa !== null && !Number.isNaN(paisa);
  const mismatch = valid && should !== null ? handoverMismatch({ sent, counted: paisa, should }) : null;

  function confirm() {
    if (!valid) return setProblem("bad_amount");
    start(async () => {
      const result = await confirmHandover(id, paisa, note);
      if (!result.ok) {
        setProblem(result.problem);
        router.refresh();
        return;
      }
      onClose();
      router.refresh();
    });
  }

  return (
    <form noValidate className="flex flex-col gap-3.5" onSubmit={(e) => { e.preventDefault(); confirm(); }}>
      <Head title={title} sub={sub} onClose={onClose} text={text} />
      <Steps label={text.stepsLabel} at={1} steps={[text.stepSend, text.stepCount, text.stepConfirmed]} />
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${field}-counted`} className="text-label">{text.counted}</label>
        <input id={`${field}-counted`} inputMode="decimal" autoComplete="off" value={counted}
          onChange={(e) => { setProblem(null); setCounted(e.target.value); }} aria-invalid={problem === "bad_amount" || undefined} className={input} />
      </div>
      {mismatch && (
        <p role="alert" className="rounded-control bg-danger-bg px-3 py-2.5 text-body-sm text-danger">
          {mismatch.short > 0 ? fill(text.shortNote, { amount: rs(mismatch.short) })
            : mismatch.over ? fill(text.overNote, { amount: rs(should ?? 0) }) : fill(text.moreNote, { amount: rs((paisa ?? 0) - sent) })}
        </p>
      )}
      {should !== null && (
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${field}-note`} className="text-label">{text.note}</label>
          <input id={`${field}-note`} autoComplete="off" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} className={input} />
        </div>
      )}
      <p className="text-body-sm text-text-muted">{text.confirmFinal}</p>
      <div aria-live="polite">{problem && <Note note={{ good: false, text: text.fails[problem] }} />}</div>
      <button type="submit" disabled={pending} className={`${primaryButton} h-12 md:h-12`}>
        <Check size={20} strokeWidth={1.9} aria-hidden="true" />
        {pending ? text.saving : fill(text.confirmButton, { amount: valid ? rs(paisa) : "" })}
      </button>
    </form>
  );
}
