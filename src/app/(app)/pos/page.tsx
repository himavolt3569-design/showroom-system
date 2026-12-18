import { cookies } from "next/headers";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { nepalToday } from "@/lib/batches";
import { COUNTER_COOKIE, counterPlace } from "@/lib/counter-place";
import { messagesFor } from "@/lib/i18n";
import { getDates } from "@/lib/i18n-server";
import { loadPrinterSwitches } from "@/lib/labels";
import { can } from "@/lib/permissions";
import { receiptPrinters } from "@/lib/receipt-rules";
import { loadCounterItems, salesVatOn } from "@/lib/sales";
import { loadPlaces } from "@/lib/stock";
import { Counter } from "./counter";
import { Title } from "@/components/visual";

// POS & Billing (T23b): the counter. Copies the approved brand board's tablet
// POS (project/BrandBoard.dc.html in the mockups canvas; the client's own
// design docs/designs/WhatsApp Image 2026-12-04 at 21.02.30.jpeg): the place
// box in the top row, then a search box with a scan button over a photo grid
// on the left, and "Current Bill (n)" with Clear, lines, Subtotal, Discount,
// Total and an orange Pay Now on the right. Only colours, Poppins and the logo
// differ. On a phone the bill is a bottom bar with the total and Pay Now.
// Needs "Make sales" and a place that sells at the counter: `?place=<id>`, else
// the last one picked on this device (T30), else Company. With two or more
// places the place's name is the picker and takes the title's place.
// `?code=<code>` (the scan card's "Sell") starts the bill with that item.

export default function PosPage({ searchParams }: PageProps<"/pos">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <PosContent searchParams={searchParams} />
    </Suspense>
  );
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

async function PosContent({ searchParams }: Pick<PageProps<"/pos">, "searchParams">) {
  const [dates, params, jar, allowed] = await Promise.all([getDates(), searchParams, cookies(), can("sales.create")]);
  const messages = messagesFor(dates.lang);
  const text = messages.pos;

  const notice = (body: string) => (
    <>
      <Title path="/pos" className="mt-2 mb-4 text-title">{text.title}</Title>
      <section className="rounded-card bg-surface p-6 shadow-card">
        <p className="text-body text-text-muted">{body}</p>
      </section>
    </>
  );
  if (!allowed) return notice(text.noAccess);

  const places = (await loadPlaces()).filter((p) => p.sellingOn);
  if (places.length === 0) return notice(text.noPlace);
  const place = counterPlace(places, one(params.place), jar.get(COUNTER_COOKIE)?.value);

  const [items, today, vatSwitch, canDiscount, canSellExpired, printers] = await Promise.all([
    loadCounterItems(place.id), nepalToday(), salesVatOn(), can("discounts.give"), can("sales.expired"), loadPrinterSwitches(),
  ]);

  return (
    <Counter
      // A fresh counter (and bill) for each place.
      key={place.id}
      places={places.map((p) => ({ id: p.id, name: p.name, href: `/pos?place=${p.id}` }))}
      placeId={place.id}
      remember={place.id === one(params.place)}
      startItems={items}
      startCode={one(params.code) ?? null}
      today={today}
      vatCharged={vatSwitch && place.vatOn}
      canDiscount={canDiscount}
      canSellExpired={canSellExpired}
      printer={receiptPrinters(printers)[0]}
      dates={dates}
      text={{ pos: text, expiry: messages.expiry, scan: messages.scan, units: { unitOne: messages.stock.unitOne, unitMany: messages.stock.unitMany },
        receipt: { ...messages.sales.receipt, methods: text.methods, oneSize: messages.stock.oneSize } }}
    />
  );
}
