"use client";

import { useActionState, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  Boxes,
  CheckCircle2,
  ClipboardList,
  Download,
  History,
  PackagePlus,
  Printer,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Truck,
  X,
} from "lucide-react";
import {
  adjustStockAction,
  processInventoryReturnAction,
  verifyBarcodeForensicsAction,
  type AdjustStockActionResult,
  type BarcodeForensicsResult,
  type ReturnActionResult,
  type StockAdjustmentType,
} from "@/app/actions/inventory";
import { CameraBarcodeScanner } from "@/components/scanner/CameraBarcodeScanner";
import {
  OrgCombobox,
  type OrgComboboxOption,
} from "@/components/ui/OrgCombobox";
import { formatNPR, toBikramSambat } from "@/lib/nepal";
import { cn } from "@/lib/utils";
import type {
  BarcodeRegistryRow,
  InventoryLedgerEventRow,
  OrganizationRow,
  ProductPriceTierRow,
  ProductRow,
  ShopInventorySnapshotRow,
  UserRole,
} from "@/types/database";

interface InventoryForensicsCenterProps {
  currentRole: UserRole;
  currentOrgId: string;
  organizations: OrganizationRow[];
  products: ProductRow[];
  priceTiers: ProductPriceTierRow[];
  recentBarcodes: BarcodeRegistryRow[];
  ledgerEvents: InventoryLedgerEventRow[];
  snapshots: ShopInventorySnapshotRow[];
}

interface OverviewStockRow {
  key: string;
  orgId: string;
  orgCode: string;
  orgName: string;
  productId: string;
  skuCode: string;
  productName: string;
  category: string;
  unitOfMeasure: string;
  reorderLevel: number;
  availableQty: number;
  inTransitQty: number;
  soldQty: number;
  damagedQty: number;
  returnedQty: number;
  valuationNpr: number;
  alertStatus: "OUT_OF_STOCK" | "LOW_STOCK" | "HEALTHY";
}

const initialReturnState: ReturnActionResult = { ok: false };

export function InventoryForensicsCenter({
  currentRole,
  currentOrgId,
  organizations,
  products,
  priceTiers,
  recentBarcodes,
  ledgerEvents,
  snapshots,
}: InventoryForensicsCenterProps) {
  const router = useRouter();
  const isShopScoped =
    currentRole === "SHOPKEEPER" || currentRole === "SUB_DEALER";
  const canAdjustStock = [
    "SUPER_ADMIN",
    "SHOWROOM_ADMIN",
    "DISPATCH_OFFICER",
    "PROVINCE_MANAGER",
    "SHOPKEEPER",
  ].includes(currentRole);
  const canProcessRma = canAdjustStock;

  const [activeTab, setActiveTab] = useState<
    "OVERVIEW" | "ADJUSTMENTS" | "FORENSICS" | "RMA_LEDGER"
  >("OVERVIEW");

  const orgById = useMemo(
    () => new Map(organizations.map((o) => [o.id, o])),
    [organizations]
  );
  const prodById = useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products]
  );

  const wholesalePriceByProductId = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of priceTiers) {
      if (t.is_active && t.tier === "WHOLESALE") {
        map.set(t.product_id, Number(t.unit_price));
      }
    }
    return map;
  }, [priceTiers]);

  const hqOrg = useMemo(
    () => organizations.find((o) => o.org_type === "SHOWROOM_HQ") ?? null,
    [organizations]
  );

  const orgOptions = useMemo<OrgComboboxOption[]>(
    () =>
      organizations.map((o) => ({
        id: o.id,
        code: o.code,
        name: o.name,
        subtitle: `${o.contact_person} • ${o.phone}`,
        badge:
          o.org_type === "SHOWROOM_HQ"
            ? "Store HQ"
            : o.org_type === "SHOPKEEPER"
              ? "Shop"
              : o.org_type === "SUB_DEALER"
                ? "Sub-Dealer"
                : "Warehouse",
      })),
    [organizations]
  );

  // Tab 1: Overview & Low-Stock Alerts State
  const [overviewOrgFilter, setOverviewOrgFilter] = useState<string>(
    isShopScoped ? currentOrgId : "ALL"
  );
  const [overviewAlertFilter, setOverviewAlertFilter] = useState<
    "ALL" | "LOW_AND_OUT" | "OUT_OF_STOCK" | "HEALTHY"
  >("ALL");
  const [overviewSearch, setOverviewSearch] = useState("");

  // Quick Restock / Adjust Modal from Overview row
  const [quickModalOpen, setQuickModalOpen] = useState(false);

  // Tab 2: Stock Adjustments & Stock-In State
  const [adjOrgId, setAdjOrgId] = useState<string>(
    isShopScoped ? currentOrgId : (hqOrg?.id ?? organizations[0]?.id ?? currentOrgId)
  );
  const [adjProductId, setAdjProductId] = useState<string>(
    products.find((p) => p.is_active)?.id ?? ""
  );
  const [adjType, setAdjType] = useState<StockAdjustmentType>("STOCK_IN");
  const [adjQty, setAdjQty] = useState<number>(10);
  const [adjBarcode, setAdjBarcode] = useState<string>("");
  const [adjUnitValuation, setAdjUnitValuation] = useState<string>("");
  const [adjReason, setAdjReason] = useState<string>("");
  const [adjLoading, setAdjLoading] = useState(false);
  const [adjIdemEntry, setAdjIdemEntry] = useState<{
    sig: string;
    key: string;
  } | null>(null);
  const [adjResult, setAdjResult] = useState<AdjustStockActionResult | null>(
    null
  );

  // Tab 3: Forensics State
  const [inspectInput, setInspectInput] = useState("");
  const [inspectLoading, setInspectLoading] = useState(false);
  const [forensics, setForensics] = useState<BarcodeForensicsResult | null>(
    null
  );

  // Tab 4: RMA & Ledger State
  const [rmaBarcode, setRmaBarcode] = useState("");
  const [rmaIdemKey, setRmaIdemKey] = useState("");
  const [rmaState, rmaFormAction, isSubmittingRma] = useActionState(
    processInventoryReturnAction,
    initialReturnState
  );
  const [ledgerOrgFilter, setLedgerOrgFilter] = useState(
    isShopScoped ? currentOrgId : "ALL"
  );
  const [ledgerEventFilter, setLedgerEventFilter] = useState("ALL");
  const [ledgerSearch, setLedgerSearch] = useState("");

  useEffect(() => {
    if (rmaState.ok) {
      setRmaIdemKey("");
      router.refresh();
    }
  }, [rmaState, router]);

  // Build Overview rows (combining snapshots + zero-stock active products for scoped org)
  const overviewRows = useMemo<OverviewStockRow[]>(() => {
    const snapMap = new Map<string, ShopInventorySnapshotRow>();
    for (const s of snapshots) {
      snapMap.set(`${s.org_id}:${s.product_id}`, s);
    }

    const activeProducts = products.filter((p) => p.is_active);
    const rows: OverviewStockRow[] = [];

    const classify = (
      avail: number,
      reorder: number
    ): OverviewStockRow["alertStatus"] =>
      avail <= 0 ? "OUT_OF_STOCK" : avail <= reorder ? "LOW_STOCK" : "HEALTHY";

    if (overviewOrgFilter !== "ALL") {
      const targetOrg = orgById.get(overviewOrgFilter);
      if (targetOrg) {
        for (const p of activeProducts) {
          const s = snapMap.get(`${targetOrg.id}:${p.id}`);
          const avail = s?.available_qty ?? 0;
          rows.push({
            key: `${targetOrg.id}:${p.id}`,
            orgId: targetOrg.id,
            orgCode: targetOrg.code,
            orgName: targetOrg.name,
            productId: p.id,
            skuCode: p.sku_code,
            productName: p.name,
            category: p.category,
            unitOfMeasure: p.unit_of_measure,
            reorderLevel: p.reorder_level,
            availableQty: avail,
            inTransitQty: s?.in_transit_qty ?? 0,
            soldQty: s?.sold_qty ?? 0,
            damagedQty: s?.damaged_qty ?? 0,
            returnedQty: s?.returned_qty ?? 0,
            valuationNpr: Number(s?.stock_valuation_npr ?? 0),
            alertStatus: classify(avail, p.reorder_level),
          });
        }
      }
      return rows;
    }

    // ALL orgs view: include all snapshot rows + ensure HQ zero-stock active products appear
    const seenKeys = new Set<string>();
    for (const s of snapshots) {
      const org = orgById.get(s.org_id);
      const p = prodById.get(s.product_id);
      if (!org || !p) continue;
      const key = `${s.org_id}:${s.product_id}`;
      seenKeys.add(key);
      rows.push({
        key,
        orgId: org.id,
        orgCode: org.code,
        orgName: org.name,
        productId: p.id,
        skuCode: p.sku_code,
        productName: p.name,
        category: p.category,
        unitOfMeasure: p.unit_of_measure,
        reorderLevel: p.reorder_level,
        availableQty: s.available_qty,
        inTransitQty: s.in_transit_qty,
        soldQty: s.sold_qty,
        damagedQty: s.damaged_qty,
        returnedQty: s.returned_qty,
        valuationNpr: Number(s.stock_valuation_npr ?? 0),
        alertStatus: classify(s.available_qty, p.reorder_level),
      });
    }

    if (hqOrg) {
      for (const p of activeProducts) {
        const key = `${hqOrg.id}:${p.id}`;
        if (!seenKeys.has(key)) {
          rows.push({
            key,
            orgId: hqOrg.id,
            orgCode: hqOrg.code,
            orgName: hqOrg.name,
            productId: p.id,
            skuCode: p.sku_code,
            productName: p.name,
            category: p.category,
            unitOfMeasure: p.unit_of_measure,
            reorderLevel: p.reorder_level,
            availableQty: 0,
            inTransitQty: 0,
            soldQty: 0,
            damagedQty: 0,
            returnedQty: 0,
            valuationNpr: 0,
            alertStatus: "OUT_OF_STOCK",
          });
        }
      }
    }

    return rows;
  }, [snapshots, products, overviewOrgFilter, orgById, prodById, hqOrg]);

  const overviewKpis = useMemo(() => {
    let totalUnits = 0;
    let totalValuation = 0;
    let lowCount = 0;
    let outCount = 0;
    for (const r of overviewRows) {
      totalUnits += r.availableQty;
      totalValuation += r.valuationNpr;
      if (r.alertStatus === "OUT_OF_STOCK") outCount += 1;
      else if (r.alertStatus === "LOW_STOCK") lowCount += 1;
    }
    return { totalUnits, totalValuation, lowCount, outCount };
  }, [overviewRows]);

  const filteredOverviewRows = useMemo(() => {
    const q = overviewSearch.trim().toLowerCase();
    return overviewRows.filter((r) => {
      if (overviewAlertFilter === "OUT_OF_STOCK" && r.alertStatus !== "OUT_OF_STOCK")
        return false;
      if (overviewAlertFilter === "LOW_AND_OUT" && r.alertStatus === "HEALTHY")
        return false;
      if (overviewAlertFilter === "HEALTHY" && r.alertStatus !== "HEALTHY")
        return false;
      if (!q) return true;
      return (
        r.orgName.toLowerCase().includes(q) ||
        r.orgCode.toLowerCase().includes(q) ||
        r.skuCode.toLowerCase().includes(q) ||
        r.productName.toLowerCase().includes(q) ||
        r.category.toLowerCase().includes(q)
      );
    });
  }, [overviewRows, overviewAlertFilter, overviewSearch]);

  const currentAdjSnapshotQty = useMemo(() => {
    const match = snapshots.find(
      (s) => s.org_id === adjOrgId && s.product_id === adjProductId
    );
    return match?.available_qty ?? 0;
  }, [snapshots, adjOrgId, adjProductId]);

  const matchingBarcodesForAdj = useMemo(
    () =>
      recentBarcodes.filter(
        (b) =>
          b.current_holder_org_id === adjOrgId &&
          b.product_id === adjProductId &&
          b.barcode_type !== "MASTER_CARTON"
      ),
    [recentBarcodes, adjOrgId, adjProductId]
  );

  const recentAdjustmentEvents = useMemo(
    () =>
      ledgerEvents
        .filter(
          (ev) =>
            ev.event_type === "ADJUSTMENT" || ev.event_type === "INITIAL_STOCK"
        )
        .slice(0, 15),
    [ledgerEvents]
  );

  function openQuickAdjust(row: OverviewStockRow, mode: StockAdjustmentType) {
    setAdjOrgId(row.orgId);
    setAdjProductId(row.productId);
    setAdjType(mode);
    setAdjQty(mode === "STOCK_IN" ? Math.max(10, row.reorderLevel) : 1);
    setAdjBarcode("");
    const ws = wholesalePriceByProductId.get(row.productId);
    setAdjUnitValuation(ws !== undefined ? String(ws) : "");
    setAdjReason("");
    setAdjIdemEntry(null);
    setAdjResult(null);
    setQuickModalOpen(true);
  }

  async function handleSubmitAdjustment(e: React.FormEvent) {
    e.preventDefault();
    if (adjLoading) return;
    setAdjResult(null);

    const valNum =
      adjUnitValuation.trim() !== "" ? Number(adjUnitValuation) : null;
    const normalizedVal =
      valNum !== null && Number.isFinite(valNum) ? valNum : null;
    const payloadSig = JSON.stringify({
      orgId: adjOrgId,
      productId: adjProductId,
      adjustmentType: adjType,
      quantity: adjQty,
      barcode: adjBarcode.trim() || null,
      unitValuation: normalizedVal,
      reason: adjReason,
    });
    const idemKey =
      adjIdemEntry?.sig === payloadSig
        ? adjIdemEntry.key
        : typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `adj-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    if (adjIdemEntry?.sig !== payloadSig) {
      setAdjIdemEntry({ sig: payloadSig, key: idemKey });
    }

    setAdjLoading(true);
    try {
      const res = await adjustStockAction({
        orgId: adjOrgId,
        productId: adjProductId,
        adjustmentType: adjType,
        quantity: adjQty,
        barcode: adjBarcode.trim() || null,
        unitValuation: normalizedVal,
        reason: adjReason,
        idempotencyKey: idemKey,
      });
      setAdjResult(res);
      if (res.ok) {
        setAdjIdemEntry(null);
        setAdjReason("");
        setAdjBarcode("");
        setQuickModalOpen(false);
        router.refresh();
      }
    } finally {
      setAdjLoading(false);
    }
  }

  async function runForensicLookup(code: string) {
    const trimmed = code.trim();
    if (!trimmed) return;
    setInspectInput(trimmed);
    setInspectLoading(true);
    try {
      const res = await verifyBarcodeForensicsAction(trimmed);
      setForensics(res);
    } finally {
      setInspectLoading(false);
    }
  }

  const filteredSnapshots = useMemo(() => {
    const q = ledgerSearch.trim().toLowerCase();
    return snapshots.filter((s) => {
      if (ledgerOrgFilter !== "ALL" && s.org_id !== ledgerOrgFilter) {
        return false;
      }
      if (!q) return true;
      const org = orgById.get(s.org_id);
      const prod = prodById.get(s.product_id);
      return (
        (org?.name ?? "").toLowerCase().includes(q) ||
        (org?.code ?? "").toLowerCase().includes(q) ||
        (prod?.name ?? "").toLowerCase().includes(q) ||
        (prod?.sku_code ?? "").toLowerCase().includes(q) ||
        (prod?.category ?? "").toLowerCase().includes(q)
      );
    });
  }, [snapshots, ledgerOrgFilter, ledgerSearch, orgById, prodById]);

  const filteredLedger = useMemo(() => {
    const q = ledgerSearch.trim().toLowerCase();
    return ledgerEvents.filter((ev) => {
      if (ledgerOrgFilter !== "ALL" && ev.org_id !== ledgerOrgFilter) {
        return false;
      }
      if (ledgerEventFilter !== "ALL" && ev.event_type !== ledgerEventFilter) {
        return false;
      }
      if (!q) return true;
      const orgName = orgById.get(ev.org_id)?.name ?? "";
      const prod = prodById.get(ev.product_id);
      return (
        orgName.toLowerCase().includes(q) ||
        (prod?.name ?? "").toLowerCase().includes(q) ||
        (prod?.sku_code ?? "").toLowerCase().includes(q) ||
        ev.reference_type.toLowerCase().includes(q)
      );
    });
  }, [
    ledgerEvents,
    ledgerOrgFilter,
    ledgerEventFilter,
    ledgerSearch,
    orgById,
    prodById,
  ]);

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

  function exportOverviewStockCsv() {
    downloadCsvFile(
      "stock-overview-alerts.csv",
      [
        "Org_Code",
        "Org_Name",
        "SKU_Code",
        "Product_Name",
        "Category",
        "Reorder_Level",
        "Available_Qty",
        "Alert_Status",
        "In_Transit_Qty",
        "Sold_Qty",
        "Damaged_Qty",
        "Stock_Valuation_NPR",
      ],
      filteredOverviewRows.map((r) => [
        r.orgCode,
        r.orgName,
        r.skuCode,
        r.productName,
        r.category,
        r.reorderLevel,
        r.availableQty,
        r.alertStatus,
        r.inTransitQty,
        r.soldQty,
        r.damagedQty,
        r.valuationNpr,
      ])
    );
  }

  function exportStockSnapshotsCsv() {
    downloadCsvFile(
      "inventory-stock-snapshots.csv",
      [
        "Org_Code",
        "Org_Name",
        "SKU_Code",
        "Product_Name",
        "Category",
        "Available_Qty",
        "In_Transit_Qty",
        "Allocated_Sub_Dealer_Qty",
        "Sold_Qty",
        "Damaged_Qty",
        "Returned_Qty",
        "Stock_Valuation_NPR",
        "Last_Updated_BS",
      ],
      filteredSnapshots.map((s) => {
        const org = orgById.get(s.org_id);
        const prod = prodById.get(s.product_id);
        return [
          org?.code ?? "",
          org?.name ?? s.org_id,
          prod?.sku_code ?? s.product_id,
          prod?.name ?? "",
          prod?.category ?? "",
          s.available_qty,
          s.in_transit_qty,
          s.allocated_sub_dealer_qty,
          s.sold_qty,
          s.damaged_qty,
          s.returned_qty,
          s.stock_valuation_npr,
          toBikramSambat(s.last_updated_at),
        ];
      })
    );
  }

  function exportLedgerEventsCsv() {
    downloadCsvFile(
      "inventory-ledger-events.csv",
      [
        "Date_AD",
        "Date_BS",
        "Org_Code",
        "Org_Name",
        "Counterparty_Org",
        "SKU_Code",
        "Product_Name",
        "Event_Type",
        "Quantity_Delta",
        "Balance_After",
        "Unit_Valuation_NPR",
        "Reference_Type",
      ],
      filteredLedger.map((ev) => {
        const org = orgById.get(ev.org_id);
        const counterparty = ev.counterparty_org_id
          ? orgById.get(ev.counterparty_org_id)
          : undefined;
        const prod = prodById.get(ev.product_id);
        return [
          ev.server_timestamp,
          toBikramSambat(ev.server_timestamp),
          org?.code ?? "",
          org?.name ?? ev.org_id,
          counterparty?.name ?? "",
          prod?.sku_code ?? ev.product_id,
          prod?.name ?? "",
          ev.event_type,
          ev.quantity_delta,
          ev.balance_after,
          ev.unit_valuation,
          ev.reference_type,
        ];
      })
    );
  }

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm xl:flex-row xl:items-center xl:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
            <Boxes className="h-5 w-5 text-emerald-600" />
            Stock Management, Alerts, Adjustments &amp; Forensics
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Monitor low-stock thresholds, post audited Stock-In or Cycle Count
            adjustments, verify HMAC QR authenticity, and process RMA returns.
          </p>
        </div>

        <div className="inline-flex flex-wrap rounded-xl border border-slate-200 bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setActiveTab("OVERVIEW")}
            className={cn(
              "rounded-lg px-3.5 py-1.5 text-xs font-semibold transition",
              activeTab === "OVERVIEW"
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:text-slate-900"
            )}
          >
            Stock Overview &amp; Alerts
          </button>
          {canAdjustStock && (
            <button
              type="button"
              onClick={() => setActiveTab("ADJUSTMENTS")}
              className={cn(
                "rounded-lg px-3.5 py-1.5 text-xs font-semibold transition",
                activeTab === "ADJUSTMENTS"
                  ? "bg-slate-900 text-white"
                  : "text-slate-600 hover:text-slate-900"
              )}
            >
              Stock Adjustments &amp; Stock-In
            </button>
          )}
          <button
            type="button"
            onClick={() => setActiveTab("FORENSICS")}
            className={cn(
              "rounded-lg px-3.5 py-1.5 text-xs font-semibold transition",
              activeTab === "FORENSICS"
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:text-slate-900"
            )}
          >
            QR Forensic Inspector
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("RMA_LEDGER")}
            className={cn(
              "rounded-lg px-3.5 py-1.5 text-xs font-semibold transition",
              activeTab === "RMA_LEDGER"
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:text-slate-900"
            )}
          >
            RMA Returns &amp; Ledger ({ledgerEvents.length})
          </button>
        </div>
      </div>

      {adjResult?.ok && adjResult.message && activeTab === "OVERVIEW" && (
        <div className="no-print flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            {adjResult.message}
          </span>
          <button
            type="button"
            onClick={() => setAdjResult(null)}
            className="text-xs font-semibold text-emerald-700 hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* TAB 1: STOCK OVERVIEW & LOW-STOCK ALERTS */}
      {activeTab === "OVERVIEW" && (
        <div className="space-y-5">
          {/* KPI Strip */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Total Units On Hand
              </p>
              <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900">
                {overviewKpis.totalUnits.toLocaleString()}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Across {overviewRows.length} SKU-location row(s)
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Stock Valuation (NPR)
              </p>
              <p className="mt-2 text-2xl font-bold tabular-nums text-emerald-700">
                {formatNPR(overviewKpis.totalValuation, { showDecimals: false })}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Wholesale cost valuation
              </p>
            </div>

            <button
              type="button"
              onClick={() =>
                setOverviewAlertFilter((prev) =>
                  prev === "LOW_AND_OUT" ? "ALL" : "LOW_AND_OUT"
                )
              }
              className={cn(
                "rounded-2xl border bg-white p-5 text-left shadow-sm transition",
                overviewAlertFilter === "LOW_AND_OUT"
                  ? "border-amber-400 bg-amber-50/50"
                  : "border-slate-200 hover:border-amber-300"
              )}
            >
              <p className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-amber-700">
                <span>Low-Stock SKUs</span>
                <AlertTriangle className="h-4 w-4" />
              </p>
              <p className="mt-2 text-2xl font-bold tabular-nums text-amber-800">
                {overviewKpis.lowCount}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                At or below SKU reorder level
              </p>
            </button>

            <button
              type="button"
              onClick={() =>
                setOverviewAlertFilter((prev) =>
                  prev === "OUT_OF_STOCK" ? "ALL" : "OUT_OF_STOCK"
                )
              }
              className={cn(
                "rounded-2xl border bg-white p-5 text-left shadow-sm transition",
                overviewAlertFilter === "OUT_OF_STOCK"
                  ? "border-red-400 bg-red-50/50"
                  : "border-slate-200 hover:border-red-300"
              )}
            >
              <p className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-red-600">
                <span>Out-of-Stock SKUs</span>
                <AlertCircle className="h-4 w-4" />
              </p>
              <p className="mt-2 text-2xl font-bold tabular-nums text-red-700">
                {overviewKpis.outCount}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Zero available units — restock needed
              </p>
            </button>
          </div>

          {/* Search & Filters */}
          <div className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm md:grid-cols-4">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={overviewSearch}
                onChange={(e) => setOverviewSearch(e.target.value)}
                placeholder="Search SKU, product, category, org..."
                className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-xs outline-none focus:border-slate-900"
              />
            </div>

            {!isShopScoped && organizations.length > 1 ? (
              <OrgCombobox
                options={orgOptions}
                value={overviewOrgFilter}
                onChange={setOverviewOrgFilter}
                allOptionLabel="All Visible Organizations"
                allOptionValue="ALL"
                placeholder="Filter organization..."
              />
            ) : (
              <div className="flex items-center rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700">
                {orgById.get(overviewOrgFilter)?.name ?? "Your Organization"}
              </div>
            )}

            <select
              value={overviewAlertFilter}
              onChange={(e) =>
                setOverviewAlertFilter(
                  e.target.value as
                    | "ALL"
                    | "LOW_AND_OUT"
                    | "OUT_OF_STOCK"
                    | "HEALTHY"
                )
              }
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs outline-none focus:border-slate-900"
            >
              <option value="ALL">All Stock Health Levels</option>
              <option value="LOW_AND_OUT">Low Stock + Out of Stock Alerts</option>
              <option value="OUT_OF_STOCK">Out of Stock Only (0)</option>
              <option value="HEALTHY">Healthy Stock Only</option>
            </select>

            <button
              type="button"
              onClick={exportOverviewStockCsv}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              Export Stock Overview CSV
            </button>
          </div>

          {/* Stock Overview Table */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-5 py-3">Organization</th>
                    <th className="px-4 py-3">SKU &amp; Product</th>
                    <th className="px-4 py-3 text-right">Available</th>
                    <th className="px-4 py-3 text-right">Reorder Level</th>
                    <th className="px-4 py-3">Stock Health</th>
                    <th className="px-4 py-3 text-right">Transit / Sold</th>
                    <th className="px-4 py-3 text-right">Valuation</th>
                    {canAdjustStock && (
                      <th className="px-5 py-3 text-right">Quick Action</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredOverviewRows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={canAdjustStock ? 8 : 7}
                        className="px-6 py-10 text-center text-slate-500"
                      >
                        No stock records match your filters.
                      </td>
                    </tr>
                  ) : (
                    filteredOverviewRows.map((row) => (
                      <tr
                        key={row.key}
                        className={cn(
                          "hover:bg-slate-50/70",
                          row.alertStatus === "OUT_OF_STOCK" && "bg-red-50/25",
                          row.alertStatus === "LOW_STOCK" && "bg-amber-50/25"
                        )}
                      >
                        <td className="px-5 py-3">
                          <p className="font-semibold text-slate-900">
                            {row.orgName}
                          </p>
                          <p className="font-mono text-[11px] text-slate-500">
                            {row.orgCode}
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-slate-900">
                            {row.productName}
                          </p>
                          <p className="font-mono text-[11px] text-slate-500">
                            {row.skuCode} • {row.category}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-sm font-bold tabular-nums text-slate-900">
                          {row.availableQty.toLocaleString()}{" "}
                          <span className="text-[10px] font-normal text-slate-500">
                            {row.unitOfMeasure}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600">
                          {row.reorderLevel}
                        </td>
                        <td className="px-4 py-3">
                          {row.alertStatus === "OUT_OF_STOCK" ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2.5 py-0.5 text-[11px] font-bold text-red-700">
                              <AlertCircle className="h-3 w-3" />
                              Out of Stock
                            </span>
                          ) : row.alertStatus === "LOW_STOCK" ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                              <AlertTriangle className="h-3 w-3" />
                              Low Stock
                            </span>
                          ) : (
                            <span className="inline-flex rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                              Healthy
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums text-slate-600">
                          {row.inTransitQty} transit • {row.soldQty} sold
                        </td>
                        <td className="px-4 py-3 text-right font-semibold tabular-nums text-slate-900">
                          {formatNPR(row.valuationNpr)}
                        </td>
                        {canAdjustStock && (
                          <td className="px-5 py-3 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openQuickAdjust(row, "STOCK_IN")}
                                className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800"
                              >
                                <PackagePlus className="h-3 w-3" />
                                Restock
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  openQuickAdjust(
                                    row,
                                    row.availableQty > 0
                                      ? "CYCLE_COUNT_DEDUCT"
                                      : "CYCLE_COUNT_ADD"
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                <SlidersHorizontal className="h-3 w-3" />
                                Adjust
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: STOCK ADJUSTMENTS & STOCK-IN */}
      {canAdjustStock && activeTab === "ADJUSTMENTS" && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-5">
            <CameraBarcodeScanner
              title="Optional Barcode Scan for Cycle Count / Top-Up"
              placeholder="Scan unit or lot barcode..."
              onScan={(code) => setAdjBarcode(code)}
            />

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs font-bold uppercase tracking-wide text-slate-700">
                Recent Stock-In &amp; Adjustment Audit Log
              </p>
              <div className="mt-2.5 max-h-80 space-y-2 overflow-y-auto pr-1">
                {recentAdjustmentEvents.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-500">
                    No stock-in or adjustment events recorded yet.
                  </p>
                ) : (
                  recentAdjustmentEvents.map((ev) => {
                    const org = orgById.get(ev.org_id);
                    const prod = prodById.get(ev.product_id);
                    const meta = (ev.metadata ?? {}) as Record<string, unknown>;
                    return (
                      <div
                        key={ev.id}
                        className="rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-bold text-slate-900">
                            {ev.event_type} (
                            {ev.quantity_delta > 0
                              ? `+${ev.quantity_delta}`
                              : ev.quantity_delta}
                            )
                          </span>
                          <span className="text-[10px] text-slate-500">
                            Bal: {ev.balance_after}
                          </span>
                        </div>
                        <p className="mt-0.5 font-medium text-slate-700">
                          {prod?.sku_code ?? ev.product_id} •{" "}
                          {org?.name ?? ev.org_id}
                        </p>
                        {typeof meta.reason === "string" && meta.reason && (
                          <p className="mt-0.5 text-[11px] text-slate-500">
                            Reason: {meta.reason}
                          </p>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          <form
            onSubmit={handleSubmitAdjustment}
            className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-7"
          >
            <div>
              <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
                <SlidersHorizontal className="h-4 w-4 text-emerald-600" />
                Audited Stock-In &amp; Cycle Count Reconciliation
              </h2>
              <p className="text-xs text-slate-500">
                Updates barcode remaining quantities and appends an immutable
                event to <code>inventory_ledger_events</code>. Negative stock is
                strictly blocked.
              </p>
            </div>

            {adjResult && !adjResult.ok && (
              <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{adjResult.error}</span>
              </div>
            )}

            {adjResult?.ok && adjResult.message && (
              <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                <span>{adjResult.message}</span>
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                  Target Organization
                </label>
                {currentRole === "SHOPKEEPER" ? (
                  <div className="flex min-h-10 items-center rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-800">
                    {orgById.get(currentOrgId)?.name ?? "Your Shop"}
                  </div>
                ) : (
                  <OrgCombobox
                    options={orgOptions}
                    value={adjOrgId}
                    onChange={setAdjOrgId}
                    placeholder="Select Store HQ or Shop..."
                  />
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                  Product SKU (On Hand: {currentAdjSnapshotQty})
                </label>
                <select
                  required
                  value={adjProductId}
                  onChange={(e) => {
                    const pid = e.target.value;
                    setAdjProductId(pid);
                    const ws = wholesalePriceByProductId.get(pid);
                    setAdjUnitValuation(ws !== undefined ? String(ws) : "");
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs outline-none focus:border-slate-900"
                >
                  <option value="">Select Product SKU...</option>
                  {products
                    .filter((p) => p.is_active)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.sku_code} — {p.name} (Reorder ≤ {p.reorder_level})
                      </option>
                    ))}
                </select>
              </div>
            </div>

            <div className="grid gap-2 sm:grid-cols-3">
              {(
                [
                  {
                    id: "STOCK_IN" as const,
                    label: "Stock-In / Restock",
                    desc: "Add new stock (+)",
                    icon: ArrowUpCircle,
                  },
                  {
                    id: "CYCLE_COUNT_ADD" as const,
                    label: "Cycle Count (+)",
                    desc: "Found surplus (+)",
                    icon: PackagePlus,
                  },
                  {
                    id: "CYCLE_COUNT_DEDUCT" as const,
                    label: "Cycle Count (-)",
                    desc: "Shrinkage / Deduct (-)",
                    icon: ArrowDownCircle,
                  },
                ] as const
              ).map((opt) => {
                const Icon = opt.icon;
                const active = adjType === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setAdjType(opt.id)}
                    className={cn(
                      "rounded-xl border p-3 text-left transition",
                      active
                        ? "border-slate-900 bg-slate-900 text-white"
                        : "border-slate-200 bg-slate-50 text-slate-800 hover:border-slate-400"
                    )}
                  >
                    <div className="flex items-center gap-1.5 text-xs font-bold">
                      <Icon className="h-4 w-4" />
                      {opt.label}
                    </div>
                    <p
                      className={cn(
                        "mt-0.5 text-[11px]",
                        active ? "text-slate-300" : "text-slate-500"
                      )}
                    >
                      {opt.desc}
                    </p>
                  </button>
                );
              })}
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                  Quantity
                </label>
                <input
                  type="number"
                  min={1}
                  max={50000}
                  required
                  value={adjQty}
                  onChange={(e) =>
                    setAdjQty(Math.max(1, Number(e.target.value) || 1))
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums outline-none focus:border-slate-900"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                  Unit Valuation (NPR)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  value={adjUnitValuation}
                  onChange={(e) => setAdjUnitValuation(e.target.value)}
                  placeholder={
                    wholesalePriceByProductId.get(adjProductId) !== undefined
                      ? `${wholesalePriceByProductId.get(adjProductId)} (Wholesale)`
                      : "Auto wholesale"
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums outline-none focus:border-slate-900"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                  Target Barcode (Optional)
                </label>
                <input
                  type="text"
                  value={adjBarcode}
                  onChange={(e) => setAdjBarcode(e.target.value)}
                  placeholder="Leave blank to auto-resolve/mint"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs uppercase outline-none focus:border-slate-900"
                />
              </div>
            </div>

            {matchingBarcodesForAdj.length > 0 && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <p className="mb-1.5 text-[11px] font-semibold uppercase text-slate-500">
                  Held Barcodes for Selected Org &amp; SKU (Click to target)
                </p>
                <div className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">
                  {matchingBarcodesForAdj.slice(0, 12).map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => setAdjBarcode(b.barcode_string)}
                      className={cn(
                        "rounded-lg border px-2 py-1 font-mono text-[10px] font-semibold transition",
                        adjBarcode === b.barcode_string
                          ? "border-emerald-600 bg-emerald-50 text-emerald-800"
                          : "border-slate-200 bg-white text-slate-700 hover:border-slate-400"
                      )}
                    >
                      {b.barcode_string} ({b.remaining_quantity})
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                Mandatory Audit Reason
              </label>
              <input
                type="text"
                required
                minLength={3}
                value={adjReason}
                onChange={(e) => setAdjReason(e.target.value)}
                placeholder="e.g. Monthly physical stock count reconciliation, supplier delivery bill #402"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
              />
            </div>

            <button
              type="submit"
              disabled={adjLoading || !adjOrgId || !adjProductId}
              className="w-full rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-60"
            >
              {adjLoading
                ? "Posting Atomic Adjustment..."
                : `Post ${adjType.replace(/_/g, " ")} (${adjQty} units)`}
            </button>
          </form>
        </div>
      )}

      {/* TAB 3: QR FORENSIC INSPECTOR */}
      {activeTab === "FORENSICS" && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-5">
            <CameraBarcodeScanner
              title="Verify Barcode / Signed QR Authenticity"
              placeholder="Scan or enter SRA-BAG-... and press Enter"
              onScan={(code) => void runForensicLookup(code)}
            />

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs font-bold uppercase tracking-wide text-slate-700">
                Quick Trace Recent Barcodes
              </p>
              <div className="mt-2.5 max-h-72 space-y-1.5 overflow-y-auto pr-1">
                {recentBarcodes.slice(0, 25).map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => void runForensicLookup(b.barcode_string)}
                    className="flex w-full items-center justify-between rounded-xl border border-slate-200 px-3 py-2 text-left text-xs transition hover:border-slate-900 hover:bg-slate-50"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-mono font-bold text-slate-900">
                        {b.barcode_string}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {b.sku_code} • {b.barcode_type}
                      </p>
                    </div>
                    <span className="ml-2 shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                      {b.status}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-7">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runForensicLookup(inspectInput);
              }}
              className="mb-5 flex gap-2"
            >
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={inspectInput}
                  onChange={(e) => setInspectInput(e.target.value)}
                  placeholder="Enter full barcode string (SRA-PROV-BATCH-SKU-UNIT-HMAC)"
                  className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 font-mono text-xs uppercase outline-none focus:border-slate-900"
                />
              </div>
              <button
                type="submit"
                disabled={inspectLoading}
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
              >
                {inspectLoading ? "Checking..." : "Trace Custody"}
              </button>
            </form>

            {!forensics ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-12 text-center">
                <History className="mx-auto h-8 w-8 text-slate-400" />
                <p className="mt-2 text-sm font-semibold text-slate-700">
                  Scan or Select Any Barcode to Inspect Provenance
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Validates server-side HMAC-SHA256 checksum and reconstructs the
                  full immutable movement timeline.
                </p>
              </div>
            ) : !forensics.ok || !forensics.barcode ? (
              <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
                <div>
                  <p className="font-bold">Verification Alert</p>
                  <p className="mt-0.5 text-xs">{forensics.error}</p>
                  {forensics.expectedHmac && (
                    <p className="mt-1 font-mono text-xs">
                      Computed Server HMAC: {forensics.expectedHmac}
                    </p>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-5">
                <div
                  className={cn(
                    "flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4",
                    forensics.hmacValid
                      ? "border-emerald-200 bg-emerald-50"
                      : "border-amber-200 bg-amber-50"
                  )}
                >
                  <div className="flex items-center gap-3">
                    {forensics.hmacValid ? (
                      <ShieldCheck className="h-6 w-6 text-emerald-600" />
                    ) : (
                      <ShieldAlert className="h-6 w-6 text-amber-600" />
                    )}
                    <div>
                      <p className="text-sm font-bold text-slate-900">
                        {forensics.hmacValid
                          ? "AUTHENTIC CRYPTOGRAPHIC HMAC MATCH"
                          : "HMAC CHECKSUM WARNING"}
                      </p>
                      <p className="font-mono text-xs text-slate-600">
                        {forensics.barcode.barcode_string} (Checksum:{" "}
                        {forensics.barcode.hmac_checksum})
                      </p>
                    </div>
                  </div>

                  <span className="rounded-full bg-slate-900 px-3 py-1 text-xs font-bold text-white">
                    {forensics.barcode.status}
                  </span>
                </div>

                <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs sm:grid-cols-3">
                  <div>
                    <span className="text-slate-500">Product SKU</span>
                    <p className="font-semibold text-slate-900">
                      {forensics.product?.name ?? forensics.barcode.sku_code}
                    </p>
                    <p className="font-mono text-[11px] text-slate-500">
                      Batch {forensics.barcode.batch_id} •{" "}
                      {forensics.barcode.tracking_mode}
                    </p>
                  </div>
                  <div>
                    <span className="text-slate-500">Current Custodian</span>
                    <p className="font-semibold text-slate-900">
                      {forensics.holderOrg?.name ??
                        forensics.barcode.current_holder_org_id}
                    </p>
                    <p className="font-mono text-[11px] text-slate-500">
                      {forensics.holderOrg?.code}
                    </p>
                  </div>
                  <div>
                    <span className="text-slate-500">Quantity &amp; Pack</span>
                    <p className="font-bold tabular-nums text-slate-900">
                      {forensics.barcode.remaining_quantity} /{" "}
                      {forensics.barcode.initial_quantity} remaining
                    </p>
                    <p className="truncate font-mono text-[11px] text-slate-500">
                      {forensics.parentCarton
                        ? `Box: ${forensics.parentCarton.barcode_string}`
                        : "No parent Master Carton"}
                    </p>
                  </div>
                </div>

                {forensics.manifests.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-600">
                      <Truck className="h-3.5 w-3.5" /> Dispatch History
                    </h3>
                    {forensics.manifests.map((m) => (
                      <div
                        key={m.manifest.id}
                        className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs"
                      >
                        <div>
                          <p className="font-mono font-bold text-slate-900">
                            {m.manifest.manifest_number} ({m.manifest.status})
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {m.fromOrgName} → {m.toOrgName}
                          </p>
                        </div>
                        <div className="text-right tabular-nums">
                          <p className="font-semibold">
                            Disp {m.dispatchedQty} • Rec {m.receivedQty}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {formatNPR(m.unitPrice)} / unit
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="space-y-2">
                  <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-600">
                    <ClipboardList className="h-3.5 w-3.5" /> Immutable Custody
                    Timeline ({forensics.ledgerEvents.length})
                  </h3>
                  <div className="space-y-2">
                    {forensics.ledgerEvents.map((ev) => (
                      <div
                        key={ev.id}
                        className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-3.5 py-2.5 text-xs"
                      >
                        <div>
                          <p className="font-mono font-bold text-slate-900">
                            {ev.event_type} (
                            {ev.quantity_delta > 0
                              ? `+${ev.quantity_delta}`
                              : ev.quantity_delta}
                            )
                          </p>
                          <p className="text-[11px] text-slate-600">
                            Org: {ev.orgName}
                            {ev.counterpartyOrgName
                              ? ` ↔ ${ev.counterpartyOrgName}`
                              : ""}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="font-semibold tabular-nums text-slate-800">
                            Bal: {ev.balance_after}
                          </p>
                          <p className="text-[10px] text-slate-500">
                            {toBikramSambat(ev.server_timestamp)}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: RMA RETURNS & IMMUTABLE LEDGER */}
      {activeTab === "RMA_LEDGER" && (
        <div className="space-y-6">
          {canProcessRma && (
            <div className="no-print grid gap-6 lg:grid-cols-12">
              <div className="lg:col-span-5">
                <CameraBarcodeScanner
                  title="Scan Barcode for Return or Quarantine"
                  placeholder="Scan unit or lot barcode..."
                  onScan={(code) => setRmaBarcode(code)}
                />
              </div>

              <form
                action={rmaFormAction}
                onSubmitCapture={(e) => {
                  const inp = e.currentTarget.elements.namedItem(
                    "idempotencyKey"
                  ) as HTMLInputElement | null;
                  if (inp && !inp.value) {
                    const nextKey =
                      typeof crypto !== "undefined" &&
                      typeof crypto.randomUUID === "function"
                        ? crypto.randomUUID()
                        : `rma-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
                    inp.value = nextKey;
                    setRmaIdemKey(nextKey);
                  }
                }}
                className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-7"
              >
                <input
                  type="hidden"
                  name="idempotencyKey"
                  value={rmaIdemKey}
                />
                <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
                  <RotateCcw className="h-4 w-4 text-emerald-600" />
                  Process RMA Return / Damage Quarantine
                </h2>
                <p className="text-xs text-slate-500">
                  Automatically updates barcode lifecycle, appends immutable
                  inventory events, and posts a RETURN_CREDIT_NOTE when
                  returning dispatched stock.
                </p>

                {rmaState.error && (
                  <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{rmaState.error}</span>
                  </div>
                )}

                {rmaState.ok && rmaState.message && (
                  <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                    <span>{rmaState.message}</span>
                  </div>
                )}

                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                      Target Barcode
                    </label>
                    <input
                      name="barcode"
                      required
                      value={rmaBarcode}
                      onChange={(e) => setRmaBarcode(e.target.value)}
                      placeholder="SRA-BAG-..."
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm uppercase outline-none focus:border-slate-900"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                      Return / Action Type
                    </label>
                    <select
                      name="returnType"
                      defaultValue="RETURN_TO_SHOWROOM"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-900"
                    >
                      <option value="RETURN_TO_SHOWROOM">
                        Shop Return → Central Store HQ
                      </option>
                      <option value="RETURN_FROM_CUSTOMER">
                        Customer Return → Shop
                      </option>
                      <option value="DAMAGE_QUARANTINE">
                        In-Shop Damage Quarantine
                      </option>
                    </select>
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                      Quantity
                    </label>
                    <input
                      name="quantity"
                      type="number"
                      min={1}
                      defaultValue={1}
                      required
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums outline-none focus:border-slate-900"
                    />
                  </div>

                  <div className="flex items-end pb-2">
                    <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-800">
                      <input
                        type="checkbox"
                        name="isDefective"
                        className="h-4 w-4 rounded"
                      />
                      <span>Item is Defective / Damaged (Quarantine)</span>
                    </label>
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                    Reason / RMA Remarks
                  </label>
                  <input
                    name="reason"
                    placeholder="e.g. Warranty defect, unsold seasonal recall, transit crack"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isSubmittingRma}
                  className="w-full rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-60"
                >
                  {isSubmittingRma
                    ? "Posting Return & Credit Note..."
                    : "Submit RMA & Update Ledger"}
                </button>
              </form>
            </div>
          )}

          {/* Print Banner */}
          <div className="hidden border-b-2 border-slate-900 pb-3 print:block">
            <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
              Central Store HQ • Inventory Valuation &amp; Custody Ledger Report
            </p>
            <h2 className="text-lg font-bold text-slate-900">
              Multi-Shop Stock Snapshots &amp; Movement Audit
            </h2>
            <p className="text-xs text-slate-600">
              Printed: {toBikramSambat(new Date())} BS • Scope:{" "}
              {ledgerOrgFilter === "ALL"
                ? "All Organizations"
                : (orgById.get(ledgerOrgFilter)?.name ?? ledgerOrgFilter)}{" "}
              • Events Filter: {ledgerEventFilter}
            </p>
          </div>

          {/* Immutable Event Stream */}
          <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm print:border-slate-300 print:shadow-none">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Immutable Inventory Event Stream ({filteredLedger.length})
                </h2>
                <p className="text-[11px] text-slate-500">
                  Append-only movement audit across stock-ins, adjustments,
                  dispatches, POS sales, and RMAs.
                </p>
              </div>
              <div className="no-print flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={exportStockSnapshotsCsv}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export Snapshots CSV
                </button>
                <button
                  type="button"
                  onClick={exportLedgerEventsCsv}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export Ledger CSV
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Print Report
                </button>
              </div>
            </div>

            <div className="no-print grid gap-3 md:grid-cols-3">
              <input
                type="text"
                value={ledgerSearch}
                onChange={(e) => setLedgerSearch(e.target.value)}
                placeholder="Search SKU, shop, reference..."
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs outline-none focus:border-slate-900"
              />
              {!isShopScoped && organizations.length > 1 ? (
                <OrgCombobox
                  options={orgOptions}
                  value={ledgerOrgFilter}
                  onChange={setLedgerOrgFilter}
                  allOptionLabel="All Organizations"
                  allOptionValue="ALL"
                  placeholder="Filter organization..."
                />
              ) : (
                <div className="flex items-center rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700">
                  {orgById.get(ledgerOrgFilter)?.name ?? "Your Organization"}
                </div>
              )}
              <select
                value={ledgerEventFilter}
                onChange={(e) => setLedgerEventFilter(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs outline-none focus:border-slate-900"
              >
                <option value="ALL">All Event Types</option>
                <option value="INITIAL_STOCK">INITIAL_STOCK</option>
                <option value="ADJUSTMENT">ADJUSTMENT</option>
                <option value="DISPATCH_OUT">DISPATCH_OUT</option>
                <option value="RECEIVE_IN">RECEIVE_IN</option>
                <option value="AUTO_RECEIVE_ON_SALE">AUTO_RECEIVE_ON_SALE</option>
                <option value="SALE_RETAIL">SALE_RETAIL</option>
                <option value="SALE_WHOLESALE">SALE_WHOLESALE</option>
                <option value="SUB_ALLOCATION">SUB_ALLOCATION</option>
                <option value="RETURN_TO_SHOWROOM">RETURN_TO_SHOWROOM</option>
                <option value="RETURN_FROM_CUSTOMER">RETURN_FROM_CUSTOMER</option>
                <option value="DAMAGE_QUARANTINE">DAMAGE_QUARANTINE</option>
              </select>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
                  <tr>
                    <th className="py-2 pr-3">Date (BS)</th>
                    <th className="py-2 pr-3">Organization</th>
                    <th className="py-2 pr-3">Product</th>
                    <th className="py-2 pr-3">Event</th>
                    <th className="py-2 pr-3 text-right">Delta</th>
                    <th className="py-2 pr-3 text-right">Bal After</th>
                    <th className="py-2 text-right">Unit Val</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredLedger.map((ev) => {
                    const org = orgById.get(ev.org_id);
                    const prod = prodById.get(ev.product_id);
                    return (
                      <tr key={ev.id}>
                        <td className="whitespace-nowrap py-2 pr-3 text-slate-500">
                          {toBikramSambat(ev.server_timestamp)}
                        </td>
                        <td className="py-2 pr-3 font-medium text-slate-800">
                          {org?.name ?? ev.org_id}
                        </td>
                        <td className="py-2 pr-3 text-slate-700">
                          {prod?.sku_code ?? ev.product_id}
                        </td>
                        <td className="py-2 pr-3 font-mono text-[11px] font-bold text-slate-900">
                          {ev.event_type}
                        </td>
                        <td
                          className={cn(
                            "py-2 pr-3 text-right font-mono font-bold tabular-nums",
                            ev.quantity_delta > 0
                              ? "text-emerald-700"
                              : "text-amber-700"
                          )}
                        >
                          {ev.quantity_delta > 0
                            ? `+${ev.quantity_delta}`
                            : ev.quantity_delta}
                        </td>
                        <td className="py-2 pr-3 text-right font-mono tabular-nums">
                          {ev.balance_after}
                        </td>
                        <td className="py-2 text-right tabular-nums text-slate-600">
                          {formatNPR(ev.unit_valuation)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* QUICK RESTOCK / ADJUST MODAL */}
      {quickModalOpen && canAdjustStock && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Quick Stock Adjustment —{" "}
                  {prodById.get(adjProductId)?.sku_code ?? "SKU"}
                </h2>
                <p className="text-xs text-slate-500">
                  {orgById.get(adjOrgId)?.name} • Current On Hand:{" "}
                  <strong>{currentAdjSnapshotQty}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setQuickModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {adjResult && !adjResult.ok && (
              <div className="mb-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {adjResult.error}
              </div>
            )}

            <form onSubmit={handleSubmitAdjustment} className="space-y-4">
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    ["STOCK_IN", "Stock-In (+)"],
                    ["CYCLE_COUNT_ADD", "Count Add (+)"],
                    ["CYCLE_COUNT_DEDUCT", "Deduct (-)"],
                  ] as const
                ).map(([code, label]) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => setAdjType(code)}
                    className={cn(
                      "rounded-lg border px-2.5 py-2 text-xs font-semibold transition",
                      adjType === code
                        ? "border-slate-900 bg-slate-900 text-white"
                        : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                    Quantity
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={50000}
                    required
                    value={adjQty}
                    onChange={(e) =>
                      setAdjQty(Math.max(1, Number(e.target.value) || 1))
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums outline-none focus:border-slate-900"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                    Unit Val (NPR)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={adjUnitValuation}
                    onChange={(e) => setAdjUnitValuation(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums outline-none focus:border-slate-900"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                  Audit Reason (Required)
                </label>
                <input
                  type="text"
                  required
                  minLength={3}
                  value={adjReason}
                  onChange={(e) => setAdjReason(e.target.value)}
                  placeholder="e.g. Low-stock replenishment, physical count correction"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
                />
              </div>

              <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => setQuickModalOpen(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={adjLoading}
                  className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                >
                  {adjLoading ? "Saving..." : "Confirm Adjustment"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
