"use client";

import { CircleAlert, CircleCheck, ClipboardList, Cloud, LoaderCircle, Plus, ScanBarcode, Search, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { CameraView } from "@/components/scanner/scan-panel";
import type { ScanText } from "@/components/scanner/scan-card";
import {
  batchChoices, matchCountCode, parseCount, pileKey, savedLine, screenLines, searchCountItems, sizeMatch,
  type CountItem, type CountMatch, type CountOp, type ScreenLine,
} from "@/lib/count-rules";
import { formatDay, formatWhen, type Dates } from "@/lib/dates";
import { parseDay } from "@/lib/expiry";
import { fill, type Messages } from "@/lib/i18n";
import { tidyScan } from "@/lib/scan-rules";
import { Photo } from "../../products/product-table";
import { qtyText } from "../../stock/stock-ui";
import { primaryButton, secondaryButton } from "../../../settings/staff/staff-ui";
import { countLine, readCountLines, removeCountLine } from "../actions";
import { failText } from "../new/start-form";
import { CancelCount } from "./count-actions";

// The count screen (T18). Copies the counter (/pos): a box that takes a USB
// scanner's typing, the camera, and tiles to tap when a name is typed. It is
// blind: no books' number here. A scan shows at once and is saved behind it,
// one change at a time, so quick scanning never waits on the internet; every
// 10 seconds it reads the lines again to show what others counted.

type Text = Messages["counts"];
type StockText = Messages["stock"];
type Note = { good: boolean; text: string } | null;
type NewOp = { variantId: string; batchId: string | null } & ({ add: number } | { set: number });

const REFRESH_MS = 10_000;
const smallButton =
  "inline-flex size-10 shrink-0 items-center justify-center rounded-control border border-input-border bg-surface text-charcoal hover:border-green hover:text-green";

export function CountScreen({ countId, items, startLines, me, canCancel, dates, text, stock, scan }: {
  countId: string;
  /** The person who started it, or Prem Sir. */
  canCancel: boolean;
  items: CountItem[];
  startLines: ScreenLine[];
  me: string;
  dates: Dates;
  text: Text;
  stock: StockText;
  scan: ScanText;
}) {
  const router = useRouter();
  const id = useId();
  const searchBox = useRef<HTMLInputElement>(null);
  const pickDialog = useRef<HTMLDialogElement>(null);
  const [saved, setSaved] = useState(startLines);
  const [waiting, setWaiting] = useState<CountOp[]>([]);
  const [query, setQuery] = useState("");
  const [note, setNote] = useState<Note>(null);
  const [camera, setCamera] = useState(false);
  const [pick, setPick] = useState<Extract<CountMatch, { kind: "pickBatch" | "pickSize" }> | null>(null);
  const [now, setNow] = useState(() => new Date().toISOString());

  const byId = useMemo(() => new Map(items.map((i) => [i.variantId, i])), [items]);
  const lines = screenLines(saved, waiting, me, now);
  const pieces = lines.reduce((sum, l) => sum + l.counted, 0);

  // ---------------------------------------------------------------- saving, in order
  const queue = useRef<CountOp[]>([]);
  const running = useRef(false);
  const seq = useRef(0);

  const pump = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    while (queue.current.length > 0) {
      const op = queue.current[0];
      const result = await countLine(countId, "add" in op
        ? { variantId: op.variantId, batchId: op.batchId, add: op.add }
        : { variantId: op.variantId, batchId: op.batchId, set: op.set }).catch(() => null);
      queue.current = queue.current.slice(1);
      setWaiting(queue.current);
      if (result?.ok) {
        setSaved((s) => savedLine(s, result.line));
      } else {
        const reason = result ? failText(text, result.reason, result.detail) : text.fails.failed;
        setNote({ good: false, text: fill(text.notSaved, { reason }) });
        // Sent or closed by someone else: show the page as it is now.
        if (result && (result.reason === "notOpen" || result.reason === "notFound")) {
          queue.current = [];
          setWaiting([]);
          router.refresh();
          break;
        }
      }
    }
    running.current = false;
  }, [countId, router, text]);

  const enqueue = useCallback((op: NewOp) => {
    seq.current += 1;
    queue.current = [...queue.current, { ...op, seq: seq.current }];
    setWaiting(queue.current);
    setNow(new Date().toISOString());
    void pump();
  }, [pump]);

  // What others counted: read again now and then, while nothing of ours is on its way.
  useEffect(() => {
    const read = async () => {
      if (document.visibilityState !== "visible" || running.current || queue.current.length > 0) return;
      const fresh = await readCountLines(countId).catch(() => null);
      if (fresh && !running.current && queue.current.length === 0) setSaved(fresh);
    };
    const timer = window.setInterval(read, REFRESH_MS);
    document.addEventListener("visibilitychange", read);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", read);
    };
  }, [countId]);

  // Leaving with changes still on their way: the browser asks first.
  useEffect(() => {
    if (waiting.length === 0) return;
    const stay = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", stay);
    return () => window.removeEventListener("beforeunload", stay);
  }, [waiting.length]);

  // ---------------------------------------------------------------- scanning
  const name = useCallback((item: CountItem | undefined) => (item ? `${item.productName} · ${item.size ?? text.oneSize}` : "—"), [text]);

  const countOne = useCallback((item: CountItem, batchId: string | null) => {
    const before = screenLines(saved, queue.current, me, now).find((l) => pileKey(l.variantId, l.batchId) === pileKey(item.variantId, batchId));
    enqueue({ variantId: item.variantId, batchId, add: 1 });
    setNote({ good: true, text: fill(text.counted, { name: name(item), qty: ((before?.counted ?? 0) + 1).toLocaleString("en-IN") }) });
  }, [enqueue, me, name, now, saved, text]);

  const act = useCallback((match: CountMatch) => {
    if (match.kind === "pile") {
      countOne(match.item, match.batchId);
      setQuery("");
      return;
    }
    setPick(match);
    pickDialog.current?.showModal();
  }, [countOne]);

  /** A scanned or typed code, or a name typed and Enter. */
  const handle = useCallback((raw: string) => {
    const code = tidyScan(raw);
    const found = code ? matchCountCode(items, code) : null;
    if (found) {
      act(found);
      setQuery("");
      return;
    }
    const shown = searchCountItems(items, raw);
    if (shown.length === 1) {
      act(sizeMatch(shown[0]));
      setQuery("");
    } else if (shown.length === 0) {
      setNote({ good: false, text: code ? fill(text.unknownCode, { code }) : fill(text.noMatch, { text: raw.trim() }) });
    }
  }, [act, items, text]);

  // A USB scanner types fast and presses Enter: send what is typed outside a box to the scan box.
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

  const typed = (line: ScreenLine, value: string) => {
    const n = parseCount(value);
    if (n === null) {
      setNote({ good: false, text: text.fails.badQty });
      return false;
    }
    if (n !== line.counted) enqueue({ variantId: line.variantId, batchId: line.batchId, set: n });
    return true;
  };

  const [removing, setRemoving] = useState<string | null>(null);
  async function remove(line: ScreenLine) {
    if (!line.id || !window.confirm(fill(text.removeConfirm, { name: name(byId.get(line.variantId)) }))) return;
    setRemoving(line.id);
    const result = await removeCountLine(line.id).catch(() => null);
    setRemoving(null);
    if (result?.ok) setSaved((s) => s.filter((l) => l.id !== line.id));
    else setNote({ good: false, text: fill(text.notSaved, { reason: result ? failText(text, result.reason) : text.fails.failed }) });
  }

  const batchLabel = (item: CountItem | undefined, batchId: string | null) => {
    const b = item?.batches.find((x) => x.id === batchId);
    if (!b) return batchId ? "—" : text.noBatch;
    const day = b.expiresOn ? parseDay(b.expiresOn) : null;
    return day ? fill(text.batchExpires, { batch: b.batchNo, date: formatDay(day, dates) }) : fill(text.batch, { batch: b.batchNo });
  };
  const showsBatch = (item: CountItem | undefined) => Boolean(item && item.batches.length > 0);

  const shown = searchCountItems(items, query);

  return (
    <>
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <section aria-labelledby={`${id}-scan`} className="rounded-card bg-surface p-4 shadow-card md:p-5">
          <h2 id={`${id}-scan`} className="text-heading">{text.scanTitle}</h2>
          <form
            role="search"
            onSubmit={(event) => {
              event.preventDefault();
              handle(query);
            }}
            className="mt-2 flex h-12 items-center gap-2 rounded-control border border-input-border bg-surface pr-1.5 pl-3 md:h-11"
          >
            <Search size={18} strokeWidth={1.9} aria-hidden="true" className="shrink-0 text-text-muted" />
            <label htmlFor={`${id}-search`} className="sr-only">{text.scanLabel}</label>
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
              placeholder={text.scanPlaceholder}
              className="h-full min-w-0 flex-1 bg-transparent text-body outline-none placeholder:text-text-muted"
            />
            <button
              type="button"
              onClick={() => setCamera((c) => !c)}
              aria-pressed={camera}
              aria-label={camera ? text.cameraClose : text.cameraOpen}
              title={camera ? text.cameraClose : text.cameraOpen}
              className="flex size-9 shrink-0 items-center justify-center rounded-control bg-green-tint text-green hover:bg-green hover:text-white"
            >
              {camera ? <X size={18} strokeWidth={2} aria-hidden="true" /> : <ScanBarcode size={18} strokeWidth={1.9} aria-hidden="true" />}
            </button>
          </form>
          <p className="mt-1.5 text-caption text-text-muted">{text.blindNote}</p>

          {camera && (
            <div className="mt-3">
              <CameraView text={scan} onRead={handle} autoStart />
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
          </div>

          {query.trim() && shown.length > 1 && (
            <>
              <p className="text-caption text-text-muted">{text.pickOne}</p>
              <ul className="mt-1.5 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                {shown.map((item) => (
                  <li key={item.variantId}>
                    <button
                      type="button"
                      onClick={() => act(sizeMatch(item))}
                      className="flex h-full w-full flex-col rounded-card border border-divider bg-surface p-2.5 text-left transition-colors hover:border-green"
                    >
                      <Photo url={item.photoUrl} size="h-16 w-full" contain />
                      <span className="mt-1.5 line-clamp-2 text-body-sm">{name(item)}</span>
                      <span className="mt-auto pt-0.5 text-caption text-text-muted">{item.variantCode}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        <section aria-labelledby={`${id}-lines`} className="rounded-card bg-surface p-4 shadow-card md:p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id={`${id}-lines`} className="text-heading">{text.linesTitle}</h2>
            <span className="flex items-center gap-1.5 text-caption text-text-muted">
              {waiting.length > 0
                ? <LoaderCircle size={14} strokeWidth={2} aria-hidden="true" className="animate-spin" />
                : <Cloud size={14} strokeWidth={2} aria-hidden="true" />}
              {waiting.length > 0 ? text.saving : text.allSaved}
            </span>
          </div>
          <p className="text-body-sm text-text-muted">
            {fill(text.linesCount, { lines: lines.length.toLocaleString("en-IN"), pieces: pieces.toLocaleString("en-IN") })}
          </p>

          {lines.length === 0 ? (
            <p className="mt-3 rounded-control bg-surface-muted px-4 py-6 text-center text-body-sm text-text-muted">{text.noLines}</p>
          ) : (
            <ul className="mt-2">
              {lines.map((line) => {
                const item = byId.get(line.variantId);
                const key = pileKey(line.variantId, line.batchId);
                const label = name(item);
                return (
                  <li key={key} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-divider py-2.5 last:border-b-0">
                    <Photo url={item?.photoUrl ?? null} size="size-11" contain />
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 text-body-sm font-semibold break-words">{label}</span>
                      {showsBatch(item) && <span className="block text-caption">{batchLabel(item, line.batchId)}</span>}
                      <span className="block truncate text-caption text-text-muted">
                        {fill(text.by, { name: line.countedByName ?? "—", when: formatWhen(line.countedAt, dates) })}
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2 max-sm:w-full max-sm:justify-end">
                      <input
                        key={`${key}-${line.counted}`}
                        defaultValue={line.counted}
                        inputMode="numeric"
                        autoComplete="off"
                        aria-label={fill(text.qtyLabel, { name: label })}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            e.currentTarget.blur();
                          }
                        }}
                        onBlur={(e) => {
                          if (!typed(line, e.currentTarget.value)) e.currentTarget.value = String(line.counted);
                        }}
                        className="h-10 w-20 rounded-control border border-input-border bg-surface px-2 text-right text-body font-semibold"
                      />
                      <span className="sr-only">{item ? qtyText(line.counted, item.unit, stock) : ""}</span>
                      <button type="button" onClick={() => item && countOne(item, line.batchId)} disabled={!item}
                        aria-label={fill(text.plusOne, { name: label })} title={fill(text.plusOne, { name: label })} className={smallButton}>
                        <Plus size={18} strokeWidth={2} aria-hidden="true" />
                      </button>
                      <button type="button" onClick={() => remove(line)} disabled={!line.id || removing === line.id}
                        aria-label={fill(text.removeFor, { name: label })} title={fill(text.removeFor, { name: label })}
                        className={`${smallButton} hover:border-danger hover:text-danger disabled:opacity-50`}>
                        <Trash2 size={17} strokeWidth={1.9} aria-hidden="true" />
                      </button>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Link
          href={`/inventory/counts/${countId}/review`}
          aria-disabled={waiting.length > 0}
          onClick={(e) => {
            if (waiting.length > 0) e.preventDefault();
          }}
          className={`${primaryButton} aria-disabled:opacity-60`}
        >
          <ClipboardList size={19} strokeWidth={2} aria-hidden="true" />
          {text.review}
        </Link>
        {canCancel && <CancelCount id={countId} text={text} />}
      </div>

      <dialog
        ref={pickDialog}
        aria-labelledby={`${id}-pick`}
        onClose={() => {
          if (pickDialog.current?.open) return; // a size was picked and its batches asked at once
          setPick(null);
          searchBox.current?.focus();
        }}
        className="m-auto max-h-[calc(100dvh-2rem)] w-[min(28rem,calc(100vw-2rem))] overflow-y-auto rounded-card bg-surface p-5 text-charcoal shadow-sheet backdrop:bg-charcoal/40"
      >
        <h2 id={`${id}-pick`} className="text-heading">{pick?.kind === "pickSize" ? text.pickSizeTitle : text.pickBatchTitle}</h2>
        {pick?.kind === "pickBatch" && <p className="mt-1 text-body-sm text-text-muted">{fill(text.pickBatchText, { name: name(pick.item) })}</p>}
        <ul className="mt-3 grid gap-2">
          {pick?.kind === "pickBatch" && batchChoices(pick.item).map((batchId) => (
            <li key={batchId ?? "none"}>
              <button
                type="button"
                onClick={() => {
                  pickDialog.current?.close();
                  countOne(pick.item, batchId);
                }}
                className="flex min-h-12 w-full items-center rounded-control border border-divider px-4 py-2 text-left text-body-sm hover:border-green hover:text-green"
              >
                {batchLabel(pick.item, batchId)}
              </button>
            </li>
          ))}
          {pick?.kind === "pickSize" && pick.items.map((item) => (
            <li key={item.variantId}>
              <button
                type="button"
                onClick={() => {
                  pickDialog.current?.close();
                  act(sizeMatch(item));
                }}
                className="flex min-h-12 w-full items-center gap-3 rounded-control border border-divider px-3 py-2 text-left text-body-sm hover:border-green hover:text-green"
              >
                <Photo url={item.photoUrl} size="size-9" contain />
                {name(item)}
              </button>
            </li>
          ))}
        </ul>
        <div className="mt-4 flex justify-end">
          <button type="button" onClick={() => pickDialog.current?.close()} className={secondaryButton}>{text.goBack}</button>
        </div>
      </dialog>
    </>
  );
}
