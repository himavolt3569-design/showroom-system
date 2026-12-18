"use client";

import { Barcode, CalendarClock, CircleAlert, CircleCheck, Layers, Pencil, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useRef, useState, useTransition, type ReactNode } from "react";
import { ExpiryBadge } from "@/components/expiry-badge";
import { Select } from "@/components/select";
import type { Dates } from "@/lib/dates";
import { expiryState, formatExpiry, parseDay } from "@/lib/expiry";
import { fill, type Messages } from "@/lib/i18n";
import type { Batch } from "@/lib/batches";
import type { BatchForm, BatchProblem } from "@/lib/validation/batch";
import { ConfirmDialog } from "../../categories/catalog-ui";
import { primaryButton, secondaryButton } from "../../../settings/staff/staff-ui";
import { deleteBatch, saveBatch, type BatchReason } from "../batch-actions";
import { EmptyState } from "@/components/visual";

// The product page's Batches card (T12): each lot's batch number, expiry date
// (BS and AD) and warranty, with Expired / Expiring soon badges. People with
// "Add and edit products" or "Move stock" add, change and delete batches here;
// everyone else who sees the product only reads them.

type Text = Messages["expiry"];
export type BatchSize = { id: string; label: string };

const input =
  "h-12 w-full rounded-control border border-input-border bg-surface px-4 text-body text-charcoal aria-invalid:border-danger md:h-11";

export function BatchesCard({ sizes, batches, warnDays, today, canEdit, canPrint = false, dates, text }: {
  sizes: BatchSize[]; batches: Batch[]; warnDays: number;
  /** Nepal's date, "YYYY-MM-DD", from the server. */
  today: string;
  canEdit: boolean;
  /** "Print barcodes" (T16): each batch gets a "Print labels" link. */
  canPrint?: boolean;
  dates: Dates; text: Text;
}) {
  const router = useRouter();
  const id = useId();
  const empty = (): BatchForm & { id?: string } => ({ variantId: sizes.length === 1 ? sizes[0].id : "", batchNo: "", expiresOn: "", warrantyMonths: "" });
  const [form, setForm] = useState(empty);
  const [problems, setProblems] = useState<BatchProblem[]>([]);
  const [note, setNote] = useState<{ good: boolean; text: string } | null>(null);
  const [pending, startSaving] = useTransition();
  const [deleting, setDeleting] = useState<Batch | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const formBox = useRef<HTMLDivElement>(null);

  const todayDate = parseDay(today)!;
  const sizeLabel = new Map(sizes.map((s) => [s.id, s.label]));
  const field = (name: string) => `${id}-${name}`;
  const has = (p: BatchProblem) => problems.includes(p);
  const set = (patch: Partial<BatchForm>) => {
    setNote(null);
    setForm((f) => ({ ...f, ...patch }));
  };
  const reasonText = (reason: BatchReason) => text.reasons[reason];
  const expiryBs = parseDay(form.expiresOn);

  function submit() {
    startSaving(async () => {
      const result = await saveBatch(form);
      if (result.ok) {
        setNote({ good: true, text: form.id ? text.batchSaved : text.batchAdded });
        setProblems([]);
        setForm(empty());
        router.refresh();
        return;
      }
      setProblems(result.problems);
      setNote({ good: false, text: result.reason ? reasonText(result.reason) : result.problems.map((p) => text.problems[p]).join(" ") });
    });
  }

  function edit(batch: Batch) {
    setProblems([]);
    setNote(null);
    setForm({ id: batch.id, variantId: batch.variantId, batchNo: batch.batchNo, expiresOn: batch.expiresOn ?? "", warrantyMonths: batch.warrantyMonths ? String(batch.warrantyMonths) : "" });
    formBox.current?.scrollIntoView({ block: "center", behavior: "smooth" });
    formBox.current?.querySelector<HTMLInputElement>("input:not([type=hidden])")?.focus({ preventScroll: true });
  }

  return (
    <section aria-labelledby={field("title")} className="mt-4 rounded-card bg-surface p-5 shadow-card md:p-6">
      <h2 id={field("title")} className="flex items-center gap-2 text-heading">
        <CalendarClock size={22} strokeWidth={1.9} aria-hidden="true" className="text-green" />
        {text.batchesTitle}
      </h2>
      <p className="mt-1 text-body-sm text-text-muted">{fill(text.batchesText, { days: warnDays })}</p>

      {batches.length === 0 ? (
        <EmptyState icon={Layers} className="mt-4">{text.noBatches}</EmptyState>
      ) : (
        <ul className="mt-3">
          {batches.map((b) => {
            const day = b.expiresOn ? parseDay(b.expiresOn) : null;
            const where = day ? expiryState(day, todayDate, warnDays) : null;
            const name = b.batchNo;
            return (
              <li key={b.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-divider py-3 last:border-b-0">
                <span className="min-w-0 flex-1 basis-56">
                  <span className="block text-body font-semibold">
                    {b.batchNo}
                    <span className="ml-2 text-caption font-medium text-text-muted">{b.code}</span>
                  </span>
                  <span className="block text-caption text-text-muted">
                    {sizes.length > 1 && `${sizeLabel.get(b.variantId) ?? "—"} · `}
                    {day ? fill(text.expiresWhen, { date: formatExpiry(day, dates) }) : text.noExpiry}
                    {b.warrantyMonths && ` · ${fill(text.warrantyN, { months: b.warrantyMonths })}`}
                  </span>
                </span>
                {where && <ExpiryBadge state={where.state} daysLeft={where.daysLeft} text={text} />}
                {(canEdit || canPrint) && (
                  <span className="flex">
                    {canPrint && (
                      <Link
                        href={`/inventory/barcodes?code=${encodeURIComponent(b.code)}`}
                        aria-label={fill(text.printLabelsFor, { name: `${name} (${b.code})` })}
                        title={fill(text.printLabelsFor, { name: `${name} (${b.code})` })}
                        className="flex size-11 items-center justify-center rounded-control text-green hover:bg-green-tint md:size-9"
                      >
                        <Barcode size={17} strokeWidth={1.9} aria-hidden="true" />
                      </Link>
                    )}
                    {canEdit && (<>
                    <IconButton label={fill(text.editBatch, { name })} onClick={() => edit(b)}>
                      <Pencil size={17} strokeWidth={1.9} aria-hidden="true" />
                    </IconButton>
                    <IconButton
                      label={fill(text.deleteBatch, { name })}
                      danger
                      onClick={() => {
                        setDeleting(b);
                        dialog.current?.showModal();
                      }}
                    >
                      <Trash2 size={17} strokeWidth={1.9} aria-hidden="true" />
                    </IconButton>
                    </>)}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {canEdit && (
        <div ref={formBox} className="mt-4 rounded-card border border-divider p-4">
          <h3 className="text-body font-semibold">{form.id ? fill(text.editBatch, { name: batches.find((b) => b.id === form.id)?.batchNo ?? "" }) : text.addBatch}</h3>
          <form
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
            className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
          >
            {sizes.length > 1 && (
              <Field id={field("size")} label={text.batchSize}>
                <Select
                  id={field("size")}
                  options={sizes.map((s) => ({ value: s.id, label: s.label }))}
                  value={form.variantId}
                  onChange={(variantId) => set({ variantId })}
                  placeholder={text.pickSize}
                  invalid={has("noSize")}
                  disabled={Boolean(form.id)}
                />
              </Field>
            )}
            <Field id={field("no")} label={text.batchNo} hint={text.batchNoHint}>
              <input
                id={field("no")}
                autoComplete="off"
                maxLength={40}
                value={form.batchNo}
                onChange={(e) => set({ batchNo: e.target.value })}
                aria-invalid={has("badBatchNo") || undefined}
                className={input}
              />
            </Field>
            <Field
              id={field("expiry")}
              label={text.expiresOn}
              hint={expiryBs && dates.cal === "bs" ? fill(text.inBs, { date: formatExpiry(expiryBs, dates) }) : text.expiresOnHint}
            >
              <input
                id={field("expiry")}
                type="date"
                value={form.expiresOn}
                onChange={(e) => set({ expiresOn: e.target.value })}
                aria-invalid={has("badExpiry") || undefined}
                className={input}
              />
            </Field>
            <Field id={field("warranty")} label={text.warranty} hint={text.warrantyHint}>
              <input
                id={field("warranty")}
                inputMode="numeric"
                autoComplete="off"
                value={form.warrantyMonths}
                onChange={(e) => set({ warrantyMonths: e.target.value })}
                aria-invalid={has("badWarranty") || undefined}
                className={input}
              />
            </Field>
            <div className="flex flex-wrap gap-3 sm:col-span-2 lg:col-span-4">
              <button type="submit" disabled={pending} className={primaryButton}>
                {!form.id && <Plus size={19} strokeWidth={2} aria-hidden="true" />}
                {pending ? text.saving : form.id ? text.saveBatch : text.addBatch}
              </button>
              {form.id && (
                <button type="button" onClick={() => { setForm(empty()); setProblems([]); setNote(null); }} className={secondaryButton}>
                  {text.cancel}
                </button>
              )}
            </div>
          </form>
        </div>
      )}

      {note && (
        <p
          role={note.good ? "status" : "alert"}
          className={`mt-3 flex items-center gap-2 rounded-control px-4 py-3 text-body-sm ${note.good ? "bg-good-bg text-good" : "bg-danger-bg text-danger"}`}
        >
          {note.good ? <CircleCheck size={18} strokeWidth={2} aria-hidden="true" /> : <CircleAlert size={18} strokeWidth={2} aria-hidden="true" />}
          {note.text}
        </p>
      )}

      <ConfirmDialog
        dialog={dialog}
        title={text.deleteBatchTitle}
        body={fill(text.deleteBatchText, { name: deleting?.batchNo ?? "" })}
        confirm={text.delete}
        cancel={text.cancel}
        pending={pending}
        onConfirm={() =>
          startSaving(async () => {
            if (!deleting) return;
            const result = await deleteBatch(deleting.id);
            dialog.current?.close();
            if (result.ok) {
              if (form.id === deleting.id) setForm(empty());
              setNote({ good: true, text: text.batchDeleted });
              router.refresh();
            } else setNote({ good: false, text: reasonText(result.reason) });
            setDeleting(null);
          })
        }
      />
    </section>
  );
}

function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-label">{label}</label>
      {children}
      {hint && <p className="text-caption text-text-muted">{hint}</p>}
    </div>
  );
}

function IconButton({ label, danger = false, onClick, children }: { label: string; danger?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`flex size-11 items-center justify-center rounded-control md:size-9 ${danger ? "text-danger hover:bg-danger-bg" : "text-green hover:bg-green-tint"}`}
    >
      {children}
    </button>
  );
}
