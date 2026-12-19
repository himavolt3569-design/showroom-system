import { Tags } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { PriceListView } from "@/components/price-list/price-list-view";
import { EmptyState } from "@/components/visual";
import { messagesFor } from "@/lib/i18n";
import { getDates, getLang } from "@/lib/i18n-server";
import { loadMyPriceToken } from "@/lib/my-shop";
import { loadPublicPriceList } from "@/lib/price-list";
import { priceListToday, readPriceFilters } from "@/lib/price-list-rules";
import { withLang } from "../../../p/price-list/public-ui";

// The same price list Prem Sir shares by link (T58), only while it is switched
// on and this login has "See price list". myshop_price_token() gives the
// link's token; the list is then read exactly as the shared link reads it.

export async function generateMetadata(): Promise<Metadata> {
  return { title: messagesFor(await getLang()).shopApp.tabs.priceList };
}

export default function ShopPriceListPage({ searchParams }: PageProps<"/shop/price-list">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ShopPriceList searchParams={searchParams} />
    </Suspense>
  );
}

async function ShopPriceList({ searchParams }: Pick<PageProps<"/shop/price-list">, "searchParams">) {
  const [query, dates, token] = await Promise.all([searchParams, getDates(), loadMyPriceToken()]);
  const messages = messagesFor(dates.lang);
  const list = token ? await loadPublicPriceList(token) : null;
  if (!token || !list) return <EmptyState icon={Tags} className="mt-0 bg-surface">{messages.shopApp.priceOff}</EmptyState>;

  return (
    <PriceListView
      rows={list.rows}
      company={list.company}
      date={priceListToday(new Date(), dates.lang).text}
      words={messages.priceList}
      filters={readPriceFilters(query)}
      basePath="/shop/price-list"
      downloadHref={withLang(`/p/price-list/${token}/download`, dates.lang)}
    />
  );
}
