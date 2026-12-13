"use client";

import { ArrowLeftRight, CircleAlert, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition, type ReactNode } from "react";
import { Select } from "@/components/select";
import { formatDay, type Dates } from "@/lib/dates";
import { parseDay } from "@/lib/expiry";
import { fill, type Messages } from "@/lib/i18n";
import type { StockPile, StockSize } from "@/lib/stock";
import { isEmptyTransferRow, type TransferItemProblem, type TransferProblem, type TransferRowForm } from "@/lib/validation/transfer";
import { primaryButton, secondaryButton } from "../../../settings/staff/staff-ui";
import { qtyText } from "../../stock/stock-ui";
import { saveTransfer, type TransferFail } from "../actions";

// The New transfer form (T23). No mockup has it, so it copies the New purchase
// bill form: the places at the top, then one box per item (size, which batch,
// how many), and the big button. Only piles with stock at the "from" place
// can be picked; the database checks them again when it saves.

type Text = Messages["transfers"];
type Row = TransferRowForm & { key: number };

const input =
  "h-12 w-full rounded-control border border-input-border bg-surface px-4 text-body text-charcoal aria-invalid:border-danger md:h-11";

export function TransferForm({ places, start, sizes, piles, dates, text, stockText }: {
  places: { id: string; name: string }[];
  start: { fromId: string; toId: string; variantId: string };
  sizes: StockSize[];
  /** Piles per place id. */
  piles: Record<string, StockPile[]>;
  dates: Dates;
  text: Text;
  stockText: Messages["stock"];
}) {
  const router = useRouter();
  const id = useId();
  const firstPile = (fromId: string, variantId: string) => {
    const full = (piles[fromId] ?? []).filter((p) => p.variantId === variantId && p.qty > 0);
    return full.length === 1 ? (full[0].batchId ?? "none") : "";
  };
  const [head, setHead] = useState({ fromId: start.fromId, toId: start.toId, note: "" });
  const [rows, setRows] = useState<Row[]>([{ key: 0, variantId: start.variantId, pile: firstPile(start.fromId, start.variantId), qty: "" }]);
  const [nextKey, setNextKey] = useState(1);
  const [problems, setProblems] = useState<TransferProblem[]>([]);
  const [rowProblems, setRowProblems] = useState<Map<number, TransferItemProblem[]>>(new Map());
  const [fail, setFail] = useState<string | null>(null);
  const [pending, startSaving] = useTransition();

  const here = piles[head.fromId] ?? [];
  const has = (...p: TransferProblem[]) => p.some((x) => problems.includes(x)) || undefined;
  const clear = () => setFail(null);
  const setRow = (key: number, patch: Partial<TransferRowForm>) => {
    clear();
    setRows((list) => list.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  };
  // Only sizes with stock at the "from" place can go.
  const sendable = sizes.filter((s) => here.some((p) => p.variantId === s.variantId && p.qty > 0));
  const placeOptions = places.map((p) => ({ value: p.id, label: p.name }));

  function submit() {
    startSaving(async () => {
      const seen = here.filter((p) => p.qty > 0).map((p): [string, string | null, number] => [p.variantId, p.batchId, p.qty]);
      const result = await saveTransfer({ ...head, items: rows }, seen);
      if (result.ok) {
        router.push(`/inventory/transfers/${result.id}`);
        return;
      }
      setProblems(result.problems);
      const filled = rows.filter((r) => !isEmptyTransferRow(r));
      setRowProblems(new Map(filled.map((r, i) => [r.key, result.itemProblems[i] ?? []])));
      const says = [
        ...result.problems.map((p) => text.problems[p]),
        ...(result.itemProblems.some((p) => p.length) ? [text.problems.items] : []),
      ];
      setFail(result.reason ? text.fails[result.reason as TransferFail] : says.join(" "));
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
      <p className="text-body-sm text-text-muted">{text.formText}</p>

      <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field id={`${id}-from`} label={text.from}>
          <Select
            id={`${id}-from`}
            options={placeOptions}
            value={head.fromId}
            onChange={(fromId) => {
              clear();
              setProblems([]);
              // Piles belong to the "from" place: the items start again.
              setHead({ ...head, fromId, toId: fromId === head.toId ? head.fromId : head.toId });
              setRows((list) => list.map((r) => ({ ...r, pile: firstPile(fromId, r.variantId) })));
            }}
            invalid={has("noFrom", "samePlace")}
          />
        </Field>
        <Field id={`${id}-to`} label={text.to}>
          <Select
            id={`${id}-to`}
            options={placeOptions.filter((o) => o.value !== head.fromId)}
            value={head.toId}
            onChange={(toId) => {
              clear();
              setHead({ ...head, toId });
            }}
            invalid={has("noTo", "samePlace")}
          />
        </Field>
      </div>

      <h2 className="mt-6 text-heading">{text.itemsTitle}</h2>
      {sendable.length === 0 && <p className="mt-2 text-body-sm text-text-muted">{text.nothingHere}</p>}
      <ol className="mt-3 grid grid-cols-1 gap-3">
        {rows.map((row, index) => (
          <ItemRow
            key={row.key}
            n={index + 1}
            row={row}
            problems={rowProblems.get(row.key) ?? []}
            sizes={sendable}
            piles={here}
            canRemove={rows.length > 1}
            onChange={(patch) => setRow(row.key, patch)}
            onPickSize={(variantId) => setRow(row.key, { variantId, pile: firstPile(head.fromId, variantId) })}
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
          setRows((list) => [...list, { key: nextKey, variantId: "", pile: "", qty: "" }]);
          setNextKey((k) => k + 1);
        }}
        className={`${secondaryButton} mt-3`}
      >
        <Plus size={18} strokeWidth={2} aria-hidden="true" />
        {text.addItem}
      </button>

      <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field id={`${id}-note`} label={text.note} hint={text.noteHint}>
          <input id={`${id}-note`} autoComplete="off" maxLength={300} value={head.note}
            onChange={(e) => setHead({ ...head, note: e.target.value })} aria-invalid={has("badNote")} className={input} />
        </Field>
      </div>

      {fail && (
        <p role="alert" className="mt-4 flex gap-2 rounded-control bg-danger-bg px-4 py-3 text-body-sm text-danger">
          <CircleAlert size={18} strokeWidth={2} aria-hidden="true" className="mt-px shrink-0" />
          {fail}
        </p>
      )}

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pending} className={primaryButton}>
          <ArrowLeftRight size={19} strokeWidth={2} aria-hidden="true" />
          {pending ? text.saving : text.save}
        </button>
        <p className="text-caption text-text-muted">{text.finalNote}</p>
      </div>
    </form>
  );
}

function ItemRow({ n, row, problems, sizes, piles, canRemove, onChange, onPickSize, onRemove, dates, text, stockText }: {
  n: number; row: Row; problems: TransferItemProblem[]; sizes: StockSize[]; piles: StockPile[]; canRemove: boolean;
  onChange: (patch: Partial<TransferRowForm>) => void; onPickSize: (variantId: string) => void; onRemove: () => void;
  dates: Dates; text: Text; stockText: Messages["stock"];
}) {
  const id = useId();
  const size = sizes.find((s) => s.variantId === row.variantId) ?? null;
  const full = piles.filter((p) => p.variantId === row.variantId && p.qty > 0);
  const chosen = full.find((p) => (p.batchId ?? "none") === row.pile);
  const bad = (...p: TransferItemProblem[]) => p.some((x) => problems.includes(x)) || undefined;
  const unitMany = size ? stockText.unitMany[size.unit] : stockText.unitMany.piece;
  const amount = (qty: number) => (size ? qtyText(qty, size.unit, stockText) : qty.toLocaleString("en-IN"));
  const pileLabel = (p: StockPile) => {
    if (p.batchId === null) return fill(stockText.pileNoBatch, { qty: amount(p.qty) });
    const day = p.expiresOn ? parseDay(p.expiresOn) : null;
    const batch = [`${p.batchNo} (${p.batchCode})`, ...(day ? [formatDay(day, dates)] : [])].join(" · ");
    return fill(stockText.pileOption, { batch, qty: amount(p.qty) });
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

      <div className="mt-2 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-6">
        <Field id={`${id}-size`} label={stockText.size} className="sm:col-span-2 lg:col-span-3">
          <Select
            id={`${id}-size`}
            options={sizes.map((s) => ({ value: s.variantId, label: `${s.productName} · ${s.size ?? stockText.oneSize} (${s.variantCode})`, photo: s.photoUrl }))}
            value={row.variantId}
            onChange={onPickSize}
            placeholder={stockText.pickSize}
            invalid={bad("noSize")}
          />
        </Field>
        <Field id={`${id}-pile`} label={stockText.pile} className="sm:col-span-2 lg:col-span-2">
          <Select
            id={`${id}-pile`}
            options={full.map((p) => ({ value: p.batchId ?? "none", label: pileLabel(p) }))}
            value={row.pile}
            onChange={(pile) => onChange({ pile })}
            placeholder={stockText.pickPile}
            invalid={bad("noPile")}
            disabled={!size}
          />
        </Field>
        <Field
          id={`${id}-qty`}
          label={fill(stockText.qty, { unit: unitMany })}
          hint={chosen ? fill(stockText.haveNow, { qty: amount(chosen.qty) }) : undefined}
        >
          <input id={`${id}-qty`} inputMode="numeric" autoComplete="off" value={row.qty}
            onChange={(e) => onChange({ qty: e.target.value })} aria-invalid={bad("badQty", "notEnough")} className={input} />
        </Field>
      </div>

      {problems.length > 0 && (
        <ul className="mt-2 text-caption text-danger">{problems.map((p) => <li key={p}>{text.itemProblems[p]}</li>)}</ul>
      )}
    </li>
  );
}

function Field({ id, label, hint, className = "", children }: { id: string; label: string; hint?: string; className?: string; children: ReactNode }) {
  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      <label htmlFor={id} className="text-label">{label}</label>
      {children}
      {hint && <p className="text-caption text-text-muted">{hint}</p>}
    </div>
  );
}
