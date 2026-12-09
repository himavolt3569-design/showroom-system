"use client";

import { Barcode, Check, Layers, Plus, Printer as PrinterIcon, Search, Tags, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal, flushSync } from "react-dom";
import { NumberCard } from "@/components/number-card";
import { Select } from "@/components/select";
import { parseDay } from "@/lib/expiry";
import { fill, type Lang, type Messages } from "@/lib/i18n";
import { A4_SHEET, MAX_LABELS, ROLLS, checkCount, expandLabels, type Printer } from "@/lib/label-rules";
import type { LabelItem } from "@/lib/labels";
import { adToBs, formatBs } from "@/lib/nepali-date";
import { primaryButton } from "../../settings/staff/staff-ui";
import { Photo } from "../products/product-table";
import { A4Sheets, RollLabels, pageStyle } from "./label-sheet";

// The Barcodes page's working part (T16): choose sizes and batches, set a
// count for each (it starts at what is on hand), pick a printer that is
// switched on, see a preview, and print through the browser's print window.
// While printing, only the labels are on the page (globals.css "#label-print").

type Text = Messages["barcodes"];
type Chosen = { code: string; count: string };

const PER_SHEET = A4_SHEET.cols * A4_SHEET.rows;
const SHOW_AT_MOST = 60;

const itemName = (i: LabelItem, text: Text) => `${i.productName} · ${i.size ?? text.oneSize}`;

export function LabelWorkspace({ items, printers, start, billCode, lang, text }: {
  items: LabelItem[];
  /** Switched-on printers, A4 first. Never empty. */
  printers: Printer[];
  start: { code: string; count: number }[];
  billCode: string | null;
  lang: Lang;
  text: Text;
}) {
  const byCode = useMemo(() => new Map(items.map((i) => [i.code, i])), [items]);
  // Sizes that have batches: their own (size-code) row is stock with no batch.
  const batched = useMemo(() => new Set(items.filter((i) => i.batchId !== null).map((i) => i.variantId)), [items]);
  const loose = (i: LabelItem) => i.batchId === null && batched.has(i.variantId);
  const [chosen, setChosen] = useState<Chosen[]>(() => start.map((s) => ({ code: s.code, count: String(s.count) })));
  const [printer, setPrinter] = useState<Printer>(printers[0]);
  const [printing, setPrinting] = useState(false);

  const rows = chosen.flatMap((c) => {
    const item = byCode.get(c.code);
    return item ? [{ item, text: c.count, check: checkCount(c.count) }] : [];
  });
  const bad = rows.some((r) => !r.check.ok);
  const total = rows.reduce((n, r) => n + (r.check.ok ? r.check.count : 0), 0);
  const tooMany = total > MAX_LABELS;
  const labels = bad || tooMany ? [] : expandLabels(rows.map((r) => ({ item: r.item, count: r.check.ok ? r.check.count : 0 })));
  const sheets = Math.ceil(labels.length / PER_SHEET);
  const canPrint = labels.length > 0;

  // Ctrl+P prints the labels too: they are drawn just before the print window takes its picture.
  useEffect(() => {
    const before = () => flushSync(() => setPrinting(true));
    const after = () => setPrinting(false);
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);
    return () => {
      window.removeEventListener("beforeprint", before);
      window.removeEventListener("afterprint", after);
    };
  }, []);

  function add(code: string) {
    const item = byCode.get(code);
    if (!item || chosen.some((c) => c.code === code)) return;
    setChosen((list) => [...list, { code, count: String(Math.min(Math.max(item.onHand, 1), MAX_LABELS)) }]);
  }

  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:gap-3.5 xl:grid-cols-4">
        <NumberCard icon={Tags} label={text.itemsCard} value={String(items.length)} note={text.itemsNote} tone="bg-charcoal text-white" />
        <NumberCard icon={Check} label={text.chosenCard} value={String(rows.length)} note={text.chosenNote} tone="bg-green text-white" />
        <NumberCard
          icon={Barcode} label={text.labelsCard} value={total.toLocaleString("en-IN")} tone="bg-tangerine text-charcoal" dark
          note={fill(text.labelsNote, { max: MAX_LABELS.toLocaleString("en-IN") })}
        />
        {printer === "a4" ? (
          <NumberCard icon={Layers} label={text.sheetsCard} value={String(sheets)} note={text.sheetsNote} tone="bg-burnt-orange text-white" />
        ) : (
          <NumberCard icon={PrinterIcon} label={text.rollCard} value={`${ROLLS[printer].width}mm`} note={fill(text.rollNote, { width: ROLLS[printer].width })} tone="bg-burnt-orange text-white" />
        )}
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ItemPicker items={items} chosen={chosen} onAdd={add} loose={loose} lang={lang} text={text} />

        <section aria-labelledby="labels-chosen" className="rounded-card bg-surface p-4 shadow-card md:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="labels-chosen" className="text-heading">{text.chosenTitle}</h2>
            {rows.length > 0 && (
              <button type="button" onClick={() => setChosen([])} className="text-body-sm font-medium text-green hover:underline">
                {text.clear}
              </button>
            )}
          </div>
          {billCode && <p className="mt-1 text-caption text-text-muted">{fill(text.fromBill, { code: billCode })}</p>}

          {rows.length === 0 ? (
            <p className="mt-3 text-body-sm text-text-muted">{text.chosenEmpty}</p>
          ) : (
            <ul className="mt-2">
              {rows.map((r) => (
                <ChosenRow
                  key={r.item.code} item={r.item} loose={loose(r.item)} value={r.text} invalid={!r.check.ok} lang={lang} text={text}
                  onCount={(count) => setChosen((list) => list.map((c) => (c.code === r.item.code ? { ...c, count } : c)))}
                  onRemove={() => setChosen((list) => list.filter((c) => c.code !== r.item.code))}
                />
              ))}
            </ul>
          )}
          {rows.length > 0 && <p className="mt-2 text-caption text-text-muted">{text.countHint}</p>}
          {bad && <p role="alert" className="mt-2 text-body-sm text-danger">{fill(text.countProblem, { max: MAX_LABELS })}</p>}
          {tooMany && <p role="alert" className="mt-2 text-body-sm text-danger">{fill(text.tooMany, { count: total.toLocaleString("en-IN"), max: MAX_LABELS.toLocaleString("en-IN") })}</p>}

          <div className="mt-4 flex flex-wrap items-end gap-3 border-t border-divider pt-4">
            <PrinterChoice printers={printers} value={printer} onChange={setPrinter} text={text} />
            <button type="button" disabled={!canPrint} onClick={() => window.print()} className={`${primaryButton} disabled:cursor-not-allowed disabled:opacity-50`}>
              <PrinterIcon size={18} strokeWidth={1.9} aria-hidden="true" />
              {text.print}
            </button>
          </div>
          <p className="mt-2 text-caption text-text-muted">{text.printHint}</p>
          {!canPrint && rows.length > 0 && !bad && !tooMany && <p className="mt-1 text-caption text-text-muted">{text.nothingToPrint}</p>}
        </section>
      </div>

      {canPrint && <Preview labels={labels} printer={printer} sheets={sheets} lang={lang} text={text} />}

      {printing && canPrint && createPortal(
        <div id="label-print">
          <style>{pageStyle(printer)}</style>
          {printer === "a4" ? <A4Sheets labels={labels} lang={lang} text={text} /> : <RollLabels labels={labels} width={printer} lang={lang} text={text} />}
        </div>,
        document.body,
      )}
    </>
  );
}

function ItemPicker({ items, chosen, onAdd, loose, lang, text }: {
  items: LabelItem[]; chosen: Chosen[]; onAdd: (code: string) => void; loose: (i: LabelItem) => boolean; lang: Lang; text: Text;
}) {
  const [query, setQuery] = useState("");
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const found = items.filter((i) => {
    const hay = `${i.productName} ${i.size ?? ""} ${i.code} ${i.productCode} ${i.batchNo ?? ""}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
  const shown = found.slice(0, SHOW_AT_MOST);

  return (
    <section aria-labelledby="labels-pick" className="rounded-card bg-surface p-4 shadow-card md:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="labels-pick" className="text-heading">{text.pickTitle}</h2>
        <div className="flex h-10 w-full items-center gap-2 rounded-full border border-divider px-3 sm:w-64">
          <Search size={18} strokeWidth={1.9} aria-hidden="true" className="text-text-muted" />
          <input type="search" aria-label={text.search} placeholder={text.search} value={query}
            onChange={(e) => setQuery(e.target.value)} className="min-w-0 flex-1 bg-transparent text-body-sm outline-none" />
        </div>
      </div>
      {shown.length === 0 ? (
        <p className="mt-3 text-body-sm text-text-muted">{text.noMatch}</p>
      ) : (
        <ul className="mt-2 max-h-[30rem] overflow-y-auto pr-1">
          {shown.map((i) => {
            const added = chosen.some((c) => c.code === i.code);
            return (
              <li key={i.code} className="flex min-h-16 items-center gap-3 border-b border-divider py-2.5 last:border-b-0">
                <Photo url={i.photoUrl} size="size-11" contain />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-body-sm font-semibold">{i.productName}</span>
                  <span className="block truncate text-caption text-text-muted">{i.size ?? text.oneSize} · {i.code}</span>
                  <ItemFacts item={i} loose={loose(i)} lang={lang} text={text} />
                </span>
                <button
                  type="button"
                  disabled={added}
                  onClick={() => onAdd(i.code)}
                  aria-label={added ? `${itemName(i, text)}: ${text.added}` : fill(text.addFor, { name: `${itemName(i, text)} (${i.code})` })}
                  className="flex size-11 shrink-0 items-center justify-center rounded-control border border-divider text-green hover:bg-green-tint disabled:border-transparent disabled:bg-green-tint md:size-9"
                >
                  {added ? <Check size={17} strokeWidth={2.2} aria-hidden="true" /> : <Plus size={17} strokeWidth={2} aria-hidden="true" />}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {found.length > shown.length && (
        <p className="mt-2 text-caption text-text-muted">{fill(text.more, { shown: shown.length, total: found.length })}</p>
      )}
    </section>
  );
}

/** Batch, expiry (BS) and stock under an item's name. */
function ItemFacts({ item, loose, lang, text }: { item: LabelItem; loose: boolean; lang: Lang; text: Text }) {
  const day = item.expiresOn ? parseDay(item.expiresOn) : null;
  const parts: ReactNode[] = [];
  if (item.batchNo) parts.push(fill(text.batch, { no: item.batchNo }));
  else if (loose) parts.push(text.noBatchStock);
  if (day) parts.push(fill(text.exp, { date: formatBs(adToBs(day), lang) }));
  parts.push(item.onHand > 0 ? fill(text.onHand, { qty: item.onHand.toLocaleString("en-IN") }) : text.noStock);
  return <span className="block truncate text-caption text-text-muted">{parts.join(" · ")}</span>;
}

function ChosenRow({ item, loose, value, invalid, onCount, onRemove, lang, text }: {
  item: LabelItem; loose: boolean; value: string; invalid: boolean; onCount: (v: string) => void; onRemove: () => void; lang: Lang; text: Text;
}) {
  const id = useId();
  const name = `${itemName(item, text)} (${item.code})`;
  return (
    <li className="flex min-h-16 items-center gap-3 border-b border-divider py-2.5 last:border-b-0">
      <Photo url={item.photoUrl} size="size-11" contain />
      <span className="min-w-0 flex-1">
        <label htmlFor={id} className="block truncate text-body-sm font-semibold">{item.productName}</label>
        <span className="block truncate text-caption text-text-muted">{item.size ?? text.oneSize} · {item.code}</span>
        <ItemFacts item={item} loose={loose} lang={lang} text={text} />
      </span>
      <input
        id={id}
        inputMode="numeric"
        aria-label={fill(text.countFor, { name })}
        aria-invalid={invalid || undefined}
        value={value}
        onChange={(e) => onCount(e.target.value)}
        className="h-11 w-20 rounded-control border border-input-border bg-surface px-3 text-right text-body aria-invalid:border-danger md:h-10"
      />
      <button
        type="button"
        onClick={onRemove}
        aria-label={fill(text.removeFor, { name })}
        title={fill(text.removeFor, { name })}
        className="flex size-11 shrink-0 items-center justify-center rounded-control text-text-muted hover:bg-surface-muted hover:text-danger md:size-9"
      >
        <X size={18} strokeWidth={1.9} aria-hidden="true" />
      </button>
    </li>
  );
}

function PrinterChoice({ printers, value, onChange, text }: { printers: Printer[]; value: Printer; onChange: (p: Printer) => void; text: Text }) {
  const id = useId();
  return (
    <div className="flex min-w-52 flex-1 flex-col gap-1.5">
      <label htmlFor={id} className="text-label">{text.printer}</label>
      <Select
        id={id}
        options={printers.map((p) => ({ value: p, label: text.printers[p] }))}
        value={value}
        onChange={(v) => onChange(v as Printer)}
        disabled={printers.length === 1}
      />
    </div>
  );
}

/** The first A4 sheet scaled to fit, or the first few roll labels at full size. */
function Preview({ labels, printer, sheets, lang, text }: { labels: LabelItem[]; printer: Printer; sheets: number; lang: Lang; text: Text }) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.5);
  const sheetPx = (210 / 25.4) * 96;

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => setScale(Math.min(1, el.clientWidth / sheetPx));
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => watch.disconnect();
  }, [sheetPx, printer]);

  const rollShown = labels.slice(0, 4);
  // Only the rows in use on the first sheet (a full A4 page is mostly empty paper).
  const usedRows = Math.ceil(Math.min(labels.length, PER_SHEET) / A4_SHEET.cols);
  const usedMm = Math.min(297, 2 * A4_SHEET.top + usedRows * A4_SHEET.labelH);
  return (
    <section aria-labelledby="labels-preview" className="mt-4 rounded-card bg-surface p-4 shadow-card md:p-5">
      <h2 id="labels-preview" className="text-heading">{text.previewTitle}</h2>
      <p className="text-caption text-text-muted">
        {printer === "a4"
          ? fill(text.previewSheet, { pages: sheets })
          : fill(text.previewRoll, { shown: rollShown.length, total: labels.length.toLocaleString("en-IN") })}
      </p>
      {printer === "a4" ? (
        <div ref={box} className="mt-3 w-full max-w-[794px]">
          <div className="overflow-hidden rounded-control border border-divider" style={{ height: (usedMm / 25.4) * 96 * scale }}>
            <div style={{ transform: `scale(${scale})`, transformOrigin: "top left", width: "210mm" }}>
              <A4Sheets labels={labels} lang={lang} text={text} firstOnly />
            </div>
          </div>
        </div>
      ) : (
        <div className="mt-3 inline-block max-w-full overflow-x-auto rounded-control border border-divider">
          <RollLabels labels={rollShown} width={printer} lang={lang} text={text} />
        </div>
      )}
    </section>
  );
}
