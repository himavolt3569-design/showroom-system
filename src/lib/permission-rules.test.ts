import { describe, expect, it } from "vitest";
import { PERMISSIONS, isPermissionKey, isSuperAdminOnly, personSwitchFor, resolvePermission, type Layers } from "./permission-rules";

const base: Layers = { isActive: true, isSuperAdmin: false, superAdminOnly: false, globalOn: true, personAllowed: null, roleAllowed: null };
const bools = [true, false];
const maybe = [true, false, null];

describe("resolvePermission", () => {
  it("gives every combination the answer the spec asks for", () => {
    for (const isActive of bools)
      for (const isSuperAdmin of bools)
        for (const superAdminOnly of bools)
          for (const globalOn of bools)
            for (const personAllowed of maybe)
              for (const roleAllowed of maybe) {
                const l = { isActive, isSuperAdmin, superAdminOnly, globalOn, personAllowed, roleAllowed };
                const expected =
                  !isActive ? false
                  : isSuperAdmin ? true
                  : superAdminOnly ? false
                  : !globalOn ? false
                  : personAllowed ?? roleAllowed ?? false;
                expect(resolvePermission(l).allowed, JSON.stringify(l)).toBe(expected);
              }
  });

  it("global off → nobody but Super Admin", () => {
    expect(resolvePermission({ ...base, globalOn: false, roleAllowed: true, personAllowed: true })).toEqual({ allowed: false, source: "global_off" });
    expect(resolvePermission({ ...base, globalOn: false, isSuperAdmin: true })).toEqual({ allowed: true, source: "super_admin" });
  });

  it("Manager A on, Manager B off, for the same role", () => {
    const manager = { ...base, roleAllowed: true };
    expect(resolvePermission(manager).allowed).toBe(true);
    expect(resolvePermission({ ...manager, personAllowed: false })).toEqual({ allowed: false, source: "person" });
  });

  it("staff never see cost or profit, even if switched on by mistake", () => {
    expect(resolvePermission({ ...base, superAdminOnly: true, roleAllowed: true, personAllowed: true })).toEqual({ allowed: false, source: "locked" });
  });

  it("a switched-off login has nothing, even as Super Admin", () => {
    expect(resolvePermission({ ...base, isActive: false, isSuperAdmin: true }).allowed).toBe(false);
  });

  it("no role means no permissions unless given to the person", () => {
    expect(resolvePermission(base)).toEqual({ allowed: false, source: "role" });
    expect(resolvePermission({ ...base, personAllowed: true }).allowed).toBe(true);
  });
});

describe("personSwitchFor", () => {
  it("stores nothing when the wish matches the role", () => {
    expect(personSwitchFor(true, true)).toBeNull();
    expect(personSwitchFor(false, false)).toBeNull();
    expect(personSwitchFor(false, null)).toBeNull();
  });
  it("stores the wish when it differs", () => {
    expect(personSwitchFor(false, true)).toBe(false);
    expect(personSwitchFor(true, null)).toBe(true);
  });
});

describe("the permission list", () => {
  it("has unique keys and marks only cost and profit as Super Admin-only", () => {
    expect(new Set(PERMISSIONS.map((p) => p.key)).size).toBe(PERMISSIONS.length);
    expect(PERMISSIONS.filter((p) => isSuperAdminOnly(p.key)).map((p) => p.key)).toEqual(["cost.view", "profit.view"]);
    expect(isPermissionKey("stock.view")).toBe(true);
    expect(isPermissionKey("stock.steal")).toBe(false);
  });

  it("the counter's permissions are Phase 1 (T23), with \"Sell expired stock\" after \"Give discounts\"", () => {
    const keys = PERMISSIONS.map((p) => p.key);
    for (const key of ["sales.create", "sales.cancel", "discounts.give", "sales.expired"] as const) {
      expect(PERMISSIONS.find((p) => p.key === key)?.phase, key).toBe(1);
    }
    expect(keys.indexOf("sales.expired")).toBe(keys.indexOf("discounts.give") + 1);
    expect(PERMISSIONS.find((p) => p.key === "shops.manage")?.phase).toBe(1); // in use since T27
  });

  it("selling to shops (T32): Phase 1, right after \"Add and edit shops\" (the database's sort)", () => {
    const keys = PERMISSIONS.map((p) => p.key);
    const shops = ["shops.manage", "shops.sell", "shops.credit", "cash.collect"] as const;
    expect(keys.slice(keys.indexOf("shops.manage"), keys.indexOf("shops.manage") + 4)).toEqual(shops);
    for (const key of shops) expect(PERMISSIONS.find((p) => p.key === key)?.phase, key).toBe(1);
  });

  it("agent money (T50): Phase 1, right after \"Collect cash\" (the database's sort)", () => {
    const keys = PERMISSIONS.map((p) => p.key);
    expect(keys.slice(keys.indexOf("cash.collect"), keys.indexOf("cash.collect") + 3)).toEqual(["cash.collect", "cash.view_agents", "cash.confirm_handover"]);
  });

  it("seeing sales (T24): own and everyone's, Phase 1, right after \"Make sales\" (the database's sort)", () => {
    const keys = PERMISSIONS.map((p) => p.key);
    expect(keys.slice(keys.indexOf("sales.create"), keys.indexOf("sales.create") + 4)).toEqual(["sales.create", "sales.view_own", "sales.view_all", "sales.cancel"]);
    expect(PERMISSIONS.find((p) => p.key === "sales.view_own")?.phase).toBe(1);
    expect(PERMISSIONS.find((p) => p.key === "sales.view_all")?.phase).toBe(1);
  });
});

describe("permission labels", async () => {
  const { messagesFor } = await import("./i18n");
  it("every permission and group has a label in both languages", () => {
    for (const lang of ["en", "ne"] as const) {
      const text = messagesFor(lang).permissions;
      for (const p of PERMISSIONS) {
        expect(text.keys[p.key], `${lang} ${p.key}`).toBeTruthy();
        expect(text.groups[p.group], `${lang} ${p.group}`).toBeTruthy();
      }
    }
  });
});
