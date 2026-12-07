import { describe, expect, it } from "vitest";
import { isPublicPath, safeNext, userFromClaims } from "./auth-rules";

describe("isPublicPath", () => {
  it("lets only the login page through without a login", () => {
    expect(isPublicPath("/login")).toBe(true);
    expect(isPublicPath("/")).toBe(false);
    expect(isPublicPath("/inventory/products")).toBe(false);
    expect(isPublicPath("/design")).toBe(false);
    expect(isPublicPath("/loginx")).toBe(false);
  });
});

describe("safeNext", () => {
  it("keeps a page on this site, with its query", () => {
    expect(safeNext("/inventory/stock")).toBe("/inventory/stock");
    expect(safeNext("/inventory/products?q=harpic")).toBe("/inventory/products?q=harpic");
  });

  it("falls back to home for anything else", () => {
    for (const value of [null, undefined, "", "inventory", "https://evil.example", "//evil.example", "/\\evil.example", "/\t/evil.example", "/login", "/login?next=/x"]) {
      expect(safeNext(value)).toBe("/");
    }
  });
});

describe("userFromClaims", () => {
  it("reads the Super Admin from the login token", () => {
    const claims = { sub: "u1", email: "prem@example.com", app_metadata: { role: "super_admin" }, user_metadata: { full_name: "Prem Sir" } };
    expect(userFromClaims(claims)).toEqual({ id: "u1", email: "prem@example.com", name: "Prem Sir", role: "super_admin" });
  });

  it("treats anyone else as staff, and only trusts the role the server set", () => {
    // user_metadata can be changed by the user, so a role there must not count.
    const claims = { sub: "u2", email: "ram@example.com", app_metadata: {}, user_metadata: { role: "super_admin" } };
    expect(userFromClaims(claims)).toEqual({ id: "u2", email: "ram@example.com", name: "ram", role: "staff" });
  });
});
