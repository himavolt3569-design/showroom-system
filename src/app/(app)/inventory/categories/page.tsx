import { Bell, Boxes, Package, ShoppingBag, SlidersHorizontal, Tags } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { NumberCard } from "@/components/number-card";
import { loadCategories, tileCategories, type Category } from "@/lib/catalog";
import { moneyCard } from "@/lib/format";
import { fill, messagesFor, type Messages } from "@/lib/i18n";
import { getLang } from "@/lib/i18n-server";
import { can } from "@/lib/permissions";
import { listed as listedProducts, loadProducts, type ListedProduct } from "@/lib/products";
import { loadStockSummary } from "@/lib/stock";
import { secondaryButton } from "../../settings/staff/staff-ui";
import { ProductTable } from "../products/product-table";
import { stockValueNote } from "../stock/stock-ui";
import { AddCategory, CategoryList, CategoryTiles, FindMissingPhotos, type ListedCategory } from "./catalog-ui";
import { Title } from "@/components/visual";

// Product Categories (T8), laid out like the approved mockup, with the
// developer's changes (2026-12-08): the 4 number cards sit at the top and work
// as filters (Total Categories → every category as a photo tile, with search;
// Total Products → the product list), and categories have photos.
// Stock Value and Low Stock come from the warehouse ledger (T13); "—" for
// people who can't see stock.

type Text = Messages["catalog"];
type Show = "all" | "products" | undefined;

export default function CategoriesPage({ searchParams }: PageProps<"/inventory/categories">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <CategoriesContent searchParams={searchParams} />
    </Suspense>
  );
}

async function CategoriesContent({ searchParams }: Pick<PageProps<"/inventory/categories">, "searchParams">) {
  const [lang, params] = await Promise.all([getLang(), searchParams]);
  const { catalog: text } = messagesFor(lang);
  const show: Show = params.show === "all" || params.show === "products" ? params.show : undefined;
  const [canView, canEdit] = await Promise.all([can("products.view"), can("products.edit")]);

  const header = (actions?: React.ReactNode) => (
    <div className="mt-2 mb-4 flex flex-wrap items-center justify-between gap-3">
      <div>
        <Title path="/inventory/categories" className="text-title">{text.title}</Title>
        <p className="text-body-sm text-text-muted">{text.subtitle}</p>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-3">{actions}</div>}
    </div>
  );

  if (!canView && !canEdit) {
    return (
      <>
        {header()}
        <section className="rounded-card bg-surface p-6 shadow-card">
          <p className="text-body text-text-muted">{text.noAccess}</p>
        </section>
      </>
    );
  }

  const [categories, products, stock] = await Promise.all([loadCategories(), loadProducts(), loadStockSummary()]);
  const productRows = listedProducts(products, stock ? new Map(stock.sizes.map((z) => [z.variantId, z.onHand])) : null);
  const productsText = messagesFor(lang).products;
  const listed = (list: Category[]): ListedCategory[] =>
    list.map(({ id, name, subCount, productCount, photoUrl }) => ({ id, name, subCount, productCount, photoUrl }));
  const tiles = tileCategories(categories);
  const productTotal = products.length;
  const withoutPhoto = categories.filter((c) => !c.photoUrl).length;

  return (
    <>
      {header(
        <>
          <Link href="/inventory/categories/brands" className={secondaryButton}>
            <Tags size={19} strokeWidth={1.9} aria-hidden="true" />
            {text.brands}
          </Link>
          {canEdit && <AddCategory categories={categories.map(({ id, name }) => ({ id, name }))} text={text} />}
        </>,
      )}

      {/* The number cards: at the top, and the first two filter the page. */}
      <div className="grid grid-cols-2 gap-3 md:gap-3.5 xl:grid-cols-4">
        <NumberCard
          icon={Boxes} label={text.totalProducts} value={String(productTotal)} tone="green"
          href={show === "products" ? "/inventory/categories" : "/inventory/categories?show=products"}
          active={show === "products"} hint={show === "products" ? text.showDefault : text.showProducts}
        />
        <NumberCard
          icon={ShoppingBag} label={text.totalCategories} value={String(categories.length)} tone="blue"
          href={show === "all" ? "/inventory/categories" : "/inventory/categories?show=all"}
          active={show === "all"} hint={show === "all" ? text.showDefault : text.showAll}
        />
        <NumberCard
          icon={Package} label={text.stockValue} value={stock ? moneyCard(stock.value) : "—"} tone="sand"
          note={stock ? stockValueNote(stock, messagesFor(lang).stock) : productsText.noStockAccess}
          href={stock ? "/inventory/stock" : undefined}
        />
        <NumberCard
          icon={Bell} label={text.lowStock} value={stock ? String(stock.low.length + stock.out.length) : "—"} tone="sage"
          note={stock ? (stock.out.length ? fill(productsText.outNote, { count: stock.out.length }) : undefined) : productsText.noStockAccess}
          href={stock ? `/inventory/stock?show=${stock.low.length || !stock.out.length ? "low" : "out"}` : undefined}
          hint={productsText.openStock}
        />
      </div>

      {show === "all" ? (
        <section aria-label={text.showingAll} className="mt-4">
          <CategoryTiles categories={listed(categories)} searchable text={text} />
        </section>
      ) : show === "products" ? (
        <div className="mt-4">
          <ProductList products={productRows} text={text} />
        </div>
      ) : (
        <>
          {tiles.length > 0 ? (
            <div className="mt-4">
              <CategoryTiles categories={listed(tiles)} text={text} />
            </div>
          ) : (
            categories.length > 0 && <p className="mt-4 rounded-card bg-surface p-4 text-body-sm text-text-muted shadow-card">{text.noTiles}</p>
          )}
          {canEdit && withoutPhoto > 0 && <FindMissingPhotos count={withoutPhoto} text={text} />}

          <div className="mt-4 grid grid-cols-1 items-start gap-4 lg:grid-cols-[335fr_953fr]">
            <section className="rounded-card bg-surface px-4 py-3.5 shadow-card">
              <h2 className="flex items-center gap-2 text-heading">
                <SlidersHorizontal size={22} strokeWidth={1.9} aria-hidden="true" className="text-green" />
                {text.allTitle}
              </h2>
              <CategoryList categories={listed(categories)} text={text} />
            </section>
            <ProductList products={productRows} text={text} />
          </div>
        </>
      )}
    </>
  );
}

/** The product list card (T9), with photos (T10) and stock (T13). */
function ProductList({ products, text }: { products: ListedProduct[]; text: Text }) {
  return (
    <section className="rounded-card bg-surface px-4 py-3.5 shadow-card">
      <h2 className="flex items-center gap-2 text-heading">
        <Package size={22} strokeWidth={1.9} aria-hidden="true" className="text-green" />
        <Link href="/inventory/products" className="hover:text-green hover:underline">{text.productList}</Link>
      </h2>
      <ProductTable products={products} text={text} searchLabel={text.searchProducts} />
    </section>
  );
}
