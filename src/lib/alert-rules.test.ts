import { describe, expect, it } from "vitest";
import { SUMMARY_TIMES, alertHref, badgeText, clockText, summaryTime, toAlert, unreadCount, unreadKeys, type AlertRow } from "./alert-rules";

const PLACE = "6dc7bf54-420c-4a1e-87a9-eb7f4029536b";

const row = (over: Partial<AlertRow> = {}): AlertRow => ({
  key: `stock:low:${PLACE}:v1:1`, kind: "low", since: "2026-12-10T05:00:00+00:00", is_read: false,
  location_id: PLACE, location_name: "Showroom",
  variant_id: "v1", product_id: "p1", product_name: "Harpic", size: "500ml", unit: "bottle",
  on_hand: "6", low_stock_at: 10,
  batch_id: null, batch_no: null, expires_on: null,
  day: null, bills: null, total_paisa: null, pieces: null,
  ...over,
});

describe("badgeText", () => {
  it("no number at 0; the count up to 9; then 9+", () => {
    expect(badgeText(0)).toBeNull();
    expect(badgeText(-1)).toBeNull();
    expect(badgeText(1)).toBe("1");
    expect(badgeText(9)).toBe("9");
    expect(badgeText(10)).toBe("9+");
    expect(badgeText(250)).toBe("9+");
    expect(badgeText(Number.NaN)).toBeNull();
  });
});

describe("toAlert", () => {
  it("turns a stock row into an alert with numbers, not text", () => {
    const a = toAlert(row(), "/p.jpg")!;
    expect(a).toMatchObject({ kind: "low", read: false, placeName: "Showroom", productName: "Harpic", size: "500ml", onHand: 6, lowAt: 10, photoUrl: "/p.jpg" });
  });

  it("a sales summary: numbers, the day as text, never a picture", () => {
    const a = toAlert(row({ kind: "sales", key: `sales:${PLACE}:2026-12-15`, product_id: null, product_name: null, size: null, unit: null, on_hand: null, low_stock_at: null,
      day: "2026-12-15", bills: 2, total_paisa: "45000", pieces: "7" }), "/p.jpg")!;
    expect(a).toMatchObject({ kind: "sales", day: "2026-12-15", bills: 2, total: 45000, pieces: 7, photoUrl: null, onHand: null });
    expect(a.own).toBe(false);
    expect(toAlert(row({ kind: "sales", key: `mysales:${PLACE}:2026-12-15` }), null)!.own).toBe(true);
  });

  it("a sales summary has the money received too (T38); other alerts have none", () => {
    expect(toAlert(row({ kind: "sales", key: `sales:${PLACE}:2026-12-15`, day: "2026-12-15", bills: 0, total_paisa: "0", pieces: "0", received_paisa: "200000" }), null))
      .toMatchObject({ bills: 0, total: 0, received: 200000 });
    expect(toAlert(row(), null)!.received).toBeNull();
  });

  it("an expiry row keeps its date as text", () => {
    expect(toAlert(row({ kind: "expired", expires_on: "2027-06-30", batch_no: "L1" }), null)).toMatchObject({ expiresOn: "2027-06-30", batchNo: "L1" });
  });

  it("a write-off to approve keeps its id, number, reason and quantity (T14)", () => {
    const WO = "44444444-4444-4444-8444-444444444444";
    const a = toAlert(row({ kind: "writeoff", key: `writeoff:${WO}`, on_hand: null, low_stock_at: null, pieces: "4", ref_id: WO, ref_code: "WO0003", detail: "expired" }), "/p.jpg")!;
    expect(a).toMatchObject({ kind: "writeoff", refId: WO, refCode: "WO0003", detail: "expired", pieces: 4, photoUrl: "/p.jpg" });
    expect(toAlert(row(), null)).toMatchObject({ refId: null, refCode: null, detail: null });
  });

  it("a count to approve keeps its id, number, category and how many differ (T18)", () => {
    const SC = "55555555-5555-4555-8555-555555555555";
    const a = toAlert(row({ kind: "count", key: `count:${SC}`, variant_id: null, product_id: null, product_name: null, size: null,
      on_hand: null, low_stock_at: null, pieces: "2", ref_id: SC, ref_code: "SC0004", detail: "Cleaners" }), null)!;
    expect(a).toMatchObject({ kind: "count", refId: SC, refCode: "SC0004", detail: "Cleaners", pieces: 2, photoUrl: null });
  });

  it("drops a kind this app doesn't know (a newer database)", () => {
    expect(toAlert(row({ kind: "invoice" }), null)).toBeNull();
  });
});

describe("unread", () => {
  const list = [{ key: "a", read: false }, { key: "b", read: true }, { key: "c", read: false }];
  it("counts and lists only unread ones", () => {
    expect(unreadCount(list)).toBe(2);
    expect(unreadKeys(list)).toEqual(["a", "c"]);
    expect(unreadKeys([])).toEqual([]);
  });
});

describe("alertHref", () => {
  it("agent money (T54): a hand-over opens Agent money, cash held opens that agent", () => {
    expect(alertHref({ kind: "handover", placeId: null, day: null, refId: PLACE })).toBe("/agent-money");
    expect(alertHref({ kind: "holding", placeId: null, day: null, refId: PLACE })).toBe(`/agent-money/${PLACE}`);
    expect(alertHref({ kind: "shopnote", placeId: null, day: null, refId: PLACE })).toBe(`/sales/${PLACE}`);
  });

  it("low and out open that place's Stock page, filtered", () => {
    expect(alertHref({ kind: "low", placeId: PLACE, day: null })).toBe(`/inventory/stock?place=${PLACE}&show=low`);
    expect(alertHref({ kind: "out", placeId: PLACE, day: null })).toBe(`/inventory/stock?place=${PLACE}&show=out`);
  });

  it("expiry opens the Expiry page, filtered", () => {
    expect(alertHref({ kind: "soon", placeId: null, day: null })).toBe("/inventory/expiry?show=soon");
    expect(alertHref({ kind: "expired", placeId: null, day: null })).toBe("/inventory/expiry?show=expired");
  });

  it("a sales summary opens that day's bills at that place", () => {
    expect(alertHref({ kind: "sales", placeId: PLACE, day: "2026-12-15" })).toBe(`/sales/bills?day=2026-12-15&place=${PLACE}`);
    expect(alertHref({ kind: "sales", placeId: null, day: null })).toBe("/sales/bills");
  });

  it("a write-off opens its own page", () => {
    expect(alertHref({ kind: "writeoff", placeId: PLACE, day: null, refId: "abc" })).toBe("/inventory/write-offs/abc");
    expect(alertHref({ kind: "writeoff", placeId: null, day: null })).toBe("/inventory/write-offs");
    expect(alertHref({ kind: "count", placeId: PLACE, day: null, refId: "c1" })).toBe("/inventory/counts/c1");
    expect(alertHref({ kind: "count", placeId: null, day: null })).toBe("/inventory/counts");
  });
});

describe("the summary time", () => {
  it("offers every half hour from 12:00 to 23:30", () => {
    expect(SUMMARY_TIMES).toHaveLength(24);
    expect(SUMMARY_TIMES[0]).toBe("12:00");
    expect(SUMMARY_TIMES.at(-1)).toBe("23:30");
    expect(SUMMARY_TIMES).toContain("20:00");
  });

  it("reads the database's time; anything else means next morning", () => {
    expect(summaryTime("20:00:00")).toBe("20:00");
    expect(summaryTime("20:00")).toBe("20:00");
    expect(summaryTime(null)).toBe("");
    expect(summaryTime(undefined)).toBe("");
    expect(summaryTime("09:00:00")).toBe("");
    expect(summaryTime("20:15:00")).toBe("");
    expect(summaryTime("20:00:30")).toBe("");
  });

  it("shows it as a 12-hour clock", () => {
    expect(clockText("20:00")).toBe("8:00 pm");
    expect(clockText("12:30")).toBe("12:30 pm");
    expect(clockText("23:30")).toBe("11:30 pm");
    expect(clockText("00:00")).toBe("12:00 am");
  });
});
