import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { messagesFor } from "@/lib/i18n";
import { getDates, getLang } from "@/lib/i18n-server";
import { loadMyPayments, myShopSwitches } from "@/lib/my-shop";
import { Card, NotOn, PaymentRows } from "../shop-ui";

// What the shop paid, when and how, and money given back to it (T58), newest first.

export async function generateMetadata(): Promise<Metadata> {
  return { title: messagesFor(await getLang()).shopApp.tabs.payments };
}

export default function ShopPaymentsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ShopPayments />
    </Suspense>
  );
}

async function ShopPayments() {
  const [dates, on, payments] = await Promise.all([getDates(), myShopSwitches(), loadMyPayments()]);
  const { shopApp: text, shopMoney: money } = messagesFor(dates.lang);
  return (
    <Card id="shop-payments" title={text.tabs.payments}>
      {on.payments ? <PaymentRows payments={payments} dates={dates} text={text} money={money} empty={money.noPayments} /> : <NotOn text={text} />}
    </Card>
  );
}
