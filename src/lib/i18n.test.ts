import { describe, expect, it } from "vitest";
import { fill, isLang, langOf, messagesFor } from "./i18n";

function keyPaths(value: unknown, prefix = ""): string[] {
  if (typeof value !== "object" || value === null) return [prefix];
  return Object.entries(value).flatMap(([key, child]) => keyPaths(child, prefix ? `${prefix}.${key}` : key));
}

function emptyLabels(value: unknown, prefix = ""): string[] {
  if (typeof value === "string") return value.trim() ? [] : [prefix];
  return Object.entries(value as object).flatMap(([key, child]) =>
    emptyLabels(child, prefix ? `${prefix}.${key}` : key),
  );
}

describe("messages", () => {
  it("has the same labels in English and Nepali", () => {
    expect(keyPaths(messagesFor("ne")).sort()).toEqual(keyPaths(messagesFor("en")).sort());
  });

  it("has no empty labels", () => {
    expect(emptyLabels(messagesFor("en"))).toEqual([]);
    expect(emptyLabels(messagesFor("ne"))).toEqual([]);
  });

  it("writes every Nepali label in Nepali", () => {
    // MRP is printed in English on Nepali price tags, so those labels may stay.
    const allowed = ["barcodes.mrp", "scan.mrp", "priceList.colMrp", "priceList.mrpIs"];
    const untranslated = (value: unknown, prefix = ""): string[] => {
      if (typeof value === "string") {
        const onlyBlanks = !/\p{L}/u.test(value.replace(/\{\w+\}/g, ""));
        return onlyBlanks || /\p{Script=Devanagari}/u.test(value) ? [] : [prefix];
      }
      return Object.entries(value as object).flatMap(([key, child]) =>
        untranslated(child, prefix ? `${prefix}.${key}` : key),
      );
    };
    expect(untranslated(messagesFor("ne")).filter((path) => !allowed.includes(path))).toEqual([]);
  });
});

describe("isLang", () => {
  it("accepts only en and ne", () => {
    expect(isLang("en")).toBe(true);
    expect(isLang("ne")).toBe(true);
    expect(isLang("hi")).toBe(false);
    expect(isLang(undefined)).toBe(false);
  });
});

describe("langOf", () => {
  it("takes ne or en from an address, anything else is English", () => {
    expect(langOf("ne")).toBe("ne");
    expect(langOf("en")).toBe("en");
    expect(langOf("NE")).toBe("en");
    expect(langOf(["ne"])).toBe("en");
    expect(langOf(null)).toBe("en");
  });
});

describe("fill", () => {
  it("fills the blanks it knows and leaves the rest", () => {
    expect(fill("Hi {name}, {count} left", { name: "Ram", count: 2 })).toBe("Hi Ram, 2 left");
    expect(fill("Hi {name}", {})).toBe("Hi {name}");
  });

  it("uses the same blanks in English and Nepali", () => {
    const blanks = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort().join();
    const walk = (en: unknown, ne: unknown, path: string) => {
      if (typeof en === "string") {
        expect(blanks(ne as string), path).toBe(blanks(en));
        return;
      }
      for (const key of Object.keys(en as object)) walk((en as never)[key], (ne as never)[key], `${path}.${key}`);
    };
    walk(messagesFor("en"), messagesFor("ne"), "messages");
  });
});
