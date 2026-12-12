import { describe, expect, it } from "vitest";
import { acceptScan, cardExpiry, isOurCode, stockByPlace, tidyScan } from "./scan-rules";

describe("tidyScan", () => {
  it("trims and upper-cases what a scanner typed", () => {
    expect(tidyScan("  p0001-1-b1 \n")).toBe("P0001-1-B1");
  });

  it("drops spaces and control characters some scanners add", () => {
    expect(tidyScan("P0001 -1")).toBe("P0001-1");
    expect(tidyScan("\x1d8901030865015\r")).toBe("8901030865015");
  });

  it("drops a scanner's symbology prefix (]C0, ]E0)", () => {
    expect(tidyScan("]C0P0001-1")).toBe("P0001-1");
    expect(tidyScan("]E08901030865015")).toBe("8901030865015");
  });

  it("refuses what can't be a code", () => {
    expect(tidyScan("")).toBeNull();
    expect(tidyScan("   ")).toBeNull();
    expect(tidyScan("abc")).toBeNull(); // shorter than 4
    expect(tidyScan("x".repeat(41))).toBeNull();
    expect(tidyScan("P0001/1")).toBeNull();
    expect(tidyScan("https://example.com")).toBeNull();
  });
});

describe("isOurCode", () => {
  it("knows our product, size and batch codes", () => {
    expect(isOurCode("P0001")).toBe(true);
    expect(isOurCode("P0001-1")).toBe(true);
    expect(isOurCode("P0001-12-B3")).toBe(true);
    expect(isOurCode("P12345-1-B10")).toBe(true);
  });

  it("anything else is a maker's barcode", () => {
    expect(isOurCode("8901030865015")).toBe(false);
    expect(isOurCode("P01")).toBe(false);
    expect(isOurCode("P0001-B1")).toBe(false);
    expect(isOurCode("PB0001")).toBe(false);
  });
});

describe("acceptScan", () => {
  it("takes a new code at once", () => {
    expect(acceptScan(null, "P0001-1", 1000)).toBe(true);
    expect(acceptScan({ code: "P0001-1", at: 1000 }, "P0002-1", 1100)).toBe(true);
  });

  it("ignores the same code read again within the pause, so one item isn't counted twice", () => {
    expect(acceptScan({ code: "P0001-1", at: 1000 }, "P0001-1", 2000)).toBe(false);
    expect(acceptScan({ code: "P0001-1", at: 1000 }, "P0001-1", 2500)).toBe(true);
  });

  it("takes a custom pause", () => {
    expect(acceptScan({ code: "A1234", at: 0 }, "A1234", 400, 300)).toBe(true);
  });
});

describe("cardExpiry", () => {
  const batch = (id: string, expiresOn: string | null) => ({ id, expiresOn });

  it("a scanned batch shows its own expiry", () => {
    expect(cardExpiry({ batchId: "b2", nextExpiry: "2027-01-01", batches: [batch("b1", "2026-12-31"), batch("b2", "2027-06-30")] })).toBe("2027-06-30");
  });

  it("a scanned batch with no expiry shows none, not another batch's", () => {
    expect(cardExpiry({ batchId: "b2", nextExpiry: "2027-01-01", batches: [batch("b2", null)] })).toBeNull();
  });

  it("a size shows the earliest expiry that still has stock", () => {
    expect(cardExpiry({ batchId: null, nextExpiry: "2027-01-01", batches: [batch("b1", "2026-01-01")] })).toBe("2027-01-01");
    expect(cardExpiry({ batchId: null, nextExpiry: null, batches: [] })).toBeNull();
  });
});


describe("stockByPlace", () => {
  const answer = (place: string, onHand: number | null, nextExpiry: string | null, batches: { id: string; qty: number | null }[] = []) =>
    ({ place, sizes: [{ id: "s1", on_hand: onHand, next_expiry: nextExpiry, batches }] });

  it("keeps each place's stock apart: 225 in the warehouse is 0 at the counter", () => {
    const { stock } = stockByPlace("s1", [answer("Main warehouse", 225, null, [{ id: "b1", qty: 25 }, { id: "b2", qty: 0 }]), answer("Showroom", 0, null, [{ id: "b1", qty: 0 }])]);
    expect(stock).toEqual([
      { place: "Main warehouse", onHand: 225, batches: [{ id: "b1", qty: 25 }] },
      { place: "Showroom", onHand: 0, batches: [] },
    ]);
  });

  it("takes the earliest expiry of any place", () => {
    expect(stockByPlace("s1", [answer("A", 1, "2027-05-01"), answer("B", 1, "2026-12-24")]).nextExpiry).toBe("2026-12-24");
  });

  it("shows no stock to people who may not see it", () => {
    expect(stockByPlace("s1", [answer("A", null, "2027-05-01", [{ id: "b1", qty: null }])])).toEqual({ stock: [], nextExpiry: "2027-05-01" });
  });
});
