import { describe, expect, it } from "vitest";
import { checkBatch, checkWarnDays } from "./batch";

const SIZE = "6f1c2b9e-3d4a-4b5c-8d9e-0a1b2c3d4e5f";
const form = (over: Partial<Parameters<typeof checkBatch>[0]> = {}) => ({
  variantId: SIZE, batchNo: "LOT 42", expiresOn: "2027-06-30", warrantyMonths: "", ...over,
});

describe("checkBatch", () => {
  it("turns a good form into what the database takes", () => {
    expect(checkBatch(form({ warrantyMonths: "12" }))).toEqual({
      ok: true,
      payload: { variant_id: SIZE, batch_no: "LOT 42", expires_on: "2027-06-30", warranty_months: 12 },
    });
  });

  it("tidies the batch number and leaves empty dates and warranty out", () => {
    expect(checkBatch(form({ batchNo: "  b-7   x ", expiresOn: " ", warrantyMonths: "" }))).toEqual({
      ok: true,
      payload: { variant_id: SIZE, batch_no: "b-7 x", expires_on: null, warranty_months: null },
    });
  });

  it("needs a size and a batch number", () => {
    expect(checkBatch(form({ variantId: "", batchNo: "  " }))).toEqual({ ok: false, problems: ["noSize", "badBatchNo"] });
    expect(checkBatch(form({ variantId: "not-a-uuid" }))).toEqual({ ok: false, problems: ["noSize"] });
  });

  it("refuses a batch number over 40 characters", () => {
    expect(checkBatch(form({ batchNo: "x".repeat(41) }))).toEqual({ ok: false, problems: ["badBatchNo"] });
    expect(checkBatch(form({ batchNo: "x".repeat(40) })).ok).toBe(true);
  });

  it("refuses a date that doesn't exist", () => {
    expect(checkBatch(form({ expiresOn: "2027-02-30" }))).toEqual({ ok: false, problems: ["badExpiry"] });
  });

  it("warranty is whole months, 1 to 240", () => {
    for (const bad of ["0", "241", "1.5", "-3", "abc"]) {
      expect(checkBatch(form({ warrantyMonths: bad })), bad).toEqual({ ok: false, problems: ["badWarranty"] });
    }
    expect(checkBatch(form({ warrantyMonths: "240" })).ok).toBe(true);
  });
});

describe("checkWarnDays", () => {
  it("empty means the default, 30", () => {
    expect(checkWarnDays("")).toBe(30);
    expect(checkWarnDays("  ")).toBe(30);
  });

  it("takes whole days from 1 to 365", () => {
    expect(checkWarnDays("1")).toBe(1);
    expect(checkWarnDays(" 90 ")).toBe(90);
    expect(checkWarnDays("365")).toBe(365);
  });

  it("anything else is refused (null)", () => {
    for (const bad of ["0", "366", "7.5", "-1", "ten"]) expect(checkWarnDays(bad), bad).toBeNull();
  });
});
