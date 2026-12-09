import { describe, expect, it } from "vitest";
import {
  addScan,
  billTotals,
  checkCustomer,
  checkPayments,
  codeTwins,
  discountFromPct,
  lineTotal,
  matchCode,
  pickBatches,
  quickCash,
  setLineQty,
  usableQty,
  vatInside,
  type CounterItem,
  type BillLine,
} from "./sale-rules";

// Harpic, as Prem Sir described it (2026-12-08): 1 for Rs 150, 2 for Rs 280, 3 for Rs 400.
const HARPIC: CounterItem = {
  variantId: "v-harpic",
  variantCode: "P0001-1",
  barcode: "8901234567890",
  size: "500ml",
  unit: "bottle",
  productId: "p-harpic",
  productCode: "P0001",
  productName: "Harpic",
  photoUrl: null,
  price: 15000,
  mrp: 16000,
  qtyPrices: [{ qty: 2, price: 28000 }, { qty: 3, price: 40000 }],
  warnDays: 30,
  looseQty: 0,
  batches: [
    { id: "b2", code: "P0001-1-B2", batchNo: "L2", expiresOn: "2027-03-01", qty: 4, seq: 2 },
    { id: "b1", code: "P0001-1-B1", batchNo: "L1", expiresOn: "2027-01-15", qty: 3, seq: 1 },
    { id: "b0", code: "P0001-1-B3", batchNo: "OLD", expiresOn: "2026-12-01", qty: 5, seq: 3 },
  ],
};
const SOAP: CounterItem = {
  ...HARPIC,
  variantId: "v-soap",
  variantCode: "P0002-1",
  barcode: "012345678905",
  productId: "p-soap",
  productCode: "P0002",
  productName: "Soap",
  size: null,
  price: 5000,
  mrp: null,
  qtyPrices: [],
  looseQty: 10,
  batches: [],
};
const TODAY = "2026-12-09";

describe("vatInside", () => {
  it("is the 13% already inside a price: Rs 150 → Rs 17.26", () => {
    expect(vatInside(15000)).toBe(1726);
  });
  it("rounds to the paisa, half up", () => {
    expect(vatInside(113)).toBe(13);
    expect(vatInside(68000)).toBe(7823); // 680 × 13/113 = 78.230…
    expect(vatInside(0)).toBe(0);
  });
});

describe("lineTotal", () => {
  it("uses the quantity prices: 5 Harpic = Rs 680", () => {
    expect(lineTotal(HARPIC, 5)).toEqual({ total: 68000, parts: [{ qty: 3, count: 1, price: 40000 }, { qty: 2, count: 1, price: 28000 }] });
  });
  it("a typed price is that price for each piece", () => {
    expect(lineTotal(HARPIC, 3, 12000)).toEqual({ total: 36000, parts: [{ qty: 1, count: 3, price: 12000 }] });
  });
  it("0 pieces cost nothing", () => {
    expect(lineTotal(SOAP, 0).total).toBe(0);
  });
});

describe("billTotals", () => {
  it("adds lines, takes the discount off, VAT inside only when charged", () => {
    expect(billTotals([68000, 5000], 3000, false)).toEqual({ subtotal: 73000, discount: 3000, total: 70000, vat: 0 });
    expect(billTotals([15000], 0, true)).toEqual({ subtotal: 15000, discount: 0, total: 15000, vat: 1726 });
  });
  it("a discount can't be more than the subtotal", () => {
    expect(billTotals([15000], 20000, false).discount).toBe(15000);
    expect(billTotals([15000], 20000, false).total).toBe(0);
  });
});

describe("checkPayments", () => {
  it("cash Rs 1,000 for a Rs 680 bill gives Rs 320 change", () => {
    expect(checkPayments(68000, [{ method: "cash", amount: 68000 }], 100000)).toEqual({ ok: true, cashPart: 68000, change: 32000 });
  });
  it("says how much cash is still short", () => {
    expect(checkPayments(68000, [{ method: "cash", amount: 68000 }], 50000)).toEqual({ ok: false, reason: "short", short: 18000 });
  });
  it("cash received not typed: the cash part exactly, no change", () => {
    expect(checkPayments(68000, [{ method: "cash", amount: 68000 }], null)).toEqual({ ok: true, cashPart: 68000, change: 0 });
  });
  it("eSewa alone: no cash, no change", () => {
    expect(checkPayments(68000, [{ method: "esewa", amount: 68000 }], null)).toEqual({ ok: true, cashPart: 0, change: 0 });
  });
  it("mixed: the parts must add up to the total", () => {
    expect(checkPayments(68000, [{ method: "cash", amount: 30000 }, { method: "khalti", amount: 38000 }], 50000))
      .toEqual({ ok: true, cashPart: 30000, change: 20000 });
    expect(checkPayments(68000, [{ method: "cash", amount: 30000 }, { method: "khalti", amount: 30000 }], null))
      .toEqual({ ok: false, reason: "notTotal", short: 8000 });
    expect(checkPayments(68000, [{ method: "cash", amount: 40000 }, { method: "bank", amount: 40000 }], null))
      .toEqual({ ok: false, reason: "notTotal", short: -12000 });
  });
  it("refuses a method twice, a zero part, or cash received with no cash part", () => {
    expect(checkPayments(1000, [{ method: "cash", amount: 500 }, { method: "cash", amount: 500 }], null)).toMatchObject({ ok: false, reason: "badPayment" });
    expect(checkPayments(1000, [{ method: "cash", amount: 1000 }, { method: "bank", amount: 0 }], null)).toMatchObject({ ok: false, reason: "badPayment" });
    expect(checkPayments(1000, [{ method: "bank", amount: 1000 }], 2000)).toMatchObject({ ok: false, reason: "badPayment" });
  });
  it("a free bill (total 0) needs no payment", () => {
    expect(checkPayments(0, [], null)).toEqual({ ok: true, cashPart: 0, change: 0 });
  });
});

describe("pickBatches (first-expiring first, the same as save_sale())", () => {
  it("takes the earliest good batch first and skips expired ones", () => {
    expect(pickBatches(HARPIC, 2, [], false, TODAY)).toEqual({ ok: true, picks: [{ batchId: "b1", qty: 2 }] });
  });
  it("splits across batches when one runs out", () => {
    expect(pickBatches(HARPIC, 5, [], false, TODAY)).toEqual({ ok: true, picks: [{ batchId: "b1", qty: 3 }, { batchId: "b2", qty: 2 }] });
  });
  it("too many: says how many good ones there are", () => {
    expect(pickBatches(HARPIC, 8, [], false, TODAY)).toEqual({ ok: false, reason: "notEnough", usable: 7 });
  });
  it("a scanned batch is sold first, then the rest first-expiring first", () => {
    expect(pickBatches(HARPIC, 4, [{ batchId: "b2", qty: 2 }], false, TODAY))
      .toEqual({ ok: true, picks: [{ batchId: "b2", qty: 2 }, { batchId: "b1", qty: 2 }] });
  });
  it("a scanned expired batch needs the allowance", () => {
    expect(pickBatches(HARPIC, 1, [{ batchId: "b0", qty: 1 }], false, TODAY)).toEqual({ ok: false, reason: "expired" });
    expect(pickBatches(HARPIC, 1, [{ batchId: "b0", qty: 1 }], true, TODAY)).toEqual({ ok: true, picks: [{ batchId: "b0", qty: 1 }] });
  });
  it("allowed expired: the expired batch goes first", () => {
    expect(pickBatches(HARPIC, 6, [], true, TODAY)).toEqual({ ok: true, picks: [{ batchId: "b0", qty: 5 }, { batchId: "b1", qty: 1 }] });
  });
  it("only expired stock left: says so", () => {
    const old = { ...HARPIC, batches: [HARPIC.batches[2]] };
    expect(pickBatches(old, 1, [], false, TODAY)).toEqual({ ok: false, reason: "expired" });
  });
  it("usable through its expiry date", () => {
    expect(pickBatches(HARPIC, 1, [], false, "2027-01-15")).toEqual({ ok: true, picks: [{ batchId: "b1", qty: 1 }] });
  });
  it("stock with no batch is the pile with batch null, used last", () => {
    expect(pickBatches(SOAP, 3, [], false, TODAY)).toEqual({ ok: true, picks: [{ batchId: null, qty: 3 }] });
    const mixed = { ...SOAP, looseQty: 2, batches: [{ id: "u1", code: "P0002-1-B1", batchNo: "U", expiresOn: null, qty: 1, seq: 1 }] };
    expect(pickBatches(mixed, 3, [], false, TODAY)).toEqual({ ok: true, picks: [{ batchId: "u1", qty: 1 }, { batchId: null, qty: 2 }] });
  });
  it("undated batches come after dated ones, oldest batch number first", () => {
    const item = {
      ...SOAP, looseQty: 0,
      batches: [
        { id: "u2", code: "x", batchNo: "U2", expiresOn: null, qty: 1, seq: 10 },
        { id: "u1", code: "y", batchNo: "U1", expiresOn: null, qty: 1, seq: 2 },
        { id: "d1", code: "z", batchNo: "D", expiresOn: "2030-01-01", qty: 1, seq: 11 },
      ],
    };
    expect(pickBatches(item, 3, [], false, TODAY)).toEqual({ ok: true, picks: [{ batchId: "d1", qty: 1 }, { batchId: "u1", qty: 1 }, { batchId: "u2", qty: 1 }] });
  });
  it("usableQty counts good stock, or all of it when expired is allowed", () => {
    expect(usableQty(HARPIC, false, TODAY)).toBe(7);
    expect(usableQty(HARPIC, true, TODAY)).toBe(12);
  });
});

describe("matching a scanned code in the browser", () => {
  const items = [HARPIC, SOAP];
  it("size code, batch code, product code with one size", () => {
    expect(matchCode(items, "P0001-1")).toEqual({ item: HARPIC, batchId: null });
    expect(matchCode(items, "p0001-1-b2")).toEqual({ item: HARPIC, batchId: "b2" });
    expect(matchCode(items, "P0002")).toEqual({ item: SOAP, batchId: null });
  });
  it("maker's barcode and its UPC-A / EAN-13 twin", () => {
    expect(matchCode(items, "8901234567890")).toEqual({ item: HARPIC, batchId: null });
    expect(matchCode(items, "0012345678905")).toEqual({ item: SOAP, batchId: null });
    expect(codeTwins("012345678905")).toEqual(["012345678905", "0012345678905"]);
    expect(codeTwins("0012345678905")).toEqual(["0012345678905", "012345678905"]);
  });
  it("a product code with several sizes, or anything unknown: no match", () => {
    const two = [HARPIC, { ...HARPIC, variantId: "v2", variantCode: "P0001-2", barcode: null, batches: [] }];
    expect(matchCode(two, "P0001")).toBeNull();
    expect(matchCode(items, "P9999-1")).toBeNull();
  });
});

describe("the bill's lines", () => {
  it("a scan adds a line, a second scan adds 1 to it", () => {
    let lines: BillLine[] = [];
    lines = addScan(lines, HARPIC.variantId, null);
    lines = addScan(lines, SOAP.variantId, null);
    lines = addScan(lines, HARPIC.variantId, null);
    expect(lines.map((l) => [l.variantId, l.qty])).toEqual([["v-harpic", 2], ["v-soap", 1]]);
  });
  it("a batch label adds to the line and remembers the batch", () => {
    let lines = addScan([], HARPIC.variantId, "b2");
    lines = addScan(lines, HARPIC.variantId, "b2");
    lines = addScan(lines, HARPIC.variantId, null);
    expect(lines).toEqual([{ variantId: "v-harpic", qty: 3, pinned: [{ batchId: "b2", qty: 2 }], typedPrice: null, expiredReason: null }]);
  });
  it("lowering the quantity drops remembered batches from the last one", () => {
    let lines = addScan([], HARPIC.variantId, "b1");
    lines = addScan(lines, HARPIC.variantId, "b2");
    lines = addScan(lines, HARPIC.variantId, "b2");
    expect(setLineQty(lines, HARPIC.variantId, 2)[0].pinned).toEqual([{ batchId: "b1", qty: 1 }, { batchId: "b2", qty: 1 }]);
    expect(setLineQty(lines, HARPIC.variantId, 1)[0].pinned).toEqual([{ batchId: "b1", qty: 1 }]);
    expect(setLineQty(lines, HARPIC.variantId, 0)).toEqual([]);
  });
});

describe("checkCustomer", () => {
  it("both empty is a walk-in", () => {
    expect(checkCustomer("  ", "")).toEqual({ ok: true, name: null, phone: null });
  });
  it("tidies the name and the phone", () => {
    expect(checkCustomer("  Ram   Bahadur ", " 98-4100 0000 ")).toEqual({ ok: true, name: "Ram Bahadur", phone: "98-4100 0000" });
  });
  it("refuses a phone that isn't one, or a name that's too long", () => {
    expect(checkCustomer("", "abc")).toEqual({ ok: false, field: "phone" });
    expect(checkCustomer("", "12")).toEqual({ ok: false, field: "phone" });
    expect(checkCustomer("x".repeat(81), "")).toEqual({ ok: false, field: "name" });
  });
});

describe("quickCash", () => {
  it("offers the next Rs 100, Rs 500 and Rs 1,000, without repeats", () => {
    expect(quickCash(68000)).toEqual([70000, 100000]);
    expect(quickCash(15000)).toEqual([20000, 50000, 100000]);
    expect(quickCash(100000)).toEqual([]);
  });
});

describe("discountFromPct", () => {
  it("is a percent of the subtotal, to the paisa", () => {
    expect(discountFromPct(68000, "10")).toBe(6800);
    expect(discountFromPct(68000, "12.5%")).toBe(8500);
    expect(discountFromPct(15050, "3.33")).toBe(501); // 501.165 → 501
    expect(discountFromPct(68000, "100")).toBe(68000);
    expect(discountFromPct(68000, "")).toBe(0);
  });
  it("refuses more than 100%, or anything that isn't a percent", () => {
    expect(discountFromPct(68000, "101")).toBeNull();
    expect(discountFromPct(68000, "abc")).toBeNull();
    expect(discountFromPct(68000, "-5")).toBeNull();
    expect(discountFromPct(68000, "1.234")).toBeNull();
  });
});
