"use client";

import { Check, ChevronDown } from "lucide-react";
import type { FormEvent } from "react";
import { LANG_NAMES, LANGS, type Lang } from "@/lib/i18n";
import { setLanguage } from "@/lib/i18n-actions";
import { openUnderButton } from "./popover";

type Props = {
  lang: Lang;
  title: string;
  /** "full": flag, language name and arrow (laptop). "compact": flag only (phone). */
  size: "full" | "compact";
  id: string;
};

/** The English/नेपाली switch. The mockup's "Nepal" button with its flag. */
export function LanguageSwitch({ lang, title, size, id }: Props) {
  const closeMenu = (event: FormEvent<HTMLFormElement>) =>
    event.currentTarget.closest<HTMLElement>("[popover]")?.hidePopover();

  return (
    <>
      <button
        type="button"
        popoverTarget={id}
        aria-label={size === "compact" ? `${title}: ${LANG_NAMES[lang]}` : undefined}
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
        className="fixed inset-auto top-16 right-4 m-0 w-48 rounded-card bg-surface p-2 text-charcoal shadow-sheet"
      >
        <p className="px-3 pt-1 pb-2 text-label text-text-muted">{title}</p>
        <form action={setLanguage} onSubmit={closeMenu} className="flex flex-col gap-0.5">
          {LANGS.map((option) => (
            <button
              key={option}
              type="submit"
              name="lang"
              value={option}
              lang={option}
              aria-pressed={option === lang}
              className="flex h-11 items-center justify-between rounded-control px-3 text-left text-body hover:bg-surface-muted aria-pressed:font-semibold aria-pressed:text-green"
            >
              {LANG_NAMES[option]}
              {option === lang && <Check size={18} strokeWidth={2} aria-hidden="true" />}
            </button>
          ))}
        </form>
      </div>
    </>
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
