import { describe, expect, it } from "vitest";
import {
  type PriceRow,
  dealTexts,
  discountOf,
  excelRows,
  filterPriceRows,
  groupByCategory,
  priceCards,
  isPriceToken,
  priceFiltersHref,
  priceLinkTokenOf,
  priceListFileName,
  priceListToday,
  readPriceFilters,
} from "./price-list-rules";

const CAT_A = "11111111-1111-4111-8111-111111111111";
const CAT_B = "22222222-2222-4222-8222-222222222222";
const BRAND = "33333333-3333-4333-8333-333333333333";

function row(over: Partial<PriceRow> = {}): PriceRow {
  return {
    variantId: "v1", variantCode: "V-1", size: "500 ml", unit: "piece", packSize: 1,
    mrp: 30000, price: 28000, qtyPrices: [],
    productId: "p1", productCode: "P-1", productName: "Harpic", photoUrl: null,
    categoryId: CAT_A, categoryName: "Cleaners", brandId: BRAND, brandName: "Reckitt",
    ...over,
  };
}

const NO = { category: null, brand: null, q: "" };

describe("discountOf", () => {
  it("gives the paisa and the percent to one decimal", () => {
    expect(discountOf(30000, 28000)).toEqual({ paisa: 2000, pct: 6.7 });
  });
  it("is null with no discount", () => {
    expect(discountOf(30000, 30000)).toBeNull();
    expect(discountOf(30000, 31000)).toBeNull();
  });
});

describe("dealTexts", () => {
  it("sorts by quantity", () => {
    expect(dealTexts([{ qty: 3, price: 40000 }, { qty: 2, price: 28000 }], { for: "for" })).toEqual(["2 for Rs 280", "3 for Rs 400"]);
  });
});

describe("readPriceFilters", () => {
  it("ignores odd ids and trims q", () => {
    expect(readPriceFilters({ category: "not-an-id", q: "  tea " })).toEqual({ category: null, brand: null, q: "tea" });
  });
  it("reads ids and caps q at 60 characters", () => {
    const f = readPriceFilters({ category: CAT_A, brand: [BRAND], q: "x".repeat(80) });
    expect(f.category).toBe(CAT_A);
    expect(f.brand).toBe(BRAND);
    expect(f.q).toHaveLength(60);
  });
});

describe("priceFiltersHref", () => {
  it("leaves out empty filters", () => {
    expect(priceFiltersHref(NO, {}, "/price-list")).toBe("/price-list");
    expect(priceFiltersHref(NO, { category: CAT_A }, "/price-list")).toBe(`/price-list?category=${CAT_A}`);
    expect(priceFiltersHref({ ...NO, category: CAT_A }, { category: null, q: "tea" }, "/p")).toBe("/p?q=tea");
  });

  it("keeps what the path already asks for (the public page's language)", () => {
    expect(priceFiltersHref(NO, {}, "/p/price-list/t?lang=ne")).toBe("/p/price-list/t?lang=ne");
    expect(priceFiltersHref(NO, { q: "tea" }, "/p/price-list/t/download?lang=ne")).toBe("/p/price-list/t/download?lang=ne&q=tea");
    // A filter in the path is replaced, never doubled.
    expect(priceFiltersHref({ ...NO, q: "tea" }, { q: "" }, "/p?q=old&lang=ne")).toBe("/p?lang=ne");
  });
});

const TOKEN = "0123456789abcdef".repeat(4);

describe("isPriceToken", () => {
  it("takes only the 64 small hex letters the link is made of", () => {
    expect(isPriceToken(TOKEN)).toBe(true);
    expect(isPriceToken(TOKEN.toUpperCase())).toBe(false);
    expect(isPriceToken(TOKEN.slice(1))).toBe(false);
    expect(isPriceToken(`${TOKEN}0`)).toBe(false);
    expect(isPriceToken("not-available")).toBe(false);
  });
});

describe("priceLinkTokenOf", () => {
  it("finds the token of the public page only (not its download)", () => {
    expect(priceLinkTokenOf(`/p/price-list/${TOKEN}`)).toBe(TOKEN);
    expect(priceLinkTokenOf("/p/price-list/wrong")).toBe("wrong");
    expect(priceLinkTokenOf(`/p/price-list/${TOKEN}/download`)).toBeNull();
    expect(priceLinkTokenOf("/p/price-list")).toBeNull();
    expect(priceLinkTokenOf("/reports/price-list")).toBeNull();
  });
});

describe("priceListToday", () => {
  it("gives the BS date for the file name and BS with AD beside it for the top", () => {
    // 10 Dec 2026, 20:00 UTC is already 11 Dec in Nepal (UTC+5:45).
    const today = priceListToday(new Date("2026-12-10T20:00:00Z"), "en");
    expect(today.ad).toEqual({ year: 2026, month: 12, day: 11 });
    expect(today.bs.year).toBe(2083);
    expect(today.text).toMatch(/^\d+ \S+ 2083 \(11 Dec 2026\)$/);
    expect(priceListFileName(today.bs, "xlsx")).toMatch(/^price-list-2083-08-\d{2}\.xlsx$/);
  });
});

describe("filterPriceRows", () => {
  const rows = [
    row(),
    row({ variantId: "v2", productName: "चिया", brandName: null, brandId: null, categoryId: CAT_B, size: "1 kg", variantCode: "T-1" }),
  ];
  it("matches brand or name, ignoring case", () => {
    expect(filterPriceRows(rows, { ...NO, q: "harpic" })).toHaveLength(1);
    expect(filterPriceRows(rows, { ...NO, q: "RECKITT" })).toHaveLength(1);
  });
  it("matches a Nepali name, size and code", () => {
    expect(filterPriceRows(rows, { ...NO, q: "चिया" }).map((r) => r.variantId)).toEqual(["v2"]);
    expect(filterPriceRows(rows, { ...NO, q: "1 kg" })).toHaveLength(1);
    expect(filterPriceRows(rows, { ...NO, q: "t-1" })).toHaveLength(1);
  });
  it("filters by category and brand", () => {
    expect(filterPriceRows(rows, { ...NO, category: CAT_B })).toHaveLength(1);
    expect(filterPriceRows(rows, { ...NO, brand: BRAND })).toHaveLength(1);
  });
});

describe("groupByCategory", () => {
  it("keeps the given order", () => {
    const rows = [row({ variantId: "a", categoryId: CAT_B, categoryName: "B" }), row({ variantId: "b" }), row({ variantId: "c", categoryId: CAT_B, categoryName: "B" })];
    const g = groupByCategory(rows);
    expect(g.map((x) => x.categoryId)).toEqual([CAT_B, CAT_A, CAT_B]);
    expect(g[0].rows.map((r) => r.variantId)).toEqual(["a"]);
  });
  it("joins neighbours of one category", () => {
    const g = groupByCategory([row({ variantId: "a" }), row({ variantId: "b" })]);
    expect(g).toHaveLength(1);
    expect(g[0].rows).toHaveLength(2);
  });
});

describe("priceCards", () => {
  it("counts items, categories, discounted and deals", () => {
    const rows = [row(), row({ variantId: "v2", price: 30000, qtyPrices: [{ qty: 2, price: 50000 }] }), row({ variantId: "v3", categoryId: CAT_B })];
    expect(priceCards(rows)).toEqual({ items: 3, categories: 2, discounted: 2, withDeals: 1 });
  });
});

describe("excelRows", () => {
  const head = {
    company: "Prem Traders", title: "Price list", date: "2083-08-04",
    columns: ["Category", "Product", "Size", "Code", "MRP (Rs)", "Price (Rs)", "Discount (Rs)", "Discount (%)", "Quantity deals"],
    dealWord: "for",
    oneSize: "One size",
  };
  const sheet = excelRows(
    [
      row({ productName: "चिया", qtyPrices: [{ qty: 2, price: 55000 }] }),
      row({ variantId: "v2", price: 30000, size: null }),
    ],
    head,
  );
  const first = sheet[0][0] as { value: string };
  it("starts with the company", () => {
    expect(first.value).toBe("Prem Traders");
  });
  it("has a bold header row after a blank row", () => {
    expect(sheet[3]).toEqual([]);
    expect((sheet[4][0] as { value: string; fontWeight: string })).toEqual({ value: "Category", fontWeight: "bold" });
  });
  it("writes money as rupee numbers and keeps Nepali names", () => {
    const r = sheet[5];
    expect(r[1]).toBe("चिया");
    expect(r[2]).toBe("500 ml");
    expect(r[4]).toEqual({ value: 300, format: "#,##0.00" });
    expect(r[5]).toEqual({ value: 280, format: "#,##0.00" });
    expect(r[6]).toEqual({ value: 20, format: "#,##0.00" });
    expect(r[7]).toEqual({ value: 6.7, format: "0.0" });
    expect(r[8]).toBe("2 for Rs 550");
  });
  it("leaves discount cells empty without a discount", () => {
    const r = sheet[6];
    expect(r[6]).toBeNull();
    expect(r[7]).toBeNull();
    expect(r[8]).toBeNull();
  });
  it("writes the page's word for a size with no name", () => {
    expect(sheet[6][2]).toBe("One size");
  });
});

describe("priceListFileName", () => {
  it("pads the date", () => {
    expect(priceListFileName({ year: 2083, month: 8, day: 4 }, "xlsx")).toBe("price-list-2083-08-04.xlsx");
  });
});
