// Filters of the Products page (T10), kept in the address so a filtered list
// can be shared as a link: ?category=…&sub=…&brand=…&price=none&view=list.
// Plain functions, used on the server and in the browser.

export type ProductView = "grid" | "list";

export type ProductFilters = {
  category: string | null;
  sub: string | null;
  brand: string | null;
  /** Only products with no selling price yet. */
  noPrice: boolean;
  view: ProductView;
};

export const NO_FILTERS: ProductFilters = { category: null, sub: null, brand: null, noPrice: false, view: "grid" };

type Params = Record<string, string | string[] | undefined>;

const ID = /^[0-9a-f-]{36}$/i;

function one(value: string | string[] | undefined): string | null {
  const text = Array.isArray(value) ? value[0] : value;
  return text && ID.test(text) ? text.toLowerCase() : null;
}

/** Reads the filters from the address. Anything odd is ignored, never an error. */
export function readFilters(params: Params): ProductFilters {
  const category = one(params.category);
  return {
    category,
    // A sub-category only means something inside its category.
    sub: category ? one(params.sub) : null,
    brand: one(params.brand),
    noPrice: params.price === "none",
    view: params.view === "list" ? "list" : "grid",
  };
}

/** True when anything narrows the list (the view doesn't). */
export function isFiltered(f: ProductFilters): boolean {
  return Boolean(f.category || f.brand || f.noPrice);
}

type Filterable = { categoryId: string; subCategoryId: string | null; brandId: string | null; low: number | null };

export function filterProducts<T extends Filterable>(products: readonly T[], f: ProductFilters): T[] {
  return products.filter(
    (p) =>
      (!f.category || p.categoryId === f.category) &&
      (!f.sub || p.subCategoryId === f.sub) &&
      (!f.brand || p.brandId === f.brand) &&
      (!f.noPrice || p.low === null),
  );
}

/**
 * The link for the current filters with some changed. Picking another category
 * drops the sub-category; the defaults (grid, no filter) are left out.
 */
export function filtersHref(current: ProductFilters, change: Partial<ProductFilters>, path = "/inventory/products"): string {
  const next = { ...current, ...change };
  if ("category" in change && change.category !== current.category && !("sub" in change)) next.sub = null;
  if (!next.category) next.sub = null;

  const query = new URLSearchParams();
  if (next.category) query.set("category", next.category);
  if (next.sub) query.set("sub", next.sub);
  if (next.brand) query.set("brand", next.brand);
  if (next.noPrice) query.set("price", "none");
  if (next.view === "list") query.set("view", "list");
  const text = query.toString();
  return text ? `${path}?${text}` : path;
}
