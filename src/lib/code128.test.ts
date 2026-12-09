import { describe, expect, it } from "vitest";
import { CODE128_PATTERNS, code128Bars, code128Checksum, code128Values } from "./code128";

describe("CODE128_PATTERNS", () => {
  it("has 106 symbols of 11 modules and a 13-module stop", () => {
    expect(CODE128_PATTERNS).toHaveLength(107);
    const sum = (p: string) => [...p].reduce((n, d) => n + Number(d), 0);
    CODE128_PATTERNS.slice(0, 106).forEach((p) => {
      expect(p).toHaveLength(6);
      expect(sum(p)).toBe(11);
    });
    expect(CODE128_PATTERNS[106]).toBe("2331112");
    expect(sum(CODE128_PATTERNS[106])).toBe(13);
  });

  it("every symbol is different, with an even number of bar modules", () => {
    expect(new Set(CODE128_PATTERNS).size).toBe(107);
    CODE128_PATTERNS.slice(0, 106).forEach((p) => {
      const bars = Number(p[0]) + Number(p[2]) + Number(p[4]);
      expect(bars % 2).toBe(0);
    });
  });

  it("matches known symbols from the standard", () => {
    expect(CODE128_PATTERNS[0]).toBe("212222"); // space
    expect(CODE128_PATTERNS[16]).toBe("123122"); // "0"
    expect(CODE128_PATTERNS[33]).toBe("111323"); // "A"
    expect(CODE128_PATTERNS[103]).toBe("211412"); // Start A
    expect(CODE128_PATTERNS[104]).toBe("211214"); // Start B
    expect(CODE128_PATTERNS[105]).toBe("211232"); // Start C
  });
});

describe("code128Checksum", () => {
  it("is the weighted sum mod 103 (the PJJ123C example gives 55)", () => {
    // Start B 104 + P 48·1 + J 42·2 + J 42·3 + 1 17·4 + 2 18·5 + 3 19·6 + C 35·7 = 879; 879 mod 103 = 55.
    expect(code128Checksum([104, 48, 42, 42, 17, 18, 19, 35])).toBe(55);
  });
});

describe("code128Values", () => {
  it("uses code set B: start, characters, checksum, stop", () => {
    expect(code128Values("PJJ123C")).toEqual([104, 48, 42, 42, 17, 18, 19, 35, 55, 106]);
  });

  it("encodes our codes", () => {
    const v = code128Values("P0001-1-B1");
    expect(v[0]).toBe(104);
    expect(v.at(-1)).toBe(106);
    expect(v).toHaveLength(10 + 3);
  });

  it("refuses empty text and characters outside printable ASCII", () => {
    expect(() => code128Values("")).toThrow();
    expect(() => code128Values("नेपाल")).toThrow();
    expect(() => code128Values("a\tb")).toThrow();
  });
});

describe("code128Bars", () => {
  it("gives bars with module positions; width = 11 per symbol + 13 for stop", () => {
    const { bars, modules } = code128Bars("P0001-1");
    // start + 7 characters + checksum = 9 symbols of 11, plus the 13-module stop.
    expect(modules).toBe(9 * 11 + 13);
    expect(bars[0]).toEqual({ x: 0, w: 2 }); // Start B begins with a 2-module bar.
    const last = bars.at(-1)!;
    expect(last.x + last.w).toBe(modules); // The stop ends with a 2-module bar.
    // Bars never overlap and are in order.
    for (let i = 1; i < bars.length; i++) expect(bars[i].x).toBeGreaterThan(bars[i - 1].x + bars[i - 1].w - 1);
    // 3 bars per symbol, 4 in the stop.
    expect(bars).toHaveLength(9 * 3 + 4);
  });
});
