import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { messagesFor } from "@/lib/i18n";
import { getDates, getLang } from "@/lib/i18n-server";
import { loadMyBills, myShopSwitches } from "@/lib/my-shop";
import { BillRows, Card, NotOn } from "../shop-ui";

// The shop's bills, newest first (T58). Each opens its own page.

export async function generateMetadata(): Promise<Metadata> {
  return { title: messagesFor(await getLang()).shopApp.tabs.bills };
}

export default function ShopBillsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ShopBills />
    </Suspense>
  );
}

async function ShopBills() {
  const [dates, on, bills] = await Promise.all([getDates(), myShopSwitches(), loadMyBills()]);
  const { shopApp: text, shopMoney: money } = messagesFor(dates.lang);
  return (
    <Card id="shop-bills" title={text.tabs.bills}>
      {on.bills ? <BillRows bills={bills} dates={dates} text={text} money={money} empty={money.noBills} /> : <NotOn text={text} />}
    </Card>
  );
}
