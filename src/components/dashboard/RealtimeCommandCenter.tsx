"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Building2,
  CreditCard,
  Filter,
  MapPin,
  Package,
  Radio,
  TrendingUp,
  Truck,
} from "lucide-react";
import { ROLE_LABELS, SETTLEMENT_MODE_LABELS, formatNPR } from "@/lib/nepal";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import type {
  DispatchManifestRow,
  LocationRow,
  OrganizationRow,
  PaymentCollectionRow,
  ProvinceRow,
  SalesTransactionItemRow,
  SalesTransactionRow,
  ShopFinancialSnapshotRow,
  ShopInventorySnapshotRow,
  UserRole,
} from "@/types/database";

type DateWindow = "TODAY" | "7D" | "30D" | "ALL";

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
  currentOrgName: string;
  provinces: ProvinceRow[];
  locations: LocationRow[];
  organizations: OrganizationRow[];
  inventorySnapshots: ShopInventorySnapshotRow[];
  financialSnapshots: ShopFinancialSnapshotRow[];
  manifests: DispatchManifestRow[];
  salesTransactions: SalesTransactionRow[];
  salesItems: SalesTransactionItemRow[];
  paymentCollections: PaymentCollectionRow[];
}

export function RealtimeCommandCenter({
  forbiddenError,
  fullName,
  currentRole,
  currentOrgName,
  provinces,
  locations,
  organizations,
  inventorySnapshots,
  financialSnapshots,
  manifests,
  salesTransactions,
  salesItems,
  paymentCollections,
}: RealtimeCommandCenterProps) {
  const router = useRouter();
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [realtimeStatus, setRealtimeStatus] = useState<
    "CONNECTING" | "LIVE" | "OFFLINE"
  >("CONNECTING");
  const [liveEvents, setLiveEvents] = useState<LiveTelemetryEvent[]>([]);

  // Multi-dimensional filters
  const [provinceIdFilter, setProvinceIdFilter] = useState<string>("ALL");
  const [locationIdFilter, setLocationIdFilter] = useState<string>("ALL");
  const [shopIdFilter, setShopIdFilter] = useState<string>("ALL");
  const [dateWindow, setDateWindow] = useState<DateWindow>("30D");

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

    const channel = supabase
      .channel("central-showroom-telemetry")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "dispatch_manifests" },
        (p) => triggerDebouncedRefresh("dispatch_manifests", p.eventType)
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "shop_inventory_snapshots" },
        (p) => triggerDebouncedRefresh("shop_inventory_snapshots", p.eventType)
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "shop_financial_snapshots" },
        (p) => triggerDebouncedRefresh("shop_financial_snapshots", p.eventType)
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "sales_transactions" },
        (p) => triggerDebouncedRefresh("sales_transactions", p.eventType)
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "payment_collections" },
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
  }, [router]);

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

  const scopedOrgIds = useMemo(() => {
    const filtered = availableShopOptions.filter(
      (o) => shopIdFilter === "ALL" || o.id === shopIdFilter
    );
    return new Set(filtered.map((o) => o.id));
  }, [availableShopOptions, shopIdFilter]);

  const windowCutoffMs = useMemo(() => {
    const now = Date.now();
    if (dateWindow === "TODAY") {
      const startOfDay = new Date();
      startOfDay.setHours(0, 0, 0, 0);
      return startOfDay.getTime();
    }
    if (dateWindow === "7D") return now - 7 * 86400000;
    if (dateWindow === "30D") return now - 30 * 86400000;
    return 0;
  }, [dateWindow]);

  const todayCutoffMs = useMemo(() => {
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    return startOfDay.getTime();
  }, []);

  const qtyByTxId = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of salesItems) {
      map.set(item.transaction_id, (map.get(item.transaction_id) ?? 0) + item.quantity);
    }
    return map;
  }, [salesItems]);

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

    const scopedSalesAll = salesTransactions.filter((s) =>
      scopedOrgIds.has(s.seller_org_id)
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
    const totalDispatchedValue = scopedFin.reduce(
      (s, f) => s + Number(f.total_dispatched_value ?? 0),
      0
    );
    const realizedSoldValue = scopedFin.reduce(
      (s, f) => s + Number(f.realized_sold_value ?? 0),
      0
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
      totalDispatchedValue,
      realizedSoldValue,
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
      const soldQty = inv.reduce((s, r) => s + r.sold_qty, 0);
      const dispatchedVal = fin.reduce(
        (s, f) => s + Number(f.total_dispatched_value ?? 0),
        0
      );
      const realizedVal = fin.reduce(
        (s, f) => s + Number(f.realized_sold_value ?? 0),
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
        soldQty,
        dispatchedVal,
        realizedVal,
        receivables,
        heatPct,
      };
    });
  }, [provinces, regionalOrgs, inventorySnapshots, financialSnapshots]);

  // Top-Performing Shopkeepers Leaderboard
  const shopPerformanceRows = useMemo(() => {
    const provById = new Map(provinces.map((p) => [p.id, p]));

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
        const soldUnitsAll = inv.reduce((s, r) => s + r.sold_qty, 0);

        const dispatchedVal = fin.reduce(
          (s, f) => s + Number(f.total_dispatched_value ?? 0),
          0
        );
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
          province: provById.get(org.province_id),
          remainingUnits,
          inTransitUnits,
          soldUnitsAll,
          windowSales,
          dispatchedVal,
          realizedVal,
          unsoldVal,
          pendingReceivables,
        };
      })
      .sort((a, b) => b.windowSales - a.windowSales || b.realizedVal - a.realizedVal);
  }, [
    availableShopOptions,
    shopIdFilter,
    provinces,
    inventorySnapshots,
    financialSnapshots,
    salesTransactions,
    windowCutoffMs,
  ]);

  const orgById = useMemo(
    () => new Map(organizations.map((o) => [o.id, o])),
    [organizations]
  );

  const pendingPayments = useMemo(
    () =>
      paymentCollections.filter(
        (p) =>
          p.status === "PENDING_VERIFICATION" && scopedOrgIds.has(p.payer_org_id)
      ),
    [paymentCollections, scopedOrgIds]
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

      {/* Compact Command Header + Integrated Filter Toolbar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-col gap-3 border-b border-slate-100 pb-3.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg font-bold tracking-tight text-slate-900 sm:text-xl">
                  Command Center — {fullName}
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
                {currentOrgName} • Live provincial stock balances, dispatches &amp; settlements
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Link
              href="/settlements"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 transition hover:bg-slate-50"
            >
              <CreditCard className="h-3.5 w-3.5 text-emerald-600" />
              Financial Settlements
            </Link>
            {["SUPER_ADMIN", "SHOWROOM_ADMIN", "DISPATCH_OFFICER"].includes(
              currentRole
            ) && (
              <Link
                href="/dispatch"
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-800"
              >
                <Truck className="h-3.5 w-3.5 text-emerald-400" />
                New Dispatch
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            )}
          </div>
        </div>

        {/* Inline Filter Strip */}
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

          <select
            aria-label="Filter by Partner Shop"
            value={shopIdFilter}
            onChange={(e) => setShopIdFilter(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-slate-900"
          >
            <option value="ALL">
              All Partners ({availableShopOptions.length})
            </option>
            {availableShopOptions.map((o) => (
              <option key={o.id} value={o.id}>
                {o.code} — {o.name}
              </option>
            ))}
          </select>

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

      {/* Live Telemetry KPIs */}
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
              Remaining Shop Stock
            </span>
            <Package className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-xl font-bold tracking-tight tabular-nums text-slate-900">
            {metrics.shopRemainingUnits.toLocaleString()} units
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Central Showroom HQ: {metrics.hqAvailableUnits.toLocaleString()} units
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 border-l-4 border-l-indigo-500 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-[11px] font-bold uppercase tracking-wider">
              Items Sold Today
            </span>
            <TrendingUp className="h-4 w-4 text-indigo-600" />
          </div>
          <p className="mt-2 text-xl font-bold tracking-tight tabular-nums text-slate-900">
            {metrics.itemsSoldToday.toLocaleString()} units
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Today: {formatNPR(metrics.revenueToday, { showDecimals: false })} •
            Window: {formatNPR(metrics.revenueWindow, { showDecimals: false })}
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
            Unsold exposure:{" "}
            {formatNPR(metrics.unsoldInventoryValue, { showDecimals: false })}
            {metrics.pendingVerificationAmount > 0
              ? ` • ${formatNPR(metrics.pendingVerificationAmount, {
                  showDecimals: false,
                })} pending verify`
              : ""}
          </p>
        </div>
      </div>

      {/* 7-Province Interactive Heatmap */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <MapPin className="h-4 w-4 text-emerald-600" />
              7-Province Live Heatmap (Click Province to Scope)
            </h2>
            <p className="text-xs text-slate-500">
              Real-time stock distribution, sales realization, and receivables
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

      {/* Top-Performing Shopkeepers & Live Activity Sidebar */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm lg:col-span-8">
          <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
            <div>
              <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
                <Building2 className="h-4 w-4 text-emerald-600" />
                Top-Performing Shopkeepers &amp; Stock Balances
              </h2>
              <p className="text-xs text-slate-500">
                Ranked by realized sales in the selected window; click Audit
                Ledger for financial breakdown.
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-5 py-3">Shopkeeper</th>
                  <th className="px-3 py-3 text-right">Stock / Transit</th>
                  <th className="px-3 py-3 text-right">Window Sales</th>
                  <th className="px-3 py-3 text-right">Realized Cost</th>
                  <th className="px-3 py-3 text-right">Unsold Stock Val</th>
                  <th className="px-3 py-3 text-right">Pending Due</th>
                  <th className="px-5 py-3 text-right">Ledger</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {shopPerformanceRows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="px-6 py-8 text-center text-slate-500"
                    >
                      No regional shops match your active filters.
                    </td>
                  </tr>
                ) : (
                  shopPerformanceRows.map((row) => (
                    <tr key={row.org.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3">
                        <p className="font-semibold text-slate-900">
                          {row.org.name}
                        </p>
                        <p className="text-[11px] text-slate-500">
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
                          href={`/settlements?shopId=${row.org.id}`}
                          className="inline-flex items-center rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          Audit
                        </Link>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Live Telemetry Stream & Pending Verifications */}
        <div className="space-y-4 lg:col-span-4">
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
                    <span className="font-mono font-semibold text-slate-800">
                      {ev.table} ({ev.eventType})
                    </span>
                    <span className="text-[11px] text-slate-500">{ev.at}</span>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                Pending Payment Verifications ({pendingPayments.length})
              </h3>
              <Link
                href="/settlements"
                className="text-xs font-semibold text-emerald-700 hover:underline"
              >
                Verify →
              </Link>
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
                    <div>
                      <p className="font-semibold text-slate-900">
                        {orgById.get(p.payer_org_id)?.name ?? p.collection_number}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {p.payment_method} • {p.collection_number}
                      </p>
                    </div>
                    <span className="font-bold tabular-nums text-amber-900">
                      {formatNPR(p.amount)}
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
