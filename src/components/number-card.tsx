import { Check, type LucideIcon } from "lucide-react";
import Link from "next/link";

/**
 * The mockup's coloured number cards. With `href`, a card is a filter: tapping
 * it shows that part, tapping it again goes back. The active one gets a ring
 * and a tick (never colour alone).
 */
export function NumberCard({ icon: Icon, label, value, note, tone, dark = false, href, active = false, hint }: {
  icon: LucideIcon; label: string; value: string; note?: string; tone: string; dark?: boolean;
  href?: string; active?: boolean; hint?: string;
}) {
  const body = (
    <>
      <span aria-hidden="true" className={`flex size-12 shrink-0 items-center justify-center rounded-card max-sm:hidden md:size-15.5 ${dark ? "bg-charcoal/12" : "bg-white/18"}`}>
        <Icon size={28} strokeWidth={1.9} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-body-sm font-medium md:text-body">{label}</span>
        <span className="block text-[22px] leading-tight font-bold whitespace-nowrap md:text-[24px]">{value}</span>
        {(note || hint) && <span className="block truncate text-caption font-medium opacity-90">{note ?? hint}</span>}
      </span>
      {active && (
        <span aria-hidden="true" className="absolute top-2.5 right-2.5 flex size-6 items-center justify-center rounded-full bg-white text-green">
          <Check size={16} strokeWidth={2.5} />
        </span>
      )}
    </>
  );
  const box = `relative flex min-h-24 min-w-0 items-center gap-3 rounded-card px-3.5 py-3 md:gap-4 md:px-4 ${tone}`;
  if (!href) return <div className={box}>{body}</div>;
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={active ? "true" : undefined}
      className={`${box} transition-[filter] hover:brightness-110 ${active ? "ring-4 ring-green-tint ring-offset-2 ring-offset-ivory" : ""}`}
    >
      {body}
    </Link>
  );
}
