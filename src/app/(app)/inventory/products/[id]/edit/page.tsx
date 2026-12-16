import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { loadBatches, nepalToday } from "@/lib/batches";
import { canSeeCosts, loadCosts } from "@/lib/costs";
import { fill, messagesFor } from "@/lib/i18n";
import { getDates } from "@/lib/i18n-server";
import { can } from "@/lib/permissions";
import { normalShopPct } from "@/lib/shops";
import { paisaToText } from "@/lib/product-rules";
import { loadProduct } from "@/lib/products";
import { isUuid } from "@/lib/staff";
import { ProductForm } from "../../product-form";
import { BackLink, loadChoices, ProductTitle } from "../../product-ui";
import { BatchesCard } from "../batches-card";
import { DeleteProduct } from "../delete-product";

// Change a product (T40): the form, its batches and Delete. Only with "Add and
// edit products"; everyone else gets the same box the product page gives them.

type Props = PageProps<"/inventory/products/[id]/edit">;

export default function EditProductPage({ params }: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <EditProduct params={params} />
    </Suspense>
  );
}

async function EditProduct({ params }: Pick<Props, "params">) {
  const [{ id }, dates] = await Promise.all([params, getDates()]);
  const messages = messagesFor(dates.lang);
  const text = messages.products;
  const [canView, canEdit, canPrice, showCost, canMoveStock, canPrint] = await Promise.all([
    can("products.view"), can("products.edit"), can("prices.edit"), canSeeCosts(), can("stock.move"), can("barcodes.print"),
  ]);

  const product = (canView || canEdit) && isUuid(id) ? await loadProduct(id) : null;
  if ((canView || canEdit) && !product) notFound();

  if (!canEdit || !product) {
    return (
      <div className="mx-auto w-full max-w-4xl">
        <BackLink text={text} {...(product && { href: `/inventory/products/${product.id}`, label: text.backToProduct })} />
        <section className="mt-3 rounded-card bg-surface p-6 shadow-card">
          <p className="text-body text-text-muted">{canView ? text.readOnly : text.noAccess}</p>
        </section>
      </div>
    );
  }

  // Prem Sir's costs (T11). Nobody else's page reads them, so they never reach their browser.
  const sizeIds = product.sizes.map((s) => s.id);
  const [costs, batches, today, choices, shopPct] = await Promise.all([
    showCost ? loadCosts(sizeIds) : new Map<string, number | null>(),
    loadBatches(sizeIds),
    nepalToday(),
    loadChoices(),
    normalShopPct(),
  ]);

  return (
    <div className="mx-auto w-full max-w-4xl">
      <BackLink text={text} href={`/inventory/products/${product.id}`} label={text.backToProduct} />
      <ProductTitle product={product} />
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
        {...choices}
        canPrice={canPrice}
        shopPct={shopPct}
        showCost={showCost}
        canStock={canMoveStock}
        dates={dates}
        text={text}
        catalogText={messages.catalog}
      />
      <BatchesCard
        sizes={product.sizes.map((s, i) => ({ id: s.id, label: `${s.size ?? fill(text.sizeN, { n: i + 1 })} (${s.code})` }))}
        batches={batches}
        warnDays={product.expiryWarnDays}
        today={today}
        canEdit
        canPrint={canPrint}
        dates={dates}
        text={messages.expiry}
      />
      <DeleteProduct id={product.id} name={product.name} text={text} catalogText={messages.catalog} />
    </div>
  );
}

