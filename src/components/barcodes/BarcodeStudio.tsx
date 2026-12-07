"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  Box,
  Building2,
  CheckCircle2,
  CheckSquare,
  Layers,
  Printer,
  QrCode,
  Search,
  Sparkles,
  Square,
  Tag,
} from "lucide-react";
import { generateBulkBarcodeBatchesAction } from "@/app/actions/barcodes";
import { ThermalLabelSheet } from "@/components/barcodes/ThermalLabelSheet";
import {
  OrgCombobox,
  type OrgComboboxOption,
} from "@/components/ui/OrgCombobox";
import { NEPAL_PROVINCES, formatNPR } from "@/lib/nepal";
import { cn } from "@/lib/utils";
import type {
  BarcodeRegistryRow,
  OrganizationRow,
  ProductPriceTierRow,
  ProductRow,
  ProvinceRow,
  UserRole,
} from "@/types/database";

type ProvinceCode = "KOS" | "MAD" | "BAG" | "GAN" | "LUM" | "KAR" | "SUD";

const PROVINCE_CODE_BY_ID: Record<number, ProvinceCode> = {
  1: "KOS",
  2: "MAD",
  3: "BAG",
  4: "GAN",
  5: "LUM",
  6: "KAR",
  7: "SUD",
};

interface BulkRowDraft {
  selected: boolean;
  quantity: number;
  createMasterCarton: boolean;
  unitValuation: string;
}

interface BarcodeStudioProps {
  currentRole: UserRole;
  currentOrgId: string;
  currentProvinceId: number | null;
  initialProductId?: string;
  organizations: OrganizationRow[];
  products: ProductRow[];
  priceTiers: ProductPriceTierRow[];
  provinces: ProvinceRow[];
  barcodes: BarcodeRegistryRow[];
}

export function BarcodeStudio({
  currentRole,
  currentOrgId,
  currentProvinceId,
  initialProductId,
  organizations,
  products,
  priceTiers,
  provinces,
  barcodes,
}: BarcodeStudioProps) {
  const router = useRouter();
  const isShopkeeper = currentRole === "SHOPKEEPER";

  const activeProducts = useMemo(
    () => products.filter((p) => p.is_active),
    [products]
  );

  const orgById = useMemo(
    () => new Map(organizations.map((o) => [o.id, o])),
    [organizations]
  );
  const provById = useMemo(
    () => new Map(provinces.map((p) => [p.id, p])),
    [provinces]
  );

  const defaultTargetOrgId = useMemo(() => {
    if (isShopkeeper) return currentOrgId;
    const hq = organizations.find((o) => o.org_type === "SHOWROOM_HQ");
    return hq?.id ?? organizations[0]?.id ?? currentOrgId;
  }, [isShopkeeper, currentOrgId, organizations]);

  const [targetOrgId, setTargetOrgId] = useState<string>(defaultTargetOrgId);

  const [provinceCode, setProvinceCode] = useState<ProvinceCode>(() => {
    const initialOrg = organizations.find((o) => o.id === defaultTargetOrgId);
    const pId = initialOrg?.province_id ?? currentProvinceId ?? 3;
    return PROVINCE_CODE_BY_ID[pId] ?? "BAG";
  });

  const [batchId, setBatchId] = useState(() => {
    const now = new Date();
    const mm = String(now.getMonth() + 1).padStart(2, "0");
    const dd = String(now.getDate()).padStart(2, "0");
    return `B2083${mm}${dd}`;
  });
  const [manufacturedAt, setManufacturedAt] = useState("");
  const [expiresAt, setExpiresAt] = useState("");

  const [drafts, setDrafts] = useState<Record<string, BulkRowDraft>>(() => {
    const init: Record<string, BulkRowDraft> = {};
    for (const p of activeProducts) {
      const preselect = initialProductId ? p.id === initialProductId : true;
      init[p.id] = {
        selected: preselect,
        quantity: p.tracking_mode === "SERIALIZED" ? 10 : 100,
        createMasterCarton: p.tracking_mode === "SERIALIZED",
        unitValuation: "",
      };
    }
    return init;
  });

  const [isMinting, setIsMinting] = useState(false);
  const [mintError, setMintError] = useState<string | null>(null);
  const [mintMessage, setMintMessage] = useState<string | null>(null);
  const [bulkMintIdemEntry, setBulkMintIdemEntry] = useState<{
    sig: string;
    key: string;
  } | null>(null);
  const [studioTab, setStudioTab] = useState<"MINT" | "LABELS" | "REGISTRY">(
    "MINT"
  );

  // Registry filters
  const [search, setSearch] = useState("");
  const [filterOrgId, setFilterOrgId] = useState<string>("ALL");
  const [filterProductId, setFilterProductId] = useState("ALL");
  const [filterType, setFilterType] = useState("ALL");
  const [filterStatus, setFilterStatus] = useState("ALL");

  // Print queue selection
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    barcodes.slice(0, 6).map((b) => b.id)
  );
  const [pendingSelectIds, setPendingSelectIds] = useState<string[] | null>(
    null
  );

  useEffect(() => {
    if (pendingSelectIds && pendingSelectIds.length > 0) {
      const existing = new Set(barcodes.map((b) => b.id));
      const matched = pendingSelectIds.filter((id) => existing.has(id));
      if (matched.length > 0) {
        setSelectedIds(matched);
        setPendingSelectIds(null);
      }
    }
  }, [barcodes, pendingSelectIds]);

  const orgOptions = useMemo<OrgComboboxOption[]>(
    () =>
      organizations.map((org) => {
        const prov = provById.get(org.province_id);
        return {
          id: org.id,
          code: org.code,
          name: org.name,
          subtitle: `${prov?.code ?? `P${org.province_id}`} • ${org.contact_person}`,
          badge:
            org.org_type === "SHOWROOM_HQ"
              ? "Store HQ"
              : org.org_type === "SHOPKEEPER"
                ? "Shop"
                : org.org_type === "SUB_DEALER"
                  ? "Sub-Dealer"
                  : "Warehouse",
        };
      }),
    [organizations, provById]
  );

  const productById = useMemo(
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

  const retailPriceByProductId = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of priceTiers) {
      if (t.is_active && t.tier === "RETAIL") {
        map.set(t.product_id, Number(t.unit_price));
      }
    }
    return map;
  }, [priceTiers]);

  function handleTargetOrgChange(nextOrgId: string) {
    setTargetOrgId(nextOrgId);
    const chosen = orgById.get(nextOrgId);
    if (chosen) {
      setProvinceCode(PROVINCE_CODE_BY_ID[chosen.province_id] ?? "BAG");
    }
  }

  function getRowDraft(p: ProductRow): BulkRowDraft {
    return (
      drafts[p.id] ?? {
        selected: false,
        quantity: p.tracking_mode === "SERIALIZED" ? 10 : 100,
        createMasterCarton: p.tracking_mode === "SERIALIZED",
        unitValuation: "",
      }
    );
  }

  function updateDraft(productId: string, patch: Partial<BulkRowDraft>) {
    setDrafts((prev) => {
      const prod = productById.get(productId);
      const curr = prev[productId] ?? {
        selected: false,
        quantity: prod?.tracking_mode === "SERIALIZED" ? 10 : 100,
        createMasterCarton: prod?.tracking_mode === "SERIALIZED",
        unitValuation: "",
      };
      return { ...prev, [productId]: { ...curr, ...patch } };
    });
  }

  function selectAllProducts(selected: boolean) {
    setDrafts((prev) => {
      const next = { ...prev };
      for (const p of activeProducts) {
        const curr = getRowDraft(p);
        next[p.id] = { ...curr, selected };
      }
      return next;
    });
  }

  function applyBulkPreset(serializedQty: number, batchQty: number) {
    setDrafts((prev) => {
      const next = { ...prev };
      for (const p of activeProducts) {
        const curr = getRowDraft(p);
        next[p.id] = {
          ...curr,
          selected: true,
          quantity: p.tracking_mode === "SERIALIZED" ? serializedQty : batchQty,
        };
      }
      return next;
    });
  }

  function toggleAllCartons() {
    const anyUnchecked = activeProducts.some(
      (p) => !getRowDraft(p).createMasterCarton
    );
    setDrafts((prev) => {
      const next = { ...prev };
      for (const p of activeProducts) {
        const curr = getRowDraft(p);
        next[p.id] = { ...curr, createMasterCarton: anyUnchecked };
      }
      return next;
    });
  }

  const bulkSummary = useMemo(() => {
    let selectedProducts = 0;
    let totalUnits = 0;
    let totalCartons = 0;
    for (const p of activeProducts) {
      const d = getRowDraft(p);
      if (!d.selected) continue;
      selectedProducts += 1;
      totalUnits += Math.max(0, d.quantity || 0);
      if (d.createMasterCarton) totalCartons += 1;
    }
    return { selectedProducts, totalUnits, totalCartons };
  }, [activeProducts, drafts]);

  async function handleBulkMint(e: React.FormEvent) {
    e.preventDefault();
    if (isMinting) return;
    setMintError(null);
    setMintMessage(null);

    const items = activeProducts
      .filter((p) => getRowDraft(p).selected)
      .map((p) => {
        const d = getRowDraft(p);
        const valNum =
          d.unitValuation.trim() !== "" ? Number(d.unitValuation) : null;
        return {
          productId: p.id,
          quantity: d.quantity,
          createMasterCarton: d.createMasterCarton,
          unitValuation:
            valNum !== null && Number.isFinite(valNum) ? valNum : null,
        };
      });

    if (items.length === 0) {
      setMintError("Select at least one product SKU in the matrix.");
      return;
    }

    const effectiveOrgId = isShopkeeper ? currentOrgId : targetOrgId;
    const payloadSig = JSON.stringify({
      effectiveOrgId,
      provinceCode,
      batchId,
      manufacturedAt: manufacturedAt || null,
      expiresAt: expiresAt || null,
      items,
    });
    const idemKey =
      bulkMintIdemEntry?.sig === payloadSig
        ? bulkMintIdemEntry.key
        : typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `mint-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    if (bulkMintIdemEntry?.sig !== payloadSig) {
      setBulkMintIdemEntry({ sig: payloadSig, key: idemKey });
    }

    setIsMinting(true);
    try {
      const res = await generateBulkBarcodeBatchesAction({
        targetOrgId: effectiveOrgId,
        provinceCode,
        batchId,
        manufacturedAt: manufacturedAt || undefined,
        expiresAt: expiresAt || undefined,
        items,
        idempotencyKey: idemKey,
      });

      if (!res.ok) {
        setMintError(res.error ?? "Bulk barcode generation failed.");
        return;
      }

      setBulkMintIdemEntry(null);
      setMintMessage(res.message ?? "Barcodes minted successfully.");
      if (res.mintedIds && res.mintedIds.length > 0) {
        setPendingSelectIds(res.mintedIds);
        setStudioTab("LABELS");
      }
      router.refresh();
    } finally {
      setIsMinting(false);
    }
  }

  const cleanBatchPreview =
    batchId.toUpperCase().replace(/[^A-Z0-9]/g, "") || "BATCH";
  const firstSelected = activeProducts.find((p) => getRowDraft(p).selected);
  const previewFormat = `SRA-${provinceCode}-${cleanBatchPreview}-${
    firstSelected?.sku_code ?? "SKU"
  }-${
    firstSelected?.tracking_mode === "BATCH_QUANTITY" ? "L0001" : "U0001"
  }-XXXX`;

  const filteredBarcodes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return barcodes.filter((b) => {
      if (
        !isShopkeeper &&
        filterOrgId !== "ALL" &&
        b.current_holder_org_id !== filterOrgId
      ) {
        return false;
      }
      if (filterProductId !== "ALL" && b.product_id !== filterProductId)
        return false;
      if (filterType !== "ALL" && b.barcode_type !== filterType) return false;
      if (filterStatus !== "ALL" && b.status !== filterStatus) return false;
      if (!q) return true;
      return (
        b.barcode_string.toLowerCase().includes(q) ||
        b.batch_id.toLowerCase().includes(q) ||
        b.sku_code.toLowerCase().includes(q)
      );
    });
  }, [
    barcodes,
    isShopkeeper,
    filterOrgId,
    search,
    filterProductId,
    filterType,
    filterStatus,
  ]);

  const selectedBarcodes = useMemo(() => {
    const idSet = new Set(selectedIds);
    return barcodes.filter((b) => idSet.has(b.id));
  }, [barcodes, selectedIds]);

  function toggleRow(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  function selectAllVisible() {
    setSelectedIds(filteredBarcodes.slice(0, 60).map((b) => b.id));
  }

  const selectedTargetOrg = orgById.get(targetOrgId);

  return (
    <div className="space-y-4">
      {/* Compact Studio Header + 3-Tab Switcher (hidden on print) */}
      <div className="no-print flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-bold tracking-tight text-slate-900">
            <QrCode className="h-5 w-5 text-emerald-600" />
            {isShopkeeper
              ? "Shop Stock-In & QR Studio"
              : "Central Store HQ — QR & Barcode Studio"}
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">
            {isShopkeeper
              ? "Mint HMAC-signed QR & Code-128 stickers directly into your shop stock (AT_SHOPKEEPER) for instant POS scanning."
              : "Mint cryptographic unit, lot, and Master Carton barcodes into Central Store HQ or directly into any partner shop."}{" "}
            Schema:{" "}
            <span className="font-mono font-semibold text-slate-800">
              {previewFormat}
            </span>
          </p>
        </div>

        <div className="inline-flex flex-wrap rounded-xl border border-slate-200 bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setStudioTab("MINT")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition",
              studioTab === "MINT"
                ? "bg-slate-900 text-white shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            )}
          >
            <Sparkles className="h-3.5 w-3.5" />
            Stock-In &amp; Mint ({activeProducts.length} SKUs)
          </button>
          <button
            type="button"
            onClick={() => setStudioTab("LABELS")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition",
              studioTab === "LABELS"
                ? "bg-slate-900 text-white shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            )}
          >
            <Printer className="h-3.5 w-3.5" />
            Thermal Labels &amp; QR PNG ({selectedBarcodes.length})
          </button>
          <button
            type="button"
            onClick={() => setStudioTab("REGISTRY")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition",
              studioTab === "REGISTRY"
                ? "bg-slate-900 text-white shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            )}
          >
            <Tag className="h-3.5 w-3.5" />
            QR Registry ({filteredBarcodes.length})
          </button>
        </div>
      </div>

      {mintError && (
        <div className="no-print flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-700">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{mintError}</span>
        </div>
      )}

      {mintMessage && (
        <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>{mintMessage}</span>
          </span>
          {studioTab !== "LABELS" && (
            <button
              type="button"
              onClick={() => setStudioTab("LABELS")}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-800"
            >
              Open Thermal Labels &amp; Download QR ({selectedBarcodes.length})
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      {/* TAB 1: MULTI-PRODUCT BULK MINTING MATRIX */}
      {studioTab === "MINT" && (
        <form
          onSubmit={handleBulkMint}
          className="no-print space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Sparkles className="h-4 w-4 text-emerald-600" />
                {isShopkeeper
                  ? "Shop Self Stock-In & QR Batch Generator"
                  : "Bulk Multi-Product Stock-In & QR Generator"}
              </h2>
              <p className="text-xs text-slate-500">
                Select one or more SKUs and post INITIAL_STOCK directly into{" "}
                <strong className="text-slate-700">
                  {selectedTargetOrg?.name ?? "Target Organization"}
                </strong>
                .
              </p>
            </div>

            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => selectAllProducts(true)}
                className="rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                Select All ({activeProducts.length})
              </button>
              <button
                type="button"
                onClick={() => selectAllProducts(false)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                Clear
              </button>
              <button
                type="button"
                onClick={() => applyBulkPreset(10, 100)}
                className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
              >
                Preset: 10 Serial / 100 Lot
              </button>
              <button
                type="button"
                onClick={() => applyBulkPreset(25, 500)}
                className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
              >
                Preset: 25 Serial / 500 Lot
              </button>
              <button
                type="button"
                onClick={toggleAllCartons}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Toggle All Box QRs
              </button>
            </div>
          </div>

          {/* Shared Batch Controls + Target Org */}
          <div className="grid gap-3 md:grid-cols-5">
            <div className="md:col-span-2">
              <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-500">
                Target Organization (Stock Holder)
              </label>
              {isShopkeeper ? (
                <div className="flex min-h-10 items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-900">
                  <Building2 className="h-4 w-4 shrink-0 text-emerald-600" />
                  <span className="truncate">
                    {selectedTargetOrg
                      ? `${selectedTargetOrg.code} — ${selectedTargetOrg.name}`
                      : "Your Shop (AT_SHOPKEEPER)"}
                  </span>
                </div>
              ) : (
                <OrgCombobox
                  options={orgOptions}
                  value={targetOrgId}
                  onChange={handleTargetOrgChange}
                  placeholder="Select Central Store HQ or any Shop..."
                />
              )}
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-500">
                Province Tag
              </label>
              <select
                value={provinceCode}
                onChange={(e) =>
                  setProvinceCode(e.target.value as ProvinceCode)
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs outline-none focus:border-slate-900"
              >
                {(provinces.length > 0 ? provinces : NEPAL_PROVINCES).map(
                  (p) => (
                    <option key={p.code} value={p.code}>
                      {p.code} — {p.name_en}
                    </option>
                  )
                )}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-500">
                Shared Batch ID
              </label>
              <input
                required
                value={batchId}
                onChange={(e) => setBatchId(e.target.value)}
                placeholder="B2083M"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs uppercase outline-none focus:border-slate-900"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-500">
                  Mfg Date
                </label>
                <input
                  type="date"
                  value={manufacturedAt}
                  onChange={(e) => setManufacturedAt(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2 py-2 text-xs outline-none focus:border-slate-900"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-500">
                  Expiry
                </label>
                <input
                  type="date"
                  value={expiresAt}
                  onChange={(e) => setExpiresAt(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2 py-2 text-xs outline-none focus:border-slate-900"
                />
              </div>
            </div>
          </div>

          {/* All-Products Selection Matrix */}
          <div className="max-h-[460px] overflow-auto rounded-xl border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="w-10 px-3 py-2.5">Mint</th>
                  <th className="px-3 py-2.5">SKU &amp; Product</th>
                  <th className="px-3 py-2.5">Tracking Mode</th>
                  <th className="w-32 px-3 py-2.5">Units / Lot Qty</th>
                  <th className="w-36 px-3 py-2.5">Valuation (NPR)</th>
                  <th className="w-36 px-3 py-2.5 text-center">
                    Master Carton
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {activeProducts.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-4 py-8 text-center text-slate-500"
                    >
                      No active products found. Add products in Catalog &amp;
                      Pricing first.
                    </td>
                  </tr>
                ) : (
                  activeProducts.map((p) => {
                    const row = getRowDraft(p);
                    const defaultVal = wholesalePriceByProductId.get(p.id);
                    return (
                      <tr
                        key={p.id}
                        className={cn(
                          "transition",
                          row.selected ? "bg-emerald-50/40" : "hover:bg-slate-50"
                        )}
                      >
                        <td className="px-3 py-2.5">
                          <input
                            type="checkbox"
                            checked={row.selected}
                            onChange={(e) =>
                              updateDraft(p.id, { selected: e.target.checked })
                            }
                            className="h-4 w-4 rounded border-slate-300"
                          />
                        </td>
                        <td className="px-3 py-2.5">
                          <p className="font-semibold text-slate-900">
                            {p.name}
                          </p>
                          <p className="font-mono text-[11px] text-slate-500">
                            {p.sku_code} • {p.category}
                          </p>
                        </td>
                        <td className="px-3 py-2.5">
                          <span
                            className={cn(
                              "inline-flex rounded px-2 py-0.5 text-[10px] font-semibold",
                              p.tracking_mode === "SERIALIZED"
                                ? "bg-indigo-50 text-indigo-700"
                                : "bg-amber-50 text-amber-800"
                            )}
                          >
                            {p.tracking_mode}
                          </span>
                        </td>
                        <td className="px-3 py-2.5">
                          <input
                            type="number"
                            min={1}
                            max={p.tracking_mode === "SERIALIZED" ? 500 : 50000}
                            disabled={!row.selected}
                            value={row.quantity}
                            onChange={(e) =>
                              updateDraft(p.id, {
                                quantity: Math.max(
                                  1,
                                  Number(e.target.value) || 1
                                ),
                              })
                            }
                            className="w-24 rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs tabular-nums disabled:opacity-50"
                          />
                        </td>
                        <td className="px-3 py-2.5">
                          <input
                            type="number"
                            step="0.01"
                            min={0}
                            disabled={!row.selected}
                            value={row.unitValuation}
                            onChange={(e) =>
                              updateDraft(p.id, {
                                unitValuation: e.target.value,
                              })
                            }
                            placeholder={
                              defaultVal !== undefined
                                ? `${defaultVal} (Auto)`
                                : "Wholesale"
                            }
                            className="w-28 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs tabular-nums disabled:opacity-50"
                          />
                        </td>
                        <td className="px-3 py-2.5 text-center">
                          <label className="inline-flex cursor-pointer items-center gap-1.5">
                            <input
                              type="checkbox"
                              disabled={!row.selected}
                              checked={row.createMasterCarton}
                              onChange={(e) =>
                                updateDraft(p.id, {
                                  createMasterCarton: e.target.checked,
                                })
                              }
                              className="h-4 w-4 rounded border-slate-300"
                            />
                            <Box className="h-3.5 w-3.5 text-slate-500" />
                          </label>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <div className="sticky bottom-3 z-10 flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50/95 p-3.5 shadow-sm backdrop-blur sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs font-medium text-slate-700">
              Selected:{" "}
              <strong className="text-slate-900">
                {bulkSummary.selectedProducts} product(s)
              </strong>{" "}
              •{" "}
              <strong className="text-slate-900">
                {bulkSummary.totalUnits.toLocaleString()} total units
              </strong>{" "}
              •{" "}
              <strong className="text-slate-900">
                {bulkSummary.totalCartons} Master Carton(s)
              </strong>
            </p>

            <button
              type="submit"
              disabled={isMinting || bulkSummary.selectedProducts === 0}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:opacity-60"
            >
              <Layers className="h-4 w-4 text-emerald-400" />
              {isMinting
                ? "Minting QR Batches..."
                : `Mint ${bulkSummary.selectedProducts} Selected Product(s)`}
            </button>
          </div>
        </form>
      )}

      {/* TAB 2: THERMAL LABEL SHEET PREVIEW & PRINT ENGINE */}
      {studioTab === "LABELS" && (
        <div className="space-y-3">
          <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-5 py-3.5 shadow-sm">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Thermal Label Sheet ({selectedBarcodes.length} selected)
              </h2>
              <p className="text-xs text-slate-500">
                Print 50×25mm thermal rolls, 100×60mm Master Cartons, A4 sheets,
                or download individual QR PNG stickers.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setStudioTab("REGISTRY")}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Pick More from Registry
              </button>
              {selectedIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedIds([])}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900"
                >
                  Clear Print Queue
                </button>
              )}
            </div>
          </div>

          <ThermalLabelSheet
            barcodes={selectedBarcodes}
            productById={productById}
            retailPriceByProductId={retailPriceByProductId}
          />
        </div>
      )}

      {/* TAB 3: BARCODE REGISTRY BROWSER (hidden on print) */}
      {studioTab === "REGISTRY" && (
        <div className="no-print space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                QR &amp; Barcode Registry ({filteredBarcodes.length})
              </h2>
              <p className="text-xs text-slate-500">
                Click rows to add or remove labels from the Thermal Label &amp;
                QR PNG queue.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={selectAllVisible}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Select Visible (Max 60)
              </button>
              <button
                type="button"
                onClick={() =>
                  setSelectedIds(
                    filteredBarcodes
                      .filter((b) => b.barcode_type === "MASTER_CARTON")
                      .map((b) => b.id)
                  )
                }
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Select Master Cartons
              </button>
              <button
                type="button"
                onClick={() => setStudioTab("LABELS")}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
              >
                View Selected Labels ({selectedIds.length})
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search barcode or batch..."
                className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-xs outline-none focus:border-slate-900"
              />
            </div>

            {!isShopkeeper && (
              <OrgCombobox
                options={orgOptions}
                value={filterOrgId}
                onChange={setFilterOrgId}
                allOptionLabel="All Organizations"
                allOptionValue="ALL"
                placeholder="Filter holder org..."
              />
            )}

            <select
              value={filterProductId}
              onChange={(e) => setFilterProductId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs outline-none focus:border-slate-900"
            >
              <option value="ALL">All SKUs</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.sku_code} — {p.name}
                </option>
              ))}
            </select>

            <select
              value={filterType}
              onChange={(e) => setFilterType(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs outline-none focus:border-slate-900"
            >
              <option value="ALL">All Types</option>
              <option value="UNIT_SERIAL">UNIT_SERIAL</option>
              <option value="BATCH_LOT">BATCH_LOT</option>
              <option value="MASTER_CARTON">MASTER_CARTON</option>
            </select>

            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs outline-none focus:border-slate-900"
            >
              <option value="ALL">All Lifecycle Statuses</option>
              <option value="IN_SHOWROOM">IN_SHOWROOM</option>
              <option value="IN_TRANSIT">IN_TRANSIT</option>
              <option value="AT_SHOPKEEPER">AT_SHOPKEEPER</option>
              <option value="AT_SUB_DEALER">AT_SUB_DEALER</option>
              <option value="SOLD">SOLD</option>
              <option value="DAMAGED">DAMAGED</option>
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="w-10 px-3 py-2.5">Print</th>
                  <th className="px-3 py-2.5">Barcode String</th>
                  <th className="px-3 py-2.5">Type</th>
                  <th className="px-3 py-2.5">Product / Batch</th>
                  {!isShopkeeper && <th className="px-3 py-2.5">Holder Org</th>}
                  <th className="px-3 py-2.5 text-right">Qty (Rem/Init)</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5 text-right">Wholesale Cost</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredBarcodes.length === 0 ? (
                  <tr>
                    <td
                      colSpan={isShopkeeper ? 7 : 8}
                      className="px-4 py-8 text-center text-xs text-slate-500"
                    >
                      No barcodes found matching your filters.
                    </td>
                  </tr>
                ) : (
                  filteredBarcodes.slice(0, 120).map((b) => {
                    const checked = selectedIds.includes(b.id);
                    const prod = b.product_id
                      ? productById.get(b.product_id)
                      : undefined;
                    const holder = orgById.get(b.current_holder_org_id);
                    const unitVal = b.product_id
                      ? wholesalePriceByProductId.get(b.product_id)
                      : undefined;

                    return (
                      <tr
                        key={b.id}
                        onClick={() => toggleRow(b.id)}
                        className={cn(
                          "cursor-pointer transition hover:bg-slate-50",
                          checked && "bg-emerald-50/50"
                        )}
                      >
                        <td className="px-3 py-2.5 text-slate-700">
                          {checked ? (
                            <CheckSquare className="h-4 w-4 text-emerald-600" />
                          ) : (
                            <Square className="h-4 w-4 text-slate-400" />
                          )}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-xs font-semibold text-slate-900">
                          {b.barcode_string}
                        </td>
                        <td className="px-3 py-2.5">
                          <span
                            className={cn(
                              "inline-flex rounded px-2 py-0.5 text-[10px] font-semibold",
                              b.barcode_type === "MASTER_CARTON"
                                ? "bg-slate-900 text-white"
                                : b.barcode_type === "BATCH_LOT"
                                  ? "bg-amber-100 text-amber-900"
                                  : "bg-indigo-50 text-indigo-700"
                            )}
                          >
                            {b.barcode_type}
                          </span>
                        </td>
                        <td className="px-3 py-2.5">
                          <p className="font-semibold text-slate-800">
                            {prod?.name ?? b.sku_code}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {b.province_code} • Batch {b.batch_id}
                          </p>
                        </td>
                        {!isShopkeeper && (
                          <td className="px-3 py-2.5 text-slate-700">
                            {holder ? `${holder.code} — ${holder.name}` : "—"}
                          </td>
                        )}
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                          {b.remaining_quantity} / {b.initial_quantity}
                        </td>
                        <td className="px-3 py-2.5">
                          <span className="inline-flex rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                            {b.status}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">
                          {unitVal !== undefined ? formatNPR(unitVal) : "—"}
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
    </div>
  );
}
