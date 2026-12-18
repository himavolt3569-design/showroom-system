import { describe, expect, it } from "vitest";
import { AGENT_NAV, AGENT_TABS, TAB_KEYS, activeHref, canSeeLink, findLink } from "./nav";

describe("activeHref", () => {
  it("picks the exact page", () => {
    expect(activeHref("/inventory/products")).toBe("/inventory/products");
    expect(activeHref("/settings")).toBe("/settings");
  });

  it("keeps the menu item lit on its sub-pages", () => {
    expect(activeHref("/inventory/products/new")).toBe("/inventory/products");
  });

  it("prefers the longest match, so Staff wins over General", () => {
    expect(activeHref("/settings/staff")).toBe("/settings/staff");
    expect(activeHref("/settings/staff/42")).toBe("/settings/staff");
  });

  it("lights Dashboard only on the home page", () => {
    expect(activeHref("/")).toBe("/");
    expect(activeHref("/unknown")).toBeUndefined();
  });

  it("doesn't match a page that only starts with the same letters", () => {
    expect(activeHref("/salesman")).toBeUndefined();
  });
});

describe("canSeeLink", () => {
  it("hides Products and Categories without a products permission", () => {
    expect(canSeeLink(findLink("categories"), ["stock.view"])).toBe(false);
    expect(canSeeLink(findLink("products"), [])).toBe(false);
  });

  it("shows them with either See products or Edit products", () => {
    expect(canSeeLink(findLink("categories"), ["products.view"])).toBe(true);
    expect(canSeeLink(findLink("categories"), ["products.edit"])).toBe(true);
  });

  it("shows Branches only with Add and edit shops", () => {
    expect(findLink("branches").phase).toBe(1);
    expect(canSeeLink(findLink("branches"), ["shops.manage"])).toBe(true);
    expect(canSeeLink(findLink("branches"), ["stock.view"])).toBe(false);
    // People who work with shops' money open external shops (T34).
    for (const key of ["shops.sell", "cash.collect", "shops.credit", "sales.cancel", "sales.view_all"]) {
      expect(canSeeLink(findLink("branches"), [key])).toBe(true);
    }
    expect(canSeeLink(findLink("branches"), ["sales.view_own", "prices.edit"])).toBe(false);
  });

  it("shows Stock Transfer only while there are two or more places", () => {
    expect(canSeeLink(findLink("transfers"), ["stock.view", "stock.move"])).toBe(false);
    expect(canSeeLink(findLink("transfers"), ["stock.view", "places.many"])).toBe(true);
    expect(activeHref("/inventory/transfers/new")).toBe("/inventory/transfers");
  });

  it("keeps links without a permission for everyone", () => {
    expect(canSeeLink(findLink("dashboard"), [])).toBe(true);
  });

  it("keeps the Categories item lit on its brand and category pages", () => {
    expect(activeHref("/inventory/categories/brands")).toBe("/inventory/categories");
  });
});

describe("price list menu", () => {
  it("sits under Reports", () => {
    expect(findLink("priceList").href).toBe("/reports/price-list");
    expect(findLink("reportsOverview").href).toBe("/reports");
  });

  it("needs See price list", () => {
    expect(canSeeLink(findLink("priceList"), [])).toBe(false);
    expect(canSeeLink(findLink("priceList"), ["pricelist.view"])).toBe(true);
  });

  it("lights up on its own page, not Overview", () => {
    expect(activeHref("/reports/price-list")).toBe("/reports/price-list");
    expect(activeHref("/reports")).toBe("/reports");
  });

  it("uses Overview as the phone tab", () => {
    expect(TAB_KEYS).toContain("reportsOverview");
  });
});

describe("the agent's menu (T48)", () => {
  it("is Home, Shops, Bills, Price list and Scan", () => {
    expect(AGENT_NAV.map((l) => l.href)).toEqual(["/", "/branches", "/sales/bills", "/reports/price-list", "/scan"]);
    expect(AGENT_TABS.map((l) => l.key)).toEqual(["home", "shops", "bills", "priceList"]);
  });

  it("lights Bills on the bills page, and the office's Sales stays lit there", () => {
    expect(activeHref("/sales/bills", AGENT_NAV)).toBe("/sales/bills");
    expect(activeHref("/sales/bills")).toBe("/sales");
  });
});
