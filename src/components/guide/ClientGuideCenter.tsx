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
    title: "Create Shop Accounts & Staff Logins",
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
      "Partner Shops can self-register at /register or be onboarded by Central Store HQ in 1 click (individually or via Bulk CSV import), complete with Sub-Dealers and staff logins.",
    example:
      "Create Pokhara Electronics in Gandaki Province with a Rs. 5,00,000 Credit Limit and owner login in one step, or import 100 shops at once using CSV.",
    bullets: [
      "Choose Consignment (Pay on Sale) if a shop pays only after selling dispatched items at POS.",
      "Choose Credit Wholesale if the invoice balance becomes due as soon as stock is dispatched.",
      "In Staff & RBAC (/users), Store Admins and Shopkeepers can create cashiers or Sub-Dealer accounts with optional 4–6 digit Offline POS PINs.",
    ],
    icon: "orgs",
  },
  {
    stepNumber: 2,
    title: "Manage Products with Auto-SKU & 3 Prices",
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
      "Both Central Store HQ and Partner Shops can add products with Retail, Wholesale, and Sub-Dealer prices, reorder thresholds, and VAT %. SKUs generate automatically.",
    example:
      "Add 'Sujata Mixer 900W' under Appliances with Reorder Level 5 — the system generates SKU APPSUJ001 automatically and tracks low-stock alerts.",
    bullets: [
      "Use SERIALIZED mode for high-value electronics/appliances where each unit gets a unique serial QR.",
      "Use BATCH_QUANTITY mode for bulk accessories or cables sold by lot count.",
      "Use Bulk CSV Product Import to load large catalogs quickly and export anytime.",
    ],
    icon: "catalog",
  },
  {
    stepNumber: 3,
    title: "Mint Product QRs & Print Labels (Store & Shops)",
    href: "/barcodes",
    actionLabel: "Open QR & Barcodes",
    allowedRoles: [
      "SUPER_ADMIN",
      "SHOWROOM_ADMIN",
      "DISPATCH_OFFICER",
      "SHOPKEEPER",
    ],
    summary:
      "Central Store HQ and Partner Shops can mint tamper-proof HMAC QR & barcode labels directly into their own active stock, download individual QR PNGs, or print thermal/A4 sheets.",
    example:
      "A shopkeeper self-stocks 20 mixer units in QR & Barcodes, downloads a QR sticker PNG or prints 50×25mm labels, and stock valuation updates immediately.",
    bullets: [
      "Shopkeepers mint directly into their shop's available stock without creating bogus HQ payables.",
      "Store Admins can mint for Central Store HQ or select any Partner Shop.",
      "Print 50×25mm Thermal, 100×60mm Master Carton, or A4 3-Column label sheets — or download individual QR PNGs.",
    ],
    icon: "barcodes",
  },
  {
    stepNumber: 4,
    title: "Dispatch Trucks & Receive Shop Shipments",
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
      "Stage items by camera, USB scanner, or search box, monitor the partner shop's live Credit Limit bar, dispatch shipments, and print the official Nepal Challan Gate Pass.",
    example:
      "Scan 1 Master Carton QR to load 10 units at once, print the Challan, and when the truck arrives the Shopkeeper clicks Receive / Reconcile.",
    bullets: [
      "Credit Limit bar warns immediately if a dispatch pushes a shop past allowed credit exposure.",
      "Print the official ढुवानी चलान gate pass directly from the Manifests tab.",
      "Shopkeepers reconcile received, short, or damaged quantities in 1 click from Manifests.",
    ],
    icon: "dispatch",
  },
  {
    stepNumber: 5,
    title: "Express QR Scan & Offline POS Checkout",
    href: "/pos",
    actionLabel: "Open QR POS & Scanner",
    allowedRoles: ["SUPER_ADMIN", "SHOWROOM_ADMIN", "SHOPKEEPER", "SUB_DEALER"],
    summary:
      "Scan any product QR via laptop/phone camera, image upload, or USB laser gun. Use Express QR Scan & Deduct for instant 1-scan stock & finance updates, or Full Cart Billing.",
    example:
      "In Express QR mode, scanning a sticker immediately deducts 1 unit, posts the sale & profit, updates Store consignment payable only if dispatched by HQ, and prints a receipt.",
    bullets: [
      "Works both online (real-time server deduction) and offline (queued in Dexie until connection returns).",
      "Supports Cash, eSewa, Khalti, Dynamic Merchant QR, Fonepay, ConnectIPS, and Credit sales.",
      "Print 80mm thermal slips or full A4 Nepal Tax Invoices (कर विजक) and export sales to CSV.",
    ],
    icon: "pos",
  },
  {
    stepNumber: 6,
    title: "Manage Stock, Low-Stock Alerts & RMA Returns",
    href: "/inventory",
    actionLabel: "Open Inventory & Stock",
    allowedRoles: [
      "SUPER_ADMIN",
      "SHOWROOM_ADMIN",
      "DISPATCH_OFFICER",
      "PROVINCE_MANAGER",
      "SHOPKEEPER",
      "SUB_DEALER",
    ],
    summary:
      "Monitor stock balances, low-stock and out-of-stock alerts, record Stock-In or physical cycle count adjustments, verify QR authenticity with HMAC forensics, and process RMA returns.",
    example:
      "When an item drops below its Reorder Level, open Inventory & Stock to restock or adjust counts with a full audit reason — negative stock is always blocked.",
    bullets: [
      "Stock Overview tab flags low-stock and out-of-stock SKUs with quick Restock / Adjust actions.",
      "Forensic Inspector checks HMAC checksums and full custody history of any QR code.",
      "RMA Returns & Quarantine updates inventory balances and issues shop credit notes automatically.",
    ],
    icon: "inventory",
  },
  {
    stepNumber: 7,
    title: "Full Financial Center, P&L, Expenses & Online Pay",
    href: "/settlements",
    actionLabel: "Open Finance & Khata",
    allowedRoles: [
      "SUPER_ADMIN",
      "SHOWROOM_ADMIN",
      "PROVINCE_MANAGER",
      "SHOPKEEPER",
      "SUB_DEALER",
    ],
    summary:
      "Track real-time Gross Revenue, COGS, Gross & Net Profit, operating expenses, Cashbook, eSewa/Khalti/Dynamic QR settlements, Dealer Khata statements, and FIFO aging dues.",
    example:
      "A shopkeeper logs monthly rent and freight expenses, pays Store dues via Dynamic Merchant QR or eSewa/Khalti, and prints a signed Khata statement.",
    bullets: [
      "Overview & P&L shows revenue, COGS, gross margin, operating expenses, and payment method cashbook.",
      "Configure real eSewa ID, Khalti ID, Fonepay ID, and Bank details in Payment Settings for Dynamic QRs.",
      "Verify collections, print Payment Receipt Vouchers (भुक्तानी रसिद), and export CSV reports.",
    ],
    icon: "settlements",
  },
  {
    stepNumber: 8,
    title: "Monitor Store Network & Shop Command Center",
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
      "Role-tailored live dashboards: Central Store HQ sees all 7 Provinces, searchable shop leaderboards & network telemetry; Partner Shops see daily sales, profit, low stock, incoming trucks & payables.",
    example:
      "A Shopkeeper opens Dashboard to see today's POS revenue, low-stock alerts, incoming Store shipments, and credit limit utilization at a glance.",
    bullets: [
      "Updates automatically via Supabase Realtime as scans, dispatches, sales, and payments happen.",
      "Central Store HQ can click any of the 7 Provinces or search hundreds of Partner Shops via OrgCombobox.",
      "Partner Shops get 1-click shortcuts straight to QR POS, Minting QRs, Stock Management & Finance.",
    ],
    icon: "dashboard",
  },
  {
    stepNumber: 9,
    title: "Staff Roles, Offline PIN & Workspace Navigation",
    href: "/users",
    actionLabel: "Open Staff & RBAC",
    allowedRoles: ["SUPER_ADMIN", "SHOWROOM_ADMIN", "SHOPKEEPER"],
    summary:
      "Manage Store and Shop staff accounts, reset 4–6 digit Offline POS PINs, use the collapsible desktop sidebar or 5-item mobile bar + Menu drawer, and toggle Light/Dark mode.",
    example:
      "On mobile, tap QR POS, Stock, or Finance in the bottom bar for instant switching, or tap Menu to open every permitted module.",
    bullets: [
      "Desktop sidebar collapses to give extra space for wide financial and stock tables.",
      "Mobile bottom navigation bar + full Menu drawer give all roles access to every authorized screen.",
      "Click Guide in the top header bar anytime to open this Help Guide.",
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
    who: "Central Store Owner / Head (Only 1 in the system)",
    primaryTasks:
      "Full control across Central Store HQ: shops, staff, catalog, bulk QRs, dispatches, POS, stock adjustments, and financial verification.",
  },
  {
    role: "SHOWROOM_ADMIN",
    who: "Senior Store Manager / Head Accountant",
    primaryTasks:
      "Onboards shops & staff (1-click or CSV), manages catalog pricing, mints QRs, verifies payments, and audits Khata accounts.",
  },
  {
    role: "DISPATCH_OFFICER",
    who: "Central Store / Warehouse Loading Desk Staff",
    primaryTasks:
      "Prints QR & Master Carton stickers, scans stock onto trucks, prints Challans, and logs warehouse adjustments/returns.",
  },
  {
    role: "PROVINCE_MANAGER",
    who: "Regional Area Supervisor",
    primaryTasks:
      "Monitors provincial shop stock, low-stock alerts, in-transit manifests, RMA history, and pending receivables.",
  },
  {
    role: "SHOPKEEPER",
    who: "Partner Retail / Wholesale Shop Owner",
    primaryTasks:
      "Manages shop catalog & mints product QRs, receives Store trucks, creates Sub-Dealers & cashiers, runs QR POS, tracks expenses & settles Khata.",
  },
  {
    role: "SUB_DEALER",
    who: "Local Sub-Dealer Counter",
    primaryTasks:
      "Uses Express QR POS & Full Cart (online or offline), checks stock & low-stock alerts, logs expenses, and tracks payables.",
  },
];

const CAPABILITY_HIGHLIGHTS = [
  {
    title: "Dual Central Store HQ & Partner Shop Workspaces",
    badge: "Multi-Tenant",
    description:
      "Central Store HQ oversees all 7 provinces, dispatches, credit limits, and receivables, while every Partner Shop gets its own isolated inventory, QR studio, POS, P&L, and Khata.",
  },
  {
    title: "Express 1-Scan QR POS & Camera/Image Scanning",
    badge: "QR & POS",
    description:
      "Scan via rear phone camera, laptop webcam, USB laser scanner, or uploaded QR image. Express mode deducts stock and updates financial snapshots immediately.",
  },
  {
    title: "Real Nepal Payment Gateways & Dynamic Merchant QR",
    badge: "Payments",
    description:
      "Supports eSewa ePay v2, Khalti ePayment v2, and Dynamic Merchant QRs built directly from each organization's configured eSewa, Khalti, Fonepay, or Bank profile.",
  },
  {
    title: "Complete Inventory Control & Low-Stock Protection",
    badge: "Inventory",
    description:
      "Track Stock-In, cycle count adjustments, Master Cartons, HMAC QR forensics, RMA returns, and real-time reorder alerts with strict negative-stock prevention.",
  },
  {
    title: "80mm / A4 Tax Invoices, Khata Vouchers & CSV Exports",
    badge: "Accounting",
    description:
      "Print 80mm thermal receipts or Nepal A4 Tax Invoices (कर विजक), filter Khata Statements by date, print Payment Vouchers (भुक्तानी रसिद), and export CSVs.",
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
  const [tab, setTab] = useState<"STEPS" | "ROLES" | "HIGHLIGHTS">("STEPS");

  return (
    <div className="space-y-4">
      {/* Greeting Banner & Tab Bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
            Welcome, {fullName} • {ROLE_LABELS[role]}
          </p>
          <p className="mt-0.5 text-sm font-bold text-slate-900">
            Practical Guide — Central Store HQ &amp; Partner Shops
          </p>
          <p className="text-xs text-slate-600">
            Clear daily workflows for inventory, QR POS, dispatch, and financial settlements.
          </p>
        </div>

        <div className="no-print inline-flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-white p-1">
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
            Workflow (9 Steps)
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
            onClick={() => setTab("HIGHLIGHTS")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition",
              tab === "HIGHLIGHTS"
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:text-slate-900"
            )}
          >
            <Sparkles className="h-3.5 w-3.5" />
            Key Features ({CAPABILITY_HIGHLIGHTS.length})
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
                    <strong className="font-bold">Example: </strong>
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
                      Store / Manager Screen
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
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full min-w-[540px] text-left text-xs">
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
                      <td className="whitespace-nowrap px-4 py-3">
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
                Store Admins or Shopkeepers set a <strong>4–6 digit PIN</strong>{" "}
                for each cashier in <strong>Staff &amp; RBAC</strong>. At the
                POS counter, clicking <strong>PIN Lock</strong> secures the
                register without signing out — the cashier can unlock anytime
                even when internet is down.
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs text-slate-700">
              <p className="flex items-center gap-1.5 font-bold text-slate-900">
                <HelpCircle className="h-4 w-4 text-emerald-600" />
                Tenant Isolation &amp; Shop Registration
              </p>
              <p className="mt-1.5 leading-relaxed">
                Strictly <strong>1 Super Admin</strong> manages{" "}
                <strong>Central Store HQ (SRA-HQ-001)</strong>. New Partner
                Shops can self-register at <strong>/register</strong> or be
                onboarded in bulk, while every shop&apos;s stock, staff, QR
                codes, and Khata remain strictly tenant-isolated.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: KEY SYSTEM CAPABILITIES */}
      {tab === "HIGHLIGHTS" && (
        <div className="space-y-3">
          {CAPABILITY_HIGHLIGHTS.map((item, idx) => (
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

  return (
    <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-xs">
      <div className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <BookOpen className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-base font-bold text-slate-900">
                Central Store &amp; Shop ERP — Help Guide
              </h2>
              <p className="truncate text-xs text-slate-500">
                Operations handbook for Central Store HQ &amp; Partner Shops
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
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
              onClick={onClose}
              aria-label="Close Guide"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          <ClientGuideContent
            role={role}
            fullName={fullName}
            onNavigate={onClose}
          />
        </div>

        {/* Modal Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3.5 sm:px-6">
          <p className="text-xs text-slate-500">
            Reopen anytime by clicking <strong>Guide</strong> in the header or
            visiting <strong>Help Guide</strong> in the menu.
          </p>

          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
          >
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
            Close Guide
          </button>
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
          Central Store &amp; Shop ERP — Help Guide
        </h1>
        <p className="mt-0.5 text-xs text-slate-500">
          Practical walkthrough for Central Store HQ, regional warehouses,
          Partner Shops, and Sub-Dealers across Nepal.
        </p>
      </div>
      <button
        type="button"
        onClick={() => window.print()}
        className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
      >
        <Printer className="h-4 w-4" />
        Print Guide
      </button>
    </div>
  );
}
