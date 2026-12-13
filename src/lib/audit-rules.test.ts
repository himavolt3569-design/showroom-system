import { describe, expect, it } from "vitest";
import { changesOf, choiceLabel, fieldKey, groupEntries, nepalDayRange, recordIdsIn, type AuditRow } from "./audit-rules";

const base: AuditRow = {
  id: 1,
  at: "2026-12-08T05:00:00.000Z",
  actorId: "a",
  table: "profiles",
  rowKey: { id: "p1" },
  action: "update",
  oldValues: null,
  newValues: null,
};

describe("changesOf", () => {
  it("shows old → new for an edited phone", () => {
    const row = { ...base, oldValues: { phone: "9800000001" }, newValues: { phone: "9800000002" } };
    expect(changesOf(row)).toEqual([{ field: "phone", from: "9800000001", to: "9800000002" }]);
  });

  it("hides stamps and the row's own key", () => {
    const row: AuditRow = {
      ...base,
      table: "role_permissions",
      rowKey: { role_id: "r1", permission_key: "stock.view" },
      action: "insert",
      newValues: { role_id: "r1", permission_key: "stock.view", allowed: true, updated_at: "x", updated_by: "a" },
    };
    expect(changesOf(row)).toEqual([{ field: "allowed", from: null, to: true }]);
  });

  it("leaves out empty fields and defaults when something is added", () => {
    const row: AuditRow = {
      ...base,
      action: "insert",
      newValues: { id: "p1", full_name: "Sita", email: "s@x.np", phone: null, role: "staff", is_active: true, must_change_password: true, created_at: "x" },
    };
    expect(changesOf(row).map((c) => c.field)).toEqual(["full_name", "email"]);
  });

  it("shows nothing extra for a delete or restore (the action says it)", () => {
    const row = { ...base, table: "roles", action: "delete" as const, oldValues: { deleted_at: null }, newValues: { deleted_at: "x" } };
    expect(changesOf(row)).toEqual([]);
  });
});

describe("groupEntries", () => {
  it("puts many rows added at the same moment by the same person together", () => {
    const rows: AuditRow[] = [
      { ...base, id: 5, table: "roles", action: "insert", rowKey: { id: "r9" }, at: "2026-12-08T05:00:01.000Z" },
      { ...base, id: 4, table: "role_permissions", action: "insert", rowKey: { role_id: "r9", permission_key: "a.b" } },
      { ...base, id: 3, table: "role_permissions", action: "insert", rowKey: { role_id: "r9", permission_key: "a.c" } },
      { ...base, id: 2, table: "role_permissions", action: "update", rowKey: { role_id: "r9", permission_key: "a.c" } },
      { ...base, id: 1, table: "role_permissions", action: "update", rowKey: { role_id: "r9", permission_key: "a.d" } },
    ];
    const groups = groupEntries(rows);
    expect(groups.map((g) => g.rows.map((r) => r.id))).toEqual([[5], [4, 3], [2], [1]]);
  });

  it("doesn't join rows from different people", () => {
    const rows: AuditRow[] = [
      { ...base, id: 2, action: "insert", actorId: "a" },
      { ...base, id: 1, action: "insert", actorId: "b" },
    ];
    expect(groupEntries(rows)).toHaveLength(2);
  });
});

describe("nepalDayRange", () => {
  it("turns Nepal calendar days into UTC moments (UTC+5:45)", () => {
    expect(nepalDayRange("2026-12-08", "2026-12-08")).toEqual({
      from: "2026-12-07T18:15:00.000Z",
      to: "2026-12-08T18:15:00.000Z",
    });
  });

  it("ignores missing or broken dates, and swaps them if reversed", () => {
    expect(nepalDayRange(undefined, "nope")).toEqual({ from: undefined, to: undefined });
    expect(nepalDayRange("2026-12-09", "2026-12-08")).toEqual({
      from: "2026-12-07T18:15:00.000Z",
      to: "2026-12-09T18:15:00.000Z",
    });
  });
});

describe("choiceLabel", () => {
  const names = { langs: { en: "English", ne: "नेपाली" }, cals: { bs: "BS (Bikram Sambat)", ad: "AD (English date)" } };

  it("names the language and the calendar", () => {
    expect(choiceLabel("lang", "ne", names)).toBe("नेपाली");
    expect(choiceLabel("calendar", "bs", names)).toBe("BS (Bikram Sambat)");
    expect(choiceLabel("calendar", "ad", names)).toBe("AD (English date)");
  });

  it("leaves other fields and unknown codes alone", () => {
    expect(choiceLabel("name", "ne", names)).toBeNull();
    expect(choiceLabel("lang", "fr", names)).toBeNull();
    expect(choiceLabel("lang", "toString", names)).toBeNull();
    expect(choiceLabel("lang", null, names)).toBeNull();
  });
});

describe("branches in the log (T27)", async () => {
  const { messagesFor } = await import("./i18n");

  it("a branch is on or off; only a person has a login", () => {
    expect(fieldKey("shops", "is_active")).toBe("status");
    expect(fieldKey("profiles", "is_active")).toBe("is_active");
    expect(fieldKey("shops", "phone")).toBe("phone");
  });

  it("both tables and every field shown have words in both languages", () => {
    for (const lang of ["en", "ne"] as const) {
      const { tables, fields, shopKinds } = messagesFor(lang).records;
      expect(tables.shops && tables.shop_documents && shopKinds.showroom && shopKinds.external, lang).toBeTruthy();
      for (const field of ["kind", "name", "contact_name", "phone", "address", "pan_vat", "lat", "lng", "note", "photo_path", "location_id", "shop_id", "path"]) {
        expect(fields, `${lang} ${field}`).toHaveProperty(field);
      }
    }
  });
});

describe("recordIdsIn", () => {
  const row = (table: string, rowKey: Record<string, unknown>, newValues: Record<string, unknown> | null = null): AuditRow => ({
    id: 1, at: "2026-12-11T00:00:00Z", actorId: null, table, rowKey, action: "insert", oldValues: null, newValues,
  });

  it("finds bills, slips and sales named by a row or its fields, once each", () => {
    const ids = recordIdsIn([
      row("sales", { id: "s1" }),
      row("sale_items", { id: "i1" }, { sale_id: "s1", variant_id: "v1" }),
      row("sale_payments", { id: "p1" }, { sale_id: "s2" }),
      row("purchase_bill_items", { id: "b-i" }, { bill_id: "b1" }),
      row("stock_transfers", { id: "t1" }),
      row("products", { id: "x1" }, { name: "Soap" }),
    ]);
    expect(ids).toEqual({ purchase_bills: ["b1"], stock_transfers: ["t1"], sales: ["s1", "s2"] });
  });

  it("gives nothing for rows that name no bill, slip or sale", () => {
    expect(recordIdsIn([row("profiles", { id: "u1" }, { full_name: "Ram" })])).toEqual({ purchase_bills: [], stock_transfers: [], sales: [] });
  });
});
