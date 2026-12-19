import { describe, expect, it } from "vitest";
import { isAuthStepPath, isOpenPath, isPublicPath, safeNext, userFromProfile, type ProfileRow } from "./auth-rules";

describe("isPublicPath", () => {
  it("lets only the login page through without a login", () => {
    expect(isPublicPath("/login")).toBe(true);
    expect(isPublicPath("/")).toBe(false);
    expect(isPublicPath("/inventory/products")).toBe(false);
    expect(isPublicPath("/design")).toBe(false);
    expect(isPublicPath("/loginx")).toBe(false);
    expect(isPublicPath("/auth/confirm")).toBe(false);
  });
});

describe("isAuthStepPath", () => {
  it("covers only the /auth/ login steps", () => {
    expect(isAuthStepPath("/auth/confirm")).toBe(true);
    expect(isAuthStepPath("/auth/switched-off")).toBe(true);
    expect(isAuthStepPath("/authors")).toBe(false);
    expect(isAuthStepPath("/account/password")).toBe(false);
  });
});

describe("isOpenPath", () => {
  it("covers only the shared price list pages anyone may open, logged in or not", () => {
    expect(isOpenPath("/p/price-list/abc")).toBe(true);
    expect(isOpenPath("/p/price-list/abc/download")).toBe(true);
    expect(isOpenPath("/p/price-list/not-available")).toBe(true);
    expect(isOpenPath("/price-list")).toBe(false);
    expect(isOpenPath("/pos")).toBe(false);
    expect(isOpenPath("/p")).toBe(false);
    expect(isOpenPath("/p/")).toBe(false);
    expect(isOpenPath("/p/foo")).toBe(false);
    expect(isOpenPath("/p/price-list")).toBe(false);
    expect(isOpenPath("/reports/price-list")).toBe(false);
  });
});

describe("safeNext", () => {
  it("keeps a page on this site, with its query", () => {
    expect(safeNext("/inventory/stock")).toBe("/inventory/stock");
    expect(safeNext("/inventory/products?q=harpic")).toBe("/inventory/products?q=harpic");
  });

  it("keeps a public price list link (it is not a login page, so nobody is bounced from it)", () => {
    expect(safeNext("/p/price-list/x")).toBe("/p/price-list/x");
    expect(isPublicPath("/p/price-list/x")).toBe(false);
  });

  it("falls back to home for anything else", () => {
    for (const value of [null, undefined, "", "inventory", "https://evil.example", "//evil.example", "/\\evil.example", "/\t/evil.example", "/login", "/login?next=/x", "/auth/switched-off", "/auth/confirm?token_hash=x"]) {
      expect(safeNext(value)).toBe("/");
    }
  });
});

describe("userFromProfile", () => {
  const prem: ProfileRow = {
    id: "u1", full_name: "Prem Sir", email: "prem@example.com", role: "super_admin", shop_id: null, is_active: true, must_change_password: false,
    lang: "ne", calendar: "ad",
  };

  it("reads the Super Admin from his profile", () => {
    expect(userFromProfile(prem)).toEqual({
      id: "u1", email: "prem@example.com", name: "Prem Sir", role: "super_admin", shopId: null, mustChangePassword: false,
      lang: "ne", cal: "ad",
    });
  });

  it("keeps a shop login a shop login, with its shop (T57)", () => {
    const shop = { ...prem, id: "u3", role: "shop", shop_id: "s1" };
    expect(userFromProfile(shop)).toMatchObject({ role: "shop", shopId: "s1" });
  });

  it("never gives anyone but a shop login a shop", () => {
    expect(userFromProfile({ ...prem, role: "staff", shop_id: "s1" })).toMatchObject({ role: "staff", shopId: null });
    expect(userFromProfile({ ...prem, shop_id: "s1" })).toMatchObject({ role: "super_admin", shopId: null });
  });

  it("treats any other role as staff, and passes on the first-login password flag", () => {
    const ram = { ...prem, id: "u2", full_name: "Ram", email: "ram@example.com", role: "manager", must_change_password: true };
    expect(userFromProfile(ram)).toMatchObject({ role: "staff", mustChangePassword: true });
  });

  it("refuses a switched-off login, or a login with no profile", () => {
    expect(userFromProfile({ ...prem, role: "staff", is_active: false })).toBeNull();
    expect(userFromProfile(null)).toBeNull();
    expect(userFromProfile(undefined)).toBeNull();
  });

  it("falls back to the email name when the name is blank", () => {
    expect(userFromProfile({ ...prem, full_name: "  " })?.name).toBe("prem");
  });

  it("passes on the chosen language and calendar", () => {
    expect(userFromProfile({ ...prem, lang: "en", calendar: "bs" })).toMatchObject({ lang: "en", cal: "bs" });
    expect(userFromProfile({ ...prem, lang: "ne", calendar: "ad" })).toMatchObject({ lang: "ne", cal: "ad" });
  });

  it("falls back to English and BS on a bad or missing language or calendar", () => {
    expect(userFromProfile({ ...prem, lang: "fr", calendar: "julian" })).toMatchObject({ lang: "en", cal: "bs" });
    expect(userFromProfile({ ...prem, lang: "", calendar: "AD" })).toMatchObject({ lang: "en", cal: "bs" });
    const old = { ...prem } as Partial<ProfileRow>;
    delete old.lang;
    delete old.calendar;
    expect(userFromProfile(old as ProfileRow)).toMatchObject({ lang: "en", cal: "bs" });
  });
});
