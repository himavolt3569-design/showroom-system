import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { PriceListView } from "@/components/price-list/price-list-view";
import { langOf, messagesFor, type Lang } from "@/lib/i18n";
import { loadPublicPriceList } from "@/lib/price-list";
import { priceFiltersHref, priceListToday, readPriceFilters } from "@/lib/price-list-rules";
import { PriceLinkGone, PublicHeader, withLang } from "../public-ui";

// The shared price list (T19): /p/price-list/<token>, for customers and shops,
// with no login. The same list, cards, filters, PDF and Excel as the staff
// page, without Share or the link switch. English unless the address says
// ?lang=ne. Read fresh on every visit (nothing here is cached), so a link
// Prem Sir switches off or replaces stops at once. The proxy answers a wrong
// or dead link with a 404 before this page runs (/p/price-list/not-available);
// the same words show here if it dies in between.

/** The tab title in the visitor's language (?lang=ne). */
export async function generateMetadata({ searchParams }: PageProps<"/p/price-list/[token]">): Promise<Metadata> {
  const lang = langOf((await searchParams).lang);
  return { title: messagesFor(lang).priceList.pageTitle, robots: { index: false, follow: false } };
}

export default function PublicPriceListPage({ params, searchParams }: PageProps<"/p/price-list/[token]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <PublicPriceListContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function PublicPriceListContent({ params, searchParams }: PageProps<"/p/price-list/[token]">) {
  const [{ token }, query] = await Promise.all([params, searchParams]);
  const lang = langOf(query.lang);
  const filters = readPriceFilters(query);
  const path = `/p/price-list/${token}`;
  const hrefFor = (to: Lang) => priceFiltersHref(filters, {}, withLang(path, to));

  const list = await loadPublicPriceList(token);
  if (!list) return <PriceLinkGone lang={lang} hrefFor={hrefFor} />;

  return (
    <div lang={lang}>
      <PublicHeader company={list.company} lang={lang} hrefFor={hrefFor} />
      <PriceListView
        rows={list.rows}
        company={list.company}
        date={priceListToday(new Date(), lang).text}
        words={messagesFor(lang).priceList}
        filters={filters}
        basePath={withLang(path, lang)}
        downloadHref={withLang(`${path}/download`, lang)}
      />
    </div>
  );
}
