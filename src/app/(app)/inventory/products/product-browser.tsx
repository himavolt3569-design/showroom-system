"use client";

import { ChevronRight, LayoutGrid, List, Package, Pencil, Plus, Search } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode } from "react";
import { useSearchText } from "@/lib/use-search-text";
import { Select, type SelectOption } from "@/components/select";
import { fill, type Messages } from "@/lib/i18n";
import { filtersHref, type ProductFilters } from "@/lib/product-filters";
import type { ListedProduct } from "@/lib/products";
import { heroButton } from "../../settings/staff/staff-ui";
import { Photo, ProductTable, Status, priceText, searchProducts } from "./product-table";

// The mockup's "Inventory Management" card (T10): search, brand filter,
// photo grid / list switch and Add Product along the top; the category list
// (`rail`, from the server) on the left; product photo cards on the right.
// Category, sub-category, brand and view live in the address; the typed
// search stays in the page, so it answers at once.

type Text = Messages["products"];

export function ProductBrowser({ products, filters, brands, canEdit, filtered, rail, chips, text, catalog }: {
  products: ListedProduct[];
  filters: ProductFilters;
  brands: SelectOption[];
  canEdit: boolean;
  /** True when the address narrows the list. */
  filtered: boolean;
  rail: ReactNode;
  chips: ReactNode;
  text: Text;
  catalog: Messages["catalog"];
}) {
  const router = useRouter();
  const [query, setQuery] = useSearchText();
  const shown = searchProducts(products, query);
  const list = filters.view === "list";

  const empty = !products.length ? (
    <div className="mt-3 rounded-card bg-surface-muted p-4 text-body-sm text-text-muted">
      {filtered ? (
        <>
          {text.noFilterMatch}{" "}
          <Link href={filtersHref(filters, { category: null, brand: null, noPrice: false })} scroll={false} className="font-semibold text-green hover:underline">
            {text.clearFilters}
          </Link>
        </>
      ) : (
        catalog.noProducts
      )}
    </div>
  ) : null;

  return (
    <section aria-labelledby="inventory-title" className="flex min-w-0 flex-col rounded-card bg-surface px-3.5 py-3.5 shadow-card md:px-4">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <h2 id="inventory-title" className="flex items-center gap-2 text-heading md:text-[20px]">
          <Package size={26} strokeWidth={1.9} aria-hidden="true" className="text-green" />
          {text.inventoryTitle}
        </h2>
        <div className="flex flex-wrap items-center gap-2.5 max-md:w-full">
          <label className="flex h-11 items-center gap-2 rounded-nav border border-divider px-3 max-md:w-full md:h-9.5 md:w-44">
            <Search size={18} strokeWidth={1.9} aria-hidden="true" className="shrink-0 text-text-muted" />
            <span className="sr-only">{text.search}</span>
            <input
              type="search"
              placeholder={catalog.searchProducts}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className="min-w-0 flex-1 bg-transparent text-body-sm outline-none"
            />
          </label>
          <label htmlFor="brand-filter" className="sr-only">{text.brandFilter}</label>
          <div className="max-md:min-w-0 max-md:flex-1 md:w-44">
            <Select
              id="brand-filter"
              size="sm"
              options={[{ value: "", label: text.allBrands }, ...brands]}
              value={filters.brand ?? ""}
              onChange={(brand) => router.push(filtersHref(filters, { brand: brand || null }), { scroll: false })}
              className="md:h-9.5"
            />
          </div>
          <ViewSwitch filters={filters} text={text} />
          {canEdit && (
            <Link href="/inventory/products/new" className={`${heroButton} h-9.5 max-md:hidden`}>
              <Plus size={20} strokeWidth={2} aria-hidden="true" />
              {text.add}
            </Link>
          )}
        </div>
      </div>

      <div className="mt-3 flex min-w-0 gap-3.5 max-lg:flex-col">
        {rail}
        <div className="min-w-0 flex-1">
          {chips}
          {empty ??
            (list ? (
              <ProductTable products={products} text={catalog} searchLabel={text.search} query={query} />
            ) : shown.length === 0 ? (
              <p className="mt-3 text-body-sm text-text-muted">{catalog.noProductMatch}</p>
            ) : (
              <div className="@container">
                <ul aria-label={text.inventoryTitle} className="grid grid-cols-2 gap-2.5 @sm:grid-cols-3 @xl:grid-cols-4 @3xl:grid-cols-5">
                  {shown.map((p) => (
                    <ProductCard key={p.id} product={p} canEdit={canEdit} catalog={catalog} text={text} />
                  ))}
                </ul>
              </div>
            ))}
        </div>
      </div>
    </section>
  );
}

/** Photos / List, as a segmented control: the active one is green with white text. */
function ViewSwitch({ filters, text }: { filters: ProductFilters; text: Text }) {
  const options = [
    { view: "grid" as const, label: text.gridView, Icon: LayoutGrid },
    { view: "list" as const, label: text.listView, Icon: List },
  ];
  return (
    <div role="group" aria-label={text.viewAs} className="flex h-11 shrink-0 rounded-nav border border-divider p-0.5 md:h-9.5">
      {options.map(({ view, label, Icon }) => {
        const on = filters.view === view;
        return (
          <Link
            key={view}
            href={filtersHref(filters, { view })}
            scroll={false}
            aria-current={on ? "true" : undefined}
            title={label}
            className={`flex items-center gap-1.5 rounded-[8px] px-2.5 text-body-sm font-medium ${on ? "bg-green text-white" : "text-charcoal hover:bg-green-tint"}`}
          >
            <Icon size={17} strokeWidth={1.9} aria-hidden="true" />
            <span className="max-sm:sr-only">{label}</span>
          </Link>
        );
      })}
    </div>
  );
}

/** One product photo card, as in the mockup: photo, name, stock (or code and sizes), price and one action. */
function ProductCard({ product: p, canEdit, catalog, text }: { product: ListedProduct; canEdit: boolean; catalog: Messages["catalog"]; text: Text }) {
  const href = `/inventory/products/${p.id}`;
  const Action = canEdit ? Pencil : ChevronRight;
  return (
    <li className="flex min-w-0 flex-col rounded-control border border-divider px-2.5 py-2">
      <Link href={href} tabIndex={-1} aria-hidden="true" className="block">
        <Photo url={p.photoUrl} size="h-[86px] w-full" contain />
      </Link>
      <Link href={href} className="mt-1 truncate text-[13.5px] leading-5 font-medium hover:text-green hover:underline">
        {p.name}
      </Link>
      {p.stock === null ? (
        <p className="truncate text-caption text-text-muted">
          {p.code} · {p.sizeCount === 1 ? catalog.oneSize : fill(catalog.sizesCount, { count: p.sizeCount })}
        </p>
      ) : (
        <p className={`truncate text-[12.5px] ${p.stock > 0 ? "text-green" : "font-medium text-danger"}`}>
          {p.stock > 0 ? fill(text.stockN, { qty: p.stock.toLocaleString("en-IN") }) : text.outOfStock}
        </p>
      )}
      <div className="mt-auto flex items-center justify-between gap-2 pt-1">
        {p.low === null ? (
          <Status p={p} text={catalog} />
        ) : (
          <span className="min-w-0 text-[15px] leading-5 font-bold">{priceText(p, catalog)}</span>
        )}
        <Link
          href={href}
          aria-label={fill(catalog.edit, { name: p.name })}
          title={fill(catalog.edit, { name: p.name })}
          className="flex size-8 shrink-0 items-center justify-center rounded-[8px] border border-green text-green hover:bg-green-tint"
        >
          <Action size={18} strokeWidth={1.9} aria-hidden="true" />
        </Link>
      </div>
    </li>
  );
}
