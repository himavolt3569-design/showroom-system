import { CircleAlert, CircleCheck } from "lucide-react";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { loadBatches, nepalToday } from "@/lib/batches";
import { canSeeCosts, loadCosts } from "@/lib/costs";
import { formatRs } from "@/lib/format";
import { fill, messagesFor, type Messages } from "@/lib/i18n";
import { getDates } from "@/lib/i18n-server";
import { can } from "@/lib/permissions";
import { normalShopPct } from "@/lib/shops";
import { discountPct, paisaToRs, paisaToText } from "@/lib/product-rules";
import { loadProduct, type Product } from "@/lib/products";
import { isUuid } from "@/lib/staff";
import { ProductForm } from "../product-form";
import { BackLink, loadChoices } from "../product-ui";
import { BatchesCard } from "./batches-card";
import { DeleteProduct } from "./delete-product";

// One product (T9): the form to change it and its sizes, its batches (T12),
// and Delete. Staff who can only see products get a read-only view; with "Move
// stock" they may still add batches.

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
  const [canView, canEdit, canPrice, showCost, canMoveStock, canPrint] = await Promise.all([
    can("products.view"), can("products.edit"), can("prices.edit"), canSeeCosts(), can("stock.move"), can("barcodes.print"),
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
  const [costs, batches, today] = await Promise.all([
    showCost ? loadCosts(sizeIds) : new Map<string, number | null>(),
    loadBatches(sizeIds),
    nepalToday(),
  ]);
  const batchesCard = (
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
  );
  const added = typeof query.added === "string" && query.added === product.code;
  const photoFailed = added && query.photo === "failed";
  const stockFailed = added && query.stock === "failed";

  return (
    <div className="mx-auto w-full max-w-4xl">
      <BackLink text={text} />
      <div className="mt-2 mb-4">
        <h1 className="text-title">{product.name}</h1>
        <p className="text-body-sm text-text-muted">
          {product.code} · {product.categoryName}
          {product.subCategoryName && ` › ${product.subCategoryName}`}
          {product.brandName && ` · ${product.brandName}`}
        </p>
      </div>
      {added && (
        <p role="status" className="mb-4 flex items-center gap-2 rounded-control bg-good-bg px-4 py-3 text-body-sm text-good">
          <CircleCheck size={18} strokeWidth={2} aria-hidden="true" />
          {fill(text.added, { code: product.code })}
        </p>
      )}
      {[photoFailed && text.photoFailed, stockFailed && text.stockFailed].filter(Boolean).map((failed) => (
        <p key={String(failed)} role="alert" className="mb-4 flex items-center gap-2 rounded-control bg-warning-bg px-4 py-3 text-body-sm text-warning">
          <CircleAlert size={18} strokeWidth={2} aria-hidden="true" className="shrink-0" />
          {failed}
        </p>
      ))}

      {canEdit ? (
        <>
          <ProductForm
            key={product.id}
            start={{
              form: {
                id: product.id,
                name: product.name,
                categoryId: product.categoryId,
                subCategoryId: product.subCategoryId ?? "",
                brandId: product.brandId ?? "",
                description: product.description ?? "",
                commissionPct: product.commissionPct === null ? "" : String(product.commissionPct),
                expiryWarnDays: String(product.expiryWarnDays),
                sizes: product.sizes.map((s) => ({
                  id: s.id,
                  size: s.size ?? "",
                  unit: s.unit,
                  packSize: String(s.packSize),
                  mrp: paisaToText(s.mrp),
                  price: paisaToText(s.price),
                  qtyPrices: s.qtyPrices.map((q) => ({ qty: String(q.qty), price: paisaToText(q.price) })),
                  barcode: s.barcode ?? "",
                  lowStock: String(s.lowStockAt),
                  shopPrice: paisaToText(s.shopPrice),
                  ...(showCost ? { cost: paisaToText(costs.get(s.id) ?? null) } : {}),
                })),
              },
              category: { id: product.categoryId, name: product.categoryName },
              subCategory: product.subCategoryId ? { id: product.subCategoryId, name: product.subCategoryName ?? "" } : null,
              brand: product.brandId ? { id: product.brandId, name: product.brandName ?? "" } : null,
              sizeCodes: Object.fromEntries(product.sizes.map((s) => [s.id, s.code])),
              code: product.code,
              photoUrl: product.photoUrl,
              photoCredit: product.photoCredit,
            }}
            {...(await loadChoices())}
            canPrice={canPrice}
            shopPct={await normalShopPct()}
            showCost={showCost}
            canStock={canMoveStock}
            dates={dates}
            text={text}
            catalogText={messages.catalog}
          />
          {batchesCard}
          <DeleteProduct id={product.id} name={product.name} text={text} catalogText={messages.catalog} />
        </>
      ) : (
        <>
          <ProductView product={product} text={text} />
          {batchesCard}
        </>
      )}
    </div>
  );
}

/** Read-only: what the product is and what each size costs. */
function ProductView({ product, text }: { product: Product; text: Messages["products"] }) {
  const rs = (paisa: number | null) => (paisa === null ? "—" : formatRs(paisaToRs(paisa)));
  return (
    <>
      <p className="mb-4 text-body-sm text-text-muted">{text.readOnly}</p>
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
      <section className="rounded-card bg-surface p-5 shadow-card">
        <h2 className="text-heading">{text.sizesTitle}</h2>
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
