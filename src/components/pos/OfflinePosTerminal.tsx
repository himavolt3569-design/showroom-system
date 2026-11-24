"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useLiveQuery } from "dexie-react-hooks";
import {
  AlertCircle,
  CheckCircle2,
  CloudOff,
  Download,
  KeyRound,
  Lock,
  Printer,
  RefreshCw,
  ScanBarcode,
  Search,
  ShoppingCart,
  Trash2,
  Unlock,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { syncOfflineSalesBatchAction } from "@/app/actions/pos";
import { CameraBarcodeScanner } from "@/components/scanner/CameraBarcodeScanner";
import {
  PRICE_TIER_LABELS,
  formatNPR,
  getCurrentNepalFiscalYear,
  hashOfflinePin,
  toBikramSambat,
} from "@/lib/nepal";
import {
  offlineDB,
  type OfflineReceiptRecord,
  type OfflineSessionCacheRecord,
} from "@/lib/offline/db";
import {
  flushPendingSalesQueue,
  hydrateOfflineStore,
  recordOfflinePosSale,
} from "@/lib/offline/syncEngine";
import { cn } from "@/lib/utils";
import type {
  BarcodeRegistryRow,
  OrganizationRow,
  PaymentMethod,
  PriceTier,
  ProductPriceTierRow,
  ProductRow,
  SalesTransactionItemRow,
  SalesTransactionRow,
  UserRole,
} from "@/types/database";

interface CartLine {
  barcodeId: string;
  barcode: string;
  productId: string;
  skuCode: string;
  productName: string;
  trackingMode: BarcodeRegistryRow["tracking_mode"];
  maxQty: number;
  quantity: number;
  unitPrice: number;
  discountPerUnit: number;
  autoReceivedHint: boolean;
}

interface OfflinePosTerminalProps {
  currentRole: UserRole;
  activeSellerOrg: OrganizationRow;
  switchableOrgs: OrganizationRow[];
  sessionCache: OfflineSessionCacheRecord;
  initialProducts: ProductRow[];
  initialPriceTiers: ProductPriceTierRow[];
  initialBarcodes: BarcodeRegistryRow[];
  initialSubDealers: OrganizationRow[];
  initialRecentSales: SalesTransactionRow[];
  initialRecentSaleItems?: SalesTransactionItemRow[];
}

export function OfflinePosTerminal({
  currentRole,
  activeSellerOrg,
  switchableOrgs,
  sessionCache,
  initialProducts,
  initialPriceTiers,
  initialBarcodes,
  initialSubDealers,
  initialRecentSales,
  initialRecentSaleItems = [],
}: OfflinePosTerminalProps) {
  const router = useRouter();
  const isHqAdmin =
    currentRole === "SUPER_ADMIN" || currentRole === "SHOWROOM_ADMIN";

  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== "undefined" ? navigator.onLine : true
  );
  const [hydrated, setHydrated] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [posError, setPosError] = useState<string | null>(null);

  // Offline 4-Digit PIN Lock
  const [pinLocked, setPinLocked] = useState(false);
  const [pinInput, setPinInput] = useState("");
  const [pinError, setPinError] = useState<string | null>(null);

  // POS Cart & Buyer State
  const [saleTier, setSaleTier] = useState<PriceTier>("RETAIL");
  const [buyerOrgId, setBuyerOrgId] = useState<string>("");
  const [buyerName, setBuyerName] = useState("");
  const [buyerPhone, setBuyerPhone] = useState("");
  const [buyerPanVat, setBuyerPanVat] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("CASH");
  const [discountAmount, setDiscountAmount] = useState<number>(0);
  const [applyVat13, setApplyVat13] = useState(false);
  const [amountPaidAtPos, setAmountPaidAtPos] = useState<string>("");
  const [notes, setNotes] = useState("");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [stockSearch, setStockSearch] = useState("");
  const [showScanner, setShowScanner] = useState(true);
  const [isCheckingOut, setIsCheckingOut] = useState(false);
  const [activeReceipt, setActiveReceipt] =
    useState<OfflineReceiptRecord | null>(null);
  const [receiptFormat, setReceiptFormat] = useState<
    "THERMAL_80MM" | "A4_TAX_INVOICE"
  >("THERMAL_80MM");
  const [bottomTab, setBottomTab] = useState<"RECEIPTS" | "QUEUE">("RECEIPTS");

  // Register Service Worker & hydrate IndexedDB on mount / org change
  useEffect(() => {
    if (typeof window !== "undefined" && "serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js")
        .then((reg) => reg.update().catch(() => undefined))
        .catch(() => undefined);
    }

    void hydrateOfflineStore({
      products: initialProducts,
      priceTiers: initialPriceTiers,
      barcodes: initialBarcodes,
      subDealers: initialSubDealers,
      sessionCache,
    }).then(() => setHydrated(true));
  }, [
    activeSellerOrg.id,
    initialProducts,
    initialPriceTiers,
    initialBarcodes,
    initialSubDealers,
    sessionCache,
  ]);

  // Live IndexedDB queries via Dexie
  const localProducts = useLiveQuery(
    () => offlineDB.products.toArray(),
    [],
    initialProducts
  );
  const localPriceTiers = useLiveQuery(
    () => offlineDB.priceTiers.toArray(),
    [],
    initialPriceTiers
  );
  const localBarcodes = useLiveQuery(
    () =>
      offlineDB.barcodes
        .where("current_holder_org_id")
        .equals(activeSellerOrg.id)
        .toArray(),
    [activeSellerOrg.id],
    initialBarcodes
  );
  const localSubDealers = useLiveQuery(
    () => offlineDB.subDealers.toArray(),
    [],
    initialSubDealers
  );
  const localQueue = useLiveQuery(
    () =>
      offlineDB.syncQueue
        .where("seller_org_id")
        .equals(activeSellerOrg.id)
        .toArray(),
    [activeSellerOrg.id],
    []
  );
  const localReceipts = useLiveQuery(
    () =>
      offlineDB.offlineReceipts
        .where("seller_org_id")
        .equals(activeSellerOrg.id)
        .reverse()
        .sortBy("sold_at_device"),
    [activeSellerOrg.id],
    []
  );

  const productById = useMemo(
    () => new Map(localProducts.map((p) => [p.id, p])),
    [localProducts]
  );

  const tierPriceMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of localPriceTiers) {
      if (!t.is_active) continue;
      map.set(`${t.product_id}:${t.tier}`, Number(t.unit_price));
    }
    return map;
  }, [localPriceTiers]);

  const getTierPrice = useCallback(
    (productId: string | null, tier: PriceTier): number => {
      if (!productId) return 0;
      return (
        tierPriceMap.get(`${productId}:${tier}`) ??
        tierPriceMap.get(`${productId}:RETAIL`) ??
        0
      );
    },
    [tierPriceMap]
  );

  // Recalculate cart unit prices when user switches tier (RETAIL <-> WHOLESALE <-> SUB_DEALER)
  useEffect(() => {
    setCart((prev) =>
      prev.map((item) => ({
        ...item,
        unitPrice: getTierPrice(item.productId, saleTier),
      }))
    );
    if (saleTier === "SUB_DEALER" && !buyerOrgId && localSubDealers.length > 0) {
      setBuyerOrgId(localSubDealers[0].id);
    }
  }, [saleTier, getTierPrice, buyerOrgId, localSubDealers]);

  const handleFlushQueue = useCallback(async () => {
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setSyncMessage("Device is offline. Sales remain safely queued in IndexedDB.");
      return;
    }

    setIsSyncing(true);
    setSyncMessage(null);
    try {
      const outcome = await flushPendingSalesQueue(
        activeSellerOrg.id,
        syncOfflineSalesBatchAction
      );
      if (outcome.syncedCount > 0 || outcome.failedCount > 0) {
        setSyncMessage(
          `Synced ${outcome.syncedCount} queued sale(s)${
            outcome.failedCount > 0
              ? ` • ${outcome.failedCount} failed (${outcome.errors.join("; ")})`
              : "."
          }`
        );
        router.refresh();
      } else {
        setSyncMessage("All offline sales are synced.");
      }
    } catch (err) {
      setSyncMessage(
        err instanceof Error ? err.message : "Sync failed; will retry online."
      );
    } finally {
      setIsSyncing(false);
    }
  }, [activeSellerOrg.id, router]);

  // Listen to browser online/offline status & auto-flush on reconnect
  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      void handleFlushQueue();
    };
    const onOffline = () => setIsOnline(false);

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [handleFlushQueue]);

  const sellableBarcodes = useMemo(() => {
    const q = stockSearch.trim().toLowerCase();
    return localBarcodes.filter((b) => {
      if (
        b.barcode_type === "MASTER_CARTON" ||
        b.remaining_quantity <= 0 ||
        !["AT_SHOPKEEPER", "AT_SUB_DEALER", "IN_TRANSIT"].includes(b.status)
      ) {
        return false;
      }
      if (!q) return true;
      const prod = b.product_id ? productById.get(b.product_id) : undefined;
      return (
        b.barcode_string.toLowerCase().includes(q) ||
        b.sku_code.toLowerCase().includes(q) ||
        (prod?.name ?? "").toLowerCase().includes(q)
      );
    });
  }, [localBarcodes, stockSearch, productById]);

  function addScannedBarcodeToCart(code: string) {
    setPosError(null);
    const found = localBarcodes.find((b) => b.barcode_string === code);

    if (!found) {
      setPosError(
        `Barcode ${code} is not in ${activeSellerOrg.code}'s local stock cache.`
      );
      return;
    }

    if (found.barcode_type === "MASTER_CARTON") {
      setPosError(
        `Master Carton ${code} cannot be sold directly at POS. Scan individual unit or lot labels inside.`
      );
      return;
    }

    if (!["AT_SHOPKEEPER", "AT_SUB_DEALER", "IN_TRANSIT"].includes(found.status)) {
      setPosError(
        `Barcode ${code} cannot be sold (current status: ${found.status}).`
      );
      return;
    }

    if (found.remaining_quantity <= 0 || !found.product_id) {
      setPosError(`No remaining units left on barcode ${code}.`);
      return;
    }

    const existingInCart = cart.find((c) => c.barcodeId === found.id);
    if (existingInCart) {
      if (existingInCart.quantity + 1 > found.remaining_quantity) {
        setPosError(
          `Only ${found.remaining_quantity} units available on ${code}.`
        );
        return;
      }
      setCart((prev) =>
        prev.map((c) =>
          c.barcodeId === found.id ? { ...c, quantity: c.quantity + 1 } : c
        )
      );
      return;
    }

    const prod = productById.get(found.product_id);
    const unitPrice = getTierPrice(found.product_id, saleTier);

    setCart((prev) => [
      ...prev,
      {
        barcodeId: found.id,
        barcode: found.barcode_string,
        productId: found.product_id!,
        skuCode: found.sku_code,
        productName: prod?.name ?? found.sku_code,
        trackingMode: found.tracking_mode,
        maxQty: found.remaining_quantity,
        quantity: 1,
        unitPrice,
        discountPerUnit: 0,
        autoReceivedHint: found.status === "IN_TRANSIT",
      },
    ]);
  }

  function updateCartLine(
    barcodeId: string,
    field: "quantity" | "unitPrice" | "discountPerUnit",
    rawValue: number
  ) {
    setCart((prev) =>
      prev.map((line) => {
        if (line.barcodeId !== barcodeId) return line;
        if (field === "quantity") {
          const clamped = Math.max(1, Math.min(line.maxQty, rawValue || 1));
          return { ...line, quantity: clamped };
        }
        return { ...line, [field]: Math.max(0, rawValue || 0) };
      })
    );
  }

  function removeCartLine(barcodeId: string) {
    setCart((prev) => prev.filter((l) => l.barcodeId !== barcodeId));
  }

  const totals = useMemo(() => {
    const subtotal = cart.reduce(
      (sum, l) => sum + Math.max(0, l.unitPrice - l.discountPerUnit) * l.quantity,
      0
    );
    const taxable = Math.max(0, subtotal - discountAmount);
    const tax = applyVat13 ? Number((taxable * 0.13).toFixed(2)) : 0;
    const grandTotal = Number((taxable + tax).toFixed(2));
    return {
      subtotal: Number(subtotal.toFixed(2)),
      tax,
      grandTotal,
    };
  }, [cart, discountAmount, applyVat13]);

  async function handleCheckout(e: React.FormEvent) {
    e.preventDefault();
    setPosError(null);

    if (cart.length === 0) {
      setPosError("Scan or select at least one product before completing sale.");
      return;
    }

    const isSubAlloc = saleTier === "SUB_DEALER";
    const selectedSub = isSubAlloc
      ? localSubDealers.find((s) => s.id === buyerOrgId)
      : undefined;

    const paidNum =
      amountPaidAtPos.trim() === ""
        ? isSubAlloc
          ? 0
          : totals.grandTotal
        : Math.max(0, Number(amountPaidAtPos) || 0);

    setIsCheckingOut(true);
    try {
      const receipt = await recordOfflinePosSale({
        sellerOrgId: activeSellerOrg.id,
        sellerOrgName: activeSellerOrg.name,
        saleTier,
        isSubDealerAllocation: isSubAlloc,
        buyerOrgId: isSubAlloc && buyerOrgId ? buyerOrgId : null,
        buyerName: selectedSub?.name ?? (buyerName.trim() || null),
        buyerPhone: selectedSub?.phone ?? (buyerPhone.trim() || null),
        buyerPanVat: selectedSub?.pan_vat_number ?? (buyerPanVat.trim() || null),
        paymentMethod,
        amountPaidAtPos: paidNum,
        discountAmount,
        applyVat13,
        notes: notes.trim() || undefined,
        cartItems: cart,
      });

      setCart([]);
      setBuyerName("");
      setBuyerPhone("");
      setBuyerPanVat("");
      setDiscountAmount(0);
      setAmountPaidAtPos("");
      setNotes("");
      setActiveReceipt(receipt);

      if (typeof navigator !== "undefined" && navigator.onLine) {
        void handleFlushQueue();
      }
    } catch (err) {
      setPosError(
        err instanceof Error ? err.message : "Failed to record POS transaction."
      );
    } finally {
      setIsCheckingOut(false);
    }
  }

  async function handleUnlockPin(e: React.FormEvent) {
    e.preventDefault();
    setPinError(null);

    const cached = await offlineDB.sessionCache.get(sessionCache.user_id);
    const expectedHash =
      cached?.offline_pin_hash ?? sessionCache.offline_pin_hash;

    if (!expectedHash) {
      setPinLocked(false);
      return;
    }

    const candidateHash = await hashOfflinePin(pinInput);
    if (candidateHash !== expectedHash) {
      setPinError("Incorrect Offline POS PIN.");
      return;
    }

    setPinInput("");
    setPinLocked(false);
  }

  const pendingQueueItems = useMemo(
    () =>
      localQueue.filter((q) => q.status === "PENDING" || q.status === "FAILED"),
    [localQueue]
  );

  const barcodeById = useMemo(
    () => new Map(localBarcodes.map((b) => [b.id, b])),
    [localBarcodes]
  );

  const serverOnlyRecentSales = useMemo(() => {
    const localInvoices = new Set(localReceipts.map((r) => r.invoice_number));
    return initialRecentSales.filter(
      (s) => !localInvoices.has(s.invoice_number)
    );
  }, [initialRecentSales, localReceipts]);

  function openServerSaleReceipt(sale: SalesTransactionRow) {
    const items = initialRecentSaleItems
      .filter((item) => item.transaction_id === sale.id)
      .map((item) => {
        const prod = productById.get(item.product_id);
        const bc = barcodeById.get(item.barcode_id);
        return {
          barcode: bc?.barcode_string ?? prod?.sku_code ?? item.barcode_id.slice(0, 8),
          sku_code: prod?.sku_code ?? bc?.sku_code ?? "SKU",
          product_name: prod?.name ?? "Catalog Product",
          quantity: Number(item.quantity),
          unit_price: Number(item.sold_unit_price),
          discount_per_unit: Number(item.discount_per_unit),
          line_total: Number(item.line_total),
          auto_received_hint: item.auto_received_on_sale,
        };
      });

    setActiveReceipt({
      idempotency_key: sale.idempotency_key,
      invoice_number: sale.invoice_number,
      seller_org_id: sale.seller_org_id,
      seller_org_name: activeSellerOrg.name,
      sale_tier: sale.sale_tier,
      is_sub_dealer_allocation: sale.is_sub_dealer_allocation,
      buyer_name: sale.buyer_name,
      buyer_phone: sale.buyer_phone,
      buyer_pan_vat: sale.buyer_pan_vat,
      notes: sale.notes,
      payment_method: sale.payment_method,
      subtotal_amount: Number(sale.subtotal_amount),
      discount_amount: Number(sale.discount_amount),
      tax_amount: Number(sale.tax_amount),
      total_amount: Number(sale.total_amount),
      amount_paid_at_pos: Number(sale.amount_paid_at_pos),
      sold_at_device: sale.sold_at_device,
      synced: true,
      items,
    });
  }

  function exportSalesCsv() {
    const headers = [
      "Invoice_No",
      "Date_AD",
      "Date_BS",
      "Seller_Code",
      "Sale_Tier",
      "Buyer_Name",
      "Buyer_Phone",
      "Buyer_PAN_VAT",
      "Payment_Method",
      "Subtotal_NPR",
      "Discount_NPR",
      "VAT_13_NPR",
      "Grand_Total_NPR",
      "Paid_At_POS_NPR",
      "Balance_Due_NPR",
      "Sync_Status",
    ];
    const escapeCell = (val: string | number | null | undefined) => {
      const str = String(val ?? "");
      return `"${str.replace(/"/g, '""')}"`;
    };

    const allRows = [
      ...localReceipts.map((r) => ({
        invoice: r.invoice_number,
        soldAt: r.sold_at_device,
        tier: r.sale_tier,
        buyerName: r.buyer_name ?? "Walk-In",
        buyerPhone: r.buyer_phone ?? "",
        buyerPanVat: r.buyer_pan_vat ?? "",
        paymentMethod: r.payment_method,
        subtotal: Number(r.subtotal_amount),
        discount: Number(r.discount_amount),
        tax: Number(r.tax_amount),
        total: Number(r.total_amount),
        paid: Number(r.amount_paid_at_pos),
        syncStatus: r.synced ? "SYNCED" : "OFFLINE_QUEUED",
      })),
      ...serverOnlyRecentSales.map((s) => ({
        invoice: s.invoice_number,
        soldAt: s.sold_at_device,
        tier: s.sale_tier,
        buyerName: s.buyer_name ?? "Walk-In",
        buyerPhone: s.buyer_phone ?? "",
        buyerPanVat: s.buyer_pan_vat ?? "",
        paymentMethod: s.payment_method,
        subtotal: Number(s.subtotal_amount),
        discount: Number(s.discount_amount),
        tax: Number(s.tax_amount),
        total: Number(s.total_amount),
        paid: Number(s.amount_paid_at_pos),
        syncStatus: "SYNCED_SERVER",
      })),
    ];

    const csvLines = [
      headers.join(","),
      ...allRows.map((row) =>
        [
          row.invoice,
          row.soldAt,
          toBikramSambat(row.soldAt),
          activeSellerOrg.code,
          row.tier,
          row.buyerName,
          row.buyerPhone,
          row.buyerPanVat,
          row.paymentMethod,
          row.subtotal.toFixed(2),
          row.discount.toFixed(2),
          row.tax.toFixed(2),
          row.total.toFixed(2),
          row.paid.toFixed(2),
          Math.max(0, row.total - row.paid).toFixed(2),
          row.syncStatus,
        ]
          .map(escapeCell)
          .join(",")
      ),
    ].join("\n");

    const blob = new Blob([csvLines], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `pos-sales-${activeSellerOrg.code}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-5">
      {/* Offline PIN Lock Modal */}
      {pinLocked && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 p-4">
          <form
            onSubmit={handleUnlockPin}
            className="w-full max-w-sm rounded-2xl border border-slate-700 bg-slate-900 p-6 text-white shadow-2xl"
          >
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-400">
                <Lock className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-bold">Offline POS Locked</h2>
                <p className="text-xs text-slate-400">
                  {sessionCache.full_name} • {activeSellerOrg.code}
                </p>
              </div>
            </div>

            {pinError && (
              <p className="mt-4 rounded-lg bg-red-500/20 px-3 py-2 text-xs text-red-200">
                {pinError}
              </p>
            )}

            <div className="mt-4">
              <label className="mb-1 block text-xs font-semibold uppercase text-slate-400">
                Enter 4–6 Digit Offline POS PIN
              </label>
              <input
                type="password"
                inputMode="numeric"
                pattern="[0-9]{4,6}"
                maxLength={6}
                autoFocus
                required
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                placeholder="••••"
                className="w-full rounded-xl border border-slate-700 bg-slate-800 px-4 py-3 text-center font-mono text-lg tracking-widest text-white outline-none focus:border-emerald-500"
              />
            </div>

            <button
              type="submit"
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500"
            >
              <Unlock className="h-4 w-4" />
              Unlock Terminal Offline
            </button>
          </form>
        </div>
      )}

      {/* Top Status & Sync Bar */}
      <div className="no-print flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold",
              isOnline
                ? "bg-emerald-50 text-emerald-700"
                : "bg-amber-100 text-amber-900"
            )}
          >
            {isOnline ? (
              <Wifi className="h-3.5 w-3.5" />
            ) : (
              <WifiOff className="h-3.5 w-3.5" />
            )}
            {isOnline ? "Online" : "Offline Mode (IndexedDB Active)"}
          </span>

          <span className="text-xs text-slate-600">
            Terminal: <strong>{activeSellerOrg.name}</strong> (
            {activeSellerOrg.code})
          </span>

          {hydrated && (
            <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
              {sellableBarcodes.length} Cached Barcodes
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isHqAdmin && switchableOrgs.length > 1 && (
            <select
              value={activeSellerOrg.id}
              onChange={(e) => router.push(`/pos?orgId=${e.target.value}`)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700"
            >
              {switchableOrgs.map((org) => (
                <option key={org.id} value={org.id}>
                  Operate: {org.code} — {org.name}
                </option>
              ))}
            </select>
          )}

          {sessionCache.offline_pin_hash && (
            <button
              type="button"
              onClick={() => setPinLocked(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <KeyRound className="h-3.5 w-3.5" />
              PIN Lock
            </button>
          )}

          <button
            type="button"
            disabled={isSyncing}
            onClick={() => void handleFlushQueue()}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white transition disabled:opacity-60",
              pendingQueueItems.length > 0
                ? "bg-amber-600 hover:bg-amber-700"
                : "bg-slate-900 hover:bg-slate-800"
            )}
          >
            <RefreshCw
              className={cn("h-3.5 w-3.5", isSyncing && "animate-spin")}
            />
            {isSyncing
              ? "Syncing..."
              : `Sync Queue (${pendingQueueItems.length})`}
          </button>
        </div>
      </div>

      {syncMessage && (
        <div className="no-print flex items-center justify-between rounded-xl border border-sky-200 bg-sky-50 px-4 py-2.5 text-xs font-medium text-sky-900">
          <span>{syncMessage}</span>
          <button
            type="button"
            onClick={() => setSyncMessage(null)}
            className="font-semibold text-sky-700 hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main POS Workspace */}
      <div className="no-print grid gap-6 lg:grid-cols-12">
        {/* Left: Scanner & Local Cached Inventory */}
        <div className="space-y-4 lg:col-span-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wide text-slate-600">
              Barcode Input
            </span>
            <button
              type="button"
              onClick={() => setShowScanner((v) => !v)}
              className="text-xs font-semibold text-emerald-700 hover:underline"
            >
              {showScanner ? "Hide Scanner" : "Show Camera Scanner"}
            </button>
          </div>

          {showScanner && (
            <CameraBarcodeScanner
              title="POS Camera & Laser Scanner"
              placeholder="Scan unit or batch barcode..."
              onScan={(code) => addScannedBarcodeToCart(code)}
            />
          )}

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-xs font-bold uppercase tracking-wide text-slate-700">
                Local Shop Stock ({sellableBarcodes.length})
              </p>
              <span className="text-[11px] text-slate-400">IndexedDB</span>
            </div>

            <div className="relative mb-3">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={stockSearch}
                onChange={(e) => setStockSearch(e.target.value)}
                placeholder="Filter cached stock by SKU or barcode..."
                className="w-full rounded-lg border border-slate-300 py-1.5 pl-9 pr-3 text-xs outline-none focus:border-slate-900"
              />
            </div>

            <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
              {sellableBarcodes.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500">
                  No sellable barcodes cached for {activeSellerOrg.code}. Receive
                  a shipment in /dispatch first.
                </p>
              ) : (
                sellableBarcodes.map((b) => {
                  const prod = b.product_id
                    ? productById.get(b.product_id)
                    : undefined;
                  const tierPrice = getTierPrice(b.product_id, saleTier);
                  return (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => addScannedBarcodeToCart(b.barcode_string)}
                      className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-white px-3 py-2 text-left text-xs transition hover:border-slate-900 hover:bg-slate-50"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate font-mono font-bold text-slate-900">
                            {b.barcode_string}
                          </span>
                          {b.status === "IN_TRANSIT" && (
                            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-800">
                              IN TRANSIT (AUTO-REC)
                            </span>
                          )}
                        </div>
                        <p className="truncate text-[11px] text-slate-500">
                          {prod?.name ?? b.sku_code} • Rem: {b.remaining_quantity}
                        </p>
                      </div>
                      <span className="ml-2 shrink-0 font-semibold tabular-nums text-emerald-700">
                        {formatNPR(tierPrice, { showDecimals: false })}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Right: Multi-Tier POS Cart & Checkout */}
        <form
          onSubmit={handleCheckout}
          className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-7"
        >
          {/* Tier Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <ShoppingCart className="h-4 w-4 text-emerald-600" />
              Active Sale Cart ({cart.length})
            </h2>

            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1">
              {(
                [
                  ["RETAIL", "Retail"],
                  ["WHOLESALE", "Wholesale"],
                  ["SUB_DEALER", "Sub-Dealer Alloc"],
                ] as const
              ).map(([tier, label]) => (
                <button
                  key={tier}
                  type="button"
                  onClick={() => setSaleTier(tier)}
                  className={cn(
                    "rounded-lg px-3 py-1 text-xs font-semibold transition",
                    saleTier === tier
                      ? "bg-slate-900 text-white"
                      : "text-slate-600 hover:text-slate-900"
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {posError && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{posError}</span>
            </div>
          )}

          {/* Buyer / Sub-Dealer Details */}
          {saleTier === "SUB_DEALER" && localSubDealers.length > 0 ? (
            <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-3">
              <label className="mb-1 block text-xs font-semibold uppercase text-teal-900">
                Target Registered Sub-Dealer
              </label>
              <select
                value={buyerOrgId}
                onChange={(e) => setBuyerOrgId(e.target.value)}
                className="w-full rounded-lg border border-teal-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-900"
              >
                <option value="">Walk-In / Unregistered Sub-Dealer</option>
                {localSubDealers.map((sd) => (
                  <option key={sd.id} value={sd.id}>
                    {sd.code} — {sd.name} ({sd.phone})
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          {(!buyerOrgId || saleTier !== "SUB_DEALER") && (
            <div className="grid gap-3 sm:grid-cols-3">
              <input
                type="text"
                value={buyerName}
                onChange={(e) => setBuyerName(e.target.value)}
                placeholder="Customer / Buyer Name"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs outline-none focus:border-slate-900"
              />
              <input
                type="text"
                value={buyerPhone}
                onChange={(e) => setBuyerPhone(e.target.value)}
                placeholder="Phone (+977-98...)"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs outline-none focus:border-slate-900"
              />
              <input
                type="text"
                value={buyerPanVat}
                onChange={(e) => setBuyerPanVat(e.target.value)}
                placeholder="Buyer PAN/VAT (Optional)"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs outline-none focus:border-slate-900"
              />
            </div>
          )}

          {/* Cart Items */}
          <div className="max-h-64 space-y-2 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-3">
            {cart.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">
                <ScanBarcode className="mx-auto mb-2 h-6 w-6 text-slate-400" />
                Scan a product barcode or tap stock from the left to begin.
              </div>
            ) : (
              cart.map((line) => (
                <div
                  key={line.barcodeId}
                  className="rounded-lg border border-slate-200 bg-white p-3 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono font-bold text-slate-900">
                          {line.barcode}
                        </span>
                        {line.autoReceivedHint && (
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                            Auto-Receive on Sync
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500">
                        {line.productName} (Max {line.maxQty})
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeCartLine(line.barcodeId)}
                      className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="mt-2 grid grid-cols-4 items-center gap-2">
                    <div>
                      <label className="text-[10px] text-slate-500">Qty</label>
                      <input
                        type="number"
                        min={1}
                        max={line.maxQty}
                        value={line.quantity}
                        onChange={(e) =>
                          updateCartLine(
                            line.barcodeId,
                            "quantity",
                            Number(e.target.value)
                          )
                        }
                        className="w-full rounded border border-slate-300 px-2 py-1 font-mono text-xs tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-500">
                        Rate (NPR)
                      </label>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={line.unitPrice}
                        onChange={(e) =>
                          updateCartLine(
                            line.barcodeId,
                            "unitPrice",
                            Number(e.target.value)
                          )
                        }
                        className="w-full rounded border border-slate-300 px-2 py-1 font-mono text-xs tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-500">
                        Disc/Unit
                      </label>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={line.discountPerUnit}
                        onChange={(e) =>
                          updateCartLine(
                            line.barcodeId,
                            "discountPerUnit",
                            Number(e.target.value)
                          )
                        }
                        className="w-full rounded border border-slate-300 px-2 py-1 font-mono text-xs tabular-nums"
                      />
                    </div>
                    <div className="text-right">
                      <span className="block text-[10px] text-slate-500">
                        Line Total
                      </span>
                      <span className="font-bold tabular-nums text-slate-900">
                        {formatNPR(
                          Math.max(0, line.unitPrice - line.discountPerUnit) *
                            line.quantity
                        )}
                      </span>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Payment & Totals */}
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-600">
                Payment Method
              </label>
              <select
                value={paymentMethod}
                onChange={(e) =>
                  setPaymentMethod(e.target.value as PaymentMethod)
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs outline-none focus:border-slate-900"
              >
                <option value="CASH">Cash</option>
                <option value="FONEPAY">Fonepay QR</option>
                <option value="ESEWA_KHALTI">eSewa / Khalti</option>
                <option value="CONNECT_IPS">ConnectIPS</option>
                <option value="BANK_TRANSFER">Bank Transfer</option>
                <option value="CHEQUE">Cheque</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-600">
                Bill Discount (NPR)
              </label>
              <input
                type="number"
                min={0}
                step="0.01"
                value={discountAmount}
                onChange={(e) =>
                  setDiscountAmount(Math.max(0, Number(e.target.value) || 0))
                }
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs tabular-nums outline-none focus:border-slate-900"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-600">
                Paid at Counter (NPR)
              </label>
              <input
                type="number"
                min={0}
                step="0.01"
                value={amountPaidAtPos}
                onChange={(e) => setAmountPaidAtPos(e.target.value)}
                placeholder={
                  saleTier === "SUB_DEALER"
                    ? "0 (Credit Alloc)"
                    : String(totals.grandTotal)
                }
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs tabular-nums outline-none focus:border-slate-900"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-900 p-4 text-white">
            <div className="space-y-1 text-xs">
              <label className="flex cursor-pointer items-center gap-2 text-slate-200">
                <input
                  type="checkbox"
                  checked={applyVat13}
                  onChange={(e) => setApplyVat13(e.target.checked)}
                  className="h-3.5 w-3.5 rounded"
                />
                Add 13% Nepal VAT ({formatNPR(totals.tax)})
              </label>
              <p className="text-slate-400">
                Subtotal: {formatNPR(totals.subtotal)}
              </p>
            </div>

            <div className="text-right">
              <p className="text-[11px] uppercase tracking-wide text-slate-400">
                Grand Total ({saleTier})
              </p>
              <p className="text-2xl font-bold tabular-nums text-emerald-400">
                {formatNPR(totals.grandTotal)}
              </p>
            </div>
          </div>

          <button
            type="submit"
            disabled={isCheckingOut || cart.length === 0}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-bold text-white transition hover:bg-emerald-700 disabled:opacity-60"
          >
            {isOnline ? (
              <CheckCircle2 className="h-4 w-4" />
            ) : (
              <CloudOff className="h-4 w-4" />
            )}
            {isCheckingOut
              ? "Recording Sale..."
              : isOnline
                ? "Complete Sale & Sync Ledger"
                : "Record Sale Offline (Queue UUIDv7)"}
          </button>
        </form>
      </div>

      {/* Tabbed Receipts & Offline Sync Queue Drawer */}
      <div className="no-print rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setBottomTab("RECEIPTS")}
              className={cn(
                "rounded-lg px-3.5 py-1.5 text-xs font-semibold transition",
                bottomTab === "RECEIPTS"
                  ? "bg-slate-900 text-white shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              )}
            >
              Recent Sales &amp; Receipts (
              {localReceipts.length + serverOnlyRecentSales.length})
            </button>
            <button
              type="button"
              onClick={() => setBottomTab("QUEUE")}
              className={cn(
                "rounded-lg px-3.5 py-1.5 text-xs font-semibold transition",
                bottomTab === "QUEUE"
                  ? "bg-slate-900 text-white shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              )}
            >
              Offline Sync Queue ({localQueue.length})
            </button>
          </div>

          {bottomTab === "RECEIPTS" &&
            (localReceipts.length > 0 || serverOnlyRecentSales.length > 0) && (
              <button
                type="button"
                onClick={exportSalesCsv}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" />
                Export Sales CSV
              </button>
            )}
        </div>

        {bottomTab === "RECEIPTS" ? (
          <div className="mt-3 max-h-64 space-y-2 overflow-y-auto pr-1">
            {localReceipts.length === 0 && serverOnlyRecentSales.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-400">
                No POS sales recorded for {activeSellerOrg.code} yet.
              </p>
            ) : (
              <>
                {localReceipts.map((r) => (
                  <div
                    key={r.idempotency_key}
                    className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-3.5 py-2.5 text-xs"
                  >
                    <div>
                      <p className="font-mono font-bold text-slate-900">
                        {r.invoice_number}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {r.sale_tier} • {r.buyer_name ?? "Walk-In"} •{" "}
                        {r.synced ? "Synced" : "Offline Local"}
                      </p>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <span className="font-bold tabular-nums text-slate-900">
                        {formatNPR(r.total_amount)}
                      </span>
                      <button
                        type="button"
                        onClick={() => setActiveReceipt(r)}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        Receipt
                      </button>
                    </div>
                  </div>
                ))}

                {serverOnlyRecentSales.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-3.5 py-2.5 text-xs"
                  >
                    <div>
                      <p className="font-mono font-bold text-slate-900">
                        {s.invoice_number}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {s.sale_tier} • {s.buyer_name ?? "Walk-In"} • Synced Server
                      </p>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <span className="font-bold tabular-nums text-slate-900">
                        {formatNPR(s.total_amount)}
                      </span>
                      <button
                        type="button"
                        onClick={() => openServerSaleReceipt(s)}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        Receipt
                      </button>
                    </div>
                  </div>
                ))}
              </>
            )}
          </div>
        ) : (
          <div className="mt-3 max-h-64 space-y-2 overflow-y-auto pr-1">
            {localQueue.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-400">
                Offline sync queue empty.
              </p>
            ) : (
              localQueue
                .slice()
                .reverse()
                .map((q) => (
                  <div
                    key={q.idempotency_key}
                    className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-mono font-bold text-slate-800">
                        {q.payload.invoice_number}
                      </p>
                      <p className="truncate text-[11px] text-slate-500">
                        {q.payload.sale_tier} • {q.payload.items.length} line(s) •{" "}
                        {toBikramSambat(q.sold_at_device)}
                      </p>
                      {q.last_error && (
                        <p className="mt-0.5 text-[11px] text-red-600">
                          {q.last_error}
                        </p>
                      )}
                    </div>
                    <span
                      className={cn(
                        "ml-2 shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold",
                        q.status === "SYNCED"
                          ? "bg-emerald-100 text-emerald-800"
                          : q.status === "FAILED"
                            ? "bg-red-100 text-red-800"
                            : "bg-amber-100 text-amber-800"
                      )}
                    >
                      {q.status}
                    </span>
                  </div>
                ))
            )}
          </div>
        )}
      </div>

      {/* Printable POS Receipt Modal (80mm Thermal / A4 Tax Invoice) */}
      {activeReceipt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 print:static print:bg-white print:p-0">
          <div
            className={cn(
              "max-h-[92vh] w-full overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl print:max-h-none print:max-w-none print:border-none print:p-2 print:shadow-none",
              receiptFormat === "A4_TAX_INVOICE"
                ? "max-w-3xl"
                : "max-w-md print:mx-auto print:max-w-[80mm]"
            )}
          >
            {/* Controls & Format Switcher */}
            <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold uppercase text-emerald-700">
                  {activeReceipt.synced
                    ? "Synced Invoice Receipt"
                    : "Offline Local Receipt (Queued)"}
                </span>
                <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setReceiptFormat("THERMAL_80MM")}
                    className={cn(
                      "rounded-md px-2.5 py-1 font-semibold transition",
                      receiptFormat === "THERMAL_80MM"
                        ? "bg-slate-900 text-white"
                        : "text-slate-600 hover:text-slate-900"
                    )}
                  >
                    80mm Thermal
                  </button>
                  <button
                    type="button"
                    onClick={() => setReceiptFormat("A4_TAX_INVOICE")}
                    className={cn(
                      "rounded-md px-2.5 py-1 font-semibold transition",
                      receiptFormat === "A4_TAX_INVOICE"
                        ? "bg-slate-900 text-white"
                        : "text-slate-600 hover:text-slate-900"
                    )}
                  >
                    A4 Tax Invoice
                  </button>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveReceipt(null)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {(() => {
              const taxableAmount = Math.max(
                0,
                activeReceipt.subtotal_amount - activeReceipt.discount_amount
              );
              const balanceDue = Math.max(
                0,
                activeReceipt.total_amount - activeReceipt.amount_paid_at_pos
              );
              const adTime = new Date(
                activeReceipt.sold_at_device
              ).toLocaleString("en-GB", {
                timeZone: "Asia/Kathmandu",
              });

              if (receiptFormat === "THERMAL_80MM") {
                return (
                  <div className="space-y-3 text-xs text-slate-900">
                    <div className="border-b border-dashed border-slate-300 pb-3 text-center">
                      <h3 className="text-base font-bold text-slate-900">
                        {activeReceipt.seller_org_name}
                      </h3>
                      <p className="font-mono text-[11px] text-slate-600">
                        {activeSellerOrg.code}
                        {activeSellerOrg.address_detail
                          ? ` • ${activeSellerOrg.address_detail}`
                          : ""}
                      </p>
                      <p className="text-[11px] text-slate-600">
                        Ph: {activeSellerOrg.phone} • PAN/VAT:{" "}
                        {activeSellerOrg.pan_vat_number ?? "N/A"}
                      </p>
                      <div className="mt-2 border-t border-dotted border-slate-200 pt-2">
                        <p className="text-xs font-semibold text-slate-800">
                          Invoice:{" "}
                          <span className="font-mono">
                            {activeReceipt.invoice_number}
                          </span>
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {toBikramSambat(activeReceipt.sold_at_device)} BS •{" "}
                          {adTime}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Tier: {PRICE_TIER_LABELS[activeReceipt.sale_tier]}
                        </p>
                        {activeReceipt.buyer_name && (
                          <p className="mt-1 text-xs font-medium text-slate-700">
                            Buyer: {activeReceipt.buyer_name}
                            {activeReceipt.buyer_phone
                              ? ` (${activeReceipt.buyer_phone})`
                              : ""}
                          </p>
                        )}
                        {activeReceipt.buyer_pan_vat && (
                          <p className="text-[11px] text-slate-600">
                            Buyer PAN/VAT: {activeReceipt.buyer_pan_vat}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="space-y-2 border-b border-dashed border-slate-300 pb-3">
                      {activeReceipt.items.length === 0 ? (
                        <p className="py-2 text-center text-[11px] text-slate-500">
                          Summary invoice record (line breakdown archived).
                        </p>
                      ) : (
                        activeReceipt.items.map((item, idx) => (
                          <div
                            key={`${item.barcode}-${idx}`}
                            className="flex items-start justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-900">
                                {item.product_name}
                              </p>
                              <p className="font-mono text-[10px] text-slate-500">
                                {item.barcode} ({item.quantity} ×{" "}
                                {formatNPR(item.unit_price)}
                                {item.discount_per_unit > 0
                                  ? ` - ${formatNPR(item.discount_per_unit)}`
                                  : ""}
                                )
                              </p>
                            </div>
                            <span className="shrink-0 font-semibold tabular-nums">
                              {formatNPR(item.line_total)}
                            </span>
                          </div>
                        ))
                      )}
                    </div>

                    <div className="space-y-1">
                      <div className="flex justify-between text-slate-600">
                        <span>Subtotal</span>
                        <span className="tabular-nums">
                          {formatNPR(activeReceipt.subtotal_amount)}
                        </span>
                      </div>
                      {activeReceipt.discount_amount > 0 && (
                        <div className="flex justify-between text-slate-600">
                          <span>Bill Discount</span>
                          <span className="tabular-nums">
                            -{formatNPR(activeReceipt.discount_amount)}
                          </span>
                        </div>
                      )}
                      {activeReceipt.tax_amount > 0 && (
                        <div className="flex justify-between text-slate-600">
                          <span>VAT (13%)</span>
                          <span className="tabular-nums">
                            {formatNPR(activeReceipt.tax_amount)}
                          </span>
                        </div>
                      )}
                      <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-bold text-slate-900">
                        <span>Grand Total ({activeReceipt.payment_method})</span>
                        <span className="tabular-nums">
                          {formatNPR(activeReceipt.total_amount)}
                        </span>
                      </div>
                      <div className="flex justify-between text-slate-700">
                        <span>Paid at Counter</span>
                        <span className="font-semibold tabular-nums">
                          {formatNPR(activeReceipt.amount_paid_at_pos)}
                        </span>
                      </div>
                      {balanceDue > 0 && (
                        <div className="flex justify-between font-bold text-amber-800">
                          <span>Balance / Credit Due</span>
                          <span className="tabular-nums">
                            {formatNPR(balanceDue)}
                          </span>
                        </div>
                      )}
                    </div>

                    {activeReceipt.notes && (
                      <p className="border-t border-dashed border-slate-200 pt-2 text-[11px] text-slate-600">
                        Note: {activeReceipt.notes}
                      </p>
                    )}
                    <p className="border-t border-dashed border-slate-200 pt-2 text-center text-[10px] text-slate-500">
                      Thank you for your business! Keep receipt for RMA or warranty.
                    </p>
                  </div>
                );
              }

              return (
                <div className="space-y-5 text-xs text-slate-900">
                  {/* A4 Tax Invoice Header */}
                  <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-slate-900 pb-4">
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-widest text-slate-600">
                        {activeReceipt.tax_amount > 0
                          ? "TAX INVOICE (कर विजक)"
                          : "SALES INVOICE (बिक्री बिल)"}
                      </p>
                      <h2 className="mt-1 text-xl font-bold text-slate-900">
                        {activeReceipt.seller_org_name}
                      </h2>
                      <p className="text-slate-600">
                        Code: {activeSellerOrg.code} •{" "}
                        {activeSellerOrg.address_detail ?? "Nepal Showroom Node"}
                      </p>
                      <p className="text-slate-600">
                        Phone: {activeSellerOrg.phone} •{" "}
                        <span className="font-semibold text-slate-800">
                          Seller PAN/VAT:{" "}
                          {activeSellerOrg.pan_vat_number ?? "N/A"}
                        </span>
                      </p>
                    </div>

                    <div className="rounded-lg border border-slate-300 bg-slate-50 px-4 py-2.5 text-right">
                      <p className="font-mono text-base font-bold text-slate-900">
                        {activeReceipt.invoice_number}
                      </p>
                      <p className="text-slate-600">
                        BS Date:{" "}
                        <strong>
                          {toBikramSambat(activeReceipt.sold_at_device)} BS
                        </strong>
                      </p>
                      <p className="text-[11px] text-slate-500">
                        AD: {adTime} •{" "}
                        {getCurrentNepalFiscalYear(activeReceipt.sold_at_device)}
                      </p>
                    </div>
                  </div>

                  {/* Buyer & Payment Meta Box */}
                  <div className="grid gap-4 rounded-xl border border-slate-300 p-4 sm:grid-cols-2">
                    <div className="space-y-1">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        Buyer / Customer Details
                      </p>
                      <p className="text-sm font-bold text-slate-900">
                        {activeReceipt.buyer_name ?? "Walk-In Customer"}
                      </p>
                      <p className="text-slate-700">
                        Phone: {activeReceipt.buyer_phone ?? "—"}
                      </p>
                      <p className="text-slate-700">
                        Buyer PAN/VAT:{" "}
                        <strong>{activeReceipt.buyer_pan_vat ?? "N/A"}</strong>
                      </p>
                    </div>
                    <div className="space-y-1 sm:border-l sm:border-slate-200 sm:pl-4">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        Billing &amp; Settlement Metadata
                      </p>
                      <p>
                        Sale Tier:{" "}
                        <span className="inline-flex rounded bg-slate-900 px-2 py-0.5 text-[10px] font-bold text-white">
                          {PRICE_TIER_LABELS[activeReceipt.sale_tier]}
                        </span>
                      </p>
                      <p>
                        Payment Method:{" "}
                        <strong>{activeReceipt.payment_method}</strong>
                      </p>
                      <p>
                        Ledger Status:{" "}
                        <strong>
                          {activeReceipt.synced
                            ? "Synced to ERP"
                            : "Offline Local Queue"}
                        </strong>
                      </p>
                    </div>
                  </div>

                  {/* Line Items Table */}
                  <table className="w-full border-collapse border border-slate-300 text-left text-xs">
                    <thead className="bg-slate-100 text-[11px] font-bold uppercase">
                      <tr>
                        <th className="border border-slate-300 px-2.5 py-2">#</th>
                        <th className="border border-slate-300 px-2.5 py-2">
                          SKU / Barcode
                        </th>
                        <th className="border border-slate-300 px-2.5 py-2">
                          Particulars
                        </th>
                        <th className="border border-slate-300 px-2.5 py-2 text-right">
                          Qty
                        </th>
                        <th className="border border-slate-300 px-2.5 py-2 text-right">
                          Unit Rate
                        </th>
                        <th className="border border-slate-300 px-2.5 py-2 text-right">
                          Disc/Unit
                        </th>
                        <th className="border border-slate-300 px-2.5 py-2 text-right">
                          Net Amount
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {activeReceipt.items.length === 0 ? (
                        <tr>
                          <td
                            colSpan={7}
                            className="border border-slate-300 px-3 py-4 text-center text-slate-500"
                          >
                            Invoice header summary only — line breakdown archived.
                          </td>
                        </tr>
                      ) : (
                        activeReceipt.items.map((item, idx) => (
                          <tr key={`${item.barcode}-${idx}`}>
                            <td className="border border-slate-300 px-2.5 py-1.5 tabular-nums">
                              {idx + 1}
                            </td>
                            <td className="border border-slate-300 px-2.5 py-1.5 font-mono text-[11px]">
                              <p className="font-semibold text-slate-900">
                                {item.sku_code}
                              </p>
                              <p className="text-[10px] text-slate-500">
                                {item.barcode}
                              </p>
                            </td>
                            <td className="border border-slate-300 px-2.5 py-1.5 font-medium text-slate-900">
                              {item.product_name}
                            </td>
                            <td className="border border-slate-300 px-2.5 py-1.5 text-right font-semibold tabular-nums">
                              {item.quantity}
                            </td>
                            <td className="border border-slate-300 px-2.5 py-1.5 text-right tabular-nums">
                              {formatNPR(item.unit_price)}
                            </td>
                            <td className="border border-slate-300 px-2.5 py-1.5 text-right tabular-nums">
                              {item.discount_per_unit > 0
                                ? formatNPR(item.discount_per_unit)
                                : "—"}
                            </td>
                            <td className="border border-slate-300 px-2.5 py-1.5 text-right font-semibold tabular-nums">
                              {formatNPR(item.line_total)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>

                  {/* Summary Totals Block */}
                  <div className="flex flex-col items-end">
                    <div className="w-full max-w-xs space-y-1.5 rounded-xl border border-slate-300 bg-slate-50 p-3.5">
                      <div className="flex justify-between text-slate-600">
                        <span>Gross Subtotal</span>
                        <span className="tabular-nums font-medium">
                          {formatNPR(activeReceipt.subtotal_amount)}
                        </span>
                      </div>
                      <div className="flex justify-between text-slate-600">
                        <span>Bill Discount</span>
                        <span className="tabular-nums font-medium">
                          {activeReceipt.discount_amount > 0
                            ? `-${formatNPR(activeReceipt.discount_amount)}`
                            : formatNPR(0)}
                        </span>
                      </div>
                      <div className="flex justify-between text-slate-700">
                        <span>Taxable Amount</span>
                        <span className="tabular-nums font-semibold">
                          {formatNPR(taxableAmount)}
                        </span>
                      </div>
                      <div className="flex justify-between text-slate-700">
                        <span>13% VAT</span>
                        <span className="tabular-nums font-semibold">
                          {formatNPR(activeReceipt.tax_amount)}
                        </span>
                      </div>
                      <div className="flex justify-between border-t border-slate-300 pt-2 text-sm font-bold text-slate-900">
                        <span>Grand Total (NPR)</span>
                        <span className="tabular-nums">
                          {formatNPR(activeReceipt.total_amount)}
                        </span>
                      </div>
                      <div className="flex justify-between text-emerald-800">
                        <span>Paid at Counter</span>
                        <span className="tabular-nums font-semibold">
                          {formatNPR(activeReceipt.amount_paid_at_pos)}
                        </span>
                      </div>
                      <div className="flex justify-between font-bold text-amber-800">
                        <span>Balance / Credit Due</span>
                        <span className="tabular-nums">
                          {formatNPR(balanceDue)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {activeReceipt.notes && (
                    <p className="rounded border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                      <strong>Notes / Remarks:</strong> {activeReceipt.notes}
                    </p>
                  )}

                  {/* Signature Footer */}
                  <div className="grid grid-cols-2 gap-12 pt-10 text-center text-[11px]">
                    <div className="border-t border-slate-400 pt-2">
                      <p className="font-bold">Buyer Signature</p>
                      <p className="text-slate-500">
                        {activeReceipt.buyer_name ?? "Customer Acknowledgement"}
                      </p>
                    </div>
                    <div className="border-t border-slate-400 pt-2">
                      <p className="font-bold">For {activeSellerOrg.name}</p>
                      <p className="text-slate-500">
                        Authorized Signatory &amp; Stamp
                      </p>
                    </div>
                  </div>
                </div>
              );
            })()}

            <div className="no-print mt-5 flex gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                <Printer className="h-4 w-4" />
                {receiptFormat === "A4_TAX_INVOICE"
                  ? "Print A4 Tax Invoice"
                  : "Print 80mm Receipt"}
              </button>
              <button
                type="button"
                onClick={() => setActiveReceipt(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
