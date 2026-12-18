"use client";

import { CircleAlert, CircleCheck, Wallet, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useRef, useState, useTransition, type ReactNode } from "react";
import { DateInput } from "@/components/date-input";
import { Select } from "@/components/select";
import type { Dates } from "@/lib/dates";
import { fill, type Messages } from "@/lib/i18n";
import { rsToPaisa } from "@/lib/product-rules";
import type { Payment } from "@/lib/purchases";
import { PAY_METHODS, type PaymentForm, type PaymentProblem } from "@/lib/validation/purchase";
import { ReasonDialog } from "../../purchase/reason-dialog";
import { primaryButton } from "../../settings/staff/staff-ui";
import { cancelPayment, savePayment } from "../actions";
import { dayLabel, rs } from "../supplier-ui";
import { EmptyState, Person } from "@/components/visual";

// A supplier's payments (T15): "Record a payment" and the list, each with
// Cancel (a payment is never changed: cancel it and enter it again).

type Text = Messages["suppliers"];
type Row = Payment & { byName: string | null };

const input =
  "h-12 w-full rounded-control border border-input-border bg-surface px-4 text-body text-charcoal aria-invalid:border-danger md:h-11";

export function PaymentPanel({ supplierId, canPay, today, payments, dates, text, dateText }: {
  supplierId: string; canPay: boolean; today: string; payments: Row[]; dates: Dates; text: Text; dateText: Messages["dates"];
}) {
  return (
    <section aria-labelledby="payments" className="mt-4 rounded-card bg-surface p-4 shadow-card md:p-5">
      {canPay && <PayForm supplierId={supplierId} today={today} dates={dates} text={text} dateText={dateText} />}
      <h2 id="payments" className={`text-heading ${canPay ? "mt-6 border-t border-divider pt-4" : ""}`}>{text.paymentsTitle}</h2>
      {payments.length === 0 ? (
        <EmptyState icon={Wallet}>{text.noPayments}</EmptyState>
      ) : (
        <PaymentList payments={payments} dates={dates} text={text} />
      )}
    </section>
  );
}

function PayForm({ supplierId, today, dates, text, dateText }: { supplierId: string; today: string; dates: Dates; text: Text; dateText: Messages["dates"] }) {
  const router = useRouter();
  const id = useId();
  const blank: PaymentForm = { supplierId, paidOn: today, amount: "", method: "cash", reference: "", note: "" };
  const [form, setForm] = useState<PaymentForm>(blank);
  const [problems, setProblems] = useState<PaymentProblem[]>([]);
  const [note, setNote] = useState<{ good: boolean; text: string } | null>(null);
  const [pending, startSaving] = useTransition();
  const has = (...p: PaymentProblem[]) => p.some((x) => problems.includes(x)) || undefined;
  const set = (patch: Partial<PaymentForm>) => {
    setNote(null);
    setForm((f) => ({ ...f, ...patch }));
  };
  const bs = dates.cal === "bs";

  function submit() {
    startSaving(async () => {
      const result = await savePayment(form);
      if (result.ok) {
        setNote({ good: true, text: fill(text.paySaved, { amount: rs(rsToPaisa(form.amount) ?? 0) }) });
        setProblems([]);
        setForm(blank);
        router.refresh();
        return;
      }
      setProblems(result.problems);
      setNote({
        good: false,
        text: result.reason ? text.fails[result.reason === "nameTaken" ? "failed" : result.reason] : result.problems.map((p) => text.payProblems[p]).join(" "),
      });
    });
  }

  return (
    <>
      <h2 className="text-heading">{text.payTitle}</h2>
      <p className="text-body-sm text-text-muted">{text.payText}</p>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
        className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        {/* BS: three dropdowns need two columns. */}
        <Field id={`${id}-date`} label={text.paidOn} className={bs ? "sm:col-span-2" : ""}>
          <DateInput id={`${id}-date`} labelId={`${id}-date-label`} dates={dates} text={dateText} max={today} value={form.paidOn} onChange={(paidOn) => set({ paidOn })}
            invalid={has("badDate", "futureDate")} className={input} />
        </Field>
        <Field id={`${id}-amount`} label={text.amount}>
          <input id={`${id}-amount`} inputMode="decimal" autoComplete="off" value={form.amount} onChange={(e) => set({ amount: e.target.value })}
            aria-invalid={has("badAmount")} className={input} />
        </Field>
        <Field id={`${id}-method`} label={text.method}>
          <Select id={`${id}-method`} options={PAY_METHODS.map((m) => ({ value: m, label: text.methods[m] }))}
            value={form.method} onChange={(method) => set({ method })} placeholder={text.pickMethod} invalid={has("badMethod")} />
        </Field>
        <Field id={`${id}-ref`} label={text.reference}>
          <input id={`${id}-ref`} autoComplete="off" maxLength={60} value={form.reference} onChange={(e) => set({ reference: e.target.value })}
            aria-invalid={has("badReference")} className={input} />
        </Field>
        <Field id={`${id}-note`} label={text.note} className={`sm:col-span-2 ${bs ? "lg:col-span-2" : "lg:col-span-3"}`}>
          <input id={`${id}-note`} autoComplete="off" maxLength={300} value={form.note} onChange={(e) => set({ note: e.target.value })}
            aria-invalid={has("badNote")} className={input} />
        </Field>
        <div className="flex items-end">
          <button type="submit" disabled={pending} className={primaryButton}>
            <Wallet size={19} strokeWidth={2} aria-hidden="true" />
            {pending ? text.saving : text.savePay}
          </button>
        </div>
      </form>
      {note && (
        <p role={note.good ? "status" : "alert"}
          className={`mt-3 flex items-center gap-2 rounded-control px-4 py-3 text-body-sm ${note.good ? "bg-good-bg text-good" : "bg-danger-bg text-danger"}`}>
          {note.good ? <CircleCheck size={18} strokeWidth={2} aria-hidden="true" /> : <CircleAlert size={18} strokeWidth={2} aria-hidden="true" />}
          {note.text}
        </p>
      )}
    </>
  );
}

function PaymentList({ payments, dates, text }: { payments: Row[]; dates: Dates; text: Text }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [chosen, setChosen] = useState<Row | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startCancelling] = useTransition();
  const method = (p: Row) => `${text.methods[p.method]}${p.reference ? ` · ${p.reference}` : ""}`;

  const cancelButton = (p: Row) =>
    p.cancelledAt ? (
      <span className="text-caption text-text-muted">{text.cancelled}</span>
    ) : (
      <button
        type="button"
        onClick={() => {
          setChosen(p);
          setError(null);
          dialog.current?.showModal();
        }}
        aria-label={`${text.cancelPayment}: ${rs(p.amount)}, ${dayLabel(p.paidOn, dates)}`}
        className="inline-flex h-11 items-center gap-1 rounded-control px-2 text-body-sm font-medium text-danger hover:bg-danger-bg md:h-9"
      >
        <X size={16} strokeWidth={2} aria-hidden="true" />
        {text.cancelPayment}
      </button>
    );
  const struck = (p: Row) => (p.cancelledAt ? "text-text-muted line-through decoration-1" : "");

  return (
    <>
      <div className="mt-2.5 overflow-x-auto max-md:hidden">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="bg-surface-muted text-label font-semibold whitespace-nowrap">
              <th className="px-3.5 py-2">{text.colPaidOn}</th>
              <th className="px-2.5 py-2 text-right">{text.colAmount}</th>
              <th className="px-2.5 py-2">{text.colMethod}</th>
              <th className="px-2.5 py-2">{text.note}</th>
              <th className="px-2.5 py-2">{text.colBy}</th>
              <th className="px-2.5 py-2" />
            </tr>
          </thead>
          <tbody>
            {payments.map((p) => (
              <tr key={p.id} className="border-b border-divider text-body-sm last:border-b-0">
                <td className="px-3.5 py-2 whitespace-nowrap">{dayLabel(p.paidOn, dates)}</td>
                <td className={`px-2.5 py-2 text-right font-semibold whitespace-nowrap ${struck(p)}`}>{rs(p.amount)}</td>
                <td className="px-2.5 py-2">{method(p)}</td>
                <td className="px-2.5 py-2 text-caption text-text-muted">
                  {p.note ?? "—"}
                  {p.cancelReason && <span className="block">{text.cancelled}: {p.cancelReason}</span>}
                </td>
                <td className="px-2.5 py-2 whitespace-nowrap">{p.byName ? <Person name={p.byName} /> : "—"}</td>
                <td className="px-2.5 py-2 text-right">{cancelButton(p)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ul className="mt-2 md:hidden">
        {payments.map((p) => (
          <li key={p.id} className="flex items-start justify-between gap-3 border-b border-divider py-2.5 last:border-b-0">
            <span className="min-w-0">
              <span className={`block text-body-sm font-semibold ${struck(p)}`}>{rs(p.amount)}</span>
              <span className="block text-caption text-text-muted">{method(p)} · {dayLabel(p.paidOn, dates)}</span>
              {p.note && <span className="block text-caption text-text-muted">{p.note}</span>}
              {p.cancelReason && <span className="block text-caption text-text-muted">{text.cancelled}: {p.cancelReason}</span>}
            </span>
            {cancelButton(p)}
          </li>
        ))}
      </ul>

      <ReasonDialog
        dialog={dialog}
        title={fill(text.cancelPaymentTitle, { amount: chosen ? rs(chosen.amount) : "" })}
        body={text.cancelPaymentText}
        label={text.why}
        confirm={text.cancelPayment}
        keep={text.cancel}
        pending={pending}
        error={error}
        onConfirm={(reason) =>
          startCancelling(async () => {
            if (!chosen) return;
            const result = await cancelPayment(chosen.id, reason);
            if (result.ok) {
              dialog.current?.close();
              router.refresh();
            } else setError(text.fails[result.reason === "nameTaken" ? "failed" : result.reason]);
          })
        }
      />
    </>
  );
}

function Field({ id, label, hint, className = "", children }: { id: string; label: string; hint?: string; className?: string; children: ReactNode }) {
  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      <label id={`${id}-label`} htmlFor={id} className="text-label">{label}</label>
      {children}
      {hint && <p className="text-caption text-text-muted">{hint}</p>}
    </div>
  );
}
