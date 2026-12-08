import { describe, expect, it } from "vitest";
import { matchOptions, nameKey, tidyName, validName } from "./catalog-rules";

const brands = [
  { id: "1", name: "Harpic" },
  { id: "2", name: "Dettol" },
  { id: "3", name: "Lizol" },
  { id: "4", name: "Colin" },
  { id: "5", name: "Har Har Mahadev Agarbatti" },
];

describe("tidyName / nameKey", () => {
  it("trims and joins spaces", () => {
    expect(tidyName("  Toilet   cleaner ")).toBe("Toilet cleaner");
  });
  it("compares without letter case or extra spaces", () => {
    expect(nameKey(" HARPIC ")).toBe(nameKey("harpic"));
  });
});

describe("validName", () => {
  it("refuses empty and too long names", () => {
    expect(validName("   ")).toBeNull();
    expect(validName("x".repeat(61))).toBeNull();
    expect(validName(42)).toBeNull();
  });
  it("returns the tidy name", () => {
    expect(validName("  Harpic  Power ")).toBe("Harpic Power");
  });
});

describe("matchOptions (type or pick)", () => {
  it("typing an existing brand in any letter case picks it, never adds a copy", () => {
    for (const typed of ["harpic", "HARPIC", "  Harpic ", "hArPiC"]) {
      const m = matchOptions(brands, typed);
      expect(m.exact?.id).toBe("1");
      expect(m.canAdd).toBe(false);
      expect(m.matches[0].id).toBe("1");
    }
  });
  it("typing a new brand offers to add it", () => {
    const m = matchOptions(brands, "Vim");
    expect(m.exact).toBeUndefined();
    expect(m.canAdd).toBe(true);
    expect(m.matches).toEqual([]);
  });
  it("shows names starting with the text first, then names containing it", () => {
    const m = matchOptions(brands, "har");
    expect(m.matches.map((o) => o.name)).toEqual(["Har Har Mahadev Agarbatti", "Harpic"]);
    expect(m.canAdd).toBe(true);
    const contains = matchOptions(brands, "ol");
    expect(contains.matches.map((o) => o.name)).toEqual(["Colin", "Dettol", "Lizol"]);
  });
  it("an exact match comes first even when others start with the text", () => {
    const options = [...brands, { id: "6", name: "Harpic Power Plus" }, { id: "7", name: "Har" }];
    expect(matchOptions(options, "har").matches[0].id).toBe("7");
  });
  it("empty text lists everything A–Z, up to the limit, and adds nothing", () => {
    const m = matchOptions(brands, "  ", 3);
    expect(m.matches.map((o) => o.name)).toEqual(["Colin", "Dettol", "Har Har Mahadev Agarbatti"]);
    expect(m.total).toBe(5);
    expect(m.canAdd).toBe(false);
  });
  it("copes with hundreds of names", () => {
    const many = Array.from({ length: 500 }, (_, i) => ({ id: String(i), name: `Category ${i}` }));
    const m = matchOptions(many, "category 49");
    expect(m.exact?.name).toBe("Category 49");
    expect(m.matches).toHaveLength(8);
    expect(m.total).toBe(11);
  });
});
