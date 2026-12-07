"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BookOpen,
  Building2,
  CreditCard,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  QrCode,
  ScanBarcode,
  ShieldCheck,
  Sun,
  Truck,
  Users,
  X,
} from "lucide-react";
import { signOutAction } from "@/app/actions/auth";
import { ClientGuideModal } from "@/components/guide/ClientGuideCenter";
import {
  ROLE_BADGE_CLASSES,
  ROLE_LABELS,
  getBikramSambatParts,
} from "@/lib/nepal";
import { clearOfflineStoreForSignOut } from "@/lib/offline/syncEngine";
import { cn } from "@/lib/utils";
import type { OrganizationRow, ProvinceRow, UserRole } from "@/types/database";

type NavSection = "OVERVIEW" | "OPERATIONS" | "FINANCE";

const SECTION_LABELS: Record<NavSection, string> = {
  OVERVIEW: "Overview & Network",
  OPERATIONS: "Operations & POS",
  FINANCE: "Catalog & Finance",
};

interface NavItem {
  href: string;
  label: string;
  mobileLabel: string;
  section: NavSection;
  icon:
    | "dashboard"
    | "orgs"
    | "users"
    | "guide"
    | "catalog"
    | "barcodes"
    | "dispatch"
    | "pos"
    | "inventory"
    | "settlements";
  roles: UserRole[];
}

const NAV_ITEMS: NavItem[] = [
  {
    href: "/dashboard",
    label: "Command Center",
    mobileLabel: "Home",
    section: "OVERVIEW",
    icon: "dashboard",
    roles: [
      "SUPER_ADMIN",
      "SHOWROOM_ADMIN",
      "DISPATCH_OFFICER",
      "PROVINCE_MANAGER",
      "SHOPKEEPER",
      "SUB_DEALER",
    ],
  },
  {
    href: "/organizations",
    label: "Provinces & Shops",
    mobileLabel: "Shops",
    section: "OVERVIEW",
    icon: "orgs",
    roles: [
      "SUPER_ADMIN",
      "SHOWROOM_ADMIN",
      "DISPATCH_OFFICER",
      "PROVINCE_MANAGER",
      "SHOPKEEPER",
    ],
  },
  {
    href: "/users",
    label: "Staff & RBAC",
    mobileLabel: "Staff",
    section: "OVERVIEW",
    icon: "users",
    roles: ["SUPER_ADMIN", "SHOWROOM_ADMIN", "SHOPKEEPER"],
  },
  {
    href: "/guide",
    label: "Help Guide",
    mobileLabel: "Guide",
    section: "OVERVIEW",
    icon: "guide",
    roles: [
      "SUPER_ADMIN",
      "SHOWROOM_ADMIN",
      "DISPATCH_OFFICER",
      "PROVINCE_MANAGER",
      "SHOPKEEPER",
      "SUB_DEALER",
    ],
  },
  {
    href: "/pos",
    label: "QR POS & Scanner",
    mobileLabel: "QR POS",
    section: "OPERATIONS",
    icon: "pos",
    roles: ["SUPER_ADMIN", "SHOWROOM_ADMIN", "SHOPKEEPER", "SUB_DEALER"],
  },
  {
    href: "/dispatch",
    label: "Dispatch & Manifests",
    mobileLabel: "Dispatch",
    section: "OPERATIONS",
    icon: "dispatch",
    roles: [
      "SUPER_ADMIN",
      "SHOWROOM_ADMIN",
      "DISPATCH_OFFICER",
      "PROVINCE_MANAGER",
      "SHOPKEEPER",
    ],
  },
  {
    href: "/inventory",
    label: "Inventory & Stock",
    mobileLabel: "Stock",
    section: "OPERATIONS",
    icon: "inventory",
    roles: [
      "SUPER_ADMIN",
      "SHOWROOM_ADMIN",
      "DISPATCH_OFFICER",
      "PROVINCE_MANAGER",
      "SHOPKEEPER",
      "SUB_DEALER",
    ],
  },
  {
    href: "/catalog",
    label: "Catalog & Pricing",
    mobileLabel: "Catalog",
    section: "FINANCE",
    icon: "catalog",
    roles: [
      "SUPER_ADMIN",
      "SHOWROOM_ADMIN",
      "DISPATCH_OFFICER",
      "PROVINCE_MANAGER",
      "SHOPKEEPER",
    ],
  },
  {
    href: "/barcodes",
    label: "QR & Barcodes",
    mobileLabel: "QR",
    section: "FINANCE",
    icon: "barcodes",
    roles: [
      "SUPER_ADMIN",
      "SHOWROOM_ADMIN",
      "DISPATCH_OFFICER",
      "SHOPKEEPER",
    ],
  },
  {
    href: "/settlements",
    label: "Finance & Khata",
    mobileLabel: "Finance",
    section: "FINANCE",
    icon: "settlements",
    roles: [
      "SUPER_ADMIN",
      "SHOWROOM_ADMIN",
      "PROVINCE_MANAGER",
      "SHOPKEEPER",
      "SUB_DEALER",
    ],
  },
];

// Order of preference for the 4 fixed links in the 5-item mobile bottom bar (5th item is Menu)
const MOBILE_PRIMARY_PRIORITY = [
  "/dashboard",
  "/pos",
  "/inventory",
  "/settlements",
  "/dispatch",
  "/barcodes",
] as const;

const MOBILE_DISPLAY_ORDER: Record<string, number> = {
  "/dashboard": 1,
  "/pos": 2,
  "/dispatch": 3,
  "/inventory": 4,
  "/settlements": 5,
  "/barcodes": 6,
};

function NavIcon({
  name,
  className,
}: {
  name: NavItem["icon"];
  className?: string;
}) {
  switch (name) {
    case "dashboard":
      return <LayoutDashboard className={className} />;
    case "orgs":
      return <Building2 className={className} />;
    case "users":
      return <Users className={className} />;
    case "guide":
      return <BookOpen className={className} />;
    case "catalog":
      return <Package className={className} />;
    case "barcodes":
      return <QrCode className={className} />;
    case "dispatch":
      return <Truck className={className} />;
    case "pos":
      return <ScanBarcode className={className} />;
    case "inventory":
      return <History className={className} />;
    case "settlements":
      return <CreditCard className={className} />;
  }
}

interface AppShellProps {
  children: React.ReactNode;
  userId?: string;
  fullName: string;
  email: string | null;
  role: UserRole;
  organization: OrganizationRow | null;
  province: ProvinceRow | null;
}

export function AppShell({
  children,
  userId: _userId,
  fullName,
  email,
  role,
  organization,
  province,
}: AppShellProps) {
  const pathname = usePathname();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [eyeTheme, setEyeTheme] = useState<"light" | "dark">("light");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const [guideModalOpen, setGuideModalOpen] = useState(false);

  useEffect(() => {
    setPendingHref(null);
    setMobileMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("sra_eye_comfort_theme");
      if (saved === "dark" || saved === "light") {
        setEyeTheme(saved);
        document.documentElement.dataset.theme = saved;
      }
      const savedCollapse = localStorage.getItem("sra_sidebar_collapsed");
      if (savedCollapse === "true") {
        setSidebarCollapsed(true);
      }
    } catch {
      // Ignore storage access errors
    }
  }, []);

  // Purge stale Service Worker static caches (v1/v2) so fresh layout bundles load immediately
  useEffect(() => {
    if (typeof window === "undefined") return;

    const cleanupStaleSwCaches = async () => {
      try {
        if ("serviceWorker" in navigator) {
          const regs = await navigator.serviceWorker.getRegistrations();
          await Promise.all(
            regs.map((reg) => reg.update().catch(() => undefined))
          );
        }

        if ("caches" in window) {
          const keys = await window.caches.keys();
          const legacyKeys = keys.filter(
            (k) =>
              k === "showroom-erp-offline-v1" || k === "showroom-erp-offline-v2"
          );
          if (legacyKeys.length > 0) {
            await Promise.all(legacyKeys.map((k) => window.caches.delete(k)));
            if (sessionStorage.getItem("sra_sw_v3_reloaded") !== "1") {
              sessionStorage.setItem("sra_sw_v3_reloaded", "1");
              window.location.reload();
            }
          }
        }
      } catch {
        // Ignore CacheStorage or SW cleanup errors in restricted browsers
      }
    };

    void cleanupStaleSwCaches();
  }, []);

  function toggleEyeTheme() {
    const next = eyeTheme === "light" ? "dark" : "light";
    setEyeTheme(next);
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem("sra_eye_comfort_theme", next);
    } catch {
      // Ignore storage errors
    }
  }

  function toggleSidebarCollapse() {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("sra_sidebar_collapsed", String(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }

  const visibleNav = useMemo(
    () => NAV_ITEMS.filter((item) => item.roles.includes(role)),
    [role]
  );

  const mobileBottomItems = useMemo(() => {
    const byHref = new Map(visibleNav.map((item) => [item.href, item]));
    const picked: NavItem[] = [];
    for (const href of MOBILE_PRIMARY_PRIORITY) {
      const item = byHref.get(href);
      if (item) {
        picked.push(item);
      }
      if (picked.length === 4) break;
    }
    return picked.sort(
      (a, b) =>
        (MOBILE_DISPLAY_ORDER[a.href] ?? 99) -
        (MOBILE_DISPLAY_ORDER[b.href] ?? 99)
    );
  }, [visibleNav]);

  const groupedSections: NavSection[] = ["OVERVIEW", "OPERATIONS", "FINANCE"];
  const quickActionRoutes = useMemo(
    () =>
      [
        { href: "/pos", label: "QR POS", icon: "pos" as const },
        { href: "/dispatch", label: "Dispatch", icon: "dispatch" as const },
        { href: "/barcodes", label: "QR Codes", icon: "barcodes" as const },
      ].filter((q) => visibleNav.some((n) => n.href === q.href)),
    [visibleNav]
  );

  const bs = getBikramSambatParts();
  const activePath = pendingHref ?? pathname;

  function isRouteActive(href: string): boolean {
    return activePath === href || activePath.startsWith(`${href}/`);
  }

  function handleNavClick(href: string) {
    if (pathname !== href) {
      setPendingHref(href);
    }
  }

  async function handleClientSignOut() {
    await clearOfflineStoreForSignOut().catch(() => undefined);
    await signOutAction();
  }

  return (
    <div className="flex min-h-screen w-full overflow-x-clip bg-slate-50/70 text-slate-900 print:block">
      {/* Instant Route Switch Progress Indicator */}
      {pendingHref !== null && (
        <div
          aria-hidden="true"
          className="no-print fixed inset-x-0 top-0 z-50 h-0.5 overflow-hidden bg-emerald-500/20"
        >
          <div className="h-full w-full origin-left animate-pulse bg-emerald-500" />
        </div>
      )}

      {/* Collapsible Desktop Sidebar for All Roles (Central Store HQ & Partner Shops) */}
      <aside
        className={cn(
          "no-print sticky top-0 z-30 hidden h-screen shrink-0 flex-col border-r border-slate-800/90 bg-slate-950 text-slate-100 transition-all duration-200 lg:flex",
          sidebarCollapsed ? "w-16" : "w-64"
        )}
      >
        <div
          className={cn(
            "flex h-14 items-center border-b border-slate-800/90",
            sidebarCollapsed ? "justify-center px-2" : "justify-between px-4"
          )}
        >
          <Link
            href="/dashboard"
            onClick={() => handleNavClick("/dashboard")}
            title="Central Store & Shop ERP"
            className="flex min-w-0 items-center gap-2.5"
          >
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/30">
              <ShieldCheck className="h-4 w-4" />
            </div>
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <p className="truncate text-xs font-bold tracking-tight text-white">
                  Central Store ERP
                </p>
                <p className="truncate text-[10px] font-medium text-slate-400">
                  {organization?.code ?? "SRA-HQ-001"} • Nepal
                </p>
              </div>
            )}
          </Link>

          {!sidebarCollapsed && (
            <button
              type="button"
              onClick={toggleSidebarCollapse}
              title="Collapse Sidebar"
              className="rounded-md p-1.5 text-slate-400 transition hover:bg-slate-900 hover:text-white"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          )}
        </div>

        <nav className="flex-1 space-y-4 overflow-y-auto px-2.5 py-4">
          {groupedSections.map((sectionKey) => {
            const items = visibleNav.filter(
              (item) => item.section === sectionKey
            );
            if (items.length === 0) return null;
            return (
              <div key={sectionKey} className="space-y-1">
                {!sidebarCollapsed ? (
                  <p className="px-2.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    {SECTION_LABELS[sectionKey]}
                  </p>
                ) : (
                  <div className="mx-2 my-1 border-t border-slate-800/80" />
                )}

                {items.map((item) => {
                  const active = isRouteActive(item.href);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => handleNavClick(item.href)}
                      title={sidebarCollapsed ? item.label : undefined}
                      className={cn(
                        "flex items-center rounded-lg text-[13px] font-medium transition",
                        sidebarCollapsed
                          ? "justify-center p-2.5"
                          : "justify-between px-2.5 py-2",
                        active
                          ? "bg-emerald-600 text-white shadow-sm"
                          : "text-slate-300 hover:bg-slate-900 hover:text-white"
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <NavIcon name={item.icon} className="h-4 w-4 shrink-0" />
                        {!sidebarCollapsed && (
                          <span className="truncate">{item.label}</span>
                        )}
                      </span>
                    </Link>
                  );
                })}
              </div>
            );
          })}
        </nav>

        <div className="border-t border-slate-800/90 p-2.5">
          {sidebarCollapsed ? (
            <div className="flex flex-col items-center gap-2">
              <button
                type="button"
                onClick={toggleSidebarCollapse}
                title="Expand Sidebar"
                className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-900 hover:text-white"
              >
                <PanelLeftOpen className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => void handleClientSignOut()}
                title={`Sign Out (${fullName})`}
                className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-900 hover:text-white"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <div className="rounded-xl bg-slate-900/90 p-3 ring-1 ring-slate-800">
              <p className="truncate text-xs font-semibold text-white">
                {fullName}
              </p>
              <p className="truncate text-[11px] text-slate-400">{email}</p>
              <div className="mt-2 flex items-center justify-between gap-2">
                <span className="inline-flex rounded-md border border-slate-700 bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                  {ROLE_LABELS[role]}
                </span>
                <button
                  type="button"
                  onClick={() => void handleClientSignOut()}
                  title="Sign Out"
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-300 transition hover:bg-slate-800 hover:text-white"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Exit
                </button>
              </div>
            </div>
          )}
        </div>
      </aside>

      {/* Main Content Wrapper */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Slim Top Utility Header */}
        <header className="no-print sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
          <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-2 px-3 sm:gap-3 sm:px-6">
            <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
              <button
                type="button"
                onClick={() => setMobileMenuOpen((v) => !v)}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 lg:hidden"
                aria-label="Toggle Menu"
                aria-expanded={mobileMenuOpen}
              >
                {mobileMenuOpen ? (
                  <X className="h-4 w-4" />
                ) : (
                  <Menu className="h-4 w-4" />
                )}
              </button>

              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="truncate text-sm font-bold tracking-tight text-slate-900">
                    {organization?.name ?? "Central Store Network"}
                  </span>
                  <span
                    className={cn(
                      "hidden shrink-0 rounded-md border px-2 py-0.5 text-[10px] font-semibold sm:inline-flex",
                      ROLE_BADGE_CLASSES[role]
                    )}
                  >
                    {ROLE_LABELS[role]}
                  </span>
                </div>
                <p className="truncate text-[11px] text-slate-500">
                  {province ? `${province.name_en} (${province.code})` : "All Nepal"}{" "}
                  •{" "}
                  <span className="font-mono">
                    {organization?.code ?? "N/A"}
                  </span>
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              {/* Quick Action Pills */}
              {quickActionRoutes.length > 0 && (
                <div className="hidden items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-0.5 md:flex">
                  {quickActionRoutes.map((q) => {
                    const active = isRouteActive(q.href);
                    return (
                      <Link
                        key={q.href}
                        href={q.href}
                        onClick={() => handleNavClick(q.href)}
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold transition",
                          active
                            ? "bg-slate-900 text-white shadow-xs"
                            : "text-slate-600 hover:bg-white hover:text-slate-900"
                        )}
                      >
                        <NavIcon name={q.icon} className="h-3 w-3" />
                        {q.label}
                      </Link>
                    );
                  })}
                </div>
              )}

              <div className="hidden items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-right xl:flex">
                <span className="text-[11px] font-semibold text-slate-800">
                  {bs.formatted} BS
                </span>
                <span className="text-slate-300">•</span>
                <span className="text-[11px] font-medium text-slate-500">
                  {bs.fiscalYear}
                </span>
              </div>

              <button
                type="button"
                onClick={() => setGuideModalOpen(true)}
                title="Open Help Guide"
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100"
              >
                <BookOpen className="h-3.5 w-3.5 text-emerald-600" />
                <span className="hidden sm:inline">Guide</span>
              </button>

              <button
                type="button"
                onClick={toggleEyeTheme}
                title={
                  eyeTheme === "dark"
                    ? "Switch to Crisp Light Mode"
                    : "Switch to High-Contrast Dark Mode"
                }
                aria-label={
                  eyeTheme === "dark"
                    ? "Switch to Crisp Light Mode"
                    : "Switch to High-Contrast Dark Mode"
                }
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
              >
                {eyeTheme === "dark" ? (
                  <>
                    <Sun className="h-3.5 w-3.5 text-amber-400" />
                    <span className="hidden lg:inline">Light</span>
                  </>
                ) : (
                  <>
                    <Moon className="h-3.5 w-3.5 text-slate-600" />
                    <span className="hidden lg:inline">Dark</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Mobile Slide-Down Navigation Drawer (All Roles, All Permitted Routes) */}
          {mobileMenuOpen && (
            <div className="max-h-[calc(100vh-8rem)] overflow-y-auto border-t border-slate-800 bg-slate-950 px-4 py-3 text-slate-100 shadow-xl lg:hidden">
              <nav className="space-y-3">
                {groupedSections.map((sectionKey) => {
                  const items = visibleNav.filter(
                    (item) => item.section === sectionKey
                  );
                  if (items.length === 0) return null;
                  return (
                    <div key={sectionKey} className="space-y-1">
                      <p className="px-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        {SECTION_LABELS[sectionKey]}
                      </p>
                      <div className="grid gap-1 sm:grid-cols-2">
                        {items.map((item) => {
                          const active = isRouteActive(item.href);
                          return (
                            <Link
                              key={item.href}
                              href={item.href}
                              onClick={() => {
                                setMobileMenuOpen(false);
                                handleNavClick(item.href);
                              }}
                              className={cn(
                                "flex items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition",
                                active
                                  ? "bg-emerald-600 text-white"
                                  : "text-slate-300 hover:bg-slate-900 hover:text-white"
                              )}
                            >
                              <span className="flex items-center gap-2.5">
                                <NavIcon name={item.icon} className="h-4 w-4 shrink-0" />
                                <span className="truncate">{item.label}</span>
                              </span>
                            </Link>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </nav>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 pt-3">
                <div className="min-w-0 text-xs">
                  <p className="truncate font-semibold text-white">{fullName}</p>
                  <p className="truncate text-slate-400">
                    {ROLE_LABELS[role]} • {bs.formatted} BS
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleClientSignOut()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-700"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign Out
                </button>
              </div>
            </div>
          )}
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 px-3 py-4 pb-24 sm:px-6 sm:py-5 lg:pb-8 print:max-w-none print:p-0">
          {children}
        </main>
      </div>

      {/* 5-Item Fixed Mobile Bottom Bar for All Roles (4 Primary Links + Menu Drawer Toggle) */}
      <nav
        aria-label="Mobile Navigation"
        className="no-print fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur lg:hidden"
      >
        <div className="grid grid-cols-5 gap-1 px-1.5 py-1.5">
          {mobileBottomItems.map((item) => {
            const active = isRouteActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => {
                  setMobileMenuOpen(false);
                  handleNavClick(item.href);
                }}
                className={cn(
                  "flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-lg border border-transparent py-1.5 text-[10px] font-semibold transition",
                  active
                    ? "bg-slate-900 text-white"
                    : "text-slate-600 hover:bg-slate-100"
                )}
              >
                <NavIcon name={item.icon} className="h-4 w-4 shrink-0" />
                <span className="w-full truncate px-0.5 text-center">
                  {item.mobileLabel}
                </span>
              </Link>
            );
          })}

          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label="Open Full Menu"
            aria-expanded={mobileMenuOpen}
            className={cn(
              "flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-lg py-1.5 text-[10px] font-semibold transition",
              mobileMenuOpen
                ? "bg-emerald-600 text-white"
                : "text-slate-600 hover:bg-slate-100"
            )}
          >
            {mobileMenuOpen ? (
              <X className="h-4 w-4 shrink-0" />
            ) : (
              <Menu className="h-4 w-4 shrink-0" />
            )}
            <span className="truncate">Menu</span>
          </button>
        </div>
      </nav>

      {/* Manual Help Guide Modal (Opened only via Header Guide Button) */}
      <ClientGuideModal
        open={guideModalOpen}
        onClose={() => setGuideModalOpen(false)}
        role={role}
        fullName={fullName}
      />
    </div>
  );
}
