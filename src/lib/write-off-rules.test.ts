import { describe, expect, it } from "vitest";
import {
  availableQty, checkDecision, checkWriteOff, lossOf, lossOne, nepalDayOf, tidyNote, writeOffOrder, type WriteOffForm,
} from "./write-off-rules";

const PLACE = "11111111-1111-4111-8111-111111111111";
const SIZE = "22222222-2222-4222-8222-222222222222";
const BATCH = "33333333-3333-4333-8333-333333333333";

const form = (over: Partial<WriteOffForm> = {}): WriteOffForm => ({
  locationId: PLACE, variantId: SIZE, pile: BATCH, qty: "3", reason: "damaged", note: "", ...over,
});

describe("checkWriteOff", () => {
  it("turns a good form into the payload", () => {
    expect(checkWriteOff(form(), { available: 10, hasPhoto: true })).toEqual({
      ok: true,
      payload: { location_id: PLACE, variant_id: SIZE, batch_id: BATCH, qty: 3, reason: "damaged", note: null },
    });
  });

  it("the pile with no batch sends batch_id null", () => {
    const r = checkWriteOff(form({ pile: "none" }), { available: 10, hasPhoto: true });
    expect(r.ok && r.payload.batch_id).toBe(null);
  });

  it("needs a photo for every reason", () => {
    for (const reason of ["damaged", "expired", "lost", "other"]) {
      const r = checkWriteOff(form({ reason, note: "x" }), { available: 10, hasPhoto: false });
      expect(r.ok ? [] : r.problems).toEqual(["noPhoto"]);
    }
  });

  it("Other needs a note; a note is tidied", () => {
    expect(checkWriteOff(form({ reason: "other", note: "   " }), { hasPhoto: true })).toEqual({ ok: false, problems: ["needNote"] });
    const r = checkWriteOff(form({ reason: "other", note: "  Rats   got in " }), { hasPhoto: true });
    expect(r.ok && r.payload.note).toBe("Rats got in");
  });

  it("refuses a long note", () => {
    expect(checkWriteOff(form({ note: "x".repeat(301) }), { hasPhoto: true })).toEqual({ ok: false, problems: ["badNote"] });
  });

  it("refuses bad quantities", () => {
    for (const qty of ["", "0", "-1", "1.5", "abc", "1000001"]) {
      expect(checkWriteOff(form({ qty }), { hasPhoto: true })).toEqual({ ok: false, problems: ["badQty"] });
    }
    expect(checkWriteOff(form({ qty: " 7 " }), { hasPhoto: true }).ok).toBe(true);
  });

  it("refuses more than is available (on hand less waiting)", () => {
    expect(checkWriteOff(form({ qty: "11" }), { available: 10, hasPhoto: true })).toEqual({ ok: false, problems: ["notEnough"] });
    expect(checkWriteOff(form({ qty: "10" }), { available: 10, hasPhoto: true }).ok).toBe(true);
  });

  it("refuses an unknown reason, place, size or pile", () => {
    const r = checkWriteOff(form({ reason: "sold", locationId: "x", variantId: "" }), { hasPhoto: true });
    expect(r.ok ? [] : r.problems).toEqual(["noPlace", "noSize", "noReason"]);
    expect(checkWriteOff(form({ pile: "" }), { hasPhoto: true })).toEqual({ ok: false, problems: ["noPile"] });
  });
});

describe("checkDecision", () => {
  it("approve needs no note; refuse needs one", () => {
    expect(checkDecision(true, "")).toEqual({ ok: true, note: null });
    expect(checkDecision(false, "  ")).toEqual({ ok: false });
    expect(checkDecision(false, " Not  broken ")).toEqual({ ok: true, note: "Not broken" });
    expect(checkDecision(true, "x".repeat(301))).toEqual({ ok: false });
  });
});

describe("tidyNote and availableQty", () => {
  it("tidies", () => {
    expect(tidyNote(" a  b ")).toBe("a b");
    expect(tidyNote("")).toBe(null);
  });
  it("never below zero", () => {
    expect(availableQty({ qty: 10, waiting: 3 })).toBe(7);
    expect(availableQty({ qty: 2, waiting: 5 })).toBe(0);
  });
});

describe("lossOf", () => {
  const costs = new Map<string, number | null>([["a", 5000], ["b", null]]);
  it("adds up approved ones at cost; counts sizes with no cost", () => {
    expect(
      lossOf(
        [
          { variantId: "a", qty: 3, status: "approved" },
          { variantId: "a", qty: 9, status: "pending" },
          { variantId: "a", qty: 9, status: "refused" },
          { variantId: "b", qty: 1, status: "approved" },
          { variantId: "c", qty: 1, status: "approved" },
        ],
        costs,
      ),
    ).toEqual({ total: 15000, noCost: 2 });
  });
  it("one at a time", () => {
    expect(lossOne({ variantId: "a", qty: 2, status: "approved" }, costs)).toBe(10000);
    expect(lossOne({ variantId: "a", qty: 2, status: "pending" }, costs)).toBe(null);
    expect(lossOne({ variantId: "b", qty: 2, status: "approved" }, costs)).toBe(null);
  });
});

describe("writeOffOrder", () => {
  it("waiting first, then newest", () => {
    const rows = [
      { status: "approved" as const, requestedAt: "2026-12-10T05:00:00Z", code: "WO0003" },
      { status: "pending" as const, requestedAt: "2026-12-01T05:00:00Z", code: "WO0001" },
      { status: "refused" as const, requestedAt: "2026-12-11T05:00:00Z", code: "WO0004" },
      { status: "pending" as const, requestedAt: "2026-12-09T05:00:00Z", code: "WO0002" },
    ];
    expect([...rows].sort(writeOffOrder).map((r) => r.code)).toEqual(["WO0002", "WO0001", "WO0004", "WO0003"]);
  });
});

describe("nepalDayOf", () => {
  it("is Nepal's day, 5:45 ahead of UTC", () => {
    expect(nepalDayOf("2026-12-10T18:14:59Z")).toBe("2026-12-10");
    expect(nepalDayOf("2026-12-10T18:15:00Z")).toBe("2026-12-11");
  });
});
