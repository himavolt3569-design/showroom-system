import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { PriceListView } from "@/components/price-list/price-list-view";
import { getCurrentUser } from "@/lib/auth";
import { messagesFor } from "@/lib/i18n";
import { getLang } from "@/lib/i18n-server";
import { can } from "@/lib/permissions";
import { loadPriceLink, loadPriceList } from "@/lib/price-list";
import { priceListToday, readPriceFilters } from "@/lib/price-list-rules";
import { loadCompany } from "@/lib/sales";
import { LinkPanel, ShareButton } from "./price-link-controls";

// Reports → Price list (T19): every priced size with its picture, MRP, price,
// discount and quantity deals, for customers and shops. Needs "See and
// download the price list". Download PDF (print window), Download Excel and
// Share (the public link); Prem Sir also switches the link on, off or new.
// Never cost, stock, supplier or commission: the readers don't return them.

export default function PriceListPage({ searchParams }: PageProps<"/reports/price-list">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <PriceListContent searchParams={searchParams} />
    </Suspense>
  );
}

async function PriceListContent({ searchParams }: Pick<PageProps<"/reports/price-list">, "searchParams">) {
  const [lang, params, allowed, me] = await Promise.all([getLang(), searchParams, can("pricelist.view"), getCurrentUser()]);
  if (!allowed) notFound();

  const words = messagesFor(lang).priceList;
  const [rows, link, company] = await Promise.all([loadPriceList(), loadPriceLink(), loadCompany()]);

  return (
    <PriceListView
      rows={rows}
      company={{ name: company.name, address: company.address, phone: company.phone }}
      date={priceListToday(new Date(), lang).text}
      words={words}
      filters={readPriceFilters(params)}
      basePath="/reports/price-list"
      downloadHref="/reports/price-list/download"
      actions={<ShareButton token={link.token} isOn={link.isOn} words={words} />}
      notice={<LinkPanel isOn={link.isOn} isSuperAdmin={me.role === "super_admin"} words={words} />}
    />
  );
}
