import { headers } from "next/headers";
import { Suspense } from "react";
import { langOf } from "@/lib/i18n";
import { PRICE_LINK_LANG_HEADER } from "@/lib/price-list-rules";
import { PriceLinkGone } from "../public-ui";

// "This price list link is not available" (T19): what page.tsx's notFound()
// shows, the same words for a wrong, switched-off or replaced link. A 404 gets
// no searchParams, so the language comes from the ?lang the proxy passes on (a
// header). The browser keeps the address that was opened, so the language
// links only change ?lang.

export default function PriceLinkNotAvailable() {
  return (
    <Suspense>
      <NotAvailableContent />
    </Suspense>
  );
}

async function NotAvailableContent() {
  const lang = langOf((await headers()).get(PRICE_LINK_LANG_HEADER));
  return <PriceLinkGone lang={lang} hrefFor={(to) => `?lang=${to}`} />;
}
