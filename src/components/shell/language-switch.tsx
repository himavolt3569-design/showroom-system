"use client";

import { Check, ChevronDown } from "lucide-react";
import type { FormEvent } from "react";
import { CALS, type Cal } from "@/lib/dates";
import { LANG_NAMES, LANGS, type Lang } from "@/lib/i18n";
import { setDisplay } from "@/lib/i18n-actions";
import { openUnderButton } from "./popover";

export type DisplayText = { language: string; dates: string; calBs: string; calAd: string };

type Props = {
  lang: Lang;
  cal: Cal;
  text: DisplayText;
  /** "full": flag, language name and arrow (laptop). "compact": flag only (phone). */
  size: "full" | "compact";
  id: string;
};

/**
 * The English/नेपाली and BS/AD switch (T21). The mockup's "Nepal" button with
 * its flag; the choice is saved on the person's profile.
 */
export function LanguageSwitch({ lang, cal, text, size, id }: Props) {
  const closeMenu = (event: FormEvent<HTMLFormElement>) =>
    event.currentTarget.closest<HTMLElement>("[popover]")?.hidePopover();
  const calNames: Record<Cal, string> = { bs: text.calBs, ad: text.calAd };

  return (
    <>
      <button
        type="button"
        popoverTarget={id}
        aria-label={size === "compact" ? `${text.language}: ${LANG_NAMES[lang]}, ${text.dates}: ${calNames[cal]}` : undefined}
        className="flex h-10 items-center gap-2 rounded-control px-2 text-body-sm font-medium text-charcoal hover:bg-surface-muted"
      >
        <NepalFlag />
        {size === "full" && (
          <>
            <span>{LANG_NAMES[lang]}</span>
            <ChevronDown size={16} strokeWidth={1.9} aria-hidden="true" />
          </>
        )}
      </button>

      <div
        id={id}
        popover="auto"
        onToggle={openUnderButton}
        className="fixed inset-auto top-16 right-4 m-0 w-60 rounded-card bg-surface p-2 text-charcoal shadow-sheet"
      >
        <p id={`${id}-lang`} className="px-3 pt-1 pb-2 text-label text-text-muted">{text.language}</p>
        <form action={setDisplay} onSubmit={closeMenu} role="group" aria-labelledby={`${id}-lang`} className="flex flex-col gap-0.5">
          {LANGS.map((option) => (
            <Choice key={option} name="lang" value={option} on={option === lang} lang={option}>
              {LANG_NAMES[option]}
            </Choice>
          ))}
        </form>

        <p id={`${id}-cal`} className="mt-1 border-t border-divider px-3 pt-3 pb-2 text-label text-text-muted">{text.dates}</p>
        <form action={setDisplay} onSubmit={closeMenu} role="group" aria-labelledby={`${id}-cal`} className="flex flex-col gap-0.5">
          {CALS.map((option) => (
            <Choice key={option} name="cal" value={option} on={option === cal}>
              {calNames[option]}
            </Choice>
          ))}
        </form>
      </div>
    </>
  );
}

/** One choice in the menu: submits its field, with a check mark when it's the current one. */
function Choice({ name, value, on, lang, children }: { name: string; value: string; on: boolean; lang?: string; children: string }) {
  return (
    <button
      type="submit"
      name={name}
      value={value}
      lang={lang}
      aria-pressed={on}
      className="flex h-11 items-center justify-between gap-2 rounded-control px-3 text-left text-body hover:bg-surface-muted aria-pressed:font-semibold aria-pressed:text-green"
    >
      {children}
      {on && <Check size={18} strokeWidth={2} aria-hidden="true" className="shrink-0" />}
    </button>
  );
}

function NepalFlag() {
  return (
    <svg width="18" height="22" viewBox="0 0 20 24" aria-hidden="true" className="shrink-0">
      <path d="M2 1.5 L17 11 H7.5 L17 22.5 H2 Z" fill="#DC143C" stroke="#003893" strokeWidth="1.6" strokeLinejoin="round" />
      <circle cx="6" cy="16.5" r="2" fill="#FFFFFF" />
      <circle cx="6" cy="8" r="1.4" fill="#FFFFFF" />
    </svg>
  );
}
