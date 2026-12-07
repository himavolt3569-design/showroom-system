// Login rules shared by the proxy, the login page and the server. No server-only
// imports here, so the rules can be unit-tested.

export const LOGIN_PATH = "/login";

/** Pages anyone may open without logging in. Everything else needs a login. */
export function isPublicPath(pathname: string): boolean {
  return pathname === LOGIN_PATH;
}

const BASE = "http://pasalpal.invalid";

/**
 * Where to go after logging in. Only a page on this site: a link that tries to
 * send someone to another site after login (//evil.com, /\evil.com) goes home.
 */
export function safeNext(value: unknown): string {
  if (typeof value !== "string" || !value.startsWith("/")) return "/";
  let url: URL;
  try {
    url = new URL(value, BASE);
  } catch {
    return "/";
  }
  if (url.origin !== BASE || isPublicPath(url.pathname)) return "/";
  return url.pathname + url.search;
}

export type Role = "super_admin" | "staff";
export type CurrentUser = { id: string; email: string; name: string; role: Role };

type Claims = {
  sub: string;
  email?: string;
  app_metadata?: Record<string, unknown>;
  user_metadata?: Record<string, unknown>;
};

/**
 * The logged-in person, from their login token. The role comes only from
 * app_metadata, which only the server can set (scripts/create-super-admin.mts).
 * T5 moves names and roles into a profiles table.
 */
export function userFromClaims(claims: Claims): CurrentUser {
  const email = claims.email ?? "";
  const fullName = claims.user_metadata?.full_name;
  return {
    id: claims.sub,
    email,
    name: typeof fullName === "string" && fullName.trim() ? fullName.trim() : email.split("@")[0],
    role: claims.app_metadata?.role === "super_admin" ? "super_admin" : "staff",
  };
}
