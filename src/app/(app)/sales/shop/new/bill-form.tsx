"use client";

import { CircleAlert, CircleCheck, Minus, Plus, Printer, ScanBarcode, Search, TriangleAlert, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState, useTransition } from "react";
import { CameraView } from "@/components/scanner/scan-panel";
import type { ScanText } from "@/components/scanner/scan-card";
import { Select } from "@/components/select";
import { bagLeft } from "@/lib/agent-rules";
import { formatDay, type Dates } from "@/lib/dates";
import { parseDay } from "@/lib/expiry";
import { formatRs } from "@/lib/format";
import { fill, type Messages } from "@/lib/i18n";
import { rsToPaisa } from "@/lib/product-rules";
import { addScan, matchCode, pickBatches, setLineQty, usableQty, type BillLine } from "@/lib/sale-rules";
import { tidyScan } from "@/lib/scan-rules";
import { SHOP_METHODS, billMoney, type ShopItem, type ShopMethod } from "@/lib/shop-bill-rules";
import { Photo } from "../../../inventory/products/product-table";
import { heroButton } from "../../../settings/staff/staff-ui";
import { saveShopBill, shopBillData, type ShopBillPayload, type ShopSide } from "./actions";

// A bill for an external shop (T35), as drawn in the "Selling to shops"
// drawings: the shop with what it owes and a red warning when it is late,
// items found by name or scan, then the bill's money on the right (below on a
// phone): Total, paid now in one or more ways, Baki with its pay-by date, and
// Save and print. Prices are the shop's and can't be typed. The database
// works it all out again in save_shop_bill(); the bill's id is made here once,
// so pressing Save again after a dropped answer finds the first bill.
// An agent's bill (T47, drawing "2 · New bill"): his shops, the goods from his
// bag with "In my bag: 20 → 10", him as the bill's agent instead of "Goods
// taken by", and over the limit he is stopped (no Allow tick).

type Text = { bill: Messages["shopBill"]; pos: Messages["pos"]; scan: ScanText; agent: Messages["agents"] };
type Note = { good: boolean; text: string } | null;
type PayRow = { method: ShopMethod; amount: string };

const rs = (paisa: number) => formatRs(paisa / 100);
const field = "h-12 w-full min-w-0 rounded-control border border-input-border bg-surface px-3 text-body text-charcoal aria-invalid:border-danger md:h-11.5";
const itemName = (item: ShopItem) => (item.size ? `${item.productName} · ${item.size}` : item.productName);

/** "YYYY-MM-DD" plus some days, as a calendar date. */
function plusDays(day: string, days: number) {
  const d = parseDay(day)!;
  const t = new Date(Date.UTC(d.year, d.month - 1, d.day + days));
  return { year: t.getUTCFullYear(), month: t.getUTCMonth() + 1, day: t.getUTCDate() };
}

/** "None left at Company", or for an agent "not in your bag". */
function noneLeft(item: ShopItem, agent: boolean, text: Text) {
  return fill(agent ? text.agent.notInBagNote : text.bill.noneLeft, { name: itemName(item) });
}

function search(items: readonly ShopItem[], query: string): ShopItem[] {
  const key = query.trim().toLowerCase();
  if (!key) return [];
  return items.filter((i) => [itemName(i), i.variantCode, i.productCode, i.barcode ?? ""].some((v) => v.toLowerCase().includes(key)));
}

export function BillForm({ shops, start, today, canCredit, agent, dates, text }: {
  shops: { id: string; name: string }[];
  /** The shop picked from the address, with its items and money. */
  start: ShopSide | null;
  today: string;
  canCredit: boolean;
  /** The logged-in agent and his bag's name; null for the office. */
  agent: { name: string; bag: string } | null;
  dates: Dates;
  text: Text;
}) {
  const t = text.bill;
  const ta = text.agent;
  const noneText = (item: ShopItem) => noneLeft(item, agent !== null, text);
  const id = useId();
  const router = useRouter();
  const searchBox = useRef<HTMLInputElement>(null);
  const [side, setSide] = useState(start);
  const [lines, setLines] = useState<BillLine[]>([]);
  const [query, setQuery] = useState("");
  const [note, setNote] = useState<Note>(null);
  const [camera, setCamera] = useState(false);
  const [pays, setPays] = useState<PayRow[]>([{ method: "cash", amount: "" }]);
  const [deliveredBy, setDeliveredBy] = useState("");
  const [allow, setAllow] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // Made once; a new one only after a bill is saved.
  const [billId, setBillId] = useState(() => crypto.randomUUID());
  const [loading, startLoading] = useTransition();
  const [saving, startSaving] = useTransition();

  const items = side?.items ?? [];
  const byId = new Map(items.map((i) => [i.variantId, i]));
  const priced = lines.flatMap((line) => {
    const item = byId.get(line.variantId);
    return item ? [{ line, item, total: item.price * line.qty }] : [];
  });
  const total = priced.reduce((sum, p) => sum + p.total, 0);
  const pieces = lines.reduce((sum, l) => sum + l.qty, 0);
  const amounts = pays.map((p) => rsToPaisa(p.amount));
  const amountsOk = amounts.every((a) => a === null || Number.isInteger(a));
  const paidNow = amounts.reduce<number>((sum, a) => sum + (a && Number.isInteger(a) ? a : 0), 0);
  const shop = side?.shop ?? null;
  const money = side?.money ?? { owes: 0, late: 0, account: 0, lateDays: 0, lateCode: null };
  const credit = { on: shop?.creditOn ?? false, limit: shop?.creditOn ? shop.creditLimit : null };
  const m = billMoney(total, paidNow, money, credit);
  const blocked = m.block !== null && !(m.block.reason === "overLimit" && canCredit && allow);
  const canSave = shop !== null && priced.length > 0 && amountsOk && !blocked && !saving;
  const payBy = formatDay(plusDays(today, shop?.creditOn ? shop.creditDays ?? 0 : 0), dates);

  const add = useCallback((item: ShopItem, batchId: string | null) => {
    if (item.priceFrom === null) {
      setNote({ good: false, text: fill(t.noPriceNote, { name: itemName(item) }) });
      return;
    }
    const next = addScan(lines, item.variantId, batchId);
    const line = next.find((l) => l.variantId === item.variantId)!;
    const got = pickBatches(item, line.qty, line.pinned, false, today);
    if (!got.ok) {
      setNote({
        good: false,
        text: got.reason === "expired" ? fill(t.expiredOnly, { name: itemName(item) })
          : got.usable > 0 ? fill(text.pos.onlyLeft, { count: got.usable, name: itemName(item) }) : noneLeft(item, agent !== null, text),
      });
      return;
    }
    setLines(next);
    setProblem(null);
    setNote({ good: true, text: fill(text.pos.added, { name: itemName(item) }) });
  }, [lines, t, text, today, agent]);

  /** A scanned or typed code, or a name typed and Enter. */
  const handle = useCallback((raw: string) => {
    if (!side) return;
    const code = tidyScan(raw);
    const found = code ? matchCode(side.items, code) : null;
    if (found) {
      add(found.item as ShopItem, found.batchId);
      setQuery("");
      return;
    }
    const shown = search(side.items, raw);
    if (shown.length === 1) {
      add(shown[0], null);
      setQuery("");
    } else if (shown.length === 0) {
      setNote({ good: false, text: code ? fill(text.pos.unknownCode, { code }) : raw.trim() ? fill(text.pos.noMatch, { text: raw.trim() }) : text.pos.badCode });
    }
  }, [add, side, text.pos]);

  // A USB scanner types fast and presses Enter: send what is typed outside a box to the search box.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const el = document.activeElement;
      if (event.ctrlKey || event.metaKey || event.altKey || event.key.length !== 1 || event.key === " ") return;
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLButtonElement || (el instanceof HTMLElement && el.isContentEditable)) return;
      if (document.querySelector("dialog[open], [popover]:popover-open")) return;
      searchBox.current?.focus();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  const setQty = (variantId: string, qty: number) => {
    const item = byId.get(variantId);
    const next = setLineQty(lines, variantId, qty);
    const line = next.find((l) => l.variantId === variantId);
    if (item && line) {
      const got = pickBatches(item, line.qty, line.pinned, false, today);
      if (!got.ok) {
        const usable = usableQty(item, false, today);
        setNote({ good: false, text: usable > 0 ? fill(text.pos.onlyLeft, { count: usable, name: itemName(item) }) : noneText(item) });
        return;
      }
    }
    setLines(next);
  };

  /** Another shop: the items stay, at its prices. */
  function pickShop(shopId: string) {
    setProblem(null);
    setNote(null);
    setAllow(false);
    // Another shop is another bill: an id from a Save whose answer was lost belongs to the first shop.
    setBillId(crypto.randomUUID());
    startLoading(async () => {
      const fresh = await shopBillData(shopId);
      setSide(fresh);
      window.history.replaceState(null, "", `/sales/shop/new?shop=${shopId}`);
    });
  }

  function save() {
    if (!shop || !canSave) return;
    const payload: ShopBillPayload = {
      id: billId,
      shopId: shop.id,
      lines: priced.map(({ line }) => ({ variantId: line.variantId, qty: line.qty, batches: line.pinned })),
      payments: pays.flatMap((p, i) => (amounts[i] ? [{ method: p.method, amount: amounts[i]! }] : [])),
      expectedTotal: total,
      expectedAccount: money.account,
      deliveredBy: agent ? null : deliveredBy.trim().replace(/\s+/g, " ") || null,
      allowOverLimit: canCredit && allow && m.block?.reason === "overLimit",
    };
    setProblem(null);
    startSaving(async () => {
      try {
        const result = await saveShopBill(payload);
        if (result.ok) {
          setBillId(crypto.randomUUID());
          router.push(`/sales/${result.code}?print=1`);
          return;
        }
        // The lines stay; prices, stock and money come back fresh.
        if (result.side) setSide(result.side);
        const words = t.fails[result.reason];
        setProblem(fill(words, { amount: result.detail === null ? "" : rs(result.detail), count: result.detail ?? 0 }));
      } catch {
        // The answer was lost: the same id is sent again, so Save can't make two bills.
        setProblem(t.fails.failed);
      }
    });
  }

  const blockText = !m.block || !shop ? null
    : m.block.reason === "overpaid" ? fill(t.overpaid, { amount: rs(m.block.by) })
    : m.block.reason === "noCredit" ? fill(t.noCredit, { name: shop.name, amount: rs(m.left) })
    : fill(agent ? ta.overLimit : canCredit ? t.overLimitAllow : t.overLimit, { amount: rs(m.block.by), name: shop.name, owes: rs(m.owesAfter), limit: rs(credit.limit ?? 0) });
  const unused = SHOP_METHODS.filter((x) => !pays.some((p) => p.method === x));
  const methodOptions = (mine: ShopMethod) => SHOP_METHODS.filter((x) => x === mine || unused.includes(x)).map((x) => ({ value: x, label: t.methods[x] }));
  const shown = search(items, query).slice(0, 8);

  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_23.75rem]">
      <div className="flex min-w-0 flex-col gap-4">
        <section aria-label={t.shop} className="flex flex-col gap-3 rounded-card bg-surface p-4 shadow-card md:p-5">
          <div className="flex min-w-0 flex-col gap-1.5">
            <label htmlFor={`${id}-shop`} className="text-label font-medium">{agent ? ta.billShop : t.shop}</label>
            <Select
              id={`${id}-shop`}
              options={shops.map((s) => ({ value: s.id, label: s.name }))}
              value={shop?.id ?? ""}
              onChange={pickShop}
              placeholder={t.pickShop}
              disabled={loading || saving}
            />
          </div>
          {shop && (
            <p className="flex flex-wrap gap-x-5 gap-y-1.5 text-body-sm">
              {money.account > 0
                ? <span>{t.onAccount} <b className="font-semibold">{rs(money.account)}</b></span>
                : <span>{t.owes} <b className="font-semibold">{rs(money.owes)}</b></span>}
              {shop.creditOn ? (
                <>
                  <span>{t.limit} <b className="font-semibold">{rs(shop.creditLimit ?? 0)}</b></span>
                  <span>{t.creditLeft} <b className="font-semibold">{rs(Math.max((shop.creditLimit ?? 0) - money.owes, 0))}</b></span>
                </>
              ) : <span className="text-text-muted">{t.creditOff}</span>}
            </p>
          )}
          {shop && money.late > 0 && (
            <p role="note" className="flex items-start gap-2.5 rounded-control bg-danger-bg px-3.5 py-3 text-body-sm font-medium text-danger">
              <TriangleAlert size={19} strokeWidth={2} aria-hidden="true" className="mt-0.5 shrink-0" />
              {fill(t.late, { amount: rs(money.late), code: money.lateCode ?? "", days: money.lateDays })}
            </p>
          )}
        </section>

        <section aria-label={t.items} className="rounded-card bg-surface p-4 shadow-card md:p-5">
          <form
            role="search"
            onSubmit={(event) => {
              event.preventDefault();
              handle(query);
            }}
            className="flex flex-col gap-1.5"
          >
            <span className="flex flex-wrap items-baseline justify-between gap-x-3">
              <label htmlFor={`${id}-search`} className="text-label font-medium">{agent ? ta.billItems : t.items}</label>
              {agent && <span className="text-caption text-text-muted">{ta.billItemsHint}</span>}
            </span>
            <div className="flex h-12 items-center gap-2 rounded-control border border-input-border bg-surface pr-1.5 pl-3 md:h-11.5">
              <Search size={18} strokeWidth={1.9} aria-hidden="true" className="shrink-0 text-text-muted" />
              <input
                ref={searchBox}
                id={`${id}-search`}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                disabled={!shop}
                autoComplete="off"
                spellCheck={false}
                enterKeyHint="search"
                maxLength={80}
                placeholder={shop ? t.search : t.pickFirst}
                className="h-full min-w-0 flex-1 bg-transparent text-body outline-none placeholder:text-text-muted"
              />
              <button
                type="button"
                disabled={!shop}
                onClick={() => setCamera((c) => !c)}
                aria-pressed={camera}
                aria-label={camera ? text.pos.cameraClose : text.pos.cameraOpen}
                title={camera ? text.pos.cameraClose : text.pos.cameraOpen}
                className="flex size-9 shrink-0 items-center justify-center rounded-control bg-green-tint text-green hover:bg-green hover:text-white disabled:opacity-50"
              >
                {camera ? <X size={18} strokeWidth={2} aria-hidden="true" /> : <ScanBarcode size={18} strokeWidth={1.9} aria-hidden="true" />}
              </button>
            </div>
          </form>

          {camera && shop && (
            <div className="mt-3">
              <CameraView text={text.scan} onRead={handle} autoStart />
            </div>
          )}

          {shown.length > 0 && (
            <ul aria-label={t.found} className="mt-2 divide-y divide-divider rounded-control border border-divider">
              {shown.map((item) => {
                const have = usableQty(item, false, today);
                const noPrice = item.priceFrom === null;
                return (
                  <li key={item.variantId}>
                    <button
                      type="button"
                      disabled={noPrice || have === 0}
                      onClick={() => {
                        add(item, null);
                        setQuery("");
                        searchBox.current?.focus();
                      }}
                      className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-green-tint disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:bg-transparent"
                    >
                      <Photo url={item.photoUrl} size="size-10" contain />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-body-sm font-medium">{itemName(item)}</span>
                        <span className={`block text-caption ${noPrice || have === 0 ? "text-danger" : "text-text-muted"}`}>
                          {noPrice ? t.noShopPrice : have === 0 ? (agent ? ta.notInBag : text.pos.outOfStock)
                            : fill(agent ? ta.inBag : text.pos.left, { count: have.toLocaleString("en-IN") })}
                        </span>
                      </span>
                      {!noPrice && <span className="text-body-sm font-semibold whitespace-nowrap">{rs(item.price)}</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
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
          </div>

          {priced.length === 0 ? (
            <p className="mt-1 text-body-sm text-text-muted">{shop ? t.empty : t.pickFirst}</p>
          ) : (
            <div className="mt-1">
              <div aria-hidden="true" className="hidden grid-cols-[minmax(0,1fr)_7rem_7rem_5.5rem_2.75rem] gap-2 rounded-t-control bg-surface-muted px-2.5 py-2 text-label font-semibold md:grid">
                <span>{t.colItem}</span><span>{t.colPrice}</span><span>{t.colPieces}</span><span className="text-right">{t.colTotal}</span><span />
              </div>
              <ul aria-label={t.colItem}>
                {priced.map(({ line, item, total: lineTotal }) => (
                  <li key={line.variantId} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-2 border-b border-divider py-3 last:border-b-0 md:grid-cols-[minmax(0,1fr)_7rem_7rem_5.5rem_2.75rem] md:items-center md:gap-x-2 md:px-2.5">
                    <div className="flex min-w-0 items-center gap-3">
                      <Photo url={item.photoUrl} size="size-12" contain />
                      <div className="min-w-0">
                        <p className="text-body-sm font-semibold md:font-medium">{itemName(item)}</p>
                        <p className="text-caption text-text-muted">
                          {item.mrp !== null && fill(t.mrp, { amount: rs(item.mrp) })}
                          <span className="md:hidden">{item.mrp !== null && " · "}{priceNote(item, t)}</span>
                        </p>
                        <p className="text-body-sm md:hidden">{fill(t.each, { amount: rs(item.price) })}</p>
                        {agent && (
                          <p className="text-caption font-medium text-green">
                            {fill(ta.inBagAfter, { count: usableQty(item, false, today), left: bagLeft(usableQty(item, false, today), line.qty) })}
                          </p>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setLines((all) => all.filter((l) => l.variantId !== line.variantId))}
                      aria-label={fill(t.remove, { name: itemName(item) })}
                      className="flex size-11 items-center justify-center self-start rounded-control text-text-muted hover:bg-danger-bg hover:text-danger md:order-last md:self-center"
                    >
                      <X size={18} strokeWidth={1.9} aria-hidden="true" />
                    </button>
                    <div className="hidden md:block">
                      <p className="text-body-sm font-medium">{rs(item.price)}</p>
                      <p className="text-caption text-text-muted">{priceNote(item, t)}</p>
                    </div>
                    <Stepper
                      qty={line.qty}
                      name={itemName(item)}
                      text={t}
                      onQty={(qty) => setQty(line.variantId, qty)}
                    />
                    <b className="self-center text-right text-body-sm font-bold whitespace-nowrap">{rs(lineTotal)}</b>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>

      <section aria-labelledby={`${id}-bill`} className="flex flex-col gap-3.5 rounded-card bg-surface p-4 shadow-card md:p-5 lg:sticky lg:top-3">
        <h2 id={`${id}-bill`} className="text-heading">{fill(t.billTitle, { items: priced.length, pieces })}</h2>
        <p className="flex justify-between gap-3 rounded-control bg-surface-muted px-3.5 py-2.5 text-heading font-bold">
          <span>{t.total}</span><span className="whitespace-nowrap">{rs(total)}</span>
        </p>
        {m.fromAccount > 0 && (
          <>
            <p className="flex justify-between gap-3 text-body-sm"><span>{t.fromAccount}</span><span className="whitespace-nowrap">−{rs(m.fromAccount)}</span></p>
            <p className="flex justify-between gap-3 text-body font-semibold"><span>{t.leftToPay}</span><span className="whitespace-nowrap">{rs(m.left)}</span></p>
          </>
        )}

        {pays.map((pay, i) => (
          <div key={pay.method} className="flex items-end gap-2.5">
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <label htmlFor={`${id}-way-${i}`} className={i === 0 ? "text-label font-medium" : "sr-only"}>{t.paidNow}</label>
              <Select
                id={`${id}-way-${i}`}
                options={methodOptions(pay.method)}
                value={pay.method}
                onChange={(v) => setPays((all) => all.map((p, j) => (j === i ? { ...p, method: v as ShopMethod } : p)))}
              />
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <label htmlFor={`${id}-amount-${i}`} className={i === 0 ? "text-label font-medium" : "sr-only"}>
                {i === 0 ? t.amount : fill(t.amountOf, { way: t.methods[pay.method] })}
              </label>
              <input
                id={`${id}-amount-${i}`}
                inputMode="decimal"
                autoComplete="off"
                value={pay.amount}
                onChange={(e) => setPays((all) => all.map((p, j) => (j === i ? { ...p, amount: e.target.value } : p)))}
                placeholder="0"
                aria-invalid={amounts[i] !== null && !Number.isInteger(amounts[i]) ? true : undefined}
                className={field}
              />
            </div>
            {i > 0 && (
              <button
                type="button"
                onClick={() => setPays((all) => all.filter((_, j) => j !== i))}
                aria-label={fill(t.removeWay, { way: t.methods[pay.method] })}
                className="flex size-11 shrink-0 items-center justify-center rounded-control text-text-muted hover:bg-danger-bg hover:text-danger"
              >
                <X size={18} strokeWidth={1.9} aria-hidden="true" />
              </button>
            )}
          </div>
        ))}
        {!amountsOk && <p role="alert" className="text-body-sm text-danger">{t.badAmount}</p>}
        {unused.length > 0 && (
          <button
            type="button"
            onClick={() => setPays((all) => [...all, { method: unused[0], amount: "" }])}
            className="-my-1.5 -ml-2.5 inline-flex h-11 items-center gap-2 self-start rounded-control px-2.5 text-body-sm font-semibold text-green hover:bg-green-tint"
          >
            <Plus size={18} strokeWidth={1.9} aria-hidden="true" />
            {t.anotherWay}
          </button>
        )}

        <p className="flex justify-between gap-3 border-t border-divider pt-3 text-body">
          <span>{fill(t.baki, { date: payBy })}</span><b className="whitespace-nowrap">{rs(m.baki)}</b>
        </p>
        {shop && (
          <p className="-mt-2 flex justify-between gap-3 text-body-sm text-text-muted">
            <span>{fill(t.willOwe, { name: shop.name })}</span><span className="whitespace-nowrap">{rs(m.owesAfter)}</span>
          </p>
        )}

        {blockText && priced.length > 0 && (
          <p role="alert" className="flex items-start gap-2.5 rounded-control bg-danger-bg px-3.5 py-3 text-body-sm font-medium text-danger">
            <CircleAlert size={19} strokeWidth={2} aria-hidden="true" className="mt-0.5 shrink-0" />
            {blockText}
          </p>
        )}
        {m.block?.reason === "overLimit" && canCredit && priced.length > 0 && (
          <label className="flex items-start gap-3 rounded-control border border-input-border px-3.5 py-3 text-body-sm">
            <input type="checkbox" checked={allow} onChange={(e) => setAllow(e.target.checked)} className="size-5.5 shrink-0 accent-green" />
            <span><b className="font-semibold">{t.allow}</b><br /><span className="text-text-muted">{t.allowHint}</span></span>
          </label>
        )}

        {agent ? (
          <p className="flex justify-between gap-3 rounded-control bg-green-tint px-3.5 py-2.5 text-body-sm">
            <span>{ta.onBill}</span><b className="font-semibold">{agent.name}</b>
          </p>
        ) : (
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${id}-taken`} className="text-label font-medium">{t.deliveredBy}</label>
            <input id={`${id}-taken`} value={deliveredBy} onChange={(e) => setDeliveredBy(e.target.value)} maxLength={80} autoComplete="off" className={field} />
          </div>
        )}

        {problem && (
          <p role="alert" className="flex items-start gap-2 text-body-sm text-danger">
            <CircleAlert size={18} strokeWidth={1.9} aria-hidden="true" className="mt-0.5 shrink-0" />
            {problem}
          </p>
        )}
        <button type="button" onClick={save} disabled={!canSave} className={`${heroButton} h-13 w-full disabled:cursor-not-allowed disabled:opacity-50`}>
          <Printer size={20} strokeWidth={1.9} aria-hidden="true" />
          {saving ? t.saving : t.save}
        </button>
        {agent && <p className="text-caption text-text-muted">{fill(ta.billNote, { bag: agent.bag })}</p>}
      </section>
    </div>
  );
}

/** "25% off MRP", or "Set price for shops" for a typed price. */
function priceNote(item: ShopItem, t: Messages["shopBill"]) {
  return item.offPct === null ? t.typed : fill(t.offMrp, { pct: item.offPct });
}

function Stepper({ qty, name, text, onQty }: { qty: number; name: string; text: Messages["shopBill"]; onQty: (qty: number) => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <span className="inline-flex h-11 w-fit items-center rounded-control border border-input-border bg-surface">
      <button type="button" onClick={() => onQty(qty - 1)} aria-label={fill(text.less, { name })} className="flex h-full w-9 items-center justify-center text-green">
        <Minus size={18} strokeWidth={1.9} aria-hidden="true" />
      </button>
      <input
        aria-label={fill(text.qtyOf, { name })}
        inputMode="numeric"
        value={typed ?? String(qty)}
        onChange={(e) => setTyped(e.target.value)}
        onBlur={() => {
          const n = Number(typed);
          if (typed !== null && /^\d{1,5}$/.test(typed.trim()) && n !== qty) onQty(n);
          setTyped(null);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
        className="h-full w-10 min-w-0 bg-transparent text-center text-body font-semibold outline-none"
      />
      <button type="button" onClick={() => onQty(qty + 1)} aria-label={fill(text.more, { name })} className="flex h-full w-9 items-center justify-center text-green">
        <Plus size={18} strokeWidth={1.9} aria-hidden="true" />
      </button>
    </span>
  );
}
