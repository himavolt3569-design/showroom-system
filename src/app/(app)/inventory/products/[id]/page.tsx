import { CircleAlert, CircleCheck, Pencil } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { loadBatches, nepalToday } from "@/lib/batches";
import { canSeeCosts, loadCosts } from "@/lib/costs";
import { formatRs } from "@/lib/format";
import { fill, messagesFor, type Messages } from "@/lib/i18n";
import { getDates } from "@/lib/i18n-server";
import { can } from "@/lib/permissions";
import { discountPct, paisaToRs } from "@/lib/product-rules";
import { loadProduct, type Product } from "@/lib/products";
import { isUuid } from "@/lib/staff";
import { canSeeStock, loadMovements, loadProductStock } from "@/lib/stock";
import { BackLink, ProductTitle } from "../product-ui";
import { BatchesCard } from "./batches-card";
import { ProductStock } from "./product-stock";

// One product (T9), read-only for everyone (T40): its sizes, prices and batches
// (T12). With "Move stock" batches may still be added. Changing it and Delete
// are on …/edit, behind the Edit link only "Add and edit products" sees.
// With "See stock" or "Move stock": its stock in every place and its latest
// moves (T41); nobody else's page reads them.

export default function ProductPage({ params, searchParams }: PageProps<"/inventory/products/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ProductContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function ProductContent({ params, searchParams }: Pick<PageProps<"/inventory/products/[id]">, "params" | "searchParams">) {
  const [{ id }, query, dates] = await Promise.all([params, searchParams, getDates()]);
  const messages = messagesFor(dates.lang);
  const text = messages.products;
  const [canView, canEdit, showCost, canMoveStock, canPrint, showStock] = await Promise.all([
    can("products.view"), can("products.edit"), canSeeCosts(), can("stock.move"), can("barcodes.print"), canSeeStock(),
  ]);

  if (!canView && !canEdit) {
    return (
      <div className="mx-auto w-full max-w-4xl">
        <BackLink text={text} />
        <section className="mt-3 rounded-card bg-surface p-6 shadow-card">
          <p className="text-body text-text-muted">{text.noAccess}</p>
        </section>
      </div>
    );
  }

  const product = isUuid(id) ? await loadProduct(id) : null;
  if (!product) notFound();
  // Prem Sir's costs (T11). Nobody else's page reads them, so they never reach their browser.
  const sizeIds = product.sizes.map((s) => s.id);
  const [costs, batches, today, stock] = await Promise.all([
    showCost ? loadCosts(sizeIds) : new Map<string, number | null>(),
    loadBatches(sizeIds),
    nepalToday(),
    showStock ? Promise.all([loadProductStock(product.id), loadMovements(10, "all", product.id)]) : null,
  ]);

  const added = typeof query.added === "string" && query.added === product.code;
  const saved = !added && query.saved === "1";
  const photoFailed = added && query.photo === "failed";
  const stockFailed = (added || saved) && query.stock === "failed";

  return (
    <div className="mx-auto w-full max-w-4xl">
      <div className="flex items-start justify-between gap-3">
        <BackLink text={text} />
        {canEdit && (
          <Link href={`/inventory/products/${product.id}/edit`} className="inline-flex h-11 shrink-0 items-center gap-2 rounded-control px-3 text-body-sm font-semibold text-green hover:bg-green-tint">
            <Pencil size={17} strokeWidth={1.9} aria-hidden="true" />
            {text.edit}
          </Link>
        )}
      </div>
      <ProductTitle product={product} />
      {(added || saved) && (
        <p role="status" className="mb-4 flex items-center gap-2 rounded-control bg-good-bg px-4 py-3 text-body-sm text-good">
          <CircleCheck size={18} strokeWidth={2} aria-hidden="true" />
          {added ? fill(text.added, { code: product.code }) : text.saved}
        </p>
      )}
      {[photoFailed && text.photoFailed, stockFailed && text.stockFailed].filter(Boolean).map((failed) => (
        <p key={String(failed)} role="alert" className="mb-4 flex items-center gap-2 rounded-control bg-warning-bg px-4 py-3 text-body-sm text-warning">
          <CircleAlert size={18} strokeWidth={2} aria-hidden="true" className="shrink-0" />
          {failed}
        </p>
      ))}

      <ProductView product={product} costs={costs} showReadOnly={!canEdit} text={text} />
      {stock && <ProductStock productId={product.id} places={stock[0]} moves={stock[1]} dates={dates} text={text} stockText={messages.stock} />}
      <BatchesCard
        sizes={product.sizes.map((s, i) => ({ id: s.id, label: `${s.size ?? fill(text.sizeN, { n: i + 1 })} (${s.code})` }))}
        batches={batches}
        warnDays={product.expiryWarnDays}
        today={today}
        canEdit={canEdit || canMoveStock}
        canPrint={canPrint}
        dates={dates}
        text={messages.expiry}
      />
    </div>
  );
}

/** Read-only: what the product is and what each size costs. */
function ProductView({ product, costs, showReadOnly, text }: { product: Product; costs: Map<string, number | null>; showReadOnly: boolean; text: Messages["products"] }) {
  const rs = (paisa: number | null) => (paisa === null ? "—" : formatRs(paisaToRs(paisa)));
  return (
    <>
      {showReadOnly && <p className="mb-4 text-body-sm text-text-muted">{text.readOnly}</p>}
      {product.photoUrl && (
        // Our own small public file; a plain img is enough.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={product.photoUrl} alt={product.name} className="mb-4 aspect-square w-full max-w-56 rounded-card bg-green-tint object-cover shadow-card" />
      )}
      {product.description && (
        <section className="mb-4 rounded-card bg-surface p-5 shadow-card">
          <h2 className="text-heading">{text.description}</h2>
          <p className="mt-2 text-body whitespace-pre-line">{product.description}</p>
        </section>
      )}
      <section aria-labelledby="sizes-title" className="rounded-card bg-surface p-5 shadow-card">
        <h2 id="sizes-title" className="text-heading">{text.sizesTitle}</h2>
        <ul className="mt-3 flex flex-col gap-3">
          {product.sizes.map((s, i) => {
            const off = discountPct(s.mrp, s.price);
            return (
              <li key={s.id} className="rounded-card border border-divider p-4">
                <p className="font-semibold">
                  {s.size ?? fill(text.sizeN, { n: i + 1 })}
                  <span className="ml-2 text-caption font-medium text-text-muted">{fill(text.ourCode, { code: s.code })}</span>
                </p>
                <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-body-sm sm:grid-cols-4">
                  <dt className="text-text-muted">{text.unit}</dt>
                  <dd>{text.units[s.unit]}{s.packSize > 1 && ` × ${s.packSize}`}</dd>
                  <dt className="text-text-muted">{text.mrp}</dt>
                  <dd>{rs(s.mrp)}</dd>
                  <dt className="text-text-muted">{text.price}</dt>
                  <dd>{rs(s.price)}{off && <span className="ml-1 text-caption text-text-muted">({fill(text.off, { pct: off })})</span>}</dd>
                  <dt className="text-text-muted">{text.barcode}</dt>
                  <dd>{s.barcode ?? "—"}</dd>
                  <dt className="text-text-muted">{text.lowStockAt}</dt>
                  <dd>{s.lowStockAt}</dd>
                  {costs.has(s.id) && (
                    <>
                      <dt className="text-text-muted">{text.costView}</dt>
                      <dd>{rs(costs.get(s.id) ?? null)}</dd>
                    </>
                  )}
                </dl>
                {s.qtyPrices.length > 0 && (
                  <p className="mt-2 text-body-sm">
                    <span className="text-text-muted">{text.qtyTitle}: </span>
                    {s.qtyPrices.map((q) => `${q.qty} → ${rs(q.price)}`).join(", ")}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </>
  );
}
