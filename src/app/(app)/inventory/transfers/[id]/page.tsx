import { notFound } from "next/navigation";
import { ArrowLeftRight } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { ExpiryBadge } from "@/components/expiry-badge";
import { nepalToday } from "@/lib/batches";
import { formatDay, formatWhen } from "@/lib/dates";
import { expiryState, parseDay } from "@/lib/expiry";
import { fill, messagesFor } from "@/lib/i18n";
import { getDates } from "@/lib/i18n-server";
import { can } from "@/lib/permissions";
import { isUuid } from "@/lib/staff";
import { loadTransfer, type TransferLine } from "@/lib/transfers";
import { secondaryButton } from "../../../settings/staff/staff-ui";
import { BackLink } from "../../../suppliers/supplier-ui";
import { Photo } from "../../products/product-table";
import { qtyText } from "../../stock/stock-ui";
import { Route } from "../transfer-ui";
import { Title } from "@/components/visual";

// One transfer slip (T23): from where to where, what went, who sent it.
// Copies the purchase bill page. Slips are final: a mistake goes back on a
// new slip ("Send back" starts one the other way).

export default function TransferPage({ params }: PageProps<"/inventory/transfers/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <TransferContent params={params} />
    </Suspense>
  );
}

async function TransferContent({ params }: Pick<PageProps<"/inventory/transfers/[id]">, "params">) {
  const [{ id }, dates, canView, canMove, canOpen] = await Promise.all([
    params, getDates(), can("stock.view"), can("stock.move"),
    Promise.all([can("products.view"), can("products.edit")]).then(([v, e]) => v || e),
  ]);
  const messages = messagesFor(dates.lang);
  const text = messages.transfers;

  if (!canView && !canMove) {
    return (
      <>
        <BackLink href="/inventory/transfers" text={text.back} />
        <Title path="/inventory/transfers" className="mt-1 mb-4 text-title">{text.title}</Title>
        <section className="rounded-card bg-surface p-6 shadow-card">
          <p className="text-body text-text-muted">{text.noAccess}</p>
        </section>
      </>
    );
  }
  if (!isUuid(id)) notFound();
  const [found, today] = await Promise.all([loadTransfer(id), nepalToday()]);
  if (!found) notFound();
  const { transfer: t, lines } = found;

  const sizeName = (l: TransferLine) => `${l.productName} · ${l.size ?? messages.stock.oneSize}`;
  const product = (l: TransferLine) =>
    canOpen ? (
      <Link href={`/inventory/products/${l.productId}`} className="font-medium hover:text-green hover:underline">{sizeName(l)}</Link>
    ) : (
      <span className="font-medium">{sizeName(l)}</span>
    );
  const batch = (l: TransferLine) => {
    if (!l.batchNo) return messages.stock.noBatch;
    const day = l.expiresOn ? parseDay(l.expiresOn) : null;
    return day ? `${l.batchNo} · ${formatDay(day, dates)}` : l.batchNo;
  };
  // Only Expired and Expiring soon get a badge, as on the counter.
  const todayDay = parseDay(today);
  const badge = (l: TransferLine) => {
    const day = l.expiresOn ? parseDay(l.expiresOn) : null;
    if (!day || !todayDay) return null;
    const { state, daysLeft } = expiryState(day, todayDay, l.warnDays);
    return state === "ok" ? null : <ExpiryBadge state={state} daysLeft={daysLeft} text={messages.expiry} />;
  };

  return (
    <>
      <BackLink href="/inventory/transfers" text={text.back} />
      <div className="mt-1 mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <Title path="/inventory/transfers" className="text-title">{fill(text.slipTitle, { code: t.code })}</Title>
          <p className="text-body-sm text-text-muted"><Route from={t.fromName} to={t.toName} /></p>
        </div>
        {canMove && (
          <Link href={`/inventory/transfers/new?from=${t.toId}`} className={secondaryButton}>
            <ArrowLeftRight size={18} strokeWidth={1.9} aria-hidden="true" />
            {fill(text.sendBack, { place: t.fromName })}
          </Link>
        )}
      </div>

      <section aria-labelledby="slip-items" className="rounded-card bg-surface p-4 shadow-card md:p-5">
        <h2 id="slip-items" className="text-heading">{text.itemsTitle}</h2>
        <p className="text-body-sm text-text-muted">{fill(text.stockNote, { from: t.fromName, to: t.toName })}</p>

        <div className="mt-2.5 overflow-x-auto max-md:hidden">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="bg-surface-muted text-label font-semibold whitespace-nowrap">
                <th className="px-3.5 py-2">{text.colProduct}</th>
                <th className="px-2.5 py-2">{text.colBatch}</th>
                <th className="px-2.5 py-2 text-right">{text.colQty}</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.id} className="border-b border-divider text-body-sm last:border-b-0">
                  <td className="px-3.5 py-2">
                    <span className="flex items-center gap-3">
                      <Photo url={l.photoUrl} size="size-10" />
                      <span>
                        {product(l)}
                        <span className="block text-caption text-text-muted">{l.batchCode ?? l.variantCode}</span>
                      </span>
                    </span>
                  </td>
                  <td className="px-2.5 py-2">
                    <span className="flex flex-wrap items-center gap-2">{batch(l)}{badge(l)}</span>
                  </td>
                  <td className="px-2.5 py-2 text-right font-semibold whitespace-nowrap">{qtyText(l.qty, l.unit, messages.stock)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <ul className="mt-2 md:hidden">
          {lines.map((l) => (
            <li key={l.id} className="flex items-center gap-3 border-b border-divider py-2.5 last:border-b-0">
              <Photo url={l.photoUrl} size="size-11" />
              <span className="min-w-0 flex-1">
                <span className="block text-body-sm">{product(l)}</span>
                <span className="block text-caption text-text-muted">{batch(l)}</span>
                {badge(l) && <span className="mt-1 block">{badge(l)}</span>}
              </span>
              <span className="text-body-sm font-semibold whitespace-nowrap">{qtyText(l.qty, l.unit, messages.stock)}</span>
            </li>
          ))}
        </ul>

        {t.note && <p className="mt-3 text-body-sm"><span className="text-text-muted">{text.note}: </span>{t.note}</p>}
        <p className="mt-3 text-caption text-text-muted">{fill(text.sentBy, { name: t.byName ?? "—", when: formatWhen(t.at, dates) })}</p>
        <p className="mt-1 text-caption text-text-muted">{text.finalNote}</p>
      </section>
    </>
  );
}
