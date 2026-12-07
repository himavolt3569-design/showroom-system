"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Filter,
  MapPin,
  Package,
  QrCode,
  Radio,
  ScanBarcode,
  ShoppingBag,
  TrendingUp,
  Truck,
  Wallet,
} from "lucide-react";
import {
  OrgCombobox,
  type OrgComboboxOption,
} from "@/components/ui/OrgCombobox";
import {
  PAYMENT_METHOD_LABELS,
  ROLE_LABELS,
  SETTLEMENT_MODE_LABELS,
  formatNPR,
  toBikramSambat,
} from "@/lib/nepal";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import type {
  DispatchManifestRow,
  LocationRow,
  OrganizationRow,
  PaymentCollectionRow,
  ProductRow,
  ProvinceRow,
  SalesTransactionItemRow,
  SalesTransactionRow,
  ShopExpenseRow,
  ShopFinancialSnapshotRow,
  ShopInventorySnapshotRow,
  UserRole,
} from "@/types/database";

type DateWindow = "TODAY" | "7D" | "30D" | "ALL";

export interface LowStockAlertItem {
  orgId: string;
  orgName: string;
  orgCode: string;
  provinceId: number;
  locationId: string | null;
  productId: string;
  skuCode: string;
  productName: string;
  category: string;
  unitOfMeasure: string;
  availableQty: number;
  inTransitQty: number;
  reorderLevel: number;
  severity: "OUT" | "LOW";
}

interface LiveTelemetryEvent {
  id: string;
  table: string;
  eventType: string;
  at: string;
}

interface RealtimeCommandCenterProps {
  forbiddenError?: boolean;
  fullName: string;
  currentRole: UserRole;
  currentOrgId: string;
  currentOrg: OrganizationRow | null;
  currentProvince: ProvinceRow | null;
  currentOrgName: string;
  provinces: ProvinceRow[];
  locations: LocationRow[];
  organizations: OrganizationRow[];
  products: ProductRow[];
  inventorySnapshots: ShopInventorySnapshotRow[];
  financialSnapshots: ShopFinancialSnapshotRow[];
  manifests: DispatchManifestRow[];
  salesTransactions: SalesTransactionRow[];
  salesItems: SalesTransactionItemRow[];
  paymentCollections: PaymentCollectionRow[];
  expenses: ShopExpenseRow[];
  lowStockItems: LowStockAlertItem[];
}

const WINDOW_LABELS: Record<DateWindow, string> = {
  TODAY: "Today",
  "7D": "7 Days",
  "30D": "30 Days",
  ALL: "All Time",
};

function getDateWindowCutoffMs(window: DateWindow): number {
  const now = Date.now();
  if (window === "TODAY") {
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    return startOfDay.getTime();
  }
  if (window === "7D") return now - 7 * 86400000;
  if (window === "30D") return now - 30 * 86400000;
  return 0;
}

export function RealtimeCommandCenter({
  forbiddenError,
  fullName,
  currentRole,
  currentOrgId,
  currentOrg,
  currentProvince,
  currentOrgName,
  provinces,
  locations,
  organizations,
  products,
  inventorySnapshots,
  financialSnapshots,
  manifests,
  salesTransactions,
  salesItems,
  paymentCollections,
  expenses,
  lowStockItems,
}: RealtimeCommandCenterProps) {
  const router = useRouter();
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [realtimeStatus, setRealtimeStatus] = useState<
    "CONNECTING" | "LIVE" | "OFFLINE"
  >("CONNECTING");
  const [liveEvents, setLiveEvents] = useState<LiveTelemetryEvent[]>([]);

  // Store HQ multi-dimensional filters & pagination
  const [provinceIdFilter, setProvinceIdFilter] = useState<string>("ALL");
  const [locationIdFilter, setLocationIdFilter] = useState<string>("ALL");
  const [shopIdFilter, setShopIdFilter] = useState<string>("ALL");
  const [dateWindow, setDateWindow] = useState<DateWindow>("30D");
  const [shopPageSize, setShopPageSize] = useState<number>(15);
  const [shopPage, setShopPage] = useState<number>(1);
  const [lowStockFilter, setLowStockFilter] = useState<"ALL" | "OUT" | "LOW">(
    "ALL"
  );

  const isShopPortalView =
    currentRole === "SHOPKEEPER" || currentRole === "SUB_DEALER";

  // Subscribe to Supabase Realtime Postgres changes across 5 operational tables
  useEffect(() => {
    const supabase = createSupabaseBrowserClient();

    const triggerDebouncedRefresh = (table: string, eventType: string) => {
      setLiveEvents((prev) => [
        {
          id: `${Date.now()}-${Math.random()}`,
          table,
          eventType,
          at: new Date().toLocaleTimeString(),
        },
        ...prev.slice(0, 7),
      ]);

      if (refreshTimerRef.current) {
        clearTimeout(refreshTimerRef.current);
      }
      refreshTimerRef.current = setTimeout(() => {
        router.refresh();
      }, 750);
    };

    const channelName = isShopPortalView
      ? `shop-telemetry-${currentOrgId}`
      : "central-store-telemetry";

    const channel = supabase
      .channel(channelName)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "dispatch_manifests",
          ...(isShopPortalView ? { filter: `to_org_id=eq.${currentOrgId}` } : {}),
        },
        (p) => triggerDebouncedRefresh("dispatch_manifests", p.eventType)
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "shop_inventory_snapshots",
          ...(isShopPortalView ? { filter: `org_id=eq.${currentOrgId}` } : {}),
        },
        (p) => triggerDebouncedRefresh("shop_inventory_snapshots", p.eventType)
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "shop_financial_snapshots",
          ...(isShopPortalView
            ? { filter: `shop_org_id=eq.${currentOrgId}` }
            : {}),
        },
        (p) => triggerDebouncedRefresh("shop_financial_snapshots", p.eventType)
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "sales_transactions",
          ...(isShopPortalView
            ? { filter: `seller_org_id=eq.${currentOrgId}` }
            : {}),
        },
        (p) => triggerDebouncedRefresh("sales_transactions", p.eventType)
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "payment_collections",
          ...(isShopPortalView
            ? { filter: `payer_org_id=eq.${currentOrgId}` }
            : {}),
        },
        (p) => triggerDebouncedRefresh("payment_collections", p.eventType)
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          setRealtimeStatus("LIVE");
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          setRealtimeStatus("OFFLINE");
        }
      });

    return () => {
      if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
      void supabase.removeChannel(channel);
    };
  }, [router, isShopPortalView, currentOrgId]);

  const orgById = useMemo(
    () => new Map(organizations.map((o) => [o.id, o])),
    [organizations]
  );

  const provinceById = useMemo(
    () => new Map(provinces.map((p) => [p.id, p])),
    [provinces]
  );

  const todayCutoffMs = useMemo(() => {
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    return startOfDay.getTime();
  }, []);

  const windowCutoffMs = useMemo(
    () => getDateWindowCutoffMs(dateWindow),
    [dateWindow]
  );

  const qtyByTxId = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of salesItems) {
      map.set(
        item.transaction_id,
        (map.get(item.transaction_id) ?? 0) + item.quantity
      );
    }
    return map;
  }, [salesItems]);

  // --------------------------------------------------------------------------
  // SHOPKEEPER / SUB-DEALER DATA DERIVATIONS
  // --------------------------------------------------------------------------
  const shopPortalData = useMemo(() => {
    if (!isShopPortalView) return null;

    const myInv = inventorySnapshots.filter((s) => s.org_id === currentOrgId);
    const availableUnits = myInv.reduce((sum, r) => sum + r.available_qty, 0);
    const inTransitUnits = myInv.reduce((sum, r) => sum + r.in_transit_qty, 0);
    const stockValuation = myInv.reduce(
      (sum, r) => sum + Number(r.stock_valuation_npr ?? 0),
      0
    );

    const myLowStock = lowStockItems.filter((i) => i.orgId === currentOrgId);
    const outOfStockCount = myLowStock.filter(
      (i) => i.severity === "OUT"
    ).length;

    const mySalesAll = salesTransactions.filter(
      (s) => s.seller_org_id === currentOrgId
    );
    const mySalesToday = mySalesAll.filter(
      (s) => new Date(s.sold_at_device).getTime() >= todayCutoffMs
    );
    const todayRevenue = mySalesToday.reduce(
      (sum, s) => sum + Number(s.total_amount ?? 0),
      0
    );
    const todayUnits = mySalesToday.reduce(
      (sum, s) => sum + (qtyByTxId.get(s.id) ?? 0),
      0
    );

    const mySalesWindow = mySalesAll.filter(
      (s) =>
        windowCutoffMs === 0 ||
        new Date(s.sold_at_device).getTime() >= windowCutoffMs
    );
    const windowRevenue = mySalesWindow.reduce(
      (sum, s) => sum + Number(s.total_amount ?? 0),
      0
    );
    const windowSettlementCost = mySalesWindow.reduce(
      (sum, s) => sum + Number(s.showroom_settlement_total ?? 0),
      0
    );
    const windowCashCollected = mySalesWindow
      .filter((s) => s.payment_method === "CASH")
      .reduce((sum, s) => sum + Number(s.amount_paid_at_pos ?? 0), 0);

    const myExpensesWindow = expenses.filter((e) => {
      if (e.org_id !== currentOrgId) return false;
      if (windowCutoffMs === 0) return true;
      return new Date(e.incurred_at).getTime() >= windowCutoffMs;
    });
    const windowExpensesTotal = myExpensesWindow.reduce(
      (sum, e) => sum + Number(e.amount ?? 0),
      0
    );
    const windowCashExpenses = myExpensesWindow
      .filter((e) => e.payment_method === "CASH")
      .reduce((sum, e) => sum + Number(e.amount ?? 0), 0);

    const estimatedGrossProfit = windowRevenue - windowSettlementCost;
    const netCashFlow = windowCashCollected - windowCashExpenses;

    const myFin = financialSnapshots.filter(
      (f) => f.shop_org_id === currentOrgId
    );
    const pendingPayable = myFin.reduce(
      (sum, f) => sum + Number(f.pending_receivables ?? 0),
      0
    );
    const unsoldExposure = myFin.reduce(
      (sum, f) => sum + Number(f.unsold_inventory_value ?? 0),
      0
    );
    const pendingVerification = myFin.reduce(
      (sum, f) => sum + Number(f.pending_verification_amount ?? 0),
      0
    );
    const verifiedPaidTotal = myFin.reduce(
      (sum, f) => sum + Number(f.verified_collections_total ?? 0),
      0
    );

    const creditLimit = Number(currentOrg?.credit_limit ?? 0);
    const creditExposure = pendingPayable + unsoldExposure;
    const creditRemaining =
      creditLimit > 0 ? Math.max(0, creditLimit - creditExposure) : 0;
    const creditUtilPct =
      creditLimit > 0
        ? Math.min(100, Math.round((creditExposure / creditLimit) * 100))
        : 0;

    const incomingManifests = manifests.filter(
      (m) =>
        m.to_org_id === currentOrgId &&
        ["DISPATCHED", "IN_TRANSIT", "PARTIALLY_RECEIVED"].includes(m.status)
    );

    const myCollections = paymentCollections.filter(
      (p) => p.payer_org_id === currentOrgId
    );

    return {
      availableUnits,
      inTransitUnits,
      stockValuation,
      myLowStock,
      outOfStockCount,
      todayRevenue,
      todayUnits,
      todayCount: mySalesToday.length,
      windowRevenue,
      windowSettlementCost,
      estimatedGrossProfit,
      netCashFlow,
      windowExpensesTotal,
      pendingPayable,
      unsoldExposure,
      pendingVerification,
      verifiedPaidTotal,
      creditLimit,
      creditExposure,
      creditRemaining,
      creditUtilPct,
      incomingManifests,
      recentSales: mySalesAll.slice(0, 8),
      recentCollections: myCollections.slice(0, 4),
    };
  }, [
    isShopPortalView,
    inventorySnapshots,
    currentOrgId,
    lowStockItems,
    salesTransactions,
    todayCutoffMs,
    qtyByTxId,
    windowCutoffMs,
    expenses,
    financialSnapshots,
    currentOrg?.credit_limit,
    manifests,
    paymentCollections,
  ]);

  // --------------------------------------------------------------------------
  // CENTRAL STORE HQ / PROVINCE MANAGER / DISPATCH OFFICER DATA DERIVATIONS
  // --------------------------------------------------------------------------
  const hqOrg = useMemo(
    () => organizations.find((o) => o.org_type === "SHOWROOM_HQ") ?? null,
    [organizations]
  );

  const regionalOrgs = useMemo(
    () => organizations.filter((o) => o.org_type !== "SHOWROOM_HQ"),
    [organizations]
  );

  const availableLocations = useMemo(() => {
    if (provinceIdFilter === "ALL") return locations;
    return locations.filter((l) => String(l.province_id) === provinceIdFilter);
  }, [locations, provinceIdFilter]);

  const availableShopOptions = useMemo(() => {
    return regionalOrgs.filter((o) => {
      if (
        provinceIdFilter !== "ALL" &&
        String(o.province_id) !== provinceIdFilter
      ) {
        return false;
      }
      if (locationIdFilter !== "ALL" && o.location_id !== locationIdFilter) {
        return false;
      }
      return true;
    });
  }, [regionalOrgs, provinceIdFilter, locationIdFilter]);

  const shopComboboxOptions: OrgComboboxOption[] = useMemo(
    () =>
      availableShopOptions.map((o) => {
        const prov = provinceById.get(o.province_id);
        return {
          id: o.id,
          code: o.code,
          name: o.name,
          subtitle: prov ? `${prov.code} • ${o.contact_person}` : o.contact_person,
          badge: o.org_type === "SUB_DEALER" ? "Sub-Dealer" : "Shop",
        };
      }),
    [availableShopOptions, provinceById]
  );

  const scopedOrgIds = useMemo(() => {
    const filtered = availableShopOptions.filter(
      (o) => shopIdFilter === "ALL" || o.id === shopIdFilter
    );
    return new Set(filtered.map((o) => o.id));
  }, [availableShopOptions, shopIdFilter]);

  const metrics = useMemo(() => {
    const hqAvailableUnits = hqOrg
      ? inventorySnapshots
          .filter((s) => s.org_id === hqOrg.id)
          .reduce((sum, s) => sum + s.available_qty, 0)
      : 0;

    const scopedInv = inventorySnapshots.filter((s) => scopedOrgIds.has(s.org_id));
    const shopRemainingUnits = scopedInv.reduce((s, r) => s + r.available_qty, 0);
    const inTransitUnits = scopedInv.reduce((s, r) => s + r.in_transit_qty, 0);

    const scopedManifests = manifests.filter((m) => {
      if (!scopedOrgIds.has(m.to_org_id)) return false;
      if (windowCutoffMs > 0 && new Date(m.created_at).getTime() < windowCutoffMs) {
        return false;
      }
      return true;
    });

    const activeTransitManifests = manifests.filter(
      (m) =>
        scopedOrgIds.has(m.to_org_id) &&
        ["DISPATCHED", "IN_TRANSIT", "PARTIALLY_RECEIVED"].includes(m.status)
    ).length;

    const receivedValueWindow = scopedManifests.reduce(
      (sum, m) => sum + Number(m.total_received_value ?? 0),
      0
    );

    const scopedSalesAll = salesTransactions.filter(
      (s) =>
        scopedOrgIds.has(s.seller_org_id) ||
        (hqOrg &&
          provinceIdFilter === "ALL" &&
          locationIdFilter === "ALL" &&
          shopIdFilter === "ALL" &&
          s.seller_org_id === hqOrg.id)
    );
    const salesToday = scopedSalesAll.filter(
      (s) => new Date(s.sold_at_device).getTime() >= todayCutoffMs
    );
    const itemsSoldToday = salesToday.reduce(
      (sum, s) => sum + (qtyByTxId.get(s.id) ?? 0),
      0
    );
    const revenueToday = salesToday.reduce(
      (sum, s) => sum + Number(s.total_amount ?? 0),
      0
    );

    const salesWindow = scopedSalesAll.filter(
      (s) =>
        windowCutoffMs === 0 ||
        new Date(s.sold_at_device).getTime() >= windowCutoffMs
    );
    const revenueWindow = salesWindow.reduce(
      (sum, s) => sum + Number(s.total_amount ?? 0),
      0
    );

    const scopedFin = financialSnapshots.filter((f) =>
      scopedOrgIds.has(f.shop_org_id)
    );
    const unsoldInventoryValue = scopedFin.reduce(
      (s, f) => s + Number(f.unsold_inventory_value ?? 0),
      0
    );
    const pendingReceivables = scopedFin.reduce(
      (s, f) => s + Number(f.pending_receivables ?? 0),
      0
    );
    const pendingVerificationAmount = scopedFin.reduce(
      (s, f) => s + Number(f.pending_verification_amount ?? 0),
      0
    );

    return {
      hqAvailableUnits,
      shopRemainingUnits,
      inTransitUnits,
      activeTransitManifests,
      receivedValueWindow,
      itemsSoldToday,
      revenueToday,
      revenueWindow,
      unsoldInventoryValue,
      pendingReceivables,
      pendingVerificationAmount,
    };
  }, [
    hqOrg,
    inventorySnapshots,
    scopedOrgIds,
    manifests,
    windowCutoffMs,
    salesTransactions,
    provinceIdFilter,
    locationIdFilter,
    shopIdFilter,
    todayCutoffMs,
    qtyByTxId,
    financialSnapshots,
  ]);

  // 7-Province Heatmap Data
  const provinceHeatmap = useMemo(() => {
    const maxExposure = Math.max(
      1,
      ...provinces.map((prov) => {
        const ids = new Set(
          regionalOrgs.filter((o) => o.province_id === prov.id).map((o) => o.id)
        );
        return financialSnapshots
          .filter((f) => ids.has(f.shop_org_id))
          .reduce((s, f) => s + Number(f.total_dispatched_value ?? 0), 0);
      })
    );

    return provinces.map((prov) => {
      const provOrgs = regionalOrgs.filter((o) => o.province_id === prov.id);
      const provIds = new Set(provOrgs.map((o) => o.id));
      const inv = inventorySnapshots.filter((s) => provIds.has(s.org_id));
      const fin = financialSnapshots.filter((f) => provIds.has(f.shop_org_id));

      const onHand = inv.reduce((s, r) => s + r.available_qty, 0);
      const inTransit = inv.reduce((s, r) => s + r.in_transit_qty, 0);
      const dispatchedVal = fin.reduce(
        (s, f) => s + Number(f.total_dispatched_value ?? 0),
        0
      );
      const receivables = fin.reduce(
        (s, f) => s + Number(f.pending_receivables ?? 0),
        0
      );

      const heatPct = Math.round((dispatchedVal / maxExposure) * 100);

      return {
        ...prov,
        shopCount: provOrgs.filter((o) => o.org_type === "SHOPKEEPER").length,
        subDealerCount: provOrgs.filter((o) => o.org_type === "SUB_DEALER")
          .length,
        onHand,
        inTransit,
        receivables,
        heatPct,
      };
    });
  }, [provinces, regionalOrgs, inventorySnapshots, financialSnapshots]);

  // Top-Performing Shops Leaderboard
  const shopPerformanceRows = useMemo(() => {
    return availableShopOptions
      .filter((o) => shopIdFilter === "ALL" || o.id === shopIdFilter)
      .map((org) => {
        const inv = inventorySnapshots.filter((s) => s.org_id === org.id);
        const fin = financialSnapshots.filter((f) => f.shop_org_id === org.id);
        const windowSales = salesTransactions
          .filter(
            (s) =>
              s.seller_org_id === org.id &&
              (windowCutoffMs === 0 ||
                new Date(s.sold_at_device).getTime() >= windowCutoffMs)
          )
          .reduce((sum, s) => sum + Number(s.total_amount ?? 0), 0);

        const remainingUnits = inv.reduce((s, r) => s + r.available_qty, 0);
        const inTransitUnits = inv.reduce((s, r) => s + r.in_transit_qty, 0);

        const realizedVal = fin.reduce(
          (s, f) => s + Number(f.realized_sold_value ?? 0),
          0
        );
        const unsoldVal = fin.reduce(
          (s, f) => s + Number(f.unsold_inventory_value ?? 0),
          0
        );
        const pendingReceivables = fin.reduce(
          (s, f) => s + Number(f.pending_receivables ?? 0),
          0
        );

        return {
          org,
          province: provinceById.get(org.province_id),
          remainingUnits,
          inTransitUnits,
          windowSales,
          realizedVal,
          unsoldVal,
          pendingReceivables,
        };
      })
      .sort(
        (a, b) => b.windowSales - a.windowSales || b.realizedVal - a.realizedVal
      );
  }, [
    availableShopOptions,
    shopIdFilter,
    provinceById,
    inventorySnapshots,
    financialSnapshots,
    salesTransactions,
    windowCutoffMs,
  ]);

  const totalShopPages = Math.max(
    1,
    Math.ceil(shopPerformanceRows.length / shopPageSize)
  );
  const safeShopPage = Math.min(shopPage, totalShopPages);
  const paginatedShops = useMemo(() => {
    const start = (safeShopPage - 1) * shopPageSize;
    return shopPerformanceRows.slice(start, start + shopPageSize);
  }, [shopPerformanceRows, safeShopPage, shopPageSize]);

  const pendingPayments = useMemo(
    () =>
      paymentCollections.filter(
        (p) =>
          p.status === "PENDING_VERIFICATION" && scopedOrgIds.has(p.payer_org_id)
      ),
    [paymentCollections, scopedOrgIds]
  );

  const scopedLowStockItems = useMemo(() => {
    const includeHq =
      hqOrg &&
      provinceIdFilter === "ALL" &&
      locationIdFilter === "ALL" &&
      shopIdFilter === "ALL";
    return lowStockItems.filter((item) => {
      if (!scopedOrgIds.has(item.orgId) && !(includeHq && item.orgId === hqOrg.id)) {
        return false;
      }
      if (lowStockFilter !== "ALL" && item.severity !== lowStockFilter) {
        return false;
      }
      return true;
    });
  }, [
    lowStockItems,
    scopedOrgIds,
    hqOrg,
    provinceIdFilter,
    locationIdFilter,
    shopIdFilter,
    lowStockFilter,
  ]);

  const canAccessSettlements = [
    "SUPER_ADMIN",
    "SHOWROOM_ADMIN",
    "PROVINCE_MANAGER",
  ].includes(currentRole);
  const canDispatch = [
    "SUPER_ADMIN",
    "SHOWROOM_ADMIN",
    "DISPATCH_OFFICER",
  ].includes(currentRole);

  // ==========================================================================
  // RENDER VIEW A: SHOPKEEPER / SUB-DEALER COMMAND CENTER
  // ==========================================================================
  if (isShopPortalView && shopPortalData) {
    const filteredShopLowStock = shopPortalData.myLowStock.filter(
      (i) => lowStockFilter === "ALL" || i.severity === lowStockFilter
    );

    return (
      <div className="space-y-4">
        {forbiddenError && (
          <div className="flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
            <span>
              Your role ({ROLE_LABELS[currentRole]}) does not have permission to
              open that module.
            </span>
          </div>
        )}

        {/* Prominent Shop Hero Bar */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg font-bold tracking-tight text-slate-900 sm:text-xl">
                  {currentOrg?.name ?? currentOrgName}
                </h1>
                <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
                  {currentOrg?.code ?? "SHOP"}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                  <Radio
                    className={cn(
                      "h-3 w-3",
                      realtimeStatus === "LIVE" ? "animate-pulse" : ""
                    )}
                  />
                  {realtimeStatus === "LIVE"
                    ? "Live"
                    : realtimeStatus === "CONNECTING"
                      ? "Connecting"
                      : "Standby"}
                </span>
              </div>
              <p className="text-xs text-slate-500">
                {currentProvince
                  ? `${currentProvince.name_en} (${currentProvince.code})`
                  : "Nepal"}{" "}
                •{" "}
                {currentOrg
                  ? SETTLEMENT_MODE_LABELS[currentOrg.settlement_mode]
                  : "Partner Shop"}{" "}
                • Welcome, {fullName}
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <Link
                href="/pos"
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-slate-800"
              >
                <ScanBarcode className="h-4 w-4 text-emerald-400" />
                Open QR Scanner &amp; Sell
              </Link>
              {currentRole === "SHOPKEEPER" && (
                <Link
                  href="/barcodes"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-50"
                >
                  <QrCode className="h-4 w-4 text-emerald-600" />
                  Mint / Print Product QRs
                </Link>
              )}
              <Link
                href="/inventory"
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-50"
              >
                <Package className="h-4 w-4 text-sky-600" />
                Manage Stock
              </Link>
              <Link
                href="/settlements"
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-50"
              >
                <CreditCard className="h-4 w-4 text-indigo-600" />
                Finance &amp; Payments
              </Link>
            </div>
          </div>

          <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
            <span className="text-[11px] font-medium text-slate-500">
              {products.length} active catalog SKU(s) •{" "}
              {shopPortalData.incomingManifests.length} incoming shipment(s)
            </span>
            <div className="inline-grid grid-cols-4 gap-1 rounded-lg border border-slate-200 bg-slate-100 p-0.5">
              {(
                [
                  ["TODAY", "Today"],
                  ["7D", "7D"],
                  ["30D", "30D"],
                  ["ALL", "All"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setDateWindow(key)}
                  className={cn(
                    "rounded-md px-2.5 py-1 text-[11px] font-semibold transition",
                    dateWindow === key
                      ? "bg-slate-900 text-white shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* 4 Shop KPIs */}
        <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-2xl border border-slate-200 border-l-4 border-l-emerald-500 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-[11px] font-bold uppercase tracking-wider">
                Today&apos;s Sales Revenue
              </span>
              <TrendingUp className="h-4 w-4 text-emerald-600" />
            </div>
            <p className="mt-2 text-xl font-bold tracking-tight tabular-nums text-slate-900">
              {formatNPR(shopPortalData.todayRevenue)}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              {shopPortalData.todayUnits} units ({shopPortalData.todayCount}{" "}
              bills) • {WINDOW_LABELS[dateWindow]}:{" "}
              {formatNPR(shopPortalData.windowRevenue, { showDecimals: false })}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 border-l-4 border-l-sky-500 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-[11px] font-bold uppercase tracking-wider">
                Available Stock Units
              </span>
              <Package className="h-4 w-4 text-sky-600" />
            </div>
            <div className="mt-2 flex items-baseline justify-between gap-2">
              <p className="text-xl font-bold tracking-tight tabular-nums text-slate-900">
                {shopPortalData.availableUnits.toLocaleString()} units
              </p>
              {shopPortalData.myLowStock.length > 0 ? (
                <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                  {shopPortalData.myLowStock.length} Low Stock
                </span>
              ) : (
                <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                  Healthy
                </span>
              )}
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              Val:{" "}
              {formatNPR(shopPortalData.stockValuation, {
                showDecimals: false,
              })}
              {shopPortalData.inTransitUnits > 0
                ? ` • ${shopPortalData.inTransitUnits} in transit`
                : ""}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 border-l-4 border-l-indigo-500 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-[11px] font-bold uppercase tracking-wider">
                Est. Gross Profit / Net Cash
              </span>
              <Wallet className="h-4 w-4 text-indigo-600" />
            </div>
            <p className="mt-2 text-xl font-bold tracking-tight tabular-nums text-slate-900">
              {formatNPR(shopPortalData.estimatedGrossProfit, {
                showDecimals: false,
              })}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              Net Cash ({WINDOW_LABELS[dateWindow]}):{" "}
              <strong className="text-slate-700">
                {formatNPR(shopPortalData.netCashFlow, { showDecimals: false })}
              </strong>{" "}
              • Exp:{" "}
              {formatNPR(shopPortalData.windowExpensesTotal, {
                showDecimals: false,
              })}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 border-l-4 border-l-amber-500 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-[11px] font-bold uppercase tracking-wider">
                Store Payable / Credit Left
              </span>
              <CreditCard className="h-4 w-4 text-amber-600" />
            </div>
            <p className="mt-2 text-xl font-bold tracking-tight tabular-nums text-slate-900">
              {formatNPR(shopPortalData.pendingPayable)}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              {shopPortalData.creditLimit > 0
                ? `Credit Left: ${formatNPR(shopPortalData.creditRemaining, { showDecimals: false })} (${shopPortalData.creditUtilPct}% used)`
                : `Unsold Stock: ${formatNPR(shopPortalData.unsoldExposure, { showDecimals: false })}`}
            </p>
            {shopPortalData.creditLimit > 0 && (
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                <div
                  className={cn(
                    "h-full rounded-full transition-all",
                    shopPortalData.creditUtilPct >= 90
                      ? "bg-red-600"
                      : shopPortalData.creditUtilPct >= 70
                        ? "bg-amber-500"
                        : "bg-emerald-600"
                  )}
                  style={{
                    width: `${Math.max(4, shopPortalData.creditUtilPct)}%`,
                  }}
                />
              </div>
            )}
          </div>
        </div>

        {/* Row 1: Low-Stock Alerts & Incoming Shipments */}
        <div className="grid gap-5 lg:grid-cols-12">
          {/* Interactive Low-Stock Alerts Panel */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-6">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <AlertTriangle className="h-4 w-4 text-amber-600" />
                  Low-Stock Alerts ({shopPortalData.myLowStock.length})
                </h2>
                <p className="text-xs text-slate-500">
                  Items at or below reorder threshold requiring restock or QR minting.
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-[11px] font-semibold">
                  {(["ALL", "OUT", "LOW"] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setLowStockFilter(f)}
                      className={cn(
                        "rounded-md px-2 py-0.5 transition",
                        lowStockFilter === f
                          ? "bg-slate-900 text-white"
                          : "text-slate-600 hover:text-slate-900"
                      )}
                    >
                      {f === "ALL" ? "All" : f === "OUT" ? "Out" : "Low"}
                    </button>
                  ))}
                </div>
                <Link
                  href="/inventory"
                  className="text-xs font-semibold text-emerald-700 hover:underline"
                >
                  Restock →
                </Link>
              </div>
            </div>

            <div className="mt-3 space-y-2">
              {filteredShopLowStock.length === 0 ? (
                <div className="flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-xs font-medium text-emerald-800">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                  <span>
                    All active shop products are comfortably stocked above
                    reorder thresholds.
                  </span>
                </div>
              ) : (
                filteredShopLowStock.slice(0, 8).map((item) => (
                  <div
                    key={`${item.orgId}-${item.productId}`}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span
                          className={cn(
                            "shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase",
                            item.severity === "OUT"
                              ? "border border-red-200 bg-red-50 text-red-700"
                              : "border border-amber-200 bg-amber-50 text-amber-800"
                          )}
                        >
                          {item.severity === "OUT" ? "Out" : "Low"}
                        </span>
                        <span className="truncate font-semibold text-slate-900">
                          {item.productName}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        <span className="font-mono">{item.skuCode}</span> •
                        Avail:{" "}
                        <strong className="text-slate-800">
                          {item.availableQty}
                        </strong>{" "}
                        / Min: {item.reorderLevel} {item.unitOfMeasure}
                        {item.inTransitQty > 0
                          ? ` • +${item.inTransitQty} in transit`
                          : ""}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {currentRole === "SHOPKEEPER" && (
                        <Link
                          href="/barcodes"
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          Mint QR
                        </Link>
                      )}
                      <Link
                        href="/inventory"
                        className="rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800"
                      >
                        Adjust
                      </Link>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Incoming Truck Shipments (IN_TRANSIT) */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-6">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <Truck className="h-4 w-4 text-sky-600" />
                  Incoming Truck Shipments (
                  {shopPortalData.incomingManifests.length})
                </h2>
                <p className="text-xs text-slate-500">
                  Dispatches currently on the way to your shop. Reconcile on arrival.
                </p>
              </div>
              {currentRole === "SHOPKEEPER" && (
                <Link
                  href="/dispatch"
                  className="text-xs font-semibold text-emerald-700 hover:underline"
                >
                  All Manifests →
                </Link>
              )}
            </div>

            <div className="mt-3 space-y-2.5">
              {shopPortalData.incomingManifests.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
                  No incoming shipments currently in transit.
                </div>
              ) : (
                shopPortalData.incomingManifests.slice(0, 6).map((m) => {
                  const sender = orgById.get(m.from_org_id);
                  return (
                    <div
                      key={m.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-200 bg-sky-50/70 px-3.5 py-3 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold text-slate-900">
                            {m.manifest_number}
                          </span>
                          <span className="rounded-full border border-sky-200 bg-white px-2 py-0.5 text-[10px] font-bold text-sky-700">
                            {m.status.replaceAll("_", " ")}
                          </span>
                        </div>
                        <p className="mt-1 text-[11px] text-slate-600">
                          From: <strong>{sender?.name ?? "Central Store HQ"}</strong>{" "}
                          • {m.total_items_count} units •{" "}
                          <strong className="tabular-nums text-slate-900">
                            {formatNPR(m.total_dispatched_value, {
                              showDecimals: false,
                            })}
                          </strong>
                        </p>
                        {(m.vehicle_number || m.driver_name) && (
                          <p className="mt-0.5 text-[11px] text-slate-500">
                            {m.driver_name ? `Driver: ${m.driver_name}` : ""}
                            {m.driver_name && m.vehicle_number ? " • " : ""}
                            {m.vehicle_number ? `Vehicle: ${m.vehicle_number}` : ""}
                          </p>
                        )}
                      </div>

                      <Link
                        href={currentRole === "SHOPKEEPER" ? "/dispatch" : "/pos"}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-slate-800"
                      >
                        {currentRole === "SHOPKEEPER"
                          ? "Receive Shipment"
                          : "Scan at POS"}
                        <ArrowRight className="h-3 w-3" />
                      </Link>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Row 2: Recent POS Sales & Quick Payment Status */}
        <div className="grid gap-5 lg:grid-cols-12">
          {/* Recent POS Sales */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm lg:col-span-7">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <ShoppingBag className="h-4 w-4 text-emerald-600" />
                  Recent POS Sales
                </h2>
                <p className="text-xs text-slate-500">
                  Latest bills synced from QR counter checkout.
                </p>
              </div>
              <Link
                href="/pos"
                className="text-xs font-semibold text-emerald-700 hover:underline"
              >
                Open QR POS →
              </Link>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Invoice</th>
                    <th className="px-3 py-2.5">Buyer / Mode</th>
                    <th className="px-3 py-2.5 text-right">Qty</th>
                    <th className="px-4 py-2.5 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {shopPortalData.recentSales.length === 0 ? (
                    <tr>
                      <td
                        colSpan={4}
                        className="px-4 py-8 text-center text-slate-500"
                      >
                        No POS sales recorded yet. Scan a QR in QR POS to sell!
                      </td>
                    </tr>
                  ) : (
                    shopPortalData.recentSales.map((tx) => (
                      <tr key={tx.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5">
                          <p className="font-mono font-semibold text-slate-900">
                            {tx.invoice_number}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {toBikramSambat(tx.sold_at_device)}
                          </p>
                        </td>
                        <td className="px-3 py-2.5">
                          <p className="font-medium text-slate-800">
                            {tx.buyer_name || "Walk-in Customer"}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {PAYMENT_METHOD_LABELS[tx.payment_method]} •{" "}
                            {tx.sale_tier}
                          </p>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">
                          {qtyByTxId.get(tx.id) ?? 1}
                        </td>
                        <td className="px-4 py-2.5 text-right font-bold tabular-nums text-emerald-700">
                          {formatNPR(tx.total_amount)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Quick Payment Status */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <CreditCard className="h-4 w-4 text-indigo-600" />
                  Quick Payment Status
                </h2>
                <p className="text-xs text-slate-500">
                  Store settlement standing, recent remittances &amp; online pay.
                </p>
              </div>
              <Link
                href="/settlements"
                className="text-xs font-semibold text-emerald-700 hover:underline"
              >
                Open Finance →
              </Link>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2.5 text-xs">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <p className="text-[10px] font-bold uppercase text-slate-500">
                  Verified Paid
                </p>
                <p className="mt-1 font-bold tabular-nums text-emerald-700">
                  {formatNPR(shopPortalData.verifiedPaidTotal, {
                    showDecimals: false,
                  })}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <p className="text-[10px] font-bold uppercase text-slate-500">
                  Pending Verify
                </p>
                <p className="mt-1 font-bold tabular-nums text-amber-700">
                  {formatNPR(shopPortalData.pendingVerification, {
                    showDecimals: false,
                  })}
                </p>
              </div>
            </div>

            <div className="mt-3 space-y-2">
              {shopPortalData.recentCollections.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-4 text-center text-xs text-slate-500">
                  No payment submissions yet.
                </p>
              ) : (
                shopPortalData.recentCollections.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-900">
                        {p.collection_number} •{" "}
                        {PAYMENT_METHOD_LABELS[p.payment_method]}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {toBikramSambat(p.collected_at)}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-bold tabular-nums text-slate-900">
                        {formatNPR(p.amount, { showDecimals: false })}
                      </p>
                      <span
                        className={cn(
                          "inline-block rounded px-1.5 py-0.5 text-[10px] font-bold",
                          p.status === "VERIFIED"
                            ? "bg-emerald-50 text-emerald-700"
                            : p.status === "PENDING_VERIFICATION"
                              ? "bg-amber-50 text-amber-800"
                              : "bg-red-50 text-red-700"
                        )}
                      >
                        {p.status === "PENDING_VERIFICATION"
                          ? "Verifying"
                          : p.status}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="mt-3.5 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
              <Link
                href="/settlements"
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
              >
                <CreditCard className="h-3.5 w-3.5 text-emerald-400" />
                Pay Store / Merchant QR
              </Link>
              <Link
                href="/settlements"
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                Log Expense
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ==========================================================================
  // RENDER VIEW B: CENTRAL STORE HQ / PROVINCE MANAGER / DISPATCH OFFICER
  // ==========================================================================
  return (
    <div className="space-y-4">
      {forbiddenError && (
        <div className="flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
          <span>
            Your role ({ROLE_LABELS[currentRole]}) does not have permission to
            open that module.
          </span>
        </div>
      )}

      {/* Command Header + Integrated Filter Toolbar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-col gap-3 border-b border-slate-100 pb-3.5 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-bold tracking-tight text-slate-900 sm:text-xl">
                Network Command Center — {fullName}
              </h1>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                <Radio
                  className={cn(
                    "h-3 w-3",
                    realtimeStatus === "LIVE" ? "animate-pulse" : ""
                  )}
                />
                {realtimeStatus === "LIVE"
                  ? "Telemetry Live"
                  : realtimeStatus === "CONNECTING"
                    ? "Connecting..."
                    : "Standby"}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              {currentOrgName} • Live 7-province stock balances, truck dispatches,
              sales &amp; settlements
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {canAccessSettlements && (
              <Link
                href="/settlements"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 transition hover:bg-slate-50"
              >
                <CreditCard className="h-3.5 w-3.5 text-emerald-600" />
                Finance &amp; Settlements
              </Link>
            )}
            {canDispatch && (
              <>
                <Link
                  href="/barcodes"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 transition hover:bg-slate-50"
                >
                  <QrCode className="h-3.5 w-3.5 text-sky-600" />
                  QR Studio
                </Link>
                <Link
                  href="/dispatch"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-800"
                >
                  <Truck className="h-3.5 w-3.5 text-emerald-400" />
                  New Dispatch
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </>
            )}
          </div>
        </div>

        {/* Inline Filter Strip with Searchable OrgCombobox */}
        <div className="mt-3.5 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          <div className="flex items-center gap-2">
            <Filter className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            <select
              aria-label="Filter by Province"
              value={provinceIdFilter}
              onChange={(e) => {
                setProvinceIdFilter(e.target.value);
                setLocationIdFilter("ALL");
                setShopIdFilter("ALL");
                setShopPage(1);
              }}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-slate-900"
            >
              <option value="ALL">All 7 Provinces</option>
              {provinces.map((p) => (
                <option key={p.id} value={String(p.id)}>
                  {p.code} — {p.name_en}
                </option>
              ))}
            </select>
          </div>

          <select
            aria-label="Filter by District or Municipality"
            value={locationIdFilter}
            onChange={(e) => {
              setLocationIdFilter(e.target.value);
              setShopIdFilter("ALL");
              setShopPage(1);
            }}
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-slate-900"
          >
            <option value="ALL">All Locations</option>
            {availableLocations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name_en} ({l.location_type})
              </option>
            ))}
          </select>

          <OrgCombobox
            options={shopComboboxOptions}
            value={shopIdFilter}
            onChange={(val) => {
              setShopIdFilter(val);
              setShopPage(1);
            }}
            allOptionLabel={`All Partners (${availableShopOptions.length})`}
            allOptionValue="ALL"
            placeholder="Search partner shop by code or name..."
          />

          <div className="grid grid-cols-4 gap-1 rounded-lg border border-slate-200 bg-slate-100 p-0.5">
            {(
              [
                ["TODAY", "Today"],
                ["7D", "7D"],
                ["30D", "30D"],
                ["ALL", "All"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setDateWindow(key)}
                className={cn(
                  "rounded-md py-1 text-xs font-semibold transition",
                  dateWindow === key
                    ? "bg-slate-900 text-white shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 4 Store Network KPIs */}
      <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 border-l-4 border-l-sky-500 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-[11px] font-bold uppercase tracking-wider">
              Items In-Transit
            </span>
            <Truck className="h-4 w-4 text-sky-600" />
          </div>
          <p className="mt-2 text-xl font-bold tracking-tight tabular-nums text-slate-900">
            {metrics.inTransitUnits.toLocaleString()} units
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            {metrics.activeTransitManifests} open manifest(s) • Rec:{" "}
            {formatNPR(metrics.receivedValueWindow, { showDecimals: false })}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 border-l-4 border-l-emerald-500 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-[11px] font-bold uppercase tracking-wider">
              Store HQ &amp; Network Stock
            </span>
            <Package className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-xl font-bold tracking-tight tabular-nums text-slate-900">
            {(metrics.hqAvailableUnits + metrics.shopRemainingUnits).toLocaleString()}{" "}
            units
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Store HQ: {metrics.hqAvailableUnits.toLocaleString()} • Shops:{" "}
            {metrics.shopRemainingUnits.toLocaleString()}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 border-l-4 border-l-indigo-500 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-[11px] font-bold uppercase tracking-wider">
              Today&apos;s Network Sales
            </span>
            <TrendingUp className="h-4 w-4 text-indigo-600" />
          </div>
          <p className="mt-2 text-xl font-bold tracking-tight tabular-nums text-slate-900">
            {formatNPR(metrics.revenueToday, { showDecimals: false })}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            {metrics.itemsSoldToday.toLocaleString()} units today •{" "}
            {WINDOW_LABELS[dateWindow]}:{" "}
            {formatNPR(metrics.revenueWindow, { showDecimals: false })}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 border-l-4 border-l-amber-500 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-[11px] font-bold uppercase tracking-wider">
              Pending Receivables
            </span>
            <CreditCard className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-2 text-xl font-bold tracking-tight tabular-nums text-slate-900">
            {formatNPR(metrics.pendingReceivables)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Unsold:{" "}
            {formatNPR(metrics.unsoldInventoryValue, { showDecimals: false })}
            {metrics.pendingVerificationAmount > 0
              ? ` • ${formatNPR(metrics.pendingVerificationAmount, {
                  showDecimals: false,
                })} unverified`
              : " • 0 unverified"}
          </p>
        </div>
      </div>

      {/* 7-Province Interactive Heatmap */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <MapPin className="h-4 w-4 text-emerald-600" />
              7-Province Live Heatmap (Click Province to Scope)
            </h2>
            <p className="text-xs text-slate-500">
              Real-time stock distribution, transit volume, and receivables
              across Koshi to Sudurpashchim.
            </p>
          </div>
          {provinceIdFilter !== "ALL" && (
            <button
              type="button"
              onClick={() => {
                setProvinceIdFilter("ALL");
                setLocationIdFilter("ALL");
                setShopIdFilter("ALL");
                setShopPage(1);
              }}
              className="text-xs font-semibold text-emerald-700 hover:underline"
            >
              Reset to All 7 Provinces
            </button>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
          {provinceHeatmap.map((prov) => {
            const active = provinceIdFilter === String(prov.id);
            return (
              <button
                key={prov.id}
                type="button"
                onClick={() => {
                  setProvinceIdFilter(active ? "ALL" : String(prov.id));
                  setLocationIdFilter("ALL");
                  setShopIdFilter("ALL");
                  setShopPage(1);
                }}
                className={cn(
                  "flex flex-col justify-between rounded-xl border p-3.5 text-left transition",
                  active
                    ? "border-emerald-500 bg-emerald-50/70 ring-2 ring-emerald-500/20"
                    : "border-slate-200 bg-slate-50 hover:border-slate-400 hover:bg-white"
                )}
              >
                <div>
                  <div className="flex items-center justify-between">
                    <span className="rounded bg-slate-900 px-1.5 py-0.5 text-[10px] font-bold text-white">
                      {prov.code}
                    </span>
                    <span className="text-[11px] font-medium text-slate-500">
                      {prov.shopCount}+{prov.subDealerCount} shops
                    </span>
                  </div>
                  <p className="mt-2 text-xs font-bold text-slate-900">
                    {prov.name_en.replace(" Province", "")}
                  </p>
                  <p className="text-[11px] text-slate-500">{prov.capital_en}</p>
                </div>

                <div className="mt-3 space-y-1.5">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-slate-500">Stock / Transit</span>
                    <span className="font-semibold tabular-nums text-slate-800">
                      {prov.onHand} / {prov.inTransit}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      className="h-full rounded-full bg-emerald-600 transition-all"
                      style={{ width: `${Math.max(6, prov.heatPct)}%` }}
                    />
                  </div>
                  <p className="text-[11px] font-semibold tabular-nums text-slate-900">
                    Due: {formatNPR(prov.receivables, { showDecimals: false })}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Paginated Top-Performing Shops & Operational Alerts Sidebar */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
            <div>
              <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
                <Building2 className="h-4 w-4 text-emerald-600" />
                Top-Performing Partner Shops ({shopPerformanceRows.length})
              </h2>
              <p className="text-xs text-slate-500">
                Ranked by realized sales in {WINDOW_LABELS[dateWindow]}; click
                Audit for Khata breakdown.
              </p>
            </div>

            <div className="flex items-center gap-2 text-xs">
              <span className="text-slate-500">Rows:</span>
              <select
                aria-label="Shop table page size"
                value={shopPageSize}
                onChange={(e) => {
                  setShopPageSize(Number(e.target.value));
                  setShopPage(1);
                }}
                className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-semibold outline-none"
              >
                <option value={15}>15</option>
                <option value={25}>25</option>
                <option value={50}>50</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-5 py-3">Partner Shop</th>
                  <th className="px-3 py-3 text-right">Stock / Transit</th>
                  <th className="px-3 py-3 text-right">Window Sales</th>
                  <th className="px-3 py-3 text-right">Realized Cost</th>
                  <th className="px-3 py-3 text-right">Unsold Stock Val</th>
                  <th className="px-3 py-3 text-right">Pending Due</th>
                  <th className="px-5 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paginatedShops.length === 0 ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="px-6 py-8 text-center text-slate-500"
                    >
                      No partner shops match your active filters.
                    </td>
                  </tr>
                ) : (
                  paginatedShops.map((row) => (
                    <tr key={row.org.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3">
                        <p className="font-semibold text-slate-900">
                          {row.org.name}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          <span className="font-mono">{row.org.code}</span> •{" "}
                          {row.province?.code ?? row.org.province_id} •{" "}
                          {SETTLEMENT_MODE_LABELS[row.org.settlement_mode]}
                        </p>
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums">
                        <span className="font-bold text-slate-900">
                          {row.remainingUnits}
                        </span>{" "}
                        / {row.inTransitUnits}
                      </td>
                      <td className="px-3 py-3 text-right font-semibold tabular-nums text-emerald-700">
                        {formatNPR(row.windowSales, { showDecimals: false })}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums text-slate-700">
                        {formatNPR(row.realizedVal, { showDecimals: false })}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums text-slate-600">
                        {formatNPR(row.unsoldVal, { showDecimals: false })}
                      </td>
                      <td className="px-3 py-3 text-right font-bold tabular-nums text-slate-900">
                        {formatNPR(row.pendingReceivables, {
                          showDecimals: false,
                        })}
                      </td>
                      <td className="px-5 py-3 text-right">
                        <Link
                          href={
                            canAccessSettlements
                              ? `/settlements?shopId=${row.org.id}`
                              : "/organizations"
                          }
                          className="inline-flex items-center rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          {canAccessSettlements ? "Audit" : "View"}
                        </Link>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {shopPerformanceRows.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/70 px-5 py-3 text-xs text-slate-600">
              <span>
                Showing{" "}
                <strong>
                  {(safeShopPage - 1) * shopPageSize + 1}–
                  {Math.min(
                    safeShopPage * shopPageSize,
                    shopPerformanceRows.length
                  )}
                </strong>{" "}
                of <strong>{shopPerformanceRows.length}</strong> shops
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safeShopPage <= 1}
                  onClick={() => setShopPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-700 disabled:opacity-40"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  Prev
                </button>
                <span className="px-2 font-semibold">
                  Page {safeShopPage} / {totalShopPages}
                </span>
                <button
                  type="button"
                  disabled={safeShopPage >= totalShopPages}
                  onClick={() =>
                    setShopPage((p) => Math.min(totalShopPages, p + 1))
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-700 disabled:opacity-40"
                >
                  Next
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Right Column: Low-Stock Reorder Alerts, Pending Verifications & Live Stream */}
        <div className="space-y-4 lg:col-span-4">
          {/* Low-Stock Reorder Alerts */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <AlertTriangle className="h-4 w-4 text-amber-600" />
                Low-Stock Alerts ({scopedLowStockItems.length})
              </h3>
              <Link
                href="/inventory"
                className="text-xs font-semibold text-emerald-700 hover:underline"
              >
                Stock →
              </Link>
            </div>
            <div className="mt-2 inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-[10px] font-semibold">
              {(["ALL", "OUT", "LOW"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setLowStockFilter(f)}
                  className={cn(
                    "rounded-md px-2 py-0.5 transition",
                    lowStockFilter === f
                      ? "bg-slate-900 text-white"
                      : "text-slate-600 hover:text-slate-900"
                  )}
                >
                  {f === "ALL" ? "All" : f === "OUT" ? "Out of Stock" : "Low"}
                </button>
              ))}
            </div>
            <div className="mt-3 max-h-56 space-y-2 overflow-y-auto">
              {scopedLowStockItems.length === 0 ? (
                <p className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-800">
                  No low-stock reorder alerts for the active filter scope.
                </p>
              ) : (
                scopedLowStockItems.slice(0, 6).map((item) => (
                  <div
                    key={`${item.orgId}-${item.productId}`}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-900">
                        {item.productName}
                      </p>
                      <p className="truncate text-[11px] text-slate-500">
                        {item.orgCode} •{" "}
                        <span className="font-mono">{item.skuCode}</span>
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <span
                        className={cn(
                          "inline-block rounded px-1.5 py-0.5 text-[10px] font-bold",
                          item.severity === "OUT"
                            ? "bg-red-50 text-red-700"
                            : "bg-amber-50 text-amber-800"
                        )}
                      >
                        {item.availableQty} / {item.reorderLevel}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Pending Payment Verifications */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                Pending Verifications ({pendingPayments.length})
              </h3>
              {canAccessSettlements && (
                <Link
                  href="/settlements"
                  className="text-xs font-semibold text-emerald-700 hover:underline"
                >
                  Verify →
                </Link>
              )}
            </div>
            <div className="mt-3 space-y-2">
              {pendingPayments.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No collections awaiting accounts verification.
                </p>
              ) : (
                pendingPayments.slice(0, 5).map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between rounded-xl bg-amber-50/70 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-900">
                        {orgById.get(p.payer_org_id)?.name ?? p.collection_number}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {PAYMENT_METHOD_LABELS[p.payment_method]} •{" "}
                        {p.collection_number}
                      </p>
                    </div>
                    <span className="shrink-0 font-bold tabular-nums text-amber-900">
                      {formatNPR(p.amount)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Live Telemetry Stream */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Activity className="h-4 w-4 text-emerald-600" />
              Live Realtime Stream
            </h3>
            <p className="text-xs text-slate-500">
              Listening to manifests, inventory, sales &amp; settlement events.
            </p>
            <div className="mt-3 max-h-48 space-y-2 overflow-y-auto">
              {liveEvents.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-4 text-center text-xs text-slate-500">
                  Connected. New dispatches, POS syncs, or collections appear here
                  automatically.
                </p>
              ) : (
                liveEvents.map((ev) => (
                  <div
                    key={ev.id}
                    className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs"
                  >
                    <span className="truncate font-mono font-semibold text-slate-800">
                      {ev.table} ({ev.eventType})
                    </span>
                    <span className="shrink-0 text-[11px] text-slate-500">
                      {ev.at}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
