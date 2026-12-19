import { describe, expect, it } from "vitest";
import { daysHolding, handoverMismatch, moneyLines, type Handover } from "./agent-money-rules";

const hand = (h: Partial<Handover>): Handover => ({
  id: "h", direction: "to_office", status: "confirmed", sent: 0, counted: null, should: null, note: null,
  at: "", decidedAt: null, by: null, startedBy: null, startedById: null, ...h,
});

describe("moneyLines", () => {
  // The drawing "1 · My money": Rs 595 before; cash 940; commission 235 and 675; a 750 waiting.
  const lines = moneyLines({
    payments: [
      { id: "p0", at: "2026-12-10T10:00:00Z", amount: 6_595_00, code: "S0030", shop: "Gita", cancelled: false },
      { id: "p1", at: "2026-12-18T09:00:00Z", amount: 940_00, code: "S0042", shop: "Sharma", cancelled: false },
      { id: "p2", at: "2026-12-12T09:00:00Z", amount: 500_00, code: "S0038", shop: "Gita", cancelled: true },
    ],
    bills: [
      { code: "S0042", shop: "Sharma", earned: 235_00, lastPaidAt: "2026-12-18T09:00:00Z" },
      { code: "S0043", shop: "Gita", earned: 675_00, lastPaidAt: "2026-12-18T09:30:00Z" },
      { code: "S0050", shop: "Gita", earned: 0, lastPaidAt: null },
    ],
    handovers: [
      hand({ id: "a", sent: 6_000_00, counted: 6_000_00, at: "2026-12-16T08:00:00Z", decidedAt: "2026-12-16T09:00:00Z" }),
      hand({ id: "b", status: "waiting", sent: 750_00, at: "2026-12-18T10:10:00Z" }),
      hand({ id: "c", status: "withdrawn", sent: 100_00, at: "2026-12-17T10:10:00Z", decidedAt: "2026-12-17T10:20:00Z" }),
    ],
  });

  it("is newest first with the running number after each line", () => {
    expect(lines.map((l) => [l.kind, l.amount, l.left])).toEqual([
      ["waiting", 0, null],
      ["commission", -675_00, 625_00],
      ["commission", -235_00, 1_300_00],
      ["cash", 940_00, 1_535_00],
      ["withdrawn", 0, null],
      ["to_office", -6_000_00, 595_00],
      ["cancelled", 0, null],
      ["cash", 6_595_00, 6_595_00],
    ]);
  });

  it("the newest counted line is what he holds", () => {
    expect(lines.find((l) => l.left !== null)!.left).toBe(6_595_00 + 940_00 - 235_00 - 675_00 - 6_000_00);
  });

  it("a confirmed payment to him adds, and he can go below zero", () => {
    const owed = moneyLines({
      payments: [],
      bills: [{ code: "S1", shop: "A", earned: 120_00, lastPaidAt: "2026-12-01T00:00:00Z" }],
      handovers: [hand({ direction: "to_agent", sent: 120_00, counted: 120_00, at: "2026-12-02T00:00:00Z", decidedAt: "2026-12-02T01:00:00Z" })],
    });
    expect(owed.map((l) => l.left)).toEqual([0, -120_00]);
  });
});

describe("daysHolding", () => {
  const now = new Date("2026-12-18T12:00:00Z");
  it("counts from the last hand-over", () => {
    expect(daysHolding({ holds: 1, lastHandoverAt: "2026-12-16T11:00:00Z", firstCashAt: "2026-12-01T00:00:00Z" }, now)).toBe(2);
  });
  it("falls back to his first cash", () => {
    expect(daysHolding({ holds: 1, lastHandoverAt: null, firstCashAt: "2026-12-12T12:00:00Z" }, now)).toBe(6);
  });
  it("is 0 when he holds nothing", () => {
    expect(daysHolding({ holds: 0, lastHandoverAt: null, firstCashAt: "2026-12-01T00:00:00Z" }, now)).toBe(0);
    expect(daysHolding({ holds: -5, lastHandoverAt: null, firstCashAt: "2026-12-01T00:00:00Z" }, now)).toBe(0);
  });
});

describe("handoverMismatch", () => {
  it("counted less than sent is short", () => {
    expect(handoverMismatch({ sent: 750_00, counted: 700_00, should: 750_00 })).toEqual({ short: 50_00, over: false });
  });
  it("sent more than he held is over", () => {
    expect(handoverMismatch({ sent: 800_00, counted: 800_00, should: 750_00 })).toEqual({ short: 0, over: true });
  });
  it("equal is fine", () => {
    expect(handoverMismatch({ sent: 750_00, counted: 750_00, should: 750_00 })).toBeNull();
    expect(handoverMismatch({ sent: 500_00, counted: 500_00, should: 750_00 })).toBeNull();
  });
});
