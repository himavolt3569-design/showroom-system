import { describe, expect, it } from "vitest";
import { billMoney, billState, checkCredit, checkPct, paysBills, pickBills, shopPrice } from "./shop-bill-rules";

describe("shopPrice", () => {
  it("the typed price wins, then the shop's percentage, then the normal one", () => {
    expect(shopPrice(20000, 15500, 28, 25)).toEqual({ price: 15500, from: "typed" });
    expect(shopPrice(20000, null, 28, 25)).toEqual({ price: 14400, from: "shop" });
    expect(shopPrice(20000, null, null, 25)).toEqual({ price: 15000, from: "normal" });
  });

  it("keeps the paisa, and 0% is a real percentage", () => {
    expect(shopPrice(19900, null, null, 25)?.price).toBe(14925);
    expect(shopPrice(20000, null, 0, 25)).toEqual({ price: 20000, from: "shop" });
  });

  it("no MRP needs a typed price", () => {
    expect(shopPrice(null, null, 28, 25)).toBeNull();
    expect(shopPrice(null, 9000, null, 25)).toEqual({ price: 9000, from: "typed" });
  });

  it("half a paisa goes up, as in the database", () => {
    expect(shopPrice(4950, null, null, 25)?.price).toBe(3713); // 3712.5
    expect(shopPrice(10000, null, 28.35, 25)?.price).toBe(7165);
  });
});

describe("checkPct (T34)", () => {
  it("takes 0 up to under 100, with at most 2 decimals", () => {
    expect(checkPct("27.5")).toBe(27.5);
    expect(checkPct(" 28 ")).toBe(28);
    expect(checkPct("0")).toBe(0);
    expect(checkPct("99.99")).toBe(99.99);
  });

  it("refuses 100 and more, below 0, 3 decimals and empty", () => {
    for (const bad of ["100", "-1", "25.555", "", "abc", "1e1"]) expect(checkPct(bad)).toBeNull();
  });
});

describe("checkCredit (T34)", () => {
  it("turns a limit in rupees and days into paisa and a whole number", () => {
    expect(checkCredit("20,000", "30")).toEqual({ limit: 2000000, days: 30 });
    expect(checkCredit("Rs 500.50", " 365 ")).toEqual({ limit: 50050, days: 365 });
  });

  it("refuses an empty or 0 limit, and days outside 1 to 365", () => {
    for (const [limit, days] of [["0", "30"], ["", "30"], ["20000", "0"], ["20000", "366"], ["20000", ""], ["20000", "2.5"], ["abc", "30"]]) {
      expect(checkCredit(limit, days)).toBeNull();
    }
  });
});

describe("billMoney", () => {
  const money = { owes: 750000, late: 300000, account: 0 };
  const credit = { on: true, limit: 2000000 };
  it("what isn't paid is baki, and adds to what the shop owes", () => {
    expect(billMoney(445000, 145000, money, credit)).toEqual({ fromAccount: 0, left: 445000, baki: 300000, owesAfter: 1050000, block: null });
  });
  it("stops at the limit, not before it", () => {
    expect(billMoney(1250000, 0, money, credit).block).toBeNull();
    expect(billMoney(1332000, 0, money, credit).block).toEqual({ reason: "overLimit", by: 82000 });
  });
  it("a bill paid in full is always allowed", () => {
    expect(billMoney(445000, 445000, { ...money, owes: 9000000 }, credit).block).toBeNull();
    expect(billMoney(445000, 445000, money, { on: false, limit: null }).block).toBeNull();
    expect(billMoney(445000, 0, money, { on: false, limit: null }).block).toEqual({ reason: "noCredit", by: 445000 });
  });
  it("money on the account is used first", () => {
    const ours = { owes: 0, late: 0, account: 200000 };
    expect(billMoney(420000, 220000, ours, credit)).toMatchObject({ fromAccount: 200000, left: 220000, baki: 0 });
    expect(billMoney(420000, 220001, ours, credit).block).toEqual({ reason: "overpaid", by: 1 });
    // More on the account than the bill: nothing is left to pay.
    expect(billMoney(100000, 0, ours, credit)).toMatchObject({ fromAccount: 100000, left: 0, baki: 0, block: null });
  });
});

describe("paysBills (T37)", () => {
  const bills = [{ code: "S0018", stillOwed: 300000 }, { code: "S0027", stillOwed: 450000 }];
  it("pays the oldest bill first, then the next", () => {
    expect(paysBills(500000, bills)).toEqual([{ code: "S0018", pays: 300000, left: 0 }, { code: "S0027", pays: 200000, left: 250000 }]);
  });
  it("lists only the bills it reaches", () => {
    expect(paysBills(300000, bills)).toEqual([{ code: "S0018", pays: 300000, left: 0 }]);
    expect(paysBills(0, bills)).toEqual([]);
  });
  it("skips bills already paid", () => {
    expect(paysBills(100000, [{ code: "S0009", stillOwed: 0 }, ...bills])).toEqual([{ code: "S0018", pays: 100000, left: 200000 }]);
  });
});

describe("billState (T37)", () => {
  const bill = { total: 500000, stillOwed: 0, lateDays: 0, cancelled: false };
  it("paid, part, baki", () => {
    expect(billState(bill)).toBe("paid");
    expect(billState({ ...bill, stillOwed: 200000 })).toBe("part");
    expect(billState({ ...bill, stillOwed: 500000 })).toBe("baki");
  });
  it("late beats part and baki; cancelled beats all", () => {
    expect(billState({ ...bill, stillOwed: 200000, lateDays: 3 })).toBe("late");
    expect(billState({ ...bill, stillOwed: 500000, lateDays: 1 })).toBe("late");
    expect(billState({ ...bill, stillOwed: 500000, lateDays: 4, cancelled: true })).toBe("cancelled");
  });
});

describe("pickBills (T42)", () => {
  // Keys are days as numbers (20830901 = 1 Poush 2083); keyOf reads them from the made-up "iso".
  const keyOf = (iso: string) => Number(iso);
  const bills = [
    { code: "A", stillOwed: 0, lateDays: 0, state: "paid", createdAt: "20830905" },
    { code: "B", stillOwed: 300, lateDays: 0, state: "part", createdAt: "20830820" },
    { code: "C", stillOwed: 500, lateDays: 4, state: "late", createdAt: "20830710" },
    { code: "D", stillOwed: 0, lateDays: 0, state: "cancelled", createdAt: "20830902" },
  ];
  const codes = (show: Parameters<typeof pickBills>[1]) => pickBills(bills, show, 20830901, keyOf).map((b) => b.code);

  it("owing keeps the bills still owed", () => expect(codes("owing")).toEqual(["B", "C"]));
  it("late keeps the late ones", () => expect(codes("late")).toEqual(["C"]));
  it("month keeps this month's bills that are not cancelled", () => expect(codes("month")).toEqual(["A"]));
  it("null keeps every bill", () => expect(codes(null)).toEqual(["A", "B", "C", "D"]));
  it("the month's first day counts", () => {
    expect(pickBills([{ ...bills[1], createdAt: "20830901" }], "month", 20830901, keyOf)).toHaveLength(1);
  });
});
