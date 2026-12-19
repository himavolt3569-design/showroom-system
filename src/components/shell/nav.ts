import {
  ArrowLeftRight, Barcode, Boxes, CalendarClock, ChartColumn, ChartLine, ClipboardCheck, History, House,
  NotebookText, Package, PackageMinus, ReceiptText, ScanBarcode, Settings, ShieldCheck, ShoppingBag, ShoppingCart, SlidersHorizontal,
  Store, Tags, Truck, UserCog, Users, Wallet, type LucideIcon,
} from "lucide-react";
import type { Messages } from "@/lib/i18n";
import type { PermissionKey } from "@/lib/permission-rules";

export type NavKey = keyof Messages["nav"];

/** 1: built in Phase 1 (this phase); 2 and 3: later phases (docs/SPEC-draft.md section 7). */
export type Phase = 1 | 2 | 3;

/**
 * `permissions`: shown only to people with at least one of them (Super Admin has all).
 * "places.many" isn't a real one: menuPermissions() (app-shell.tsx) adds it for
 * people who see stock, while there are two or more places.
 */
export type NavLink = { key: NavKey; href: string; icon: LucideIcon; phase: Phase; permissions?: readonly (PermissionKey | "places.many")[] };
export type NavGroup = { key: NavKey; icon: LucideIcon; children: NavLink[] };
export type NavItem = NavLink | NavGroup;

const PRODUCTS = ["products.view", "products.edit"] as const;
/** Also hidden while suppliers are switched off (Settings → General): app-shell.tsx leaves the key out then. */
const PURCHASE = ["purchase.manage"] as const;

/**
 * The side menu, in the order of the approved Dashboard mockup (AURA layout).
 * Inventory's sub-menu follows the Product Categories mockup. Barcodes and the
 * Settings sub-menu hold Phase 1 pages the mockup has no place for.
 */
export const NAV: NavItem[] = [
  { key: "dashboard", href: "/", icon: House, phase: 1 },
  // "Add and edit shops", or the keys of may_see_shop_money() (T32): they open external shops, read-only (T34).
  { key: "branches", href: "/branches", icon: Store, phase: 1, permissions: ["shops.manage", "shops.sell", "cash.collect", "shops.credit", "sales.cancel", "sales.view_all"] },
  { key: "pos", href: "/pos", icon: ShoppingCart, phase: 1, permissions: ["sales.create"] },
  {
    key: "inventory",
    icon: Package,
    children: [
      { key: "products", href: "/inventory/products", icon: Boxes, phase: 1, permissions: PRODUCTS },
      { key: "categories", href: "/inventory/categories", icon: Tags, phase: 1, permissions: PRODUCTS },
      { key: "stock", href: "/inventory/stock", icon: Package, phase: 1, permissions: ["stock.view", "stock.move"] },
      { key: "transfers", href: "/inventory/transfers", icon: ArrowLeftRight, phase: 1, permissions: ["places.many"] },
      { key: "expiry", href: "/inventory/expiry", icon: CalendarClock, phase: 1, permissions: ["expiry.view"] },
      { key: "writeoffs", href: "/inventory/write-offs", icon: PackageMinus, phase: 1, permissions: ["stock.adjust", "writeoffs.approve"] },
      { key: "counts", href: "/inventory/counts", icon: ClipboardCheck, phase: 1, permissions: ["stock.count", "writeoffs.approve"] },
      { key: "barcodes", href: "/inventory/barcodes", icon: Barcode, phase: 1, permissions: ["barcodes.print"] },
    ],
  },
  { key: "purchase", href: "/purchase", icon: ShoppingBag, phase: 1, permissions: PURCHASE },
  { key: "sales", href: "/sales", icon: ChartColumn, phase: 1, permissions: ["sales.create", "sales.cancel", "sales.view_own", "sales.view_all"] },
  // Step C (T53): every agent's cash and commission.
  { key: "agentMoney", href: "/agent-money", icon: Wallet, phase: 1, permissions: ["cash.view_agents"] },
  { key: "accounting", href: "/accounting", icon: NotebookText, phase: 2 },
  {
    key: "reports",
    icon: ChartLine,
    children: [
      { key: "reportsOverview", href: "/reports", icon: ChartLine, phase: 1 },
      { key: "priceList", href: "/reports/price-list", icon: Tags, phase: 1, permissions: ["pricelist.view"] },
    ],
  },
  { key: "customers", href: "/customers", icon: Users, phase: 3 },
  { key: "suppliers", href: "/suppliers", icon: Truck, phase: 1, permissions: PURCHASE },
  {
    key: "settings",
    icon: Settings,
    children: [
      { key: "general", href: "/settings", icon: SlidersHorizontal, phase: 1 },
      { key: "staff", href: "/settings/staff", icon: UserCog, phase: 1 },
      { key: "permissions", href: "/settings/permissions", icon: ShieldCheck, phase: 1 },
      { key: "records", href: "/settings/records", icon: History, phase: 1 },
    ],
  },
];

/** The phone's bottom tabs (DESIGN-SYSTEM.md section 8): 4 tabs, then "More". */
export const TAB_KEYS: NavKey[] = ["dashboard", "products", "stock", "reportsOverview"];

/**
 * Put in the person's menu permissions by app-shell.tsx for an agent (a live
 * bag, T48): their menu is AGENT_NAV instead of NAV. Not a real permission.
 */
export const AGENT_MENU = "agent";

/** An agent's whole menu (agents design, "His menu"): his Home, his shops, his bills, Price list, Scan. */
export const AGENT_NAV: NavLink[] = [
  { key: "home", href: "/", icon: House, phase: 1 },
  { key: "shops", href: "/branches", icon: Store, phase: 1 },
  { key: "bills", href: "/sales/bills", icon: ReceiptText, phase: 1 },
  { key: "priceList", href: "/reports/price-list", icon: Tags, phase: 1, permissions: ["pricelist.view"] },
  { key: "scan", href: "/scan", icon: ScanBarcode, phase: 1 },
];

/** An agent's phone tabs: the first 4; Scan is in the top bar and under "More". */
export const AGENT_TABS: NavLink[] = AGENT_NAV.slice(0, 4);

/** Pages reached from outside the menu. */
const EXTRA_LINKS: NavLink[] = [
  { key: "guide", href: "/guide", icon: House, phase: 1 },
  { key: "scan", href: "/scan", icon: ScanBarcode, phase: 1 },
];

export const isGroup = (item: NavItem): item is NavGroup => "children" in item;

export const ALL_LINKS: NavLink[] = [
  ...NAV.flatMap((item) => (isGroup(item) ? item.children : [item])),
  ...EXTRA_LINKS,
];

export function findLink(key: NavKey): NavLink {
  const link = ALL_LINKS.find((l) => l.key === key);
  if (!link) throw new Error(`No menu link for "${key}"`);
  return link;
}

/**
 * The menu link to light up for a page: the longest link that is the page or a
 * parent of it. "/" lights up only on the home page.
 */
export function activeHref(pathname: string, links: readonly NavLink[] = ALL_LINKS): string | undefined {
  let best: string | undefined;
  for (const { href } of links) {
    const matches = href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
    if (matches && (!best || href.length > best.length)) best = href;
  }
  return best;
}

/** Whether a menu link shows for someone with these permissions. */
export function canSeeLink(link: NavLink, allowed: readonly string[]): boolean {
  return !link.permissions || link.permissions.some((key) => allowed.includes(key));
}

/** The menu icon of the page at `path` (the longest menu address it starts with). */
export function navIconFor(path: string): LucideIcon | undefined {
  let best: NavLink | undefined;
  for (const item of NAV) {
    for (const link of "children" in item ? item.children : [item]) {
      const hit = link.href === "/" ? path === "/" : path === link.href || path.startsWith(`${link.href}/`);
      if (hit && (!best || link.href.length > best.href.length)) best = link;
    }
  }
  return best?.icon;
}
