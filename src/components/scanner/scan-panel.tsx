"use client";

import { Camera, CameraOff, CircleAlert, History, Loader2, ScanLine, Search, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { primaryButton, secondaryButton } from "@/app/(app)/settings/staff/staff-ui";
import { Photo } from "@/app/(app)/inventory/products/product-table";
import { addMakerBarcode, findSizes, scanCode, type ScanAnswer, type SizeChoice } from "@/app/(app)/scan/actions";
import type { Dates } from "@/lib/dates";
import { fill, type Messages } from "@/lib/i18n";
import type { ScanAllowed } from "@/lib/scan";
import { acceptScan, isOurCode, tidyScan } from "@/lib/scan-rules";
import { cameraProblem, getDetector, openCamera, scanFeedback, type CameraProblem } from "./camera-reader";
import { ScanCard, type ScanText, type Units } from "./scan-card";

// The scanner (T17), used in the top bar's Scan sheet and on the /scan page,
// and built for the counter (T23) and scan-to-count (T18) to reuse:
//   * a code box that a USB scanner types into (it presses Enter itself);
//     while the scanner is open, typing anywhere outside a box goes there;
//   * the camera, reading one item after another (the same code is ignored
//     for a moment so one item isn't read twice). It stops when the scanner
//     closes or the page is hidden. "Use camera" is remembered on this device.

const CAMERA_KEY = "pasalpal.scan.camera";
const RECENT_MAX = 8;
const input =
  "h-12 w-full min-w-0 rounded-control border border-input-border bg-surface px-4 text-body text-charcoal aria-invalid:border-danger md:h-11";

type Recent = { code: string; name: string };

function onStorage(change: () => void) {
  window.addEventListener("storage", change);
  return () => window.removeEventListener("storage", change);
}

function onVisibility(change: () => void) {
  document.addEventListener("visibilitychange", change);
  return () => document.removeEventListener("visibilitychange", change);
}
type Status = { kind: "idle" } | { kind: "looking"; code: string } | { kind: "error"; text: string };

export type ScanPanelText = { scan: ScanText; expiry: Messages["expiry"]; units: Units };

export function ScanPanel({ text, dates, autoFocus = true }: { text: ScanPanelText; dates: Dates; autoFocus?: boolean }) {
  const t = text.scan;
  const id = useId();
  const box = useRef<HTMLInputElement>(null);
  const [code, setCode] = useState("");
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [answer, setAnswer] = useState<Extract<ScanAnswer, { ok: true }> | null>(null);
  const [recent, setRecent] = useState<Recent[]>([]);
  const asked = useRef(0);
  const router = useRouter();

  const lookUp = useCallback(async (raw: string) => {
    const tidy = tidyScan(raw);
    if (!tidy) {
      setStatus({ kind: "error", text: t.badCode });
      return;
    }
    const n = ++asked.current;
    setStatus({ kind: "looking", code: tidy });
    const got = await scanCode(tidy);
    if (n !== asked.current) return; // a newer scan is on its way
    if (got.ok === "sale") {
      // A receipt's QR: open the sale, and close the top bar's Scan sheet.
      setStatus({ kind: "idle" });
      box.current?.closest("dialog")?.close();
      router.push(`/sales/${got.id}`);
      return;
    }
    if (!got.ok) {
      setStatus({ kind: "error", text: got.reason === "badCode" ? t.badCode : t.failed });
      return;
    }
    setStatus({ kind: "idle" });
    setAnswer(got);
    const name = got.result.match === null ? got.result.code : got.result.match === "deleted" ? got.result.productName : got.result.product.name;
    setRecent((list) => [{ code: got.result.code, name }, ...list.filter((r) => r.code !== got.result.code)].slice(0, RECENT_MAX));
  }, [router, t]);

  // A USB scanner types fast and presses Enter. If the focus is on a button,
  // send what it types to the code box.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const el = document.activeElement;
      if (event.ctrlKey || event.metaKey || event.altKey || event.key.length !== 1 || event.key === " ") return;
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || (el instanceof HTMLElement && el.isContentEditable)) return;
      box.current?.focus();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  return (
    <div className="grid grid-cols-1 gap-4">
      <CameraView text={t} onRead={(c) => void lookUp(c)} />

      <form
        onSubmit={(event) => {
          event.preventDefault();
          void lookUp(code);
          setCode("");
        }}
      >
        <label htmlFor={`${id}-code`} className="block text-label">{t.codeLabel}</label>
        <div className="mt-1 flex gap-2">
          <input
            ref={box}
            id={`${id}-code`}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            autoFocus={autoFocus}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            enterKeyHint="search"
            maxLength={80}
            placeholder={t.codePlaceholder}
            aria-describedby={`${id}-hint`}
            aria-invalid={status.kind === "error" || undefined}
            className={input}
          />
          <button type="submit" className={`${primaryButton} shrink-0`}>
            <Search size={18} strokeWidth={1.9} aria-hidden="true" />
            <span className="max-md:sr-only">{t.find}</span>
          </button>
        </div>
        <p id={`${id}-hint`} className="mt-1 text-caption text-text-muted">{t.codeHint}</p>
      </form>

      <div aria-live="polite" className="empty:hidden">
        {status.kind === "looking" && (
          <p className="flex items-center gap-2 text-body-sm text-text-muted">
            <Loader2 size={16} className="animate-spin" aria-hidden="true" />
            {fill(t.looking, { code: status.code })}
          </p>
        )}
        {status.kind === "error" && (
          <p role="alert" className="flex items-start gap-2 text-body-sm text-danger">
            <CircleAlert size={18} strokeWidth={1.9} aria-hidden="true" className="mt-0.5 shrink-0" />
            {status.text}
          </p>
        )}
      </div>

      {answer && (
        <Answer key={answer.result.code} answer={answer} dates={dates} text={text} onAdded={() => void lookUp(answer.result.code)} />
      )}

      {recent.length > 1 && (
        <section aria-label={t.recent}>
          <h2 className="flex items-center gap-2 text-label">
            <History size={16} strokeWidth={1.9} aria-hidden="true" />
            {t.recent}
          </h2>
          <ul className="mt-2 flex flex-wrap gap-2">
            {recent.slice(1).map((r) => (
              <li key={r.code}>
                <button
                  type="button"
                  onClick={() => void lookUp(r.code)}
                  aria-label={fill(t.showAgain, { name: r.name })}
                  className="max-w-64 truncate rounded-full bg-surface px-3 py-1.5 text-body-sm shadow-card hover:bg-green-tint"
                >
                  {r.name}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function Answer({ answer, dates, text, onAdded }: {
  answer: Extract<ScanAnswer, { ok: true }>; dates: Dates; text: ScanPanelText; onAdded: () => void;
}) {
  const t = text.scan;
  const { result, allowed, today } = answer;
  if (result.match === null) {
    const ours = isOurCode(result.code);
    return (
      <section className="rounded-card bg-surface p-4 shadow-card md:p-5">
        <p role="status" className="text-body font-medium">{fill(t.notFound, { code: result.code })}</p>
        {ours && <p className="mt-1 text-body-sm text-text-muted">{t.notFoundOurs}</p>}
        {!ours && allowed.addBarcode && <AddBarcode code={result.code} text={t} onAdded={onAdded} />}
      </section>
    );
  }
  if (result.match === "deleted") {
    return (
      <section className="rounded-card bg-surface p-4 shadow-card md:p-5">
        <p role="status" className="flex items-center gap-2 text-body font-medium">
          <Trash2 size={18} strokeWidth={1.9} aria-hidden="true" className="text-danger" />
          {fill(t.deleted, { name: result.productName })}
        </p>
        <p className="mt-1 text-body-sm text-text-muted">{t.deletedHint}</p>
      </section>
    );
  }
  return <ScanCard found={result} allowed={allowed as ScanAllowed} today={today} dates={dates} text={t} expiryText={text.expiry} units={text.units} />;
}

/** "Add this barcode to a size": find the product, pick the size. */
function AddBarcode({ code, text, onAdded }: { code: string; text: ScanText; onAdded: () => void }) {
  const id = useId();
  const [query, setQuery] = useState("");
  const [choices, setChoices] = useState<SizeChoice[] | null>(null);
  const [note, setNote] = useState<{ good: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    if (query.trim().length < 2) return;
    let live = true;
    const timer = window.setTimeout(() => {
      void findSizes(query).then((found) => live && setChoices(found));
    }, 250);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [query]);

  const label = (c: SizeChoice) => `${c.productName} · ${c.size ?? text.oneSize}`;

  return (
    <div className="mt-4 border-t border-divider pt-4">
      <h3 className="text-heading">{text.addTitle}</h3>
      <p className="mt-1 text-body-sm text-text-muted">{fill(text.addText, { code })}</p>
      <label htmlFor={`${id}-q`} className="mt-3 block text-label">{text.addSearch}</label>
      <input id={`${id}-q`} value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" className={`${input} mt-1`} />
      {query.trim().length >= 2 && choices && (
        choices.length === 0 ? (
          <p className="mt-2 text-body-sm text-text-muted">{text.addNone}</p>
        ) : (
          <ul className="mt-2 grid grid-cols-1 gap-2">
            {choices.map((c) => (
              <li key={c.variantId}>
                {c.barcode ? (
                  <p className="flex items-center gap-2.5 text-body-sm text-text-muted">
                    <Photo url={c.photoUrl} size="size-9" contain />
                    {label(c)} · {fill(text.addHas, { barcode: c.barcode })}
                  </p>
                ) : (
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() =>
                      start(async () => {
                        const r = await addMakerBarcode(c.variantId, code);
                        if (r.ok) {
                          setNote({ good: true, text: fill(text.addSaved, { code, name: label(c) }) });
                          onAdded();
                        } else {
                          setNote({ good: false, text: text.addFails[r.reason] });
                        }
                      })
                    }
                    className={`${secondaryButton} w-full justify-start text-left whitespace-normal`}
                  >
                    <Photo url={c.photoUrl} size="size-9" contain />
                    {fill(text.addPick, { name: label(c) })}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )
      )}
      {note && <p role={note.good ? "status" : "alert"} className={`mt-2 text-body-sm ${note.good ? "text-good" : "text-danger"}`}>{note.text}</p>}
    </div>
  );
}

/** The camera: off until asked (remembered on this device), then reads by itself. */
/**
 * The camera, reading one code after another into `onRead`. Also used by the
 * counter (T23b), where `autoStart` turns it on as soon as it shows.
 */
export function CameraView({ text, onRead, autoStart = false }: { text: ScanText; onRead: (code: string) => void; autoStart?: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  // Turned on last time on this device? Then it starts again by itself.
  const stored = useSyncExternalStore(onStorage, () => localStorage.getItem(CAMERA_KEY), () => null);
  // Off while the page is hidden (another app, screen off); back on when it returns.
  const visible = useSyncExternalStore(onVisibility, () => document.visibilityState === "visible", () => true);
  const [choice, setChoice] = useState<boolean | null>(autoStart ? true : null);
  const wanted = (choice ?? stored === "on") && visible;
  const [ready, setReady] = useState(false);
  const phase = !wanted ? "off" : ready ? "on" : "starting";
  const [problem, setProblem] = useState<CameraProblem | "reader" | null>(null);
  const readRef = useRef(onRead);
  const last = useRef<{ code: string; at: number } | null>(null);

  useEffect(() => {
    readRef.current = onRead;
  }, [onRead]);

  useEffect(() => {
    const el = video.current;
    if (!wanted || !el) return;
    let stopped = false;
    let stream: MediaStream | null = null;
    let timer = 0;

    (async () => {
      try {
        stream = await openCamera();
      } catch (e) {
        if (!stopped) {
          setProblem(cameraProblem(e));
          setChoice(false);
        }
        return;
      }
      if (stopped) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      el.srcObject = stream;
      try {
        await el.play();
      } catch {
        // Autoplay of a muted inline video is allowed; ignore a late refusal.
      }
      let detector;
      try {
        detector = await getDetector();
      } catch {
        if (!stopped) {
          setProblem("reader");
          setChoice(false);
        }
        return;
      }
      if (stopped) return;
      setReady(true);
      const tick = async () => {
        if (stopped) return;
        if (el.readyState >= 2) {
          try {
            const found = await detector.detect(el);
            const raw = found[0]?.rawValue;
            const code = raw ? tidyScan(raw) : null;
            const now = Date.now();
            if (code && acceptScan(last.current, code, now)) {
              last.current = { code, at: now };
              scanFeedback();
              readRef.current(code);
            } else if (code) {
              // Still in view: keep waiting until it has been away for the pause.
              last.current = { code, at: now };
            }
          } catch {
            // A frame that couldn't be read: try the next one.
          }
        }
        if (!stopped) timer = window.setTimeout(tick, 120);
      };
      void tick();
    })();

    return () => {
      stopped = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
      el.srcObject = null;
      setReady(false);
    };
  }, [wanted]);

  const toggle = () => {
    const next = !wanted;
    localStorage.setItem(CAMERA_KEY, next ? "on" : "off");
    setProblem(null);
    setChoice(next);
  };

  return (
    <div>
      <div className={wanted ? "relative overflow-hidden rounded-card bg-charcoal" : "hidden"}>
        <video ref={video} muted playsInline aria-label={text.cameraLabel} className="block aspect-[4/3] w-full object-cover md:aspect-video" />
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-[12%] top-1/2 h-[38%] -translate-y-1/2 rounded-control border-2 border-white/90 shadow-[0_0_0_100vmax_rgba(0,0,0,0.25)]">
          <ScanLine size={28} className="absolute -top-9 left-1/2 -translate-x-1/2 text-white" />
        </div>
        {phase === "starting" && (
          <p className="absolute inset-x-0 bottom-3 flex items-center justify-center gap-2 text-body-sm text-white">
            <Loader2 size={16} className="animate-spin" aria-hidden="true" />
            {text.cameraStarting}
          </p>
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <button type="button" onClick={toggle} aria-pressed={wanted} className={wanted ? secondaryButton : primaryButton}>
          {wanted ? <CameraOff size={18} strokeWidth={1.9} aria-hidden="true" /> : <Camera size={18} strokeWidth={1.9} aria-hidden="true" />}
          {wanted ? text.cameraOff : text.cameraOn}
        </button>
        {phase === "on" && <p className="text-body-sm text-text-muted">{text.cameraHelp}</p>}
      </div>
      {problem && (
        <p role="alert" className="mt-2 flex items-start gap-2 text-body-sm text-danger">
          <CircleAlert size={18} strokeWidth={1.9} aria-hidden="true" className="mt-0.5 shrink-0" />
          {problem === "reader" ? text.readerFailed : text.camera[problem]}
        </p>
      )}
    </div>
  );
}
