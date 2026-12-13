"use client";

import { CircleAlert, CircleCheck, CreditCard, Minus, Plus, Printer as PrinterIcon, ReceiptText, ScanBarcode, Search, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useId, useMemo, useRef, useState, useTransition } from "react";
import { ExpiryBadge } from "@/components/expiry-badge";
import { PlacePicker } from "@/components/place-picker";
import { ReceiptPrint, type ReceiptText as ReceiptWords } from "@/components/receipt";
import { CameraView } from "@/components/scanner/scan-panel";
import type { ScanText, Units } from "@/components/scanner/scan-card";
import { COUNTER_COOKIE } from "@/lib/counter-place";
import { formatDay, type Dates } from "@/lib/dates";
import { expiryState, parseDay } from "@/lib/expiry";
import { formatRs } from "@/lib/format";
import { fill, type Messages } from "@/lib/i18n";
import type { Printer } from "@/lib/label-rules";
import { rsToPaisa } from "@/lib/product-rules";
import {
  PAY_METHODS, addScan, billTotals, checkCustomer, checkPayments, discountFromPct, lineTotal, matchCode, parsePct, pickBatches, quickCash, setLineQty, usableQty,
  type BillLine, type CounterItem, type PayMethod, type Payment,
} from "@/lib/sale-rules";
import { tidyScan } from "@/lib/scan-rules";
import { Photo } from "../inventory/products/product-table";
import { primaryButton, secondaryButton } from "../settings/staff/staff-ui";
import { sell, type SaleResult } from "./actions";

// The counter (T23b). Everything happens in the browser until Sell: the items
// are loaded once, a scan (camera, USB scanner typing into the search box,
// or a tap on a tile) is matched here at once and adds the item or 1 to its
// line, and the totals follow. Sell sends the bill to save_sale(), which
// works it all out again. The layout copies the brand board's tablet POS.
// After Sell the receipt prints at once (T23c): the print window opens by
// itself, on the first receipt printer switched on (80mm, 58mm, then A4).

type Text = { pos: Messages["pos"]; expiry: Messages["expiry"]; scan: ScanText; units: Units; receipt: ReceiptWords };
type Sold = Extract<SaleResult, { ok: true }>;
type Note = { good: boolean; text: string } | null;
type PayChoice = PayMethod | "mixed";
type DiscountMode = "rs" | "pct";

const rs = (paisa: number) => formatRs(paisa / 100);
const field =
  "h-12 w-full min-w-0 rounded-control border border-input-border bg-surface px-3 text-body text-charcoal aria-invalid:border-danger md:h-10";

/** "Harpic · 500ml" (no size: the product name alone). */
const itemName = (item: CounterItem) => (item.size ? `${item.productName} · ${item.size}` : item.productName);
const inStock = (item: CounterItem) => item.looseQty + item.batches.reduce((sum, b) => sum + b.qty, 0);

export function Counter({ places, placeId, remember, startItems, startCode, today, vatCharged, canDiscount, canSellExpired, printer, dates, text }: {
  places: { id: string; name: string; href: string }[];
  placeId: string;
  /** The place was picked (it is in the address), so this device opens on it from now on. */
  remember: boolean;
  startItems: CounterItem[];
  startCode: string | null;
  today: string;
  vatCharged: boolean;
  canDiscount: boolean;
  canSellExpired: boolean;
  /** Where receipts print. */
  printer: Printer;
  dates: Dates;
  text: Text;
}) {
  const t = text.pos;
  const id = useId();
  const searchBox = useRef<HTMLInputElement>(null);
  const payDialog = useRef<HTMLDialogElement>(null);
  const expiredDialog = useRef<HTMLDialogElement>(null);
  const [items, setItems] = useState(startItems);
  const [lines, setLines] = useState<BillLine[]>([]);
  const [query, setQuery] = useState("");
  const [note, setNote] = useState<Note>(null);
  const [camera, setCamera] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [discountText, setDiscountText] = useState("");
  const [discountMode, setDiscountMode] = useState<DiscountMode>("rs");
  const [askExpired, setAskExpired] = useState<{ item: CounterItem; batchId: string | null } | null>(null);
  const [payRound, setPayRound] = useState(0);
  // The last sale, its receipt, and a count that prints it each time it goes up.
  const [lastSale, setLastSale] = useState<Sold | null>(null);
  const [printRound, setPrintRound] = useState(0);

  const byId = useMemo(() => new Map(items.map((i) => [i.variantId, i])), [items]);
  const priced = lines.flatMap((line) => {
    const item = byId.get(line.variantId);
    return item ? [{ line, item, price: lineTotal(item, line.qty, line.typedPrice) }] : [];
  });
  const subtotal = priced.reduce((sum, p) => sum + p.price.total, 0);
  // One discount for the bill, typed in Rs or as a percent of the subtotal; the sale keeps Rs.
  const discount = discountMode === "pct" ? discountFromPct(subtotal, discountText) : rsToPaisa(discountText) ?? 0;
  // Kept with the sale so the receipt says "Discount (10%)".
  const discountPct = discountMode === "pct" && discount ? parsePct(discountText) : null;
  const discountOk = discount !== null && Number.isInteger(discount) && discount >= 0;
  const discountTooBig = discountOk && discount > subtotal;
  const totals = billTotals(priced.map((p) => p.price.total), discountOk ? discount : 0, vatCharged);
  const count = lines.reduce((sum, l) => sum + l.qty, 0);
  const canPay = priced.length > 0 && discountOk && !discountTooBig;

  /** Lines after a change, if their stock allows it; else a red note and null. */
  const allowed = useCallback((next: BillLine[], variantId: string): BillLine[] | "expired" | null => {
    const line = next.find((l) => l.variantId === variantId);
    const item = byId.get(variantId);
    if (!line || !item) return next;
    const got = pickBatches(item, line.qty, line.pinned, line.expiredReason !== null, today);
    if (got.ok) return next;
    if (got.reason === "expired") return "expired";
    setNote({ good: false, text: fill(got.usable > 0 ? t.onlyLeft : t.noneLeft, { count: got.usable, name: itemName(item) }) });
    return null;
  }, [byId, today, t]);

  const add = useCallback((item: CounterItem, batchId: string | null) => {
    const next = allowed(addScan(lines, item.variantId, batchId), item.variantId);
    if (next === "expired") {
      if (canSellExpired) {
        setAskExpired({ item, batchId });
        expiredDialog.current?.showModal();
      } else {
        setNote({ good: false, text: fill(batchId ? t.expiredBatch : t.expiredOnly, { name: itemName(item) }) });
      }
      return;
    }
    if (!next) return;
    setLines(next);
    setNote({ good: true, text: fill(t.added, { name: itemName(item) }) });
  }, [allowed, canSellExpired, lines, t]);

  /** A scanned or typed code, or a name typed and Enter. */
  const handle = useCallback((raw: string) => {
    const code = tidyScan(raw);
    const found = code ? matchCode(items, code) : null;
    if (found) {
      add(found.item, found.batchId);
      setQuery("");
      return;
    }
    const shown = search(items, raw);
    if (shown.length === 1) {
      add(shown[0], null);
      setQuery("");
    } else if (shown.length === 0) {
      setNote({ good: false, text: code ? fill(t.unknownCode, { code }) : raw.trim() ? fill(t.noMatch, { text: raw.trim() }) : t.badCode });
    }
  }, [add, items, t]);

  // The scan card's "Sell" opens the counter with ?code=: add it once.
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !startCode) return;
    started.current = true;
    handle(startCode);
  }, [handle, startCode]);

  // Only a picked place is kept: a showroom that stops selling for a day must
  // not turn its laptop into Company's for good.
  useEffect(() => {
    if (remember) document.cookie = `${COUNTER_COOKIE}=${placeId}; path=/pos; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
  }, [remember, placeId]);

  // A USB scanner types fast and presses Enter: send what is typed outside a
  // box to the search box.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const el = document.activeElement;
      if (event.ctrlKey || event.metaKey || event.altKey || event.key.length !== 1 || event.key === " ") return;
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || (el instanceof HTMLElement && el.isContentEditable)) return;
      if (document.querySelector("dialog[open]")) return;
      searchBox.current?.focus();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  const setQty = (variantId: string, qty: number) => {
    const next = allowed(setLineQty(lines, variantId, qty), variantId);
    if (next && next !== "expired") setLines(next);
  };
  const setTyped = (variantId: string, typedPrice: number | null) =>
    setLines((all) => all.map((l) => (l.variantId === variantId ? { ...l, typedPrice } : l)));

  const shown = search(items, query);
  const onBill = new Map(lines.map((l) => [l.variantId, l.qty]));

  function openPay() {
    setPayRound((r) => r + 1); // a fresh box each time; it opens itself
  }
  function sold(result: Sold) {
    payDialog.current?.close();
    setLastSale(result);
    if (result.receipt) setPrintRound((r) => r + 1);
    setItems(result.items);
    setLines([]);
    setDiscountText("");
    setDiscountMode("rs");
    setSheet(false);
    setNote({ good: true, text: result.change ? fill(t.savedChange, { code: result.code, change: rs(result.change) }) : fill(t.saved, { code: result.code }) });
    searchBox.current?.focus();
  }

  const bill = (
    <BillPanel
      priced={priced}
      count={count}
      totals={totals}
      today={today}
      dates={dates}
      text={text}
      canDiscount={canDiscount}
      discountText={discountText}
      discountMode={discountMode}
      onDiscountMode={setDiscountMode}
      discountProblem={!discountOk ? (discountMode === "pct" ? t.badPct : t.badRs) : discountTooBig ? t.discountTooBig : null}
      onDiscount={setDiscountText}
      onQty={setQty}
      onTyped={setTyped}
      onClear={() => {
        setLines([]);
        setDiscountText("");
        setDiscountMode("rs");
        setNote(null);
      }}
      onPay={openPay}
      canPay={canPay}
      vatCharged={vatCharged}
    />
  );

  return (
    <div className="pb-24 lg:pb-0">
      <div className="mt-2 mb-3 flex flex-wrap items-center justify-between gap-3">
        <h1 className={places.length > 1 ? "sr-only" : "text-title"}>{t.title}</h1>
        {places.length > 1 && (
          <PlacePicker
            places={places} value={placeId} label={t.place}
            big={{
              from: t.sellingFrom, change: t.changePlace,
              // Each place has its own bill: leaving one with items empties it.
              ask: lines.length > 0 ? { title: t.leaveTitle, body: t.leaveBody, confirm: t.leaveConfirm, cancel: t.leaveCancel } : undefined,
            }}
          />
        )}
        <Link href={places.length > 1 ? `/sales/bills?place=${placeId}` : "/sales/bills"} className={secondaryButton}>
          <ReceiptText size={18} strokeWidth={1.9} aria-hidden="true" />
          {t.salesLink}
        </Link>
      </div>

      <div className="flex items-start gap-4">
        <section aria-label={t.itemsLabel} className="min-w-0 flex-1">
          <form
            role="search"
            onSubmit={(event) => {
              event.preventDefault();
              handle(query);
            }}
            className="flex h-12 items-center gap-2 rounded-control border border-input-border bg-surface pr-1.5 pl-3 md:h-11"
          >
            <Search size={18} strokeWidth={1.9} aria-hidden="true" className="shrink-0 text-text-muted" />
            <label htmlFor={`${id}-search`} className="sr-only">{t.searchLabel}</label>
            <input
              ref={searchBox}
              id={`${id}-search`}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              autoFocus
              autoComplete="off"
              spellCheck={false}
              enterKeyHint="search"
              maxLength={80}
              placeholder={t.search}
              className="h-full min-w-0 flex-1 bg-transparent text-body outline-none placeholder:text-text-muted"
            />
            <button
              type="button"
              onClick={() => setCamera((c) => !c)}
              aria-pressed={camera}
              aria-label={camera ? t.cameraClose : t.cameraOpen}
              title={camera ? t.cameraClose : t.cameraOpen}
              className="flex size-9 shrink-0 items-center justify-center rounded-control bg-green-tint text-green hover:bg-green hover:text-white"
            >
              {camera ? <X size={18} strokeWidth={2} aria-hidden="true" /> : <ScanBarcode size={18} strokeWidth={1.9} aria-hidden="true" />}
            </button>
          </form>

          {camera && (
            <div className="mt-3 rounded-card bg-surface p-3 shadow-card">
              <CameraView text={text.scan} onRead={handle} autoStart />
            </div>
          )}

          <div aria-live="polite" className="mt-2 min-h-6">
            {note && (
              <p role={note.good ? "status" : "alert"} className={`flex items-start gap-2 text-body-sm ${note.good ? "text-good" : "text-danger"}`}>
                {note.good
                  ? <CircleCheck size={18} strokeWidth={1.9} aria-hidden="true" className="mt-0.5 shrink-0" />
                  : <CircleAlert size={18} strokeWidth={1.9} aria-hidden="true" className="mt-0.5 shrink-0" />}
                {note.text}
              </p>
            )}
            {lastSale && lines.length === 0 && (
              <p className="mt-1.5 flex flex-wrap gap-2">
                {lastSale.receipt && (
                  <button type="button" onClick={() => setPrintRound((r) => r + 1)} className={smallButton}>
                    <PrinterIcon size={16} strokeWidth={1.9} aria-hidden="true" />
                    {t.printReceipt}
                  </button>
                )}
                <Link href={`/sales/${lastSale.id}`} className={smallButton}>{fill(t.openSale, { code: lastSale.code })}</Link>
              </p>
            )}
          </div>

          {items.length === 0 ? (
            <p className="mt-2 rounded-card bg-surface p-5 text-body-sm text-text-muted shadow-card">{t.noItems}</p>
          ) : (
            <ul className="mt-1 grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
              {shown.map((item) => {
                // Good stock only; a tile with only expired stock still opens "Sell expired stock?".
                const have = usableQty(item, false, today);
                const qty = onBill.get(item.variantId);
                return (
                  <li key={item.variantId}>
                    <button
                      type="button"
                      disabled={inStock(item) === 0}
                      onClick={() => add(item, null)}
                      className="relative flex h-full w-full flex-col rounded-card border border-divider bg-surface p-2.5 text-left transition-colors hover:border-green disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <Photo url={item.photoUrl} size="h-20 w-full" contain />
                      <span className="mt-1.5 line-clamp-2 text-body-sm">{itemName(item)}</span>
                      <span className="mt-auto pt-0.5 text-body-sm font-bold">{rs(item.price)}</span>
                      <span className={`text-caption ${have === 0 ? "text-danger" : "text-text-muted"}`}>
                        {have === 0 ? t.outOfStock : fill(t.left, { count: have.toLocaleString("en-IN") })}
                      </span>
                      {qty ? (
                        <span className="absolute top-1.5 right-1.5 rounded-full bg-green px-2 py-0.5 text-caption font-semibold text-white">
                          <span className="sr-only">{fill(t.inBill, { count: qty })}</span>
                          <span aria-hidden="true">{qty}</span>
                        </span>
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {items.length > 0 && shown.length === 0 && (
            <p className="mt-2 text-body-sm text-text-muted">{fill(t.noMatch, { text: query.trim() })}</p>
          )}
        </section>

        {/* Laptop and tablet: the bill beside the items. */}
        <aside aria-label={fill(t.billTitle, { count })} className="sticky top-3 hidden w-[22rem] shrink-0 lg:block">
          {bill}
        </aside>
      </div>

      {/* Phone: a bottom bar with the total and Pay Now; the bill opens as a sheet. */}
      <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-10 md:bottom-0 lg:hidden">
        {sheet && (
          <div aria-label={fill(t.billTitle, { count })} role="region" className="max-h-[65vh] overflow-y-auto border-t border-divider bg-canvas px-3 pt-3 shadow-sheet">
            {bill}
          </div>
        )}
        <div className="flex items-center gap-3 border-t border-divider bg-surface px-4 py-2.5">
          <button type="button" onClick={() => setSheet((s) => !s)} aria-expanded={sheet} className="min-w-0 flex-1 text-left">
            <span className="block text-caption text-text-muted">{sheet ? t.hideBill : fill(t.billTitle, { count })}</span>
            <span className="block text-heading font-bold">{rs(totals.total)}</span>
          </button>
          <button type="button" onClick={openPay} disabled={!canPay} className={payButton}>
            <CreditCard size={19} strokeWidth={1.9} aria-hidden="true" />
            {t.payNow}
          </button>
        </div>
      </div>

      <PayDialog
        key={payRound}
        open={payRound > 0}
        dialog={payDialog}
        placeId={placeId}
        priced={priced}
        totals={totals}
        text={t}
        onSold={sold}
        onItems={setItems}
        discountPct={discountPct}
      />

      {lastSale?.receipt && (
        <ReceiptPrint data={lastSale.receipt} printer={printer} printNow={printRound} lang={dates.lang} text={text.receipt} />
      )}

      <ExpiredDialog
        dialog={expiredDialog}
        ask={askExpired}
        text={t}
        onAllow={(reason) => {
          if (!askExpired) return;
          const { item, batchId } = askExpired;
          const added = addScan(lines, item.variantId, batchId).map((l) => (l.variantId === item.variantId ? { ...l, expiredReason: reason } : l));
          const next = allowed(added, item.variantId);
          expiredDialog.current?.close();
          setAskExpired(null);
          if (next && next !== "expired") {
            setLines(next);
            setNote({ good: true, text: fill(t.added, { name: itemName(item) }) });
          }
        }}
      />
    </div>
  );
}

const smallButton =
  "inline-flex h-9 items-center gap-1.5 rounded-control border border-input-border bg-surface px-3 text-body-sm font-medium text-charcoal hover:border-green hover:text-green";

const payButton =
  "inline-flex h-12 shrink-0 items-center justify-center gap-2 rounded-control bg-tangerine px-5 text-body font-bold text-charcoal transition-[filter] duration-150 hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-50";

/** Items whose name, size or codes have the typed text. */
function search(items: readonly CounterItem[], query: string): CounterItem[] {
  const key = query.trim().toLowerCase();
  if (!key) return [...items].sort((a, b) => Number(inStock(b) > 0) - Number(inStock(a) > 0));
  return items.filter((i) =>
    [itemName(i), i.variantCode, i.productCode, i.barcode ?? ""].some((v) => v.toLowerCase().includes(key)),
  ).sort((a, b) => Number(inStock(b) > 0) - Number(inStock(a) > 0));
}

type Priced = { line: BillLine; item: CounterItem; price: ReturnType<typeof lineTotal> };

function BillPanel({ priced, count, totals, today, dates, text, canDiscount, discountText, discountMode, onDiscountMode, discountProblem, onDiscount, onQty, onTyped, onClear, onPay, canPay, vatCharged }: {
  priced: Priced[];
  count: number;
  totals: ReturnType<typeof billTotals>;
  today: string;
  dates: Dates;
  text: Text;
  canDiscount: boolean;
  discountText: string;
  discountMode: DiscountMode;
  onDiscountMode: (mode: DiscountMode) => void;
  discountProblem: string | null;
  onDiscount: (value: string) => void;
  onQty: (variantId: string, qty: number) => void;
  onTyped: (variantId: string, price: number | null) => void;
  onClear: () => void;
  onPay: () => void;
  canPay: boolean;
  vatCharged: boolean;
}) {
  const t = text.pos;
  const id = useId();
  return (
    <div className="flex flex-col rounded-card bg-surface p-4 shadow-card">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-heading font-bold">{fill(t.billTitle, { count })}</h2>
        {priced.length > 0 && (
          <button type="button" onClick={onClear} className="text-body-sm font-medium text-green hover:underline">{t.clear}</button>
        )}
      </div>

      {priced.length === 0 ? (
        <p className="mt-3 border-t border-divider pt-3 text-body-sm text-text-muted">{t.emptyBill}</p>
      ) : (
        <ul className="mt-2">
          {priced.map((p) => (
            <BillLineRow key={p.line.variantId} priced={p} today={today} dates={dates} text={text} canDiscount={canDiscount} onQty={onQty} onTyped={onTyped} />
          ))}
        </ul>
      )}

      <dl className="mt-1 grid grid-cols-[1fr_auto] gap-y-1 border-t border-divider pt-2 text-body-sm">
        <dt>{t.subtotal}</dt>
        <dd className="text-right">{rs(totals.subtotal)}</dd>
        <dt className="self-center">{canDiscount ? <label htmlFor={`${id}-discount`}>{t.discount}</label> : t.discount}</dt>
        <dd className="text-right">
          {canDiscount ? (
            <span className="inline-flex items-center gap-1.5">
              <input
                id={`${id}-discount`}
                value={discountText}
                onChange={(e) => onDiscount(e.target.value)}
                inputMode="decimal"
                placeholder="0"
                aria-label={discountMode === "pct" ? t.discountPctLabel : t.discountLabel}
                aria-invalid={discountProblem !== null || undefined}
                aria-describedby={discountProblem ? `${id}-discount-note` : undefined}
                className="h-9 w-20 rounded-control border border-input-border bg-surface px-2 text-right text-body-sm aria-invalid:border-danger"
              />
              <span role="radiogroup" aria-label={t.discountIn} className="inline-flex h-9 overflow-hidden rounded-control border border-input-border">
                {(["rs", "pct"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    role="radio"
                    aria-checked={discountMode === mode}
                    onClick={() => {
                      if (mode === discountMode) return;
                      onDiscountMode(mode);
                      onDiscount("");
                    }}
                    className={`w-9 text-body-sm font-semibold ${discountMode === mode ? "bg-green text-white" : "bg-surface text-charcoal hover:bg-green-tint"}`}
                  >
                    {mode === "rs" ? t.rsSign : "%"}
                  </button>
                ))}
              </span>
            </span>
          ) : (
            rs(totals.discount)
          )}
        </dd>
        {canDiscount && discountMode === "pct" && totals.discount > 0 && !discountProblem && (
          <dd className="col-span-2 text-right text-caption text-text-muted">{fill(t.pctIs, { amount: rs(totals.discount) })}</dd>
        )}
      </dl>
      {discountProblem && <p id={`${id}-discount-note`} className="mt-1 text-caption text-danger">{discountProblem}</p>}
      <div className="mt-2 flex items-center justify-between rounded-control bg-surface-muted px-2.5 py-1.5 text-heading font-bold">
        <span>{t.total}</span>
        <span>{rs(totals.total)}</span>
      </div>
      {vatCharged && (
        <p className="mt-1 flex justify-between text-caption text-text-muted">
          <span>{t.vatInside}</span>
          <span>{rs(totals.vat)}</span>
        </p>
      )}
      <button type="button" onClick={onPay} disabled={!canPay} className={`${payButton} mt-3 w-full max-lg:hidden`}>
        <CreditCard size={19} strokeWidth={1.9} aria-hidden="true" />
        {t.payNow}
      </button>
    </div>
  );
}

function BillLineRow({ priced, today, dates, text, canDiscount, onQty, onTyped }: {
  priced: Priced; today: string; dates: Dates; text: Text; canDiscount: boolean;
  onQty: (variantId: string, qty: number) => void;
  onTyped: (variantId: string, price: number | null) => void;
}) {
  const t = text.pos;
  const id = useId();
  const { line, item, price } = priced;
  const name = itemName(item);
  const [qtyText, setQtyText] = useState<string | null>(null);
  const [editing, setEditing] = useState(line.typedPrice !== null);
  const [typedText, setTypedText] = useState(line.typedPrice === null ? "" : String(line.typedPrice / 100));

  // The batch sold first: its expiry under the line (BS), with a badge when it is close.
  const picks = pickBatches(item, line.qty, line.pinned, line.expiredReason !== null, today);
  const first = picks.ok ? picks.picks.map((p) => item.batches.find((b) => b.id === p.batchId)?.expiresOn ?? null).filter(Boolean).sort()[0] ?? null : null;
  const day = first ? parseDay(first) : null;
  const now = parseDay(today);
  const state = day && now ? expiryState(day, now, item.warnDays) : null;

  const typed = rsToPaisa(typedText);
  const typedBad = typedText.trim() !== "" && (typed === null || !Number.isInteger(typed) || typed <= 0 || (item.mrp !== null && typed > item.mrp));

  return (
    <li className="flex gap-2.5 border-t border-divider py-2.5">
      <Photo url={item.photoUrl} size="size-10" contain />
      <div className="min-w-0 flex-1">
        <p className="text-body-sm font-semibold">{name}</p>
        <p className="text-caption text-text-muted">
          {line.typedPrice !== null ? fill(t.priceEach, { price: rs(line.typedPrice) }) : rs(item.price)}
          {price.parts.some((part) => part.qty > 1) && (
            <> · {price.parts.filter((part) => part.qty > 1).map((part) => fill(t.setPart, { qty: part.qty, price: rs(part.price) })).join(", ")}</>
          )}
        </p>
        {day && state && (
          <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-caption text-text-muted">
            {fill(t.expiresOn, { date: formatDay(day, dates) })}
            {state.state !== "ok" && <ExpiryBadge state={state.state} daysLeft={state.daysLeft} text={text.expiry} />}
          </p>
        )}
        {line.expiredReason && <p className="mt-0.5 text-caption text-danger">{fill(t.expiredAllowed, { reason: line.expiredReason })}</p>}
        <div className="mt-1.5 flex items-center gap-2">
          <div className="inline-flex h-9 items-center rounded-control border border-divider">
            <button type="button" onClick={() => onQty(line.variantId, line.qty - 1)} aria-label={fill(t.less, { name })} className="flex h-full w-9 items-center justify-center">
              {line.qty === 1 ? <Trash2 size={15} strokeWidth={1.9} aria-hidden="true" className="text-danger" /> : <Minus size={15} strokeWidth={2} aria-hidden="true" />}
            </button>
            <input
              value={qtyText ?? String(line.qty)}
              onChange={(e) => setQtyText(e.target.value.replace(/\D/g, "").slice(0, 5))}
              onFocus={(e) => e.target.select()}
              onBlur={() => {
                if (qtyText !== null && qtyText !== "") onQty(line.variantId, Number(qtyText));
                setQtyText(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
              }}
              inputMode="numeric"
              aria-label={fill(t.qtyOf, { name })}
              className="h-full w-11 border-x border-divider bg-transparent text-center text-body-sm"
            />
            <button type="button" onClick={() => onQty(line.variantId, line.qty + 1)} aria-label={fill(t.more, { name })} className="flex h-full w-9 items-center justify-center text-green">
              <Plus size={15} strokeWidth={2} aria-hidden="true" />
            </button>
          </div>
          {canDiscount && !editing && (
            <button type="button" onClick={() => setEditing(true)} className="text-caption font-medium text-green hover:underline">{t.changePrice}</button>
          )}
        </div>
        {canDiscount && editing && (
          <div className="mt-1.5">
            <label htmlFor={`${id}-price`} className="block text-caption">{t.typedPrice}</label>
            <div className="mt-0.5 flex items-center gap-2">
              <input
                id={`${id}-price`}
                value={typedText}
                onChange={(e) => {
                  setTypedText(e.target.value);
                  const v = rsToPaisa(e.target.value);
                  const good = v !== null && Number.isInteger(v) && v > 0 && (item.mrp === null || v <= item.mrp);
                  onTyped(line.variantId, good ? v : null);
                }}
                inputMode="decimal"
                aria-invalid={typedBad || undefined}
                aria-describedby={typedBad ? `${id}-price-note` : undefined}
                className="h-9 w-24 rounded-control border border-input-border bg-surface px-2 text-body-sm aria-invalid:border-danger"
              />
              <button
                type="button"
                onClick={() => {
                  setEditing(false);
                  setTypedText("");
                  onTyped(line.variantId, null);
                }}
                className="text-caption font-medium text-green hover:underline"
              >
                {t.normalPrice}
              </button>
            </div>
            {typedBad && <p id={`${id}-price-note`} className="mt-0.5 text-caption text-danger">{fill(t.overMrp, { mrp: rs(item.mrp ?? 0) })}</p>}
          </div>
        )}
      </div>
      <p className="shrink-0 pt-0.5 text-body-sm font-bold">{rs(price.total)}</p>
    </li>
  );
}

function PayDialog({ open, dialog, placeId, priced, totals, discountPct, text, onSold, onItems }: {
  /** Opens as soon as it shows (a new one each time Pay Now is pressed). */
  open: boolean;
  dialog: React.RefObject<HTMLDialogElement | null>;
  placeId: string;
  priced: Priced[];
  totals: ReturnType<typeof billTotals>;
  discountPct: number | null;
  text: Messages["pos"];
  onSold: (result: Sold) => void;
  onItems: (items: CounterItem[]) => void;
}) {
  const t = text;
  const id = useId();
  const total = totals.total;
  const [method, setMethod] = useState<PayChoice>("cash");
  const [cashText, setCashText] = useState("");
  const [parts, setParts] = useState<Record<PayMethod, string>>({ cash: "", esewa: "", khalti: "", bank: "" });
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    if (open && !dialog.current?.open) dialog.current?.showModal();
  }, [open, dialog]);

  const cash = rsToPaisa(cashText);
  const cashOk = cash === null || (Number.isInteger(cash) && cash >= 0);
  const payments: Payment[] = method === "mixed"
    ? PAY_METHODS.flatMap((m) => {
      const v = rsToPaisa(parts[m]);
      return v && Number.isInteger(v) && v > 0 ? [{ method: m, amount: v }] : [];
    })
    : total > 0 ? [{ method, amount: total }] : [];
  const cashPart = payments.find((p) => p.method === "cash")?.amount ?? 0;
  const received = cashPart > 0 && cashOk ? cash : null;
  const check = checkPayments(total, payments, received);
  const mixedBad = method === "mixed" && PAY_METHODS.some((m) => parts[m].trim() !== "" && !(Number.isInteger(rsToPaisa(parts[m]) ?? NaN)));
  const customer = checkCustomer(name, phone);
  const ready = check.ok && cashOk && !mixedBad && customer.ok && !pending;

  function save() {
    if (!check.ok || !customer.ok) return;
    setError(null);
    start(async () => {
      const result = await sell({
        locationId: placeId,
        expectedTotal: total,
        discount: totals.discount,
        discountPct,
        lines: priced.map(({ line }) => ({
          variantId: line.variantId, qty: line.qty, typedPrice: line.typedPrice, expiredReason: line.expiredReason, batches: line.pinned,
        })),
        payments,
        cashReceived: received,
        customerName: customer.name,
        customerPhone: customer.phone,
      });
      if (result.ok) {
        onSold(result);
        return;
      }
      if (result.items) onItems(result.items);
      setError(fill(t.errors[result.reason], { total: rs(result.detail ?? 0) }));
    });
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby={`${id}-title`}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[min(30rem,calc(100vw-2rem))] overflow-y-auto rounded-card bg-surface p-5 text-charcoal shadow-sheet backdrop:bg-charcoal/40"
    >
      <div className="flex items-start justify-between gap-3">
        <h2 id={`${id}-title`} className="text-heading font-bold">{fill(t.payTitle, { total: rs(total) })}</h2>
        <button type="button" onClick={() => dialog.current?.close()} aria-label={t.back} className="-mt-1 -mr-1 flex size-10 items-center justify-center rounded-control hover:bg-surface-muted">
          <X size={20} strokeWidth={1.9} aria-hidden="true" />
        </button>
      </div>

      {total > 0 && (
        <fieldset className="mt-3">
          <legend className="text-label">{t.methodsLabel}</legend>
          <div className="mt-1.5 grid grid-cols-3 gap-2 sm:grid-cols-5">
            {([...PAY_METHODS, "mixed"] as PayChoice[]).map((m) => (
              <label
                key={m}
                className={`flex h-11 cursor-pointer items-center justify-center rounded-control border text-body-sm font-semibold has-focus-visible:outline-2 has-focus-visible:outline-green ${method === m ? "border-green bg-green text-white" : "border-input-border bg-surface hover:bg-green-tint"}`}
              >
                <input type="radio" name={`${id}-method`} value={m} checked={method === m} onChange={() => setMethod(m)} className="sr-only" />
                {t.methods[m]}
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {method === "mixed" && total > 0 && (
        <div className="mt-3">
          <p className="text-caption text-text-muted">{t.mixedHint}</p>
          <div className="mt-1.5 grid grid-cols-2 gap-2">
            {PAY_METHODS.map((m) => (
              <div key={m}>
                <label htmlFor={`${id}-${m}`} className="block text-caption">{fill(t.amountFor, { method: t.methods[m] })}</label>
                <input
                  id={`${id}-${m}`}
                  value={parts[m]}
                  onChange={(e) => setParts((all) => ({ ...all, [m]: e.target.value }))}
                  inputMode="decimal"
                  className={field}
                />
              </div>
            ))}
          </div>
          {!check.ok && check.reason === "notTotal" && (
            <p className="mt-1.5 flex justify-between text-body-sm font-semibold text-danger">
              <span>{check.short > 0 ? t.leftToPay : t.tooMuch}</span>
              <span>{rs(Math.abs(check.short))}</span>
            </p>
          )}
        </div>
      )}

      {cashPart > 0 && (
        <div className="mt-3">
          <label htmlFor={`${id}-received`} className="block text-label">{t.cashReceived}</label>
          <input
            id={`${id}-received`}
            value={cashText}
            onChange={(e) => setCashText(e.target.value)}
            inputMode="decimal"
            autoFocus
            placeholder={String(cashPart / 100)}
            aria-invalid={!cashOk || (check.ok === false && check.reason === "short") || undefined}
            className={`${field} mt-1`}
          />
          <div className="mt-1.5 flex flex-wrap gap-2">
            {[cashPart, ...quickCash(cashPart)].map((amount, i) => (
              <button
                key={amount}
                type="button"
                onClick={() => setCashText(String(amount / 100))}
                className="h-9 rounded-full border border-input-border px-3 text-body-sm hover:bg-green-tint"
              >
                {i === 0 ? t.exact : rs(amount)}
              </button>
            ))}
          </div>
          {check.ok ? (
            <p className="mt-2 flex items-center justify-between rounded-control bg-good-bg px-3 py-2 text-heading font-bold text-good">
              <span>{t.change}</span>
              <span>{rs(check.change)}</span>
            </p>
          ) : check.reason === "short" ? (
            <p className="mt-2 flex items-center justify-between rounded-control bg-danger-bg px-3 py-2 text-heading font-bold text-danger">
              <span>{t.short}</span>
              <span>{rs(check.short)}</span>
            </p>
          ) : null}
        </div>
      )}

      <fieldset className="mt-4">
        <legend className="text-label">{t.customer}</legend>
        <div className="mt-1 grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div>
            <label htmlFor={`${id}-name`} className="block text-caption">{t.customerName}</label>
            <input
              id={`${id}-name`}
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="off"
              maxLength={100}
              aria-invalid={(!customer.ok && customer.field === "name") || undefined}
              className={field}
            />
            {!customer.ok && customer.field === "name" && <p className="mt-0.5 text-caption text-danger">{t.badName}</p>}
          </div>
          <div>
            <label htmlFor={`${id}-phone`} className="block text-caption">{t.customerPhone}</label>
            <input
              id={`${id}-phone`}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              type="tel"
              autoComplete="off"
              maxLength={24}
              aria-invalid={(!customer.ok && customer.field === "phone") || undefined}
              className={field}
            />
            {!customer.ok && customer.field === "phone" && <p className="mt-0.5 text-caption text-danger">{t.badPhone}</p>}
          </div>
        </div>
      </fieldset>

      {error && (
        <p role="alert" className="mt-3 flex items-start gap-2 text-body-sm text-danger">
          <CircleAlert size={18} strokeWidth={1.9} aria-hidden="true" className="mt-0.5 shrink-0" />
          {error}
        </p>
      )}

      <div className="mt-4 flex flex-wrap justify-end gap-3">
        <button type="button" onClick={() => dialog.current?.close()} className={secondaryButton}>{t.back}</button>
        <button type="button" onClick={save} disabled={!ready} className={`${primaryButton} min-w-40 text-heading disabled:cursor-not-allowed`}>
          {pending ? t.selling : t.sell}
        </button>
      </div>
    </dialog>
  );
}

function ExpiredDialog({ dialog, ask, text, onAllow }: {
  dialog: React.RefObject<HTMLDialogElement | null>;
  ask: { item: CounterItem; batchId: string | null } | null;
  text: Messages["pos"];
  onAllow: (reason: string) => void;
}) {
  const id = useId();
  const [reason, setReason] = useState("");
  const tidy = reason.trim().replace(/\s+/g, " ");
  return (
    <dialog
      ref={dialog}
      aria-labelledby={`${id}-title`}
      onClose={() => setReason("")}
      className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-card bg-surface p-5 text-charcoal shadow-sheet backdrop:bg-charcoal/40"
    >
      <h2 id={`${id}-title`} className="text-heading">{text.expiredTitle}</h2>
      <p className="mt-2 text-body-sm text-text-muted">{fill(text.expiredBody, { name: ask ? itemName(ask.item) : "" })}</p>
      <label htmlFor={`${id}-reason`} className="mt-3 block text-label">{text.expiredReason}</label>
      <input id={`${id}-reason`} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} className={`${field} mt-1`} />
      <div className="mt-4 flex flex-wrap justify-end gap-3">
        <button type="button" onClick={() => dialog.current?.close()} className={secondaryButton}>{text.back}</button>
        <button type="button" disabled={!tidy} onClick={() => onAllow(tidy)} className={`${primaryButton} disabled:cursor-not-allowed`}>{text.expiredSell}</button>
      </div>
    </dialog>
  );
}
