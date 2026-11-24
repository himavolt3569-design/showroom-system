"use client";

import { useActionState, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  CreditCard,
  Download,
  FileText,
  Plus,
  Printer,
  Search,
  ShieldCheck,
  X,
  XCircle,
} from "lucide-react";
import {
  recordPaymentCollectionAction,
  verifyPaymentCollectionAction,
  type SettlementActionResult,
} from "@/app/actions/settlements";
import {
  SETTLEMENT_MODE_LABELS,
  formatNPR,
  getCurrentNepalFiscalYear,
  toBikramSambat,
} from "@/lib/nepal";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import type {
  FinancialSettlementLedgerRow,
  OrganizationRow,
  PaymentCollectionRow,
  ProvinceRow,
  ShopFinancialSnapshotRow,
  UserRole,
} from "@/types/database";

interface SettlementsManagerProps {
  currentRole: UserRole;
  currentOrgId: string;
  initialShopId?: string;
  hqOrg: OrganizationRow | null;
  provinces: ProvinceRow[];
  organizations: OrganizationRow[];
  financialSnapshots: ShopFinancialSnapshotRow[];
  ledgerEntries: FinancialSettlementLedgerRow[];
  paymentCollections: PaymentCollectionRow[];
}

const initialResult: SettlementActionResult = { ok: false };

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

function toNstDateKey(isoString: string): string {
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) return "";
  return new Date(parsed.getTime() + 345 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
}

export function SettlementsManager({
  currentRole,
  currentOrgId,
  initialShopId,
  hqOrg,
  provinces,
  organizations,
  financialSnapshots,
  ledgerEntries,
  paymentCollections,
}: SettlementsManagerProps) {
  const router = useRouter();
  const canVerify =
    currentRole === "SUPER_ADMIN" ||
    currentRole === "SHOWROOM_ADMIN" ||
    currentRole === "SHOPKEEPER";
  const isHqAdmin =
    currentRole === "SUPER_ADMIN" || currentRole === "SHOWROOM_ADMIN";

  const [activeTab, setActiveTab] = useState<
    "ACCOUNTS" | "VERIFICATION" | "AGING"
  >("ACCOUNTS");
  const [search, setSearch] = useState("");
  const [provinceFilter, setProvinceFilter] = useState("ALL");
  const [modeFilter, setModeFilter] = useState("ALL");

  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [paymentPayerId, setPaymentPayerId] = useState<string>("");
  const [statementShopId, setStatementShopId] = useState<string | null>(
    initialShopId ?? null
  );
  const [statementFromDate, setStatementFromDate] = useState("");
  const [statementToDate, setStatementToDate] = useState("");
  const [statementTypeFilter, setStatementTypeFilter] = useState("ALL");
  const [activeVoucherCollection, setActiveVoucherCollection] =
    useState<PaymentCollectionRow | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);

  const [recordState, recordFormAction, isRecording] = useActionState(
    recordPaymentCollectionAction,
    initialResult
  );

  useEffect(() => {
    if (recordState.ok) {
      setPaymentModalOpen(false);
      setFeedback(recordState.message ?? "Payment recorded.");
      router.refresh();
    }
  }, [recordState, router]);

  // Realtime updates for financial snapshots & payment collections
  useEffect(() => {
    const supabase = createSupabaseBrowserClient();
    const channel = supabase
      .channel("settlements-realtime")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "shop_financial_snapshots" },
        () => router.refresh()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "payment_collections" },
        () => router.refresh()
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [router]);

  const orgById = useMemo(
    () => new Map(organizations.map((o) => [o.id, o])),
    [organizations]
  );
  const provById = useMemo(
    () => new Map(provinces.map((p) => [p.id, p])),
    [provinces]
  );

  const regionalOrgs = useMemo(
    () => organizations.filter((o) => o.org_type !== "SHOWROOM_HQ"),
    [organizations]
  );

  // Aggregate financial snapshot metrics per shop_org_id
  const accountRows = useMemo(() => {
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

    const q = search.trim().toLowerCase();

    return regionalOrgs
      .filter((org) => {
        if (
          provinceFilter !== "ALL" &&
          String(org.province_id) !== provinceFilter
        ) {
          return false;
        }
        if (modeFilter !== "ALL" && org.settlement_mode !== modeFilter) {
          return false;
        }
        if (!q) return true;
        return (
          org.name.toLowerCase().includes(q) ||
          org.code.toLowerCase().includes(q) ||
          (org.pan_vat_number ?? "").toLowerCase().includes(q)
        );
      })
      .map((org) => {
        const snap = snapByShop.get(org.id);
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
          pendingReceivables: Number(snap?.pending_receivables ?? 0),
        };
      })
      .sort((a, b) => b.pendingReceivables - a.pendingReceivables);
  }, [
    regionalOrgs,
    financialSnapshots,
    search,
    provinceFilter,
    modeFilter,
    provById,
  ]);

  const summaryTotals = useMemo(() => {
    return accountRows.reduce(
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
  }, [accountRows]);

  // FIFO Aging Receivables Analysis per Shopkeeper
  const agingRows = useMemo(() => {
    const nowMs = Date.now();
    return accountRows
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
  }, [accountRows, ledgerEntries]);

  const pendingCollections = useMemo(
    () =>
      paymentCollections.filter((p) => p.status === "PENDING_VERIFICATION"),
    [paymentCollections]
  );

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
    return Array.from(new Set(statementShopAllEntries.map((e) => e.entry_type)));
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
    ? accountRows.find((r) => r.org.id === statementShopId)
    : undefined;

  async function handleVerify(
    collectionId: string,
    decision: "VERIFIED" | "REJECTED" | "BOUNCED"
  ) {
    let reason: string | undefined;
    if (decision !== "VERIFIED") {
      const promptMsg =
        decision === "BOUNCED"
          ? "Enter cheque bounce reference / remarks:"
          : "Enter rejection reason:";
      const input = window.prompt(promptMsg);
      if (input === null) return;
      reason = input;
    }

    setVerifyingId(collectionId);
    try {
      const res = await verifyPaymentCollectionAction(
        collectionId,
        decision,
        reason
      );
      setFeedback(res.message ?? res.error ?? null);
      router.refresh();
    } finally {
      setVerifyingId(null);
    }
  }

  function downloadStatementCsv() {
    if (!statementOrg) return;
    const headers = [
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
    ];
    const rows = statementEntries.map((e) => [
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
    ]);
    downloadCsvFile(`statement-${statementOrg.code}.csv`, headers, rows);
  }

  function exportActiveTabCsv() {
    if (activeTab === "ACCOUNTS") {
      downloadCsvFile(
        "dealer-khata-accounts.csv",
        [
          "Org_Code",
          "Org_Name",
          "Province",
          "Settlement_Mode",
          "PAN_VAT",
          "Credit_Limit_NPR",
          "Total_Dispatched_NPR",
          "Realized_Sold_NPR",
          "Unsold_Inventory_NPR",
          "Cash_Collected_NPR",
          "Bank_Transfers_NPR",
          "Verified_Total_NPR",
          "Unverified_Pending_NPR",
          "Net_Pending_Receivable_NPR",
        ],
        accountRows.map((r) => [
          r.org.code,
          r.org.name,
          r.province?.name_en ?? `Province ${r.org.province_id}`,
          SETTLEMENT_MODE_LABELS[r.org.settlement_mode],
          r.org.pan_vat_number ?? "",
          r.org.credit_limit,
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
      return;
    }

    if (activeTab === "VERIFICATION") {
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
        paymentCollections.map((p) => {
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
      return;
    }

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
      (currentRole === "SHOPKEEPER" || currentRole === "SUB_DEALER"
        ? currentOrgId
        : (accountRows[0]?.org.id ?? ""));
    setPaymentPayerId(candidate);
    setPaymentModalOpen(true);
  }

  const payerOrgSelected = orgById.get(paymentPayerId);
  const defaultReceiverId =
    payerOrgSelected?.parent_org_id ?? hqOrg?.id ?? currentOrgId;

  return (
    <div className="space-y-6">
      {/* Header (hidden when printing statement modal) */}
      <div className="no-print flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
            <CreditCard className="h-5 w-5 text-emerald-600" />
            Financial Settlement &amp; Collection Engine
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Double-entry consignment &amp; credit wholesale balances, aging
            receivables, and two-step payment verification.
          </p>
        </div>

        <button
          type="button"
          onClick={() => openRecordPayment()}
          className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-slate-800"
        >
          <Plus className="h-4 w-4 text-emerald-400" />
          Record Payment Collection
        </button>
      </div>

      {feedback && (
        <div className="no-print flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs font-semibold text-emerald-700 hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="no-print grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-semibold uppercase text-slate-500">
            Total Dispatched Value
          </p>
          <p className="mt-2 text-xl font-bold tabular-nums text-slate-900">
            {formatNPR(summaryTotals.dispatched)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Unsold stock exposure: {formatNPR(summaryTotals.unsold)}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-semibold uppercase text-slate-500">
            Realized Sold Value
          </p>
          <p className="mt-2 text-xl font-bold tabular-nums text-emerald-700">
            {formatNPR(summaryTotals.realized)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Automatically accrued from scanned POS sales
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-semibold uppercase text-slate-500">
            Verified Collections
          </p>
          <p className="mt-2 text-xl font-bold tabular-nums text-slate-900">
            {formatNPR(summaryTotals.collected)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Pending verify: {formatNPR(summaryTotals.pendingVerify)}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-semibold uppercase text-slate-500">
            Net Pending Receivables
          </p>
          <p className="mt-2 text-xl font-bold tabular-nums text-amber-700">
            {formatNPR(summaryTotals.receivables)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Payable accrued minus verified receipts
          </p>
        </div>
      </div>

      {/* Tabs & Filters */}
      <div className="no-print flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setActiveTab("ACCOUNTS")}
            className={cn(
              "rounded-lg px-3.5 py-1.5 text-xs font-semibold transition",
              activeTab === "ACCOUNTS"
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:text-slate-900"
            )}
          >
            Shop Accounts ({accountRows.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("VERIFICATION")}
            className={cn(
              "rounded-lg px-3.5 py-1.5 text-xs font-semibold transition",
              activeTab === "VERIFICATION"
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:text-slate-900"
            )}
          >
            Collection Queue ({pendingCollections.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("AGING")}
            className={cn(
              "rounded-lg px-3.5 py-1.5 text-xs font-semibold transition",
              activeTab === "AGING"
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:text-slate-900"
            )}
          >
            Aging Receivables ({agingRows.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="grid flex-1 gap-2 sm:grid-cols-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search shop, code, PAN..."
                className="w-full rounded-lg border border-slate-300 py-1.5 pl-9 pr-3 text-xs outline-none focus:border-slate-900"
              />
            </div>
            <select
              value={provinceFilter}
              onChange={(e) => setProvinceFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs outline-none focus:border-slate-900"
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
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs outline-none focus:border-slate-900"
            >
              <option value="ALL">All Models</option>
              <option value="CONSIGNMENT">Consignment</option>
              <option value="CREDIT_WHOLESALE">Credit Wholesale</option>
              <option value="HYBRID">Hybrid</option>
            </select>
          </div>
          <button
            type="button"
            onClick={exportActiveTabCsv}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
        </div>
      </div>

      {/* TAB 1: SHOP ACCOUNTS LIABILITY MATRIX */}
      {activeTab === "ACCOUNTS" && (
        <div className="no-print overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-5 py-3">Shopkeeper / Node</th>
                  <th className="px-3 py-3 text-right">Dispatched</th>
                  <th className="px-3 py-3 text-right">Realized Sold</th>
                  <th className="px-3 py-3 text-right">Unsold Stock</th>
                  <th className="px-3 py-3 text-right">Cash / Bank Verified</th>
                  <th className="px-3 py-3 text-right">Pending Due</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {accountRows.map((row) => (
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
                      <p className="text-[10px] text-slate-500 tabular-nums">
                        Cash {formatNPR(row.cashCollected, { showDecimals: false })} •
                        Bank {formatNPR(row.bankTransfers, { showDecimals: false })}
                      </p>
                    </td>
                    <td className="px-3 py-3.5 text-right">
                      <p className="font-bold tabular-nums text-amber-800">
                        {formatNPR(row.pendingReceivables)}
                      </p>
                      {row.pendingVerification > 0 && (
                        <p className="text-[10px] text-sky-700 tabular-nums">
                          {formatNPR(row.pendingVerification, {
                            showDecimals: false,
                          })}{" "}
                          unverified
                        </p>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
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
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: TWO-STEP COLLECTION VERIFICATION QUEUE */}
      {activeTab === "VERIFICATION" && (
        <div className="no-print overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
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
                {paymentCollections.length === 0 ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="px-6 py-10 text-center text-slate-500"
                    >
                      No payment collections recorded yet.
                    </td>
                  </tr>
                ) : (
                  paymentCollections.map((p) => {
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
                            {p.payment_method}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {p.reference_number ? `Ref ${p.reference_number}` : "—"}
                            {p.bank_name ? ` • ${p.bank_name}` : ""}
                          </p>
                        </td>
                        <td className="px-3 py-3.5 text-slate-600">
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
                                  onClick={() => void handleVerify(p.id, "VERIFIED")}
                                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  Verify
                                </button>
                                <button
                                  type="button"
                                  disabled={verifyingId === p.id}
                                  onClick={() => void handleVerify(p.id, "REJECTED")}
                                  className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-50"
                                >
                                  <XCircle className="h-3.5 w-3.5" />
                                  Reject
                                </button>
                                {p.payment_method === "CHEQUE" && (
                                  <button
                                    type="button"
                                    disabled={verifyingId === p.id}
                                    onClick={() => void handleVerify(p.id, "BOUNCED")}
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
      )}

      {/* TAB 3: AGING RECEIVABLES REPORT */}
      {activeTab === "AGING" && (
        <div className="no-print overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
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
                      Zero overdue or open receivables across scoped accounts.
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
      )}

      {/* RECORD PAYMENT COLLECTION MODAL */}
      {paymentModalOpen && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Record Payment Collection
                </h2>
                <p className="text-xs text-slate-500">
                  Enters PENDING_VERIFICATION unless auto-verified by HQ Accounts.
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

            <form action={recordFormAction} className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                  Paying Shopkeeper / Sub-Dealer
                </label>
                <select
                  name="payerOrgId"
                  value={paymentPayerId}
                  onChange={(e) => setPaymentPayerId(e.target.value)}
                  required
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-900"
                >
                  {regionalOrgs.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.code} — {o.name}
                    </option>
                  ))}
                </select>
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
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums outline-none focus:border-slate-900"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                    Payment Method
                  </label>
                  <select
                    name="paymentMethod"
                    defaultValue="BANK_TRANSFER"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-900"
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
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs outline-none focus:border-slate-900"
                />
                <input
                  name="bankName"
                  placeholder="Bank Name (Optional)"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs outline-none focus:border-slate-900"
                />
                <input
                  name="chequeDate"
                  type="date"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs outline-none focus:border-slate-900"
                />
              </div>

              <input
                name="notes"
                placeholder="Collection remarks (Optional)"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs outline-none focus:border-slate-900"
              />

              {isHqAdmin && (
                <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-900">
                  <input
                    type="checkbox"
                    name="autoVerify"
                    defaultChecked
                    className="h-4 w-4 rounded"
                  />
                  <ShieldCheck className="h-4 w-4 text-emerald-600" />
                  <span>
                    Verify &amp; Post Credit Immediately (HQ Accounts)
                  </span>
                </label>
              )}

              <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setPaymentModalOpen(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isRecording}
                  className="rounded-lg bg-slate-900 px-5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                >
                  {isRecording ? "Posting..." : "Submit Payment"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* AUDIT STATEMENT MODAL (PRINTABLE + CSV EXPORT) */}
      {statementOrg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 print:static print:bg-white print:p-0">
          <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl print:max-h-none print:max-w-none print:border-none print:p-2 print:shadow-none">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b-2 border-slate-900 pb-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-emerald-700">
                  {hqOrg?.name ?? "Central Showroom HQ"} • Dealer Khata Audit Statement
                </p>
                <h2 className="text-xl font-bold text-slate-900">
                  {statementOrg.name} ({statementOrg.code})
                </h2>
                <p className="text-xs text-slate-500">
                  {SETTLEMENT_MODE_LABELS[statementOrg.settlement_mode]} • PAN/VAT:{" "}
                  {statementOrg.pan_vat_number ?? "N/A"} • Printed:{" "}
                  {toBikramSambat(new Date())} BS (
                  {getCurrentNepalFiscalYear(new Date())})
                </p>
                {(statementFromDate || statementToDate || statementTypeFilter !== "ALL") && (
                  <p className="mt-0.5 text-[11px] font-medium text-slate-600">
                    Filter Scope:{" "}
                    {statementFromDate ? `From ${statementFromDate}` : "Start"} →{" "}
                    {statementToDate ? statementToDate : "Today"} • Entry Type:{" "}
                    {statementTypeFilter}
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
                            {p.payment_method}
                            {p.reference_number ? ` • Ref ${p.reference_number}` : ""}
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

            {/* Formal Print Footer Signatures */}
            <div className="mt-10 grid grid-cols-3 gap-6 pt-8 text-center text-[11px]">
              <div className="border-t border-slate-400 pt-2">
                <p className="font-bold text-slate-900">Prepared By</p>
                <p className="text-slate-500">Central Showroom HQ Accounts</p>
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

      {/* PRINTABLE PAYMENT COLLECTION VOUCHER MODAL */}
      {activeVoucherCollection && (() => {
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
                      {receiverOrg?.name ?? "Central Showroom HQ"} • Official Payment Collection Voucher
                    </p>
                    <h2 className="mt-1 text-lg font-bold text-slate-900">
                      PAYMENT RECEIPT VOUCHER (भुक्तानी रसिद)
                    </h2>
                    <p className="text-slate-600">
                      {receiverOrg?.address_detail ?? "Kathmandu, Nepal"} • Ph:{" "}
                      {receiverOrg?.phone ?? "—"} • PAN/VAT:{" "}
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
                        {toBikramSambat(activeVoucherCollection.collected_at)} BS
                      </strong>
                    </p>
                    <p className="text-[11px] text-slate-500">
                      AD:{" "}
                      {new Date(
                        activeVoucherCollection.collected_at
                      ).toLocaleString("en-GB", { timeZone: "Asia/Kathmandu" })}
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
                      {receiverOrg?.name ?? "Central Showroom HQ"}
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
                        {activeVoucherCollection.payment_method}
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
                      <strong>Remarks:</strong> {activeVoucherCollection.notes}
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
