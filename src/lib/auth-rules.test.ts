import { describe, expect, it } from "vitest";
import { isAuthStepPath, isPublicPath, safeNext, userFromProfile, type ProfileRow } from "./auth-rules";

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

describe("safeNext", () => {
  it("keeps a page on this site, with its query", () => {
    expect(safeNext("/inventory/stock")).toBe("/inventory/stock");
    expect(safeNext("/inventory/products?q=harpic")).toBe("/inventory/products?q=harpic");
  });

  it("falls back to home for anything else", () => {
    for (const value of [null, undefined, "", "inventory", "https://evil.example", "//evil.example", "/\\evil.example", "/\t/evil.example", "/login", "/login?next=/x", "/auth/switched-off", "/auth/confirm?token_hash=x"]) {
      expect(safeNext(value)).toBe("/");
    }
  });
});

describe("userFromProfile", () => {
  const prem: ProfileRow = {
    id: "u1", full_name: "Prem Sir", email: "prem@example.com", role: "super_admin", is_active: true, must_change_password: false,
  };

  it("reads the Super Admin from his profile", () => {
    expect(userFromProfile(prem)).toEqual({
      id: "u1", email: "prem@example.com", name: "Prem Sir", role: "super_admin", mustChangePassword: false,
    });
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
});
