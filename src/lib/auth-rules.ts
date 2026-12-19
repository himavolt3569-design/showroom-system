// Login rules shared by the proxy, the login page and the server. No server-only
// imports here, so the rules can be unit-tested.

// Types only: the proxy imports this file, and i18n.ts (every message) and
// dates.ts (the BS calendar tables) would only make it bigger.
import type { Cal } from "./dates";
import type { Lang } from "./i18n";

export const LOGIN_PATH = "/login";
/** Choose your own password (first login, or after Super Admin resets it). */
export const PASSWORD_PATH = "/account/password";
/** Logs a switched-off person out and shows the login page with a note. */
export const SWITCHED_OFF_PATH = "/auth/switched-off";
/** Where a staff member's login QR code lands (one-time login link). */
export const QR_LOGIN_PATH = "/auth/confirm";

/** Pages anyone may open without logging in. Everything else needs a login. */
export function isPublicPath(pathname: string): boolean {
  return pathname === LOGIN_PATH;
}

/**
 * Login steps that work whether or not someone is logged in (QR login, being
 * logged out after a switch-off). The proxy lets them through untouched.
 */
export function isAuthStepPath(pathname: string): boolean {
  return pathname.startsWith("/auth/");
}

/**
 * Pages for anyone, logged in or not, that are not login steps: the shared
 * price list link (/p/price-list/<token>). The proxy lets them through
 * untouched, so a logged-in staff member opening the link sees it too. Any
 * other /p/ address is an ordinary app address (login first).
 */
export function isOpenPath(pathname: string): boolean {
  return pathname.startsWith("/p/price-list/");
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
  if (url.origin !== BASE || isPublicPath(url.pathname) || isAuthStepPath(url.pathname)) return "/";
  return url.pathname + url.search;
}

/** Where a shop login (T57) lives. It never sees the office app. */
export const SHOP_PATH = "/shop";

export type Role = "super_admin" | "staff" | "shop";
export type CurrentUser = {
  id: string;
  email: string;
  name: string;
  role: Role;
  /** A shop login's shop; null for everyone else. */
  shopId: string | null;
  mustChangePassword: boolean;
  /** Their language and calendar (T21), saved on the profile. */
  lang: Lang;
  cal: Cal;
};

/** The columns of public.profiles that make up the logged-in person. */
export type ProfileRow = {
  id: string;
  full_name: string;
  email: string;
  role: string;
  shop_id: string | null;
  is_active: boolean;
  must_change_password: boolean;
  lang: string;
  calendar: string;
};

export const PROFILE_COLUMNS = "id, full_name, email, role, shop_id, is_active, must_change_password, lang, calendar";

/**
 * The logged-in person, from their profile (T5). Roles live in public.profiles,
 * which only the server can change. Returns null when the login may not be
 * used: no profile, or the login is switched off.
 */
export function userFromProfile(profile: ProfileRow | null | undefined): CurrentUser | null {
  if (!profile || !profile.is_active) return null;
  return {
    id: profile.id,
    email: profile.email,
    name: profile.full_name.trim() || profile.email.split("@")[0],
    // Anything unknown is plain staff, whose permissions the database decides.
    role: profile.role === "super_admin" ? "super_admin" : profile.role === "shop" ? "shop" : "staff",
    shopId: profile.role === "shop" ? profile.shop_id : null,
    mustChangePassword: profile.must_change_password,
    // Anything unexpected falls back to the defaults, English and BS.
    lang: profile.lang === "ne" ? "ne" : "en",
    cal: profile.calendar === "ad" ? "ad" : "bs",
  };
}
