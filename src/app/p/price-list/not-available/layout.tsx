import type { Metadata } from "next";
import { headers } from "next/headers";
import type { ReactNode } from "react";
import { langOf, messagesFor } from "@/lib/i18n";
import { PRICE_LINK_LANG_HEADER } from "@/lib/price-list-rules";

// The "not available" page's tab title, in the visitor's language. The page
// answers 404, and for a 404 Next takes the title from the layouts, not the
// page, so it is set here from the ?lang the proxy passes on (a header).

export async function generateMetadata(): Promise<Metadata> {
  const lang = langOf((await headers()).get(PRICE_LINK_LANG_HEADER));
  return { title: messagesFor(lang).priceList.pageTitle, robots: { index: false, follow: false } };
}

export default function PriceLinkGoneLayout({ children }: { children: ReactNode }) {
  return children;
}
