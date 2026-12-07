"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useLiveQuery } from "dexie-react-hooks";
import {
  AlertCircle,
  CheckCircle2,
  CloudOff,
  Download,
  ExternalLink,
  KeyRound,
  Loader2,
  Lock,
  Minus,
  PackageCheck,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  RotateCcw,
  ScanBarcode,
  Search,
  ShoppingCart,
  Trash2,
  Unlock,
  Wallet,
  Wifi,
  WifiOff,
  X,
  Zap,
} from "lucide-react";
import {
  getPosLiveMetricsAction,
  lookupBarcodeForPosAction,
  quickScanDeductAction,
  syncOfflineSalesBatchAction,
  undoQuickScanSaleAction,
  type PosBarcodeLookupChild,
  type PosLiveMetrics,
  type QuickScanDeductResult,
} from "@/app/actions/pos";
import { CameraBarcodeScanner } from "@/components/scanner/CameraBarcodeScanner";
import { OrgCombobox, type OrgComboboxOption } from "@/components/ui/OrgCombobox";
import {
  ORG_TYPE_LABELS,
  PAYMENT_METHOD_LABELS,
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
  applyVerifiedServerCacheUpdate,
  extractBarcodeString,
  flushPendingSalesQueue,
  hydrateOfflineStore,
  recordOfflinePosSale,
  syncQueuedSaleNow,
} from "@/lib/offline/syncEngine";
import { cn } from "@/lib/utils";
import type {
  BarcodeRegistryRow,
  BarcodeStatus,
  OrganizationRow,
  PaymentMethod,
  PriceTier,
  ProductPriceTierRow,
  ProductRow,
  SalesTransactionItemRow,
  SalesTransactionRow,
  ShopPaymentProfileRow,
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

interface GatewayStatusInfo {
  esewaConfigured: boolean;
  khaltiConfigured: boolean;
  dynamicQrAvailable: boolean;
  esewaEnv?: string;
  khaltiEnv?: string;
}

interface DynamicQrModalState {
  provider: string;
  amount: number;
  reference: string;
  transactionUuid: string;
  qrDataUrl: string;
  payload: string;
  merchantName: string;
  accountSummary: string;
  profileMissing?: boolean;
  sourceMode: "CART" | "EXPRESS_DISPLAY";
}

interface MasterCartonPrompt {
  cartonBarcode: string;
  children: PosBarcodeLookupChild[];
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
  initialMetrics: PosLiveMetrics;
  initialPaymentProfile?: ShopPaymentProfileRow | null;
  paymentCallbackNotice?: {
    status: string;
    tx: string | null;
    provider: string | null;
    message: string | null;
  } | null;
}

function getSellableStatusesForClient(
  orgType: OrganizationRow["org_type"]
): BarcodeStatus[] {
  if (orgType === "SHOWROOM_HQ" || orgType === "REGIONAL_WAREHOUSE") {
    return ["IN_SHOWROOM", "RETURNED", "AT_SHOPKEEPER"];
  }
  if (orgType === "SUB_DEALER") {
    return ["AT_SUB_DEALER", "IN_TRANSIT"];
  }
  return ["AT_SHOPKEEPER", "IN_TRANSIT"];
}

function submitEsewaHiddenForm(
  formUrl: string,
  fields: Record<string, string>
) {
  const form = document.createElement("form");
  form.method = "POST";
  form.action = formUrl;
  for (const [key, val] of Object.entries(fields)) {
    const input = document.createElement("input");
    input.type = "hidden";
    input.name = key;
    input.value = val;
    form.appendChild(input);
  }
  document.body.appendChild(form);
  form.submit();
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
  initialMetrics,
  initialPaymentProfile = null,
  paymentCallbackNotice = null,
}: OfflinePosTerminalProps) {
  const router = useRouter();
  const isHqAdmin =
    currentRole === "SUPER_ADMIN" || currentRole === "SHOWROOM_ADMIN";
  const isShopOrSubDealer =
    activeSellerOrg.org_type === "SHOPKEEPER" ||
    activeSellerOrg.org_type === "SUB_DEALER";
  const sellableStatuses = useMemo(
    () => getSellableStatusesForClient(activeSellerOrg.org_type),
    [activeSellerOrg.org_type]
  );

  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== "undefined" ? navigator.onLine : true
  );
  const [hydrated, setHydrated] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [posError, setPosError] = useState<string | null>(null);
  const [liveMetrics, setLiveMetrics] = useState<PosLiveMetrics>(initialMetrics);

  useEffect(() => {
    setLiveMetrics(initialMetrics);
  }, [initialMetrics]);

  // Mode Switcher: Express QR Scan & Deduct vs Full Counter Cart
  const [posMode, setPosMode] = useState<"EXPRESS" | "CART">("EXPRESS");

  // Express Mode State
  const [expressQty, setExpressQty] = useState<number>(1);
  const [expressTier, setExpressTier] = useState<PriceTier>("RETAIL");
  const [expressPaymentMethod, setExpressPaymentMethod] =
    useState<PaymentMethod>("CASH");
  const [expressVat13, setExpressVat13] = useState<boolean>(false);
  const [expressBuyerName, setExpressBuyerName] = useState<string>("");
  const [expressPaymentRef, setExpressPaymentRef] = useState<string>("");
  const [expressProcessing, setExpressProcessing] = useState<boolean>(false);
  const [expressError, setExpressError] = useState<string | null>(null);
  const [expressNotice, setExpressNotice] = useState<string | null>(null);
  const [lastExpressResult, setLastExpressResult] =
    useState<QuickScanDeductResult | null>(null);
  const [expressHistory, setExpressHistory] = useState<QuickScanDeductResult[]>(
    []
  );
  const [undoneTxIds, setUndoneTxIds] = useState<Set<string>>(() => new Set());
  const [undoingTxId, setUndoingTxId] = useState<string | null>(null);

  // Offline 4-Digit PIN Lock
  const [pinLocked, setPinLocked] = useState(false);
  const [pinInput, setPinInput] = useState("");
  const [pinError, setPinError] = useState<string | null>(null);

  // Cart Mode State
  const [saleTier, setSaleTier] = useState<PriceTier>("RETAIL");
  const [buyerOrgId, setBuyerOrgId] = useState<string>("");
  const [buyerName, setBuyerName] = useState("");
  const [buyerPhone, setBuyerPhone] = useState("");
  const [buyerPanVat, setBuyerPanVat] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("CASH");
  const [paymentRef, setPaymentRef] = useState("");
  const [discountAmount, setDiscountAmount] = useState<number>(0);
  const [applyVat13, setApplyVat13] = useState(false);
  const [amountPaidAtPos, setAmountPaidAtPos] = useState<string>("");
  const [notes, setNotes] = useState("");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [stockSearch, setStockSearch] = useState("");
  const [serverLookupBusy, setServerLookupBusy] = useState(false);
  const [masterCartonPrompt, setMasterCartonPrompt] =
    useState<MasterCartonPrompt | null>(null);
  const [isCheckingOut, setIsCheckingOut] = useState(false);

  // Payment Gateway & Dynamic QR State
  const [gatewayStatus, setGatewayStatus] = useState<GatewayStatusInfo>({
    esewaConfigured: false,
    khaltiConfigured: false,
    dynamicQrAvailable: true,
  });
  const [gatewayBusy, setGatewayBusy] = useState<
    "ESEWA" | "KHALTI" | "QR" | null
  >(null);
  const [expressIdemEntry, setExpressIdemEntry] = useState<{
    sig: string;
    key: string;
  } | null>(null);
  const [posGatewayIdemEntry, setPosGatewayIdemEntry] = useState<{
    sig: string;
    key: string;
    invoiceNumber: string;
  } | null>(null);
  const [gatewayNotice, setGatewayNotice] = useState<string | null>(null);
  const [dynamicQrModal, setDynamicQrModal] =
    useState<DynamicQrModalState | null>(null);
  const [callbackBanner, setCallbackBanner] = useState(paymentCallbackNotice);

  // Receipts & Print Modal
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

  // Fetch live payment gateway availability when online
  useEffect(() => {
    if (!isOnline) return;
    let active = true;
    fetch(
      `/api/payments/status?orgId=${encodeURIComponent(activeSellerOrg.id)}`,
      { cache: "no-store" }
    )
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as GatewayStatusInfo;
      })
      .then((data) => {
        if (active && data) {
          setGatewayStatus(data);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [activeSellerOrg.id, isOnline]);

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

  const refreshLiveMetrics = useCallback(async () => {
    try {
      const res = await getPosLiveMetricsAction(activeSellerOrg.id);
      if (res.ok && res.metrics) {
        setLiveMetrics(res.metrics);
      }
    } catch {
      // Ignore metrics refresh error when offline
    }
  }, [activeSellerOrg.id]);

  // Explicit tier switch handler (never wipes manually edited cart rates in a useEffect!)
  function handleSelectSaleTier(nextTier: PriceTier) {
    setSaleTier(nextTier);
    setCart((prev) =>
      prev.map((item) => ({
        ...item,
        unitPrice: getTierPrice(item.productId, nextTier),
      }))
    );
    if (
      nextTier === "SUB_DEALER" &&
      !buyerOrgId &&
      localSubDealers.length > 0
    ) {
      setBuyerOrgId(localSubDealers[0].id);
    }
  }

  const handleFlushQueue = useCallback(async () => {
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setSyncMessage(
        "Device is offline. Sales remain safely queued in IndexedDB."
      );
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
        await refreshLiveMetrics();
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
  }, [activeSellerOrg.id, refreshLiveMetrics, router]);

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
        !sellableStatuses.includes(b.status)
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
  }, [localBarcodes, stockSearch, productById, sellableStatuses]);

  const switchableOrgOptions: OrgComboboxOption[] = useMemo(
    () =>
      switchableOrgs.map((org) => ({
        id: org.id,
        code: org.code,
        name: org.name,
        subtitle: org.address_detail ?? org.contact_person ?? undefined,
        badge: ORG_TYPE_LABELS[org.org_type],
      })),
    [switchableOrgs]
  );

  const subDealerOptions: OrgComboboxOption[] = useMemo(
    () =>
      localSubDealers.map((sd) => ({
        id: sd.id,
        code: sd.code,
        name: sd.name,
        subtitle: sd.phone,
        badge: sd.settlement_mode,
      })),
    [localSubDealers]
  );

  // --------------------------------------------------------------------------
  // Mode 1: Express QR Scan & Automatic Stock Deduction + Finance Update
  // --------------------------------------------------------------------------
  async function handleExpressScan(rawInput: string) {
    if (expressProcessing) return;
    const cleanCode = extractBarcodeString(rawInput);
    if (!cleanCode) return;

    setExpressError(null);
    setExpressNotice(null);

    if (!isOnline) {
      // Offline express deduction fallback via IndexedDB queue
      const match =
        localBarcodes.find(
          (b) =>
            b.barcode_string === cleanCode || b.serial_number === cleanCode
        ) ??
        localBarcodes.find(
          (b) =>
            b.sku_code.toUpperCase() === cleanCode &&
            b.barcode_type !== "MASTER_CARTON" &&
            sellableStatuses.includes(b.status) &&
            b.remaining_quantity >= expressQty
        );

      if (!match || !match.product_id) {
        setExpressError(
          `Offline: "${cleanCode}" is not in ${activeSellerOrg.code}'s local stock cache or has insufficient quantity.`
        );
        return;
      }
      if (match.barcode_type === "MASTER_CARTON") {
        setExpressError(
          `Master Carton ${match.barcode_string} cannot be deducted in Express mode. Scan an individual unit/lot QR.`
        );
        return;
      }
      if (match.remaining_quantity < expressQty) {
        setExpressError(
          `Insufficient local stock on ${match.barcode_string}: ${match.remaining_quantity} left.`
        );
        return;
      }

      const prod = productById.get(match.product_id);
      const unitPrice = getTierPrice(match.product_id, expressTier);
      const subtotal = Number((unitPrice * expressQty).toFixed(2));
      const tax = expressVat13 ? Number((subtotal * 0.13).toFixed(2)) : 0;
      const total = Number((subtotal + tax).toFixed(2));

      setExpressProcessing(true);
      try {
        const { receipt } = await recordOfflinePosSale({
          sellerOrgId: activeSellerOrg.id,
          sellerOrgName: activeSellerOrg.name,
          saleTier: expressTier,
          isSubDealerAllocation: false,
          buyerName: expressBuyerName.trim() || null,
          paymentMethod: expressPaymentMethod,
          amountPaidAtPos: total,
          discountAmount: 0,
          applyVat13: expressVat13,
          notes: expressPaymentRef.trim()
            ? `Ref: ${expressPaymentRef.trim()}`
            : "Offline Express Scan",
          cartItems: [
            {
              barcodeId: match.id,
              barcode: match.barcode_string,
              productId: match.product_id,
              skuCode: match.sku_code,
              productName: prod?.name ?? match.sku_code,
              quantity: expressQty,
              unitPrice,
              discountPerUnit: 0,
              autoReceivedHint: match.status === "IN_TRANSIT",
            },
          ],
        });

        const nextRem = match.remaining_quantity - expressQty;
        const offlineResult: QuickScanDeductResult = {
          ok: true,
          invoiceNumber: receipt.invoice_number,
          productId: match.product_id,
          productName: prod?.name ?? match.sku_code,
          skuCode: match.sku_code,
          barcode: match.barcode_string,
          deductedQty: expressQty,
          remainingOnBarcode: nextRem,
          totalProductAvailableAtOrg: localBarcodes
            .filter(
              (b) =>
                b.product_id === match.product_id &&
                b.barcode_type !== "MASTER_CARTON"
            )
            .reduce(
              (sum, b) =>
                sum + (b.id === match.id ? nextRem : b.remaining_quantity),
              0
            ),
          unitPrice,
          taxAmount: tax,
          totalAmount: total,
          settlementAccrued: 0,
          isSelfStocked: true,
          autoReceived: match.status === "IN_TRANSIT",
          receipt,
        };
        setLastExpressResult(offlineResult);
        setExpressHistory((prev) => [offlineResult, ...prev].slice(0, 8));
        setLiveMetrics((prev) => ({
          ...prev,
          totalAvailableUnits: Math.max(
            0,
            prev.totalAvailableUnits - expressQty
          ),
          todayUnitsSold: prev.todayUnitsSold + expressQty,
          todayRevenue: Number((prev.todayRevenue + total).toFixed(2)),
        }));
      } catch (err) {
        setExpressError(
          err instanceof Error
            ? err.message
            : "Failed to record offline express deduction."
        );
      } finally {
        setExpressProcessing(false);
      }
      return;
    }

    // Online Express Scan -> immediate verified Postgres deduction + finance update
    const expressSig = JSON.stringify({
      orgId: activeSellerOrg.id,
      rawInput,
      qty: expressQty,
      tier: expressTier,
      method: expressPaymentMethod,
      vat: expressVat13,
      buyerName: expressBuyerName.trim() || null,
      paymentRef: expressPaymentRef.trim() || null,
    });
    const expressIdemKey =
      expressIdemEntry?.sig === expressSig
        ? expressIdemEntry.key
        : typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `pos-exp-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    if (expressIdemEntry?.sig !== expressSig) {
      setExpressIdemEntry({ sig: expressSig, key: expressIdemKey });
    }

    setExpressProcessing(true);
    try {
      const res = await quickScanDeductAction({
        sellerOrgId: activeSellerOrg.id,
        rawCode: rawInput,
        quantity: expressQty,
        saleTier: expressTier,
        paymentMethod: expressPaymentMethod,
        applyVat13: expressVat13,
        buyerName: expressBuyerName.trim() || null,
        paymentRef: expressPaymentRef.trim() || null,
        idempotencyKey: expressIdemKey,
      });
      if (res.ok) {
        setExpressIdemEntry(null);
      }

      if (!res.ok) {
        setExpressError(res.error ?? "Failed to deduct scanned item.");
        return;
      }

      if (res.barcodeUpdates || res.receipt) {
        await applyVerifiedServerCacheUpdate({
          barcodeUpdates: res.barcodeUpdates ?? [],
          receipt: res.receipt,
        });
      }

      setLastExpressResult(res);
      setExpressHistory((prev) => [res, ...prev].slice(0, 8));
      if (res.metrics) {
        setLiveMetrics(res.metrics);
      }
      setExpressPaymentRef("");
      router.refresh();
    } catch (err) {
      setExpressError(
        err instanceof Error ? err.message : "Express scan deduction failed."
      );
    } finally {
      setExpressProcessing(false);
    }
  }

  async function handleUndoExpressScan(transactionId: string) {
    if (!isOnline) {
      setExpressError("Reconnect to the internet to reverse a synced sale.");
      return;
    }
    setUndoingTxId(transactionId);
    setExpressError(null);
    setExpressNotice(null);
    try {
      const res = await undoQuickScanSaleAction({
        sellerOrgId: activeSellerOrg.id,
        transactionId,
      });

      if (!res.ok) {
        setExpressError(res.error ?? "Failed to reverse transaction.");
        return;
      }

      if (res.barcodeUpdates && res.barcodeUpdates.length > 0) {
        await applyVerifiedServerCacheUpdate({
          barcodeUpdates: res.barcodeUpdates,
        });
      }
      if (res.metrics) {
        setLiveMetrics(res.metrics);
      }
      setUndoneTxIds((prev) => {
        const next = new Set(prev);
        next.add(transactionId);
        return next;
      });
      setExpressNotice(
        res.message ?? "Sale reversed via Customer RMA and stock restored."
      );
      router.refresh();
    } catch (err) {
      setExpressError(
        err instanceof Error ? err.message : "Failed to undo transaction."
      );
    } finally {
      setUndoingTxId(null);
    }
  }

  // --------------------------------------------------------------------------
  // Mode 2: Full Counter Cart & Live Server Barcode Fallback
  // --------------------------------------------------------------------------
  function appendResolvedBarcodeToCart(
    found: BarcodeRegistryRow,
    prod: ProductRow | undefined,
    unitPriceOverride?: number
  ) {
    if (found.barcode_type === "MASTER_CARTON") {
      setPosError(
        `Master Carton ${found.barcode_string} cannot be sold directly as a single line.`
      );
      return;
    }

    if (!sellableStatuses.includes(found.status)) {
      setPosError(
        `Barcode ${found.barcode_string} cannot be sold (current status: ${found.status}).`
      );
      return;
    }

    if (found.remaining_quantity <= 0 || !found.product_id) {
      setPosError(
        `No remaining units left on barcode ${found.barcode_string}.`
      );
      return;
    }

    const existingInCart = cart.find((c) => c.barcodeId === found.id);
    if (existingInCart) {
      if (existingInCart.quantity + 1 > found.remaining_quantity) {
        setPosError(
          `Only ${found.remaining_quantity} units available on ${found.barcode_string}.`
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

    const unitPrice =
      unitPriceOverride ?? getTierPrice(found.product_id, saleTier);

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

  async function addScannedBarcodeToCart(rawInput: string) {
    setPosError(null);
    setMasterCartonPrompt(null);
    const code = extractBarcodeString(rawInput);
    if (!code) return;

    // 1. Check local Dexie cache by barcode_string, serial_number, or SKU
    const localMatch =
      localBarcodes.find(
        (b) => b.barcode_string === code || b.serial_number === code
      ) ??
      localBarcodes.find(
        (b) =>
          b.sku_code.toUpperCase() === code &&
          b.barcode_type !== "MASTER_CARTON" &&
          sellableStatuses.includes(b.status) &&
          b.remaining_quantity > 0
      );

    if (localMatch && localMatch.barcode_type !== "MASTER_CARTON") {
      const prod = localMatch.product_id
        ? productById.get(localMatch.product_id)
        : undefined;
      appendResolvedBarcodeToCart(localMatch, prod);
      return;
    }

    if (!isOnline) {
      setPosError(
        `Barcode "${code}" is not in ${activeSellerOrg.code}'s offline cache.`
      );
      return;
    }

    // 2. Live server lookup fallback (for >2000 barcodes, freshly minted items, SKU, or Master Carton)
    setServerLookupBusy(true);
    try {
      const res = await lookupBarcodeForPosAction(rawInput, activeSellerOrg.id);
      if (!res.ok || !res.barcode) {
        setPosError(
          res.error ??
            `Code "${code}" was not found for ${activeSellerOrg.code}.`
        );
        return;
      }

      if (res.barcode.barcode_type === "MASTER_CARTON") {
        const children = res.childrenIfMasterCarton ?? [];
        if (children.length === 0) {
          setPosError(
            `Master Carton ${res.barcode.barcode_string} has no sellable child units left at ${activeSellerOrg.code}.`
          );
          return;
        }
        setMasterCartonPrompt({
          cartonBarcode: res.barcode.barcode_string,
          children,
        });
        return;
      }

      // Cache fetched barcode, product, and price tiers in IndexedDB
      await offlineDB.transaction(
        "rw",
        [offlineDB.barcodes, offlineDB.products, offlineDB.priceTiers],
        async () => {
          await offlineDB.barcodes.put(res.barcode!);
          if (res.product) {
            await offlineDB.products.put(res.product);
          }
          if (res.priceTiers && res.priceTiers.length > 0) {
            await offlineDB.priceTiers.bulkPut(res.priceTiers);
          }
        }
      );

      const tierOverride = Number(
        (res.priceTiers ?? []).find((t) => t.tier === saleTier)?.unit_price ??
          (res.priceTiers ?? []).find((t) => t.tier === "RETAIL")?.unit_price ??
          getTierPrice(res.barcode.product_id, saleTier)
      );
      appendResolvedBarcodeToCart(
        res.barcode,
        res.product ?? undefined,
        tierOverride
      );
    } catch (err) {
      setPosError(
        err instanceof Error ? err.message : "Live barcode lookup failed."
      );
    } finally {
      setServerLookupBusy(false);
    }
  }

  async function addMasterCartonChildrenToCart() {
    if (!masterCartonPrompt) return;
    const { children } = masterCartonPrompt;

    await offlineDB.transaction(
      "rw",
      [offlineDB.barcodes, offlineDB.products, offlineDB.priceTiers],
      async () => {
        for (const child of children) {
          await offlineDB.barcodes.put(child.barcode);
          if (child.product) {
            await offlineDB.products.put(child.product);
          }
          if (child.priceTiers.length > 0) {
            await offlineDB.priceTiers.bulkPut(child.priceTiers);
          }
        }
      }
    );

    for (const child of children) {
      const unitPrice = Number(
        child.priceTiers.find((t) => t.tier === saleTier)?.unit_price ??
          child.priceTiers.find((t) => t.tier === "RETAIL")?.unit_price ??
          getTierPrice(child.barcode.product_id, saleTier)
      );
      appendResolvedBarcodeToCart(
        child.barcode,
        child.product ?? undefined,
        unitPrice
      );
    }

    setMasterCartonPrompt(null);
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

  const isDigitalPaymentMethod =
    paymentMethod === "ESEWA_KHALTI" ||
    paymentMethod === "FONEPAY" ||
    paymentMethod === "CONNECT_IPS";

  async function handleInitiateEsewa() {
    if (totals.grandTotal <= 0) {
      setPosError("Cart total must be greater than Rs. 0 to initiate eSewa.");
      return;
    }
    if (gatewayBusy) return;
    const esewaSig = JSON.stringify({
      channel: "ESEWA",
      orgId: activeSellerOrg.id,
      amount: totals.grandTotal,
      cart: cart.map((c) => ({
        b: c.barcodeId,
        q: c.quantity,
        p: c.unitPrice,
      })),
    });
    const esewaEntry =
      posGatewayIdemEntry?.sig === esewaSig
        ? posGatewayIdemEntry
        : {
            sig: esewaSig,
            key:
              typeof crypto !== "undefined" &&
              typeof crypto.randomUUID === "function"
                ? crypto.randomUUID()
                : `pos-esewa-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
            invoiceNumber: `POS-CART-${Date.now().toString(36).toUpperCase()}`,
          };
    if (posGatewayIdemEntry?.sig !== esewaSig) {
      setPosGatewayIdemEntry(esewaEntry);
    }
    setGatewayBusy("ESEWA");
    setGatewayNotice(null);
    setPosError(null);
    try {
      const res = await fetch("/api/payments/esewa/initiate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: totals.grandTotal,
          purpose: "POS_SALE",
          orgId: activeSellerOrg.id,
          invoiceNumber: esewaEntry.invoiceNumber,
          productName: `${activeSellerOrg.name} POS Sale (${cart.length} item${cart.length === 1 ? "" : "s"})`,
          originUrl: window.location.origin,
          idempotencyKey: esewaEntry.key,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        formUrl?: string;
        fields?: Record<string, string>;
      };

      if (!res.ok || !data.ok || !data.formUrl || !data.fields) {
        setGatewayNotice(
          data.error ??
            "eSewa gateway keys are not configured on this server yet. Use Dynamic Shop QR or record reference manually."
        );
        return;
      }

      submitEsewaHiddenForm(data.formUrl, data.fields);
    } catch (err) {
      setGatewayNotice(
        err instanceof Error ? err.message : "Failed to initiate eSewa."
      );
    } finally {
      setGatewayBusy(null);
    }
  }

  async function handleInitiateKhalti() {
    if (gatewayBusy) return;
    if (totals.grandTotal <= 0) {
      setPosError("Cart total must be greater than Rs. 0 to initiate Khalti.");
      return;
    }
    const khaltiSig = JSON.stringify({
      channel: "KHALTI",
      orgId: activeSellerOrg.id,
      amount: totals.grandTotal,
      cart: cart.map((c) => ({
        b: c.barcodeId,
        q: c.quantity,
        p: c.unitPrice,
      })),
    });
    const khaltiEntry =
      posGatewayIdemEntry?.sig === khaltiSig
        ? posGatewayIdemEntry
        : {
            sig: khaltiSig,
            key:
              typeof crypto !== "undefined" &&
              typeof crypto.randomUUID === "function"
                ? crypto.randomUUID()
                : `pos-khalti-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
            invoiceNumber: `POS-CART-${Date.now().toString(36).toUpperCase()}`,
          };
    if (posGatewayIdemEntry?.sig !== khaltiSig) {
      setPosGatewayIdemEntry(khaltiEntry);
    }
    setGatewayBusy("KHALTI");
    setGatewayNotice(null);
    setPosError(null);
    try {
      const res = await fetch("/api/payments/khalti/initiate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: totals.grandTotal,
          purpose: "POS_SALE",
          orgId: activeSellerOrg.id,
          invoiceNumber: khaltiEntry.invoiceNumber,
          productName: `${activeSellerOrg.name} POS Sale (${cart.length} item${cart.length === 1 ? "" : "s"})`,
          originUrl: window.location.origin,
          idempotencyKey: khaltiEntry.key,
          ...(buyerName.trim() || buyerPhone.trim()
            ? {
                customerInfo: {
                  ...(buyerName.trim() ? { name: buyerName.trim() } : {}),
                  ...(buyerPhone.trim() ? { phone: buyerPhone.trim() } : {}),
                },
              }
            : {}),
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        paymentUrl?: string;
      };

      if (!res.ok || !data.ok || !data.paymentUrl) {
        setGatewayNotice(
          data.error ??
            "Khalti secret key is not configured on this server yet. Use Dynamic Shop QR or record reference manually."
        );
        return;
      }

      window.location.href = data.paymentUrl;
    } catch (err) {
      setGatewayNotice(
        err instanceof Error ? err.message : "Failed to initiate Khalti."
      );
    } finally {
      setGatewayBusy(null);
    }
  }

  async function handleShowDynamicQr(params: {
    amount: number;
    reference: string;
    provider?: "ESEWA" | "KHALTI" | "FONEPAY" | "NEPALPAY" | "DYNAMIC_QR";
    sourceMode: "CART" | "EXPRESS_DISPLAY";
  }) {
    if (gatewayBusy) return;
    if (params.amount <= 0) {
      setGatewayNotice("Amount must be greater than Rs. 0 to generate QR.");
      return;
    }

    const qrSig = JSON.stringify({
      channel: "DYNAMIC_QR",
      orgId: activeSellerOrg.id,
      amount: params.amount,
      provider: params.provider ?? "DYNAMIC_QR",
      reference: params.reference,
    });
    const qrEntry =
      posGatewayIdemEntry?.sig === qrSig
        ? posGatewayIdemEntry
        : {
            sig: qrSig,
            key:
              typeof crypto !== "undefined" &&
              typeof crypto.randomUUID === "function"
                ? crypto.randomUUID()
                : `pos-qr-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
            invoiceNumber: params.reference,
          };
    if (posGatewayIdemEntry?.sig !== qrSig) {
      setPosGatewayIdemEntry(qrEntry);
    }

    setGatewayBusy("QR");
    setGatewayNotice(null);
    try {
      const res = await fetch("/api/payments/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orgId: activeSellerOrg.id,
          merchantProfileOrgId: activeSellerOrg.id,
          amount: params.amount,
          purpose: "POS_SALE",
          providerRail: params.provider ?? "DYNAMIC_QR",
          invoiceNumber: params.reference,
          idempotencyKey: qrEntry.key,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        transactionUuid?: string | null;
        rail?: string;
        merchantName?: string;
        accountId?: string;
        reference?: string;
        qrDataUrl?: string | null;
        payload?: string | null;
        profileMissing?: boolean;
        bankDetails?: {
          bankName?: string | null;
          accountName?: string | null;
          accountNumber?: string | null;
          branch?: string | null;
        } | null;
      };

      if (!res.ok || !data.ok || !data.qrDataUrl || !data.transactionUuid) {
        setGatewayNotice(
          data.error ?? "Unable to generate Dynamic Payment QR."
        );
        return;
      }

      const accountParts = [
        data.rail && data.accountId ? `${data.rail}: ${data.accountId}` : null,
        initialPaymentProfile?.fonepay_merchant_id && data.rail !== "FONEPAY"
          ? `Fonepay: ${initialPaymentProfile.fonepay_merchant_id}`
          : null,
        data.bankDetails?.accountNumber
          ? `Bank: ${data.bankDetails.bankName ?? ""} ${data.bankDetails.accountNumber}`
          : initialPaymentProfile?.bank_account_number
            ? `Bank: ${initialPaymentProfile.bank_name ?? ""} ${initialPaymentProfile.bank_account_number}`
            : null,
      ].filter(Boolean);

      setDynamicQrModal({
        provider: data.rail ?? params.provider ?? "DYNAMIC_QR",
        amount: params.amount,
        reference: data.reference ?? params.reference,
        transactionUuid: data.transactionUuid,
        qrDataUrl: data.qrDataUrl,
        payload: data.payload ?? "",
        merchantName:
          data.merchantName ||
          initialPaymentProfile?.merchant_display_name ||
          activeSellerOrg.name,
        accountSummary:
          accountParts.join(" • ") ||
          `${activeSellerOrg.code} Merchant Counter QR`,
        profileMissing: data.profileMissing,
        sourceMode: params.sourceMode,
      });
    } catch (err) {
      setGatewayNotice(
        err instanceof Error
          ? err.message
          : "Failed to generate Dynamic Payment QR."
      );
    } finally {
      setGatewayBusy(null);
    }
  }

  async function handleConfirmDynamicQrAndCheckout() {
    if (!dynamicQrModal) return;
    const txUuid = dynamicQrModal.transactionUuid;
    const ref = dynamicQrModal.reference;

    try {
      await fetch("/api/payments/status", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          transactionUuid: txUuid,
          status: "COMPLETED",
          gatewayRefId: ref,
          notes: `POS Cart sale payment confirmed (${ref})`,
        }),
      });
    } catch {
      // Proceed with POS sale recording even if status patch is unreachable
    }

    await completeCartCheckout(txUuid);
  }

  async function completeCartCheckout(overridePaymentRef?: string) {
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

    const effectiveRef = (overridePaymentRef ?? paymentRef).trim();
    const combinedNotes = [
      effectiveRef ? `Ref: ${effectiveRef}` : null,
      notes.trim() || null,
    ]
      .filter(Boolean)
      .join(" • ");

    setIsCheckingOut(true);
    try {
      const { receipt } = await recordOfflinePosSale({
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
        notes: combinedNotes || undefined,
        cartItems: cart,
      });

      const onlineNow =
        typeof navigator !== "undefined" ? navigator.onLine : isOnline;

      if (onlineNow) {
        const syncOutcome = await syncQueuedSaleNow(
          activeSellerOrg.id,
          receipt.idempotency_key,
          syncOfflineSalesBatchAction
        );

        if (!syncOutcome.ok) {
          // Server explicitly rejected: Dexie decrement was rolled back; keep cart intact!
          setPosError(
            syncOutcome.error ??
              "Server rejected this sale. Local stock was restored."
          );
          return;
        }

        setCart([]);
        setBuyerName("");
        setBuyerPhone("");
        setBuyerPanVat("");
        setDiscountAmount(0);
        setAmountPaidAtPos("");
        setPaymentRef("");
        setNotes("");
        setDynamicQrModal(null);

        setActiveReceipt({
          ...receipt,
          synced: syncOutcome.synced,
          transaction_id: syncOutcome.transactionId ?? null,
          payment_ref: effectiveRef || null,
        });

        if (syncOutcome.queuedOffline) {
          setSyncMessage(
            "Connection interrupted during sync; sale saved safely in offline queue."
          );
        } else {
          await refreshLiveMetrics();
          router.refresh();
        }
      } else {
        setCart([]);
        setBuyerName("");
        setBuyerPhone("");
        setBuyerPanVat("");
        setDiscountAmount(0);
        setAmountPaidAtPos("");
        setPaymentRef("");
        setNotes("");
        setActiveReceipt({
          ...receipt,
          synced: false,
          payment_ref: effectiveRef || null,
        });
      }
    } catch (err) {
      setPosError(
        err instanceof Error ? err.message : "Failed to record POS transaction."
      );
    } finally {
      setIsCheckingOut(false);
    }
  }

  async function handleCheckoutSubmit(e: React.FormEvent) {
    e.preventDefault();
    await completeCartCheckout();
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
          barcode:
            bc?.barcode_string ?? prod?.sku_code ?? item.barcode_id.slice(0, 8),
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
      transaction_id: sale.id,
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
      settlement_accrued: Number(sale.showroom_settlement_total),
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
    <div className="space-y-4">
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

      {/* Callback Notice Banner (after eSewa / Khalti redirect) */}
      {callbackBanner && (
        <div
          className={cn(
            "no-print flex items-center justify-between rounded-xl border px-4 py-2.5 text-xs font-medium",
            callbackBanner.status === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-amber-200 bg-amber-50 text-amber-900"
          )}
        >
          <span>
            {callbackBanner.provider ? `${callbackBanner.provider}: ` : ""}
            {callbackBanner.message ??
              (callbackBanner.status === "success"
                ? `Digital payment verified (${callbackBanner.tx ?? "OK"}).`
                : `Payment status: ${callbackBanner.status}`)}
          </span>
          <button
            type="button"
            onClick={() => setCallbackBanner(null)}
            className="ml-3 font-semibold hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Top Status, Org Switcher & Sync Bar */}
      <div className="no-print flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2.5">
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

          <div className="text-xs text-slate-600">
            Terminal: <strong className="text-slate-900">{activeSellerOrg.name}</strong>{" "}
            <span className="font-mono text-[11px] text-slate-500">
              ({activeSellerOrg.code} • {ORG_TYPE_LABELS[activeSellerOrg.org_type]})
            </span>
          </div>

          {hydrated && (
            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
              {sellableBarcodes.length} Cached Barcodes
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isHqAdmin && switchableOrgs.length > 1 && (
            <OrgCombobox
              options={switchableOrgOptions}
              value={activeSellerOrg.id}
              onChange={(nextOrgId) => {
                if (nextOrgId && nextOrgId !== activeSellerOrg.id) {
                  router.push(`/pos?orgId=${nextOrgId}`);
                }
              }}
              placeholder="Switch Store / Shop POS..."
              className="w-full sm:w-72"
            />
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

      {/* Live Header Finance & Stock Strip */}
      <div className="no-print grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Available Units
          </p>
          <p className="mt-1 text-xl font-bold tabular-nums text-slate-900">
            {liveMetrics.totalAvailableUnits.toLocaleString("en-IN")}
            <span className="ml-1 text-xs font-medium text-slate-500">pcs</span>
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Today&apos;s Units Sold
          </p>
          <p className="mt-1 text-xl font-bold tabular-nums text-slate-900">
            {liveMetrics.todayUnitsSold.toLocaleString("en-IN")}
            <span className="ml-1 text-xs font-medium text-slate-500">pcs</span>
          </p>
        </div>

        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 shadow-sm">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-800">
            Today&apos;s Revenue
          </p>
          <p className="mt-1 text-xl font-bold tabular-nums text-emerald-700">
            {formatNPR(liveMetrics.todayRevenue)}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            {isShopOrSubDealer ? "Store Payable Due" : "Counter Ledger"}
          </p>
          {isShopOrSubDealer ? (
            <p
              className={cn(
                "mt-1 text-xl font-bold tabular-nums",
                liveMetrics.payableDue > 0
                  ? "text-amber-700"
                  : "text-emerald-700"
              )}
            >
              {formatNPR(liveMetrics.payableDue)}
            </p>
          ) : (
            <p className="mt-1 text-sm font-bold text-slate-900">
              Direct HQ Stock • Rs. 0 Due
            </p>
          )}
        </div>
      </div>

      {/* Mode Switcher */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
        <div className="inline-flex w-full rounded-xl border border-slate-200 bg-slate-100 p-1 sm:w-auto">
          <button
            type="button"
            onClick={() => setPosMode("EXPRESS")}
            className={cn(
              "flex flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs font-bold transition sm:flex-initial",
              posMode === "EXPRESS"
                ? "bg-slate-900 text-white shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            )}
          >
            <Zap className="h-3.5 w-3.5 text-emerald-400" />
            Express QR Scan &amp; Deduct
          </button>
          <button
            type="button"
            onClick={() => setPosMode("CART")}
            className={cn(
              "flex flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs font-bold transition sm:flex-initial",
              posMode === "CART"
                ? "bg-slate-900 text-white shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            )}
          >
            <ShoppingCart className="h-3.5 w-3.5" />
            Full Counter Cart &amp; Billing
            {cart.length > 0 && (
              <span className="rounded-full bg-emerald-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                {cart.length}
              </span>
            )}
          </button>
        </div>

        <p className="text-xs text-slate-500">
          {posMode === "EXPRESS"
            ? "1-scan instant stock deduction & automatic revenue/finance update."
            : "Multi-item billing cart, wholesale/sub-dealer pricing & eSewa/Khalti/QR checkout."}
        </p>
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

      {/* =====================================================================
          MODE 1: EXPRESS QR SCAN & DEDUCT
         ===================================================================== */}
      {posMode === "EXPRESS" && (
        <div className="no-print grid gap-6 lg:grid-cols-12">
          {/* Left: Quick Settings + Camera/Laser/Image Scanner + Tap Stock */}
          <div className="space-y-4 lg:col-span-5">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="mb-3 flex items-center justify-between">
                <p className="text-xs font-bold uppercase tracking-wide text-slate-800">
                  Express Scan Deduction Settings
                </p>
                <span className="rounded bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                  Auto-Deduct Active
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {/* Qty Stepper */}
                <div>
                  <label className="mb-1 block text-[10px] font-semibold uppercase text-slate-500">
                    Qty / Scan
                  </label>
                  <div className="flex h-9 items-center rounded-lg border border-slate-300 bg-white">
                    <button
                      type="button"
                      onClick={() => setExpressQty((q) => Math.max(1, q - 1))}
                      className="flex h-full w-8 items-center justify-center text-slate-600 hover:bg-slate-100"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <input
                      type="number"
                      min={1}
                      value={expressQty}
                      onChange={(e) =>
                        setExpressQty(
                          Math.max(1, Math.floor(Number(e.target.value) || 1))
                        )
                      }
                      className="w-full min-w-0 border-none bg-transparent text-center font-mono text-xs font-bold outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setExpressQty((q) => q + 1)}
                      className="flex h-full w-8 items-center justify-center text-slate-600 hover:bg-slate-100"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Tier */}
                <div>
                  <label className="mb-1 block text-[10px] font-semibold uppercase text-slate-500">
                    Price Tier
                  </label>
                  <select
                    value={expressTier}
                    onChange={(e) =>
                      setExpressTier(e.target.value as PriceTier)
                    }
                    className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs font-medium outline-none focus:border-slate-900"
                  >
                    <option value="RETAIL">Retail</option>
                    <option value="WHOLESALE">Wholesale</option>
                  </select>
                </div>

                {/* Payment Method */}
                <div className="col-span-2 sm:col-span-1">
                  <label className="mb-1 block text-[10px] font-semibold uppercase text-slate-500">
                    Payment
                  </label>
                  <select
                    value={expressPaymentMethod}
                    onChange={(e) =>
                      setExpressPaymentMethod(e.target.value as PaymentMethod)
                    }
                    className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs font-medium outline-none focus:border-slate-900"
                  >
                    <option value="CASH">Cash</option>
                    <option value="FONEPAY">Fonepay QR</option>
                    <option value="ESEWA_KHALTI">eSewa / Khalti</option>
                    <option value="CONNECT_IPS">connectIPS</option>
                    <option value="BANK_TRANSFER">Bank Transfer</option>
                  </select>
                </div>
              </div>

              <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
                <input
                  type="text"
                  value={expressBuyerName}
                  onChange={(e) => setExpressBuyerName(e.target.value)}
                  placeholder="Optional Customer Name"
                  className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs outline-none focus:border-slate-900"
                />
                <input
                  type="text"
                  value={expressPaymentRef}
                  onChange={(e) => setExpressPaymentRef(e.target.value)}
                  placeholder="Optional Digital Ref / Txn ID"
                  className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs outline-none focus:border-slate-900"
                />
              </div>

              <label className="mt-2.5 flex cursor-pointer items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={expressVat13}
                  onChange={(e) => setExpressVat13(e.target.checked)}
                  className="h-3.5 w-3.5 rounded"
                />
                Apply 13% Nepal VAT automatically
              </label>
            </div>

            <CameraBarcodeScanner
              title="Express QR / Barcode Scanner"
              placeholder="Scan SRA-..., QR image, product barcode, or SKU..."
              actionLabel="Deduct"
              onScan={(code, raw) => void handleExpressScan(raw || code)}
            />

            {/* Quick Tap Local Stock for Instant Express Deduct */}
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="mb-2.5 flex items-center justify-between">
                <p className="text-xs font-bold uppercase tracking-wide text-slate-700">
                  Tap Stock to Deduct ({sellableBarcodes.length})
                </p>
                <span className="text-[11px] text-slate-400">
                  -{expressQty} pc / tap
                </span>
              </div>

              <div className="relative mb-2.5">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={stockSearch}
                  onChange={(e) => setStockSearch(e.target.value)}
                  placeholder="Search SKU, product name, or barcode..."
                  className="w-full rounded-lg border border-slate-300 py-1.5 pl-9 pr-3 text-xs outline-none focus:border-slate-900"
                />
              </div>

              <div className="max-h-60 space-y-1.5 overflow-y-auto pr-1">
                {sellableBarcodes.length === 0 ? (
                  <p className="py-5 text-center text-xs text-slate-500">
                    No cached sellable stock matching filter. Scan any barcode
                    above to run live server lookup &amp; deduct.
                  </p>
                ) : (
                  sellableBarcodes.slice(0, 60).map((b) => {
                    const prod = b.product_id
                      ? productById.get(b.product_id)
                      : undefined;
                    const tierPrice = getTierPrice(b.product_id, expressTier);
                    return (
                      <button
                        key={b.id}
                        type="button"
                        disabled={expressProcessing}
                        onClick={() => void handleExpressScan(b.barcode_string)}
                        className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-white px-3 py-2 text-left text-xs transition hover:border-emerald-500 hover:bg-emerald-50/40 disabled:opacity-60"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate font-mono font-bold text-slate-900">
                              {b.barcode_string}
                            </span>
                            {b.status === "IN_TRANSIT" && (
                              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-800">
                                IN TRANSIT
                              </span>
                            )}
                          </div>
                          <p className="truncate text-[11px] text-slate-500">
                            {prod?.name ?? b.sku_code} • Rem:{" "}
                            {b.remaining_quantity}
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

          {/* Right: Live Confirmation Card + Undo + Recent Express Log */}
          <div className="space-y-4 lg:col-span-7">
            {expressProcessing && (
              <div className="flex items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-semibold text-emerald-900">
                <Loader2 className="h-5 w-5 animate-spin text-emerald-600" />
                Deducting stock &amp; updating immutable inventory and finance
                ledgers...
              </div>
            )}

            {expressError && (
              <div className="flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 p-4 text-xs text-red-800">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                <div>
                  <p className="font-bold">Express Scan Rejected</p>
                  <p className="mt-0.5">{expressError}</p>
                </div>
              </div>
            )}

            {expressNotice && (
              <div className="flex items-center justify-between rounded-2xl border border-sky-200 bg-sky-50 px-4 py-3 text-xs font-medium text-sky-900">
                <span>{expressNotice}</span>
                <button
                  type="button"
                  onClick={() => setExpressNotice(null)}
                  className="font-semibold hover:underline"
                >
                  Dismiss
                </button>
              </div>
            )}

            {gatewayNotice && (
              <div className="flex items-center justify-between rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
                <span>{gatewayNotice}</span>
                <button
                  type="button"
                  onClick={() => setGatewayNotice(null)}
                  className="ml-2 font-semibold hover:underline"
                >
                  Dismiss
                </button>
              </div>
            )}

            {lastExpressResult ? (
              <div className="rounded-2xl border-2 border-emerald-400 bg-white p-5 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                  <div className="flex items-center gap-3">
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
                      <PackageCheck className="h-6 w-6" />
                    </div>
                    <div>
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                        <CheckCircle2 className="h-3 w-3" />
                        {lastExpressResult.transactionId
                          ? "Stock Deducted & Finance Updated"
                          : "Queued Offline — Stock Deducted Locally"}
                      </span>
                      <h3 className="mt-1 text-lg font-bold text-slate-900">
                        {lastExpressResult.productName}
                      </h3>
                      <p className="font-mono text-xs text-slate-500">
                        SKU: {lastExpressResult.skuCode} • Barcode:{" "}
                        {lastExpressResult.barcode}
                      </p>
                    </div>
                  </div>

                  <div className="text-right">
                    <p className="text-[11px] font-semibold uppercase text-slate-500">
                      Invoice
                    </p>
                    <p className="font-mono text-sm font-bold text-slate-900">
                      {lastExpressResult.invoiceNumber}
                    </p>
                    {lastExpressResult.autoReceived && (
                      <span className="mt-1 inline-block rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                        Auto-Received from Transit
                      </span>
                    )}
                  </div>
                </div>

                {/* Deduction & Finance Summary Grid */}
                <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <p className="text-[10px] font-bold uppercase text-slate-500">
                      Qty Deducted
                    </p>
                    <p className="mt-1 text-lg font-bold tabular-nums text-red-600">
                      -{lastExpressResult.deductedQty ?? 1}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Barcode rem: {lastExpressResult.remainingOnBarcode ?? 0}
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <p className="text-[10px] font-bold uppercase text-slate-500">
                      Shop Stock Left
                    </p>
                    <p className="mt-1 text-lg font-bold tabular-nums text-slate-900">
                      {lastExpressResult.totalProductAvailableAtOrg ?? 0}
                    </p>
                    <p className="text-[11px] text-slate-500">Total for SKU</p>
                  </div>

                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
                    <p className="text-[10px] font-bold uppercase text-emerald-800">
                      Revenue Added
                    </p>
                    <p className="mt-1 text-lg font-bold tabular-nums text-emerald-700">
                      +{formatNPR(lastExpressResult.totalAmount ?? 0)}
                    </p>
                    <p className="text-[11px] text-emerald-700">
                      Rate: {formatNPR(lastExpressResult.unitPrice ?? 0)}
                      {(lastExpressResult.taxAmount ?? 0) > 0
                        ? ` (+VAT ${formatNPR(lastExpressResult.taxAmount)})`
                        : ""}
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <p className="text-[10px] font-bold uppercase text-slate-500">
                      Store Payable Delta
                    </p>
                    {(lastExpressResult.settlementAccrued ?? 0) > 0 ? (
                      <>
                        <p className="mt-1 text-lg font-bold tabular-nums text-amber-700">
                          +{formatNPR(lastExpressResult.settlementAccrued)}
                        </p>
                        <p className="text-[11px] text-amber-700">
                          Consignment Payable
                        </p>
                      </>
                    ) : (
                      <>
                        <p className="mt-1 text-lg font-bold tabular-nums text-slate-900">
                          Rs. 0.00
                        </p>
                        <p className="text-[11px] text-emerald-700">
                          Own / Self-Stocked
                        </p>
                      </>
                    )}
                  </div>
                </div>

                {/* Action Buttons: Print Receipt, Payment QR, 1-Click Undo */}
                <div className="mt-4 flex flex-wrap items-center gap-2.5">
                  {lastExpressResult.receipt && (
                    <button
                      type="button"
                      onClick={() =>
                        setActiveReceipt(lastExpressResult.receipt!)
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white transition hover:bg-slate-800"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      Print Receipt
                    </button>
                  )}

                  {isOnline && (lastExpressResult.totalAmount ?? 0) > 0 && (
                    <button
                      type="button"
                      disabled={gatewayBusy === "QR"}
                      onClick={() =>
                        void handleShowDynamicQr({
                          amount: lastExpressResult.totalAmount ?? 0,
                          reference:
                            lastExpressResult.invoiceNumber ?? "EXPRESS-POS",
                          provider: "DYNAMIC_QR",
                          sourceMode: "EXPRESS_DISPLAY",
                        })
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
                    >
                      <QrCode className="h-3.5 w-3.5 text-emerald-600" />
                      {gatewayBusy === "QR"
                        ? "Generating QR..."
                        : "Show Payment QR"}
                    </button>
                  )}

                  {lastExpressResult.transactionId && (
                    <button
                      type="button"
                      disabled={
                        undoingTxId === lastExpressResult.transactionId ||
                        undoneTxIds.has(lastExpressResult.transactionId)
                      }
                      onClick={() =>
                        void handleUndoExpressScan(
                          lastExpressResult.transactionId!
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-700 transition hover:bg-red-100 disabled:opacity-50"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      {undoneTxIds.has(lastExpressResult.transactionId)
                        ? "Reversed via RMA"
                        : undoingTxId === lastExpressResult.transactionId
                          ? "Reversing..."
                          : "Undo / Reverse (RMA)"}
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
                  <ScanBarcode className="h-7 w-7" />
                </div>
                <h3 className="mt-3 text-base font-bold text-slate-900">
                  Ready for 1-Scan Auto Deduction
                </h3>
                <p className="mt-1 max-w-md text-xs text-slate-500">
                  Scan a product QR code with your laptop webcam, rear mobile
                  camera, USB laser gun, or upload a QR image. Stock and
                  finance ledgers update immediately.
                </p>
              </div>
            )}

            {/* Session Express Deductions Feed */}
            {expressHistory.length > 0 && (
              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <p className="mb-2.5 text-xs font-bold uppercase tracking-wide text-slate-700">
                  Recent Express Scans This Session ({expressHistory.length})
                </p>
                <div className="space-y-2">
                  {expressHistory.map((item, idx) => {
                    const isUndone = item.transactionId
                      ? undoneTxIds.has(item.transactionId)
                      : false;
                    return (
                      <div
                        key={`${item.invoiceNumber}-${idx}`}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-slate-900">
                              {item.invoiceNumber}
                            </span>
                            <span className="font-semibold text-slate-700">
                              {item.productName}
                            </span>
                            {isUndone && (
                              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                                REVERSED
                              </span>
                            )}
                          </div>
                          <p className="font-mono text-[11px] text-slate-500">
                            {item.barcode} • -{item.deductedQty} pc • Rem:{" "}
                            {item.remainingOnBarcode}
                          </p>
                        </div>

                        <div className="flex items-center gap-2">
                          <span className="font-bold tabular-nums text-emerald-700">
                            {formatNPR(item.totalAmount ?? 0)}
                          </span>
                          {item.receipt && (
                            <button
                              type="button"
                              onClick={() => setActiveReceipt(item.receipt!)}
                              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                            >
                              Receipt
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
          MODE 2: FULL COUNTER CART & BILLING
         ===================================================================== */}
      {posMode === "CART" && (
        <div className="no-print grid gap-6 lg:grid-cols-12">
          {/* Left: Scanner & Local Cached Inventory */}
          <div className="space-y-4 lg:col-span-5">
            <CameraBarcodeScanner
              title="POS Cart Camera & Laser Scanner"
              placeholder="Scan unit, lot, carton, or SKU..."
              actionLabel="Add"
              onScan={(code, raw) => void addScannedBarcodeToCart(raw || code)}
            />

            {serverLookupBusy && (
              <div className="flex items-center gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-medium text-sky-900">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Looking up barcode in live server registry...
              </div>
            )}

            {masterCartonPrompt && (
              <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 shadow-sm">
                <p className="font-bold">
                  Master Carton {masterCartonPrompt.cartonBarcode}
                </p>
                <p className="mt-1 text-amber-900">
                  Contains {masterCartonPrompt.children.length} sellable child
                  unit/lot label(s). Add all units into your billing cart?
                </p>
                <div className="mt-3 flex gap-2">
                  <button
                    type="button"
                    onClick={() => void addMasterCartonChildrenToCart()}
                    className="rounded-lg bg-slate-900 px-3 py-1.5 font-semibold text-white hover:bg-slate-800"
                  >
                    Add All {masterCartonPrompt.children.length} Units to Cart
                  </button>
                  <button
                    type="button"
                    onClick={() => setMasterCartonPrompt(null)}
                    className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 font-semibold text-amber-900 hover:bg-amber-100"
                  >
                    Cancel
                  </button>
                </div>
              </div>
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
                    No sellable barcodes matching filter in{" "}
                    {activeSellerOrg.code}&apos;s local cache. Scan above to
                    fetch live from server.
                  </p>
                ) : (
                  sellableBarcodes.slice(0, 80).map((b) => {
                    const prod = b.product_id
                      ? productById.get(b.product_id)
                      : undefined;
                    const tierPrice = getTierPrice(b.product_id, saleTier);
                    return (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() =>
                          void addScannedBarcodeToCart(b.barcode_string)
                        }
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
                            {prod?.name ?? b.sku_code} • Rem:{" "}
                            {b.remaining_quantity}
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
            onSubmit={handleCheckoutSubmit}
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
                    onClick={() => handleSelectSaleTier(tier)}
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
                <label className="mb-1.5 block text-xs font-semibold uppercase text-teal-900">
                  Target Registered Sub-Dealer
                </label>
                <OrgCombobox
                  options={subDealerOptions}
                  value={buyerOrgId}
                  onChange={setBuyerOrgId}
                  allOptionLabel="Walk-In / Unregistered Sub-Dealer"
                  allOptionValue=""
                  placeholder="Search sub-dealer by name or code..."
                />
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

                    <div className="mt-2 grid grid-cols-2 items-center gap-2 sm:grid-cols-4">
                      <div>
                        <label className="text-[10px] text-slate-500">
                          Qty
                        </label>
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
                  onChange={(e) => {
                    setPaymentMethod(e.target.value as PaymentMethod);
                    setGatewayNotice(null);
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs outline-none focus:border-slate-900"
                >
                  <option value="CASH">Cash</option>
                  <option value="FONEPAY">Fonepay QR</option>
                  <option value="ESEWA_KHALTI">eSewa / Khalti</option>
                  <option value="CONNECT_IPS">connectIPS</option>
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

            {/* Real Digital Payment & Dynamic QR Integration */}
            {isDigitalPaymentMethod && (
              <div className="space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/70 p-3.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-bold text-slate-900">
                    <Wallet className="h-4 w-4 text-indigo-600" />
                    Digital Payment Checkout (
                    {PAYMENT_METHOD_LABELS[paymentMethod]})
                  </div>
                  <div className="flex flex-wrap gap-1.5 text-[10px] font-semibold">
                    <span
                      className={cn(
                        "rounded px-1.5 py-0.5",
                        gatewayStatus.esewaConfigured
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-slate-200 text-slate-700"
                      )}
                    >
                      eSewa: {gatewayStatus.esewaConfigured ? "Ready" : "Keys Unset"}
                    </span>
                    <span
                      className={cn(
                        "rounded px-1.5 py-0.5",
                        gatewayStatus.khaltiConfigured
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-slate-200 text-slate-700"
                      )}
                    >
                      Khalti:{" "}
                      {gatewayStatus.khaltiConfigured ? "Ready" : "Keys Unset"}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={
                      !isOnline ||
                      totals.grandTotal <= 0 ||
                      gatewayBusy !== null
                    }
                    onClick={() => void handleInitiateEsewa()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    {gatewayBusy === "ESEWA"
                      ? "Connecting eSewa..."
                      : "Pay via eSewa"}
                  </button>

                  <button
                    type="button"
                    disabled={
                      !isOnline ||
                      totals.grandTotal <= 0 ||
                      gatewayBusy !== null
                    }
                    onClick={() => void handleInitiateKhalti()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-purple-700 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-purple-800 disabled:opacity-50"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    {gatewayBusy === "KHALTI"
                      ? "Connecting Khalti..."
                      : "Pay via Khalti"}
                  </button>

                  <button
                    type="button"
                    disabled={
                      !isOnline ||
                      totals.grandTotal <= 0 ||
                      gatewayBusy !== null
                    }
                    onClick={() =>
                      void handleShowDynamicQr({
                        amount: totals.grandTotal,
                        reference: `POS-${Date.now().toString(36).toUpperCase()}`,
                        provider:
                          paymentMethod === "FONEPAY"
                            ? "FONEPAY"
                            : "DYNAMIC_QR",
                        sourceMode: "CART",
                      })
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 transition hover:bg-slate-50 disabled:opacity-50"
                  >
                    <QrCode className="h-3.5 w-3.5 text-emerald-600" />
                    {gatewayBusy === "QR"
                      ? "Generating QR..."
                      : "Show Dynamic Payment QR"}
                  </button>
                </div>

                {gatewayNotice && (
                  <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                    {gatewayNotice}
                  </p>
                )}

                <input
                  type="text"
                  value={paymentRef}
                  onChange={(e) => setPaymentRef(e.target.value)}
                  placeholder="Enter Fonepay / eSewa / Khalti / connectIPS Ref ID (Optional)"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs outline-none focus:border-slate-900"
                />
              </div>
            )}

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
                ? isOnline
                  ? "Verifying & Syncing Sale..."
                  : "Recording Offline..."
                : isOnline
                  ? "Complete Sale & Sync Ledger"
                  : "Record Sale Offline (Queue UUIDv7)"}
            </button>
          </form>
        </div>
      )}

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
            {localReceipts.length === 0 &&
            serverOnlyRecentSales.length === 0 ? (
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
                        {s.sale_tier} • {s.buyer_name ?? "Walk-In"} • Synced
                        Server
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
                        {q.payload.sale_tier} • {q.payload.items.length}{" "}
                        line(s) • {toBikramSambat(q.sold_at_device)}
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

      {/* Dynamic Merchant Payment QR Modal */}
      {dynamicQrModal && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                  <QrCode className="h-3 w-3" />
                  Dynamic Merchant Payment QR
                </span>
                <h3 className="mt-1.5 text-lg font-bold text-slate-900">
                  {dynamicQrModal.merchantName}
                </h3>
                <p className="text-xs text-slate-500">
                  {dynamicQrModal.accountSummary}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDynamicQrModal(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {dynamicQrModal.profileMissing && (
              <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                Shop payment profile (eSewa/Khalti/Fonepay/Bank ID) is not yet
                configured in <strong>/settlements</strong>. Configure merchant
                IDs there for direct wallet settlement routing.
              </div>
            )}

            <div className="mt-4 flex flex-col items-center rounded-2xl border border-slate-200 bg-slate-50 p-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={dynamicQrModal.qrDataUrl}
                alt="Dynamic Payment QR"
                className="h-56 w-56 rounded-xl border border-slate-200 bg-white p-2"
              />
              <p className="mt-3 text-2xl font-bold tabular-nums text-emerald-700">
                {formatNPR(dynamicQrModal.amount)}
              </p>
              <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                Ref: {dynamicQrModal.reference} • Tx:{" "}
                {dynamicQrModal.transactionUuid.slice(0, 12)}
              </p>
            </div>

            <div className="mt-4 flex gap-2">
              {dynamicQrModal.sourceMode === "CART" && (
                <button
                  type="button"
                  disabled={isCheckingOut}
                  onClick={() => void handleConfirmDynamicQrAndCheckout()}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  {isCheckingOut
                    ? "Completing Sale..."
                    : "Payment Received — Complete Sale"}
                </button>
              )}
              <button
                type="button"
                onClick={() => setDynamicQrModal(null)}
                className="rounded-xl border border-slate-300 px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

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
                        <span>
                          Grand Total ({activeReceipt.payment_method})
                        </span>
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
                      Thank you for your business! Keep receipt for RMA or
                      warranty.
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
                        {activeSellerOrg.address_detail ?? "Nepal ERP Node"}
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
                        {getCurrentNepalFiscalYear(
                          activeReceipt.sold_at_device
                        )}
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
                        <th className="border border-slate-300 px-2.5 py-2">
                          #
                        </th>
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
                            Invoice header summary only — line breakdown
                            archived.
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
                        <span className="font-medium tabular-nums">
                          {formatNPR(activeReceipt.subtotal_amount)}
                        </span>
                      </div>
                      <div className="flex justify-between text-slate-600">
                        <span>Bill Discount</span>
                        <span className="font-medium tabular-nums">
                          {activeReceipt.discount_amount > 0
                            ? `-${formatNPR(activeReceipt.discount_amount)}`
                            : formatNPR(0)}
                        </span>
                      </div>
                      <div className="flex justify-between text-slate-700">
                        <span>Taxable Amount</span>
                        <span className="font-semibold tabular-nums">
                          {formatNPR(taxableAmount)}
                        </span>
                      </div>
                      <div className="flex justify-between text-slate-700">
                        <span>13% VAT</span>
                        <span className="font-semibold tabular-nums">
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
                        <span className="font-semibold tabular-nums">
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
