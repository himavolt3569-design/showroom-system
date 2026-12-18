import { Check, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { PartBar, type BarTone } from "@/components/visual";

/**
 * The card colours. The client asked for "natural" colours instead of the
 * orange cards (2026-12-10; the developer chose soft, light cards): a pale
 * card, its icon box a step darker, the text in the same colour's dark shade.
 * The mockups' order stays: green, blue (was charcoal), sand (was burnt
 * orange), sage (was tangerine).
 */
const TONES = {
  green: { card: "bg-card-green text-card-green-ink", box: "bg-card-green-box", ring: "ring-card-green-ink" },
  blue: { card: "bg-card-blue text-card-blue-ink", box: "bg-card-blue-box", ring: "ring-card-blue-ink" },
  sand: { card: "bg-card-sand text-card-sand-ink", box: "bg-card-sand-box", ring: "ring-card-sand-ink" },
  sage: { card: "bg-card-sage text-card-sage-ink", box: "bg-card-sage-box", ring: "ring-card-sage-ink" },
  /** Only for money that is late (T37). */
  red: { card: "bg-card-red text-card-red-ink", box: "bg-card-red-box", ring: "ring-card-red-ink" },
} as const;

export type CardTone = keyof typeof TONES;

/**
 * The mockup's number cards. With `href`, a card is a filter: tapping it
 * shows that part, tapping it again goes back. The active one gets a ring
 * and a tick (never colour alone).
 */
export function NumberCard({ icon: Icon, label, value, note, tone, href, active = false, hint, part }: {
  icon: LucideIcon; label: string; value: string; note?: string; tone: CardTone;
  href?: string; active?: boolean; hint?: string;
  /** A thin bar: how much of the whole this card's number is (0–100). Its note says the same in words. */
  part?: { pct: number; tone?: BarTone };
}) {
  const look = TONES[tone];
  const body = (
    <>
      <span aria-hidden="true" className={`flex size-12 shrink-0 items-center justify-center rounded-card max-sm:hidden md:size-15.5 ${look.box}`}>
        <Icon size={28} strokeWidth={1.9} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-body-sm font-medium md:text-body">{label}</span>
        <span className="block text-[22px] leading-tight font-bold whitespace-nowrap md:text-[24px]">{value}</span>
        {(note || hint) && <span className="block truncate text-caption font-medium opacity-90">{note ?? hint}</span>}
        {part && <PartBar pct={part.pct} tone={part.tone} className="mt-1.5" />}
      </span>
      {active && (
        <span aria-hidden="true" className="absolute top-2.5 right-2.5 flex size-6 items-center justify-center rounded-full bg-white">
          <Check size={16} strokeWidth={2.5} />
        </span>
      )}
    </>
  );
  const box = `relative flex min-h-24 min-w-0 items-center gap-3 rounded-card px-3.5 py-3 shadow-card md:gap-4 md:px-4 ${look.card}`;
  if (!href) return <div className={box}>{body}</div>;
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={active ? "true" : undefined}
      className={`${box} transition-[filter] hover:brightness-95 ${active ? `ring-2 ring-offset-2 ring-offset-ivory ${look.ring}` : ""}`}
    >
      {body}
    </Link>
  );
}
