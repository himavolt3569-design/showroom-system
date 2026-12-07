"use client";

import { useActionState, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowDownRight,
  ArrowUpRight,
  Banknote,
  Building2,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Download,
  ExternalLink,
  FileText,
  Landmark,
  Loader2,
  Plus,
  Printer,
  QrCode,
  Receipt,
  Search,
  Settings,
  ShieldCheck,
  Smartphone,
  Trash2,
  TrendingUp,
  Wallet,
  X,
  XCircle,
} from "lucide-react";
import {
  confirmDynamicQrSettlementAction,
  deleteShopExpenseAction,
  recordPaymentCollectionAction,
  recordShopExpenseAction,
  saveShopPaymentProfileAction,
  verifyPaymentCollectionAction,
  type SettlementActionResult,
} from "@/app/actions/settlements";
import { OrgCombobox, type OrgComboboxOption } from "@/components/ui/OrgCombobox";
import {
  EXPENSE_CATEGORY_BADGE_CLASSES,
  EXPENSE_CATEGORY_LABELS,
  GATEWAY_PROVIDER_LABELS,
  PAYMENT_METHOD_LABELS,
  PRICE_TIER_LABELS,
  SETTLEMENT_MODE_LABELS,
  formatNPR,
  getCurrentNepalFiscalYear,
  toBikramSambat,
} from "@/lib/nepal";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import type {
  ExpenseCategory,
  FinancialSettlementLedgerRow,
  OrganizationRow,
  PaymentCollectionRow,
  PaymentGatewayTransactionRow,
  PaymentMethod,
  ProvinceRow,
  SalesTransactionRow,
  ShopExpenseRow,
  ShopFinancialSnapshotRow,
  ShopPaymentProfileRow,
  UserRole,
} from "@/types/database";

export type FinanceTab =
  | "OVERVIEW"
  | "ACCOUNTS"
  | "PAYMENTS"
  | "EXPENSES"
  | "SETTINGS";

export type DateWindow = "TODAY" | "7D" | "30D" | "ALL";
type QrRailOption =
  | "AUTO"
  | "FONEPAY"
  | "NEPALPAY"
  | "ESEWA"
  | "KHALTI"
  | "BANK_TRANSFER";

interface PaymentNotice {
  status: string;
  provider?: string;
  tx?: string;
  reason?: string;
}

interface GatewayStatusSummary {
  esewaConfigured: boolean;
  esewaEnv: "sandbox" | "production";
  khaltiConfigured: boolean;
  khaltiEnv: "sandbox" | "production";
}

interface DynamicQrResult {
  ok: boolean;
  profileMissing?: boolean;
  transactionUuid: string | null;
  rail?: string;
  merchantName?: string;
  accountId?: string;
  receiverOrgId?: string;
  receiverOrgName?: string | null;
  amount?: number;
  reference?: string;
  payload: string | null;
  qrDataUrl: string | null;
  bankDetails?: {
    bankName: string | null;
    accountName: string | null;
    accountNumber: string | null;
    branch: string | null;
  } | null;
  error?: string;
}

interface SettlementsManagerProps {
  currentRole: UserRole;
  currentOrgId: string;
  initialShopId?: string;
  initialTab?: string;
  initialPaymentNotice?: PaymentNotice | null;
  hqOrg: OrganizationRow | null;
  provinces: ProvinceRow[];
  organizations: OrganizationRow[];
  financialSnapshots: ShopFinancialSnapshotRow[];
  ledgerEntries: FinancialSettlementLedgerRow[];
  paymentCollections: PaymentCollectionRow[];
  salesTransactions: SalesTransactionRow[];
  shopExpenses: ShopExpenseRow[];
  shopPaymentProfiles: ShopPaymentProfileRow[];
  gatewayTransactions: PaymentGatewayTransactionRow[];
  gatewayStatus: GatewayStatusSummary;
}

const initialResult: SettlementActionResult = { ok: false };
const NST_OFFSET_MS = 345 * 60 * 1000;

const ALL_PAYMENT_METHODS: PaymentMethod[] = [
  "CASH",
  "FONEPAY",
  "ESEWA_KHALTI",
  "CONNECT_IPS",
  "BANK_TRANSFER",
  "CHEQUE",
];

const ALL_EXPENSE_CATEGORIES: ExpenseCategory[] = [
  "RENT",
  "SALARY",
  "UTILITIES",
  "TRANSPORT_FREIGHT",
  "PACKAGING_SUPPLIES",
  "MARKETING",
  "MAINTENANCE",
  "OTHER",
];

const REJECT_PRESETS = [
  "Invalid UTR / Reference number",
  "Insufficient funds / Cheque dishonoured",
  "Amount mismatch with bank statement",
  "Duplicate collection submission",
];

function toNstDateKey(isoString: string): string {
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) return "";
  return new Date(parsed.getTime() + NST_OFFSET_MS).toISOString().slice(0, 10);
}

function getNstTodayKey(): string {
  return new Date(Date.now() + NST_OFFSET_MS).toISOString().slice(0, 10);
}

function shiftNstDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const utc = Date.UTC(y, m - 1, d + deltaDays);
  return new Date(utc).toISOString().slice(0, 10);
}

function matchesDateWindow(isoString: string, window: DateWindow): boolean {
  if (window === "ALL") return true;
  const key = toNstDateKey(isoString);
  if (!key) return false;
  const today = getNstTodayKey();
  if (window === "TODAY") return key === today;
  if (window === "7D") return key >= shiftNstDateKey(today, -6);
  return key >= shiftNstDateKey(today, -29);
}

function downloadCsvFile(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number | null | undefined>>
) {
  const escapeCell = (val: string | number | null | undefined) => {
    const str = String(val ?? "");
    return `"${str.replace(/"/g, '""')}"`;
  };
  const csv = [
    headers.join(","),
    ...rows.map((r) => r.map(escapeCell).join(",")),
  ].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function resolveInitialTab(
  rawTab: string | undefined,
  paymentNotice: PaymentNotice | null | undefined
): FinanceTab {
  if (paymentNotice?.status) return "PAYMENTS";
  const normalized = rawTab?.trim().toUpperCase();
  if (normalized === "ACCOUNTS") return "ACCOUNTS";
  if (normalized === "PAYMENTS" || normalized === "VERIFICATION") {
    return "PAYMENTS";
  }
  if (normalized === "EXPENSES") return "EXPENSES";
  if (normalized === "SETTINGS" || normalized === "AGING") return "SETTINGS";
  return "OVERVIEW";
}

function formatDateTimeNst(isoString: string): string {
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) return "—";
  return parsed.toLocaleString("en-GB", {
    timeZone: "Asia/Kathmandu",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function SettlementsManager({
  currentRole,
  currentOrgId,
  initialShopId,
  initialTab,
  initialPaymentNotice,
  hqOrg,
  provinces,
  organizations,
  financialSnapshots,
  ledgerEntries,
  paymentCollections,
  salesTransactions,
  shopExpenses,
  shopPaymentProfiles,
  gatewayTransactions,
  gatewayStatus,
}: SettlementsManagerProps) {
  const router = useRouter();
  const isHqAdmin =
    currentRole === "SUPER_ADMIN" || currentRole === "SHOWROOM_ADMIN";
  const canVerify =
    isHqAdmin || currentRole === "SHOPKEEPER";
  const isSelfScopedShop =
    currentRole === "SHOPKEEPER" || currentRole === "SUB_DEALER";

  const [activeTab, setActiveTab] = useState<FinanceTab>(() =>
    resolveInitialTab(initialTab, initialPaymentNotice)
  );
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [paymentNotice, setPaymentNotice] = useState<PaymentNotice | null>(
    initialPaymentNotice ?? null
  );

  // Overview & P&L filters + pagination
  const [dateWindow, setDateWindow] = useState<DateWindow>("30D");
  const [overviewShopFilter, setOverviewShopFilter] = useState<string>("ALL");
  const [salesPage, setSalesPage] = useState(1);
  const [salesPageSize, setSalesPageSize] = useState(25);

  // Shop Accounts & Khata filters + pagination
  const [search, setSearch] = useState("");
  const [provinceFilter, setProvinceFilter] = useState("ALL");
  const [modeFilter, setModeFilter] = useState("ALL");
  const [accountsPage, setAccountsPage] = useState(1);
  const [accountsPageSize, setAccountsPageSize] = useState(25);

  // Verification Queue filter & in-app rejection modal
  const [queueStatusFilter, setQueueStatusFilter] = useState<
    "ALL" | "PENDING_VERIFICATION" | "VERIFIED" | "REJECTED_OR_BOUNCED"
  >("ALL");
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = useState<{
    collection: PaymentCollectionRow;
    decision: "REJECTED" | "BOUNCED";
  } | null>(null);
  const [rejectReasonInput, setRejectReasonInput] = useState("");
  const [rejectError, setRejectError] = useState<string | null>(null);

  // Manual Collection Modal
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [paymentPayerId, setPaymentPayerId] = useState<string>("");

  // Online Gateway / Dynamic Merchant QR State (inline Tab 3 + modal launcher)
  const [gatewayModalOpen, setGatewayModalOpen] = useState(false);
  const [gatewayPayerId, setGatewayPayerId] = useState<string>("");
  const [gatewayReceiverId, setGatewayReceiverId] = useState<string>("");
  const [gatewayAmount, setGatewayAmount] = useState<string>("");
  const [gatewayReference, setGatewayReference] = useState<string>("");
  const [gatewayQrRail, setGatewayQrRail] = useState<QrRailOption>("AUTO");
  const [gatewayBusy, setGatewayBusy] = useState<
    "ESEWA" | "KHALTI" | "DYNAMIC_QR" | "CONFIRM_QR" | "CANCEL_QR" | null
  >(null);
  const [gatewayError, setGatewayError] = useState<string | null>(null);
  const [activeDynamicQr, setActiveDynamicQr] =
    useState<DynamicQrResult | null>(null);
  const [qrConfirmRefId, setQrConfirmRefId] = useState("");
  const [qrConfirmNotes, setQrConfirmNotes] = useState("");

  // Statement & Voucher Modals
  const [statementShopId, setStatementShopId] = useState<string | null>(
    initialShopId ?? null
  );
  const [statementFromDate, setStatementFromDate] = useState("");
  const [statementToDate, setStatementToDate] = useState("");
  const [statementTypeFilter, setStatementTypeFilter] = useState("ALL");
  const [activeVoucherCollection, setActiveVoucherCollection] =
    useState<PaymentCollectionRow | null>(null);

  // Expenses State
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [expenseFormOrgId, setExpenseFormOrgId] = useState(currentOrgId);
  const [expenseShopFilter, setExpenseShopFilter] = useState("ALL");
  const [expenseWindow, setExpenseWindow] = useState<DateWindow>("30D");
  const [deletingExpenseId, setDeletingExpenseId] = useState<string | null>(
    null
  );
  const [confirmDeleteExpense, setConfirmDeleteExpense] =
    useState<ShopExpenseRow | null>(null);

  // Settings (Merchant Payment Profile)
  const [settingsProfileOrgId, setSettingsProfileOrgId] = useState<string>(
    isSelfScopedShop ? currentOrgId : (hqOrg?.id ?? currentOrgId)
  );

  // Server action states
  const [recordIdemKey, setRecordIdemKey] = useState("");
  const [expenseIdemKey, setExpenseIdemKey] = useState("");
  const [gatewayIdemEntry, setGatewayIdemEntry] = useState<{
    sig: string;
    key: string;
  } | null>(null);
  const [recordState, recordFormAction, isRecordingPayment] = useActionState(
    recordPaymentCollectionAction,
    initialResult
  );
  const [expenseState, expenseFormAction, isRecordingExpense] = useActionState(
    recordShopExpenseAction,
    initialResult
  );
  const [profileState, profileFormAction, isSavingProfile] = useActionState(
    saveShopPaymentProfileAction,
    initialResult
  );

  useEffect(() => {
    if (recordState.ok) {
      setRecordIdemKey("");
      setPaymentModalOpen(false);
      setFeedback({
        type: "success",
        text: recordState.message ?? "Payment collection recorded.",
      });
      router.refresh();
    }
  }, [recordState, router]);

  useEffect(() => {
    if (expenseState.ok) {
      setExpenseIdemKey("");
      setExpenseModalOpen(false);
      setFeedback({
        type: "success",
        text: expenseState.message ?? "Operating expense saved.",
      });
      router.refresh();
    }
  }, [expenseState, router]);

  useEffect(() => {
    if (profileState.ok) {
      setFeedback({
        type: "success",
        text: profileState.message ?? "Merchant payment profile saved.",
      });
      router.refresh();
    } else if (profileState.error) {
      setFeedback({ type: "error", text: profileState.error });
    }
  }, [profileState, router]);

  // Realtime updates for financial snapshots, collections & POS sales (tenant-scoped for shops)
  useEffect(() => {
    const supabase = createSupabaseBrowserClient();
    const channelName = isSelfScopedShop
      ? `shop-finance-${currentOrgId}`
      : "settlements-finance-realtime";
    const channel = supabase
      .channel(channelName)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "shop_financial_snapshots",
          ...(isSelfScopedShop
            ? { filter: `shop_org_id=eq.${currentOrgId}` }
            : {}),
        },
        () => router.refresh()
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "payment_collections",
          ...(isSelfScopedShop
            ? { filter: `payer_org_id=eq.${currentOrgId}` }
            : {}),
        },
        () => router.refresh()
      )
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "sales_transactions",
          ...(isSelfScopedShop
            ? { filter: `seller_org_id=eq.${currentOrgId}` }
            : {}),
        },
        () => router.refresh()
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [router, isSelfScopedShop, currentOrgId]);

  // Lookup Maps
  const orgById = useMemo(
    () => new Map(organizations.map((o) => [o.id, o])),
    [organizations]
  );
  const provById = useMemo(
    () => new Map(provinces.map((p) => [p.id, p])),
    [provinces]
  );
  const profileByOrgId = useMemo(
    () => new Map(shopPaymentProfiles.map((p) => [p.org_id, p])),
    [shopPaymentProfiles]
  );

  const regionalOrgs = useMemo(
    () => organizations.filter((o) => o.org_type !== "SHOWROOM_HQ"),
    [organizations]
  );

  const allOrgOptions = useMemo<OrgComboboxOption[]>(
    () =>
      organizations.map((org) => {
        const prov = provById.get(org.province_id);
        return {
          id: org.id,
          code: org.code,
          name: org.name,
          subtitle: `${prov?.code ?? `P${org.province_id}`}${org.address_detail ? ` • ${org.address_detail}` : ""}`,
          badge:
            org.org_type === "SHOWROOM_HQ"
              ? "HQ"
              : org.org_type === "SUB_DEALER"
                ? "Sub-Dealer"
                : undefined,
        };
      }),
    [organizations, provById]
  );

  const regionalOrgOptions = useMemo<OrgComboboxOption[]>(
    () =>
      regionalOrgs.map((org) => {
        const prov = provById.get(org.province_id);
        return {
          id: org.id,
          code: org.code,
          name: org.name,
          subtitle: `${prov?.code ?? `P${org.province_id}`} • ${SETTLEMENT_MODE_LABELS[org.settlement_mode]}`,
          badge: org.org_type === "SUB_DEALER" ? "Sub-Dealer" : undefined,
        };
      }),
    [regionalOrgs, provById]
  );

  const receiverOrgOptions = useMemo<OrgComboboxOption[]>(() => {
    const candidates = organizations.filter(
      (o) =>
        o.org_type === "SHOWROOM_HQ" ||
        o.org_type === "REGIONAL_WAREHOUSE" ||
        o.org_type === "SHOPKEEPER"
    );
    return candidates.map((org) => {
      const prov = provById.get(org.province_id);
      return {
        id: org.id,
        code: org.code,
        name: org.name,
        subtitle: prov?.name_en ?? `Province ${org.province_id}`,
        badge: org.org_type === "SHOWROOM_HQ" ? "Central HQ" : undefined,
      };
    });
  }, [organizations, provById]);

  // Ensure default gateway payer/receiver IDs are initialized
  useEffect(() => {
    if (!gatewayPayerId) {
      const defaultPayer = isSelfScopedShop
        ? currentOrgId
        : (regionalOrgs[0]?.id ?? "");
      if (defaultPayer) {
        setGatewayPayerId(defaultPayer);
        const payerOrg = orgById.get(defaultPayer);
        setGatewayReceiverId(
          payerOrg?.parent_org_id ?? hqOrg?.id ?? currentOrgId
        );
      }
    }
  }, [
    gatewayPayerId,
    isSelfScopedShop,
    currentOrgId,
    regionalOrgs,
    orgById,
    hqOrg,
  ]);

  // --------------------------------------------------------------------------
  // Shop Accounts & Financial Snapshot Aggregation
  // --------------------------------------------------------------------------
  const allAccountRows = useMemo(() => {
    const snapByShop = new Map<string, ShopFinancialSnapshotRow>();
    for (const snap of financialSnapshots) {
      const existing = snapByShop.get(snap.shop_org_id);
      if (!existing) {
        snapByShop.set(snap.shop_org_id, { ...snap });
      } else {
        existing.total_dispatched_value =
          Number(existing.total_dispatched_value) +
          Number(snap.total_dispatched_value);
        existing.realized_sold_value =
          Number(existing.realized_sold_value) +
          Number(snap.realized_sold_value);
        existing.unsold_inventory_value =
          Number(existing.unsold_inventory_value) +
          Number(snap.unsold_inventory_value);
        existing.total_payable_accrued =
          Number(existing.total_payable_accrued) +
          Number(snap.total_payable_accrued);
        existing.cash_collected =
          Number(existing.cash_collected) + Number(snap.cash_collected);
        existing.bank_transfers =
          Number(existing.bank_transfers) + Number(snap.bank_transfers);
        existing.verified_collections_total =
          Number(existing.verified_collections_total) +
          Number(snap.verified_collections_total);
        existing.pending_verification_amount =
          Number(existing.pending_verification_amount) +
          Number(snap.pending_verification_amount);
        existing.pending_receivables =
          Number(existing.pending_receivables) +
          Number(snap.pending_receivables);
      }
    }

    return regionalOrgs
      .map((org) => {
        const snap = snapByShop.get(org.id);
        const creditLimit = Number(org.credit_limit ?? 0);
        const pendingReceivables = Number(snap?.pending_receivables ?? 0);
        const creditUtilizationPct =
          creditLimit > 0
            ? Math.min(100, Math.round((pendingReceivables / creditLimit) * 100))
            : 0;
        return {
          org,
          province: provById.get(org.province_id),
          totalDispatched: Number(snap?.total_dispatched_value ?? 0),
          realizedSold: Number(snap?.realized_sold_value ?? 0),
          unsoldInventory: Number(snap?.unsold_inventory_value ?? 0),
          payableAccrued: Number(snap?.total_payable_accrued ?? 0),
          cashCollected: Number(snap?.cash_collected ?? 0),
          bankTransfers: Number(snap?.bank_transfers ?? 0),
          verifiedTotal: Number(snap?.verified_collections_total ?? 0),
          pendingVerification: Number(snap?.pending_verification_amount ?? 0),
          pendingReceivables,
          creditLimit,
          creditUtilizationPct,
        };
      })
      .sort((a, b) => b.pendingReceivables - a.pendingReceivables);
  }, [regionalOrgs, financialSnapshots, provById]);

  const filteredAccountRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allAccountRows.filter((r) => {
      if (
        provinceFilter !== "ALL" &&
        String(r.org.province_id) !== provinceFilter
      ) {
        return false;
      }
      if (modeFilter !== "ALL" && r.org.settlement_mode !== modeFilter) {
        return false;
      }
      if (!q) return true;
      return (
        r.org.name.toLowerCase().includes(q) ||
        r.org.code.toLowerCase().includes(q) ||
        (r.org.pan_vat_number ?? "").toLowerCase().includes(q)
      );
    });
  }, [allAccountRows, search, provinceFilter, modeFilter]);

  useEffect(() => {
    setAccountsPage(1);
  }, [search, provinceFilter, modeFilter, accountsPageSize]);

  const accountsTotalPages = Math.max(
    1,
    Math.ceil(filteredAccountRows.length / accountsPageSize)
  );
  const paginatedAccountRows = useMemo(() => {
    const start = (accountsPage - 1) * accountsPageSize;
    return filteredAccountRows.slice(start, start + accountsPageSize);
  }, [filteredAccountRows, accountsPage, accountsPageSize]);

  const summaryTotals = useMemo(() => {
    return allAccountRows.reduce(
      (acc, r) => ({
        dispatched: acc.dispatched + r.totalDispatched,
        realized: acc.realized + r.realizedSold,
        unsold: acc.unsold + r.unsoldInventory,
        collected: acc.collected + r.verifiedTotal,
        pendingVerify: acc.pendingVerify + r.pendingVerification,
        receivables: acc.receivables + r.pendingReceivables,
      }),
      {
        dispatched: 0,
        realized: 0,
        unsold: 0,
        collected: 0,
        pendingVerify: 0,
        receivables: 0,
      }
    );
  }, [allAccountRows]);

  // --------------------------------------------------------------------------
  // Overview & P&L Calculations (Live Sales + Expenses + Cashbook)
  // --------------------------------------------------------------------------
  const filteredOverviewSales = useMemo(() => {
    return salesTransactions.filter((s) => {
      if (!matchesDateWindow(s.sold_at_device, dateWindow)) return false;
      if (
        overviewShopFilter !== "ALL" &&
        s.seller_org_id !== overviewShopFilter
      ) {
        return false;
      }
      return true;
    });
  }, [salesTransactions, dateWindow, overviewShopFilter]);

  const filteredOverviewExpenses = useMemo(() => {
    return shopExpenses.filter((exp) => {
      if (!matchesDateWindow(exp.incurred_at, dateWindow)) return false;
      if (overviewShopFilter !== "ALL" && exp.org_id !== overviewShopFilter) {
        return false;
      }
      return true;
    });
  }, [shopExpenses, dateWindow, overviewShopFilter]);

  useEffect(() => {
    setSalesPage(1);
  }, [dateWindow, overviewShopFilter, salesPageSize]);

  const salesTotalPages = Math.max(
    1,
    Math.ceil(filteredOverviewSales.length / salesPageSize)
  );
  const paginatedOverviewSales = useMemo(() => {
    const start = (salesPage - 1) * salesPageSize;
    return filteredOverviewSales.slice(start, start + salesPageSize);
  }, [filteredOverviewSales, salesPage, salesPageSize]);

  const pnlMetrics = useMemo(() => {
    let grossRevenue = 0;
    let realizedCogs = 0;
    let totalVat = 0;
    let totalDiscount = 0;
    let creditDueTotal = 0;

    const cashbookByMethod: Record<
      PaymentMethod,
      { amount: number; count: number }
    > = {
      CASH: { amount: 0, count: 0 },
      FONEPAY: { amount: 0, count: 0 },
      ESEWA_KHALTI: { amount: 0, count: 0 },
      CONNECT_IPS: { amount: 0, count: 0 },
      BANK_TRANSFER: { amount: 0, count: 0 },
      CHEQUE: { amount: 0, count: 0 },
    };

    for (const s of filteredOverviewSales) {
      const total = Number(s.total_amount ?? 0);
      const cogs = Number(s.showroom_settlement_total ?? 0);
      const paid = Math.max(
        0,
        Math.min(Number(s.amount_paid_at_pos ?? 0), total)
      );
      const creditDue = Math.max(0, total - paid);

      grossRevenue += total;
      realizedCogs += cogs;
      totalVat += Number(s.tax_amount ?? 0);
      totalDiscount += Number(s.discount_amount ?? 0);
      creditDueTotal += creditDue;

      const bucket = cashbookByMethod[s.payment_method];
      if (bucket) {
        bucket.amount += paid;
        if (paid > 0 || creditDue === 0) {
          bucket.count += 1;
        }
      }
    }

    const grossProfit = grossRevenue - realizedCogs;
    const grossMarginPct =
      grossRevenue > 0 ? (grossProfit / grossRevenue) * 100 : 0;

    const operatingExpenses = filteredOverviewExpenses.reduce(
      (sum, e) => sum + Number(e.amount ?? 0),
      0
    );
    const netProfit = grossProfit - operatingExpenses;

    const scopedReceivableOrPayable =
      overviewShopFilter !== "ALL"
        ? (allAccountRows.find((r) => r.org.id === overviewShopFilter)
            ?.pendingReceivables ?? 0)
        : isSelfScopedShop
          ? (allAccountRows.find((r) => r.org.id === currentOrgId)
              ?.pendingReceivables ?? summaryTotals.receivables)
          : summaryTotals.receivables;

    return {
      grossRevenue,
      realizedCogs,
      grossProfit,
      grossMarginPct,
      totalVat,
      totalDiscount,
      operatingExpenses,
      netProfit,
      creditDueTotal,
      cashbookByMethod,
      scopedReceivableOrPayable,
      invoiceCount: filteredOverviewSales.length,
      expenseCount: filteredOverviewExpenses.length,
    };
  }, [
    filteredOverviewSales,
    filteredOverviewExpenses,
    overviewShopFilter,
    allAccountRows,
    isSelfScopedShop,
    currentOrgId,
    summaryTotals.receivables,
  ]);

  // --------------------------------------------------------------------------
  // Expenses & Net Cash-in-Drawer Calculations
  // --------------------------------------------------------------------------
  const filteredExpenses = useMemo(() => {
    return shopExpenses.filter((exp) => {
      if (!matchesDateWindow(exp.incurred_at, expenseWindow)) return false;
      if (expenseShopFilter !== "ALL" && exp.org_id !== expenseShopFilter) {
        return false;
      }
      return true;
    });
  }, [shopExpenses, expenseWindow, expenseShopFilter]);

  const cashbookExpensesSummary = useMemo(() => {
    let totalExpenses = 0;
    let cashExpenses = 0;
    let digitalBankExpenses = 0;

    const byCategory: Record<ExpenseCategory, number> = {
      RENT: 0,
      SALARY: 0,
      UTILITIES: 0,
      TRANSPORT_FREIGHT: 0,
      PACKAGING_SUPPLIES: 0,
      MARKETING: 0,
      MAINTENANCE: 0,
      OTHER: 0,
    };

    for (const exp of filteredExpenses) {
      const amt = Number(exp.amount ?? 0);
      totalExpenses += amt;
      if (exp.payment_method === "CASH") {
        cashExpenses += amt;
      } else {
        digitalBankExpenses += amt;
      }
      byCategory[exp.category] = (byCategory[exp.category] ?? 0) + amt;
    }

    const cashSalesTotal = salesTransactions
      .filter((s) => {
        if (s.payment_method !== "CASH") return false;
        if (!matchesDateWindow(s.sold_at_device, expenseWindow)) return false;
        if (expenseShopFilter !== "ALL" && s.seller_org_id !== expenseShopFilter) {
          return false;
        }
        return true;
      })
      .reduce((sum, s) => {
        const total = Number(s.total_amount ?? 0);
        const paid = Math.max(
          0,
          Math.min(Number(s.amount_paid_at_pos ?? 0), total)
        );
        return sum + paid;
      }, 0);

    const verifiedCashCollections = paymentCollections
      .filter((p) => {
        if (p.status !== "VERIFIED" || p.payment_method !== "CASH") {
          return false;
        }
        if (!matchesDateWindow(p.collected_at, expenseWindow)) return false;
        if (expenseShopFilter !== "ALL") {
          return p.receiver_org_id === expenseShopFilter;
        }
        return true;
      })
      .reduce((sum, p) => sum + Number(p.amount ?? 0), 0);

    const netCashInDrawer =
      cashSalesTotal + verifiedCashCollections - cashExpenses;

    return {
      totalExpenses,
      cashExpenses,
      digitalBankExpenses,
      byCategory,
      cashSalesTotal,
      verifiedCashCollections,
      netCashInDrawer,
    };
  }, [
    filteredExpenses,
    salesTransactions,
    paymentCollections,
    expenseWindow,
    expenseShopFilter,
  ]);

  // --------------------------------------------------------------------------
  // Verification Queue & FIFO Aging
  // --------------------------------------------------------------------------
  const pendingCollections = useMemo(
    () =>
      paymentCollections.filter((p) => p.status === "PENDING_VERIFICATION"),
    [paymentCollections]
  );

  const filteredQueueCollections = useMemo(() => {
    if (queueStatusFilter === "ALL") return paymentCollections;
    if (queueStatusFilter === "REJECTED_OR_BOUNCED") {
      return paymentCollections.filter(
        (p) => p.status === "REJECTED" || p.status === "BOUNCED"
      );
    }
    return paymentCollections.filter((p) => p.status === queueStatusFilter);
  }, [paymentCollections, queueStatusFilter]);

  const agingRows = useMemo(() => {
    const nowMs = Date.now();
    return allAccountRows
      .filter((r) => r.pendingReceivables > 0)
      .map((r) => {
        const shopDebits = ledgerEntries
          .filter(
            (e) => e.shop_org_id === r.org.id && Number(e.payable_debit_delta) > 0
          )
          .sort(
            (a, b) =>
              new Date(a.occurred_at).getTime() -
              new Date(b.occurred_at).getTime()
          );

        let creditsRemaining = r.verifiedTotal;
        let b0_15 = 0;
        let b16_30 = 0;
        let b31_60 = 0;
        let b60plus = 0;

        for (const deb of shopDebits) {
          let amt = Number(deb.payable_debit_delta);
          if (creditsRemaining > 0) {
            const absorbed = Math.min(creditsRemaining, amt);
            amt -= absorbed;
            creditsRemaining -= absorbed;
          }
          if (amt <= 0) continue;

          const ageDays = Math.floor(
            (nowMs - new Date(deb.occurred_at).getTime()) / 86400000
          );
          if (ageDays <= 15) b0_15 += amt;
          else if (ageDays <= 30) b16_30 += amt;
          else if (ageDays <= 60) b31_60 += amt;
          else b60plus += amt;
        }

        const bucketSum = b0_15 + b16_30 + b31_60 + b60plus;
        if (bucketSum === 0 && r.pendingReceivables > 0) {
          b0_15 = r.pendingReceivables;
        }

        return {
          ...r,
          b0_15,
          b16_30,
          b31_60,
          b60plus,
        };
      });
  }, [allAccountRows, ledgerEntries]);

  // --------------------------------------------------------------------------
  // Statement Modal Derived Data
  // --------------------------------------------------------------------------
  const statementShopAllEntries = useMemo(() => {
    if (!statementShopId) return [];
    return ledgerEntries
      .filter((e) => e.shop_org_id === statementShopId)
      .sort(
        (a, b) =>
          new Date(a.occurred_at).getTime() - new Date(b.occurred_at).getTime()
      );
  }, [statementShopId, ledgerEntries]);

  const statementEntryTypes = useMemo(() => {
    return Array.from(
      new Set(statementShopAllEntries.map((e) => e.entry_type))
    );
  }, [statementShopAllEntries]);

  const statementEntries = useMemo(() => {
    return statementShopAllEntries.filter((e) => {
      if (
        statementTypeFilter !== "ALL" &&
        e.entry_type !== statementTypeFilter
      ) {
        return false;
      }
      if (statementFromDate || statementToDate) {
        const key = toNstDateKey(e.occurred_at);
        if (statementFromDate && key < statementFromDate) return false;
        if (statementToDate && key > statementToDate) return false;
      }
      return true;
    });
  }, [
    statementShopAllEntries,
    statementTypeFilter,
    statementFromDate,
    statementToDate,
  ]);

  const statementCollections = useMemo(() => {
    if (!statementShopId) return [];
    return paymentCollections
      .filter((p) => p.payer_org_id === statementShopId)
      .filter((p) => {
        if (!statementFromDate && !statementToDate) return true;
        const key = toNstDateKey(p.collected_at);
        if (statementFromDate && key < statementFromDate) return false;
        if (statementToDate && key > statementToDate) return false;
        return true;
      });
  }, [
    statementShopId,
    paymentCollections,
    statementFromDate,
    statementToDate,
  ]);

  const statementOrg = statementShopId ? orgById.get(statementShopId) : null;
  const statementAccount = statementShopId
    ? allAccountRows.find((r) => r.org.id === statementShopId)
    : undefined;

  // --------------------------------------------------------------------------
  // Action Handlers
  // --------------------------------------------------------------------------
  async function handleVerifyImmediate(collectionId: string) {
    setVerifyingId(collectionId);
    try {
      const res = await verifyPaymentCollectionAction(collectionId, "VERIFIED");
      setFeedback({
        type: res.ok ? "success" : "error",
        text: res.message ?? res.error ?? "Updated verification status.",
      });
      router.refresh();
    } finally {
      setVerifyingId(null);
    }
  }

  function openRejectModal(
    collection: PaymentCollectionRow,
    decision: "REJECTED" | "BOUNCED"
  ) {
    setRejectTarget({ collection, decision });
    setRejectReasonInput("");
    setRejectError(null);
  }

  async function submitRejectModal() {
    if (!rejectTarget) return;
    const trimmed = rejectReasonInput.trim();
    if (trimmed.length < 2) {
      setRejectError(
        rejectTarget.decision === "BOUNCED"
          ? "Please enter a cheque bounce reference or remark."
          : "Please enter a clear rejection reason."
      );
      return;
    }

    setRejectError(null);
    setVerifyingId(rejectTarget.collection.id);
    try {
      const res = await verifyPaymentCollectionAction(
        rejectTarget.collection.id,
        rejectTarget.decision,
        trimmed
      );
      if (!res.ok) {
        setRejectError(res.error ?? "Failed to update payment status.");
        return;
      }
      setFeedback({
        type: "success",
        text: res.message ?? `Collection marked ${rejectTarget.decision}.`,
      });
      setRejectTarget(null);
      router.refresh();
    } finally {
      setVerifyingId(null);
    }
  }

  async function handleDeleteExpenseConfirm() {
    if (!confirmDeleteExpense) return;
    setDeletingExpenseId(confirmDeleteExpense.id);
    try {
      const res = await deleteShopExpenseAction(
        confirmDeleteExpense.id,
        confirmDeleteExpense.org_id
      );
      setFeedback({
        type: res.ok ? "success" : "error",
        text: res.message ?? res.error ?? "Expense updated.",
      });
      if (res.ok) {
        setConfirmDeleteExpense(null);
        router.refresh();
      }
    } finally {
      setDeletingExpenseId(null);
    }
  }

  function openStatementModal(shopId: string) {
    setActiveVoucherCollection(null);
    setStatementFromDate("");
    setStatementToDate("");
    setStatementTypeFilter("ALL");
    setStatementShopId(shopId);
  }

  function openVoucherModal(collection: PaymentCollectionRow) {
    setStatementShopId(null);
    setActiveVoucherCollection(collection);
  }

  function openRecordPayment(defaultShopId?: string) {
    const candidate =
      defaultShopId ??
      (isSelfScopedShop ? currentOrgId : (allAccountRows[0]?.org.id ?? ""));
    setPaymentPayerId(candidate);
    setPaymentModalOpen(true);
  }

  function openPayOnlineForShop(shopId: string, openModal = true) {
    const account = allAccountRows.find((r) => r.org.id === shopId);
    const org = orgById.get(shopId);
    const receiverId = org?.parent_org_id ?? hqOrg?.id ?? currentOrgId;
    setGatewayPayerId(shopId);
    setGatewayReceiverId(receiverId);
    setGatewayAmount(
      account && account.pendingReceivables > 0
        ? account.pendingReceivables.toFixed(2)
        : ""
    );
    setGatewayReference(org ? `SETTLE-${org.code}` : "");
    setGatewayError(null);
    setActiveDynamicQr(null);
    setQrConfirmRefId("");
    setQrConfirmNotes("");
    if (openModal) {
      setGatewayModalOpen(true);
    }
  }

  function handleGatewayPayerChange(nextShopId: string) {
    setGatewayPayerId(nextShopId);
    const org = orgById.get(nextShopId);
    setGatewayReceiverId(org?.parent_org_id ?? hqOrg?.id ?? currentOrgId);
    const account = allAccountRows.find((r) => r.org.id === nextShopId);
    if (account && account.pendingReceivables > 0) {
      setGatewayAmount(account.pendingReceivables.toFixed(2));
    }
    setActiveDynamicQr(null);
    setGatewayError(null);
  }

  async function initiateEsewaSettlement() {
    setGatewayError(null);
    const amountNum = Number(gatewayAmount);
    if (!gatewayPayerId || !gatewayReceiverId) {
      setGatewayError("Select both paying shop and receiving organization.");
      return;
    }
    if (!Number.isFinite(amountNum) || amountNum <= 0) {
      setGatewayError("Enter a valid payment amount greater than zero.");
      return;
    }

    if (gatewayBusy) return;
    const gatewaySig = JSON.stringify({
      channel: "ESEWA",
      amount: amountNum,
      orgId: gatewayPayerId,
      counterpartyOrgId: gatewayReceiverId,
      referenceId: gatewayReference.trim() || null,
    });
    const idemKey =
      gatewayIdemEntry?.sig === gatewaySig
        ? gatewayIdemEntry.key
        : typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `gw-esewa-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    if (gatewayIdemEntry?.sig !== gatewaySig) {
      setGatewayIdemEntry({ sig: gatewaySig, key: idemKey });
    }

    setGatewayBusy("ESEWA");
    try {
      const res = await fetch("/api/payments/esewa/initiate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: amountNum,
          purpose: "SETTLEMENT_COLLECTION",
          orgId: gatewayPayerId,
          counterpartyOrgId: gatewayReceiverId,
          referenceId: gatewayReference.trim() || undefined,
          originUrl: window.location.origin,
          idempotencyKey: idemKey,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        formUrl?: string;
        fields?: Record<string, string>;
        error?: string;
      };

      if (!res.ok || !json.ok || !json.formUrl || !json.fields) {
        setGatewayError(json.error ?? "Unable to initiate eSewa checkout.");
        return;
      }

      const form = document.createElement("form");
      form.method = "POST";
      form.action = json.formUrl;
      for (const [k, v] of Object.entries(json.fields)) {
        const input = document.createElement("input");
        input.type = "hidden";
        input.name = k;
        input.value = String(v);
        form.appendChild(input);
      }
      document.body.appendChild(form);
      form.submit();
    } catch (err) {
      setGatewayError(
        err instanceof Error ? err.message : "Failed to connect to eSewa route."
      );
    } finally {
      setGatewayBusy(null);
    }
  }

  async function initiateKhaltiSettlement() {
    setGatewayError(null);
    const amountNum = Number(gatewayAmount);
    if (!gatewayPayerId || !gatewayReceiverId) {
      setGatewayError("Select both paying shop and receiving organization.");
      return;
    }
    if (!Number.isFinite(amountNum) || amountNum < 10) {
      setGatewayError("Khalti ePayment requires a minimum of Rs. 10.00.");
      return;
    }

    if (gatewayBusy) return;
    const gatewaySig = JSON.stringify({
      channel: "KHALTI",
      amount: amountNum,
      orgId: gatewayPayerId,
      counterpartyOrgId: gatewayReceiverId,
      referenceId: gatewayReference.trim() || null,
    });
    const idemKey =
      gatewayIdemEntry?.sig === gatewaySig
        ? gatewayIdemEntry.key
        : typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `gw-khalti-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    if (gatewayIdemEntry?.sig !== gatewaySig) {
      setGatewayIdemEntry({ sig: gatewaySig, key: idemKey });
    }

    setGatewayBusy("KHALTI");
    try {
      const res = await fetch("/api/payments/khalti/initiate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: amountNum,
          purpose: "SETTLEMENT_COLLECTION",
          orgId: gatewayPayerId,
          counterpartyOrgId: gatewayReceiverId,
          referenceId: gatewayReference.trim() || undefined,
          originUrl: window.location.origin,
          idempotencyKey: idemKey,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        paymentUrl?: string;
        error?: string;
      };

      if (!res.ok || !json.ok || !json.paymentUrl) {
        setGatewayError(json.error ?? "Unable to initiate Khalti checkout.");
        return;
      }

      window.location.assign(json.paymentUrl);
    } catch (err) {
      setGatewayError(
        err instanceof Error
          ? err.message
          : "Failed to connect to Khalti route."
      );
    } finally {
      setGatewayBusy(null);
    }
  }

  async function generateDynamicQrSettlement() {
    setGatewayError(null);
    const amountNum = Number(gatewayAmount);
    if (!gatewayPayerId || !gatewayReceiverId) {
      setGatewayError("Select both paying shop and receiving organization.");
      return;
    }
    if (!Number.isFinite(amountNum) || amountNum <= 0) {
      setGatewayError("Enter a valid payment amount greater than zero.");
      return;
    }

    if (gatewayBusy) return;
    const providerRail =
      gatewayQrRail === "AUTO" ? "DYNAMIC_QR" : gatewayQrRail;
    const gatewaySig = JSON.stringify({
      channel: "DYNAMIC_QR",
      amount: amountNum,
      orgId: gatewayPayerId,
      counterpartyOrgId: gatewayReceiverId,
      providerRail,
      referenceId: gatewayReference.trim() || null,
    });
    const idemKey =
      gatewayIdemEntry?.sig === gatewaySig
        ? gatewayIdemEntry.key
        : typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `gw-qr-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    if (gatewayIdemEntry?.sig !== gatewaySig) {
      setGatewayIdemEntry({ sig: gatewaySig, key: idemKey });
    }

    setGatewayBusy("DYNAMIC_QR");
    try {
      const res = await fetch("/api/payments/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: amountNum,
          purpose: "SETTLEMENT_COLLECTION",
          orgId: gatewayPayerId,
          counterpartyOrgId: gatewayReceiverId,
          merchantProfileOrgId: gatewayReceiverId,
          providerRail,
          referenceId: gatewayReference.trim() || undefined,
          idempotencyKey: idemKey,
        }),
      });
      const json = (await res.json()) as DynamicQrResult;
      if (!json.ok) {
        setActiveDynamicQr(json.profileMissing ? json : null);
        setGatewayError(
          json.error ?? "Unable to generate Dynamic Merchant QR."
        );
        return;
      }
      setActiveDynamicQr(json);
      setQrConfirmRefId("");
      setQrConfirmNotes("");
      router.refresh();
    } catch (err) {
      setGatewayError(
        err instanceof Error
          ? err.message
          : "Failed to generate Dynamic Merchant QR."
      );
    } finally {
      setGatewayBusy(null);
    }
  }

  async function confirmActiveDynamicQr(txUuid?: string) {
    if (gatewayBusy) return;
    const targetUuid = txUuid ?? activeDynamicQr?.transactionUuid;
    if (!targetUuid) return;
    setGatewayError(null);
    setGatewayBusy("CONFIRM_QR");
    try {
      const res = await confirmDynamicQrSettlementAction({
        transactionUuid: targetUuid,
        gatewayRefId: qrConfirmRefId.trim() || undefined,
        notes: qrConfirmNotes.trim() || undefined,
      });
      setGatewayIdemEntry(null);
      if (!res.ok) {
        setGatewayError(
          res.error ?? "Failed to confirm Dynamic QR settlement."
        );
        return;
      }
      setFeedback({
        type: "success",
        text: res.message ?? "Dynamic QR settlement confirmed.",
      });
      setActiveDynamicQr(null);
      setGatewayModalOpen(false);
      router.refresh();
    } finally {
      setGatewayBusy(null);
    }
  }

  async function cancelDynamicQr(txUuid: string) {
    setGatewayError(null);
    setGatewayBusy("CANCEL_QR");
    try {
      const res = await fetch("/api/payments/status", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          transactionUuid: txUuid,
          status: "CANCELLED",
        }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        setGatewayError(json.error ?? "Failed to cancel QR transaction.");
        return;
      }
      if (activeDynamicQr?.transactionUuid === txUuid) {
        setActiveDynamicQr(null);
      }
      setFeedback({
        type: "success",
        text: `Cancelled QR transaction ${txUuid}.`,
      });
      router.refresh();
    } finally {
      setGatewayBusy(null);
    }
  }

  // --------------------------------------------------------------------------
  // CSV Exporters
  // --------------------------------------------------------------------------
  function exportOverviewPnlCsv() {
    downloadCsvFile(
      `pnl-sales-cashbook-${dateWindow.toLowerCase()}.csv`,
      [
        "Invoice_Number",
        "Date_AD",
        "Date_BS",
        "Shop_Code",
        "Shop_Name",
        "Sale_Tier",
        "Payment_Method",
        "Subtotal_NPR",
        "Discount_NPR",
        "VAT_NPR",
        "Total_Revenue_NPR",
        "Settlement_COGS_NPR",
        "Gross_Profit_NPR",
        "Paid_At_POS_NPR",
        "Credit_Due_NPR",
      ],
      filteredOverviewSales.map((s) => {
        const seller = orgById.get(s.seller_org_id);
        const total = Number(s.total_amount ?? 0);
        const cogs = Number(s.showroom_settlement_total ?? 0);
        const paid = Math.max(
          0,
          Math.min(Number(s.amount_paid_at_pos ?? 0), total)
        );
        return [
          s.invoice_number,
          s.sold_at_device,
          toBikramSambat(s.sold_at_device),
          seller?.code ?? "",
          seller?.name ?? s.seller_org_id,
          s.sale_tier,
          s.payment_method,
          s.subtotal_amount,
          s.discount_amount,
          s.tax_amount,
          total.toFixed(2),
          cogs.toFixed(2),
          (total - cogs).toFixed(2),
          paid.toFixed(2),
          Math.max(0, total - paid).toFixed(2),
        ];
      })
    );
  }

  function exportAccountsCsv() {
    downloadCsvFile(
      "dealer-khata-accounts.csv",
      [
        "Org_Code",
        "Org_Name",
        "Province",
        "Settlement_Mode",
        "PAN_VAT",
        "Credit_Limit_NPR",
        "Credit_Utilization_Pct",
        "Total_Dispatched_NPR",
        "Realized_Sold_NPR",
        "Unsold_Inventory_NPR",
        "Cash_Collected_NPR",
        "Bank_Transfers_NPR",
        "Verified_Total_NPR",
        "Unverified_Pending_NPR",
        "Net_Pending_Receivable_NPR",
      ],
      filteredAccountRows.map((r) => [
        r.org.code,
        r.org.name,
        r.province?.name_en ?? `Province ${r.org.province_id}`,
        SETTLEMENT_MODE_LABELS[r.org.settlement_mode],
        r.org.pan_vat_number ?? "",
        r.creditLimit,
        `${r.creditUtilizationPct}%`,
        r.totalDispatched,
        r.realizedSold,
        r.unsoldInventory,
        r.cashCollected,
        r.bankTransfers,
        r.verifiedTotal,
        r.pendingVerification,
        r.pendingReceivables,
      ])
    );
  }

  function exportCollectionsCsv() {
    downloadCsvFile(
      "payment-collections-register.csv",
      [
        "Collection_Number",
        "Date_AD",
        "Date_BS",
        "Payer_Code",
        "Payer_Name",
        "Receiver_Code",
        "Receiver_Name",
        "Payment_Method",
        "Reference_Number",
        "Bank_Name",
        "Cheque_Date",
        "Amount_NPR",
        "Status",
        "Verified_At_BS",
      ],
      filteredQueueCollections.map((p) => {
        const payer = orgById.get(p.payer_org_id);
        const receiver = orgById.get(p.receiver_org_id);
        return [
          p.collection_number,
          p.collected_at,
          toBikramSambat(p.collected_at),
          payer?.code ?? "",
          payer?.name ?? p.payer_org_id,
          receiver?.code ?? "",
          receiver?.name ?? p.receiver_org_id,
          p.payment_method,
          p.reference_number ?? "",
          p.bank_name ?? "",
          p.cheque_date ?? "",
          p.amount,
          p.status,
          p.verified_at ? toBikramSambat(p.verified_at) : "",
        ];
      })
    );
  }

  function exportExpensesCsv() {
    downloadCsvFile(
      `shop-expenses-${expenseWindow.toLowerCase()}.csv`,
      [
        "Incurred_AD",
        "Incurred_BS",
        "Org_Code",
        "Org_Name",
        "Category",
        "Payment_Method",
        "Amount_NPR",
        "Reference_Number",
        "Description",
      ],
      filteredExpenses.map((exp) => {
        const org = orgById.get(exp.org_id);
        return [
          exp.incurred_at,
          toBikramSambat(exp.incurred_at),
          org?.code ?? "",
          org?.name ?? exp.org_id,
          EXPENSE_CATEGORY_LABELS[exp.category],
          PAYMENT_METHOD_LABELS[exp.payment_method],
          exp.amount.toFixed(2),
          exp.reference_number ?? "",
          exp.description,
        ];
      })
    );
  }

  function exportAgingCsv() {
    downloadCsvFile(
      "aging-receivables-report.csv",
      [
        "Org_Code",
        "Org_Name",
        "Province",
        "Credit_Limit_NPR",
        "Bucket_0_15_Days_NPR",
        "Bucket_16_30_Days_NPR",
        "Bucket_31_60_Days_NPR",
        "Bucket_60_Plus_Days_NPR",
        "Total_Open_Receivable_NPR",
      ],
      agingRows.map((r) => [
        r.org.code,
        r.org.name,
        r.province?.name_en ?? `Province ${r.org.province_id}`,
        r.org.credit_limit,
        r.b0_15.toFixed(2),
        r.b16_30.toFixed(2),
        r.b31_60.toFixed(2),
        r.b60plus.toFixed(2),
        r.pendingReceivables.toFixed(2),
      ])
    );
  }

  function downloadStatementCsv() {
    if (!statementOrg) return;
    downloadCsvFile(
      `statement-${statementOrg.code}.csv`,
      [
        "Date_AD",
        "Date_BS",
        "Entry_Type",
        "Description",
        "Dispatched_Delta_NPR",
        "Realized_Sold_Delta_NPR",
        "Unsold_Inventory_Delta_NPR",
        "Payable_Debit_NPR",
        "Collected_Credit_NPR",
        "Running_Net_Receivable_NPR",
      ],
      statementEntries.map((e) => [
        e.occurred_at,
        toBikramSambat(e.occurred_at),
        e.entry_type,
        e.description ?? "",
        e.dispatched_value_delta,
        e.realized_sold_value_delta,
        e.unsold_inventory_value_delta,
        e.payable_debit_delta,
        e.collected_credit_delta,
        e.running_net_receivable,
      ])
    );
  }

  // Computed form defaults
  const payerOrgSelected = orgById.get(paymentPayerId);
  const defaultReceiverId =
    payerOrgSelected?.parent_org_id ?? hqOrg?.id ?? currentOrgId;
  const activeSettingsProfile = profileByOrgId.get(settingsProfileOrgId) ?? null;
  const activeSettingsOrg = orgById.get(settingsProfileOrgId) ?? null;

  function renderGatewayLauncherCard(isModalView: boolean) {
    const selectedReceiverOrg = orgById.get(gatewayReceiverId);
    const receiverProfile = profileByOrgId.get(gatewayReceiverId);
    const hasProfileRails = Boolean(
      receiverProfile &&
        (receiverProfile.fonepay_merchant_id ||
          receiverProfile.esewa_id ||
          receiverProfile.khalti_id ||
          receiverProfile.bank_account_number)
    );

    return (
      <div
        className={cn(
          "rounded-2xl border border-slate-200 bg-white p-5 shadow-sm",
          isModalView && "border-0 p-0 shadow-none"
        )}
      >
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <QrCode className="h-4 w-4 text-emerald-600" />
              Pay Online / Dynamic Merchant QR
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Settle shop balances via live eSewa ePay v2, Khalti ePayment v2, or
              an EMVCo Dynamic Merchant QR backed by the receiver&apos;s payment
              profile.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5 text-[11px] font-semibold">
            <span
              className={cn(
                "rounded-full px-2.5 py-0.5",
                gatewayStatus.esewaConfigured
                  ? "bg-emerald-50 text-emerald-700"
                  : "bg-slate-100 text-slate-500"
              )}
            >
              eSewa: {gatewayStatus.esewaConfigured ? gatewayStatus.esewaEnv : "Unconfigured"}
            </span>
            <span
              className={cn(
                "rounded-full px-2.5 py-0.5",
                gatewayStatus.khaltiConfigured
                  ? "bg-indigo-50 text-indigo-700"
                  : "bg-slate-100 text-slate-500"
              )}
            >
              Khalti: {gatewayStatus.khaltiConfigured ? gatewayStatus.khaltiEnv : "Unconfigured"}
            </span>
            <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-emerald-700">
              Dynamic QR: Ready
            </span>
          </div>
        </div>

        {gatewayError && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{gatewayError}</span>
            </div>
            {activeDynamicQr?.profileMissing && (
              <button
                type="button"
                onClick={() => {
                  if (gatewayReceiverId) {
                    setSettingsProfileOrgId(gatewayReceiverId);
                  }
                  setGatewayModalOpen(false);
                  setActiveTab("SETTINGS");
                }}
                className="rounded-lg bg-slate-900 px-3 py-1 text-[11px] font-semibold text-white hover:bg-slate-800"
              >
                Configure Payment Profile
              </button>
            )}
          </div>
        )}

        <div className="mt-4 grid gap-4 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-7">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-500">
                  Paying Shop / Node
                </label>
                {currentRole === "SUB_DEALER" ? (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800">
                    {orgById.get(currentOrgId)?.name ?? "Your Shop"}
                  </div>
                ) : (
                  <OrgCombobox
                    options={regionalOrgOptions}
                    value={gatewayPayerId}
                    onChange={handleGatewayPayerChange}
                    placeholder="Select paying shop..."
                  />
                )}
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-500">
                  Credited Receiver (HQ / Parent)
                </label>
                <OrgCombobox
                  options={receiverOrgOptions}
                  value={gatewayReceiverId}
                  onChange={(val) => {
                    setGatewayReceiverId(val);
                    setActiveDynamicQr(null);
                  }}
                  placeholder="Select receiving store..."
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-500">
                  Amount (NPR)
                </label>
                <input
                  type="number"
                  min="1"
                  step="0.01"
                  value={gatewayAmount}
                  onChange={(e) => setGatewayAmount(e.target.value)}
                  placeholder="25000.00"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold tabular-nums outline-none focus:border-slate-900"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-500">
                  Reference / Invoice
                </label>
                <input
                  type="text"
                  value={gatewayReference}
                  onChange={(e) => setGatewayReference(e.target.value)}
                  placeholder="Settlement ref"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs outline-none focus:border-slate-900"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-500">
                  Dynamic QR Rail
                </label>
                <select
                  value={gatewayQrRail}
                  onChange={(e) =>
                    setGatewayQrRail(e.target.value as QrRailOption)
                  }
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs outline-none focus:border-slate-900"
                >
                  <option value="AUTO">Auto (Best Configured)</option>
                  <option value="FONEPAY">Fonepay QR</option>
                  <option value="NEPALPAY">NepalPay QR</option>
                  <option value="ESEWA">eSewa Merchant QR</option>
                  <option value="KHALTI">Khalti Merchant QR</option>
                  <option value="BANK_TRANSFER">Bank Transfer QR</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
              <span>
                Receiver Profile ({selectedReceiverOrg?.name ?? "Store HQ"}):{" "}
                {hasProfileRails ? (
                  <strong className="text-emerald-700">Configured</strong>
                ) : (
                  <strong className="text-amber-700">
                    No QR/Bank IDs saved yet
                  </strong>
                )}
              </span>
              {!hasProfileRails && (isHqAdmin || gatewayReceiverId === currentOrgId) && (
                <button
                  type="button"
                  onClick={() => {
                    if (gatewayReceiverId) {
                      setSettingsProfileOrgId(gatewayReceiverId);
                    }
                    setGatewayModalOpen(false);
                    setActiveTab("SETTINGS");
                  }}
                  className="font-semibold text-emerald-700 hover:underline"
                >
                  Set Up in Payment Settings →
                </button>
              )}
            </div>

            <div className="grid gap-2 sm:grid-cols-3">
              <button
                type="button"
                disabled={gatewayBusy !== null || !gatewayStatus.esewaConfigured}
                onClick={() => void initiateEsewaSettlement()}
                title={
                  gatewayStatus.esewaConfigured
                    ? "Redirect to eSewa ePay v2"
                    : "Configure ESEWA_MERCHANT_CODE and ESEWA_SECRET_KEY on server"
                }
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2.5 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {gatewayBusy === "ESEWA" ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ExternalLink className="h-4 w-4" />
                )}
                Pay via eSewa
              </button>

              <button
                type="button"
                disabled={
                  gatewayBusy !== null || !gatewayStatus.khaltiConfigured
                }
                onClick={() => void initiateKhaltiSettlement()}
                title={
                  gatewayStatus.khaltiConfigured
                    ? "Redirect to Khalti ePayment v2"
                    : "Configure KHALTI_SECRET_KEY on server"
                }
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2.5 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {gatewayBusy === "KHALTI" ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ExternalLink className="h-4 w-4" />
                )}
                Pay via Khalti
              </button>

              <button
                type="button"
                disabled={gatewayBusy !== null}
                onClick={() => void generateDynamicQrSettlement()}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2.5 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:opacity-60"
              >
                {gatewayBusy === "DYNAMIC_QR" ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <QrCode className="h-4 w-4 text-emerald-400" />
                )}
                Dynamic QR
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 lg:col-span-5">
            {activeDynamicQr?.ok && activeDynamicQr.qrDataUrl ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800">
                    {activeDynamicQr.rail ?? "DYNAMIC QR"}
                  </span>
                  <span className="font-mono text-[10px] text-slate-500">
                    {activeDynamicQr.transactionUuid}
                  </span>
                </div>

                <div className="flex flex-col items-center rounded-xl border border-slate-200 bg-white p-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={activeDynamicQr.qrDataUrl}
                    alt="Dynamic Merchant Payment QR"
                    className="h-44 w-44 rounded-lg object-contain"
                  />
                  <p className="mt-2 text-sm font-bold tabular-nums text-slate-900">
                    {formatNPR(activeDynamicQr.amount ?? 0)}
                  </p>
                  <p className="text-xs font-semibold text-slate-700">
                    {activeDynamicQr.merchantName}
                  </p>
                  <p className="font-mono text-[10px] text-slate-500">
                    ID: {activeDynamicQr.accountId} • Ref:{" "}
                    {activeDynamicQr.reference}
                  </p>
                </div>

                {activeDynamicQr.bankDetails?.accountNumber && (
                  <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11px] text-slate-700">
                    <p className="font-bold text-slate-900">
                      Bank Transfer Details
                    </p>
                    <p>
                      {activeDynamicQr.bankDetails.bankName ?? "Bank"} •{" "}
                      {activeDynamicQr.bankDetails.branch ?? "Main Branch"}
                    </p>
                    <p className="font-mono">
                      A/C: {activeDynamicQr.bankDetails.accountNumber} (
                      {activeDynamicQr.bankDetails.accountName})
                    </p>
                  </div>
                )}

                <div className="space-y-2 border-t border-slate-200 pt-2">
                  <input
                    type="text"
                    value={qrConfirmRefId}
                    onChange={(e) => setQrConfirmRefId(e.target.value)}
                    placeholder="UTR / Fonepay / Bank Txn Reference #"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-slate-900"
                  />
                  <input
                    type="text"
                    value={qrConfirmNotes}
                    onChange={(e) => setQrConfirmNotes(e.target.value)}
                    placeholder="Confirmation note (optional)"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-slate-900"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={gatewayBusy !== null}
                      onClick={() => void confirmActiveDynamicQr()}
                      className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                    >
                      {gatewayBusy === "CONFIRM_QR" ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      )}
                      Confirm QR Settled
                    </button>
                    {activeDynamicQr.transactionUuid && (
                      <button
                        type="button"
                        disabled={gatewayBusy !== null}
                        onClick={() =>
                          void cancelDynamicQr(activeDynamicQr.transactionUuid!)
                        }
                        className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-60"
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex h-full min-h-48 flex-col items-center justify-center text-center">
                <Smartphone className="h-8 w-8 text-slate-400" />
                <p className="mt-2 text-xs font-semibold text-slate-700">
                  Live Payment Preview
                </p>
                <p className="mt-1 max-w-xs text-[11px] text-slate-500">
                  Choose a paying shop and amount, then click{" "}
                  <strong>Dynamic QR</strong> to render an exact NPR merchant QR
                  with bank details, or redirect via <strong>eSewa</strong> /{" "}
                  <strong>Khalti</strong>.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="no-print flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
            <CreditCard className="h-5 w-5 text-emerald-600" />
            Financial Center, P&amp;L &amp; Khata Settlements
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Real-time POS P&amp;L, payment method cashbook, shop operating
            expenses, Khata ledgers, and eSewa / Khalti / Dynamic QR settlements.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setExpenseFormOrgId(currentOrgId);
              setExpenseModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            <Receipt className="h-4 w-4 text-amber-600" />
            Record Expense
          </button>
          <button
            type="button"
            onClick={() => openPayOnlineForShop(gatewayPayerId || currentOrgId)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100"
          >
            <QrCode className="h-4 w-4 text-emerald-600" />
            Pay Online / QR
          </button>
          <button
            type="button"
            onClick={() => openRecordPayment()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
          >
            <Plus className="h-4 w-4 text-emerald-400" />
            Record Collection
          </button>
        </div>
      </div>

      {/* Gateway Callback Banner */}
      {paymentNotice && (
        <div
          className={cn(
            "no-print flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-3 text-sm",
            paymentNotice.status === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-amber-200 bg-amber-50 text-amber-900"
          )}
        >
          <div className="flex items-center gap-2">
            {paymentNotice.status === "success" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" />
            )}
            <span>
              {paymentNotice.status === "success"
                ? `${(paymentNotice.provider ?? "Gateway").toUpperCase()} payment verified and posted${paymentNotice.tx ? ` (${paymentNotice.tx})` : ""}.`
                : `${(paymentNotice.provider ?? "Gateway").toUpperCase()} payment ${paymentNotice.status}${paymentNotice.reason ? `: ${paymentNotice.reason}` : ""}${paymentNotice.tx ? ` (${paymentNotice.tx})` : ""}.`}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setPaymentNotice(null)}
            className="text-xs font-semibold hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Action Feedback Banner */}
      {feedback && (
        <div
          className={cn(
            "no-print flex items-center justify-between rounded-xl border px-4 py-3 text-sm",
            feedback.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-red-200 bg-red-50 text-red-800"
          )}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs font-semibold hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* 5-Tab Navigation Bar */}
      <div className="no-print rounded-2xl border border-slate-200 bg-white p-2 shadow-sm">
        <div className="flex gap-1.5 overflow-x-auto">
          {(
            [
              { id: "OVERVIEW", label: "Overview & P&L", icon: TrendingUp },
              {
                id: "ACCOUNTS",
                label: `Shop Accounts & Khata (${allAccountRows.length})`,
                icon: Building2,
              },
              {
                id: "PAYMENTS",
                label: `Payments & Gateways (${pendingCollections.length})`,
                icon: QrCode,
              },
              {
                id: "EXPENSES",
                label: `Expenses & Cashbook (${shopExpenses.length})`,
                icon: Wallet,
              },
              {
                id: "SETTINGS",
                label: `Aging & Payment Settings (${agingRows.length})`,
                icon: Settings,
              },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  "inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition",
                  isActive
                    ? "bg-slate-900 text-white"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* ==================================================================== */}
      {/* TAB 1: OVERVIEW & P&L                                                */}
      {/* ==================================================================== */}
      {activeTab === "OVERVIEW" && (
        <div className="no-print space-y-6">
          {/* Date Window + Shop Combobox + Export */}
          <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:flex-row lg:items-center lg:justify-between">
            <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1">
              {(
                [
                  { id: "TODAY", label: "Today" },
                  { id: "7D", label: "7D" },
                  { id: "30D", label: "30D" },
                  { id: "ALL", label: "All" },
                ] as const
              ).map((win) => (
                <button
                  key={win.id}
                  type="button"
                  onClick={() => setDateWindow(win.id)}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition",
                    dateWindow === win.id
                      ? "bg-slate-900 text-white"
                      : "text-slate-600 hover:text-slate-900"
                  )}
                >
                  <Calendar className="h-3 w-3" />
                  {win.label}
                </button>
              ))}
            </div>

            <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
              {allOrgOptions.length > 1 && (
                <div className="w-full sm:w-80">
                  <OrgCombobox
                    options={allOrgOptions}
                    value={overviewShopFilter}
                    onChange={setOverviewShopFilter}
                    allOptionLabel="All Scoped Shops & HQ"
                    allOptionValue="ALL"
                    placeholder="Filter P&L by shop..."
                  />
                </div>
              )}
              <button
                type="button"
                onClick={exportOverviewPnlCsv}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </button>
            </div>
          </div>

          {/* Top 6 P&L KPI Cards */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs font-semibold uppercase text-slate-500">
                Gross Sales Revenue
              </p>
              <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900">
                {formatNPR(pnlMetrics.grossRevenue)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {pnlMetrics.invoiceCount} invoices • VAT{" "}
                {formatNPR(pnlMetrics.totalVat, { showDecimals: false })} • Disc{" "}
                {formatNPR(pnlMetrics.totalDiscount, { showDecimals: false })}
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs font-semibold uppercase text-slate-500">
                Realized COGS / Cost
              </p>
              <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900">
                {formatNPR(pnlMetrics.realizedCogs)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Wholesale / Store settlement cost of goods sold
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold uppercase text-slate-500">
                  Gross Profit &amp; Margin
                </p>
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums",
                    pnlMetrics.grossProfit >= 0
                      ? "bg-emerald-50 text-emerald-700"
                      : "bg-red-50 text-red-700"
                  )}
                >
                  {pnlMetrics.grossMarginPct.toFixed(1)}%
                </span>
              </div>
              <p
                className={cn(
                  "mt-2 text-2xl font-bold tabular-nums",
                  pnlMetrics.grossProfit >= 0
                    ? "text-emerald-700"
                    : "text-red-700"
                )}
              >
                {formatNPR(pnlMetrics.grossProfit)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Revenue minus realized COGS
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs font-semibold uppercase text-slate-500">
                Operating Expenses
              </p>
              <p className="mt-2 text-2xl font-bold tabular-nums text-amber-800">
                {formatNPR(pnlMetrics.operatingExpenses)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {pnlMetrics.expenseCount} recorded expense entries
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs font-semibold uppercase text-slate-500">
                Net Profit
              </p>
              <p
                className={cn(
                  "mt-2 flex items-center gap-1 text-2xl font-bold tabular-nums",
                  pnlMetrics.netProfit >= 0
                    ? "text-emerald-700"
                    : "text-red-700"
                )}
              >
                {pnlMetrics.netProfit >= 0 ? (
                  <ArrowUpRight className="h-5 w-5" />
                ) : (
                  <ArrowDownRight className="h-5 w-5" />
                )}
                {formatNPR(pnlMetrics.netProfit)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Gross Profit minus operating expenses
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs font-semibold uppercase text-slate-500">
                {isSelfScopedShop
                  ? "Net Payable to Store / Parent"
                  : "Net Pending Receivables"}
              </p>
              <p className="mt-2 text-2xl font-bold tabular-nums text-amber-700">
                {formatNPR(pnlMetrics.scopedReceivableOrPayable)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Pending verification: {formatNPR(summaryTotals.pendingVerify)}
              </p>
            </div>
          </div>

          {/* Payment Method Cashbook Breakdown */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Payment Method Cashbook Breakdown
                </h2>
                <p className="text-xs text-slate-500">
                  Exact POS amounts collected by tender plus unpaid credit sales
                  balance.
                </p>
              </div>
              <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold tabular-nums text-slate-700">
                Reconciled Total: {formatNPR(pnlMetrics.grossRevenue)}
              </span>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
              {ALL_PAYMENT_METHODS.map((method) => {
                const stat = pnlMetrics.cashbookByMethod[method];
                return (
                  <div
                    key={method}
                    className="rounded-xl border border-slate-200 bg-slate-50 p-3"
                  >
                    <p className="text-[11px] font-semibold uppercase text-slate-500">
                      {PAYMENT_METHOD_LABELS[method]}
                    </p>
                    <p className="mt-1.5 text-base font-bold tabular-nums text-slate-900">
                      {formatNPR(stat.amount)}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {stat.count} txns
                    </p>
                  </div>
                );
              })}

              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
                <p className="text-[11px] font-semibold uppercase text-amber-800">
                  Credit / Unpaid Balance
                </p>
                <p className="mt-1.5 text-base font-bold tabular-nums text-amber-900">
                  {formatNPR(pnlMetrics.creditDueTotal)}
                </p>
                <p className="mt-0.5 text-[11px] text-amber-700">
                  Total − Paid at POS
                </p>
              </div>
            </div>
          </div>

          {/* Recent Sales Financial Ledger */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Recent Sales Financial Ledger ({filteredOverviewSales.length})
                </h2>
                <p className="text-xs text-slate-500">
                  Real-time POS invoice revenue, settlement cost, profit, and
                  paid vs credit due.
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <span className="text-slate-500">Rows:</span>
                <select
                  value={salesPageSize}
                  onChange={(e) => setSalesPageSize(Number(e.target.value))}
                  className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs outline-none"
                >
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                </select>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-5 py-3">Invoice #</th>
                    <th className="px-3 py-3">BS Date</th>
                    <th className="px-3 py-3">Shop</th>
                    <th className="px-3 py-3">Tier</th>
                    <th className="px-3 py-3">Method</th>
                    <th className="px-3 py-3 text-right">Revenue</th>
                    <th className="px-3 py-3 text-right">Settlement Cost</th>
                    <th className="px-3 py-3 text-right">Profit</th>
                    <th className="px-5 py-3 text-right">Paid vs Credit Due</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paginatedOverviewSales.length === 0 ? (
                    <tr>
                      <td
                        colSpan={9}
                        className="px-6 py-10 text-center text-slate-500"
                      >
                        No POS sales transactions match the selected date window
                        and shop filter.
                      </td>
                    </tr>
                  ) : (
                    paginatedOverviewSales.map((sale) => {
                      const seller = orgById.get(sale.seller_org_id);
                      const revenue = Number(sale.total_amount ?? 0);
                      const cost = Number(sale.showroom_settlement_total ?? 0);
                      const profit = revenue - cost;
                      const paid = Math.max(
                        0,
                        Math.min(Number(sale.amount_paid_at_pos ?? 0), revenue)
                      );
                      const creditDue = Math.max(0, revenue - paid);

                      return (
                        <tr key={sale.id} className="hover:bg-slate-50/70">
                          <td className="px-5 py-3 font-mono font-bold text-slate-900">
                            {sale.invoice_number}
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap text-slate-600">
                            <p>{toBikramSambat(sale.sold_at_device)}</p>
                            <p className="text-[10px] text-slate-400">
                              {formatDateTimeNst(sale.sold_at_device)}
                            </p>
                          </td>
                          <td className="px-3 py-3">
                            <p className="font-semibold text-slate-900">
                              {seller?.name ?? sale.seller_org_id}
                            </p>
                            <p className="font-mono text-[10px] text-slate-500">
                              {seller?.code ?? ""}
                            </p>
                          </td>
                          <td className="px-3 py-3">
                            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                              {PRICE_TIER_LABELS[sale.sale_tier]}
                            </span>
                          </td>
                          <td className="px-3 py-3 font-medium text-slate-700">
                            {PAYMENT_METHOD_LABELS[sale.payment_method]}
                          </td>
                          <td className="px-3 py-3 text-right font-semibold tabular-nums text-slate-900">
                            {formatNPR(revenue)}
                          </td>
                          <td className="px-3 py-3 text-right tabular-nums text-slate-600">
                            {formatNPR(cost)}
                          </td>
                          <td
                            className={cn(
                              "px-3 py-3 text-right font-semibold tabular-nums",
                              profit >= 0 ? "text-emerald-700" : "text-red-700"
                            )}
                          >
                            {formatNPR(profit)}
                          </td>
                          <td className="px-5 py-3 text-right tabular-nums">
                            {creditDue <= 0.01 ? (
                              <span className="inline-flex rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                                Paid {formatNPR(paid, { showDecimals: false })}
                              </span>
                            ) : (
                              <div>
                                <span className="inline-flex rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                                  Due {formatNPR(creditDue)}
                                </span>
                                {paid > 0 && (
                                  <p className="mt-0.5 text-[10px] text-slate-500">
                                    Paid {formatNPR(paid, { showDecimals: false })}
                                  </p>
                                )}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {filteredOverviewSales.length > salesPageSize && (
              <div className="flex items-center justify-between border-t border-slate-200 px-5 py-3 text-xs text-slate-600">
                <span>
                  Page {salesPage} of {salesTotalPages} ({filteredOverviewSales.length} total)
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={salesPage <= 1}
                    onClick={() => setSalesPage((p) => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 font-semibold hover:bg-slate-50 disabled:opacity-40"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    Prev
                  </button>
                  <button
                    type="button"
                    disabled={salesPage >= salesTotalPages}
                    onClick={() =>
                      setSalesPage((p) => Math.min(salesTotalPages, p + 1))
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 font-semibold hover:bg-slate-50 disabled:opacity-40"
                  >
                    Next
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 2: SHOP ACCOUNTS & KHATA                                         */}
      {/* ==================================================================== */}
      {activeTab === "ACCOUNTS" && (
        <div className="no-print space-y-4">
          <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:flex-row lg:items-center lg:justify-between">
            <div className="grid flex-1 gap-2 sm:grid-cols-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search shop, code, PAN..."
                  className="w-full rounded-xl border border-slate-300 py-2 pl-9 pr-3 text-xs outline-none focus:border-slate-900"
                />
              </div>
              <select
                value={provinceFilter}
                onChange={(e) => setProvinceFilter(e.target.value)}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs outline-none focus:border-slate-900"
              >
                <option value="ALL">All 7 Provinces</option>
                {provinces.map((p) => (
                  <option key={p.id} value={String(p.id)}>
                    {p.code} — {p.name_en}
                  </option>
                ))}
              </select>
              <select
                value={modeFilter}
                onChange={(e) => setModeFilter(e.target.value)}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs outline-none focus:border-slate-900"
              >
                <option value="ALL">All Settlement Modes</option>
                <option value="CONSIGNMENT">Consignment</option>
                <option value="CREDIT_WHOLESALE">Credit Wholesale</option>
                <option value="HYBRID">Hybrid</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={accountsPageSize}
                onChange={(e) => setAccountsPageSize(Number(e.target.value))}
                className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold outline-none"
              >
                <option value={25}>25 / page</option>
                <option value={50}>50 / page</option>
                <option value={100}>100 / page</option>
              </select>
              <button
                type="button"
                onClick={exportAccountsCsv}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </button>
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-5 py-3">Shopkeeper / Node</th>
                    <th className="px-3 py-3 text-right">Dispatched</th>
                    <th className="px-3 py-3 text-right">Realized Sold</th>
                    <th className="px-3 py-3 text-right">Unsold Stock</th>
                    <th className="px-3 py-3 text-right">Verified Paid</th>
                    <th className="px-3 py-3 text-right">Pending Due</th>
                    <th className="px-3 py-3">Credit Utilization</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paginatedAccountRows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={8}
                        className="px-6 py-10 text-center text-slate-500"
                      >
                        No shop accounts match your current filters.
                      </td>
                    </tr>
                  ) : (
                    paginatedAccountRows.map((row) => (
                      <tr key={row.org.id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3.5">
                          <p className="font-semibold text-slate-900">
                            {row.org.name}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {row.province?.code ?? row.org.province_id} •{" "}
                            {row.org.code} •{" "}
                            {SETTLEMENT_MODE_LABELS[row.org.settlement_mode]}
                          </p>
                        </td>
                        <td className="px-3 py-3.5 text-right tabular-nums text-slate-700">
                          {formatNPR(row.totalDispatched)}
                        </td>
                        <td className="px-3 py-3.5 text-right font-semibold tabular-nums text-emerald-700">
                          {formatNPR(row.realizedSold)}
                        </td>
                        <td className="px-3 py-3.5 text-right tabular-nums text-slate-600">
                          {formatNPR(row.unsoldInventory)}
                        </td>
                        <td className="px-3 py-3.5 text-right">
                          <p className="font-semibold tabular-nums text-slate-900">
                            {formatNPR(row.verifiedTotal)}
                          </p>
                          <p className="text-[10px] tabular-nums text-slate-500">
                            Cash {formatNPR(row.cashCollected, { showDecimals: false })} • Bank{" "}
                            {formatNPR(row.bankTransfers, { showDecimals: false })}
                          </p>
                        </td>
                        <td className="px-3 py-3.5 text-right">
                          <p className="font-bold tabular-nums text-amber-800">
                            {formatNPR(row.pendingReceivables)}
                          </p>
                          {row.pendingVerification > 0 && (
                            <p className="text-[10px] tabular-nums text-sky-700">
                              {formatNPR(row.pendingVerification, {
                                showDecimals: false,
                              })}{" "}
                              unverified
                            </p>
                          )}
                        </td>
                        <td className="px-3 py-3.5 min-w-36">
                          <div className="flex items-center justify-between text-[10px] font-semibold text-slate-600">
                            <span>{row.creditUtilizationPct}%</span>
                            <span className="tabular-nums">
                              Limit{" "}
                              {formatNPR(row.creditLimit, {
                                showDecimals: false,
                              })}
                            </span>
                          </div>
                          <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                            <div
                              className={cn(
                                "h-full rounded-full transition-all",
                                row.creditUtilizationPct >= 90
                                  ? "bg-red-500"
                                  : row.creditUtilizationPct >= 70
                                    ? "bg-amber-500"
                                    : "bg-emerald-500"
                              )}
                              style={{ width: `${row.creditUtilizationPct}%` }}
                            />
                          </div>
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => openStatementModal(row.org.id)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-100"
                            >
                              <FileText className="h-3.5 w-3.5" />
                              Statement
                            </button>
                            <button
                              type="button"
                              onClick={() => openRecordPayment(row.org.id)}
                              className="rounded-lg bg-slate-900 px-2.5 py-1 font-semibold text-white hover:bg-slate-800"
                            >
                              Collect
                            </button>
                            <button
                              type="button"
                              onClick={() => openPayOnlineForShop(row.org.id)}
                              className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-800 hover:bg-emerald-100"
                            >
                              <QrCode className="h-3.5 w-3.5" />
                              Pay Online
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {filteredAccountRows.length > accountsPageSize && (
              <div className="flex items-center justify-between border-t border-slate-200 px-5 py-3 text-xs text-slate-600">
                <span>
                  Showing {(accountsPage - 1) * accountsPageSize + 1}–
                  {Math.min(
                    accountsPage * accountsPageSize,
                    filteredAccountRows.length
                  )}{" "}
                  of {filteredAccountRows.length} shops
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={accountsPage <= 1}
                    onClick={() => setAccountsPage((p) => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 font-semibold hover:bg-slate-50 disabled:opacity-40"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    Prev
                  </button>
                  <button
                    type="button"
                    disabled={accountsPage >= accountsTotalPages}
                    onClick={() =>
                      setAccountsPage((p) =>
                        Math.min(accountsTotalPages, p + 1)
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 font-semibold hover:bg-slate-50 disabled:opacity-40"
                  >
                    Next
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 3: PAYMENTS & GATEWAYS                                           */}
      {/* ==================================================================== */}
      {activeTab === "PAYMENTS" && (
        <div className="no-print space-y-6">
          {/* Online Gateway & Dynamic QR Launcher */}
          {renderGatewayLauncherCard(false)}

          {/* Collection Verification Queue */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Collection Verification Queue ({filteredQueueCollections.length})
                </h2>
                <p className="text-xs text-slate-500">
                  Approve, reject, mark bounced cheques, or print official
                  receipt vouchers.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={queueStatusFilter}
                  onChange={(e) =>
                    setQueueStatusFilter(
                      e.target.value as typeof queueStatusFilter
                    )
                  }
                  className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs outline-none"
                >
                  <option value="ALL">All Collections</option>
                  <option value="PENDING_VERIFICATION">
                    Pending ({pendingCollections.length})
                  </option>
                  <option value="VERIFIED">Verified</option>
                  <option value="REJECTED_OR_BOUNCED">
                    Rejected / Bounced
                  </option>
                </select>
                <button
                  type="button"
                  onClick={exportCollectionsCsv}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export CSV
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-5 py-3">Collection #</th>
                    <th className="px-3 py-3">Payer Shop → Receiver</th>
                    <th className="px-3 py-3">Method &amp; Ref</th>
                    <th className="px-3 py-3">Date (BS)</th>
                    <th className="px-3 py-3 text-right">Amount</th>
                    <th className="px-3 py-3">Status</th>
                    <th className="px-5 py-3 text-right">Actions / Voucher</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredQueueCollections.length === 0 ? (
                    <tr>
                      <td
                        colSpan={7}
                        className="px-6 py-10 text-center text-slate-500"
                      >
                        No payment collections match the selected filter.
                      </td>
                    </tr>
                  ) : (
                    filteredQueueCollections.map((p) => {
                      const payer = orgById.get(p.payer_org_id);
                      const receiver = orgById.get(p.receiver_org_id);
                      const canVerifyRow =
                        canVerify &&
                        p.status === "PENDING_VERIFICATION" &&
                        (isHqAdmin ||
                          (currentRole === "SHOPKEEPER" &&
                            p.receiver_org_id === currentOrgId));

                      return (
                        <tr key={p.id} className="hover:bg-slate-50/70">
                          <td className="px-5 py-3.5 font-mono font-bold text-slate-900">
                            {p.collection_number}
                          </td>
                          <td className="px-3 py-3.5">
                            <p className="font-semibold text-slate-900">
                              {payer?.name ?? p.payer_org_id}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              To: {receiver?.name ?? p.receiver_org_id}
                            </p>
                          </td>
                          <td className="px-3 py-3.5">
                            <p className="font-semibold text-slate-800">
                              {PAYMENT_METHOD_LABELS[p.payment_method]}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {p.reference_number
                                ? `Ref ${p.reference_number}`
                                : "—"}
                              {p.bank_name ? ` • ${p.bank_name}` : ""}
                            </p>
                          </td>
                          <td className="px-3 py-3.5 whitespace-nowrap text-slate-600">
                            {toBikramSambat(p.collected_at)}
                          </td>
                          <td className="px-3 py-3.5 text-right font-bold tabular-nums text-slate-900">
                            {formatNPR(p.amount)}
                          </td>
                          <td className="px-3 py-3.5">
                            <span
                              className={cn(
                                "inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold",
                                p.status === "VERIFIED"
                                  ? "bg-emerald-50 text-emerald-700"
                                  : p.status === "PENDING_VERIFICATION"
                                    ? "bg-amber-50 text-amber-800"
                                    : "bg-red-50 text-red-700"
                              )}
                            >
                              {p.status}
                            </span>
                            {p.rejection_reason && (
                              <p className="mt-0.5 text-[10px] text-red-600">
                                {p.rejection_reason}
                              </p>
                            )}
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => openVoucherModal(p)}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                              >
                                <Printer className="h-3 w-3" />
                                Voucher
                              </button>
                              {canVerifyRow && (
                                <>
                                  <button
                                    type="button"
                                    disabled={verifyingId === p.id}
                                    onClick={() =>
                                      void handleVerifyImmediate(p.id)
                                    }
                                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                                  >
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                    Verify
                                  </button>
                                  <button
                                    type="button"
                                    disabled={verifyingId === p.id}
                                    onClick={() =>
                                      openRejectModal(p, "REJECTED")
                                    }
                                    className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-50"
                                  >
                                    <XCircle className="h-3.5 w-3.5" />
                                    Reject
                                  </button>
                                  {p.payment_method === "CHEQUE" && (
                                    <button
                                      type="button"
                                      disabled={verifyingId === p.id}
                                      onClick={() =>
                                        openRejectModal(p, "BOUNCED")
                                      }
                                      className="rounded-lg border border-amber-300 px-2 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-50"
                                    >
                                      Bounced
                                    </button>
                                  )}
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Gateway Transactions Audit Log */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-200 px-5 py-3.5">
              <h2 className="text-sm font-bold text-slate-900">
                Gateway Transactions Audit Log ({gatewayTransactions.length})
              </h2>
              <p className="text-xs text-slate-500">
                Audit trail of all eSewa, Khalti, and Dynamic Merchant QR
                initiations and callbacks.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-5 py-3">Transaction UUID</th>
                    <th className="px-3 py-3">Provider</th>
                    <th className="px-3 py-3">Purpose</th>
                    <th className="px-3 py-3">Org → Counterparty</th>
                    <th className="px-3 py-3">Gateway Ref</th>
                    <th className="px-3 py-3">Date (BS)</th>
                    <th className="px-3 py-3 text-right">Amount</th>
                    <th className="px-5 py-3 text-right">Status / Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {gatewayTransactions.length === 0 ? (
                    <tr>
                      <td
                        colSpan={8}
                        className="px-6 py-8 text-center text-slate-500"
                      >
                        No payment gateway transactions recorded yet.
                      </td>
                    </tr>
                  ) : (
                    gatewayTransactions.map((tx) => {
                      const org = orgById.get(tx.org_id);
                      const counterparty = tx.counterparty_org_id
                        ? orgById.get(tx.counterparty_org_id)
                        : null;
                      return (
                        <tr key={tx.id} className="hover:bg-slate-50/70">
                          <td className="px-5 py-3 font-mono font-semibold text-slate-900">
                            {tx.transaction_uuid}
                          </td>
                          <td className="px-3 py-3 font-semibold text-slate-700">
                            {GATEWAY_PROVIDER_LABELS[tx.provider]}
                          </td>
                          <td className="px-3 py-3 text-slate-600">
                            {tx.purpose}
                          </td>
                          <td className="px-3 py-3">
                            <p className="font-semibold text-slate-900">
                              {org?.name ?? tx.org_id}
                            </p>
                            {counterparty && (
                              <p className="text-[11px] text-slate-500">
                                → {counterparty.name}
                              </p>
                            )}
                          </td>
                          <td className="px-3 py-3 font-mono text-slate-600">
                            {tx.gateway_ref_id ?? tx.reference_id ?? "—"}
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap text-slate-600">
                            {toBikramSambat(tx.created_at)}
                          </td>
                          <td className="px-3 py-3 text-right font-bold tabular-nums text-slate-900">
                            {formatNPR(tx.amount)}
                          </td>
                          <td className="px-5 py-3 text-right">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <span
                                className={cn(
                                  "inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold",
                                  tx.status === "COMPLETED"
                                    ? "bg-emerald-50 text-emerald-700"
                                    : tx.status === "INITIATED"
                                      ? "bg-amber-50 text-amber-800"
                                      : "bg-red-50 text-red-700"
                                )}
                              >
                                {tx.status}
                              </span>
                              {tx.provider === "DYNAMIC_QR" &&
                                tx.status === "INITIATED" && (
                                  <>
                                    <button
                                      type="button"
                                      disabled={gatewayBusy !== null}
                                      onClick={() =>
                                        void confirmActiveDynamicQr(
                                          tx.transaction_uuid
                                        )
                                      }
                                      className="rounded-lg bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                                    >
                                      Confirm
                                    </button>
                                    <button
                                      type="button"
                                      disabled={gatewayBusy !== null}
                                      onClick={() =>
                                        void cancelDynamicQr(
                                          tx.transaction_uuid
                                        )
                                      }
                                      className="rounded-lg border border-slate-300 px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-60"
                                    >
                                      Cancel
                                    </button>
                                  </>
                                )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 4: EXPENSES & CASHBOOK                                           */}
      {/* ==================================================================== */}
      {activeTab === "EXPENSES" && (
        <div className="no-print space-y-6">
          {/* Toolbar */}
          <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:flex-row lg:items-center lg:justify-between">
            <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1">
              {(
                [
                  { id: "TODAY", label: "Today" },
                  { id: "7D", label: "7D" },
                  { id: "30D", label: "30D" },
                  { id: "ALL", label: "All" },
                ] as const
              ).map((win) => (
                <button
                  key={win.id}
                  type="button"
                  onClick={() => setExpenseWindow(win.id)}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition",
                    expenseWindow === win.id
                      ? "bg-slate-900 text-white"
                      : "text-slate-600 hover:text-slate-900"
                  )}
                >
                  <Calendar className="h-3 w-3" />
                  {win.label}
                </button>
              ))}
            </div>

            <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
              {allOrgOptions.length > 1 && (
                <div className="w-full sm:w-72">
                  <OrgCombobox
                    options={allOrgOptions}
                    value={expenseShopFilter}
                    onChange={setExpenseShopFilter}
                    allOptionLabel="All Scoped Shops & HQ"
                    allOptionValue="ALL"
                    placeholder="Filter expenses by shop..."
                  />
                </div>
              )}
              <button
                type="button"
                onClick={exportExpensesCsv}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </button>
              <button
                type="button"
                onClick={() => {
                  setExpenseFormOrgId(
                    expenseShopFilter !== "ALL"
                      ? expenseShopFilter
                      : currentOrgId
                  );
                  setExpenseModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                <Plus className="h-4 w-4 text-emerald-400" />
                Add Expense
              </button>
            </div>
          </div>

          {/* Cashbook & Expense Summary Strip */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 shadow-sm">
              <p className="flex items-center gap-1.5 text-xs font-bold uppercase text-emerald-800">
                <Banknote className="h-4 w-4" />
                Net Cash-in-Drawer
              </p>
              <p
                className={cn(
                  "mt-2 text-2xl font-bold tabular-nums",
                  cashbookExpensesSummary.netCashInDrawer >= 0
                    ? "text-emerald-900"
                    : "text-red-700"
                )}
              >
                {formatNPR(cashbookExpensesSummary.netCashInDrawer)}
              </p>
              <p className="mt-1 text-[11px] tabular-nums text-emerald-800">
                Cash Sales{" "}
                {formatNPR(cashbookExpensesSummary.cashSalesTotal, {
                  showDecimals: false,
                })}{" "}
                + Cash Col{" "}
                {formatNPR(cashbookExpensesSummary.verifiedCashCollections, {
                  showDecimals: false,
                })}{" "}
                − Cash Exp{" "}
                {formatNPR(cashbookExpensesSummary.cashExpenses, {
                  showDecimals: false,
                })}
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs font-semibold uppercase text-slate-500">
                Total Operating Expenses
              </p>
              <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900">
                {formatNPR(cashbookExpensesSummary.totalExpenses)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {filteredExpenses.length} entries in selected window
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs font-semibold uppercase text-slate-500">
                Paid in Cash
              </p>
              <p className="mt-2 text-2xl font-bold tabular-nums text-amber-800">
                {formatNPR(cashbookExpensesSummary.cashExpenses)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Deducted from physical cash drawer
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs font-semibold uppercase text-slate-500">
                Paid via Bank / Digital
              </p>
              <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900">
                {formatNPR(cashbookExpensesSummary.digitalBankExpenses)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Bank Transfer, Cheque, eSewa/Khalti, Fonepay
              </p>
            </div>
          </div>

          {/* Expenses by Category Breakdown */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="mb-3 text-sm font-bold text-slate-900">
              Expenses by Category
            </h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {ALL_EXPENSE_CATEGORIES.map((cat) => {
                const amt = cashbookExpensesSummary.byCategory[cat] ?? 0;
                const pct =
                  cashbookExpensesSummary.totalExpenses > 0
                    ? Math.round(
                        (amt / cashbookExpensesSummary.totalExpenses) * 100
                      )
                    : 0;
                return (
                  <div
                    key={cat}
                    className="rounded-xl border border-slate-200 bg-slate-50 p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={cn(
                          "rounded-md border px-2 py-0.5 text-[10px] font-semibold",
                          EXPENSE_CATEGORY_BADGE_CLASSES[cat]
                        )}
                      >
                        {EXPENSE_CATEGORY_LABELS[cat]}
                      </span>
                      <span className="text-[11px] font-semibold text-slate-500">
                        {pct}%
                      </span>
                    </div>
                    <p className="mt-2 text-base font-bold tabular-nums text-slate-900">
                      {formatNPR(amt)}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Expenses Ledger Table */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-200 px-5 py-3.5">
              <h2 className="text-sm font-bold text-slate-900">
                Operating Expenses Register ({filteredExpenses.length})
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-5 py-3">Date (BS)</th>
                    <th className="px-3 py-3">Shop / Store</th>
                    <th className="px-3 py-3">Category</th>
                    <th className="px-3 py-3">Description &amp; Ref</th>
                    <th className="px-3 py-3">Method</th>
                    <th className="px-3 py-3 text-right">Amount</th>
                    <th className="px-5 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredExpenses.length === 0 ? (
                    <tr>
                      <td
                        colSpan={7}
                        className="px-6 py-10 text-center text-slate-500"
                      >
                        No operating expenses recorded in this period. Click{" "}
                        <strong>Add Expense</strong> to log rent, salaries,
                        freight, or utilities.
                      </td>
                    </tr>
                  ) : (
                    filteredExpenses.map((exp) => {
                      const org = orgById.get(exp.org_id);
                      const canDelete =
                        isHqAdmin ||
                        currentRole === "PROVINCE_MANAGER" ||
                        exp.org_id === currentOrgId;
                      return (
                        <tr key={exp.id} className="hover:bg-slate-50/70">
                          <td className="px-5 py-3.5 whitespace-nowrap text-slate-600">
                            <p>{toBikramSambat(exp.incurred_at)}</p>
                            <p className="text-[10px] text-slate-400">
                              {toNstDateKey(exp.incurred_at)}
                            </p>
                          </td>
                          <td className="px-3 py-3.5">
                            <p className="font-semibold text-slate-900">
                              {org?.name ?? exp.org_id}
                            </p>
                            <p className="font-mono text-[10px] text-slate-500">
                              {org?.code ?? ""}
                            </p>
                          </td>
                          <td className="px-3 py-3.5">
                            <span
                              className={cn(
                                "inline-flex rounded-md border px-2 py-0.5 text-[10px] font-semibold",
                                EXPENSE_CATEGORY_BADGE_CLASSES[exp.category]
                              )}
                            >
                              {EXPENSE_CATEGORY_LABELS[exp.category]}
                            </span>
                          </td>
                          <td className="px-3 py-3.5">
                            <p className="text-slate-800">{exp.description}</p>
                            {exp.reference_number && (
                              <p className="font-mono text-[10px] text-slate-500">
                                Ref: {exp.reference_number}
                              </p>
                            )}
                          </td>
                          <td className="px-3 py-3.5 text-slate-700">
                            {PAYMENT_METHOD_LABELS[exp.payment_method]}
                          </td>
                          <td className="px-3 py-3.5 text-right font-bold tabular-nums text-slate-900">
                            {formatNPR(exp.amount)}
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            {canDelete && (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteExpense(exp)}
                                className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-50"
                              >
                                <Trash2 className="h-3 w-3" />
                                Delete
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 5: AGING & PAYMENT SETTINGS                                      */}
      {/* ==================================================================== */}
      {activeTab === "SETTINGS" && (
        <div className="no-print space-y-6">
          {/* Live Gateway Status Strip */}
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold uppercase text-slate-500">
                  eSewa ePay v2 API
                </p>
                <span
                  className={cn(
                    "rounded-full px-2.5 py-0.5 text-[11px] font-semibold",
                    gatewayStatus.esewaConfigured
                      ? "bg-emerald-50 text-emerald-700"
                      : "bg-amber-50 text-amber-800"
                  )}
                >
                  {gatewayStatus.esewaConfigured
                    ? `Live (${gatewayStatus.esewaEnv})`
                    : "Not Configured"}
                </span>
              </div>
              <p className="mt-2 text-xs text-slate-600">
                {gatewayStatus.esewaConfigured
                  ? "HMAC-SHA256 signed checkout and server-to-server status verification active."
                  : "Set ESEWA_MERCHANT_CODE and ESEWA_SECRET_KEY in environment variables to enable hosted checkout."}
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold uppercase text-slate-500">
                  Khalti ePayment v2 API
                </p>
                <span
                  className={cn(
                    "rounded-full px-2.5 py-0.5 text-[11px] font-semibold",
                    gatewayStatus.khaltiConfigured
                      ? "bg-indigo-50 text-indigo-700"
                      : "bg-amber-50 text-amber-800"
                  )}
                >
                  {gatewayStatus.khaltiConfigured
                    ? `Live (${gatewayStatus.khaltiEnv})`
                    : "Not Configured"}
                </span>
              </div>
              <p className="mt-2 text-xs text-slate-600">
                {gatewayStatus.khaltiConfigured
                  ? "KPG-2 checkout initiation and pidx lookup verification active."
                  : "Set KHALTI_SECRET_KEY in environment variables to enable Khalti hosted checkout."}
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold uppercase text-slate-500">
                  Dynamic Merchant QR
                </p>
                <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                  Active
                </span>
              </div>
              <p className="mt-2 text-xs text-slate-600">
                Generates exact-amount EMVCo NepalQR / Fonepay / eSewa / Khalti /
                Bank QR codes from each merchant&apos;s saved payment profile.
              </p>
            </div>
          </div>

          {/* Merchant Payment Profile Configuration */}
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="mb-4 flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
                  <Landmark className="h-4 w-4 text-emerald-600" />
                  Merchant Payment Profile &amp; Dynamic QR Details
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Configure eSewa ID, Khalti ID, Fonepay Merchant ID, and Bank
                  Account used when generating Dynamic Merchant QRs for this
                  organization.
                </p>
              </div>
              {isHqAdmin ? (
                <div className="w-full sm:w-80">
                  <OrgCombobox
                    options={allOrgOptions}
                    value={settingsProfileOrgId}
                    onChange={(val) => {
                      if (val) setSettingsProfileOrgId(val);
                    }}
                    placeholder="Select Store HQ or Shop..."
                  />
                </div>
              ) : (
                <span className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800">
                  {activeSettingsOrg?.name ?? "Your Organization"}
                </span>
              )}
            </div>

            {currentRole === "PROVINCE_MANAGER" ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
                Province Managers have read-only access to payment settings.
                Contact Central Store HQ Admin or the shop owner to update
                merchant QR credentials.
              </div>
            ) : (
              <form
                key={settingsProfileOrgId}
                action={profileFormAction}
                className="space-y-4"
              >
                <input
                  type="hidden"
                  name="orgId"
                  value={settingsProfileOrgId}
                />

                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600">
                      Merchant Display Name
                    </label>
                    <input
                      name="merchantDisplayName"
                      defaultValue={
                        activeSettingsProfile?.merchant_display_name ??
                        activeSettingsOrg?.name ??
                        ""
                      }
                      placeholder="e.g., Central Store HQ"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs outline-none focus:border-slate-900"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600">
                      eSewa Merchant / Wallet ID
                    </label>
                    <input
                      name="esewaId"
                      defaultValue={activeSettingsProfile?.esewa_id ?? ""}
                      placeholder="98XXXXXXXX or Merchant ID"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs outline-none focus:border-slate-900"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600">
                      Khalti Merchant / Wallet ID
                    </label>
                    <input
                      name="khaltiId"
                      defaultValue={activeSettingsProfile?.khalti_id ?? ""}
                      placeholder="98XXXXXXXX or Khalti ID"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs outline-none focus:border-slate-900"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600">
                      Fonepay / NepalPay Merchant ID
                    </label>
                    <input
                      name="fonepayMerchantId"
                      defaultValue={
                        activeSettingsProfile?.fonepay_merchant_id ?? ""
                      }
                      placeholder="Fonepay Merchant Code"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs outline-none focus:border-slate-900"
                    />
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600">
                      Bank Name
                    </label>
                    <input
                      name="bankName"
                      defaultValue={activeSettingsProfile?.bank_name ?? ""}
                      placeholder="e.g., Nabil Bank Ltd."
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs outline-none focus:border-slate-900"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600">
                      Account Holder Name
                    </label>
                    <input
                      name="bankAccountName"
                      defaultValue={
                        activeSettingsProfile?.bank_account_name ?? ""
                      }
                      placeholder="Registered business name"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs outline-none focus:border-slate-900"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600">
                      Bank Account Number
                    </label>
                    <input
                      name="bankAccountNumber"
                      defaultValue={
                        activeSettingsProfile?.bank_account_number ?? ""
                      }
                      placeholder="Account number"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs outline-none focus:border-slate-900"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600">
                      Bank Branch
                    </label>
                    <input
                      name="bankBranch"
                      defaultValue={activeSettingsProfile?.bank_branch ?? ""}
                      placeholder="e.g., New Road, Kathmandu"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs outline-none focus:border-slate-900"
                    />
                  </div>
                </div>

                <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                  <div className="flex-1">
                    <label className="mb-1 block text-xs font-semibold text-slate-600">
                      QR Payment Note / Instruction
                    </label>
                    <input
                      name="qrNote"
                      defaultValue={activeSettingsProfile?.qr_note ?? ""}
                      placeholder="Shown inside generated Dynamic Merchant QRs"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs outline-none focus:border-slate-900"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={isSavingProfile}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-5 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                  >
                    {isSavingProfile ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <ShieldCheck className="h-4 w-4 text-emerald-400" />
                    )}
                    {isSavingProfile ? "Saving..." : "Save Payment Profile"}
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* FIFO Aging Receivables Table */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  FIFO Aging Receivables ({agingRows.length})
                </h2>
                <p className="text-xs text-slate-500">
                  Verified collections absorb oldest payable debits first (0–15,
                  16–30, 31–60, 60+ days).
                </p>
              </div>
              <button
                type="button"
                onClick={exportAgingCsv}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" />
                Export Aging CSV
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-5 py-3">Shopkeeper</th>
                    <th className="px-3 py-3 text-right">0–15 Days</th>
                    <th className="px-3 py-3 text-right">16–30 Days</th>
                    <th className="px-3 py-3 text-right">31–60 Days</th>
                    <th className="px-3 py-3 text-right">60+ Days</th>
                    <th className="px-5 py-3 text-right">Total Open Due</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {agingRows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="px-6 py-10 text-center text-slate-500"
                      >
                        Zero overdue or open receivables across scoped
                        accounts.
                      </td>
                    </tr>
                  ) : (
                    agingRows.map((row) => (
                      <tr key={row.org.id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3.5">
                          <p className="font-semibold text-slate-900">
                            {row.org.name}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {row.province?.code} • Credit Limit{" "}
                            {formatNPR(row.org.credit_limit, {
                              showDecimals: false,
                            })}
                          </p>
                        </td>
                        <td className="px-3 py-3.5 text-right tabular-nums">
                          {formatNPR(row.b0_15)}
                        </td>
                        <td className="px-3 py-3.5 text-right tabular-nums text-amber-700">
                          {formatNPR(row.b16_30)}
                        </td>
                        <td className="px-3 py-3.5 text-right tabular-nums text-amber-800">
                          {formatNPR(row.b31_60)}
                        </td>
                        <td className="px-3 py-3.5 text-right font-semibold tabular-nums text-red-700">
                          {formatNPR(row.b60plus)}
                        </td>
                        <td className="px-5 py-3.5 text-right font-bold tabular-nums text-slate-900">
                          {formatNPR(row.pendingReceivables)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* IN-APP REJECTION / CHEQUE BOUNCE REASON MODAL (Replaces prompt)      */}
      {/* ==================================================================== */}
      {rejectTarget && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {rejectTarget.decision === "BOUNCED"
                    ? "Mark Cheque as Bounced"
                    : "Reject Payment Collection"}
                </h2>
                <p className="font-mono text-xs text-slate-500">
                  {rejectTarget.collection.collection_number} •{" "}
                  {formatNPR(rejectTarget.collection.amount)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-3">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                <p>
                  <strong>Payer:</strong>{" "}
                  {orgById.get(rejectTarget.collection.payer_org_id)?.name ??
                    rejectTarget.collection.payer_org_id}
                </p>
                <p>
                  <strong>Method:</strong>{" "}
                  {PAYMENT_METHOD_LABELS[rejectTarget.collection.payment_method]}
                  {rejectTarget.collection.reference_number
                    ? ` • Ref ${rejectTarget.collection.reference_number}`
                    : ""}
                </p>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  {rejectTarget.decision === "BOUNCED"
                    ? "Cheque Bounce Reference / Remarks"
                    : "Rejection Reason"}
                </label>
                <textarea
                  rows={3}
                  value={rejectReasonInput}
                  onChange={(e) => setRejectReasonInput(e.target.value)}
                  placeholder={
                    rejectTarget.decision === "BOUNCED"
                      ? "Enter bank bounce memo # or remarks..."
                      : "Explain why this payment submission is rejected..."
                  }
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs outline-none focus:border-slate-900"
                />
              </div>

              <div className="flex flex-wrap gap-1.5">
                {REJECT_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setRejectReasonInput(preset)}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                  >
                    {preset}
                  </button>
                ))}
              </div>

              {rejectError && (
                <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{rejectError}</span>
                </div>
              )}

              <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => setRejectTarget(null)}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={verifyingId === rejectTarget.collection.id}
                  onClick={() => void submitRejectModal()}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white disabled:opacity-60",
                    rejectTarget.decision === "BOUNCED"
                      ? "bg-amber-700 hover:bg-amber-800"
                      : "bg-red-600 hover:bg-red-700"
                  )}
                >
                  {verifyingId === rejectTarget.collection.id && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  Confirm{" "}
                  {rejectTarget.decision === "BOUNCED" ? "Bounced" : "Reject"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* RECORD OPERATING EXPENSE MODAL                                       */}
      {/* ==================================================================== */}
      {expenseModalOpen && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Record Operating Expense
                </h2>
                <p className="text-xs text-slate-500">
                  Deducts from Net Profit (and Cash-in-Drawer if paid in Cash).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setExpenseModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {expenseState.error && (
              <div className="mb-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{expenseState.error}</span>
              </div>
            )}

            <form
              action={expenseFormAction}
              onSubmitCapture={(e) => {
                const inp = e.currentTarget.elements.namedItem(
                  "idempotencyKey"
                ) as HTMLInputElement | null;
                if (inp && !inp.value) {
                  const nextKey =
                    typeof crypto !== "undefined" &&
                    typeof crypto.randomUUID === "function"
                      ? crypto.randomUUID()
                      : `exp-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
                  inp.value = nextKey;
                  setExpenseIdemKey(nextKey);
                }
              }}
              className="space-y-4"
            >
              <input
                type="hidden"
                name="idempotencyKey"
                value={expenseIdemKey}
              />
              {!isSelfScopedShop ? (
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                    Shop / Store Organization
                  </label>
                  <OrgCombobox
                    name="orgId"
                    options={allOrgOptions}
                    value={expenseFormOrgId}
                    onChange={(val) => {
                      if (val) setExpenseFormOrgId(val);
                    }}
                    placeholder="Select organization..."
                  />
                </div>
              ) : (
                <input type="hidden" name="orgId" value={currentOrgId} />
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                    Expense Category
                  </label>
                  <select
                    name="category"
                    defaultValue="OTHER"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs outline-none focus:border-slate-900"
                  >
                    {ALL_EXPENSE_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {EXPENSE_CATEGORY_LABELS[cat]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                    Amount (NPR)
                  </label>
                  <input
                    name="amount"
                    type="number"
                    step="0.01"
                    min="1"
                    required
                    placeholder="2500.00"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm tabular-nums outline-none focus:border-slate-900"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                    Payment Method
                  </label>
                  <select
                    name="paymentMethod"
                    defaultValue="CASH"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs outline-none focus:border-slate-900"
                  >
                    {ALL_PAYMENT_METHODS.map((m) => (
                      <option key={m} value={m}>
                        {PAYMENT_METHOD_LABELS[m]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                    Date Incurred (AD)
                  </label>
                  <input
                    name="incurredAt"
                    type="date"
                    defaultValue={getNstTodayKey()}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs outline-none focus:border-slate-900"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                  Description / Particulars
                </label>
                <input
                  name="description"
                  required
                  placeholder="e.g., Monthly shop rent, delivery tempo fare, electricity bill"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs outline-none focus:border-slate-900"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                  Bill / Voucher Reference (Optional)
                </label>
                <input
                  name="referenceNumber"
                  placeholder="Bill # or Receipt #"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs outline-none focus:border-slate-900"
                />
              </div>

              <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setExpenseModalOpen(false)}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isRecordingExpense}
                  className="rounded-xl bg-slate-900 px-5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                >
                  {isRecordingExpense ? "Saving..." : "Save Expense"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* CONFIRM DELETE EXPENSE MODAL                                         */}
      {/* ==================================================================== */}
      {confirmDeleteExpense && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4">
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <h2 className="text-base font-bold text-slate-900">
              Delete Expense Entry?
            </h2>
            <p className="mt-2 text-xs text-slate-600">
              Remove{" "}
              <strong>
                {EXPENSE_CATEGORY_LABELS[confirmDeleteExpense.category]}
              </strong>{" "}
              ({formatNPR(confirmDeleteExpense.amount)}) — &ldquo;
              {confirmDeleteExpense.description}&rdquo;?
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteExpense(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingExpenseId === confirmDeleteExpense.id}
                onClick={() => void handleDeleteExpenseConfirm()}
                className="rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
              >
                {deletingExpenseId === confirmDeleteExpense.id
                  ? "Deleting..."
                  : "Delete Expense"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* PAY ONLINE / DYNAMIC QR MODAL (Launched from Header or Shop Row)     */}
      {/* ==================================================================== */}
      {gatewayModalOpen && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4">
          <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
            <div className="mb-3 flex justify-end">
              <button
                type="button"
                onClick={() => setGatewayModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {renderGatewayLauncherCard(true)}
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* RECORD PAYMENT COLLECTION MODAL                                      */}
      {/* ==================================================================== */}
      {paymentModalOpen && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Record Payment Collection
                </h2>
                <p className="text-xs text-slate-500">
                  Enters PENDING_VERIFICATION unless auto-verified by HQ
                  Accounts.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPaymentModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {recordState.error && (
              <div className="mb-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{recordState.error}</span>
              </div>
            )}

            <form
              action={recordFormAction}
              onSubmitCapture={(e) => {
                const inp = e.currentTarget.elements.namedItem(
                  "idempotencyKey"
                ) as HTMLInputElement | null;
                if (inp && !inp.value) {
                  const nextKey =
                    typeof crypto !== "undefined" &&
                    typeof crypto.randomUUID === "function"
                      ? crypto.randomUUID()
                      : `pay-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
                  inp.value = nextKey;
                  setRecordIdemKey(nextKey);
                }
              }}
              className="space-y-4"
            >
              <input
                type="hidden"
                name="idempotencyKey"
                value={recordIdemKey}
              />
              <div>
                <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                  Paying Shopkeeper / Sub-Dealer
                </label>
                {currentRole === "SUB_DEALER" ? (
                  <>
                    <input
                      type="hidden"
                      name="payerOrgId"
                      value={currentOrgId}
                    />
                    <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800">
                      {orgById.get(currentOrgId)?.name ?? "Your Organization"}
                    </div>
                  </>
                ) : (
                  <OrgCombobox
                    name="payerOrgId"
                    options={regionalOrgOptions}
                    value={paymentPayerId}
                    onChange={(val) => {
                      if (val) setPaymentPayerId(val);
                    }}
                    placeholder="Search paying shop..."
                  />
                )}
                <input
                  type="hidden"
                  name="receiverOrgId"
                  value={defaultReceiverId}
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                    Amount (NPR)
                  </label>
                  <input
                    name="amount"
                    type="number"
                    step="0.01"
                    min="1"
                    required
                    placeholder="50000.00"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm tabular-nums outline-none focus:border-slate-900"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                    Payment Method
                  </label>
                  <select
                    name="paymentMethod"
                    defaultValue="BANK_TRANSFER"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-900"
                  >
                    <option value="CASH">Cash</option>
                    <option value="BANK_TRANSFER">Bank Transfer</option>
                    <option value="CHEQUE">Cheque</option>
                    <option value="CONNECT_IPS">ConnectIPS</option>
                    <option value="FONEPAY">Fonepay</option>
                    <option value="ESEWA_KHALTI">eSewa / Khalti</option>
                  </select>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <input
                  name="referenceNumber"
                  placeholder="Txn / Cheque Ref"
                  className="rounded-xl border border-slate-300 px-3 py-2 text-xs outline-none focus:border-slate-900"
                />
                <input
                  name="bankName"
                  placeholder="Bank Name (Optional)"
                  className="rounded-xl border border-slate-300 px-3 py-2 text-xs outline-none focus:border-slate-900"
                />
                <input
                  name="chequeDate"
                  type="date"
                  className="rounded-xl border border-slate-300 px-3 py-2 text-xs outline-none focus:border-slate-900"
                />
              </div>

              <input
                name="notes"
                placeholder="Collection remarks (Optional)"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs outline-none focus:border-slate-900"
              />

              {(isHqAdmin ||
                (currentRole === "SHOPKEEPER" &&
                  defaultReceiverId === currentOrgId)) && (
                <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-900">
                  <input
                    type="checkbox"
                    name="autoVerify"
                    defaultChecked
                    className="h-4 w-4 rounded"
                  />
                  <ShieldCheck className="h-4 w-4 text-emerald-600" />
                  <span>
                    Verify &amp; Post Credit Immediately (
                    {isHqAdmin ? "HQ Accounts" : "Receiver Shop"})
                  </span>
                </label>
              )}

              <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setPaymentModalOpen(false)}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isRecordingPayment}
                  className="rounded-xl bg-slate-900 px-5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                >
                  {isRecordingPayment ? "Posting..." : "Submit Payment"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* AUDIT STATEMENT MODAL (PRINTABLE + CSV EXPORT)                       */}
      {/* ==================================================================== */}
      {statementOrg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 print:static print:bg-white print:p-0">
          <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl print:max-h-none print:max-w-none print:border-none print:p-2 print:shadow-none">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b-2 border-slate-900 pb-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-emerald-700">
                  {hqOrg?.name ?? "Central Store HQ"} • Dealer Khata Audit
                  Statement
                </p>
                <h2 className="text-xl font-bold text-slate-900">
                  {statementOrg.name} ({statementOrg.code})
                </h2>
                <p className="text-xs text-slate-500">
                  {SETTLEMENT_MODE_LABELS[statementOrg.settlement_mode]} •
                  PAN/VAT: {statementOrg.pan_vat_number ?? "N/A"} • Printed:{" "}
                  {toBikramSambat(new Date())} BS (
                  {getCurrentNepalFiscalYear(new Date())})
                </p>
                {(statementFromDate ||
                  statementToDate ||
                  statementTypeFilter !== "ALL") && (
                  <p className="mt-0.5 text-[11px] font-medium text-slate-600">
                    Filter Scope:{" "}
                    {statementFromDate ? `From ${statementFromDate}` : "Start"}{" "}
                    → {statementToDate ? statementToDate : "Today"} • Entry
                    Type: {statementTypeFilter}
                  </p>
                )}
              </div>

              <div className="no-print flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={downloadStatementCsv}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export CSV
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Print Statement
                </button>
                <button
                  type="button"
                  onClick={() => setStatementShopId(null)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            {/* Modal Filters (Screen Only) */}
            <div className="no-print my-4 grid gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs sm:grid-cols-4">
              <div>
                <label className="mb-1 block text-[10px] font-semibold uppercase text-slate-500">
                  From Date (AD)
                </label>
                <input
                  type="date"
                  value={statementFromDate}
                  onChange={(e) => setStatementFromDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-slate-900"
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] font-semibold uppercase text-slate-500">
                  To Date (AD)
                </label>
                <input
                  type="date"
                  value={statementToDate}
                  onChange={(e) => setStatementToDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-slate-900"
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] font-semibold uppercase text-slate-500">
                  Ledger Entry Type
                </label>
                <select
                  value={statementTypeFilter}
                  onChange={(e) => setStatementTypeFilter(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-slate-900"
                >
                  <option value="ALL">All Entry Types</option>
                  {statementEntryTypes.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-end">
                <button
                  type="button"
                  onClick={() => {
                    setStatementFromDate("");
                    setStatementToDate("");
                    setStatementTypeFilter("ALL");
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  Reset Filters
                </button>
              </div>
            </div>

            {statementAccount && (
              <div className="my-4 grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs sm:grid-cols-4">
                <div>
                  <span className="text-slate-500">Total Dispatched</span>
                  <p className="font-bold tabular-nums text-slate-900">
                    {formatNPR(statementAccount.totalDispatched)}
                  </p>
                </div>
                <div>
                  <span className="text-slate-500">Realized Sold</span>
                  <p className="font-bold tabular-nums text-emerald-700">
                    {formatNPR(statementAccount.realizedSold)}
                  </p>
                </div>
                <div>
                  <span className="text-slate-500">Verified Paid</span>
                  <p className="font-bold tabular-nums text-slate-900">
                    {formatNPR(statementAccount.verifiedTotal)}
                  </p>
                </div>
                <div>
                  <span className="text-slate-500">Pending Receivable</span>
                  <p className="font-bold tabular-nums text-amber-800">
                    {formatNPR(statementAccount.pendingReceivables)}
                  </p>
                </div>
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
                  <tr>
                    <th className="py-2 pr-3">Date (BS)</th>
                    <th className="py-2 pr-3">Entry Type</th>
                    <th className="py-2 pr-3">Description</th>
                    <th className="py-2 pr-3 text-right">Payable Debit</th>
                    <th className="py-2 pr-3 text-right">Credit Paid</th>
                    <th className="py-2 text-right">Net Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {statementEntries.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="py-8 text-center text-slate-500"
                      >
                        No financial ledger entries match the current filter.
                      </td>
                    </tr>
                  ) : (
                    statementEntries.map((entry) => (
                      <tr key={entry.id}>
                        <td className="py-2 pr-3 whitespace-nowrap text-slate-600">
                          {toBikramSambat(entry.occurred_at)}
                        </td>
                        <td className="py-2 pr-3 font-mono text-[11px] font-semibold text-slate-800">
                          {entry.entry_type}
                        </td>
                        <td className="py-2 pr-3 text-slate-700">
                          {entry.description ?? entry.reference_type}
                        </td>
                        <td className="py-2 pr-3 text-right tabular-nums text-slate-800">
                          {Number(entry.payable_debit_delta) !== 0
                            ? formatNPR(entry.payable_debit_delta)
                            : "—"}
                        </td>
                        <td className="py-2 pr-3 text-right tabular-nums text-emerald-700">
                          {Number(entry.collected_credit_delta) !== 0
                            ? formatNPR(entry.collected_credit_delta)
                            : "—"}
                        </td>
                        <td className="py-2 text-right font-bold tabular-nums text-slate-900">
                          {formatNPR(entry.running_net_receivable)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Payment Collection History Sub-Table */}
            <div className="mt-6 border-t border-slate-200 pt-4">
              <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-700">
                Payment Collection History ({statementCollections.length})
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
                    <tr>
                      <th className="py-2 pr-3">Voucher #</th>
                      <th className="py-2 pr-3">Date (BS)</th>
                      <th className="py-2 pr-3">Method &amp; Ref / Bank</th>
                      <th className="py-2 pr-3 text-right">Amount</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="no-print py-2 text-right">Voucher</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {statementCollections.length === 0 ? (
                      <tr>
                        <td
                          colSpan={6}
                          className="py-5 text-center text-slate-500"
                        >
                          No payment collection records for this shopkeeper.
                        </td>
                      </tr>
                    ) : (
                      statementCollections.map((p) => (
                        <tr key={p.id}>
                          <td className="py-2 pr-3 font-mono font-bold text-slate-900">
                            {p.collection_number}
                          </td>
                          <td className="py-2 pr-3 whitespace-nowrap text-slate-600">
                            {toBikramSambat(p.collected_at)}
                          </td>
                          <td className="py-2 pr-3 text-slate-700">
                            {PAYMENT_METHOD_LABELS[p.payment_method]}
                            {p.reference_number
                              ? ` • Ref ${p.reference_number}`
                              : ""}
                            {p.bank_name ? ` • ${p.bank_name}` : ""}
                          </td>
                          <td className="py-2 pr-3 text-right font-semibold tabular-nums text-slate-900">
                            {formatNPR(p.amount)}
                          </td>
                          <td className="py-2 pr-3 font-semibold text-slate-700">
                            {p.status}
                          </td>
                          <td className="no-print py-2 text-right">
                            <button
                              type="button"
                              onClick={() => openVoucherModal(p)}
                              className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                            >
                              <Printer className="h-3 w-3" />
                              Voucher
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Formal Print Footer Signatures (3 signature blocks) */}
            <div className="mt-10 grid grid-cols-3 gap-6 pt-8 text-center text-[11px]">
              <div className="border-t border-slate-400 pt-2">
                <p className="font-bold text-slate-900">Prepared By</p>
                <p className="text-slate-500">Central Store HQ Accounts</p>
              </div>
              <div className="border-t border-slate-400 pt-2">
                <p className="font-bold text-slate-900">Verified By</p>
                <p className="text-slate-500">Finance Controller / Admin</p>
              </div>
              <div className="border-t border-slate-400 pt-2">
                <p className="font-bold text-slate-900">
                  Dealer Acknowledgement &amp; Stamp
                </p>
                <p className="text-slate-500">
                  {statementOrg.name} ({statementOrg.code})
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* PRINTABLE PAYMENT COLLECTION VOUCHER MODAL (भुक्तानी रसिद)          */}
      {/* ==================================================================== */}
      {activeVoucherCollection &&
        (() => {
          const payerOrg = orgById.get(activeVoucherCollection.payer_org_id);
          const receiverOrg =
            orgById.get(activeVoucherCollection.receiver_org_id) ?? hqOrg;

          return (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 print:static print:bg-white print:p-0">
              <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-7 shadow-2xl print:max-h-none print:max-w-none print:border-none print:p-2 print:shadow-none">
                <div className="no-print mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
                  <span className="text-xs font-bold uppercase tracking-wide text-emerald-700">
                    Payment Collection Receipt Voucher Preview
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveVoucherCollection(null)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>

                <div className="space-y-5 text-xs text-slate-900">
                  <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-slate-900 pb-4">
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-widest text-emerald-700">
                        {receiverOrg?.name ?? "Central Store HQ"} • Official
                        Payment Collection Voucher
                      </p>
                      <h2 className="mt-1 text-lg font-bold text-slate-900">
                        PAYMENT RECEIPT VOUCHER (भुक्तानी रसिद)
                      </h2>
                      <p className="text-slate-600">
                        {receiverOrg?.address_detail ?? "Kathmandu, Nepal"} •
                        Ph: {receiverOrg?.phone ?? "—"} • PAN/VAT:{" "}
                        {receiverOrg?.pan_vat_number ?? "N/A"}
                      </p>
                    </div>

                    <div className="text-right">
                      <p className="font-mono text-base font-bold text-slate-900">
                        {activeVoucherCollection.collection_number}
                      </p>
                      <p className="text-slate-600">
                        BS Date:{" "}
                        <strong>
                          {toBikramSambat(activeVoucherCollection.collected_at)}{" "}
                          BS
                        </strong>
                      </p>
                      <p className="text-[11px] text-slate-500">
                        AD:{" "}
                        {new Date(
                          activeVoucherCollection.collected_at
                        ).toLocaleString("en-GB", {
                          timeZone: "Asia/Kathmandu",
                        })}
                      </p>
                      <span
                        className={cn(
                          "mt-1 inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-bold",
                          activeVoucherCollection.status === "VERIFIED"
                            ? "bg-emerald-50 text-emerald-700"
                            : activeVoucherCollection.status ===
                                "PENDING_VERIFICATION"
                              ? "bg-amber-50 text-amber-800"
                              : "bg-red-50 text-red-700"
                        )}
                      >
                        {activeVoucherCollection.status}
                      </span>
                    </div>
                  </div>

                  {/* Payer & Receiver Details */}
                  <div className="grid gap-4 rounded-xl border border-slate-300 p-4 sm:grid-cols-2">
                    <div className="space-y-1">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        Received From (Payer Organization)
                      </p>
                      <p className="text-sm font-bold text-slate-900">
                        {payerOrg?.name ?? activeVoucherCollection.payer_org_id}
                      </p>
                      <p className="font-mono text-[11px] text-slate-600">
                        Code: {payerOrg?.code ?? "—"} • PAN/VAT:{" "}
                        {payerOrg?.pan_vat_number ?? "N/A"}
                      </p>
                      <p className="text-slate-600">
                        {payerOrg?.address_detail ?? "—"} • Ph:{" "}
                        {payerOrg?.phone ?? "—"}
                      </p>
                    </div>

                    <div className="space-y-1 sm:border-l sm:border-slate-200 sm:pl-4">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        Credited To (Receiver Account)
                      </p>
                      <p className="text-sm font-bold text-slate-900">
                        {receiverOrg?.name ?? "Central Store HQ"}
                      </p>
                      <p className="font-mono text-[11px] text-slate-600">
                        Code: {receiverOrg?.code ?? "SRA-HQ-001"} • PAN/VAT:{" "}
                        {receiverOrg?.pan_vat_number ?? "N/A"}
                      </p>
                      <p className="text-slate-600">
                        {receiverOrg?.address_detail ?? "—"} • Ph:{" "}
                        {receiverOrg?.phone ?? "—"}
                      </p>
                    </div>
                  </div>

                  {/* Payment Breakdown Box */}
                  <div className="rounded-xl border border-slate-300 bg-slate-50 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                      <span className="text-xs font-bold uppercase tracking-wide text-slate-600">
                        Amount Received (NPR)
                      </span>
                      <span className="text-2xl font-bold tabular-nums text-emerald-700">
                        {formatNPR(activeVoucherCollection.amount)}
                      </span>
                    </div>

                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      <div>
                        <span className="text-[11px] text-slate-500">
                          Payment Method
                        </span>
                        <p className="font-bold text-slate-900">
                          {
                            PAYMENT_METHOD_LABELS[
                              activeVoucherCollection.payment_method
                            ]
                          }
                        </p>
                      </div>
                      <div>
                        <span className="text-[11px] text-slate-500">
                          Reference / Cheque #
                        </span>
                        <p className="font-mono font-semibold text-slate-900">
                          {activeVoucherCollection.reference_number || "—"}
                        </p>
                      </div>
                      <div>
                        <span className="text-[11px] text-slate-500">
                          Bank Name
                        </span>
                        <p className="font-semibold text-slate-900">
                          {activeVoucherCollection.bank_name || "—"}
                        </p>
                      </div>
                      <div>
                        <span className="text-[11px] text-slate-500">
                          Cheque Date
                        </span>
                        <p className="font-semibold text-slate-900">
                          {activeVoucherCollection.cheque_date
                            ? `${activeVoucherCollection.cheque_date} (${toBikramSambat(
                                activeVoucherCollection.cheque_date
                              )} BS)`
                            : "—"}
                        </p>
                      </div>
                    </div>

                    {activeVoucherCollection.notes && (
                      <p className="mt-3 border-t border-slate-200 pt-2 text-slate-700">
                        <strong>Remarks:</strong>{" "}
                        {activeVoucherCollection.notes}
                      </p>
                    )}
                    {activeVoucherCollection.rejection_reason && (
                      <p className="mt-2 text-red-700">
                        <strong>Rejection / Bounce Reason:</strong>{" "}
                        {activeVoucherCollection.rejection_reason}
                      </p>
                    )}
                  </div>

                  {/* Signatory Footer */}
                  <div className="grid grid-cols-2 gap-12 pt-10 text-center text-[11px]">
                    <div className="border-t border-slate-400 pt-2">
                      <p className="font-bold text-slate-900">
                        Deposited By / Dealer
                      </p>
                      <p className="text-slate-500">
                        {payerOrg?.name ?? "Dealer Representative"}
                      </p>
                    </div>
                    <div className="border-t border-slate-400 pt-2">
                      <p className="font-bold text-slate-900">
                        Verified By (HQ Accounts)
                      </p>
                      <p className="text-slate-500">
                        {activeVoucherCollection.verified_at
                          ? `Verified ${toBikramSambat(activeVoucherCollection.verified_at)} BS`
                          : "Pending Accounts Verification"}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="no-print mt-6 flex justify-end gap-2 border-t border-slate-100 pt-4">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    <Printer className="h-4 w-4" />
                    Print Voucher
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveVoucherCollection(null)}
                    className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          );
        })()}
    </div>
  );
}
