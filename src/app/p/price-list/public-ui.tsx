import { Link2Off } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { LANG_NAMES, LANGS, messagesFor, type Lang } from "@/lib/i18n";
import type { PriceCompany } from "@/components/price-list/price-list-sheet";

// The public price list's own top (T19): no app menu, just who the list is
// from and an English/नेपाली switch (two links, ?lang=ne), and the plain page
// for a link that is wrong, switched off or replaced.

/** The address with ?lang=ne for Nepali, or without it for English. */
export function withLang(path: string, lang: Lang): string {
  return lang === "ne" ? `${path}${path.includes("?") ? "&" : "?"}lang=ne` : path;
}

export function PublicHeader({ company, lang, hrefFor }: {
  company: PriceCompany;
  lang: Lang;
  /** This page's address in the other language, filters kept. */
  hrefFor: (lang: Lang) => string;
}) {
  const { priceList: words, shell } = messagesFor(lang);
  return (
    <header className="mb-3 flex items-center justify-between gap-3 border-b border-divider pb-3">
      <div className="flex min-w-0 items-center gap-2.5">
        <Image src="/brand/app-icon.webp" alt="" width={45} height={40} className="shrink-0 rounded-[11px]" />
        <div className="min-w-0">
          <p className="truncate text-body font-semibold">{company.name ?? "PasalPal"}</p>
          <p className="truncate text-caption text-text-muted">
            {words.title}
            {company.phone && ` · ${words.tel}: ${company.phone}`}
          </p>
        </div>
      </div>
      <LanguageLinks lang={lang} label={shell.language} hrefFor={hrefFor} />
    </header>
  );
}

function LanguageLinks({ lang, label, hrefFor }: { lang: Lang; label: string; hrefFor: (lang: Lang) => string }) {
  return (
    <nav aria-label={label} className="flex shrink-0 rounded-nav border border-divider bg-surface p-0.5">
      {LANGS.map((option) => (
        <Link
          key={option}
          href={hrefFor(option)}
          lang={option}
          hrefLang={option}
          scroll={false}
          aria-current={option === lang ? "true" : undefined}
          className={`flex h-9 items-center rounded-[8px] px-3 text-body-sm whitespace-nowrap ${
            option === lang ? "bg-green font-semibold text-white" : "font-medium text-charcoal hover:bg-green-tint"
          }`}
        >
          {LANG_NAMES[option]}
        </Link>
      ))}
    </nav>
  );
}

/** "This price list link is not available": the same words for a wrong, switched-off or replaced link. */
export function PriceLinkGone({ lang, hrefFor }: { lang: Lang; hrefFor: (lang: Lang) => string }) {
  const { priceList: words, shell } = messagesFor(lang);
  return (
    <div lang={lang} className="flex flex-col items-center">
      <div className="flex w-full justify-end">
        <LanguageLinks lang={lang} label={shell.language} hrefFor={hrefFor} />
      </div>
      <section className="mt-[12dvh] flex w-full max-w-md flex-col items-center rounded-card bg-surface px-6 py-8 text-center shadow-card">
        <span aria-hidden="true" className="flex size-14 items-center justify-center rounded-full bg-tangerine-tint text-burnt-orange">
          <Link2Off size={28} strokeWidth={1.9} />
        </span>
        <h1 className="mt-4 text-heading text-balance">{words.goneTitle}</h1>
        <p className="mt-2 text-body-sm text-text-muted">{words.goneText}</p>
        <p className="mt-6 flex items-center gap-1.5 text-caption text-text-muted" aria-hidden="true">
          <Image src="/brand/app-icon.webp" alt="" width={22} height={20} className="rounded-[6px]" />
          <span className="font-semibold">
            <span className="text-green">pasal</span>
            <span className="text-tangerine">pal</span>
          </span>
        </p>
      </section>
    </div>
  );
}
