"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  HelpCircle,
  KeyRound,
  LayoutDashboard,
  Package,
  Printer,
  QrCode,
  RotateCcw,
  ScanBarcode,
  ShieldCheck,
  Sparkles,
  Truck,
  Users,
  X,
} from "lucide-react";
import { ROLE_BADGE_CLASSES, ROLE_LABELS } from "@/lib/nepal";
import { cn } from "@/lib/utils";
import type { UserRole } from "@/types/database";

export const CURRENT_GUIDE_VERSION = "2026.11.19-v1";
export const GUIDE_STORAGE_KEY = "sra_client_guide_dismissed_version";

interface GuideStep {
  stepNumber: number;
  title: string;
  href: string;
  actionLabel: string;
  allowedRoles: UserRole[];
  summary: string;
  example: string;
  bullets: string[];
  icon:
    | "orgs"
    | "users"
    | "catalog"
    | "barcodes"
    | "dispatch"
    | "pos"
    | "inventory"
    | "settlements"
    | "dashboard";
}

const GUIDE_STEPS: GuideStep[] = [
  {
    stepNumber: 1,
    title: "Add Shops & Staff Logins",
    href: "/organizations",
    actionLabel: "Open Provinces & Shops",
    allowedRoles: [
      "SUPER_ADMIN",
      "SHOWROOM_ADMIN",
      "DISPATCH_OFFICER",
      "PROVINCE_MANAGER",
      "SHOPKEEPER",
    ],
    summary:
      "Register your regional warehouses, Shopkeepers, and Sub-Dealers across all 7 Provinces of Nepal, then create private logins in Staff & RBAC.",
    example:
      "You sign up Pokhara Electronics in Gandaki Province with a Rs. 5,00,000 Credit Limit and set their settlement model to Consignment (Pay on Sale).",
    bullets: [
      "Choose Consignment (Pay on Sale) if a shop pays only after selling items at POS.",
      "Choose Credit Wholesale if the full bill becomes due as soon as stock is dispatched.",
      "Go to Staff & RBAC (/users) to create their email/password and optional 4–6 digit Offline POS PIN.",
    ],
    icon: "orgs",
  },
  {
    stepNumber: 2,
    title: "Add Products with Automatic SKU & 3 Prices",
    href: "/catalog",
    actionLabel: "Open Catalog & Pricing",
    allowedRoles: [
      "SUPER_ADMIN",
      "SHOWROOM_ADMIN",
      "DISPATCH_OFFICER",
      "PROVINCE_MANAGER",
      "SHOPKEEPER",
    ],
    summary:
      "Add showroom products with Retail, Wholesale, and Sub-Dealer prices. SKU codes are generated automatically — no manual typing needed.",
    example:
      "Type 'Sujata Mixer 900W' under 'Appliances' — the system auto-creates SKU APPSUJ001 cleanly without dashes.",
    bullets: [
      "Use SERIALIZED mode for higher-value machines/electronics where every unit needs a unique serial sticker.",
      "Use BATCH_QUANTITY mode for bulk accessories or cables sold by lot count.",
      "See live HQ stock, partner shop stock, and in-transit stock right beside every product.",
    ],
    icon: "catalog",
  },
  {
    stepNumber: 3,
    title: "Generate Barcodes for Many Products & Print Stickers",
    href: "/barcodes",
    actionLabel: "Open Barcode Studio",
    allowedRoles: ["SUPER_ADMIN", "SHOWROOM_ADMIN", "DISPATCH_OFFICER"],
    summary:
      "Create tamper-proof HMAC barcodes across all active products in one click and print 50×25mm, 100×60mm Box QR, or A4 label sheets.",
    example:
      "Click 'Preset: 10 Serial / 100 Lot', check 'Toggle All Box QRs', and click Mint — HQ stock posts automatically and opens your printable stickers.",
    bullets: [
      "Tab 1 (Bulk Mint Generator): Select all products or pick individual SKUs in one batch.",
      "Tab 2 (Thermal Label Sheet): Pick 50×25mm Thermal, 100×60mm Master Carton, or A4 3-Column layout and print.",
      "Tab 3 (Barcode Registry): Filter older barcodes anytime to reprint labels.",
    ],
    icon: "barcodes",
  },
  {
    stepNumber: 4,
    title: "Send Stock on Trucks & Print Official Challan",
    href: "/dispatch",
    actionLabel: "Open Dispatch & Manifests",
    allowedRoles: [
      "SUPER_ADMIN",
      "SHOWROOM_ADMIN",
      "DISPATCH_OFFICER",
      "PROVINCE_MANAGER",
      "SHOPKEEPER",
    ],
    summary:
      "Stage items by camera, USB laser scanner, or search box, watch the shop's Credit Limit bar, and print the Nepal Dispatch Challan & Gate Pass.",
    example:
      "Scan 1 Master Carton QR to load an entire box of 10 mixers at once, enter driver & bilty details, dispatch, and print the Challan.",
    bullets: [
      "The Credit Limit bar turns red if a new shipment pushes a shop past its allowed credit exposure.",
      "Switch to the Manifests tab and click Challan to print the official ढुवानी चलान gate pass.",
      "When the truck arrives at the shop, open Manifests and click Receive / Reconcile to record good, damaged, or short quantities.",
    ],
    icon: "dispatch",
  },
  {
    stepNumber: 5,
    title: "Sell at the Shop Counter (Online or Offline)",
    href: "/pos",
    actionLabel: "Open POS & Scanner",
    allowedRoles: ["SUPER_ADMIN", "SHOWROOM_ADMIN", "SHOPKEEPER", "SUB_DEALER"],
    summary:
      "Fast counter checkout that works even without internet. Switch Retail / Wholesale / Sub-Dealer prices, apply 13% VAT, and print receipts or A4 tax bills.",
    example:
      "Internet goes out at the counter — the cashier keeps scanning and printing 80mm bills; when Wi-Fi returns, all queued sales sync to HQ automatically.",
    bullets: [
      "Even if a truck item is still marked IN_TRANSIT, scanning it at POS auto-receives it when synced.",
      "Click Receipt on any sale to toggle between an 80mm Thermal Slip and a full A4 Tax Invoice (कर विजक).",
      "Click Export Sales CSV anytime to download POS bills to Excel.",
    ],
    icon: "pos",
  },
  {
    stepNumber: 6,
    title: "Verify Authentic Barcodes & Process Returns",
    href: "/inventory",
    actionLabel: "Open Inventory & RMA",
    allowedRoles: [
      "SUPER_ADMIN",
      "SHOWROOM_ADMIN",
      "DISPATCH_OFFICER",
      "PROVINCE_MANAGER",
      "SHOPKEEPER",
      "SUB_DEALER",
    ],
    summary:
      "Verify whether any sticker is genuine using server-side HMAC checks, trace full item history, record returns/damage, and export stock valuation reports.",
    example:
      "A customer brings a faulty unit back — scan it in RMA & Quarantine to return stock and automatically post a credit note on the shop's ledger.",
    bullets: [
      "Forensic Inspector confirms authenticity and shows every warehouse/shop that touched the item.",
      "RMA & Quarantine automatically updates stock balances and reduces shopkeeper payables.",
      "Tab 3 lets you print Inventory Reports or export Stock Snapshots & Ledger Events to CSV.",
    ],
    icon: "inventory",
  },
  {
    stepNumber: 7,
    title: "Manage Khata Balances, Payments & Vouchers",
    href: "/settlements",
    actionLabel: "Open Financial Ledger",
    allowedRoles: [
      "SUPER_ADMIN",
      "SHOWROOM_ADMIN",
      "PROVINCE_MANAGER",
      "SHOPKEEPER",
      "SUB_DEALER",
    ],
    summary:
      "See exact receivables per shop, verify Cash/Bank/Cheque/Fonepay collections, print Dealer Khata Statements & Payment Vouchers, and monitor aging dues.",
    example:
      "A dealer deposits Rs. 1,00,000 via ConnectIPS — Accounts clicks Verify, and prints the official Payment Receipt Voucher (भुक्तानी रसिद).",
    bullets: [
      "Click Statement on any shop to filter by dates, inspect payment history, export CSV, or print the signed Khata Audit.",
      "Click Voucher on any payment collection to print an official Payment Receipt Voucher.",
      "Check Aging Receivables (0–15, 16–30, 31–60, 60+ days) and Export CSV on any tab.",
    ],
    icon: "settlements",
  },
  {
    stepNumber: 8,
    title: "Monitor All 7 Provinces Live",
    href: "/dashboard",
    actionLabel: "Open Command Center",
    allowedRoles: [
      "SUPER_ADMIN",
      "SHOWROOM_ADMIN",
      "DISPATCH_OFFICER",
      "PROVINCE_MANAGER",
      "SHOPKEEPER",
      "SUB_DEALER",
    ],
    summary:
      "Watch live stock on trucks, shop balances, today's POS sales, and pending collections across Koshi to Sudurpashchim in real time.",
    example:
      "Click Madhesh Province on the 7-Province Heatmap to immediately filter all KPIs and the Top-Performing Shopkeepers list to Madhesh.",
    bullets: [
      "Updates automatically in real time as dispatches, POS sales, and payments happen.",
      "Filter simultaneously by Province, District/Municipality, Shopkeeper, and Date Window.",
      "Click Audit on any shop row to jump straight to their financial Khata statement.",
    ],
    icon: "dashboard",
  },
  {
    stepNumber: 9,
    title: "Staff Access, Roles & Daily Speed Tips",
    href: "/users",
    actionLabel: "Open Staff & RBAC",
    allowedRoles: ["SUPER_ADMIN", "SHOWROOM_ADMIN", "SHOPKEEPER"],
    summary:
      "Create and manage staff accounts, reset 4–6 digit Offline POS PINs, collapse the sidebar for wider tables, and switch between Light & Dark mode.",
    example:
      "A cashier forgets their Offline POS PIN — Admin opens Staff & RBAC, clicks Edit on that cashier, and sets a fresh 4–6 digit PIN in seconds.",
    bullets: [
      "Click the collapse button in the left sidebar to widen tables when working on large spreadsheets.",
      "Use the Light / Dark button in the top bar for comfortable day or night viewing.",
      "Click Guide in the top header bar anytime to reopen this help guide.",
    ],
    icon: "users",
  },
];

const ROLE_GUIDE_ROWS: Array<{
  role: UserRole;
  who: string;
  primaryTasks: string;
}> = [
  {
    role: "SUPER_ADMIN",
    who: "Central Showroom Owner / Head (Only 1 in the system)",
    primaryTasks:
      "Full control across HQ: shops, staff, products, bulk barcodes, dispatches, POS, returns, and Khata verification.",
  },
  {
    role: "SHOWROOM_ADMIN",
    who: "Senior Showroom Manager / Head Accountant",
    primaryTasks:
      "Onboards shops & staff, manages catalog pricing, generates barcodes, verifies payments, and audits accounts.",
  },
  {
    role: "DISPATCH_OFFICER",
    who: "Central Warehouse / Loading Desk Staff",
    primaryTasks:
      "Prints barcode & Master Carton stickers, scans items onto trucks, prints Challans, and logs showroom returns.",
  },
  {
    role: "PROVINCE_MANAGER",
    who: "Regional Area Supervisor",
    primaryTasks:
      "Monitors shop inventory, in-transit manifests, RMA history, and pending receivables in their region.",
  },
  {
    role: "SHOPKEEPER",
    who: "Partner Retail / Wholesale Shop Owner",
    primaryTasks:
      "Receives trucks in Dispatch, creates their Sub-Dealers, sells at POS (online/offline), and submits payment proofs.",
  },
  {
    role: "SUB_DEALER",
    who: "Local Sub-Dealer Counter",
    primaryTasks:
      "Uses POS & Scanner (online or offline), checks received barcodes, and views their ledger statements.",
  },
];

const WHATS_NEW_ITEMS = [
  {
    title: "In-Website Guide on Login & Top-Bar Guide Button",
    badge: "Just Added",
    description:
      "This practical guide now pops up automatically on login whenever new features arrive, and stays 1 click away from the Guide button in the top bar or Client Guide in the menu.",
  },
  {
    title: "Super Fast Page Switching",
    badge: "Performance",
    description:
      "Removed slow duplicate database checks on route changes and added smart 60-second session caching, parallel data loading, instant menu highlights, and loading skeletons.",
  },
  {
    title: "Crisp Light/Dark UI & Cleaner Workspaces",
    badge: "UI/UX",
    description:
      "Upgraded fonts for clean aligned numbers, made the left sidebar collapsible, shrank the idle scanner box until Camera Scan is clicked, and organized Barcodes & POS into clean tabs.",
  },
  {
    title: "80mm / A4 Tax Invoices, Khata Statements, Vouchers & Excel CSVs",
    badge: "Accounting & Print",
    description:
      "Print 80mm thermal slips or full Nepal A4 Tax Invoices (कर विजक), filter Dealer Khata Statements by date, print Payment Vouchers (भुक्तानी रसिद), and export CSV files across POS, Settlements & Inventory.",
  },
  {
    title: "Auto-SKU & One-Click Bulk Barcode Generator",
    badge: "Automation",
    description:
      "Product SKUs generate automatically when creating products, and Barcode Studio lets you select all SKUs together with one-click presets & Master Carton QRs.",
  },
];

function StepIcon({ name }: { name: GuideStep["icon"] }) {
  const cls = "h-4 w-4 text-emerald-600";
  switch (name) {
    case "orgs":
      return <ShieldCheck className={cls} />;
    case "users":
      return <Users className={cls} />;
    case "catalog":
      return <Package className={cls} />;
    case "barcodes":
      return <QrCode className={cls} />;
    case "dispatch":
      return <Truck className={cls} />;
    case "pos":
      return <ScanBarcode className={cls} />;
    case "inventory":
      return <RotateCcw className={cls} />;
    case "settlements":
      return <CreditCard className={cls} />;
    case "dashboard":
      return <LayoutDashboard className={cls} />;
  }
}

interface ClientGuideContentProps {
  role: UserRole;
  fullName: string;
  onNavigate?: () => void;
}

export function ClientGuideContent({
  role,
  fullName,
  onNavigate,
}: ClientGuideContentProps) {
  const [tab, setTab] = useState<"STEPS" | "ROLES" | "UPDATES">("STEPS");

  return (
    <div className="space-y-4">
      {/* Greeting Banner & Tab Bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
            Welcome, {fullName} • {ROLE_LABELS[role]}
          </p>
          <p className="mt-0.5 text-sm font-bold text-slate-900">
            Practical Guide to Using Your Showroom &amp; Supply Chain ERP
          </p>
          <p className="text-xs text-slate-600">
            Simple step-by-step instructions with real daily examples.
          </p>
        </div>

        <div className="no-print inline-flex flex-wrap rounded-xl border border-slate-200 bg-white p-1">
          <button
            type="button"
            onClick={() => setTab("STEPS")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition",
              tab === "STEPS"
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:text-slate-900"
            )}
          >
            <BookOpen className="h-3.5 w-3.5" />
            Daily Guide (9 Steps)
          </button>
          <button
            type="button"
            onClick={() => setTab("ROLES")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition",
              tab === "ROLES"
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:text-slate-900"
            )}
          >
            <KeyRound className="h-3.5 w-3.5" />
            Roles &amp; Offline PIN
          </button>
          <button
            type="button"
            onClick={() => setTab("UPDATES")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition",
              tab === "UPDATES"
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:text-slate-900"
            )}
          >
            <Sparkles className="h-3.5 w-3.5" />
            What&apos;s New ({WHATS_NEW_ITEMS.length})
          </button>
        </div>
      </div>

      {/* TAB 1: STEP-BY-STEP PRACTICAL GUIDE */}
      {tab === "STEPS" && (
        <div className="grid gap-3.5 md:grid-cols-2">
          {GUIDE_STEPS.map((step) => {
            const canOpen = step.allowedRoles.includes(role);
            return (
              <div
                key={step.stepNumber}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-900 text-[11px] font-bold text-white">
                        {step.stepNumber}
                      </span>
                      <h3 className="text-sm font-bold text-slate-900">
                        {step.title}
                      </h3>
                    </div>
                    <StepIcon name={step.icon} />
                  </div>

                  <p className="text-xs leading-relaxed text-slate-600">
                    {step.summary}
                  </p>

                  <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-[11px] leading-relaxed text-emerald-900">
                    <strong className="font-bold">Real Example: </strong>
                    {step.example}
                  </div>

                  <ul className="space-y-1 text-xs text-slate-700">
                    {step.bullets.map((b, i) => (
                      <li key={i} className="flex items-start gap-1.5">
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                        <span>{b}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="no-print mt-3.5 flex items-center justify-between border-t border-slate-100 pt-3">
                  <span className="font-mono text-[11px] text-slate-400">
                    {step.href}
                  </span>
                  {canOpen ? (
                    <Link
                      href={step.href}
                      onClick={() => onNavigate?.()}
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-slate-800"
                    >
                      {step.actionLabel}
                      <ArrowRight className="h-3 w-3" />
                    </Link>
                  ) : (
                    <span className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[10px] font-semibold text-slate-500">
                      HQ / Higher Role Screen
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* TAB 2: WHO DOES WHAT & OFFLINE POS PIN */}
      {tab === "ROLES" && (
        <div className="space-y-4">
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Role</th>
                  <th className="px-4 py-2.5">Who Is This Person?</th>
                  <th className="px-4 py-2.5">Main Daily Tasks</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {ROLE_GUIDE_ROWS.map((row) => {
                  const isYou = row.role === role;
                  return (
                    <tr
                      key={row.role}
                      className={cn(isYou && "bg-emerald-50/50")}
                    >
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={cn(
                              "inline-flex rounded-md border px-2 py-0.5 text-[10px] font-bold",
                              ROLE_BADGE_CLASSES[row.role]
                            )}
                          >
                            {ROLE_LABELS[row.role]}
                          </span>
                          {isYou && (
                            <span className="rounded bg-slate-900 px-1.5 py-0.5 text-[9px] font-bold uppercase text-white">
                              You
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-800">
                        {row.who}
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {row.primaryTasks}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="grid gap-3.5 md:grid-cols-2">
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
              <p className="flex items-center gap-1.5 font-bold">
                <KeyRound className="h-4 w-4 text-amber-700" />
                How the Offline POS PIN Works
              </p>
              <p className="mt-1.5 leading-relaxed">
                Admin sets a <strong>4–6 digit PIN</strong> for each cashier in{" "}
                <strong>Staff &amp; RBAC</strong>. At the POS counter, clicking{" "}
                <strong>PIN Lock</strong> secures the register without signing out
                — the cashier can unlock anytime even when the shop&apos;s
                internet is down.
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs text-slate-700">
              <p className="flex items-center gap-1.5 font-bold text-slate-900">
                <HelpCircle className="h-4 w-4 text-emerald-600" />
                Private Internal Security
              </p>
              <p className="mt-1.5 leading-relaxed">
                There is no public sign-up button. Strictly{" "}
                <strong>1 Super Admin</strong> owns{" "}
                <strong>Central Showroom HQ (SRA-HQ-001)</strong>, and only
                Admins or Shopkeepers can create staff or Sub-Dealer logins.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: WHAT'S NEW / RECENT UPDATES */}
      {tab === "UPDATES" && (
        <div className="space-y-3">
          {WHATS_NEW_ITEMS.map((item, idx) => (
            <div
              key={idx}
              className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900">
                  {item.title}
                </h3>
                <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold uppercase text-emerald-700">
                  {item.badge}
                </span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                {item.description}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

interface ClientGuideModalProps {
  open: boolean;
  onClose: () => void;
  role: UserRole;
  fullName: string;
}

export function ClientGuideModal({
  open,
  onClose,
  role,
  fullName,
}: ClientGuideModalProps) {
  if (!open) return null;

  function dismissUntilNextUpdate() {
    try {
      localStorage.setItem(GUIDE_STORAGE_KEY, CURRENT_GUIDE_VERSION);
    } catch {
      // Ignore storage write failure
    }
    onClose();
  }

  function remindNextLogin() {
    try {
      localStorage.removeItem(GUIDE_STORAGE_KEY);
    } catch {
      // Ignore storage removal failure
    }
    onClose();
  }

  return (
    <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-xs">
      <div className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <BookOpen className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Central Showroom ERP — Quick Client Guide
              </h2>
              <p className="text-xs text-slate-500">
                Guide v{CURRENT_GUIDE_VERSION} • Simple English practical instructions
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/guide"
              onClick={onClose}
              className="hidden items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 sm:inline-flex"
            >
              Open Full Page
              <ExternalLink className="h-3.5 w-3.5" />
            </Link>
            <button
              type="button"
              onClick={dismissUntilNextUpdate}
              aria-label="Close Guide"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6">
          <ClientGuideContent
            role={role}
            fullName={fullName}
            onNavigate={dismissUntilNextUpdate}
          />
        </div>

        {/* Modal Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-6 py-3.5">
          <p className="text-xs text-slate-500">
            Reopen anytime by clicking <strong>Guide</strong> in the top header
            or visiting <strong>Client Guide &amp; Help</strong>.
          </p>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={remindNextLogin}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
            >
              Remind Me Next Login
            </button>
            <button
              type="button"
              onClick={dismissUntilNextUpdate}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
            >
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
              Got It — Hide Until Next Update
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function ClientGuidePrintHeader() {
  return (
    <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div>
        <h1 className="flex items-center gap-2 text-lg font-bold text-slate-900">
          <BookOpen className="h-5 w-5 text-emerald-600" />
          Client User Guide &amp; Practical Handbook
        </h1>
        <p className="mt-0.5 text-xs text-slate-500">
          Simple-English walkthrough for Central Showroom HQ, warehouses,
          shopkeepers, and sub-dealers across Nepal.
        </p>
      </div>
      <button
        type="button"
        onClick={() => window.print()}
        className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
      >
        <Printer className="h-4 w-4" />
        Print Client Guide
      </button>
    </div>
  );
}
