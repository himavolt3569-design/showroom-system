"use client";

import { Check, HandCoins, Undo2, Wallet, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useRef, useState, useTransition, type ReactNode } from "react";
import { DateInput } from "@/components/date-input";
import { Select } from "@/components/select";
import { formatIsoDay, type Dates } from "@/lib/dates";
import { fill, type Messages } from "@/lib/i18n";
import { rsToPaisa } from "@/lib/product-rules";
import { paysBills, SHOP_METHODS, type ShopMethod } from "@/lib/shop-bill-rules";
import type { ShopPayment } from "@/lib/shop-bills";
import { Note } from "../../inventory/categories/catalog-ui";
import { ReasonDialog } from "../../purchase/reason-dialog";
import { primaryButton, secondaryButton } from "../../settings/staff/staff-ui";
import { rs } from "../../suppliers/supplier-ui";
import { cancelShopPayment, giveMoneyBack, takePayment, type ShopMoneyFail } from "./actions";
import { EmptyState } from "@/components/visual";

// Taking a shop's payment, and giving money back (T37), copying the drawings
// "Take payment" (laptop and phone). A bottom sheet on a phone. Each opening
// has its own id, so Save pressed twice saves one payment.

type Text = Messages["shopMoney"];
/** A bill that still owes, oldest first, for "This pays the oldest bill first". */
export type OwedBill = { code: string; stillOwed: number; lateDays: number };

const input = "h-12 w-full rounded-control border border-input-border bg-surface px-4 text-body text-charcoal aria-invalid:border-danger md:h-11";

export function PaymentDialog({ kind, shopId, shopName, owes, account, bills, today, dates, text, dateText }: {
  kind: "payment" | "given_back"; shopId: string; shopName: string; owes: number; account: number; bills: OwedBill[];
  today: string; dates: Dates; text: Text; dateText: Messages["dates"];
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [round, setRound] = useState(0);
  const pay = kind === "payment";

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setRound((r) => r + 1); // a fresh form, and a new id, each opening
          dialog.current?.showModal();
        }}
        className={`${secondaryButton} h-11.5 whitespace-nowrap max-sm:flex-1 max-sm:px-2 md:h-11.5`}
      >
        {pay ? <HandCoins size={20} strokeWidth={1.9} aria-hidden="true" /> : <Undo2 size={20} strokeWidth={1.9} aria-hidden="true" />}
        {pay ? text.takePayment : text.giveBack}
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={`${kind}-title`}
        className="m-auto max-h-[calc(100dvh-2rem)] w-[min(32.5rem,calc(100vw-2rem))] overflow-y-auto rounded-card bg-surface p-5 text-charcoal shadow-sheet backdrop:bg-charcoal/40 max-sm:mb-0 max-sm:w-full max-sm:max-w-none max-sm:rounded-b-none md:p-6"
      >
        {round > 0 && (
          <PaymentForm key={round} kind={kind} shopId={shopId} shopName={shopName} owes={owes} account={account} bills={bills}
            today={today} dates={dates} text={text} dateText={dateText} onClose={() => dialog.current?.close()} />
        )}
      </dialog>
    </>
  );
}

function PaymentForm({ kind, shopId, shopName, owes, account, bills, today, dates, text, dateText, onClose }: {
  kind: "payment" | "given_back"; shopId: string; shopName: string; owes: number; account: number; bills: OwedBill[];
  today: string; dates: Dates; text: Text; dateText: Messages["dates"]; onClose: () => void;
}) {
  const id = useId();
  const router = useRouter();
  const [paymentId] = useState(() => crypto.randomUUID());
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<ShopMethod>("cash");
  const [reference, setReference] = useState("");
  const [paidOn, setPaidOn] = useState(today);
  const [problem, setProblem] = useState<{ reason: ShopMoneyFail; detail: number | null } | null>(null);
  const [pending, start] = useTransition();
  const pay = kind === "payment";
  const most = pay ? owes : account;
  const paisa = rsToPaisa(amount);
  const reaches = pay && paisa !== null && paisa > 0 ? paysBills(Math.min(paisa, owes), bills) : [];
  const late = new Map(bills.map((b) => [b.code, b.lateDays]));
  const edit = (set: () => void) => {
    setProblem(null);
    set();
  };

  function save() {
    if (paisa === null || paisa < 1) return setProblem({ reason: "badAmount", detail: null });
    if (paisa > most) return setProblem({ reason: pay ? "overOwed" : "overAccount", detail: most });
    if (!paidOn) return setProblem({ reason: "badDate", detail: null });
    if (paidOn > today) return setProblem({ reason: "futureDate", detail: null });
    start(async () => {
      const p = { id: paymentId, shopId, paidOn, amountPaisa: paisa, method, reference: method === "cheque" && reference.trim() ? reference.trim() : undefined };
      const result = pay ? await takePayment(p) : await giveMoneyBack(p);
      if (!result.ok) {
        setProblem({ reason: result.reason, detail: result.detail });
        router.refresh();
        return;
      }
      onClose();
      router.refresh();
    });
  }

  const message = problem && fill(text.fails[problem.reason], { amount: rs(problem.detail ?? most) });

  return (
    <form
      noValidate
      className="flex flex-col gap-3.5"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id={`${kind}-title`} className="text-heading">{pay ? text.takePayment : text.giveBack}</h2>
          <p className="text-body-sm break-words text-text-muted">
            {fill(pay ? text.owesNow : text.weOweNow, { name: shopName, amount: rs(most) })}
          </p>
        </div>
        <button type="button" onClick={onClose} aria-label={text.close} className="flex size-11 shrink-0 items-center justify-center rounded-control bg-surface-muted">
          <X size={20} strokeWidth={1.9} aria-hidden="true" />
        </button>
      </div>

      <Field id={`${id}-amount`} label={text.amount}>
        <input id={`${id}-amount`} inputMode="decimal" autoComplete="off" value={amount} onChange={(e) => edit(() => setAmount(e.target.value))}
          aria-invalid={problem?.reason === "badAmount" || problem?.reason === "overOwed" || problem?.reason === "overAccount" || undefined} className={input} />
      </Field>
      <Field id={`${id}-method`} label={text.how}>
        <Select id={`${id}-method`} options={SHOP_METHODS.map((m) => ({ value: m, label: text.methods[m] }))}
          value={method} onChange={(m) => edit(() => setMethod(m as ShopMethod))} placeholder={text.how} />
      </Field>
      {method === "cheque" && (
        <Field id={`${id}-ref`} label={text.chequeNo}>
          <input id={`${id}-ref`} autoComplete="off" maxLength={60} value={reference} onChange={(e) => edit(() => setReference(e.target.value))} className={input} />
        </Field>
      )}
      <Field id={`${id}-date`} label={text.date}>
        <DateInput id={`${id}-date`} labelId={`${id}-date-label`} dates={dates} text={dateText} max={today} value={paidOn}
          onChange={(v) => edit(() => setPaidOn(v))} invalid={problem?.reason === "badDate" || problem?.reason === "futureDate" || undefined} className={input} />
      </Field>

      {pay && reaches.length > 0 && (
        <div aria-live="polite" className="flex flex-col gap-2 rounded-control bg-surface-muted px-3.5 py-3 text-body-sm">
          <p className="text-label font-semibold">{text.paysOldest}</p>
          {reaches.map((r) => (
            <p key={r.code} className="flex justify-between gap-3">
              <span>{r.code}{late.get(r.code) ? ` · ${fill(text.daysLate, { days: late.get(r.code)! })}` : ""}</span>
              <span className="whitespace-nowrap">{rs(r.pays)} · {r.left === 0 ? text.paidInFull : fill(text.leftOver, { amount: rs(r.left) })}</span>
            </p>
          ))}
          <p className="flex justify-between gap-3 border-t border-divider pt-2 font-semibold">
            <span>{text.owesAfter}</span>
            <span className="whitespace-nowrap">{rs(Math.max(owes - (paisa ?? 0), 0))}</span>
          </p>
        </div>
      )}

      <div aria-live="polite">{message && <Note note={{ good: false, text: message }} />}</div>
      <button type="submit" disabled={pending} className={`${primaryButton} h-12 md:h-12`}>
        <Check size={20} strokeWidth={1.9} aria-hidden="true" />
        {pending ? text.saving : pay ? text.savePayment : text.saveGiveBack}
      </button>
    </form>
  );
}

function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label id={`${id}-label`} htmlFor={id} className="text-label">{label}</label>
      {children}
    </div>
  );
}

/** The shop's payments and money given back, newest first, each with Cancel (needs "Cancel sales"). */
export function PaymentList({ payments, canCancel, dates, text }: { payments: ShopPayment[]; canCancel: boolean; dates: Dates; text: Text }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [chosen, setChosen] = useState<ShopPayment | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startCancelling] = useTransition();

  if (payments.length === 0) return <EmptyState icon={Wallet}>{text.noPayments}</EmptyState>;

  const how = (p: ShopPayment) =>
    [
      `${text.methods[p.method]}${p.reference ? ` ${p.reference}` : ""}`,
      p.billCode && !p.billCancelled ? fill(text.withBill, { code: p.billCode }) : null,
      formatIsoDay(p.paidOn, dates),
    ].filter(Boolean).join(" · ");

  return (
    <>
      <ul className="mt-1">
        {payments.map((p) => (
          <li key={p.id} className="flex items-center justify-between gap-2 border-b border-divider py-2.5 last:border-b-0">
            <span className="min-w-0">
              <span className={`block text-body-sm font-semibold ${p.cancelled ? "text-text-muted line-through decoration-1" : ""}`}>
                {p.kind === "given_back" ? fill(text.givenBackAmount, { amount: rs(p.amount) }) : rs(p.amount)}
              </span>
              <span className="block text-caption text-text-muted">{how(p)}</span>
              {p.billCode && p.billCancelled && <span className="block text-caption text-text-muted">{fill(text.onAccount, { code: p.billCode })}</span>}
              {p.byName && <span className="block text-caption text-text-muted">{fill(p.kind === "given_back" ? text.givenBy : text.takenBy, { name: p.byName })}</span>}
              {p.cancelled && <span className="block text-caption text-text-muted">{text.cancelled}{p.cancelReason ? `: ${p.cancelReason}` : ""}</span>}
            </span>
            {canCancel && !p.cancelled && (
              <button
                type="button"
                onClick={() => {
                  setChosen(p);
                  setError(null);
                  dialog.current?.showModal();
                }}
                aria-label={`${text.cancel}: ${rs(p.amount)}, ${formatIsoDay(p.paidOn, dates)}`}
                className="inline-flex h-11 shrink-0 items-center gap-1 rounded-control px-2.5 text-body-sm font-semibold text-danger hover:bg-danger-bg"
              >
                <X size={16} strokeWidth={2} aria-hidden="true" />
                {text.cancel}
              </button>
            )}
          </li>
        ))}
      </ul>
      <ReasonDialog
        dialog={dialog}
        title={fill(text.cancelTitle, { amount: chosen ? rs(chosen.amount) : "" })}
        body={chosen?.kind === "given_back" ? text.cancelGiveBackText : text.cancelText}
        label={text.why}
        confirm={pending ? text.cancelling : text.cancelPayment}
        keep={text.keep}
        pending={pending}
        error={error}
        onConfirm={(reason) =>
          startCancelling(async () => {
            if (!chosen) return;
            const result = await cancelShopPayment(chosen.id, reason);
            if (result.ok) {
              dialog.current?.close();
              router.refresh();
            } else setError(fill(text.fails[result.reason], { amount: "" }));
          })
        }
      />
    </>
  );
}
