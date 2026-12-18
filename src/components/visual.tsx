import { Check, type LucideIcon } from "lucide-react";
import { createElement, type ReactNode } from "react";
import { navIconFor } from "@/components/shell/nav";

// The visual set (2026-12-18, developer: "the client is a visual lover"). Each
// picture says one thing; the words stay next to it, so nothing depends on the
// picture or on colour alone. Line icons only (lucide), PasalPal tokens.

/** A page title with its menu icon in a soft box. */
export function Title({ path, icon, className = "text-title", children }: {
  path?: string; icon?: LucideIcon; className?: string; children: ReactNode;
}) {
  const Icon = icon ?? (path ? navIconFor(path) : undefined);
  return (
    <h1 className={`flex min-w-0 items-center gap-3 ${className}`}>
      {Icon && (
        <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-control bg-green-tint text-green">
          {createElement(Icon, { size: 22, strokeWidth: 1.9 })}
        </span>
      )}
      <span className="min-w-0 break-words">{children}</span>
    </h1>
  );
}

const AVATAR_TONES = [
  "bg-card-green-box text-card-green-ink", "bg-card-blue-box text-card-blue-ink",
  "bg-card-sand-box text-card-sand-ink", "bg-card-sage-box text-card-sage-ink",
];

/** Up to two letters: "Ram Thapa" → "RT", "Sita" → "SI". */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  const letters = words.length > 1 ? [words[0], words[words.length - 1]].map((w) => [...w][0]) : [...words[0]].slice(0, 2);
  return letters.join("").toUpperCase();
}

/** The same person always gets the same colour. */
export function toneOf(name: string): number {
  let h = 0;
  for (const ch of name) h = (h * 31 + (ch.codePointAt(0) ?? 0)) >>> 0;
  return h % AVATAR_TONES.length;
}

/** A person as a round badge of initials, with the name beside it unless `bare`. */
export function Person({ name, bare = false, size = "sm" }: { name: string; bare?: boolean; size?: "sm" | "md" }) {
  const box = size === "md" ? "size-10 text-body-sm" : "size-7 text-[11px]";
  const badge = (
    // The letters are drawn by CSS, so they never join the name in the page's text.
    <span aria-hidden={bare ? undefined : "true"} title={bare ? name : undefined} data-initials={initials(name)}
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-semibold before:content-[attr(data-initials)] ${box} ${AVATAR_TONES[toneOf(name)]}`} />
  );
  if (bare) return <span role="img" aria-label={name} className="inline-flex">{badge}</span>;
  return <span className="inline-flex min-w-0 items-center gap-2">{badge}<span className="min-w-0 truncate">{name}</span></span>;
}

const BAR_TONES = {
  green: "bg-green", blue: "bg-info", orange: "bg-tangerine", red: "bg-danger", grey: "bg-chart-grey", sand: "bg-card-sand-ink",
} as const;
export type BarTone = keyof typeof BAR_TONES;

export type BarPart = { label: string; value: number; tone: BarTone; text?: string };

/** Share of each part, in %, never below 0; empty when there is nothing. */
export function barWidths(parts: readonly { value: number }[]): number[] {
  const total = parts.reduce((s, p) => s + Math.max(p.value, 0), 0);
  return parts.map((p) => (total > 0 ? (Math.max(p.value, 0) / total) * 100 : 0));
}

/** A money (or any amount) split as one bar, with a legend that carries the numbers. */
export function SplitBar({ parts, label }: { parts: BarPart[]; label?: string }) {
  const widths = barWidths(parts);
  return (
    <figure className="min-w-0">
      {label && <figcaption className="mb-1.5 text-body-sm font-medium">{label}</figcaption>}
      <div aria-hidden="true" className="flex h-3 overflow-hidden rounded-full bg-divider">
        {parts.map((p, i) => widths[i] > 0 && <span key={p.label} className={BAR_TONES[p.tone]} style={{ width: `${widths[i]}%` }} />)}
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-caption">
        {parts.map((p) => (
          <li key={p.label} className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className={`size-2.5 rounded-full ${BAR_TONES[p.tone]}`} />
            <span className="text-text-muted">{p.label}</span>
            {p.text && <b className="font-semibold text-charcoal">{p.text}</b>}
          </li>
        ))}
      </ul>
    </figure>
  );
}

/** A thin "part of the whole" bar, e.g. under a number card. 0–100. */
export function PartBar({ pct, tone = "green", className = "" }: { pct: number; tone?: BarTone; className?: string }) {
  const w = Math.min(Math.max(Number.isFinite(pct) ? pct : 0, 0), 100);
  return (
    <span aria-hidden="true" className={`block h-1.5 overflow-hidden rounded-full bg-white/70 ${className}`}>
      <span className={`block h-full rounded-full ${BAR_TONES[tone]}`} style={{ width: `${w}%` }} />
    </span>
  );
}

/** Stock level: full (green), low (orange), out (red), against the size's low mark. */
export function stockLevel(qty: number, low: number | null | undefined): { pct: number; tone: BarTone } {
  if (qty <= 0) return { pct: 0, tone: "red" };
  const mark = low && low > 0 ? low : null;
  if (mark === null) return { pct: 100, tone: "green" };
  if (qty <= mark) return { pct: Math.max((qty / (mark * 2)) * 100, 8), tone: "orange" };
  return { pct: Math.min((qty / (mark * 2)) * 100, 100), tone: "green" };
}

export function StockLevel({ qty, low, className = "w-16" }: { qty: number; low: number | null | undefined; className?: string }) {
  const { pct, tone } = stockLevel(qty, low);
  return (
    <span aria-hidden="true" className={`inline-block h-1.5 overflow-hidden rounded-full bg-divider align-middle ${className}`}>
      <span className={`block h-full rounded-full ${BAR_TONES[tone]}`} style={{ width: `${pct}%` }} />
    </span>
  );
}

/** A record's steps: done ones ticked, the current one ringed, a refused one red. `at` = the step it is on; `finished` = that step is done too. */
export function Steps({ steps, at, failed = false, finished = false, label }: {
  steps: string[]; at: number; failed?: boolean; finished?: boolean; label: string;
}) {
  return (
    <ol aria-label={label} className="flex min-w-0 items-start">
      {steps.map((s, i) => {
        const done = i < at || (i === at && finished && !failed);
        const now = i === at;
        const dot = failed && now ? "bg-danger text-white" : done ? "bg-green text-white" : now ? "border-2 border-green bg-white text-green" : "border-2 border-divider bg-white text-text-muted";
        return (
          <li key={s} aria-current={now ? "step" : undefined} className="flex min-w-0 flex-1 flex-col items-center text-center last:flex-none">
            <span className="flex w-full items-center">
              <span className={`flex size-7 shrink-0 items-center justify-center rounded-full text-caption font-semibold ${dot}`}>
                {done ? <Check size={15} strokeWidth={2.6} aria-hidden="true" /> : i + 1}
              </span>
              {i < steps.length - 1 && <span aria-hidden="true" className={`mx-1 h-0.5 flex-1 rounded-full ${i < at ? "bg-green" : "bg-divider"}`} />}
            </span>
            <span className={`mt-1 self-start text-caption ${now ? "font-semibold text-charcoal" : "text-text-muted"} ${failed && now ? "text-danger" : ""}`}>{s}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** An empty list: a line drawing of what is missing, and one sentence. */
export function EmptyState({ icon: Icon, children, className = "mt-3" }: { icon: LucideIcon; children: ReactNode; className?: string }) {
  return (
    <div className={`flex flex-col items-center gap-3 rounded-card border border-dashed border-divider px-4 py-8 text-center ${className}`}>
      <span aria-hidden="true" className="flex size-16 items-center justify-center rounded-full bg-surface-muted text-chart-grey">
        <Icon size={32} strokeWidth={1.5} />
      </span>
      <p className="max-w-sm text-body-sm text-text-muted">{children}</p>
    </div>
  );
}
