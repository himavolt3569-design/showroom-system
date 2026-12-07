"use client";

import { useActionState, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  Edit3,
  FileSpreadsheet,
  Package,
  Plus,
  Power,
  QrCode,
  Search,
  Upload,
  X,
} from "lucide-react";
import {
  bulkImportProductsAction,
  createProductWithTiersAction,
  toggleProductStatusAction,
  updateProductWithTiersAction,
  type BulkImportCatalogResult,
  type BulkProductImportInputRow,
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
  scopedAvailable: number;
  secondaryAvailable: number;
  inTransit: number;
}

interface CatalogManagerProps {
  currentRole: UserRole;
  scopeLabel: string;
  isShopScope: boolean;
  products: ProductRow[];
  priceTiers: ProductPriceTierRow[];
  ownedProductIds?: string[];
  stockByProductId: Record<string, CatalogProductStockSummary>;
}

const initialResult: CatalogActionResult = { ok: false };

const CSV_TEMPLATE = [
  "name,category,brand,unit_of_measure,tracking_mode,tax_rate_pct,reorder_level,wholesale_price,sub_dealer_price,retail_price,wholesale_min_qty,sub_dealer_min_qty,sku_code",
  '"12V 150Ah Solar Tubular Battery","Power Backup","HimalayanVolt","UNIT","SERIALIZED",13,10,18500,19200,22500,1,1,""',
  '"Copper Armored Cable 4mm 100m","Cables & Wiring","NepalWire","COIL","BATCH_QUANTITY",13,15,6200,6500,7400,5,2,""',
].join("\n");

function parseCsvMatrix(raw: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  const text = raw.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell.trim());
      cell = "";
    } else if (ch === "\n") {
      row.push(cell.trim());
      if (row.some((c) => c !== "")) {
        rows.push(row);
      }
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some((c) => c !== "")) {
    rows.push(row);
  }
  return rows;
}

function parseCatalogCsvText(raw: string): {
  rows: BulkProductImportInputRow[];
  parseError?: string;
} {
  const matrix = parseCsvMatrix(raw);
  if (matrix.length < 2) {
    return {
      rows: [],
      parseError:
        "CSV must contain a header row and at least one product data row.",
    };
  }

  const headers = matrix[0].map((h) =>
    h
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_|_$/g, "")
  );

  const getIndex = (aliases: string[]): number =>
    headers.findIndex((h) => aliases.includes(h));

  const idxName = getIndex(["name", "product_name", "title"]);
  const idxCat = getIndex(["category", "cat"]);
  const idxBrand = getIndex(["brand", "make"]);
  const idxUnit = getIndex(["unit_of_measure", "unit", "uom"]);
  const idxTrack = getIndex(["tracking_mode", "tracking"]);
  const idxVat = getIndex(["tax_rate_pct", "vat_pct", "vat", "tax"]);
  const idxReorder = getIndex(["reorder_level", "reorder", "min_stock"]);
  const idxWholesale = getIndex(["wholesale_price", "wholesale", "wp"]);
  const idxSub = getIndex(["sub_dealer_price", "sub_dealer", "subdealer_price"]);
  const idxRetail = getIndex(["retail_price", "retail_mrp", "mrp", "retail"]);
  const idxWMin = getIndex(["wholesale_min_qty", "wholesale_min"]);
  const idxSMin = getIndex(["sub_dealer_min_qty", "sub_dealer_min"]);
  const idxSku = getIndex(["sku_code", "sku"]);

  if (idxName === -1 || idxCat === -1 || idxRetail === -1) {
    return {
      rows: [],
      parseError:
        "Missing required CSV headers: name, category, retail_price (download the CSV template to see all columns).",
    };
  }

  const parsedRows: BulkProductImportInputRow[] = [];
  for (let r = 1; r < matrix.length; r++) {
    const line = matrix[r];
    const read = (idx: number): string => (idx >= 0 ? (line[idx] ?? "") : "");
    const retailNum = Number(read(idxRetail) || 0);
    const wholesaleNum =
      idxWholesale >= 0 && read(idxWholesale) !== ""
        ? Number(read(idxWholesale))
        : retailNum;
    const subDealerNum =
      idxSub >= 0 && read(idxSub) !== ""
        ? Number(read(idxSub))
        : wholesaleNum;

    const rawTracking = read(idxTrack).toUpperCase();
    const trackingMode =
      rawTracking === "SERIALIZED" ? "SERIALIZED" : "BATCH_QUANTITY";

    parsedRows.push({
      skuCode: read(idxSku) || null,
      name: read(idxName),
      category: read(idxCat),
      brand: read(idxBrand) || null,
      unitOfMeasure: read(idxUnit) || "PCS",
      trackingMode,
      taxRatePct:
        idxVat >= 0 && read(idxVat) !== "" ? Number(read(idxVat)) : 13,
      reorderLevel:
        idxReorder >= 0 && read(idxReorder) !== ""
          ? Number(read(idxReorder))
          : 10,
      wholesalePrice: Number.isFinite(wholesaleNum) ? wholesaleNum : 0,
      subDealerPrice: Number.isFinite(subDealerNum) ? subDealerNum : 0,
      retailPrice: Number.isFinite(retailNum) ? retailNum : 0,
      wholesaleMinQty:
        idxWMin >= 0 && read(idxWMin) !== "" ? Number(read(idxWMin)) : 1,
      subDealerMinQty:
        idxSMin >= 0 && read(idxSMin) !== "" ? Number(read(idxSMin)) : 1,
    });
  }

  return { rows: parsedRows };
}

export function CatalogManager({
  currentRole,
  scopeLabel,
  isShopScope,
  products,
  priceTiers,
  ownedProductIds,
  stockByProductId,
}: CatalogManagerProps) {
  const router = useRouter();
  const canMutate =
    currentRole === "SUPER_ADMIN" ||
    currentRole === "SHOWROOM_ADMIN" ||
    currentRole === "SHOPKEEPER";
  const ownedProductSet = useMemo(
    () =>
      ownedProductIds
        ? new Set(ownedProductIds)
        : new Set(products.map((p) => p.id)),
    [ownedProductIds, products]
  );
  const canMintBarcodes =
    currentRole === "SUPER_ADMIN" ||
    currentRole === "SHOWROOM_ADMIN" ||
    currentRole === "DISPATCH_OFFICER" ||
    currentRole === "SHOPKEEPER";

  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [trackingFilter, setTrackingFilter] = useState("ALL");
  const [stockFilter, setStockFilter] = useState<
    "ALL" | "LOW_AND_OUT" | "OUT_OF_STOCK" | "IN_STOCK"
  >("ALL");

  const [modalOpen, setModalOpen] = useState(false);
  const [modalSeq, setModalSeq] = useState(0);
  const [createIdemKey, setCreateIdemKey] = useState(() => crypto.randomUUID());
  const [editingProduct, setEditingProduct] = useState<ProductRow | null>(null);
  const [draftName, setDraftName] = useState("");
  const [draftCategory, setDraftCategory] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);

  // Bulk CSV Import Modal
  const [importOpen, setImportOpen] = useState(false);
  const [bulkImportIdemKey, setBulkImportIdemKey] = useState(() =>
    crypto.randomUUID()
  );
  const [csvText, setCsvText] = useState("");
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] =
    useState<BulkImportCatalogResult | null>(null);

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

  const stockStats = useMemo(() => {
    let outOfStock = 0;
    let lowStock = 0;
    let healthy = 0;
    for (const p of products) {
      if (!p.is_active) continue;
      const qty = stockByProductId[p.id]?.scopedAvailable ?? 0;
      if (qty <= 0) {
        outOfStock += 1;
      } else if (qty <= p.reorder_level) {
        lowStock += 1;
      } else {
        healthy += 1;
      }
    }
    return { outOfStock, lowStock, healthy };
  }, [products, stockByProductId]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (categoryFilter !== "ALL" && p.category !== categoryFilter) {
        return false;
      }
      if (trackingFilter !== "ALL" && p.tracking_mode !== trackingFilter) {
        return false;
      }
      const avail = stockByProductId[p.id]?.scopedAvailable ?? 0;
      if (stockFilter === "OUT_OF_STOCK" && avail > 0) return false;
      if (
        stockFilter === "LOW_AND_OUT" &&
        (!p.is_active || avail > p.reorder_level)
      ) {
        return false;
      }
      if (stockFilter === "IN_STOCK" && avail <= p.reorder_level) return false;

      if (!q) return true;
      return (
        p.sku_code.toLowerCase().includes(q) ||
        p.name.toLowerCase().includes(q) ||
        (p.brand ?? "").toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [
    products,
    search,
    categoryFilter,
    trackingFilter,
    stockFilter,
    stockByProductId,
  ]);

  function openCreate() {
    setEditingProduct(null);
    setDraftName("");
    setDraftCategory("");
    setCreateIdemKey(crypto.randomUUID());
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

  function downloadFile(filename: string, content: string, mime: string) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleExportCatalogCsv() {
    const headers = [
      "SKU_Code",
      "Name",
      "Category",
      "Brand",
      "Unit",
      "Tracking_Mode",
      "VAT_Pct",
      "Reorder_Level",
      "Wholesale_Price_NPR",
      "Wholesale_Min_Qty",
      "Sub_Dealer_Price_NPR",
      "Sub_Dealer_Min_Qty",
      "Retail_MRP_NPR",
      "Scoped_Available_Qty",
      "Secondary_Available_Qty",
      "In_Transit_Qty",
      "Stock_Alert_Status",
      "Active_Status",
    ];
    const escapeCell = (val: string | number | null | undefined) =>
      `"${String(val ?? "").replace(/"/g, '""')}"`;

    const lines = filteredProducts.map((p) => {
      const tiers = tierMap.get(p.id);
      const stock = stockByProductId[p.id] ?? {
        scopedAvailable: 0,
        secondaryAvailable: 0,
        inTransit: 0,
      };
      const stockLabel = !p.is_active
        ? "ARCHIVED"
        : stock.scopedAvailable <= 0
          ? "OUT_OF_STOCK"
          : stock.scopedAvailable <= p.reorder_level
            ? "LOW_STOCK"
            : "IN_STOCK";
      return [
        p.sku_code,
        p.name,
        p.category,
        p.brand ?? "",
        p.unit_of_measure,
        p.tracking_mode,
        p.tax_rate_pct,
        p.reorder_level,
        tiers?.WHOLESALE?.unit_price ?? 0,
        tiers?.WHOLESALE?.min_quantity ?? 1,
        tiers?.SUB_DEALER?.unit_price ?? 0,
        tiers?.SUB_DEALER?.min_quantity ?? 1,
        tiers?.RETAIL?.unit_price ?? 0,
        stock.scopedAvailable,
        stock.secondaryAvailable,
        stock.inTransit,
        stockLabel,
        p.is_active ? "ACTIVE" : "ARCHIVED",
      ]
        .map(escapeCell)
        .join(",");
    });

    downloadFile(
      "product-catalog-pricing.csv",
      [headers.join(","), ...lines].join("\n"),
      "text/csv;charset=utf-8;"
    );
  }

  const parsedImportPreview = useMemo(() => {
    if (!csvText.trim()) return { rows: [] as BulkProductImportInputRow[] };
    return parseCatalogCsvText(csvText);
  }, [csvText]);

  async function handleCsvFileSelected(file: File | null) {
    if (!file) return;
    const text = await file.text();
    setCsvText(text);
    setImportResult(null);
  }

  async function handleRunBulkImport() {
    if (parsedImportPreview.parseError || parsedImportPreview.rows.length === 0) {
      return;
    }
    setImporting(true);
    setImportResult(null);
    try {
      const res = await bulkImportProductsAction(
        parsedImportPreview.rows,
        bulkImportIdemKey
      );
      setImportResult(res);
      if (res.createdCount > 0 || res.ok) {
        setBulkImportIdemKey(crypto.randomUUID());
        setFeedback(res.message ?? `Imported ${res.createdCount} product(s).`);
        router.refresh();
      }
    } finally {
      setImporting(false);
    }
  }

  const editingTiers = editingProduct
    ? tierMap.get(editingProduct.id)
    : undefined;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
            <Package className="h-5 w-5 text-emerald-600" />
            Product Catalog &amp; 3-Tier NPR Pricing
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Manage SKUs, Retail / Wholesale / Sub-Dealer pricing, VAT rates, and
            low-stock reorder thresholds for{" "}
            <span className="font-semibold text-slate-700">{scopeLabel}</span>.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleExportCatalogCsv}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-50"
          >
            <Download className="h-4 w-4 text-slate-600" />
            Export CSV
          </button>

          {canMutate && (
            <button
              type="button"
              onClick={() => {
                setImportResult(null);
                setBulkImportIdemKey(crypto.randomUUID());
                setImportOpen(true);
              }}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-50"
            >
              <Upload className="h-4 w-4 text-indigo-600" />
              Bulk CSV Import
            </button>
          )}

          {canMintBarcodes && (
            <Link
              href="/barcodes"
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-50"
            >
              <QrCode className="h-4 w-4 text-emerald-600" />
              QR &amp; Barcode Studio
            </Link>
          )}

          {canMutate && (
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
            >
              <Plus className="h-4 w-4" />
              Add Product SKU
            </button>
          )}
        </div>
      </div>

      {/* Stock Alert Strip */}
      <div className="grid gap-3 sm:grid-cols-3">
        <button
          type="button"
          onClick={() =>
            setStockFilter((prev) =>
              prev === "OUT_OF_STOCK" ? "ALL" : "OUT_OF_STOCK"
            )
          }
          className={cn(
            "flex items-center justify-between rounded-xl border bg-white px-4 py-3 text-left transition",
            stockFilter === "OUT_OF_STOCK"
              ? "border-red-400 bg-red-50/70"
              : "border-slate-200 hover:border-slate-300"
          )}
        >
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Out of Stock ({scopeLabel})
            </p>
            <p className="mt-0.5 text-xl font-bold tabular-nums text-red-600">
              {stockStats.outOfStock}
            </p>
          </div>
          <span className="rounded-full bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700">
            0 Units
          </span>
        </button>

        <button
          type="button"
          onClick={() =>
            setStockFilter((prev) =>
              prev === "LOW_AND_OUT" ? "ALL" : "LOW_AND_OUT"
            )
          }
          className={cn(
            "flex items-center justify-between rounded-xl border bg-white px-4 py-3 text-left transition",
            stockFilter === "LOW_AND_OUT"
              ? "border-amber-400 bg-amber-50/70"
              : "border-slate-200 hover:border-slate-300"
          )}
        >
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Low Stock Warning
            </p>
            <p className="mt-0.5 text-xl font-bold tabular-nums text-amber-700">
              {stockStats.lowStock}
            </p>
          </div>
          <span className="rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800">
            ≤ Reorder Level
          </span>
        </button>

        <button
          type="button"
          onClick={() =>
            setStockFilter((prev) => (prev === "IN_STOCK" ? "ALL" : "IN_STOCK"))
          }
          className={cn(
            "flex items-center justify-between rounded-xl border bg-white px-4 py-3 text-left transition",
            stockFilter === "IN_STOCK"
              ? "border-emerald-400 bg-emerald-50/70"
              : "border-slate-200 hover:border-slate-300"
          )}
        >
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Healthy Stock SKUs
            </p>
            <p className="mt-0.5 text-xl font-bold tabular-nums text-emerald-700">
              {stockStats.healthy}
            </p>
          </div>
          <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
            Above Reorder
          </span>
        </button>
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
      <div className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm md:grid-cols-4">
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

        <select
          value={stockFilter}
          onChange={(e) =>
            setStockFilter(
              e.target.value as
                | "ALL"
                | "LOW_AND_OUT"
                | "OUT_OF_STOCK"
                | "IN_STOCK"
            )
          }
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-900"
        >
          <option value="ALL">All Stock Levels</option>
          <option value="LOW_AND_OUT">Low Stock + Out of Stock</option>
          <option value="OUT_OF_STOCK">Out of Stock Only</option>
          <option value="IN_STOCK">Healthy Stock Only</option>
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
                <th className="px-4 py-3 text-right">
                  {isShopScope ? "Shop Stock" : "HQ / Network Stock"}
                </th>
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
                    scopedAvailable: 0,
                    secondaryAvailable: 0,
                    inTransit: 0,
                  };
                  const isOut = p.is_active && stock.scopedAvailable <= 0;
                  const isLow =
                    p.is_active &&
                    stock.scopedAvailable > 0 &&
                    stock.scopedAvailable <= p.reorder_level;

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
                          Unit: {p.unit_of_measure} • VAT {p.tax_rate_pct}% •
                          Reorder ≤ {p.reorder_level}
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
                        <div className="inline-flex flex-col items-end gap-1">
                          <div className="inline-flex items-center gap-1.5">
                            {isOut ? (
                              <span className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-[10px] font-bold text-red-700">
                                <AlertCircle className="h-3 w-3" />
                                Out of Stock
                              </span>
                            ) : isLow ? (
                              <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                                <AlertTriangle className="h-3 w-3" />
                                Low Stock
                              </span>
                            ) : null}
                            <span className="font-bold tabular-nums text-slate-900">
                              {stock.scopedAvailable.toLocaleString()}{" "}
                              {isShopScope ? "on hand" : "HQ"}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 tabular-nums">
                            {isShopScope
                              ? `${stock.inTransit.toLocaleString()} incoming • ${stock.secondaryAvailable.toLocaleString()} sub-dealers`
                              : `${stock.secondaryAvailable.toLocaleString()} shops • ${stock.inTransit.toLocaleString()} transit`}
                          </p>
                        </div>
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
                                Mint QR
                              </Link>
                            )}
                            {canMutate &&
                            (currentRole !== "SHOPKEEPER" ||
                              ownedProductSet.has(p.id)) ? (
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
                            ) : isShopScope ? (
                              <span className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-500">
                                Supplied Stock
                              </span>
                            ) : null}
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
                  SKU code is embedded directly into deterministic QR/barcodes
                  (SRA-PROV-BATCH-SKU-UNIT-HMAC).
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
              {editingProduct ? (
                <input type="hidden" name="id" value={editingProduct.id} />
              ) : (
                <input
                  type="hidden"
                  name="idempotencyKey"
                  value={createIdemKey}
                />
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
                    {editingProduct
                      ? "Locked SKU identifier"
                      : "Assigned automatically on save"}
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
                    <option value="KG">KG</option>
                    <option value="LTR">LTR</option>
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
                    Low-Stock Reorder Level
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

      {/* Bulk CSV Import Modal */}
      {importOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
                  <FileSpreadsheet className="h-5 w-5 text-indigo-600" />
                  Bulk CSV Product Import (Up to 500 SKUs)
                </h2>
                <p className="text-xs text-slate-500">
                  Upload a CSV or paste rows below. Leave <code>sku_code</code>{" "}
                  blank to auto-generate SKUs cleanly.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                  <Upload className="h-3.5 w-3.5 text-indigo-600" />
                  Choose .CSV File
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    className="hidden"
                    onChange={(e) =>
                      void handleCsvFileSelected(e.target.files?.[0] ?? null)
                    }
                  />
                </label>

                <button
                  type="button"
                  onClick={() =>
                    downloadFile(
                      "catalog-import-template.csv",
                      CSV_TEMPLATE,
                      "text/csv;charset=utf-8;"
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download CSV Template
                </button>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                  CSV Content (Header + Product Rows)
                </label>
                <textarea
                  rows={7}
                  value={csvText}
                  onChange={(e) => {
                    setCsvText(e.target.value);
                    setImportResult(null);
                  }}
                  placeholder={CSV_TEMPLATE}
                  className="w-full rounded-xl border border-slate-300 p-3 font-mono text-xs outline-none focus:border-slate-900"
                />
              </div>

              {parsedImportPreview.parseError && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800">
                  {parsedImportPreview.parseError}
                </div>
              )}

              {parsedImportPreview.rows.length > 0 && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
                  <p className="font-semibold text-slate-800">
                    Ready to import {parsedImportPreview.rows.length} product
                    row(s):
                  </p>
                  <div className="mt-2 max-h-40 overflow-auto">
                    <table className="w-full text-left text-[11px]">
                      <thead className="border-b border-slate-200 text-slate-500">
                        <tr>
                          <th className="py-1 pr-2">#</th>
                          <th className="py-1 pr-2">Name</th>
                          <th className="py-1 pr-2">Category</th>
                          <th className="py-1 pr-2">Tracking</th>
                          <th className="py-1 pr-2 text-right">Wholesale</th>
                          <th className="py-1 text-right">Retail MRP</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200/70">
                        {parsedImportPreview.rows.slice(0, 20).map((r, i) => (
                          <tr key={i}>
                            <td className="py-1 pr-2 text-slate-400">
                              {i + 1}
                            </td>
                            <td className="py-1 pr-2 font-medium text-slate-800">
                              {r.name}
                            </td>
                            <td className="py-1 pr-2 text-slate-600">
                              {r.category}
                            </td>
                            <td className="py-1 pr-2 font-mono">
                              {r.trackingMode}
                            </td>
                            <td className="py-1 pr-2 text-right tabular-nums">
                              {formatNPR(r.wholesalePrice)}
                            </td>
                            <td className="py-1 text-right tabular-nums">
                              {formatNPR(r.retailPrice)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {importResult && (
                <div
                  className={cn(
                    "space-y-2 rounded-xl border p-3 text-xs",
                    importResult.createdCount > 0
                      ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                      : "border-red-200 bg-red-50 text-red-800"
                  )}
                >
                  <div className="flex items-center gap-2 font-semibold">
                    {importResult.createdCount > 0 ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    ) : (
                      <AlertCircle className="h-4 w-4 text-red-600" />
                    )}
                    <span>{importResult.message ?? importResult.error}</span>
                  </div>
                  {importResult.rowErrors.length > 0 && (
                    <ul className="max-h-28 space-y-1 overflow-auto pl-6 text-[11px] list-disc">
                      {importResult.rowErrors.map((err, i) => (
                        <li key={i}>
                          Row {err.rowNumber} ({err.name}): {err.error}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => setImportOpen(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Close
                </button>
                <button
                  type="button"
                  disabled={
                    importing ||
                    Boolean(parsedImportPreview.parseError) ||
                    parsedImportPreview.rows.length === 0
                  }
                  onClick={() => void handleRunBulkImport()}
                  className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:opacity-60"
                >
                  <Upload className="h-3.5 w-3.5" />
                  {importing
                    ? "Importing..."
                    : `Import ${parsedImportPreview.rows.length} Product(s)`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
