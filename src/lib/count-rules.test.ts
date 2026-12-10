import { describe, expect, it } from "vitest";
import {
  batchChoices, checkCountDecision, countOrder, countTotals, countValue, diffText, diffValue, matchCountCode, parseCount,
  pileKey, reviewOrder, savedLine, screenLines, searchCountItems, sizeMatch, type CountItem, type CountOp, type ScreenLine,
} from "./count-rules";

const item = (over: Partial<CountItem> = {}): CountItem => ({
  variantId: "s1", variantCode: "P0001-1", barcode: null, size: "500ml", unit: "bottle",
  productId: "p1", productCode: "P0001", productName: "Harpic", photoUrl: null,
  batches: [], looseOk: true, ...over,
});

const harpic = item();
const dated = item({
  variantId: "s2", variantCode: "P0001-2", barcode: "8901030865278", size: "1L",
  batches: [
    { id: "b1", code: "P0001-2-B1", batchNo: "L1", expiresOn: "2027-01-31" },
    { id: "b2", code: "P0001-2-B2", batchNo: "L2", expiresOn: "2027-06-30" },
  ],
  looseOk: false,
});
const oneBatch = item({
  variantId: "s3", variantCode: "P0002-1", productId: "p2", productCode: "P0002", productName: "Lizol", size: null,
  batches: [{ id: "b3", code: "P0002-1-B1", batchNo: "Z9", expiresOn: "2027-03-01" }], looseOk: false,
});
const looseAndBatch = item({
  variantId: "s4", variantCode: "P0003-1", productId: "p3", productCode: "P0003", productName: "Vim",
  batches: [{ id: "b4", code: "P0003-1-B1", batchNo: "V1", expiresOn: null }], looseOk: true,
});
const items = [harpic, dated, oneBatch, looseAndBatch];

describe("matchCountCode", () => {
  it("a batch label counts that batch", () => {
    expect(matchCountCode(items, "P0001-2-B2")).toEqual({ kind: "pile", item: dated, batchId: "b2" });
  });

  it("lower case and spaces, as some scanners send", () => {
    expect(matchCountCode(items, "  p0001-2-b1 ")).toEqual({ kind: "pile", item: dated, batchId: "b1" });
  });

  it("a size with no batches is one pile", () => {
    expect(matchCountCode(items, "P0001-1")).toEqual({ kind: "pile", item: harpic, batchId: null });
  });

  it("a size code on a size with batches asks which batch", () => {
    expect(matchCountCode(items, "P0001-2")).toEqual({ kind: "pickBatch", item: dated });
  });

  it("the maker's barcode, and its UPC twin, find the size", () => {
    expect(matchCountCode(items, "8901030865278")).toEqual({ kind: "pickBatch", item: dated });
    const upc = item({ variantId: "s9", barcode: "012345678905" });
    expect(matchCountCode([upc], "0012345678905")).toEqual({ kind: "pile", item: upc, batchId: null });
  });

  it("one batch and no loose stock: no need to ask", () => {
    expect(matchCountCode(items, "P0002-1")).toEqual({ kind: "pile", item: oneBatch, batchId: "b3" });
  });

  it("a product code with one size counts it; with several asks which size", () => {
    expect(matchCountCode(items, "P0002")).toEqual({ kind: "pile", item: oneBatch, batchId: "b3" });
    expect(matchCountCode(items, "P0001")).toEqual({ kind: "pickSize", items: [harpic, dated] });
  });

  it("unknown or empty: null", () => {
    expect(matchCountCode(items, "S0001")).toBe(null);
    expect(matchCountCode(items, "   ")).toBe(null);
  });
});

describe("batchChoices and sizeMatch", () => {
  it("batches first, then no batch where allowed", () => {
    expect(batchChoices(dated)).toEqual(["b1", "b2"]);
    expect(batchChoices(looseAndBatch)).toEqual(["b4", null]);
    expect(batchChoices(harpic)).toEqual([null]);
  });

  it("loose stock beside a batch asks", () => {
    expect(sizeMatch(looseAndBatch)).toEqual({ kind: "pickBatch", item: looseAndBatch });
  });

  it("nothing allowed at all still counts the size (the database will say which batch)", () => {
    const none = item({ looseOk: false });
    expect(sizeMatch(none)).toEqual({ kind: "pile", item: none, batchId: null });
  });
});

describe("searchCountItems", () => {
  it("by name, size, code or batch number", () => {
    expect(searchCountItems(items, "harpic 1l").map((i) => i.variantId)).toEqual(["s2"]);
    expect(searchCountItems(items, "lizol").map((i) => i.variantId)).toEqual(["s3"]);
    expect(searchCountItems(items, "p0003").map((i) => i.variantId)).toEqual(["s4"]);
    expect(searchCountItems(items, "v1").map((i) => i.variantId)).toEqual(["s4"]);
  });

  it("nothing typed: nothing listed; at most max", () => {
    expect(searchCountItems(items, " ")).toEqual([]);
    expect(searchCountItems(items, "p", 2)).toHaveLength(2);
  });
});

describe("parseCount", () => {
  it("whole numbers from 0 to a million", () => {
    expect(parseCount("0")).toBe(0);
    expect(parseCount(" 24 ")).toBe(24);
    expect(parseCount("1,000")).toBe(1000);
    expect(parseCount("1000000")).toBe(1_000_000);
  });

  it("anything else won't do", () => {
    for (const bad of ["", "-1", "1.5", "abc", "1000001", "12345678", "1e3"]) expect(parseCount(bad)).toBe(null);
  });
});

describe("screenLines", () => {
  const saved: ScreenLine[] = [
    { id: "l1", variantId: "s1", batchId: null, counted: 5, countedByName: "Sita", countedAt: "2026-12-10T05:00:00Z" },
    { id: "l2", variantId: "s2", batchId: "b1", counted: 2, countedByName: "Ram", countedAt: "2026-12-10T05:01:00Z" },
  ];
  const now = "2026-12-10T05:05:00Z";

  it("with nothing on its way: the saved lines, newest first", () => {
    expect(screenLines(saved, [], "Me", now).map((l) => l.id)).toEqual(["l2", "l1"]);
  });

  it("scans on their way add up on top; a typed number replaces; a new pile is a new line", () => {
    const ops: CountOp[] = [
      { seq: 1, variantId: "s1", batchId: null, add: 1 },
      { seq: 2, variantId: "s1", batchId: null, add: 1 },
      { seq: 3, variantId: "s2", batchId: "b1", set: 12 },
      { seq: 4, variantId: "s2", batchId: "b2", add: 1 },
    ];
    const shown = screenLines(saved, ops, "Me", now);
    const by = new Map(shown.map((l) => [pileKey(l.variantId, l.batchId), l]));
    expect(by.get("s1|none")).toMatchObject({ id: "l1", counted: 7, countedByName: "Me", countedAt: now });
    expect(by.get("s2|b1")?.counted).toBe(12);
    expect(by.get("s2|b2")).toMatchObject({ id: null, counted: 1 });
    expect(shown).toHaveLength(3);
  });

  it("the database's answer replaces that line only", () => {
    const next = savedLine(saved, { id: "l1", variantId: "s1", batchId: null, counted: 9, countedByName: "Me", countedAt: now });
    expect(next.find((l) => l.id === "l1")?.counted).toBe(9);
    expect(next.find((l) => l.id === "l2")?.counted).toBe(2);
  });
});

describe("the review", () => {
  const lines = [
    { variantId: "s1", counted: 18, system: 20, difference: -2, countedAt: "a" },
    { variantId: "s2", counted: 12, system: 10, difference: 2, countedAt: "b" },
    { variantId: "s3", counted: 5, system: 5, difference: 0, countedAt: "c" },
    { variantId: "s4", counted: 0, system: 3, difference: -3, countedAt: "d" },
  ];

  it("adds up counted, matching, differing, extra and missing", () => {
    expect(countTotals(lines)).toEqual({ lines: 4, pieces: 35, matching: 1, differing: 3, extra: 2, missing: 5 });
  });

  it("Prem Sir's value at cost, with sizes that have no cost left out and counted", () => {
    const costs = new Map<string, number | null>([["s1", 5000], ["s2", 12000], ["s3", 100], ["s4", null]]);
    expect(countValue(lines, costs)).toEqual({ extra: 24000, missing: 10000, net: 14000, noCost: 1 });
    expect(diffValue(lines[0], costs)).toBe(-10000);
    expect(diffValue(lines[3], costs)).toBe(null);
  });

  it("differences first, biggest first", () => {
    expect([...lines].sort(reviewOrder).map((l) => l.variantId)).toEqual(["s4", "s2", "s1", "s3"]);
  });

  it("writes differences with a sign", () => {
    expect(diffText(2)).toBe("+2");
    expect(diffText(-1500)).toBe("−1,500");
    expect(diffText(0)).toBe("0");
  });
});

describe("countOrder and checkCountDecision", () => {
  it("open and waiting first, then newest started", () => {
    const rows = [
      { status: "approved" as const, startedAt: "2026-12-10T09:00:00Z", code: "SC0003" },
      { status: "open" as const, startedAt: "2026-12-09T09:00:00Z", code: "SC0001" },
      { status: "waiting" as const, startedAt: "2026-12-10T08:00:00Z", code: "SC0002" },
    ];
    expect([...rows].sort(countOrder).map((r) => r.code)).toEqual(["SC0002", "SC0001", "SC0003"]);
  });

  it("refuse needs a note, tidied", () => {
    expect(checkCountDecision(true, "")).toEqual({ ok: true, note: null });
    expect(checkCountDecision(false, "  ")).toEqual({ ok: false });
    expect(checkCountDecision(false, " Shelf  B ")).toEqual({ ok: true, note: "Shelf B" });
    expect(checkCountDecision(false, "x".repeat(301))).toEqual({ ok: false });
  });
});
