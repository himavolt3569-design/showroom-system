import { describe, expect, it } from "vitest";
import { formatRs, formatRsShort, moneyCard } from "./format";

describe("formatRs", () => {
  it("groups amounts in lakh and crore", () => {
    expect(formatRs(2850420)).toBe("Rs 28,50,420");
    expect(formatRs(12345678)).toBe("Rs 1,23,45,678");
    expect(formatRs(1234567890)).toBe("Rs 1,23,45,67,890");
  });

  it("does not group amounts below a thousand", () => {
    expect(formatRs(0)).toBe("Rs 0");
    expect(formatRs(7)).toBe("Rs 7");
    expect(formatRs(999)).toBe("Rs 999");
    expect(formatRs(1000)).toBe("Rs 1,000");
  });

  it("shows paisa only when there are some", () => {
    expect(formatRs(1234.5)).toBe("Rs 1,234.50");
    expect(formatRs(0.05)).toBe("Rs 0.05");
    expect(formatRs(100.0)).toBe("Rs 100");
  });

  it("rounds to the nearest paisa", () => {
    expect(formatRs(0.1 + 0.2)).toBe("Rs 0.30");
    expect(formatRs(99999.999)).toBe("Rs 1,00,000");
  });

  it("puts the minus sign before Rs", () => {
    expect(formatRs(-1200)).toBe("-Rs 1,200");
    expect(formatRs(-0.001)).toBe("Rs 0");
  });
});

describe("formatRsShort", () => {
  it("shows lakh as L with one decimal", () => {
    expect(formatRsShort(2850420)).toBe("Rs 28.5 L");
    expect(formatRsShort(250000)).toBe("Rs 2.5 L");
  });

  it("shows crore as Cr with one decimal", () => {
    expect(formatRsShort(12000000)).toBe("Rs 1.2 Cr");
    expect(formatRsShort(12_50_00_00_000)).toBe("Rs 1,250 Cr");
  });

  it("drops a trailing .0", () => {
    expect(formatRsShort(100000)).toBe("Rs 1 L");
    expect(formatRsShort(500000)).toBe("Rs 5 L");
    expect(formatRsShort(30000000)).toBe("Rs 3 Cr");
  });

  it("moves up to crore when rounding reaches 100 L", () => {
    expect(formatRsShort(9996000)).toBe("Rs 1 Cr");
  });

  it("shows the full amount below one lakh", () => {
    expect(formatRsShort(99999)).toBe("Rs 99,999");
    expect(formatRsShort(850)).toBe("Rs 850");
  });

  it("keeps the minus sign", () => {
    expect(formatRsShort(-250000)).toBe("-Rs 2.5 L");
  });
});

describe("moneyCard", () => {
  it("takes paisa; full amount below 100 crore, short from there up", () => {
    expect(moneyCard(28575000_00)).toBe("Rs 2,85,75,000");
    expect(moneyCard(15050)).toBe("Rs 150.50");
    expect(moneyCard(0)).toBe("Rs 0");
    expect(moneyCard(120_00_00_000_00)).toBe("Rs 120 Cr");
  });
});
