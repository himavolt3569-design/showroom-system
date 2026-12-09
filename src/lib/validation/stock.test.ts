import { describe, expect, it } from "vitest";
import { checkLowStock, checkStockMove, type StockMoveForm } from "./stock";

const SIZE = "6f1c2b9e-3d4a-4b5c-8d9e-0a1b2c3d4e5f";
const BATCH = "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
const PLACE = "9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b";
const form = (over: Partial<StockMoveForm> = {}): StockMoveForm => ({
  kind: "in", locationId: PLACE, variantId: SIZE, batch: "", newBatchNo: "", newExpiresOn: "", newWarranty: "",
  qty: "24", reason: "", note: "", ...over,
});

describe("checkStockMove: stock in", () => {
  it("turns a good form into what move_stock() takes", () => {
    expect(checkStockMove(form(), { needsBatch: false })).toEqual({
      ok: true,
      payload: { location_id: PLACE, variant_id: SIZE, kind: "in", qty: 24, batch_id: null, reason: null, note: null },
    });
  });

  it("needs a place (T23)", () => {
    expect(checkStockMove(form({ locationId: "" }), { needsBatch: false })).toEqual({ ok: false, problems: ["noPlace"] });
  });

  it("takes an existing batch", () => {
    const result = checkStockMove(form({ batch: BATCH }), { needsBatch: true });
    expect(result.ok && result.payload.batch_id).toBe(BATCH);
  });

  it("adds a new batch with its number, expiry and warranty", () => {
    expect(
      checkStockMove(form({ batch: "new", newBatchNo: " LOT  9 ", newExpiresOn: "2027-06-30", newWarranty: "6" }), { needsBatch: true }),
    ).toEqual({
      ok: true,
      payload: {
        location_id: PLACE, variant_id: SIZE, kind: "in", qty: 24, batch_id: null, reason: null, note: null,
        new_batch: { batch_no: "LOT 9", expires_on: "2027-06-30", warranty_months: 6 },
      },
    });
  });

  it("a size with dated batches needs a batch", () => {
    expect(checkStockMove(form(), { needsBatch: true })).toEqual({ ok: false, problems: ["needBatch"] });
  });

  it("checks a new batch like the Batches card does", () => {
    expect(checkStockMove(form({ batch: "new", newBatchNo: " ", newExpiresOn: "2027-02-30", newWarranty: "0" }), { needsBatch: false }))
      .toEqual({ ok: false, problems: ["badBatchNo", "badExpiry", "badWarranty"] });
  });

  it("ignores a reason on stock in", () => {
    const result = checkStockMove(form({ reason: "given" }), { needsBatch: false });
    expect(result.ok && result.payload.reason).toBeNull();
  });
});

describe("checkStockMove: quantity", () => {
  it("is a whole number from 1 to 10,00,000", () => {
    for (const bad of ["", "0", "-5", "2.5", "1000001", "ten", "1e3"]) {
      expect(checkStockMove(form({ qty: bad }), { needsBatch: false }), bad).toEqual({ ok: false, problems: ["badQty"] });
    }
    const result = checkStockMove(form({ qty: " 1000000 " }), { needsBatch: false });
    expect(result.ok && result.payload.qty).toBe(1000000);
  });

  it("needs a size", () => {
    expect(checkStockMove(form({ variantId: "" }), { needsBatch: false })).toEqual({ ok: false, problems: ["noSize"] });
  });
});

describe("checkStockMove: stock out", () => {
  const out = (over: Partial<StockMoveForm> = {}) => form({ kind: "out", batch: "none", reason: "given", ...over });

  it("sends a positive quantity, a reason and the pile it comes from", () => {
    expect(checkStockMove(out({ batch: BATCH, qty: "5" }), { needsBatch: false, onHand: 12 })).toEqual({
      ok: true,
      payload: { location_id: PLACE, variant_id: SIZE, kind: "out", qty: 5, batch_id: BATCH, reason: "given", note: null },
    });
    const none = checkStockMove(out(), { needsBatch: false, onHand: 30 });
    expect(none.ok && none.payload.batch_id).toBeNull();
  });

  it("must say which batch (or no batch) it comes from", () => {
    expect(checkStockMove(out({ batch: "" }), { needsBatch: false, onHand: 30 })).toEqual({ ok: false, problems: ["noPile"] });
    expect(checkStockMove(out({ batch: "new" }), { needsBatch: false, onHand: 30 })).toEqual({ ok: false, problems: ["noPile"] });
  });

  it("needs a reason from the list", () => {
    expect(checkStockMove(out({ reason: "" }), { needsBatch: false, onHand: 30 })).toEqual({ ok: false, problems: ["noReason"] });
    expect(checkStockMove(out({ reason: "stolen" }), { needsBatch: false, onHand: 30 })).toEqual({ ok: false, problems: ["noReason"] });
  });

  it("\"Sent to showroom\" is gone: stock goes to the showroom on a transfer (T23)", () => {
    expect(checkStockMove(out({ reason: "showroom" }), { needsBatch: false, onHand: 30 })).toEqual({ ok: false, problems: ["noReason"] });
  });

  it("\"Sold\" only at a place that doesn't sell at the counter (T23)", () => {
    const sold = checkStockMove(out({ reason: "sold" }), { needsBatch: false, onHand: 30, sellingOn: false });
    expect(sold.ok && sold.payload.reason).toBe("sold");
    expect(checkStockMove(out({ reason: "sold" }), { needsBatch: false, onHand: 30 }).ok).toBe(true);
    expect(checkStockMove(out({ reason: "sold" }), { needsBatch: false, onHand: 30, sellingOn: true }))
      .toEqual({ ok: false, problems: ["useCounter"] });
    expect(checkStockMove(out({ reason: "given" }), { needsBatch: false, onHand: 30, sellingOn: true }).ok).toBe(true);
  });

  it("\"Other\" needs a note", () => {
    expect(checkStockMove(out({ reason: "other", note: "  " }), { needsBatch: false, onHand: 30 })).toEqual({ ok: false, problems: ["needNote"] });
    const result = checkStockMove(out({ reason: "other", note: " Sample for  Ram " }), { needsBatch: false, onHand: 30 });
    expect(result.ok && result.payload.note).toBe("Sample for Ram");
  });

  it("refuses more than is on hand", () => {
    expect(checkStockMove(out({ qty: "31" }), { needsBatch: false, onHand: 30 })).toEqual({ ok: false, problems: ["notEnough"] });
    expect(checkStockMove(out({ qty: "30" }), { needsBatch: false, onHand: 30 }).ok).toBe(true);
  });

  it("a note is at most 300 characters", () => {
    expect(checkStockMove(out({ note: "x".repeat(301) }), { needsBatch: false, onHand: 30 })).toEqual({ ok: false, problems: ["badNote"] });
  });
});

describe("checkLowStock", () => {
  it("empty means the default, 10", () => {
    expect(checkLowStock("")).toBe(10);
    expect(checkLowStock("  ")).toBe(10);
  });

  it("takes whole numbers from 0 to 10,00,000", () => {
    expect(checkLowStock("0")).toBe(0);
    expect(checkLowStock(" 25 ")).toBe(25);
    expect(checkLowStock("1000000")).toBe(1000000);
  });

  it("anything else is refused (null)", () => {
    for (const bad of ["-1", "2.5", "1000001", "few"]) expect(checkLowStock(bad), bad).toBeNull();
  });
});
