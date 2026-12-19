// Permission rules shared by the server and the pages (T6). No server-only
// imports, so they can be unit-tested. The database has the same rule in
// has_permission_for() (supabase/migrations/*_permissions.sql); keep them alike.

/** Every permission, in display order. Must match the public.permissions table. */
export const PERMISSIONS = [
  { key: "products.view", group: "products", phase: 1 },
  { key: "products.edit", group: "products", phase: 1 },
  { key: "prices.edit", group: "products", phase: 1 },
  { key: "stock.view", group: "stock", phase: 1 },
  { key: "stock.move", group: "stock", phase: 1 },
  { key: "stock.adjust", group: "stock", phase: 1 },
  { key: "stock.count", group: "stock", phase: 1 },
  { key: "writeoffs.approve", group: "stock", phase: 1 },
  { key: "expiry.view", group: "stock", phase: 1 },
  { key: "barcodes.print", group: "stock", phase: 1 },
  { key: "pricelist.view", group: "reports", phase: 1 },
  { key: "reports.view", group: "reports", phase: 1 },
  { key: "records.view", group: "reports", phase: 1 },
  { key: "purchase.manage", group: "purchase", phase: 1 },
  { key: "staff.view", group: "people", phase: 1 },
  { key: "sales.create", group: "sales", phase: 1 },
  { key: "sales.view_own", group: "sales", phase: 1 },
  { key: "sales.view_all", group: "sales", phase: 1 },
  { key: "sales.cancel", group: "sales", phase: 1 },
  { key: "discounts.give", group: "sales", phase: 1 },
  { key: "sales.expired", group: "sales", phase: 1 },
  { key: "shops.manage", group: "sales", phase: 1 },
  { key: "shops.sell", group: "sales", phase: 1 },
  { key: "shops.credit", group: "sales", phase: 1 },
  { key: "cash.collect", group: "sales", phase: 1 },
  { key: "cash.view_agents", group: "sales", phase: 1 },
  { key: "cash.confirm_handover", group: "sales", phase: 1 },
  { key: "cost.view", group: "money", phase: 1, superAdminOnly: true },
  { key: "profit.view", group: "money", phase: 1, superAdminOnly: true },
  // A shop's own login (T56/T57): the database gives these to shop logins only, and nothing else to them.
  { key: "myshop.bills", group: "myshop", phase: 1 },
  { key: "myshop.payments", group: "myshop", phase: 1 },
  { key: "myshop.pricelist", group: "myshop", phase: 1 },
  { key: "myshop.answer", group: "myshop", phase: 1 },
] as const;

export type PermissionKey = (typeof PERMISSIONS)[number]["key"];
export type PermissionGroup = (typeof PERMISSIONS)[number]["group"];

export const PERMISSION_GROUPS: readonly PermissionGroup[] = ["products", "stock", "reports", "purchase", "people", "sales", "money", "myshop"];

/** A shop login's own switch (T57): only these reach a shop login, and never staff. */
export function isShopKey(key: PermissionKey): boolean {
  return key.startsWith("myshop.");
}

export function isPermissionKey(value: unknown): value is PermissionKey {
  return PERMISSIONS.some((p) => p.key === value);
}

export function isSuperAdminOnly(key: PermissionKey): boolean {
  return PERMISSIONS.some((p) => p.key === key && "superAdminOnly" in p && p.superAdminOnly);
}

/** Why a person has a permission or not, so the page can say so. */
export type Source = "off_login" | "super_admin" | "locked" | "global_off" | "person" | "role";
export type Effective = { allowed: boolean; source: Source };

export type Layers = {
  isActive: boolean;
  isSuperAdmin: boolean;
  superAdminOnly: boolean;
  /** Layer 1: the "for everyone" switch. */
  globalOn: boolean;
  /** Layer 3: this person's own switch; null = follow the role. */
  personAllowed: boolean | null;
  /** Layer 2: the role's switch; null = no role, or the role doesn't say. */
  roleAllowed: boolean | null;
};

/**
 * The 3 layers, in order: login off → no; Super Admin → yes; Super Admin-only
 * (cost, profit) → no; switched off for everyone → no; the person's own switch;
 * otherwise their role's.
 */
export function resolvePermission(l: Layers): Effective {
  if (!l.isActive) return { allowed: false, source: "off_login" };
  if (l.isSuperAdmin) return { allowed: true, source: "super_admin" };
  if (l.superAdminOnly) return { allowed: false, source: "locked" };
  if (!l.globalOn) return { allowed: false, source: "global_off" };
  if (l.personAllowed !== null) return { allowed: l.personAllowed, source: "person" };
  return { allowed: l.roleAllowed ?? false, source: "role" };
}

/**
 * What to store when Super Admin flips a person's switch to `wanted`: nothing
 * of their own (null) when it matches their role, so a later change to the
 * role still reaches them.
 */
export function personSwitchFor(wanted: boolean, roleAllowed: boolean | null): boolean | null {
  return wanted === (roleAllowed ?? false) ? null : wanted;
}
