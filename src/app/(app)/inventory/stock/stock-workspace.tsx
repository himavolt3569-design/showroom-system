"use client";

import { ArrowDownToLine, ArrowUpFromLine, Barcode, ChevronRight, CircleAlert, CircleCheck, Package, Search, SearchX } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition, type ReactNode } from "react";
import { useSearchText } from "@/lib/use-search-text";
import { Select } from "@/components/select";
import { nameKey } from "@/lib/catalog-rules";
import { formatDay, type Dates } from "@/lib/dates";
import { formatExpiry, parseDay } from "@/lib/expiry";
import { fill, type Messages } from "@/lib/i18n";
import type { StockPile, StockSize } from "@/lib/stock";
import { OUT_REASONS, type StockMoveForm, type StockProblem } from "@/lib/validation/stock";
import { primaryButton } from "../../settings/staff/staff-ui";
import { Photo } from "../products/product-table";
import { moveStock, type MoveReason } from "./actions";
import { qtyText, StockBadge } from "./stock-ui";
import { EmptyState, StockLevel } from "@/components/visual";

// The Stock page's working part (T13): the Stock in / Stock out form and the
// stock list under it. Each row's In and Out buttons fill the form for that
// size. The list is searched here, in the browser; the number cards above
// (on the server) choose which sizes it shows.

type Text = Messages["stock"];
type Kind = "in" | "out";
export type StockStart = { kind: Kind; variantId: string; batchId?: string };
/** The place the page shows (T23); "Sold" by hand only where it doesn't sell at the counter. */
type PlaceInfo = { id: string; sellingOn: boolean };

const input =
  "h-12 w-full rounded-control border border-input-border bg-surface px-4 text-body text-charcoal aria-invalid:border-danger md:h-11";

const sizeName = (s: StockSize, text: Text) => `${s.productName} · ${s.size ?? text.oneSize}`;

export function StockWorkspace({ place, sizes, listed, piles, canMove, canOpen, canPrint = false, start, listTitle, dates, text }: {
  place: PlaceInfo;
  /** Every live size (the form can pick any). */
  sizes: StockSize[];
  /** The sizes the list shows (the number card chosen). */
  listed: StockSize[];
  piles: StockPile[];
  canMove: boolean;
  canOpen: boolean;
  /** "Print barcodes" (T16): each row gets a "Print labels" link. */
  canPrint?: boolean;
  /** From a scan (T17): the form starts on this size, way and pile. */
  start?: StockStart;
  listTitle: string;
  dates: Dates;
  text: Text;
}) {
  const formBox = useRef<HTMLElement>(null);
  const [pick, setPick] = useState<StockStart & { n: number }>(() => ({ kind: "in", variantId: "", ...start, n: 0 }));

  // Arrived from a scan: show the filled form (once, not on every refresh).
  const [fromScan] = useState(start !== undefined);
  useEffect(() => {
    if (fromScan) formBox.current?.scrollIntoView({ block: "start" });
  }, [fromScan]);

  function choose(kind: Kind, variantId: string) {
    setPick((p) => ({ kind, variantId, n: p.n + 1 }));
    formBox.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }

  return (
    <>
      {canMove && (
        <section ref={formBox} aria-labelledby="stock-move" className="mt-4 scroll-mt-20 rounded-card bg-surface p-4 shadow-card md:p-5">
          {/* Remounts when a row's button is pressed, so the form starts clean for that size. */}
          <MoveForm key={`${place.id}-${pick.n}`} place={place} start={pick} sizes={sizes} piles={piles} dates={dates} text={text} />
        </section>
      )}
      <StockList sizes={listed} piles={piles} canMove={canMove} canOpen={canOpen} canPrint={canPrint} title={listTitle} onPick={choose} text={text} />
    </>
  );
}

function MoveForm({ place, start, sizes, piles, dates, text }: {
  place: PlaceInfo; start: StockStart; sizes: StockSize[]; piles: StockPile[]; dates: Dates; text: Text;
}) {
  const router = useRouter();
  const id = useId();
  const field = (name: string) => `${id}-${name}`;
  const firstPile = (kind: Kind, variantId: string) => {
    if (kind === "in") return "";
    const full = piles.filter((p) => p.variantId === variantId && p.qty > 0);
    return full.length === 1 ? (full[0].batchId ?? "none") : "";
  };
  const blank = (kind: Kind, variantId: string): StockMoveForm => ({
    kind, locationId: place.id, variantId, batch: firstPile(kind, variantId), newBatchNo: "", newExpiresOn: "", newWarranty: "", qty: "", reason: "", note: "",
  });
  const [form, setForm] = useState<StockMoveForm>(() => {
    const first = blank(start.kind, start.variantId);
    // A scanned batch picks its own pile (stock out only from a pile that has stock).
    const pile = start.batchId ? piles.find((p) => p.variantId === start.variantId && p.batchId === start.batchId) : undefined;
    return pile && (start.kind === "in" || pile.qty > 0) ? { ...first, batch: pile.batchId! } : first;
  });
  const [problems, setProblems] = useState<StockProblem[]>([]);
  const [note, setNote] = useState<{ good: boolean; text: string } | null>(null);
  const [pending, startSaving] = useTransition();

  const size = sizes.find((s) => s.variantId === form.variantId) ?? null;
  const sizePiles = piles.filter((p) => p.variantId === form.variantId);
  const batches = sizePiles.filter((p) => p.batchId !== null);
  const full = sizePiles.filter((p) => p.qty > 0);
  const chosenPile = form.batch === "none" ? sizePiles.find((p) => p.batchId === null) : sizePiles.find((p) => p.batchId === form.batch);
  const onHand = form.kind === "out" ? (chosenPile?.qty ?? 0) : undefined;
  const unitMany = size ? text.unitMany[size.unit] : text.unitMany.piece;
  const has = (...p: StockProblem[]) => p.some((x) => problems.includes(x)) || undefined;
  const set = (patch: Partial<StockMoveForm>) => {
    setNote(null);
    setForm((f) => ({ ...f, ...patch }));
  };
  const expiryBs = parseDay(form.newExpiresOn);

  const batchLabel = (p: StockPile) => {
    const day = p.expiresOn ? parseDay(p.expiresOn) : null;
    const parts = [`${p.batchNo} (${p.batchCode})`];
    if (day) parts.push(formatDay(day, dates));
    if (p.qty > 0 && size) parts.push(qtyText(p.qty, size.unit, text));
    return parts.join(" · ");
  };
  const inOptions = [
    ...(size?.datedBatches ? [] : [{ value: "", label: text.noBatch }]),
    ...batches.map((p) => ({ value: p.batchId!, label: batchLabel(p) })),
    { value: "new", label: text.newBatch },
  ];
  const outOptions = full.map((p) => ({
    value: p.batchId ?? "none",
    label: p.batchId === null
      ? fill(text.pileNoBatch, { qty: size ? qtyText(p.qty, size.unit, text) : p.qty })
      : fill(text.pileOption, { batch: batchLabel({ ...p, qty: 0 }), qty: size ? qtyText(p.qty, size.unit, text) : p.qty }),
  }));

  function failText(reason: MoveReason, have?: number): string {
    if (reason === "notEnough") return fill(text.fails.notEnough, { have: size && have !== undefined && !Number.isNaN(have) ? qtyText(have, size.unit, text) : "—" });
    return text.fails[reason];
  }

  function submit() {
    startSaving(async () => {
      const result = await moveStock(form, { needsBatch: Boolean(size?.datedBatches), onHand, sellingOn: place.sellingOn });
      if (result.ok) {
        const qty = Number(form.qty);
        setNote({
          good: true,
          text: fill(form.kind === "in" ? text.savedIn : text.savedOut, {
            qty, unit: size ? (qty === 1 ? text.unitOne[size.unit] : text.unitMany[size.unit]) : "", name: size ? sizeName(size, text) : "",
          }),
        });
        setProblems([]);
        setForm({ ...blank(form.kind, form.variantId), batch: form.kind === "in" && form.batch !== "new" ? form.batch : "" });
        router.refresh();
        return;
      }
      setProblems(result.problems);
      setNote({ good: false, text: result.reason ? failText(result.reason, result.have) : result.problems.map((p) => text.problems[p]).join(" ") });
    });
  }

  const tab = (kind: Kind, label: string, Icon: typeof ArrowDownToLine) => (
    <button
      type="button"
      role="tab"
      aria-selected={form.kind === kind}
      onClick={() => {
        setProblems([]);
        setNote(null);
        setForm(blank(kind, form.variantId));
      }}
      className={`flex h-11 flex-1 items-center justify-center gap-2 rounded-control px-4 text-body-sm font-semibold sm:flex-none ${
        form.kind === kind ? "bg-green text-white" : "text-charcoal hover:bg-green-tint"
      }`}
    >
      <Icon size={19} strokeWidth={2} aria-hidden="true" />
      {label}
    </button>
  );

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="stock-move" className="text-heading">{text.moveTitle}</h2>
          <p className="text-body-sm text-text-muted">{text.moveText}</p>
        </div>
        <div role="tablist" aria-label={text.moveTitle} className="flex w-full gap-1 rounded-control border border-divider p-1 sm:w-auto">
          {tab("in", text.tabIn, ArrowDownToLine)}
          {tab("out", text.tabOut, ArrowUpFromLine)}
        </div>
      </div>

      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
        className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        <Field id={field("size")} label={text.size} className="sm:col-span-2">
          <Select
            id={field("size")}
            options={sizes.map((s) => ({ value: s.variantId, label: `${sizeName(s, text)} (${s.variantCode})`, photo: s.photoUrl }))}
            value={form.variantId}
            onChange={(variantId) => {
              setProblems([]);
              setNote(null);
              setForm({ ...form, variantId, batch: firstPile(form.kind, variantId) });
            }}
            placeholder={text.pickSize}
            invalid={has("noSize")}
          />
          {size && (
            <p className="text-caption text-text-muted">
              {fill(text.haveNow, { qty: qtyText(size.onHand, size.unit, text) })}
            </p>
          )}
        </Field>

        {form.kind === "in" ? (
          <Field id={field("batch")} label={text.batch} hint={size?.datedBatches ? text.batchNeededHint : text.batchOptional} className="sm:col-span-2">
            <Select
              id={field("batch")}
              options={inOptions}
              value={form.batch}
              onChange={(batch) => set({ batch })}
              placeholder={text.pickBatch}
              invalid={has("needBatch")}
              disabled={!size}
            />
          </Field>
        ) : (
          <Field id={field("pile")} label={text.pile} hint={size && full.length === 0 ? text.nothingToTake : undefined} className="sm:col-span-2">
            <Select
              id={field("pile")}
              options={outOptions}
              value={form.batch}
              onChange={(batch) => set({ batch })}
              placeholder={text.pickPile}
              invalid={has("noPile")}
              disabled={!size || full.length === 0}
            />
          </Field>
        )}

        {form.kind === "in" && form.batch === "new" && (
          <>
            <Field id={field("no")} label={text.newBatchNo} hint={text.newBatchNoHint} className="sm:col-span-2">
              <input id={field("no")} autoComplete="off" maxLength={40} value={form.newBatchNo}
                onChange={(e) => set({ newBatchNo: e.target.value })} aria-invalid={has("badBatchNo")} className={input} />
            </Field>
            <Field id={field("expiry")} label={text.expiresOn} hint={expiryBs && dates.cal === "bs" ? fill(text.inBs, { date: formatExpiry(expiryBs, dates) }) : text.optionalHint}>
              <input id={field("expiry")} type="date" value={form.newExpiresOn}
                onChange={(e) => set({ newExpiresOn: e.target.value })} aria-invalid={has("badExpiry")} className={input} />
            </Field>
            <Field id={field("warranty")} label={text.warranty} hint={text.optionalHint}>
              <input id={field("warranty")} inputMode="numeric" autoComplete="off" value={form.newWarranty}
                onChange={(e) => set({ newWarranty: e.target.value })} aria-invalid={has("badWarranty")} className={input} />
            </Field>
          </>
        )}

        <Field id={field("qty")} label={fill(text.qty, { unit: unitMany })} hint={fill(text.qtyHint, { unit: unitMany })}>
          <input id={field("qty")} inputMode="numeric" autoComplete="off" value={form.qty}
            onChange={(e) => set({ qty: e.target.value })} aria-invalid={has("badQty", "notEnough")} className={input} />
        </Field>

        {form.kind === "out" && (
          <Field id={field("reason")} label={text.reason} hint={place.sellingOn ? text.reasonHintCounter : text.reasonHint}>
            <Select
              id={field("reason")}
              options={OUT_REASONS.filter((r) => r !== "sold" || !place.sellingOn).map((r) => ({ value: r, label: text.reasons[r] }))}
              value={form.reason}
              onChange={(reason) => set({ reason })}
              placeholder={text.pickReason}
              invalid={has("noReason")}
            />
          </Field>
        )}

        <Field id={field("note")} label={text.note} hint={text.noteHint} className={form.kind === "out" ? "sm:col-span-2" : "sm:col-span-2 lg:col-span-3"}>
          <input id={field("note")} autoComplete="off" maxLength={300} value={form.note}
            onChange={(e) => set({ note: e.target.value })} aria-invalid={has("needNote", "badNote")} className={input} />
        </Field>

        <div className="flex items-end sm:col-span-2 lg:col-span-4">
          <button type="submit" disabled={pending} className={primaryButton}>
            {form.kind === "in" ? <ArrowDownToLine size={19} strokeWidth={2} aria-hidden="true" /> : <ArrowUpFromLine size={19} strokeWidth={2} aria-hidden="true" />}
            {pending ? text.saving : form.kind === "in" ? text.saveIn : text.saveOut}
          </button>
        </div>
      </form>

      {note && (
        <p
          role={note.good ? "status" : "alert"}
          className={`mt-3 flex items-center gap-2 rounded-control px-4 py-3 text-body-sm ${note.good ? "bg-good-bg text-good" : "bg-danger-bg text-danger"}`}
        >
          {note.good ? <CircleCheck size={18} strokeWidth={2} aria-hidden="true" /> : <CircleAlert size={18} strokeWidth={2} aria-hidden="true" />}
          {note.text}
        </p>
      )}
    </>
  );
}

function StockList({ sizes, piles, canMove, canOpen, canPrint, title, onPick, text }: {
  sizes: StockSize[]; piles: StockPile[]; canMove: boolean; canOpen: boolean; canPrint: boolean; title: string;
  onPick: (kind: Kind, variantId: string) => void; text: Text;
}) {
  const [query, setQuery] = useSearchText();
  const key = nameKey(query);
  const shown = key
    ? sizes.filter((s) => [s.productName, s.productCode, s.variantCode, s.size ?? "", s.categoryName].some((v) => nameKey(v).includes(key)))
    : sizes;
  const batchesOf = (s: StockSize) =>
    piles
      .filter((p) => p.variantId === s.variantId && p.qty > 0)
      .map((p) => `${p.batchNo ?? text.noBatch} · ${p.qty.toLocaleString("en-IN")}`)
      .join(", ");
  const productLink = (s: StockSize, children: ReactNode) =>
    canOpen ? <Link href={`/inventory/products/${s.productId}`} className="font-medium hover:text-green hover:underline">{children}</Link> : <span className="font-medium">{children}</span>;

  const hasButtons = canMove || canPrint;
  const buttons = (s: StockSize) => (
    <span className="flex gap-1">
      {canMove && (
        <>
          <IconButton label={fill(text.inFor, { name: sizeName(s, text) })} onClick={() => onPick("in", s.variantId)}>
            <ArrowDownToLine size={17} strokeWidth={1.9} aria-hidden="true" />
          </IconButton>
          <IconButton label={fill(text.outFor, { name: sizeName(s, text) })} disabled={s.onHand <= 0} onClick={() => onPick("out", s.variantId)}>
            <ArrowUpFromLine size={17} strokeWidth={1.9} aria-hidden="true" />
          </IconButton>
        </>
      )}
      {canPrint && (
        <Link
          href={`/inventory/barcodes?size=${s.variantId}`}
          aria-label={fill(text.printLabelsFor, { name: sizeName(s, text) })}
          title={fill(text.printLabelsFor, { name: sizeName(s, text) })}
          className="flex size-11 items-center justify-center rounded-control border border-divider text-green hover:bg-green-tint md:size-9"
        >
          <Barcode size={17} strokeWidth={1.9} aria-hidden="true" />
        </Link>
      )}
    </span>
  );

  return (
    <section aria-labelledby="stock-list" className="mt-4 rounded-card bg-surface p-4 shadow-card md:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="stock-list" className="text-heading">{title}</h2>
        {sizes.length > 0 && (
          <div className="flex h-10 w-full max-w-xs items-center gap-2 rounded-full border border-divider px-3 sm:w-72">
            <Search size={18} strokeWidth={1.9} aria-hidden="true" className="text-text-muted" />
            <input type="search" aria-label={text.search} placeholder={text.search} value={query}
              onChange={(e) => setQuery(e.target.value)} className="min-w-0 flex-1 bg-transparent text-body-sm outline-none" />
          </div>
        )}
      </div>

      {sizes.length === 0 ? (
        <EmptyState icon={Package}>{text.noneHere}</EmptyState>
      ) : shown.length === 0 ? (
        <EmptyState icon={SearchX}>{text.noMatch}</EmptyState>
      ) : (
        <>
          {/* Laptop and tablet: a table like the Products list. */}
          <div className="mt-2.5 overflow-x-auto max-md:hidden">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="bg-surface-muted text-label font-semibold whitespace-nowrap">
                  <th className="px-3.5 py-2">{text.colProduct}</th>
                  <th className="px-2.5 py-2">{text.colSize}</th>
                  <th className="px-2.5 py-2">{text.colBatches}</th>
                  <th className="px-2.5 py-2 text-right">{text.colOnHand}</th>
                  <th className="px-2.5 py-2 text-right">{text.colLowAt}</th>
                  <th className="px-2.5 py-2">{text.colStatus}</th>
                  {hasButtons && <th className="px-2.5 py-2">{text.colAction}</th>}
                </tr>
              </thead>
              <tbody>
                {shown.map((s) => (
                  <tr key={s.variantId} className="border-b border-divider text-body-sm last:border-b-0">
                    <td className="px-3.5 py-2">
                      <span className="flex items-center gap-3">
                        <Photo url={s.photoUrl} size="size-10" />
                        <span>
                          {productLink(s, s.productName)}
                          <span className="block text-caption text-text-muted">{s.productCode} · {s.categoryName}</span>
                        </span>
                      </span>
                    </td>
                    <td className="px-2.5 py-2">
                      {s.size ?? text.oneSize}
                      <span className="block text-caption text-text-muted">{s.variantCode}</span>
                    </td>
                    <td className="px-2.5 py-2 text-caption text-text-muted">{batchesOf(s) || "—"}</td>
                    <td className="px-2.5 py-2 text-right font-semibold whitespace-nowrap">{qtyText(s.onHand, s.unit, text)}<span className="mt-1 flex justify-end"><StockLevel qty={s.onHand} low={s.lowAt} /></span></td>
                    <td className="px-2.5 py-2 text-right text-text-muted">{s.lowAt.toLocaleString("en-IN")}</td>
                    <td className="px-2.5 py-2"><StockBadge state={s.state} text={text} /></td>
                    {hasButtons && <td className="px-2.5 py-2">{buttons(s)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Phone: list cards (DESIGN-SYSTEM.md section 8). */}
          <ul className="mt-2 md:hidden">
            {shown.map((s) => (
              <li key={s.variantId} className="flex min-h-16 items-center gap-3 border-b border-divider py-2.5 last:border-b-0">
                <Photo url={s.photoUrl} size="size-11" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-body-sm font-semibold">{s.productName}</span>
                  <span className="block truncate text-caption text-text-muted">
                    {s.size ?? text.oneSize} · {s.variantCode}
                  </span>
                  <span className="mt-1 flex flex-wrap items-center gap-2">
                    <span className="text-body-sm font-semibold">{qtyText(s.onHand, s.unit, text)}</span>
                    <StockLevel qty={s.onHand} low={s.lowAt} />
                    <StockBadge state={s.state} text={text} />
                  </span>
                  {batchesOf(s) && <span className="block truncate text-caption text-text-muted">{batchesOf(s)}</span>}
                </span>
                {hasButtons ? buttons(s) : canOpen && (
                  <Link href={`/inventory/products/${s.productId}`} aria-label={s.productName} className="text-text-muted">
                    <ChevronRight size={18} strokeWidth={1.9} aria-hidden="true" />
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="mt-3 text-caption text-text-muted">{text.lowNote}</p>
    </section>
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

function IconButton({ label, disabled = false, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="flex size-11 items-center justify-center rounded-control border border-divider text-green hover:bg-green-tint disabled:cursor-not-allowed disabled:opacity-40 md:size-9"
    >
      {children}
    </button>
  );
}
