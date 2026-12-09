import { describe, expect, it } from "vitest";
import { checkTransfer, isEmptyTransferRow, type TransferForm, type TransferRowForm } from "./transfer";

const WAREHOUSE = "11111111-1111-4111-8111-111111111111";
const SHOWROOM = "22222222-2222-4222-8222-222222222222";
const HARPIC = "33333333-3333-4333-8333-333333333333";
const SOAP = "44444444-4444-4444-8444-444444444444";
const LOT = "55555555-5555-4555-8555-555555555555";

const row = (over: Partial<TransferRowForm> = {}): TransferRowForm => ({ variantId: HARPIC, pile: LOT, qty: "12", ...over });
const form = (over: Partial<TransferForm> = {}): TransferForm => ({
  fromId: WAREHOUSE, toId: SHOWROOM, note: "", items: [row()], ...over,
});
// What each pile holds at the "from" place: `${size}:${batch or ""}`.
const have = new Map([[`${HARPIC}:${LOT}`, 30], [`${SOAP}:`, 5]]);

describe("checkTransfer", () => {
  it("turns a good slip into what transfer_stock() takes", () => {
    expect(checkTransfer(form({ note: "  For  Dashain " , items: [row(), row({ variantId: SOAP, pile: "none", qty: " 5 " })] }), have)).toEqual({
      ok: true,
      payload: {
        from_location_id: WAREHOUSE, to_location_id: SHOWROOM, note: "For Dashain",
        items: [
          { variant_id: HARPIC, batch_id: LOT, qty: 12 },
          { variant_id: SOAP, batch_id: null, qty: 5 },
        ],
      },
    });
  });

  it("needs two different places", () => {
    expect(checkTransfer(form({ fromId: "" }), have)).toMatchObject({ ok: false, problems: ["noFrom"] });
    expect(checkTransfer(form({ toId: "" }), have)).toMatchObject({ ok: false, problems: ["noTo"] });
    expect(checkTransfer(form({ toId: WAREHOUSE }), have)).toMatchObject({ ok: false, problems: ["samePlace"] });
  });

  it("needs at least one item; empty rows are left out", () => {
    expect(checkTransfer(form({ items: [] }), have)).toMatchObject({ ok: false, problems: ["noItems"] });
    expect(checkTransfer(form({ items: [row({ variantId: "", pile: "", qty: "" })] }), have)).toMatchObject({ ok: false, problems: ["noItems"] });
    const result = checkTransfer(form({ items: [row({ variantId: "", pile: "", qty: " " }), row()] }), have);
    expect(result.ok && result.payload.items).toHaveLength(1);
  });

  it("at most 100 items", () => {
    const many = Array.from({ length: 101 }, () => row({ qty: "1" }));
    expect(checkTransfer(form({ items: many }), new Map([[`${HARPIC}:${LOT}`, 1000]]))).toMatchObject({ ok: false, problems: ["tooMany"] });
  });

  it("each item needs a size, a pile and a whole number", () => {
    const result = checkTransfer(form({ items: [row({ variantId: "x" }), row({ pile: "" }), row({ qty: "2.5" }), row({ qty: "0" })] }), have);
    expect(result).toEqual({ ok: false, problems: [], itemProblems: [["noSize"], ["noPile"], ["badQty"], ["badQty"]] });
  });

  it("can't send more than the pile holds, adding up rows of the same pile", () => {
    expect(checkTransfer(form({ items: [row({ qty: "31" })] }), have)).toEqual({ ok: false, problems: [], itemProblems: [["notEnough"]] });
    expect(checkTransfer(form({ items: [row({ qty: "20" }), row({ qty: "11" })] }), have))
      .toEqual({ ok: false, problems: [], itemProblems: [["notEnough"], ["notEnough"]] });
    expect(checkTransfer(form({ items: [row({ qty: "20" }), row({ qty: "10" })] }), have).ok).toBe(true);
    expect(checkTransfer(form({ items: [row({ variantId: SOAP, pile: "none", qty: "6" })] }), have))
      .toEqual({ ok: false, problems: [], itemProblems: [["notEnough"]] });
  });

  it("a note is at most 300 characters", () => {
    expect(checkTransfer(form({ note: "x".repeat(301) }), have)).toMatchObject({ ok: false, problems: ["badNote"] });
  });
});

describe("isEmptyTransferRow", () => {
  it("is a row with nothing chosen or typed", () => {
    expect(isEmptyTransferRow({ variantId: "", pile: "", qty: "  " })).toBe(true);
    expect(isEmptyTransferRow(row())).toBe(false);
    expect(isEmptyTransferRow({ variantId: "", pile: "", qty: "3" })).toBe(false);
  });
});
