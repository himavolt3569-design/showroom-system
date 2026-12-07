import { Clock } from "lucide-react";
import type { Messages } from "@/lib/i18n";
import type { Phase } from "./shell/nav";

/**
 * The page header: title and a line under it, as in the mockups. On a phone the
 * top bar already shows a menu page's name, so `repeatsMenuName` hides it there
 * (screen readers still get it).
 */
export function PageHeader({ title, subtitle, repeatsMenuName = false }: { title: string; subtitle?: string; repeatsMenuName?: boolean }) {
  return (
    <div className="mt-2 mb-4">
      <h1 className={`text-title ${repeatsMenuName ? "max-md:sr-only" : ""}`}>{title}</h1>
      {subtitle && <p className="text-body-sm text-text-muted">{subtitle}</p>}
    </div>
  );
}

/** Grey shapes shown while a page loads, instead of a spinner (DESIGN-SYSTEM.md section 7). */
export function PageSkeleton() {
  return (
    <div aria-busy="true" className="animate-pulse">
      <div className="mt-2 mb-4 h-7.5 w-48 rounded-control bg-divider" />
      <div className="h-32 rounded-card bg-surface shadow-card" />
    </div>
  );
}

/** A page that isn't built yet. It says when it comes, instead of showing made-up numbers. */
export function ComingSoon({ phase, page }: { phase: Phase; page: Messages["page"] }) {
  const [badge, text] =
    phase === 1
      ? [page.comingSoon, page.comingSoonText]
      : phase === 2
        ? [page.comingPhase2, page.comingPhase2Text]
        : [page.comingPhase3, page.comingPhase3Text];

  return (
    <section className="rounded-card bg-surface p-6 shadow-card">
      <span className="inline-flex items-center gap-1.5 rounded-full bg-info-bg px-3 py-1 text-caption text-info">
        <Clock size={14} strokeWidth={2} aria-hidden="true" />
        {badge}
      </span>
      <p className="mt-3 text-body text-text-muted">{text}</p>
    </section>
  );
}
