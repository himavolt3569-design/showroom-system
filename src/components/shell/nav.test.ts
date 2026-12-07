import { describe, expect, it } from "vitest";
import { activeHref } from "./nav";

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
