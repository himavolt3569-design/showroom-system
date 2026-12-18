import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { getCurrentUser } from "@/lib/auth";
import { nepalToday } from "@/lib/batches";
import { canSeeCosts, loadCosts } from "@/lib/costs";
import { messagesFor } from "@/lib/i18n";
import { getDates } from "@/lib/i18n-server";
import { can } from "@/lib/permissions";
import { loadBillPlaceName, loadPurchaseChoices, loadSuppliers, purchasesOn } from "@/lib/purchases";
import { BackLink, PurchaseClosed } from "../../suppliers/supplier-ui";
import { BillForm } from "./bill-form";
import { Title } from "@/components/visual";

// New purchase bill (T15). `?supplier=<id>` picks the supplier (from a
// supplier's page). Prem Sir sees his own cost beside each item (T11).

export default function NewBillPage({ searchParams }: PageProps<"/purchase/new">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <NewBill searchParams={searchParams} />
    </Suspense>
  );
}

async function NewBill({ searchParams }: Pick<PageProps<"/purchase/new">, "searchParams">) {
  const [me, dates, params, on, allowed] = await Promise.all([getCurrentUser(), getDates(), searchParams, purchasesOn(), can("purchase.manage")]);
  const messages = messagesFor(dates.lang);
  const text = messages.purchase;

  const top = (
    <>
      <BackLink href="/purchase" text={text.back} />
      <Title path="/purchase/new" className="mt-1 mb-4 text-title">{text.formTitle}</Title>
    </>
  );
  if (!on || !allowed) {
    return (
      <>
        {top}
        <PurchaseClosed why={on ? "noAccess" : "off"} isAdmin={me.role === "super_admin"} text={messages.suppliers} />
      </>
    );
  }

  const [suppliers, choices, today, place] = await Promise.all([loadSuppliers(), loadPurchaseChoices(), nepalToday(), loadBillPlaceName()]);
  // Prem Sir's own cost for every size (null = not set); nothing at all for anyone else.
  const own = (await canSeeCosts()) ? await loadCosts(choices.sizes.map((s) => s.variantId)) : null;
  const costs = own ? Object.fromEntries(choices.sizes.map((s) => [s.variantId, own.get(s.variantId) ?? null])) : {};
  const start = typeof params.supplier === "string" ? suppliers.find((s) => s.id === params.supplier) : undefined;

  return (
    <>
      {top}
      <BillForm
        suppliers={suppliers.map((s) => ({ id: s.id, name: s.name }))}
        start={start ? { id: start.id, name: start.name } : null}
        sizes={choices.sizes}
        batches={choices.batches}
        costs={costs}
        today={today}
        place={place ?? "—"}
        dates={dates}
        text={text}
        dateText={messages.dates}
        stockText={messages.stock}
      />
    </>
  );
}
