"use client";

import { CircleAlert, Plus, Save, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition, type ReactNode } from "react";
import { DateInput } from "@/components/date-input";
import { Select } from "@/components/select";
import { TypeOrPick } from "@/components/type-or-pick";
import type { NamedOption } from "@/lib/catalog-rules";
import { formatDay, type Dates } from "@/lib/dates";
import { formatExpiry, parseDay } from "@/lib/expiry";
import { formatRs } from "@/lib/format";
import { fill, type Messages } from "@/lib/i18n";
import { rsToPaisa } from "@/lib/product-rules";
import { billTotals } from "@/lib/purchase-rules";
import type { PurchaseBatch, PurchaseSize } from "@/lib/purchases";
import { isEmptyRow, type BillForm as Form, type BillItemForm, type BillProblem, type ItemProblem } from "@/lib/validation/purchase";
import { primaryButton, secondaryButton } from "../../settings/staff/staff-ui";
import { quickAddSupplier } from "../../suppliers/actions";
import { saveBill, type BillFail } from "../actions";

// The New purchase bill form (T15). No mockup has it, so it copies the Stock
// in form (fields in a grid, themed dropdowns) with one box per item. Totals
// are worked out as the person types (src/lib/purchase-rules.ts); the database
// works them out again when it saves.

type Text = Messages["purchase"];
type Row = BillItemForm & { key: number };

const input =
  "h-12 w-full rounded-control border border-input-border bg-surface px-4 text-body text-charcoal aria-invalid:border-danger md:h-11";

const rs = (paisa: number) => formatRs(paisa / 100);
const blankRow = (key: number): Row => ({ key, variantId: "", batch: "", newBatchNo: "", newExpiresOn: "", newWarranty: "", qty: "", unitCost: "" });

export function BillForm({ suppliers, start, sizes, batches, costs, today, place, dates, text, dateText, stockText }: {
  suppliers: NamedOption[];
  start: NamedOption | null;
  sizes: PurchaseSize[];
  batches: PurchaseBatch[];
  /** Prem Sir's own cost per size id, in paisa (empty for anyone else). */
  costs: Record<string, number | null>;
  today: string;
  place: string;
  dates: Dates;
  text: Text;
  dateText: Messages["dates"];
  stockText: Messages["stock"];
}) {
  const router = useRouter();
  const id = useId();
  const [options, setOptions] = useState(suppliers);
  const [supplier, setSupplier] = useState<NamedOption | null>(start);
  const [head, setHead] = useState({ billNo: "", billDate: today, discount: "", withVat: false, note: "" });
  const [rows, setRows] = useState<Row[]>([blankRow(0)]);
  const [nextKey, setNextKey] = useState(1);
  const [problems, setProblems] = useState<BillProblem[]>([]);
  const [rowProblems, setRowProblems] = useState<Map<number, ItemProblem[]>>(new Map());
  const [fail, setFail] = useState<string | null>(null);
  const [pending, startSaving] = useTransition();

  const has = (...p: BillProblem[]) => p.some((x) => problems.includes(x)) || undefined;
  const clear = () => setFail(null);
  const setRow = (key: number, patch: Partial<BillItemForm>) => {
    clear();
    setRows((list) => list.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  };

  // Live totals from the rows that make sense so far.
  const lines = rows.map((r) => {
    const qty = /^\d+$/.test(r.qty.trim()) ? Number(r.qty.trim()) : 0;
    const cost = rsToPaisa(r.unitCost);
    return { qty, unitCost: cost && !Number.isNaN(cost) ? cost : 0 };
  });
  const discount = rsToPaisa(head.discount);
  const totals = billTotals(lines, discount && !Number.isNaN(discount) ? discount : 0, head.withVat);
  const bs = dates.cal === "bs";

  function submit() {
    const form: Form = { supplierId: supplier?.id ?? "", ...head, items: rows };
    startSaving(async () => {
      const result = await saveBill(form);
      if (result.ok) {
        router.push(`/purchase/${result.id}`);
        return;
      }
      setProblems(result.problems);
      // itemProblems lines up with the rows that aren't empty.
      const filled = rows.filter((r) => !isEmptyRow(r));
      setRowProblems(new Map(filled.map((r, i) => [r.key, result.itemProblems[i] ?? []])));
      const says = [
        ...result.problems.map((p) => text.problems[p]),
        ...(result.itemProblems.some((p) => p.length) ? [text.problems.items] : []),
      ];
      setFail(result.reason ? text.fails[result.reason as BillFail] : says.join(" "));
    });
  }

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      className="rounded-card bg-surface p-4 shadow-card md:p-6"
    >
      <p className="text-body-sm text-text-muted">{fill(text.formText, { place })}</p>

      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className={`sm:col-span-2 ${has("noSupplier") ? "[&_input]:border-danger" : ""}`}>
          <TypeOrPick
            label={text.supplier}
            placeholder={text.supplierPlaceholder}
            options={options}
            text={text.pick}
            value={supplier}
            onPick={(option) => {
              clear();
              setSupplier(option);
            }}
            onClear={() => setSupplier(null)}
            onAdd={async (name) => {
              const added = await quickAddSupplier(name);
              if (!added) {
                setFail(text.supplierAddFailed);
                return null;
              }
              setOptions((list) => [...list, added].sort((a, b) => a.name.localeCompare(b.name)));
              setSupplier(added);
              return added;
            }}
          />
        </div>
        <Field id={`${id}-no`} label={text.billNo} hint={text.billNoHint} className={bs ? "lg:col-span-2" : ""}>
          <input id={`${id}-no`} autoComplete="off" maxLength={40} value={head.billNo}
            onChange={(e) => { clear(); setHead({ ...head, billNo: e.target.value }); }} aria-invalid={has("badBillNo")} className={input} />
        </Field>
        {/* BS: three dropdowns need two columns. */}
        <Field id={`${id}-date`} label={text.billDate} className={bs ? "sm:col-span-2" : ""}>
          <DateInput id={`${id}-date`} labelId={`${id}-date-label`} dates={dates} text={dateText} max={today} value={head.billDate}
            onChange={(billDate) => { clear(); setHead({ ...head, billDate }); }} invalid={has("badDate", "futureDate")} className={input} />
        </Field>
      </div>

      <h2 className="mt-6 text-heading">{text.itemsTitle}</h2>
      <ol className="mt-3 grid gap-3">
        {rows.map((row, index) => (
          <ItemRow
            key={row.key}
            n={index + 1}
            row={row}
            problems={rowProblems.get(row.key) ?? []}
            sizes={sizes}
            batches={batches}
            cost={row.variantId in costs ? costs[row.variantId] : undefined}
            line={lines[index].qty * lines[index].unitCost}
            canRemove={rows.length > 1}
            onChange={(patch) => setRow(row.key, patch)}
            onRemove={() => setRows((list) => list.filter((r) => r.key !== row.key))}
            dates={dates}
            text={text}
            stockText={stockText}
          />
        ))}
      </ol>
      <button
        type="button"
        onClick={() => {
          setRows((list) => [...list, blankRow(nextKey)]);
          setNextKey((k) => k + 1);
        }}
        className={`${secondaryButton} mt-3`}
      >
        <Plus size={18} strokeWidth={2} aria-hidden="true" />
        {text.addItem}
      </button>

      <div className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="grid content-start gap-4 sm:grid-cols-2">
          <Field id={`${id}-discount`} label={text.discount} hint={text.discountHint}>
            <input id={`${id}-discount`} inputMode="decimal" autoComplete="off" value={head.discount}
              onChange={(e) => { clear(); setHead({ ...head, discount: e.target.value }); }} aria-invalid={has("badDiscount")} className={input} />
          </Field>
          <div className="flex flex-col gap-1.5">
            <span className="text-label" aria-hidden="true">&nbsp;</span>
            <label className="flex h-12 cursor-pointer items-center gap-3 rounded-control border border-input-border px-4 text-body md:h-11">
              <input type="checkbox" checked={head.withVat} onChange={(e) => setHead({ ...head, withVat: e.target.checked })}
                className="size-5 accent-green" />
              {text.withVat}
            </label>
            <p className="text-caption text-text-muted">{text.withVatHint}</p>
          </div>
          <Field id={`${id}-note`} label={text.note} hint={text.noteHint} className="sm:col-span-2">
            <input id={`${id}-note`} autoComplete="off" maxLength={300} value={head.note}
              onChange={(e) => setHead({ ...head, note: e.target.value })} aria-invalid={has("badNote")} className={input} />
          </Field>
        </div>

        <dl aria-label={text.total} className="grid content-start gap-2 rounded-card bg-surface-muted p-4 text-body-sm">
          <Sum label={text.subtotal} value={rs(totals.subtotal)} />
          {totals.discount > 0 && <Sum label={text.discount} value={`− ${rs(totals.discount)}`} />}
          {head.withVat && <Sum label={text.vat} value={rs(totals.vat)} />}
          <div className="flex justify-between gap-3 border-t border-divider pt-2 text-body font-semibold">
            <dt>{text.total}</dt>
            <dd>{rs(totals.total)}</dd>
          </div>
        </dl>
      </div>

      {fail && (
        <p role="alert" className="mt-4 flex gap-2 rounded-control bg-danger-bg px-4 py-3 text-body-sm text-danger">
          <CircleAlert size={18} strokeWidth={2} aria-hidden="true" className="mt-px shrink-0" />
          {fail}
        </p>
      )}

      <div className="mt-5 flex flex-wrap gap-3">
        <button type="submit" disabled={pending} className={primaryButton}>
          <Save size={19} strokeWidth={2} aria-hidden="true" />
          {pending ? text.saving : text.save}
        </button>
      </div>
    </form>
  );
}

function ItemRow({ n, row, problems, sizes, batches, cost, line, canRemove, onChange, onRemove, dates, text, stockText }: {
  n: number; row: Row; problems: ItemProblem[]; sizes: PurchaseSize[]; batches: PurchaseBatch[];
  /** Prem Sir's cost for the chosen size: a number, null (not set), or undefined (not his to see). */
  cost: number | null | undefined;
  line: number; canRemove: boolean; onChange: (patch: Partial<BillItemForm>) => void; onRemove: () => void;
  dates: Dates; text: Text; stockText: Messages["stock"];
}) {
  const id = useId();
  const size = sizes.find((s) => s.variantId === row.variantId) ?? null;
  const own = batches.filter((b) => b.variantId === row.variantId);
  const bad = (...p: ItemProblem[]) => p.some((x) => problems.includes(x)) || undefined;
  const unitMany = size ? stockText.unitMany[size.unit] : stockText.unitMany.piece;
  const expiryDay = parseDay(row.newExpiresOn);
  const batchLabel = (b: PurchaseBatch) => {
    const day = b.expiresOn ? parseDay(b.expiresOn) : null;
    return [`${b.batchNo} (${b.batchCode})`, ...(day ? [formatDay(day, dates)] : [])].join(" · ");
  };
  const title = fill(text.itemN, { n });

  return (
    <li aria-label={title} className={`rounded-card border p-3 md:p-4 ${problems.length ? "border-danger" : "border-divider"}`}>
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-label font-semibold">{title}</h3>
        {canRemove && (
          <button type="button" onClick={onRemove} aria-label={fill(text.removeItem, { n })} title={fill(text.removeItem, { n })}
            className="flex size-11 items-center justify-center rounded-control text-danger hover:bg-danger-bg md:size-9">
            <Trash2 size={17} strokeWidth={1.9} aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="mt-2 grid gap-4 sm:grid-cols-2 lg:grid-cols-6">
        <Field id={`${id}-size`} label={text.size} className="sm:col-span-2 lg:col-span-3">
          <Select
            id={`${id}-size`}
            options={sizes.map((s) => ({ value: s.variantId, label: `${s.productName} · ${s.size ?? stockText.oneSize} (${s.variantCode})`, photo: s.photoUrl }))}
            value={row.variantId}
            onChange={(variantId) => onChange({ variantId, batch: "" })}
            placeholder={text.pickSize}
            invalid={bad("noSize")}
          />
        </Field>
        <Field id={`${id}-batch`} label={text.batch} hint={size?.datedBatches ? text.batchNeededHint : text.optionalHint} className="sm:col-span-2 lg:col-span-3">
          <Select
            id={`${id}-batch`}
            options={[
              ...(size?.datedBatches ? [] : [{ value: "", label: text.noBatch }]),
              ...own.map((b) => ({ value: b.batchId, label: batchLabel(b) })),
              { value: "new", label: text.newBatch },
            ]}
            value={row.batch}
            onChange={(batch) => onChange({ batch })}
            placeholder={text.pickBatch}
            invalid={bad("needBatch")}
            disabled={!size}
          />
        </Field>

        {row.batch === "new" && (
          <>
            <Field id={`${id}-no`} label={text.newBatchNo} className="sm:col-span-2">
              <input id={`${id}-no`} autoComplete="off" maxLength={40} value={row.newBatchNo}
                onChange={(e) => onChange({ newBatchNo: e.target.value })} aria-invalid={bad("badBatchNo")} className={input} />
            </Field>
            <Field id={`${id}-exp`} label={text.expiresOn} hint={expiryDay && dates.cal === "bs" ? fill(text.inBs, { date: formatExpiry(expiryDay, dates) }) : text.optionalHint} className="lg:col-span-2">
              <input id={`${id}-exp`} type="date" value={row.newExpiresOn}
                onChange={(e) => onChange({ newExpiresOn: e.target.value })} aria-invalid={bad("badExpiry")} className={input} />
            </Field>
            <Field id={`${id}-war`} label={text.warranty} hint={text.optionalHint} className="lg:col-span-2">
              <input id={`${id}-war`} inputMode="numeric" autoComplete="off" value={row.newWarranty}
                onChange={(e) => onChange({ newWarranty: e.target.value })} aria-invalid={bad("badWarranty")} className={input} />
            </Field>
          </>
        )}

        <Field id={`${id}-qty`} label={fill(text.qty, { unit: unitMany })} className="lg:col-span-2">
          <input id={`${id}-qty`} inputMode="numeric" autoComplete="off" value={row.qty}
            onChange={(e) => onChange({ qty: e.target.value })} aria-invalid={bad("badQty")} className={input} />
        </Field>
        <Field
          id={`${id}-cost`}
          label={text.unitCost}
          hint={cost === undefined ? undefined : fill(text.yourCost, { cost: cost === null ? text.noCost : rs(cost) })}
          className="lg:col-span-2"
        >
          <input id={`${id}-cost`} inputMode="decimal" autoComplete="off" value={row.unitCost}
            onChange={(e) => onChange({ unitCost: e.target.value })} aria-invalid={bad("badCost")} className={input} />
        </Field>
        <div className="flex flex-col gap-1.5 lg:col-span-2">
          <span className="text-label">{text.lineTotal}</span>
          <output htmlFor={`${id}-qty ${id}-cost`} className="flex h-12 items-center justify-end rounded-control bg-surface-muted px-4 text-body font-semibold md:h-11">
            {rs(line)}
          </output>
        </div>
      </div>

      {problems.length > 0 && (
        <ul className="mt-2 text-caption text-danger">{problems.map((p) => <li key={p}>{text.itemProblems[p]}</li>)}</ul>
      )}
    </li>
  );
}

function Sum({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-text-muted">{label}</dt>
      <dd>{value}</dd>
    </div>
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
