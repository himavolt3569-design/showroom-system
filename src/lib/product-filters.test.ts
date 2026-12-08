import { describe, expect, it } from "vitest";
import { NO_FILTERS, filterProducts, filtersHref, isFiltered, readFilters } from "./product-filters";

const NOODLES = "11111111-1111-4111-8111-111111111111";
const HARPIC = "22222222-2222-4222-8222-222222222222";
const SMALL = "33333333-3333-4333-8333-333333333333";
const WAI_WAI = "44444444-4444-4444-8444-444444444444";

const PRODUCTS = [
  { name: "Wai Wai 75g", categoryId: NOODLES, subCategoryId: SMALL, brandId: WAI_WAI, low: 2500 },
  { name: "Wai Wai Cup", categoryId: NOODLES, subCategoryId: null, brandId: WAI_WAI, low: null },
  { name: "Harpic 500 ml", categoryId: HARPIC, subCategoryId: null, brandId: null, low: 15000 },
];
const names = (list: { name: string }[]) => list.map((p) => p.name);

describe("readFilters", () => {
  it("reads every filter from the address", () => {
    expect(readFilters({ category: NOODLES, sub: SMALL, brand: WAI_WAI, price: "none", view: "list" })).toEqual({
      category: NOODLES, sub: SMALL, brand: WAI_WAI, noPrice: true, view: "list",
    });
  });

  it("ignores odd values instead of failing", () => {
    expect(readFilters({ category: "drop table", brand: ["x"], price: "cheap", view: "big" })).toEqual(NO_FILTERS);
    expect(readFilters({})).toEqual(NO_FILTERS);
  });

  it("drops a sub-category without its category", () => {
    expect(readFilters({ sub: SMALL }).sub).toBeNull();
  });

  it("takes the first of repeated values", () => {
    expect(readFilters({ category: [NOODLES, HARPIC] }).category).toBe(NOODLES);
  });
});

describe("filterProducts", () => {
  it("keeps everything with no filters", () => {
    expect(filterProducts(PRODUCTS, NO_FILTERS)).toHaveLength(3);
  });

  it("filters by category, sub-category and brand together", () => {
    expect(names(filterProducts(PRODUCTS, { ...NO_FILTERS, category: NOODLES }))).toEqual(["Wai Wai 75g", "Wai Wai Cup"]);
    expect(names(filterProducts(PRODUCTS, { ...NO_FILTERS, category: NOODLES, sub: SMALL }))).toEqual(["Wai Wai 75g"]);
    expect(names(filterProducts(PRODUCTS, { ...NO_FILTERS, brand: WAI_WAI }))).toHaveLength(2);
    expect(filterProducts(PRODUCTS, { ...NO_FILTERS, category: HARPIC, brand: WAI_WAI })).toEqual([]);
  });

  it("shows only unpriced products with price=none", () => {
    expect(names(filterProducts(PRODUCTS, { ...NO_FILTERS, noPrice: true }))).toEqual(["Wai Wai Cup"]);
  });
});

describe("filtersHref", () => {
  it("leaves the defaults out", () => {
    expect(filtersHref(NO_FILTERS, {})).toBe("/inventory/products");
    expect(filtersHref({ ...NO_FILTERS, view: "list" }, { view: "grid" })).toBe("/inventory/products");
  });

  it("keeps the other filters when one changes", () => {
    const now = { ...NO_FILTERS, brand: WAI_WAI, view: "list" as const };
    expect(filtersHref(now, { category: NOODLES })).toBe(`/inventory/products?category=${NOODLES}&brand=${WAI_WAI}&view=list`);
  });

  it("drops the sub-category when the category changes or goes", () => {
    const now = { ...NO_FILTERS, category: NOODLES, sub: SMALL };
    expect(filtersHref(now, { category: HARPIC })).toBe(`/inventory/products?category=${HARPIC}`);
    expect(filtersHref(now, { category: null })).toBe("/inventory/products");
    expect(filtersHref(now, { brand: WAI_WAI })).toBe(`/inventory/products?category=${NOODLES}&sub=${SMALL}&brand=${WAI_WAI}`);
  });

  it("knows when the list is narrowed", () => {
    expect(isFiltered(NO_FILTERS)).toBe(false);
    expect(isFiltered({ ...NO_FILTERS, view: "list" })).toBe(false);
    expect(isFiltered({ ...NO_FILTERS, noPrice: true })).toBe(true);
  });
});
