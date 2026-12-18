import { notFound } from "next/navigation";
import { Barcode, CircleOff } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { getCurrentUser } from "@/lib/auth";
import { canSeeCosts, loadCosts } from "@/lib/costs";
import { formatDay, formatWhen } from "@/lib/dates";
import { parseDay } from "@/lib/expiry";
import { fill, messagesFor } from "@/lib/i18n";
import { getDates } from "@/lib/i18n-server";
import { can } from "@/lib/permissions";
import { loadBill, loadBillPlaceName, loadPeopleNames, purchasesOn } from "@/lib/purchases";
import { isUuid } from "@/lib/staff";
import { Photo } from "../../inventory/products/product-table";
import { qtyText } from "../../inventory/stock/stock-ui";
import { secondaryButton } from "../../settings/staff/staff-ui";
import { BackLink, BillStatus, PurchaseClosed, dayLabel, rs } from "../../suppliers/supplier-ui";
import { CancelBill } from "./cancel-bill";
import { CopyCost } from "./copy-cost";
import { Title } from "@/components/visual";

// One purchase bill (T15): what came in, the totals, who entered it, and
// Cancel. Prem Sir also sees his own cost beside each item and can copy the
// bill's cost to it (developer: a bill never changes it by itself).

export default function BillPage({ params }: PageProps<"/purchase/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <BillContent params={params} />
    </Suspense>
  );
}

async function BillContent({ params }: Pick<PageProps<"/purchase/[id]">, "params">) {
  const [{ id }, me, dates, on, allowed, canPrint] = await Promise.all([
    params, getCurrentUser(), getDates(), purchasesOn(), can("purchase.manage"), can("barcodes.print"),
  ]);
  const messages = messagesFor(dates.lang);
  const text = messages.purchase;

  if (!on || !allowed) {
    return (
      <>
        <BackLink href="/purchase" text={text.back} />
        <Title path="/purchase" className="mt-1 mb-4 text-title">{text.title}</Title>
        <PurchaseClosed why={on ? "noAccess" : "off"} isAdmin={me.role === "super_admin"} text={messages.suppliers} />
      </>
    );
  }
  if (!isUuid(id)) notFound();

  const found = await loadBill(id);
  if (!found) notFound();
  const { bill, lines } = found;
  const [names, place, showCosts] = await Promise.all([loadPeopleNames([bill.createdBy, bill.cancelledBy]), loadBillPlaceName(), canSeeCosts()]);
  const costs = showCosts ? await loadCosts(lines.map((l) => l.variantId)) : null;
  const cancelled = Boolean(bill.cancelledAt);
  // "From {supplier}" / "{supplier} बाट": the name is a link, wherever the language puts it.
  const from = text.fromSupplier.split("{supplier}");
  const who = (person: string | null) => (person ? (names.get(person) ?? "—") : "—");

  const sizeName = (l: (typeof lines)[number]) => `${l.productName} · ${l.size ?? messages.stock.oneSize}`;
  const batch = (l: (typeof lines)[number]) => {
    if (!l.batchNo) return "—";
    const day = l.expiresOn ? parseDay(l.expiresOn) : null;
    return day ? `${l.batchNo} · ${formatDay(day, dates)}` : l.batchNo;
  };
  const yourCost = (l: (typeof lines)[number]) =>
    costs && <CopyCost variantId={l.variantId} billCost={l.unitCost} ownCost={costs.get(l.variantId) ?? null} text={text} />;

  return (
    <>
      <BackLink href="/purchase" text={text.back} />
      <div className="mt-1 mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <Title path="/purchase" className="text-title">{fill(text.billTitle, { no: bill.code })}</Title>
          <p className="text-body-sm text-text-muted">
            {from[0]}
            <Link href={`/suppliers/${bill.supplierId}`} className="font-medium text-green hover:underline">{bill.supplierName}</Link>
            {from[1]}
            {` · ${text.billNo}: ${bill.billNo} · ${dayLabel(bill.billDate, dates)}`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {!cancelled && canPrint && (
            <Link href={`/inventory/barcodes?bill=${bill.id}`} className={secondaryButton}>
              <Barcode size={18} strokeWidth={1.9} aria-hidden="true" />
              {text.printLabels}
            </Link>
          )}
          <BillStatus cancelled={cancelled} text={text} />
        </div>
      </div>

      {cancelled && (
        <section role="note" className="mb-4 flex gap-2.5 rounded-card bg-surface-muted p-4 text-body-sm">
          <CircleOff size={20} strokeWidth={1.9} aria-hidden="true" className="mt-px shrink-0 text-text-muted" />
          <span>
            <span className="block font-semibold">{text.cancelledBanner}</span>
            <span className="block text-text-muted">{fill(text.cancelledBy, { name: who(bill.cancelledBy), when: formatWhen(bill.cancelledAt!, dates) })}</span>
            {bill.cancelReason && <span className="block text-text-muted">{fill(text.reasonWas, { reason: bill.cancelReason })}</span>}
          </span>
        </section>
      )}

      <section aria-labelledby="bill-items" className="rounded-card bg-surface p-4 shadow-card md:p-5">
        <h2 id="bill-items" className="text-heading">{text.itemsTitle}</h2>
        {!cancelled && <p className="text-body-sm text-text-muted">{fill(text.stockNote, { place: place ?? "—" })}</p>}

        <div className="mt-2.5 overflow-x-auto max-md:hidden">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="bg-surface-muted text-label font-semibold whitespace-nowrap">
                <th className="px-3.5 py-2">{text.colProduct}</th>
                <th className="px-2.5 py-2">{text.colBatch}</th>
                <th className="px-2.5 py-2 text-right">{text.colQty}</th>
                <th className="px-2.5 py-2 text-right">{text.colUnitCost}</th>
                <th className="px-2.5 py-2 text-right">{text.colLine}</th>
                {costs && <th className="px-2.5 py-2">{text.colYourCost}</th>}
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.itemId} className="border-b border-divider text-body-sm last:border-b-0">
                  <td className="px-3.5 py-2">
                    <span className="flex items-center gap-3">
                      <Photo url={l.photoUrl} size="size-10" contain />
                      <span>
                        <Link href={`/inventory/products/${l.productId}`} className="font-medium hover:text-green hover:underline">{sizeName(l)}</Link>
                        <span className="block text-caption text-text-muted">{l.variantCode}</span>
                      </span>
                    </span>
                  </td>
                  <td className="px-2.5 py-2">{batch(l)}</td>
                  <td className="px-2.5 py-2 text-right whitespace-nowrap">{qtyText(l.qty, l.unit, messages.stock)}</td>
                  <td className="px-2.5 py-2 text-right whitespace-nowrap">{rs(l.unitCost)}</td>
                  <td className="px-2.5 py-2 text-right font-semibold whitespace-nowrap">{rs(l.line)}</td>
                  {costs && <td className="px-2.5 py-2">{yourCost(l)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <ul className="mt-2 md:hidden">
          {lines.map((l) => (
            <li key={l.itemId} className="border-b border-divider py-2.5 last:border-b-0">
              <span className="flex items-center gap-3">
                <Photo url={l.photoUrl} size="size-10" contain />
                <span className="text-body-sm font-semibold">{sizeName(l)}</span>
              </span>
              <span className="block text-caption text-text-muted">{l.variantCode}{l.batchNo && ` · ${batch(l)}`}</span>
              <span className="mt-1 flex justify-between gap-3 text-body-sm">
                <span>{qtyText(l.qty, l.unit, messages.stock)} × {rs(l.unitCost)}</span>
                <span className="font-semibold">{rs(l.line)}</span>
              </span>
              {costs && <span className="mt-1 block">{yourCost(l)}</span>}
            </li>
          ))}
        </ul>

        <dl className="mt-4 ml-auto grid max-w-sm gap-2 rounded-card bg-surface-muted p-4 text-body-sm">
          <div className="flex justify-between gap-3"><dt className="text-text-muted">{text.subtotal}</dt><dd>{rs(bill.subtotal)}</dd></div>
          {bill.discount > 0 && <div className="flex justify-between gap-3"><dt className="text-text-muted">{text.discount}</dt><dd>− {rs(bill.discount)}</dd></div>}
          {bill.withVat && <div className="flex justify-between gap-3"><dt className="text-text-muted">{text.vat}</dt><dd>{rs(bill.vat)}</dd></div>}
          <div className={`flex justify-between gap-3 border-t border-divider pt-2 text-body font-semibold ${cancelled ? "text-text-muted line-through decoration-1" : ""}`}>
            <dt>{text.total}</dt>
            <dd>{rs(bill.total)}</dd>
          </div>
        </dl>

        {bill.note && <p className="mt-3 text-body-sm"><span className="text-text-muted">{text.note}: </span>{bill.note}</p>}
        <p className="mt-3 text-caption text-text-muted">{fill(text.enteredBy, { name: who(bill.createdBy), when: formatWhen(bill.createdAt, dates) })}</p>
        {costs && <p className="mt-1 text-caption text-text-muted">{text.costNote}</p>}
      </section>

      {!cancelled && <CancelBill id={bill.id} text={text} />}
    </>
  );
}
