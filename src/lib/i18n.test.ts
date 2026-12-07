import { describe, expect, it } from "vitest";
import { isLang, messagesFor } from "./i18n";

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
});

describe("isLang", () => {
  it("accepts only en and ne", () => {
    expect(isLang("en")).toBe(true);
    expect(isLang("ne")).toBe(true);
    expect(isLang("hi")).toBe(false);
    expect(isLang(undefined)).toBe(false);
  });
});
