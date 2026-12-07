"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Box,
  CheckCircle2,
  FileText,
  PackageCheck,
  Printer,
  Search,
  Send,
  ShieldAlert,
  Trash2,
  Truck,
  X,
} from "lucide-react";
import {
  createDispatchShipmentAction,
  receiveDispatchShipmentAction,
} from "@/app/actions/dispatch";
import { CameraBarcodeScanner } from "@/components/scanner/CameraBarcodeScanner";
import {
  OrgCombobox,
  type OrgComboboxOption,
} from "@/components/ui/OrgCombobox";
import {
  SETTLEMENT_MODE_LABELS,
  formatNPR,
  getCurrentNepalFiscalYear,
  toBikramSambat,
} from "@/lib/nepal";
import { cn } from "@/lib/utils";
import type {
  BarcodeRegistryRow,
  DispatchManifestItemRow,
  DispatchManifestRow,
  OrganizationRow,
  PriceTier,
  ProductPriceTierRow,
  ProductRow,
  ProvinceRow,
  ReceiveItemInput,
  ShopFinancialSnapshotRow,
  UserRole,
} from "@/types/database";

interface StagedDispatchLine {
  barcodeId: string;
  barcode: string;
  barcodeType: BarcodeRegistryRow["barcode_type"];
  skuCode: string;
  productName: string;
  productId: string | null;
  maxQty: number;
  quantity: number;
  estimatedUnitPrice: number;
}

interface ReceiveModalRowState {
  itemId: string;
  barcodeId: string;
  barcodeString: string;
  productName: string;
  skuCode: string;
  pendingQty: number;
  receivedQty: number;
  damagedQty: number;
  shortQty: number;
  discrepancyNotes: string;
  scanned: boolean;
}

interface DispatchManagerProps {
  currentRole: UserRole;
  currentOrgId: string;
  hqOrg: OrganizationRow | null;
  organizations: OrganizationRow[];
  provinces: ProvinceRow[];
  products: ProductRow[];
  priceTiers: ProductPriceTierRow[];
  dispatchableBarcodes: BarcodeRegistryRow[];
  manifestBarcodes: BarcodeRegistryRow[];
  manifests: DispatchManifestRow[];
  manifestItems: DispatchManifestItemRow[];
  financialSnapshots: ShopFinancialSnapshotRow[];
}

export function DispatchManager({
  currentRole,
  currentOrgId,
  hqOrg,
  organizations,
  provinces,
  products,
  priceTiers,
  dispatchableBarcodes,
  manifestBarcodes,
  manifests,
  manifestItems,
  financialSnapshots,
}: DispatchManagerProps) {
  const router = useRouter();
  const canDispatch =
    currentRole === "SUPER_ADMIN" ||
    currentRole === "SHOWROOM_ADMIN" ||
    currentRole === "DISPATCH_OFFICER";

  const [activeTab, setActiveTab] = useState<"DISPATCH" | "MANIFESTS">(
    canDispatch ? "DISPATCH" : "MANIFESTS"
  );

  const destinationOrgs = useMemo(
    () =>
      organizations.filter(
        (o) =>
          o.is_active &&
          o.id !== (hqOrg?.id ?? currentOrgId) &&
          o.org_type !== "SHOWROOM_HQ"
      ),
    [organizations, hqOrg, currentOrgId]
  );

  const [toOrgId, setToOrgId] = useState<string>(
    destinationOrgs[0]?.id ?? ""
  );
  const [transporterName, setTransporterName] = useState("");
  const [vehicleNumber, setVehicleNumber] = useState("");
  const [driverName, setDriverName] = useState("");
  const [driverPhone, setDriverPhone] = useState("");
  const [waybillNumber, setWaybillNumber] = useState("");
  const [notes, setNotes] = useState("");
  const [stagedLines, setStagedLines] = useState<StagedDispatchLine[]>([]);
  const [dispatchError, setDispatchError] = useState<string | null>(null);
  const [dispatchSuccess, setDispatchSuccess] = useState<string | null>(null);
  const [isDispatching, setIsDispatching] = useState(false);
  const [dispatchIdemEntry, setDispatchIdemEntry] = useState<{
    sig: string;
    key: string;
  } | null>(null);
  const [availableStockSearch, setAvailableStockSearch] = useState("");

  // Manifests filter & receive modal state
  const [manifestSearch, setManifestSearch] = useState("");
  const [manifestStatusFilter, setManifestStatusFilter] = useState("ALL");
  const [receivingManifest, setReceivingManifest] =
    useState<DispatchManifestRow | null>(null);
  const [receiveRows, setReceiveRows] = useState<ReceiveModalRowState[]>([]);
  const [receiveNotes, setReceiveNotes] = useState("");
  const [receiveError, setReceiveError] = useState<string | null>(null);
  const [isReceiving, setIsReceiving] = useState(false);
  const [receiveIdemEntry, setReceiveIdemEntry] = useState<{
    sig: string;
    key: string;
  } | null>(null);
  const [challanManifest, setChallanManifest] =
    useState<DispatchManifestRow | null>(null);

  const orgById = useMemo(
    () => new Map(organizations.map((o) => [o.id, o])),
    [organizations]
  );
  const provById = useMemo(
    () => new Map(provinces.map((p) => [p.id, p])),
    [provinces]
  );
  const productById = useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products]
  );

  const destinationOrgOptions = useMemo<OrgComboboxOption[]>(
    () =>
      destinationOrgs.map((org) => {
        const prov = provById.get(org.province_id);
        return {
          id: org.id,
          code: org.code,
          name: org.name,
          subtitle: `${prov?.code ?? `P${org.province_id}`} • ${org.contact_person} • ${org.phone}`,
          badge: org.org_type === "SUB_DEALER" ? "Sub-Dealer" : "Shop",
        };
      }),
    [destinationOrgs, provById]
  );

  const allBarcodesByString = useMemo(() => {
    const map = new Map<string, BarcodeRegistryRow>();
    for (const b of dispatchableBarcodes) map.set(b.barcode_string, b);
    for (const b of manifestBarcodes) map.set(b.barcode_string, b);
    return map;
  }, [dispatchableBarcodes, manifestBarcodes]);

  const allBarcodesById = useMemo(() => {
    const map = new Map<string, BarcodeRegistryRow>();
    for (const b of dispatchableBarcodes) map.set(b.id, b);
    for (const b of manifestBarcodes) map.set(b.id, b);
    return map;
  }, [dispatchableBarcodes, manifestBarcodes]);

  const targetOrg = orgById.get(toOrgId);
  const targetTier: PriceTier = targetOrg?.default_price_tier ?? "WHOLESALE";

  const filteredDispatchableBarcodes = useMemo(() => {
    const q = availableStockSearch.trim().toLowerCase();
    if (!q) return dispatchableBarcodes;
    return dispatchableBarcodes.filter((b) => {
      const prod = b.product_id ? productById.get(b.product_id) : undefined;
      return (
        b.barcode_string.toLowerCase().includes(q) ||
        b.sku_code.toLowerCase().includes(q) ||
        b.batch_id.toLowerCase().includes(q) ||
        (prod?.name ?? "").toLowerCase().includes(q)
      );
    });
  }, [dispatchableBarcodes, availableStockSearch, productById]);

  const priceLookup = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of priceTiers) {
      if (!t.is_active) continue;
      map.set(`${t.product_id}:${t.tier}`, Number(t.unit_price));
    }
    return map;
  }, [priceTiers]);

  function getEstimatedUnitPrice(productId: string | null): number {
    if (!productId) return 0;
    return (
      priceLookup.get(`${productId}:${targetTier}`) ??
      priceLookup.get(`${productId}:WHOLESALE`) ??
      0
    );
  }

  function addBarcodeToStage(code: string) {
    setDispatchError(null);
    const found = dispatchableBarcodes.find((b) => b.barcode_string === code);
    if (!found) {
      setDispatchError(
        `Barcode ${code} is not available in Central Store HQ stock.`
      );
      return;
    }

    if (stagedLines.some((l) => l.barcodeId === found.id)) {
      setDispatchError(`Barcode ${code} is already staged for dispatch.`);
      return;
    }

    let effectiveQty = found.remaining_quantity;
    let estimatedUnit = getEstimatedUnitPrice(found.product_id);

    if (found.barcode_type === "MASTER_CARTON") {
      const children = dispatchableBarcodes.filter(
        (c) => c.parent_pack_barcode_id === found.id
      );
      if (children.length > 0) {
        effectiveQty = children.reduce((s, c) => s + c.remaining_quantity, 0);
        const totalChildVal = children.reduce(
          (s, c) =>
            s + c.remaining_quantity * getEstimatedUnitPrice(c.product_id),
          0
        );
        estimatedUnit = effectiveQty > 0 ? totalChildVal / effectiveQty : 0;
      }
    }

    const prod = found.product_id
      ? productById.get(found.product_id)
      : undefined;

    setStagedLines((prev) => [
      ...prev,
      {
        barcodeId: found.id,
        barcode: found.barcode_string,
        barcodeType: found.barcode_type,
        skuCode: found.sku_code,
        productName: prod?.name ?? found.sku_code,
        productId: found.product_id,
        maxQty: effectiveQty,
        quantity: effectiveQty,
        estimatedUnitPrice: estimatedUnit,
      },
    ]);
  }

  function updateStagedQty(barcodeId: string, nextQty: number) {
    setStagedLines((prev) =>
      prev.map((line) => {
        if (line.barcodeId !== barcodeId) return line;
        const clamped = Math.max(1, Math.min(line.maxQty, nextQty));
        return { ...line, quantity: clamped };
      })
    );
  }

  function removeStagedLine(barcodeId: string) {
    setStagedLines((prev) => prev.filter((l) => l.barcodeId !== barcodeId));
  }

  const stagedTotals = useMemo(() => {
    let units = 0;
    let value = 0;
    for (const line of stagedLines) {
      const unitP =
        line.barcodeType === "MASTER_CARTON"
          ? line.estimatedUnitPrice
          : getEstimatedUnitPrice(line.productId);
      units += line.quantity;
      value += line.quantity * unitP;
    }
    return { units, value };
  }, [stagedLines, targetTier, priceLookup]);

  async function handleDispatchSubmit(e: React.FormEvent) {
    e.preventDefault();
    setDispatchError(null);
    setDispatchSuccess(null);

    if (!hqOrg) {
      setDispatchError("Central Store HQ organization not found.");
      return;
    }
    if (!toOrgId) {
      setDispatchError("Select a destination Shopkeeper or Sub-Dealer.");
      return;
    }
    if (stagedLines.length === 0) {
      setDispatchError("Scan or select at least one barcode.");
      return;
    }

    if (isDispatching) return;

    const dispatchBarcodes = stagedLines.map((l) => ({
      barcode: l.barcode,
      quantity: l.barcodeType === "BATCH_LOT" ? l.quantity : undefined,
    }));
    const payloadSig = JSON.stringify({
      fromOrgId: hqOrg.id,
      toOrgId,
      barcodes: dispatchBarcodes,
      transporterName,
      vehicleNumber,
      driverName,
      driverPhone,
      waybillNumber,
      notes,
    });
    const idemKey =
      dispatchIdemEntry?.sig === payloadSig
        ? dispatchIdemEntry.key
        : typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `disp-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    if (dispatchIdemEntry?.sig !== payloadSig) {
      setDispatchIdemEntry({ sig: payloadSig, key: idemKey });
    }

    setIsDispatching(true);
    try {
      const res = await createDispatchShipmentAction({
        fromOrgId: hqOrg.id,
        toOrgId,
        barcodes: dispatchBarcodes,
        transporterName,
        vehicleNumber,
        driverName,
        driverPhone,
        waybillNumber,
        notes,
        idempotencyKey: idemKey,
      });

      if (!res.ok) {
        setDispatchError(res.error ?? "Dispatch failed.");
        return;
      }

      setDispatchIdemEntry(null);
      setDispatchSuccess(res.message ?? "Dispatched successfully.");
      setStagedLines([]);
      setWaybillNumber("");
      setNotes("");
      setActiveTab("MANIFESTS");
      router.refresh();
    } finally {
      setIsDispatching(false);
    }
  }

  // Manifests & Receiving helpers
  const itemsByManifestId = useMemo(() => {
    const map = new Map<string, DispatchManifestItemRow[]>();
    for (const item of manifestItems) {
      const list = map.get(item.manifest_id) ?? [];
      list.push(item);
      map.set(item.manifest_id, list);
    }
    return map;
  }, [manifestItems]);

  const filteredManifests = useMemo(() => {
    const q = manifestSearch.trim().toLowerCase();
    return manifests.filter((m) => {
      if (manifestStatusFilter !== "ALL" && m.status !== manifestStatusFilter) {
        return false;
      }
      if (!q) return true;
      const toOrg = orgById.get(m.to_org_id);
      return (
        m.manifest_number.toLowerCase().includes(q) ||
        (toOrg?.name ?? "").toLowerCase().includes(q) ||
        (toOrg?.code ?? "").toLowerCase().includes(q) ||
        (m.waybill_number ?? "").toLowerCase().includes(q)
      );
    });
  }, [manifests, manifestSearch, manifestStatusFilter, orgById]);

  function openReceiveModal(manifest: DispatchManifestRow) {
    const items = itemsByManifestId.get(manifest.id) ?? [];
    const rows: ReceiveModalRowState[] = items
      .map((item) => {
        const pending =
          item.dispatched_qty -
          item.received_qty -
          item.damaged_qty -
          item.short_qty;
        const b = allBarcodesById.get(item.barcode_id);
        const prod = productById.get(item.product_id);
        return {
          itemId: item.id,
          barcodeId: item.barcode_id,
          barcodeString: b?.barcode_string ?? item.barcode_id,
          productName: prod?.name ?? "Product",
          skuCode: prod?.sku_code ?? "",
          pendingQty: pending,
          receivedQty: pending,
          damagedQty: 0,
          shortQty: 0,
          discrepancyNotes: "",
          scanned: false,
        };
      })
      .filter((r) => r.pendingQty > 0);

    setReceivingManifest(manifest);
    setReceiveRows(rows);
    setReceiveNotes("");
    setReceiveError(null);
    setReceiveIdemEntry(null);
  }

  function handleReceiveScan(code: string) {
    setReceiveError(null);
    const scannedBarcode = allBarcodesByString.get(code);

    if (scannedBarcode?.barcode_type === "MASTER_CARTON") {
      const manifestItemsForMnf = receivingManifest
        ? (itemsByManifestId.get(receivingManifest.id) ?? [])
        : [];
      const matchingItemIds = new Set(
        manifestItemsForMnf
          .filter((i) => i.pack_barcode_id === scannedBarcode.id)
          .map((i) => i.id)
      );

      if (matchingItemIds.size === 0) {
        setReceiveError(
          `Master Carton ${code} has no pending items on this manifest.`
        );
        return;
      }

      setReceiveRows((prev) =>
        prev.map((r) =>
          matchingItemIds.has(r.itemId)
            ? {
                ...r,
                scanned: true,
                receivedQty: r.pendingQty,
                damagedQty: 0,
                shortQty: 0,
              }
            : r
        )
      );
      return;
    }

    const match = receiveRows.find((r) => r.barcodeString === code);
    if (!match) {
      setReceiveError(`Barcode ${code} is not pending on this manifest.`);
      return;
    }

    setReceiveRows((prev) =>
      prev.map((r) =>
        r.itemId === match.itemId
          ? {
              ...r,
              scanned: true,
              receivedQty: r.pendingQty,
              damagedQty: 0,
              shortQty: 0,
            }
          : r
      )
    );
  }

  function updateReceiveRow(
    itemId: string,
    field: "receivedQty" | "damagedQty" | "shortQty" | "discrepancyNotes",
    value: number | string
  ) {
    setReceiveRows((prev) =>
      prev.map((r) => {
        if (r.itemId !== itemId) return r;
        if (field === "discrepancyNotes") {
          return { ...r, discrepancyNotes: String(value) };
        }
        const safe = Math.max(0, Math.min(r.pendingQty, Number(value) || 0));
        return { ...r, [field]: safe, scanned: true };
      })
    );
  }

  async function handleConfirmReceive(onlyScanned: boolean) {
    if (!receivingManifest) return;
    setReceiveError(null);

    const rowsToSubmit = onlyScanned
      ? receiveRows.filter((r) => r.scanned)
      : receiveRows;

    if (rowsToSubmit.length === 0) {
      setReceiveError("Scan at least one barcode or choose Receive All Pending.");
      return;
    }

    for (const r of rowsToSubmit) {
      if (r.receivedQty + r.damagedQty + r.shortQty > r.pendingQty) {
        setReceiveError(
          `Sum of received + damaged + short exceeds pending qty (${r.pendingQty}) for ${r.barcodeString}.`
        );
        return;
      }
      if (r.receivedQty + r.damagedQty + r.shortQty === 0) {
        setReceiveError(
          `Specify received, damaged, or short quantity for ${r.barcodeString}.`
        );
        return;
      }
    }

    setIsReceiving(true);
    try {
      const payloadItems: ReceiveItemInput[] = rowsToSubmit.map((r) => ({
        barcode: r.barcodeString,
        received_qty: r.receivedQty,
        damaged_qty: r.damagedQty,
        short_qty: r.shortQty,
        discrepancy_notes: r.discrepancyNotes || undefined,
      }));

      const receiveSig = JSON.stringify({
        manifestId: receivingManifest.id,
        items: payloadItems,
        notes: receiveNotes || null,
      });
      const idemKey =
        receiveIdemEntry?.sig === receiveSig
          ? receiveIdemEntry.key
          : typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
            ? crypto.randomUUID()
            : `recv-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      if (receiveIdemEntry?.sig !== receiveSig) {
        setReceiveIdemEntry({ sig: receiveSig, key: idemKey });
      }

      const res = await receiveDispatchShipmentAction({
        manifestId: receivingManifest.id,
        items: payloadItems,
        notes: receiveNotes || null,
        idempotencyKey: idemKey,
      });

      if (!res.ok) {
        setReceiveError(res.error ?? "Failed to record receipt.");
        return;
      }

      setReceiveIdemEntry(null);
      setDispatchSuccess(res.message ?? "Shipment received.");
      setReceivingManifest(null);
      router.refresh();
    } finally {
      setIsReceiving(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="no-print flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-bold tracking-tight text-slate-900">
            <Truck className="h-5 w-5 text-emerald-600" />
            Dispatch Manifests &amp; Shipment Receiving
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Scan Master Cartons or individual barcodes to dispatch across Nepal
            and reconcile receipts.
          </p>
        </div>

        <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1">
          {canDispatch && (
            <button
              type="button"
              onClick={() => setActiveTab("DISPATCH")}
              className={cn(
                "rounded-lg px-4 py-1.5 text-xs font-semibold transition",
                activeTab === "DISPATCH"
                  ? "bg-slate-900 text-white shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              )}
            >
              New Dispatch ({stagedLines.length})
            </button>
          )}
          <button
            type="button"
            onClick={() => setActiveTab("MANIFESTS")}
            className={cn(
              "rounded-lg px-4 py-1.5 text-xs font-semibold transition",
              activeTab === "MANIFESTS"
                ? "bg-slate-900 text-white shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            )}
          >
            Manifests ({manifests.length})
          </button>
        </div>
      </div>

      {dispatchSuccess && (
        <div className="no-print flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            {dispatchSuccess}
          </span>
          <button
            type="button"
            onClick={() => setDispatchSuccess(null)}
            className="text-xs font-semibold text-emerald-700 hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* TAB 1: DISPATCH BUILDER */}
      {canDispatch && activeTab === "DISPATCH" && (
        <div className="no-print grid gap-5 lg:grid-cols-12">
          {/* Left: Scanner & Available HQ Barcodes */}
          <div className="space-y-4 lg:col-span-5">
            <CameraBarcodeScanner
              title="Dispatch Scan (Unit, Lot or Master Carton)"
              placeholder="Scan unit or BOX QR (SRA-BAG-...)"
              onScan={(code) => addBarcodeToStage(code)}
            />

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold uppercase tracking-wide text-slate-700">
                  Available in Central Store HQ (
                  {filteredDispatchableBarcodes.length}
                  {filteredDispatchableBarcodes.length !==
                  dispatchableBarcodes.length
                    ? `/${dispatchableBarcodes.length}`
                    : ""}
                  )
                </p>
                <span className="text-[11px] text-slate-400">Tap to stage</span>
              </div>

              <div className="relative mt-2.5">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={availableStockSearch}
                  onChange={(e) => setAvailableStockSearch(e.target.value)}
                  placeholder="Filter stock by SKU, product, batch or barcode..."
                  className="w-full rounded-lg border border-slate-300 py-1.5 pl-9 pr-3 text-xs outline-none focus:border-slate-900"
                />
              </div>

              <div className="mt-2.5 max-h-80 space-y-1.5 overflow-y-auto pr-1">
                {filteredDispatchableBarcodes.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-500">
                    {dispatchableBarcodes.length === 0
                      ? "No IN_SHOWROOM barcodes available. Mint stock in /barcodes first."
                      : "No Store HQ barcodes match your filter."}
                  </p>
                ) : (
                  filteredDispatchableBarcodes.map((b) => {
                    const already = stagedLines.some(
                      (l) => l.barcodeId === b.id
                    );
                    const prod = b.product_id
                      ? productById.get(b.product_id)
                      : undefined;
                    return (
                      <button
                        key={b.id}
                        type="button"
                        disabled={already}
                        onClick={() => addBarcodeToStage(b.barcode_string)}
                        className={cn(
                          "flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left text-xs transition",
                          already
                            ? "border-emerald-200 bg-emerald-50 text-emerald-800 opacity-70"
                            : "border-slate-200 bg-white hover:border-slate-900 hover:bg-slate-50"
                        )}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            {b.barcode_type === "MASTER_CARTON" && (
                              <Box className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                            )}
                            <span className="truncate font-mono font-bold text-slate-900">
                              {b.barcode_string}
                            </span>
                          </div>
                          <p className="truncate text-[11px] text-slate-500">
                            {prod?.name ?? b.sku_code} • {b.barcode_type}
                          </p>
                        </div>
                        <span className="ml-2 shrink-0 rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
                          Qty {b.remaining_quantity}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          {/* Right: Manifest Details & Staged Items */}
          <form
            onSubmit={handleDispatchSubmit}
            className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-7"
          >
            <h2 className="text-base font-bold text-slate-900">
              Manifest Header &amp; Consignment Valuation
            </h2>

            {dispatchError && (
              <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{dispatchError}</span>
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                Destination Shopkeeper / Sub-Dealer
              </label>
              <OrgCombobox
                options={destinationOrgOptions}
                value={toOrgId}
                onChange={setToOrgId}
                placeholder="Search destination shop by name, code, or province..."
              />
              {targetOrg &&
                (() => {
                  const shopFin = financialSnapshots.filter(
                    (f) => f.shop_org_id === targetOrg.id
                  );
                  const pendingDue = shopFin.reduce(
                    (s, f) => s + Number(f.pending_receivables ?? 0),
                    0
                  );
                  const unsoldVal = shopFin.reduce(
                    (s, f) => s + Number(f.unsold_inventory_value ?? 0),
                    0
                  );
                  const creditLimit = Number(targetOrg.credit_limit ?? 0);
                  const projectedExposure =
                    pendingDue + unsoldVal + stagedTotals.value;
                  const pct =
                    creditLimit > 0
                      ? Math.min(
                          100,
                          Math.round((projectedExposure / creditLimit) * 100)
                        )
                      : 0;
                  const overLimit =
                    creditLimit > 0 && projectedExposure > creditLimit;

                  return (
                    <div
                      className={cn(
                        "mt-2 rounded-xl border p-3 text-xs",
                        overLimit
                          ? "border-red-300 bg-red-50 text-red-900"
                          : "border-slate-200 bg-slate-50 text-slate-700"
                      )}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span>
                          Mode:{" "}
                          <strong>
                            {SETTLEMENT_MODE_LABELS[targetOrg.settlement_mode]}
                          </strong>{" "}
                          • Tier:{" "}
                          <strong>{targetOrg.default_price_tier}</strong>
                        </span>
                        <span className="font-semibold tabular-nums">
                          Credit Limit:{" "}
                          {formatNPR(creditLimit, { showDecimals: false })}
                        </span>
                      </div>

                      <div className="mt-2 grid grid-cols-3 gap-2 text-[11px] tabular-nums">
                        <div>
                          <span className="text-slate-500">Pending Due:</span>{" "}
                          <strong>
                            {formatNPR(pendingDue, { showDecimals: false })}
                          </strong>
                        </div>
                        <div>
                          <span className="text-slate-500">
                            Unsold Exposure:
                          </span>{" "}
                          <strong>
                            {formatNPR(unsoldVal, { showDecimals: false })}
                          </strong>
                        </div>
                        <div>
                          <span className="text-slate-500">
                            Projected Total:
                          </span>{" "}
                          <strong>
                            {formatNPR(projectedExposure, {
                              showDecimals: false,
                            })}
                          </strong>
                        </div>
                      </div>

                      {creditLimit > 0 && (
                        <div className="mt-2">
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                            <div
                              className={cn(
                                "h-full rounded-full transition-all",
                                overLimit
                                  ? "bg-red-600"
                                  : pct > 80
                                    ? "bg-amber-500"
                                    : "bg-emerald-600"
                              )}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          {overLimit && (
                            <p className="mt-1.5 flex items-center gap-1 text-[11px] font-bold text-red-700">
                              <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                              Credit Limit Exceeded by{" "}
                              {formatNPR(projectedExposure - creditLimit, {
                                showDecimals: false,
                              })}
                              . Collect settlement or raise credit limit before
                              dispatching.
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <input
                type="text"
                value={transporterName}
                onChange={(e) => setTransporterName(e.target.value)}
                placeholder="Transporter / Cargo Name"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
              />
              <input
                type="text"
                value={vehicleNumber}
                onChange={(e) => setVehicleNumber(e.target.value)}
                placeholder="Vehicle No. (e.g. Ba 2 Kha 4412)"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
              />
              <input
                type="text"
                value={driverName}
                onChange={(e) => setDriverName(e.target.value)}
                placeholder="Driver Name"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
              />
              <input
                type="text"
                value={driverPhone}
                onChange={(e) => setDriverPhone(e.target.value)}
                placeholder="Driver Phone (+977-98...)"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
              />
              <input
                type="text"
                value={waybillNumber}
                onChange={(e) => setWaybillNumber(e.target.value)}
                placeholder="Bilty / Waybill Number"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
              />
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Dispatch Notes (Optional)"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
              />
            </div>

            {/* Staged Barcodes */}
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-bold uppercase text-slate-700">
                  Staged Barcodes ({stagedLines.length})
                </span>
                <span className="text-xs font-bold tabular-nums text-slate-900">
                  {stagedTotals.units} units • Est.{" "}
                  {formatNPR(stagedTotals.value)}
                </span>
              </div>

              {stagedLines.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500">
                  Scan or select items from the left panel to stage shipment.
                </p>
              ) : (
                <div className="max-h-64 space-y-2 overflow-y-auto">
                  {stagedLines.map((line) => {
                    const unitP =
                      line.barcodeType === "MASTER_CARTON"
                        ? line.estimatedUnitPrice
                        : getEstimatedUnitPrice(line.productId);
                    return (
                      <div
                        key={line.barcodeId}
                        className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-mono font-bold text-slate-900">
                            {line.barcode}
                          </p>
                          <p className="truncate text-[11px] text-slate-500">
                            {line.productName} • {line.barcodeType}
                          </p>
                        </div>

                        <div className="flex items-center gap-2">
                          {line.barcodeType === "BATCH_LOT" ? (
                            <input
                              type="number"
                              min={1}
                              max={line.maxQty}
                              value={line.quantity}
                              onChange={(e) =>
                                updateStagedQty(
                                  line.barcodeId,
                                  Number(e.target.value)
                                )
                              }
                              className="w-16 rounded border border-slate-300 px-2 py-1 text-right font-mono text-xs tabular-nums"
                            />
                          ) : (
                            <span className="font-mono font-semibold text-slate-700">
                              ×{line.quantity}
                            </span>
                          )}
                          <span className="w-24 text-right font-semibold tabular-nums text-slate-900">
                            {formatNPR(line.quantity * unitP, {
                              showDecimals: false,
                            })}
                          </span>
                          <button
                            type="button"
                            onClick={() => removeStagedLine(line.barcodeId)}
                            className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={isDispatching || stagedLines.length === 0 || !toOrgId}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-60"
            >
              <Send className="h-4 w-4 text-emerald-400" />
              {isDispatching
                ? "Executing Atomic Dispatch RPC..."
                : `Confirm & Dispatch Shipment (${stagedTotals.units} units)`}
            </button>
          </form>
        </div>
      )}

      {/* TAB 2: MANIFEST TRACKER & RECEIVING */}
      {activeTab === "MANIFESTS" && (
        <div className="no-print space-y-4">
          <div className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm md:grid-cols-3">
            <div className="relative md:col-span-2">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={manifestSearch}
                onChange={(e) => setManifestSearch(e.target.value)}
                placeholder="Search manifest number, shop code, waybill..."
                className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm outline-none focus:border-slate-900"
              />
            </div>

            <select
              value={manifestStatusFilter}
              onChange={(e) => setManifestStatusFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-900"
            >
              <option value="ALL">All Manifest Statuses</option>
              <option value="IN_TRANSIT">IN_TRANSIT</option>
              <option value="PARTIALLY_RECEIVED">PARTIALLY_RECEIVED</option>
              <option value="RECEIVED">RECEIVED</option>
              <option value="DISPUTED">DISPUTED</option>
            </select>
          </div>

          {filteredManifests.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
              No dispatch manifests match your filters.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredManifests.map((m) => {
                const toOrg = orgById.get(m.to_org_id);
                const prov = provById.get(m.target_province_id);
                const items = itemsByManifestId.get(m.id) ?? [];
                const hasPending = items.some(
                  (i) =>
                    i.dispatched_qty -
                      i.received_qty -
                      i.damaged_qty -
                      i.short_qty >
                    0
                );

                return (
                  <div
                    key={m.id}
                    className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-bold text-slate-900">
                            {m.manifest_number}
                          </span>
                          <span
                            className={cn(
                              "rounded-full px-2.5 py-0.5 text-[11px] font-semibold",
                              m.status === "RECEIVED"
                                ? "bg-emerald-50 text-emerald-700"
                                : m.status === "DISPUTED"
                                  ? "bg-red-50 text-red-700"
                                  : "bg-sky-50 text-sky-700"
                            )}
                          >
                            {m.status}
                          </span>
                          <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                            {prov?.code ?? `P${m.target_province_id}`} •{" "}
                            {m.settlement_mode}
                          </span>
                        </div>
                        <p className="mt-1 text-sm font-medium text-slate-700">
                          Destination: {toOrg?.name ?? m.to_org_id} (
                          {toOrg?.code ?? ""})
                        </p>
                        <p className="text-xs text-slate-500">
                          {m.transporter_name
                            ? `${m.transporter_name} • `
                            : ""}
                          {m.vehicle_number ? `Veh ${m.vehicle_number} • ` : ""}
                          {m.waybill_number ? `Waybill ${m.waybill_number}` : ""}
                        </p>
                      </div>

                      <div className="flex items-center gap-4">
                        <div className="text-right">
                          <p className="text-xs text-slate-500">
                            {m.total_items_count} units dispatched
                          </p>
                          <p className="text-base font-bold tabular-nums text-slate-900">
                            {formatNPR(m.total_dispatched_value)}
                          </p>
                          {Number(m.total_damaged_value) > 0 && (
                            <p className="text-[11px] font-semibold text-red-600">
                              Damaged/Short: {formatNPR(m.total_damaged_value)}
                            </p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setChallanManifest(m)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                          >
                            <FileText className="h-3.5 w-3.5" />
                            Challan
                          </button>
                          {hasPending && (
                            <button
                              type="button"
                              onClick={() => openReceiveModal(m)}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-emerald-700"
                            >
                              <PackageCheck className="h-4 w-4" />
                              Receive / Inspect
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {items.length > 0 && (
                      <div className="mt-4 overflow-x-auto border-t border-slate-100 pt-3">
                        <table className="w-full text-left text-xs">
                          <thead className="text-[11px] font-semibold uppercase text-slate-400">
                            <tr>
                              <th className="py-1.5">Barcode</th>
                              <th className="py-1.5">Product</th>
                              <th className="py-1.5 text-right">Dispatched</th>
                              <th className="py-1.5 text-right">Received</th>
                              <th className="py-1.5 text-right">Dmg / Short</th>
                              <th className="py-1.5 text-right">Line Value</th>
                              <th className="py-1.5 text-right">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {items.map((item) => {
                              const b = allBarcodesById.get(item.barcode_id);
                              const prod = productById.get(item.product_id);
                              return (
                                <tr key={item.id}>
                                  <td className="py-1.5 font-mono font-semibold text-slate-800">
                                    {b?.barcode_string ?? item.barcode_id}
                                  </td>
                                  <td className="py-1.5 text-slate-700">
                                    {prod?.name ?? item.product_id}
                                  </td>
                                  <td className="py-1.5 text-right tabular-nums">
                                    {item.dispatched_qty}
                                  </td>
                                  <td className="py-1.5 text-right font-semibold tabular-nums text-emerald-700">
                                    {item.received_qty}
                                  </td>
                                  <td className="py-1.5 text-right tabular-nums text-red-600">
                                    {item.damaged_qty + item.short_qty}
                                  </td>
                                  <td className="py-1.5 text-right tabular-nums">
                                    {formatNPR(item.line_total_value)}
                                  </td>
                                  <td className="py-1.5 text-right font-medium text-slate-600">
                                    {item.status}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* RECEIVE SHIPMENT & DISCREPANCY MODAL */}
      {receivingManifest && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4">
          <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Receive Manifest {receivingManifest.manifest_number}
                </h2>
                <p className="text-xs text-slate-500">
                  Scan unit barcodes or Master Carton QR to verify, or report
                  damaged/short quantities.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReceivingManifest(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <CameraBarcodeScanner
              title="Receiving Check-In Scanner"
              placeholder="Scan incoming barcode or BOX QR..."
              onScan={(code) => handleReceiveScan(code)}
              className="mb-4"
            />

            {receiveError && (
              <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
                {receiveError}
              </div>
            )}

            <div className="max-h-72 space-y-2 overflow-y-auto">
              {receiveRows.map((row) => (
                <div
                  key={row.itemId}
                  className={cn(
                    "rounded-xl border p-3 text-xs",
                    row.scanned
                      ? "border-emerald-300 bg-emerald-50/40"
                      : "border-slate-200 bg-white"
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-mono font-bold text-slate-900">
                        {row.barcodeString}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {row.productName} • Pending Qty: {row.pendingQty}
                      </p>
                    </div>
                    {row.scanned && (
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                        VERIFIED / EDITED
                      </span>
                    )}
                  </div>

                  <div className="mt-2.5 grid gap-2 sm:grid-cols-4">
                    <div>
                      <label className="block text-[10px] font-semibold uppercase text-slate-500">
                        Good Received
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={row.pendingQty}
                        value={row.receivedQty}
                        onChange={(e) =>
                          updateReceiveRow(
                            row.itemId,
                            "receivedQty",
                            Number(e.target.value)
                          )
                        }
                        className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1 text-xs tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold uppercase text-red-600">
                        Damaged
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={row.pendingQty}
                        value={row.damagedQty}
                        onChange={(e) =>
                          updateReceiveRow(
                            row.itemId,
                            "damagedQty",
                            Number(e.target.value)
                          )
                        }
                        className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1 text-xs tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold uppercase text-amber-700">
                        Short
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={row.pendingQty}
                        value={row.shortQty}
                        onChange={(e) =>
                          updateReceiveRow(
                            row.itemId,
                            "shortQty",
                            Number(e.target.value)
                          )
                        }
                        className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1 text-xs tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold uppercase text-slate-500">
                        Discrepancy Note
                      </label>
                      <input
                        type="text"
                        value={row.discrepancyNotes}
                        onChange={(e) =>
                          updateReceiveRow(
                            row.itemId,
                            "discrepancyNotes",
                            e.target.value
                          )
                        }
                        placeholder="Optional note"
                        className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1 text-xs"
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-4">
              <input
                type="text"
                value={receiveNotes}
                onChange={(e) => setReceiveNotes(e.target.value)}
                placeholder="Overall receiving remarks (Optional)"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
              />
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={() => setReceivingManifest(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isReceiving}
                onClick={() => void handleConfirmReceive(true)}
                className="rounded-lg border border-emerald-600 px-4 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 disabled:opacity-60"
              >
                Confirm Scanned Only
              </button>
              <button
                type="button"
                disabled={isReceiving}
                onClick={() => void handleConfirmReceive(false)}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                {isReceiving ? "Posting Ledger..." : "Confirm All Pending Items"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PRINTABLE NEPAL DISPATCH CHALLAN / GATE PASS MODAL */}
      {challanManifest &&
        (() => {
          const destOrg = orgById.get(challanManifest.to_org_id);
          const origOrg = orgById.get(challanManifest.from_org_id) ?? hqOrg;
          const prov = provById.get(challanManifest.target_province_id);
          const cItems = itemsByManifestId.get(challanManifest.id) ?? [];

          return (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 print:static print:bg-white print:p-0">
              <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-8 shadow-2xl print:max-h-none print:max-w-none print:border-none print:p-2 print:shadow-none">
                <div className="no-print mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
                  <span className="text-xs font-bold uppercase tracking-wide text-slate-600">
                    Official Dispatch Challan / Gate Pass Preview
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      Print Challan / Gate Pass
                    </button>
                    <button
                      type="button"
                      onClick={() => setChallanManifest(null)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
                    >
                      <X className="h-5 w-5" />
                    </button>
                  </div>
                </div>

                <div className="space-y-5 text-xs text-slate-900">
                  <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-slate-900 pb-4">
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-widest text-slate-600">
                        DISPATCH CHALLAN &amp; GATE PASS (ढुवानी चलान)
                      </p>
                      <h2 className="mt-1 text-xl font-bold text-slate-900">
                        {origOrg?.name ?? "Central Store HQ (Bagmati)"}
                      </h2>
                      <p className="text-slate-600">
                        {origOrg?.address_detail ??
                          "Kathmandu, Bagmati Province"}{" "}
                        • Phone: {origOrg?.phone ?? "—"} • PAN/VAT:{" "}
                        {origOrg?.pan_vat_number ?? "—"}
                      </p>
                    </div>

                    <div className="text-right">
                      <p className="font-mono text-base font-bold text-slate-900">
                        {challanManifest.manifest_number}
                      </p>
                      <p className="text-slate-600">
                        Date:{" "}
                        <strong>
                          {toBikramSambat(
                            challanManifest.dispatched_at ??
                              challanManifest.created_at
                          )}{" "}
                          BS
                        </strong>
                      </p>
                      <p className="text-slate-600">
                        {getCurrentNepalFiscalYear(
                          challanManifest.dispatched_at ??
                            challanManifest.created_at
                        )}{" "}
                        • Status: <strong>{challanManifest.status}</strong>
                      </p>
                    </div>
                  </div>

                  <div className="grid gap-4 rounded-xl border border-slate-300 p-4 sm:grid-cols-2">
                    <div className="space-y-1">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        Consignee / Destination Shop
                      </p>
                      <p className="text-sm font-bold text-slate-900">
                        {destOrg?.name ?? challanManifest.to_org_id} (
                        {destOrg?.code})
                      </p>
                      <p className="text-slate-700">
                        {prov?.name_en ??
                          `Province ${challanManifest.target_province_id}`}{" "}
                        • {destOrg?.address_detail ?? "—"}
                      </p>
                      <p className="text-slate-700">
                        Contact: {destOrg?.contact_person} ({destOrg?.phone}) •
                        PAN/VAT: {destOrg?.pan_vat_number ?? "N/A"}
                      </p>
                      <p className="text-slate-700">
                        Settlement Model:{" "}
                        <strong>
                          {
                            SETTLEMENT_MODE_LABELS[
                              challanManifest.settlement_mode
                            ]
                          }
                        </strong>
                      </p>
                    </div>

                    <div className="space-y-1 sm:border-l sm:border-slate-200 sm:pl-4">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        Transport &amp; Logistics Details
                      </p>
                      <p>
                        Transporter:{" "}
                        <strong>
                          {challanManifest.transporter_name || "Self / Direct"}
                        </strong>
                      </p>
                      <p>
                        Vehicle No.:{" "}
                        <strong className="font-mono">
                          {challanManifest.vehicle_number || "—"}
                        </strong>
                      </p>
                      <p>
                        Driver:{" "}
                        <strong>{challanManifest.driver_name || "—"}</strong>{" "}
                        {challanManifest.driver_phone
                          ? `(${challanManifest.driver_phone})`
                          : ""}
                      </p>
                      <p>
                        Bilty / Waybill No.:{" "}
                        <strong className="font-mono">
                          {challanManifest.waybill_number || "—"}
                        </strong>
                      </p>
                    </div>
                  </div>

                  <table className="w-full border-collapse border border-slate-300 text-left text-xs">
                    <thead className="bg-slate-100 text-[11px] font-bold uppercase">
                      <tr>
                        <th className="border border-slate-300 px-2.5 py-2">
                          #
                        </th>
                        <th className="border border-slate-300 px-2.5 py-2">
                          Barcode / Serial
                        </th>
                        <th className="border border-slate-300 px-2.5 py-2">
                          Product &amp; SKU
                        </th>
                        <th className="border border-slate-300 px-2.5 py-2 text-right">
                          Disp Qty
                        </th>
                        <th className="border border-slate-300 px-2.5 py-2 text-right">
                          Rate (NPR)
                        </th>
                        <th className="border border-slate-300 px-2.5 py-2 text-right">
                          Line Total (NPR)
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {cItems.map((item, idx) => {
                        const b = allBarcodesById.get(item.barcode_id);
                        const prod = productById.get(item.product_id);
                        return (
                          <tr key={item.id}>
                            <td className="border border-slate-300 px-2.5 py-1.5 tabular-nums">
                              {idx + 1}
                            </td>
                            <td className="border border-slate-300 px-2.5 py-1.5 font-mono text-[11px] font-semibold">
                              {b?.barcode_string ?? item.barcode_id}
                            </td>
                            <td className="border border-slate-300 px-2.5 py-1.5">
                              {prod?.name ?? item.product_id}{" "}
                              <span className="font-mono text-[10px] text-slate-500">
                                ({prod?.sku_code ?? ""})
                              </span>
                            </td>
                            <td className="border border-slate-300 px-2.5 py-1.5 text-right font-semibold tabular-nums">
                              {item.dispatched_qty}
                            </td>
                            <td className="border border-slate-300 px-2.5 py-1.5 text-right tabular-nums">
                              {formatNPR(item.unit_price)}
                            </td>
                            <td className="border border-slate-300 px-2.5 py-1.5 text-right font-semibold tabular-nums">
                              {formatNPR(item.line_total_value)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="bg-slate-50 font-bold">
                        <td
                          colSpan={3}
                          className="border border-slate-300 px-2.5 py-2 text-right"
                        >
                          TOTAL DISPATCH CONSIGNMENT
                        </td>
                        <td className="border border-slate-300 px-2.5 py-2 text-right tabular-nums">
                          {challanManifest.total_items_count}
                        </td>
                        <td className="border border-slate-300 px-2.5 py-2" />
                        <td className="border border-slate-300 px-2.5 py-2 text-right tabular-nums">
                          {formatNPR(challanManifest.total_dispatched_value)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>

                  {challanManifest.notes && (
                    <p className="rounded border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                      <strong>Remarks:</strong> {challanManifest.notes}
                    </p>
                  )}

                  <div className="grid grid-cols-3 gap-6 pt-10 text-center text-[11px]">
                    <div className="border-t border-slate-400 pt-2">
                      <p className="font-bold">Dispatched By</p>
                      <p className="text-slate-500">Central Store HQ Stamp</p>
                    </div>
                    <div className="border-t border-slate-400 pt-2">
                      <p className="font-bold">Carrier / Driver</p>
                      <p className="text-slate-500">
                        {challanManifest.driver_name || "Driver Signature"}
                      </p>
                    </div>
                    <div className="border-t border-slate-400 pt-2">
                      <p className="font-bold">Received By</p>
                      <p className="text-slate-500">
                        {destOrg?.name ?? "Shopkeeper Stamp & Sign"}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          );
        })()}
    </div>
  );
}
