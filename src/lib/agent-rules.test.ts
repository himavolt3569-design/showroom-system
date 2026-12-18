import { describe, expect, it } from "vitest";
import { agentToday, bagLeft } from "./agent-rules";

describe("bagLeft", () => {
  it("takes the bill's pieces from the bag", () => {
    expect(bagLeft(20, 10)).toBe(10);
  });
  it("is 0 when the bill takes all of it", () => {
    expect(bagLeft(4, 4)).toBe(0);
  });
  it("never goes below 0", () => {
    expect(bagLeft(3, 5)).toBe(0);
  });
});

describe("agentToday", () => {
  // Nepal's day of a moment: "2026-12-18T20:00:00Z" is already the 19th there.
  const keyOf = (iso: string) => new Date(new Date(iso).getTime() + 345 * 60_000).toISOString().slice(0, 10);
  const today = "2026-12-18";
  const bill = (totalPaisa: number, createdAt: string, cancelled = false) => ({ totalPaisa, createdAt, cancelled });
  const pay = (amountPaisa: number, paidOn: string, cancelled = false) => ({ amountPaisa, paidOn, cancelled });

  it("counts only today's bills", () => {
    const bills = [bill(150000, "2026-12-18T04:00:00Z"), bill(50000, "2026-12-18T10:00:00Z"), bill(99900, "2026-12-17T10:00:00Z")];
    expect(agentToday(bills, [], today, keyOf)).toEqual({ bills: 2, soldPaisa: 200000, cashPaisa: 0 });
  });
  it("leaves out a cancelled bill and a cancelled payment", () => {
    const bills = [bill(150000, "2026-12-18T04:00:00Z"), bill(70000, "2026-12-18T05:00:00Z", true)];
    const payments = [pay(30000, today), pay(20000, today, true)];
    expect(agentToday(bills, payments, today, keyOf)).toEqual({ bills: 1, soldPaisa: 150000, cashPaisa: 30000 });
  });
  it("counts a payment taken today for yesterday's bill", () => {
    const bills = [bill(150000, "2026-12-17T04:00:00Z")];
    expect(agentToday(bills, [pay(40000, today), pay(10000, "2026-12-17")], today, keyOf)).toEqual({ bills: 0, soldPaisa: 0, cashPaisa: 40000 });
  });
  it("uses Nepal's day, not UTC's", () => {
    expect(agentToday([bill(1000, "2026-12-17T19:00:00Z")], [], today, keyOf).bills).toBe(1);
  });
});
