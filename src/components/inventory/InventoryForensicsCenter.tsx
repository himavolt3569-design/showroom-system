"use client";

import { useActionState, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  ClipboardList,
  Download,
  History,
  Printer,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Truck,
} from "lucide-react";
import {
  processInventoryReturnAction,
  verifyBarcodeForensicsAction,
  type BarcodeForensicsResult,
  type ReturnActionResult,
} from "@/app/actions/inventory";
import { CameraBarcodeScanner } from "@/components/scanner/CameraBarcodeScanner";
import { formatNPR, toBikramSambat } from "@/lib/nepal";
import { cn } from "@/lib/utils";
import type {
  BarcodeRegistryRow,
  InventoryLedgerEventRow,
  OrganizationRow,
  ProductRow,
  ShopInventorySnapshotRow,
  UserRole,
} from "@/types/database";

interface InventoryForensicsCenterProps {
  currentRole: UserRole;
  organizations: OrganizationRow[];
  products: ProductRow[];
  recentBarcodes: BarcodeRegistryRow[];
  ledgerEvents: InventoryLedgerEventRow[];
  snapshots: ShopInventorySnapshotRow[];
}

const initialReturnState: ReturnActionResult = { ok: false };

export function InventoryForensicsCenter({
  currentRole,
  organizations,
  products,
  recentBarcodes,
  ledgerEvents,
  snapshots,
}: InventoryForensicsCenterProps) {
  const router = useRouter();
  const canProcessRma = [
    "SUPER_ADMIN",
    "SHOWROOM_ADMIN",
    "DISPATCH_OFFICER",
    "PROVINCE_MANAGER",
    "SHOPKEEPER",
  ].includes(currentRole);

  const [activeTab, setActiveTab] = useState<"FORENSICS" | "RMA" | "LEDGER">(
    "FORENSICS"
  );

  // Forensics State
  const [inspectInput, setInspectInput] = useState("");
  const [inspectLoading, setInspectLoading] = useState(false);
  const [forensics, setForensics] = useState<BarcodeForensicsResult | null>(
    null
  );

  // RMA Form State
  const [rmaBarcode, setRmaBarcode] = useState("");
  const [rmaState, rmaFormAction, isSubmittingRma] = useActionState(
    processInventoryReturnAction,
    initialReturnState
  );

  // Ledger Filter State
  const [ledgerOrgFilter, setLedgerOrgFilter] = useState("ALL");
  const [ledgerEventFilter, setLedgerEventFilter] = useState("ALL");
  const [ledgerSearch, setLedgerSearch] = useState("");

  useEffect(() => {
    if (rmaState.ok) {
      router.refresh();
    }
  }, [rmaState, router]);

  const orgById = useMemo(
    () => new Map(organizations.map((o) => [o.id, o])),
    [organizations]
  );
  const prodById = useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products]
  );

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
  }, [ledgerEvents, ledgerOrgFilter, ledgerEventFilter, ledgerSearch, orgById, prodById]);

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
      <div className="no-print flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
            <ShieldCheck className="h-5 w-5 text-emerald-600" />
            Inventory Forensics, Chain-of-Custody &amp; RMA Returns
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Verify cryptographic HMAC-SHA256 barcode authenticity, trace full
            item custody history, and process RMA returns or damage quarantine.
          </p>
        </div>

        <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1">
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
            Forensic Inspector
          </button>
          {canProcessRma && (
            <button
              type="button"
              onClick={() => setActiveTab("RMA")}
              className={cn(
                "rounded-lg px-3.5 py-1.5 text-xs font-semibold transition",
                activeTab === "RMA"
                  ? "bg-slate-900 text-white"
                  : "text-slate-600 hover:text-slate-900"
              )}
            >
              RMA &amp; Quarantine
            </button>
          )}
          <button
            type="button"
            onClick={() => setActiveTab("LEDGER")}
            className={cn(
              "rounded-lg px-3.5 py-1.5 text-xs font-semibold transition",
              activeTab === "LEDGER"
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:text-slate-900"
            )}
          >
            Ledger &amp; Snapshots ({ledgerEvents.length})
          </button>
        </div>
      </div>

      {/* TAB 1: BARCODE FORENSIC CHAIN-OF-CUSTODY */}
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
                {/* Authenticity Banner */}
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

                {/* Metadata Grid */}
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

                {/* Linked Manifests & Sales */}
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

                {/* Immutable Ledger Timeline */}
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
                            {ev.event_type} ({ev.quantity_delta > 0 ? `+${ev.quantity_delta}` : ev.quantity_delta})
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

      {/* TAB 2: RMA RETURNS & DAMAGE QUARANTINE */}
      {canProcessRma && activeTab === "RMA" && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <CameraBarcodeScanner
              title="Scan Barcode for Return or Quarantine"
              placeholder="Scan unit or lot barcode..."
              onScan={(code) => setRmaBarcode(code)}
            />
          </div>

          <form
            action={rmaFormAction}
            className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-7"
          >
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <RotateCcw className="h-4 w-4 text-emerald-600" />
              Process RMA Return / Damage Quarantine
            </h2>
            <p className="text-xs text-slate-500">
              Automatically updates barcode lifecycle, appends immutable inventory
              events, and posts a RETURN_CREDIT_NOTE to the financial ledger.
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
                    Shopkeeper Return → Central Showroom
                  </option>
                  <option value="RETURN_FROM_CUSTOMER">
                    Customer Return → Shopkeeper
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

      {/* TAB 3: IMMUTABLE INVENTORY LEDGER & MULTI-SHOP STOCK SNAPSHOTS */}
      {activeTab === "LEDGER" && (
        <div className="space-y-6">
          <div className="hidden border-b-2 border-slate-900 pb-3 print:block">
            <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
              Central Showroom HQ • Inventory Valuation &amp; Custody Ledger Report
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

          {/* Stock Matrix */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm print:border-slate-300 print:shadow-none">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-6 py-4">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Live Shop Inventory Snapshots ({filteredSnapshots.length}
                  {filteredSnapshots.length !== snapshots.length
                    ? ` of ${snapshots.length}`
                    : ""}
                  )
                </h2>
                <p className="text-[11px] text-slate-500">
                  Synced with organization &amp; SKU filters below.
                </p>
              </div>
              <button
                type="button"
                onClick={exportStockSnapshotsCsv}
                className="no-print inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" />
                Export Stock Snapshots CSV
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
                  <tr>
                    <th className="px-5 py-2.5">Organization</th>
                    <th className="px-3 py-2.5">Product</th>
                    <th className="px-3 py-2.5 text-right">Available</th>
                    <th className="px-3 py-2.5 text-right">In Transit</th>
                    <th className="px-3 py-2.5 text-right">Sold</th>
                    <th className="px-3 py-2.5 text-right">Damaged / Ret</th>
                    <th className="px-5 py-2.5 text-right">Stock Value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredSnapshots.length === 0 ? (
                    <tr>
                      <td
                        colSpan={7}
                        className="px-5 py-8 text-center text-slate-500"
                      >
                        No inventory snapshots match the selected filters.
                      </td>
                    </tr>
                  ) : (
                    filteredSnapshots.map((s) => {
                      const org = orgById.get(s.org_id);
                      const prod = prodById.get(s.product_id);
                      return (
                        <tr key={s.id} className="hover:bg-slate-50/70">
                          <td className="px-5 py-2.5 font-semibold text-slate-900">
                            {org?.name ?? s.org_id}
                          </td>
                          <td className="px-3 py-2.5 text-slate-700">
                            {prod ? `[${prod.sku_code}] ${prod.name}` : s.product_id}
                          </td>
                          <td className="px-3 py-2.5 text-right font-bold tabular-nums text-emerald-700">
                            {s.available_qty}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-sky-700">
                            {s.in_transit_qty}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums">
                            {s.sold_qty}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-slate-500">
                            {s.damaged_qty} / {s.returned_qty}
                          </td>
                          <td className="px-5 py-2.5 text-right font-semibold tabular-nums text-slate-900">
                            {formatNPR(s.stock_valuation_npr)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Immutable Event Stream */}
          <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm print:border-slate-300 print:shadow-none">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Immutable Inventory Event Stream ({filteredLedger.length})
                </h2>
                <p className="text-[11px] text-slate-500">
                  Append-only movement audit across dispatches, POS sales, and RMAs.
                </p>
              </div>
              <div className="no-print flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={exportLedgerEventsCsv}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export Ledger Events CSV
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Print Inventory Report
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
              <select
                value={ledgerOrgFilter}
                onChange={(e) => setLedgerOrgFilter(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs outline-none focus:border-slate-900"
              >
                <option value="ALL">All Organizations</option>
                {organizations.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.code} — {o.name}
                  </option>
                ))}
              </select>
              <select
                value={ledgerEventFilter}
                onChange={(e) => setLedgerEventFilter(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs outline-none focus:border-slate-900"
              >
                <option value="ALL">All Event Types</option>
                <option value="INITIAL_STOCK">INITIAL_STOCK</option>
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
                        <td className="py-2 pr-3 whitespace-nowrap text-slate-500">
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
    </div>
  );
}
