"use client";

import { useActionState, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Edit3,
  Package,
  Plus,
  Power,
  QrCode,
  Search,
  X,
} from "lucide-react";
import {
  createProductWithTiersAction,
  toggleProductStatusAction,
  updateProductWithTiersAction,
  type CatalogActionResult,
} from "@/app/actions/catalog";
import { formatNPR } from "@/lib/nepal";
import { cn } from "@/lib/utils";
import type {
  ProductPriceTierRow,
  ProductRow,
  UserRole,
} from "@/types/database";

export interface CatalogProductStockSummary {
  hqAvailable: number;
  networkAvailable: number;
  inTransit: number;
}

interface CatalogManagerProps {
  currentRole: UserRole;
  products: ProductRow[];
  priceTiers: ProductPriceTierRow[];
  stockByProductId: Record<string, CatalogProductStockSummary>;
}

const initialResult: CatalogActionResult = { ok: false };

export function CatalogManager({
  currentRole,
  products,
  priceTiers,
  stockByProductId,
}: CatalogManagerProps) {
  const router = useRouter();
  const canMutate =
    currentRole === "SUPER_ADMIN" || currentRole === "SHOWROOM_ADMIN";
  const canMintBarcodes =
    currentRole === "SUPER_ADMIN" ||
    currentRole === "SHOWROOM_ADMIN" ||
    currentRole === "DISPATCH_OFFICER";

  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [trackingFilter, setTrackingFilter] = useState("ALL");

  const [modalOpen, setModalOpen] = useState(false);
  const [modalSeq, setModalSeq] = useState(0);
  const [editingProduct, setEditingProduct] = useState<ProductRow | null>(null);
  const [draftName, setDraftName] = useState("");
  const [draftCategory, setDraftCategory] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);

  const [createState, createFormAction, isCreating] = useActionState(
    createProductWithTiersAction,
    initialResult
  );
  const [updateState, updateFormAction, isUpdating] = useActionState(
    updateProductWithTiersAction,
    initialResult
  );

  const activeMutationState = editingProduct ? updateState : createState;
  const isSaving = editingProduct ? isUpdating : isCreating;

  useEffect(() => {
    if (activeMutationState.ok) {
      setModalOpen(false);
      setEditingProduct(null);
      setFeedback(activeMutationState.message ?? "Saved SKU successfully.");
      router.refresh();
    }
  }, [activeMutationState, router]);

  const categories = useMemo(() => {
    const unique = new Set(products.map((p) => p.category));
    return Array.from(unique).sort();
  }, [products]);

  const tierMap = useMemo(() => {
    const map = new Map<
      string,
      {
        RETAIL?: ProductPriceTierRow;
        WHOLESALE?: ProductPriceTierRow;
        SUB_DEALER?: ProductPriceTierRow;
      }
    >();
    for (const row of priceTiers) {
      if (!row.is_active) continue;
      const entry = map.get(row.product_id) ?? {};
      entry[row.tier] = row;
      map.set(row.product_id, entry);
    }
    return map;
  }, [priceTiers]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (categoryFilter !== "ALL" && p.category !== categoryFilter) {
        return false;
      }
      if (trackingFilter !== "ALL" && p.tracking_mode !== trackingFilter) {
        return false;
      }
      if (!q) return true;
      return (
        p.sku_code.toLowerCase().includes(q) ||
        p.name.toLowerCase().includes(q) ||
        (p.brand ?? "").toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [products, search, categoryFilter, trackingFilter]);

  function openCreate() {
    setEditingProduct(null);
    setDraftName("");
    setDraftCategory("");
    setModalSeq((s) => s + 1);
    setModalOpen(true);
  }

  function openEdit(p: ProductRow) {
    setEditingProduct(p);
    setDraftName(p.name);
    setDraftCategory(p.category);
    setModalSeq((s) => s + 1);
    setModalOpen(true);
  }

  const autoSkuPreview = useMemo(() => {
    if (editingProduct) return editingProduct.sku_code;
    const cat = draftCategory
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "")
      .slice(0, 3)
      .padEnd(3, "X");
    const nam = draftName
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "")
      .slice(0, 3)
      .padEnd(3, "X");
    return `${cat}${nam}${String(products.length + 1).padStart(3, "0")}`;
  }, [editingProduct, draftCategory, draftName, products.length]);

  async function handleToggleStatus(p: ProductRow) {
    const res = await toggleProductStatusAction(p.id, !p.is_active);
    setFeedback(res.message ?? res.error ?? null);
    router.refresh();
  }

  const editingTiers = editingProduct
    ? tierMap.get(editingProduct.id)
    : undefined;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
            <Package className="h-5 w-5 text-emerald-600" />
            Product Catalog &amp; 3-Tier NPR Pricing
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Manage Central Showroom SKUs, serialized vs batch-quantity tracking
            modes, and Retail / Wholesale / Sub-Dealer pricing.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {canMintBarcodes && (
            <Link
              href="/barcodes"
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-800 transition hover:bg-slate-50"
            >
              <QrCode className="h-4 w-4 text-emerald-600" />
              Barcode Studio
            </Link>
          )}
          {canMutate && (
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800"
            >
              <Plus className="h-4 w-4" />
              Add Product SKU
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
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

      {/* Filters */}
      <div className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm md:grid-cols-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search SKU code, product name, brand..."
            className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm outline-none focus:border-slate-900"
          />
        </div>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-900"
        >
          <option value="ALL">All Categories</option>
          {categories.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </select>

        <select
          value={trackingFilter}
          onChange={(e) => setTrackingFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-900"
        >
          <option value="ALL">All Tracking Modes</option>
          <option value="SERIALIZED">Serialized (Unique Unit QR)</option>
          <option value="BATCH_QUANTITY">Batch Quantity (Lot Counter)</option>
        </select>
      </div>

      {/* Catalog Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-5 py-3">SKU &amp; Product</th>
                <th className="px-4 py-3">Tracking Mode</th>
                <th className="px-4 py-3 text-right">Wholesale</th>
                <th className="px-4 py-3 text-right">Sub-Dealer</th>
                <th className="px-4 py-3 text-right">Retail MRP</th>
                <th className="px-4 py-3 text-right">HQ / Network Stock</th>
                <th className="px-4 py-3">Status</th>
                {(canMutate || canMintBarcodes) && (
                  <th className="px-5 py-3 text-right">Actions</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredProducts.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="px-6 py-10 text-center text-sm text-slate-500"
                  >
                    No products match your filters.
                  </td>
                </tr>
              ) : (
                filteredProducts.map((p) => {
                  const tiers = tierMap.get(p.id);
                  const stock = stockByProductId[p.id] ?? {
                    hqAvailable: 0,
                    networkAvailable: 0,
                    inTransit: 0,
                  };
                  const isLowHqStock =
                    p.is_active && stock.hqAvailable <= p.reorder_level;

                  return (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-slate-900 px-2 py-0.5 font-mono text-xs font-bold text-white">
                            {p.sku_code}
                          </span>
                          <span className="text-xs text-slate-500">
                            {p.category}
                          </span>
                        </div>
                        <p className="mt-1 font-semibold text-slate-900">
                          {p.name}
                        </p>
                        <p className="text-xs text-slate-500">
                          {p.brand ? `${p.brand} • ` : ""}
                          Unit: {p.unit_of_measure} • VAT {p.tax_rate_pct}%
                        </p>
                      </td>

                      <td className="px-4 py-3.5">
                        <span
                          className={cn(
                            "inline-flex rounded-md border px-2 py-0.5 text-xs font-semibold",
                            p.tracking_mode === "SERIALIZED"
                              ? "border-indigo-200 bg-indigo-50 text-indigo-700"
                              : "border-amber-200 bg-amber-50 text-amber-800"
                          )}
                        >
                          {p.tracking_mode === "SERIALIZED"
                            ? "SERIALIZED (1:1)"
                            : "BATCH_QUANTITY"}
                        </span>
                      </td>

                      <td className="px-4 py-3.5 text-right">
                        <p className="font-semibold tabular-nums text-slate-900">
                          {formatNPR(tiers?.WHOLESALE?.unit_price ?? 0)}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Min {tiers?.WHOLESALE?.min_quantity ?? 1}{" "}
                          {p.unit_of_measure}
                        </p>
                      </td>

                      <td className="px-4 py-3.5 text-right">
                        <p className="font-semibold tabular-nums text-slate-800">
                          {formatNPR(tiers?.SUB_DEALER?.unit_price ?? 0)}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Min {tiers?.SUB_DEALER?.min_quantity ?? 1}{" "}
                          {p.unit_of_measure}
                        </p>
                      </td>

                      <td className="px-4 py-3.5 text-right font-semibold tabular-nums text-emerald-700">
                        {formatNPR(tiers?.RETAIL?.unit_price ?? 0)}
                      </td>

                      <td className="px-4 py-3.5 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {isLowHqStock && (
                            <AlertTriangle
                              className="h-3.5 w-3.5 text-amber-600"
                              aria-label="Below reorder level"
                            />
                          )}
                          <span className="font-bold tabular-nums text-slate-900">
                            {stock.hqAvailable.toLocaleString()} HQ
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 tabular-nums">
                          {stock.networkAvailable.toLocaleString()} shops •{" "}
                          {stock.inTransit.toLocaleString()} transit
                        </p>
                      </td>

                      <td className="px-4 py-3.5">
                        <span
                          className={cn(
                            "inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold",
                            p.is_active
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-slate-200 text-slate-600"
                          )}
                        >
                          {p.is_active ? "Active" : "Archived"}
                        </span>
                      </td>

                      {(canMutate || canMintBarcodes) && (
                        <td className="px-5 py-3.5 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {canMintBarcodes && p.is_active && (
                              <Link
                                href={`/barcodes?productId=${p.id}`}
                                className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                              >
                                <QrCode className="h-3.5 w-3.5" />
                                Mint
                              </Link>
                            )}
                            {canMutate && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openEdit(p)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleToggleStatus(p)}
                                  title={
                                    p.is_active ? "Archive SKU" : "Activate SKU"
                                  }
                                  className="inline-flex items-center rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100"
                                >
                                  <Power className="h-3.5 w-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create / Edit SKU Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="mb-5 flex items-center justify-between border-b border-slate-100 pb-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  {editingProduct
                    ? `Edit ${editingProduct.sku_code} — ${editingProduct.name}`
                    : "Create New Product SKU & Pricing Tiers"}
                </h2>
                <p className="text-xs text-slate-500">
                  SKU code is embedded directly into deterministic barcodes (SRA-PROV-BATCH-SKU-UNIT-HMAC).
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setModalOpen(false);
                  setEditingProduct(null);
                }}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {activeMutationState.error && (
              <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
                {activeMutationState.error}
              </div>
            )}

            <form
              key={modalSeq}
              action={editingProduct ? updateFormAction : createFormAction}
              className="space-y-4"
            >
              {editingProduct && (
                <input type="hidden" name="id" value={editingProduct.id} />
              )}

              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                    SKU Code (Auto-Generated)
                  </label>
                  <input
                    readOnly
                    value={autoSkuPreview}
                    className="w-full rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 font-mono text-sm font-bold uppercase text-slate-600 outline-none"
                  />
                  <p className="mt-1 text-[10px] text-slate-400">
                    {editingProduct ? "Locked SKU identifier" : "Assigned automatically on save"}
                  </p>
                </div>

                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                    Product Name
                  </label>
                  <input
                    name="name"
                    required
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    placeholder="Himalayan SineWave Inverter 3KVA"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                    Category
                  </label>
                  <input
                    name="category"
                    required
                    value={draftCategory}
                    onChange={(e) => setDraftCategory(e.target.value)}
                    placeholder="Power Backup"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                    Brand
                  </label>
                  <input
                    name="brand"
                    defaultValue={editingProduct?.brand ?? ""}
                    placeholder="HimalayanVolt"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                    Tracking Mode
                  </label>
                  {editingProduct ? (
                    <>
                      <input
                        type="hidden"
                        name="trackingMode"
                        value={editingProduct.tracking_mode}
                      />
                      <input
                        readOnly
                        value={editingProduct.tracking_mode}
                        className="w-full rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 text-sm text-slate-500"
                      />
                    </>
                  ) : (
                    <select
                      name="trackingMode"
                      defaultValue="SERIALIZED"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-900"
                    >
                      <option value="SERIALIZED">
                        SERIALIZED (Unique Unit QR)
                      </option>
                      <option value="BATCH_QUANTITY">
                        BATCH_QUANTITY (Lot Counter)
                      </option>
                    </select>
                  )}
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                    Unit of Measure
                  </label>
                  <select
                    name="unitOfMeasure"
                    defaultValue={editingProduct?.unit_of_measure ?? "UNIT"}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-900"
                  >
                    <option value="UNIT">UNIT</option>
                    <option value="PCS">PCS</option>
                    <option value="BOX">BOX</option>
                    <option value="COIL">COIL</option>
                    <option value="SET">SET</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                    Nepal VAT (%)
                  </label>
                  <input
                    name="taxRatePct"
                    type="number"
                    step="0.01"
                    min={0}
                    max={100}
                    defaultValue={editingProduct?.tax_rate_pct ?? 13}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums outline-none focus:border-slate-900"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                    HQ Reorder Level
                  </label>
                  <input
                    name="reorderLevel"
                    type="number"
                    min={0}
                    defaultValue={editingProduct?.reorder_level ?? 15}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums outline-none focus:border-slate-900"
                  />
                </div>
              </div>

              {/* 3-Tier Pricing Matrix */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <p className="mb-3 text-xs font-bold uppercase tracking-wide text-slate-700">
                  3-Tier NPR Price Matrix
                </p>
                <div className="grid gap-4 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600">
                      Wholesale Price (NPR)
                    </label>
                    <input
                      name="wholesalePrice"
                      type="number"
                      step="0.01"
                      min={0}
                      required
                      defaultValue={editingTiers?.WHOLESALE?.unit_price ?? ""}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums outline-none focus:border-slate-900"
                    />
                    <input
                      name="wholesaleMinQty"
                      type="number"
                      min={1}
                      defaultValue={editingTiers?.WHOLESALE?.min_quantity ?? 1}
                      title="Minimum Wholesale Quantity"
                      className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-600"
                    />
                    <span className="text-[10px] text-slate-400">
                      Min Qty (Wholesale)
                    </span>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600">
                      Sub-Dealer Price (NPR)
                    </label>
                    <input
                      name="subDealerPrice"
                      type="number"
                      step="0.01"
                      min={0}
                      required
                      defaultValue={editingTiers?.SUB_DEALER?.unit_price ?? ""}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums outline-none focus:border-slate-900"
                    />
                    <input
                      name="subDealerMinQty"
                      type="number"
                      min={1}
                      defaultValue={editingTiers?.SUB_DEALER?.min_quantity ?? 1}
                      title="Minimum Sub-Dealer Quantity"
                      className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-600"
                    />
                    <span className="text-[10px] text-slate-400">
                      Min Qty (Sub-Dealer)
                    </span>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600">
                      Retail MRP (NPR)
                    </label>
                    <input
                      name="retailPrice"
                      type="number"
                      step="0.01"
                      min={0}
                      required
                      defaultValue={editingTiers?.RETAIL?.unit_price ?? ""}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums outline-none focus:border-slate-900"
                    />
                    <p className="mt-2 text-[11px] text-slate-500">
                      Applies to walk-in POS retail tier (Qty 1+)
                    </p>
                  </div>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                  Specifications JSON (Optional)
                </label>
                <textarea
                  name="specificationsRaw"
                  rows={2}
                  defaultValue={
                    editingProduct?.specifications
                      ? JSON.stringify(editingProduct.specifications)
                      : "{}"
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs outline-none focus:border-slate-900"
                />
              </div>

              <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => {
                    setModalOpen(false);
                    setEditingProduct(null);
                  }}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="rounded-lg bg-slate-900 px-5 py-2 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-60"
                >
                  {isSaving
                    ? "Saving..."
                    : editingProduct
                      ? "Save SKU & Pricing"
                      : "Create SKU"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
