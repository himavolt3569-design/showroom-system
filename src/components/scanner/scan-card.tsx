import { ArrowDownToLine, ArrowUpFromLine, Barcode, CalendarX2, ExternalLink, PackageX, ShoppingCart } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { primaryButton, secondaryButton } from "@/app/(app)/settings/staff/staff-ui";
import { Photo } from "@/app/(app)/inventory/products/product-table";
import { ExpiryBadge } from "@/components/expiry-badge";
import type { Dates } from "@/lib/dates";
import { expiryState, formatExpiry, parseDay } from "@/lib/expiry";
import { formatRs } from "@/lib/format";
import { fill, type Messages } from "@/lib/i18n";
import { labelPrices } from "@/lib/label-rules";
import type { Unit } from "@/lib/product-rules";
import type { ScanAllowed, ScanFound, ScanSize } from "@/lib/scan";
import { cardExpiry } from "@/lib/scan-rules";

// The scan result (T17): photo, name, size, price (MRP crossed out when
// higher), batch and expiry in BS, stock on hand for people who may see it,
// and buttons for what the person may do next. Cost never shows here.

export type ScanText = Messages["scan"];
export type Units = { unitOne: Record<Unit, string>; unitMany: Record<Unit, string> };

const rs = (paisa: number) => formatRs(paisa / 100);
const qtyText = (qty: number, unit: Unit, units: Units) =>
  `${qty.toLocaleString("en-IN")} ${Math.abs(qty) === 1 ? units.unitOne[unit] : units.unitMany[unit]}`;

const smallButton = "inline-flex h-11 items-center justify-center gap-2 rounded-control px-4 text-body-sm font-semibold whitespace-nowrap md:h-9";

export function ScanCard({ found, allowed, today, dates, text, expiryText, units }: {
  found: ScanFound; allowed: ScanAllowed; today: string; dates: Dates; text: ScanText; expiryText: Messages["expiry"]; units: Units;
}) {
  const { product } = found;
  const single = found.match !== "product" && found.sizes.length === 1 ? found.sizes[0] : null;
  return (
    <article aria-label={product.name} className="rounded-card bg-surface p-4 shadow-card md:p-5">
      <div className="flex gap-4">
        <Photo url={product.photoUrl} size="size-20 md:size-24" />
        <div className="min-w-0 flex-1">
          <p className="text-caption font-medium text-green">{text.matched[found.match]} · {found.code}</p>
          <h2 className="text-heading break-words">{product.name}</h2>
          {single && (
            <p className="text-body-sm text-text-muted">{single.size ?? text.oneSize} · {single.code}</p>
          )}
        </div>
      </div>

      {single ? (
        <SizeDetails size={single} found={found} allowed={allowed} today={today} dates={dates} text={text} expiryText={expiryText} units={units} />
      ) : (
        <section aria-label={text.sizesTitle} className="mt-4">
          <h3 className="text-label">{text.sizesTitle}</h3>
          <ul className="mt-2 divide-y divide-divider">
            {found.sizes.map((s) => (
              <li key={s.id} className="py-3">
                <p className="text-body font-semibold">{s.size ?? text.oneSize} <span className="text-caption font-normal text-text-muted">· {s.code}</span></p>
                <SizeDetails size={s} found={found} allowed={allowed} today={today} dates={dates} text={text} expiryText={expiryText} units={units} compact />
              </li>
            ))}
          </ul>
        </section>
      )}

      {allowed.openProduct && (
        <div className="mt-4 border-t border-divider pt-4">
          <Link href={`/inventory/products/${product.id}`} className={`${secondaryButton} w-full md:w-auto`}>
            <ExternalLink size={18} strokeWidth={1.9} aria-hidden="true" />
            {text.openProduct}
          </Link>
        </div>
      )}
    </article>
  );
}

function SizeDetails({ size, found, allowed, today, dates, text, expiryText, units, compact = false }: {
  size: ScanSize; found: ScanFound; allowed: ScanAllowed; today: string; dates: Dates; text: ScanText; expiryText: Messages["expiry"];
  units: Units; compact?: boolean;
}) {
  const batchId = found.batchId && found.variantId === size.id ? found.batchId : null;
  const batch = batchId ? size.batches.find((b) => b.id === batchId) : undefined;
  const expiresOn = cardExpiry({ batchId, nextExpiry: size.nextExpiry, batches: size.batches });
  const { price, mrp } = labelPrices(size.price, size.mrp);

  const stockLink = (kind: "in" | "out") =>
    `/inventory/stock?move=${kind}&size=${size.id}${batch ? `&batch=${batch.id}` : ""}`;
  const labelsLink = batch ? `/inventory/barcodes?code=${encodeURIComponent(batch.code)}` : `/inventory/barcodes?size=${size.id}`;

  return (
    <div className={compact ? "mt-1" : "mt-4"}>
      <p className="flex flex-wrap items-baseline gap-x-3">
        {price !== null ? (
          <span className={compact ? "text-heading" : "text-title"}>
            <span className="sr-only">{text.price} </span>{rs(price)}
          </span>
        ) : (
          <span className="text-body text-text-muted">{text.noPrice}</span>
        )}
        {mrp !== null && (
          <span className="text-body-sm text-text-muted line-through">
            <span className="sr-only">{text.mrp} </span>{rs(mrp)}
          </span>
        )}
      </p>
      {size.qtyPrices.length > 0 && (
        <ul className="mt-1 flex flex-wrap gap-2">
          {size.qtyPrices.map((q) => (
            <li key={q.qty} className="rounded-full bg-green-tint px-3 py-0.5 text-caption font-medium text-green">
              {fill(text.setPrice, { qty: q.qty, price: rs(q.price) })}
            </li>
          ))}
        </ul>
      )}

      <dl className="mt-3 grid grid-cols-1 gap-2 text-body-sm">
        {batch && (
          <Row label={fill(text.batch, { batch: batch.batchNo })}>
            <span className="text-text-muted">{batch.code}</span>
            {batch.warrantyMonths !== null && <span className="text-text-muted"> · {fill(text.warranty, { months: batch.warrantyMonths })}</span>}
          </Row>
        )}
        <ExpiryRow expiresOn={expiresOn} warnDays={found.product.warnDays} today={today} dates={dates} text={text} expiryText={expiryText} />
        {size.stock.map(({ place, onHand, batches }) => {
          const qty = batch ? (batches.find((b) => b.id === batch.id)?.qty ?? 0) : onHand;
          return (
            <Row key={place} label={fill(size.stock.length > 1 ? text.onHand : text.onHandOne, { place, qty: qtyText(qty, size.unit, units) })}>
              {qty <= 0 && <PackageX size={16} strokeWidth={1.9} aria-hidden="true" className="inline text-danger" />}
            </Row>
          );
        })}
      </dl>

      {/* Batches that still have stock, per place, soonest expiry first (stock people only). */}
      {!batch && size.stock.filter((s) => s.batches.length > 1).map(({ place, batches }) => (
        <section key={place} aria-label={fill(size.stock.length > 1 ? text.batchesTitle : text.batchesTitleOne, { place })} className="mt-3">
          <h3 className="text-label">{fill(size.stock.length > 1 ? text.batchesTitle : text.batchesTitleOne, { place })}</h3>
          <ul className="mt-1 grid grid-cols-1 gap-1">
            {batches.map(({ id, qty }) => {
              const b = size.batches.find((x) => x.id === id)!;
              const day = b.expiresOn ? parseDay(b.expiresOn) : null;
              const t = parseDay(today);
              const state = day && t ? expiryState(day, t, found.product.warnDays) : null;
              return (
                <li key={b.id} className="flex flex-wrap items-center gap-2 text-body-sm">
                  <span className="font-medium">{b.batchNo}</span>
                  <span className="text-text-muted">{qtyText(qty, size.unit, units)}</span>
                  {state && <ExpiryBadge state={state.state} daysLeft={state.daysLeft} text={expiryText} />}
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      {(allowed.printLabels || allowed.moveStock || (allowed.sell && size.price)) && (
        <div className="mt-3 flex flex-wrap gap-2">
          {/* T23b: "Sell" opens the counter with this item on the bill. */}
          {allowed.sell && size.price ? (
            <Link
              href={`/pos?code=${encodeURIComponent(found.variantId === size.id ? found.code : size.code)}`}
              className={`inline-flex items-center justify-center gap-2 rounded-control bg-tangerine px-5 text-body font-bold text-charcoal hover:brightness-95 ${smallButton}`}
            >
              <ShoppingCart size={18} strokeWidth={1.9} aria-hidden="true" />
              {text.sell}
            </Link>
          ) : null}
          {allowed.moveStock && (
            <>
              <Link href={stockLink("in")} className={`${primaryButton} ${smallButton}`}>
                <ArrowDownToLine size={18} strokeWidth={1.9} aria-hidden="true" />
                {text.stockIn}
              </Link>
              <Link href={stockLink("out")} className={`${secondaryButton} ${smallButton}`}>
                <ArrowUpFromLine size={18} strokeWidth={1.9} aria-hidden="true" />
                {text.stockOut}
              </Link>
            </>
          )}
          {allowed.printLabels && (
            <Link href={labelsLink} className={`${secondaryButton} ${smallButton}`}>
              <Barcode size={18} strokeWidth={1.9} aria-hidden="true" />
              {text.printLabels}
            </Link>
          )}
        </div>
      )}
    </div>
  );
}

function ExpiryRow({ expiresOn, warnDays, today, dates, text, expiryText }: {
  expiresOn: string | null; warnDays: number; today: string; dates: Dates; text: ScanText; expiryText: Messages["expiry"];
}) {
  const day = expiresOn ? parseDay(expiresOn) : null;
  const t = parseDay(today);
  if (!day || !t) {
    return (
      <Row label={text.noExpiry}>
        <CalendarX2 size={16} strokeWidth={1.9} aria-hidden="true" className="inline text-text-muted" />
      </Row>
    );
  }
  const { state, daysLeft } = expiryState(day, t, warnDays);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <dt className="sr-only">{fill(text.expires, { date: "" }).trim()}</dt>
      <dd className="flex flex-wrap items-center gap-2">
        <ExpiryBadge state={state} daysLeft={daysLeft} text={expiryText} />
        <span>{fill(text.expires, { date: formatExpiry(day, dates) })}</span>
      </dd>
    </div>
  );
}

function Row({ label, children }: { label: string; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <dt className="font-medium">{label}</dt>
      {children && <dd>{children}</dd>}
    </div>
  );
}
