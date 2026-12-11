import { describe, expect, it } from "vitest";
import { needsSync } from "./display-rules";

describe("needsSync", () => {
  it("is false when the cookies match the profile", () => {
    expect(needsSync({ lang: "en", cal: "bs" }, { lang: "en", cal: "bs" })).toBe(false);
    expect(needsSync({ lang: "ne", cal: "ad" }, { lang: "ne", cal: "ad" })).toBe(false);
  });

  it("is true when the language differs", () => {
    expect(needsSync({ lang: "ne", cal: "bs" }, { lang: "en", cal: "bs" })).toBe(true);
  });

  it("is true when the calendar differs", () => {
    expect(needsSync({ lang: "en", cal: "ad" }, { lang: "en", cal: "bs" })).toBe(true);
  });

  it("is true when both differ", () => {
    expect(needsSync({ lang: "ne", cal: "ad" }, { lang: "en", cal: "bs" })).toBe(true);
  });
});
