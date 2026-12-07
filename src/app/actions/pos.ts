"use server";

import crypto from "node:crypto";
import { revalidatePath } from "next/cache";
import { requireErpSession, type ErpSessionContext } from "@/lib/auth/session";
import {
  getTenantVisibleProductIds,
  isUniqueViolationError,
  normalizeTenantIdempotencyKey,
  sanitizeProductForClient,
} from "@/lib/auth/tenant";
import type { OfflineReceiptRecord } from "@/lib/offline/db";
import { extractBarcodeString } from "@/lib/offline/syncEngine";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  BarcodeRegistryRow,
  BarcodeStatus,
  InventoryEventType,
  Json,
  OfflineSalePayloadInput,
  OfflineSalesBatchResult,
  OrgType,
  OrganizationRow,
  PaymentMethod,
  PriceTier,
  ProductPriceTierRow,
  ProductRow,
} from "@/types/database";

export interface PosLiveMetrics {
  totalAvailableUnits: number;
  todayUnitsSold: number;
  todayRevenue: number;
  payableDue: number;
}

export interface PosBarcodeLookupChild {
  barcode: BarcodeRegistryRow;
  product: ProductRow | null;
  priceTiers: ProductPriceTierRow[];
}

export interface PosBarcodeLookupResult {
  ok: boolean;
  error?: string;
  matchedBy?: "BARCODE" | "SERIAL" | "SKU" | "MASTER_CARTON";
  barcode?: BarcodeRegistryRow | null;
  product?: ProductRow | null;
  priceTiers?: ProductPriceTierRow[];
  childrenIfMasterCarton?: PosBarcodeLookupChild[];
}

export interface QuickScanDeductInput {
  idempotencyKey?: string;
  sellerOrgId: string;
  rawCode: string;
  quantity?: number;
  saleTier?: PriceTier;
  paymentMethod?: PaymentMethod;
  applyVat13?: boolean;
  buyerName?: string | null;
  buyerPhone?: string | null;
  buyerPanVat?: string | null;
  paymentRef?: string | null;
  notes?: string | null;
}

export interface QuickScanDeductResult {
  ok: boolean;
  error?: string;
  idempotentReplay?: boolean;
  invoiceNumber?: string;
  transactionId?: string;
  productId?: string;
  productName?: string;
  skuCode?: string;
  barcode?: string;
  deductedQty?: number;
  remainingOnBarcode?: number;
  barcodeStatus?: BarcodeStatus;
  totalProductAvailableAtOrg?: number;
  unitPrice?: number;
  taxAmount?: number;
  totalAmount?: number;
  settlementAccrued?: number;
  isSelfStocked?: boolean;
  autoReceived?: boolean;
  receipt?: OfflineReceiptRecord;
  barcodeUpdates?: Array<{
    barcodeString: string;
    remainingQuantity: number;
    status: BarcodeStatus;
  }>;
  metrics?: PosLiveMetrics;
}

export interface UndoQuickScanResult {
  ok: boolean;
  error?: string;
  message?: string;
  idempotentReplay?: boolean;
  restoredUnits?: number;
  barcodeUpdates?: Array<{
    barcodeString: string;
    remainingQuantity: number;
    status: BarcodeStatus;
  }>;
  metrics?: PosLiveMetrics;
}

const ALLOWED_POS_ROLES = [
  "SUPER_ADMIN",
  "SHOWROOM_ADMIN",
  "SHOPKEEPER",
  "SUB_DEALER",
] as const;

function getSellableStatusesForOrg(orgType: OrgType): BarcodeStatus[] {
  if (orgType === "SHOWROOM_HQ" || orgType === "REGIONAL_WAREHOUSE") {
    return ["IN_SHOWROOM", "RETURNED", "AT_SHOPKEEPER"];
  }
  if (orgType === "SUB_DEALER") {
    return ["AT_SUB_DEALER", "IN_TRANSIT"];
  }
  return ["AT_SHOPKEEPER", "IN_TRANSIT"];
}

function getRestoredStatusForOrg(orgType: OrgType): BarcodeStatus {
  if (orgType === "SHOWROOM_HQ" || orgType === "REGIONAL_WAREHOUSE") {
    return "IN_SHOWROOM";
  }
  if (orgType === "SUB_DEALER") {
    return "AT_SUB_DEALER";
  }
  return "AT_SHOPKEEPER";
}

function escapeIlikePattern(value: string): string {
  return value.replace(/[%_\\]/g, "\\$&");
}

function getNstDayStartIso(): string {
  const NST_OFFSET_MS = 345 * 60 * 1000;
  const nstNow = new Date(Date.now() + NST_OFFSET_MS);
  const startUtcMs =
    Date.UTC(
      nstNow.getUTCFullYear(),
      nstNow.getUTCMonth(),
      nstNow.getUTCDate()
    ) - NST_OFFSET_MS;
  return new Date(startUtcMs).toISOString();
}

async function authorizeSellerOrg(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  session: ErpSessionContext,
  sellerOrgId: string
): Promise<{
  ok: boolean;
  sellerOrg?: OrganizationRow;
  error?: string;
}> {
  if (
    (session.role === "SHOPKEEPER" || session.role === "SUB_DEALER") &&
    sellerOrgId !== session.orgId
  ) {
    return {
      ok: false,
      error: "Unauthorized: cannot operate POS for another organization.",
    };
  }

  const { data: sellerOrg, error } = await admin
    .from("organizations")
    .select("*")
    .eq("id", sellerOrgId)
    .is("deleted_at", null)
    .eq("is_active", true)
    .maybeSingle();

  if (error || !sellerOrg) {
    return {
      ok: false,
      error: "Seller organization not found or currently inactive.",
    };
  }

  return { ok: true, sellerOrg };
}

async function computePosMetricsInternal(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  sellerOrgId: string
): Promise<PosLiveMetrics> {
  const todayStartIso = getNstDayStartIso();

  const [
    { data: invSnapshots },
    { data: activeProducts },
    { data: todaySales },
    { data: finSnapshots },
    { data: todayUndos },
  ] = await Promise.all([
    admin
      .from("shop_inventory_snapshots")
      .select("product_id, available_qty")
      .eq("org_id", sellerOrgId),
    admin
      .from("products")
      .select("id")
      .is("deleted_at", null)
      .eq("is_active", true),
    admin
      .from("sales_transactions")
      .select("id, total_amount")
      .eq("seller_org_id", sellerOrgId)
      .gte("sold_at_device", todayStartIso),
    admin
      .from("shop_financial_snapshots")
      .select("pending_receivables")
      .eq("shop_org_id", sellerOrgId),
    admin
      .from("inventory_ledger_events")
      .select("idempotency_key, quantity_delta")
      .eq("org_id", sellerOrgId)
      .eq("event_type", "RETURN_FROM_CUSTOMER")
      .gte("server_timestamp", todayStartIso)
      .like("idempotency_key", "UNDO-TX-%"),
  ]);

  const activeProductIds = new Set((activeProducts ?? []).map((p) => p.id));
  const totalAvailableUnits = (invSnapshots ?? []).reduce(
    (sum, s) =>
      activeProductIds.has(s.product_id) ? sum + Number(s.available_qty) : sum,
    0
  );

  const reversedTxIds = new Set<string>();
  let undoneUnits = 0;
  for (const undoEv of todayUndos ?? []) {
    // Key format: UNDO-TX-${txId}-${itemId}
    const parts = undoEv.idempotency_key.split("-");
    if (parts.length >= 7) {
      const txUuid = parts.slice(2, 7).join("-");
      reversedTxIds.add(txUuid);
    }
    undoneUnits += Math.abs(Number(undoEv.quantity_delta));
  }

  const validTodaySales = (todaySales ?? []).filter(
    (s) => !reversedTxIds.has(s.id)
  );
  const todayRevenue = Number(
    validTodaySales
      .reduce((sum, s) => sum + Number(s.total_amount), 0)
      .toFixed(2)
  );

  const todayTxIds = (todaySales ?? []).map((s) => s.id);
  let todayGrossUnits = 0;
  if (todayTxIds.length > 0) {
    const { data: todayItems } = await admin
      .from("sales_transaction_items")
      .select("quantity")
      .in("transaction_id", todayTxIds);
    todayGrossUnits = (todayItems ?? []).reduce(
      (sum, item) => sum + Number(item.quantity),
      0
    );
  }
  const todayUnitsSold = Math.max(0, todayGrossUnits - undoneUnits);

  const payableDue = Number(
    (finSnapshots ?? [])
      .reduce((sum, f) => sum + Number(f.pending_receivables), 0)
      .toFixed(2)
  );

  return {
    totalAvailableUnits,
    todayUnitsSold,
    todayRevenue,
    payableDue,
  };
}

async function resolveOriginCostAndCounterparty(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  sellerOrg: OrganizationRow,
  barcode: BarcodeRegistryRow,
  fallbackSoldPrice: number
): Promise<{
  settlementCost: number;
  counterpartyOrgId: string;
  isSelfStocked: boolean;
}> {
  if (
    sellerOrg.org_type === "SHOWROOM_HQ" ||
    sellerOrg.org_type === "REGIONAL_WAREHOUSE"
  ) {
    const { data: wholesaleTier } = barcode.product_id
      ? await admin
          .from("product_price_tiers")
          .select("unit_price")
          .eq("product_id", barcode.product_id)
          .eq("tier", "WHOLESALE")
          .eq("is_active", true)
          .maybeSingle()
      : { data: null };
    return {
      settlementCost: Number(wholesaleTier?.unit_price ?? fallbackSoldPrice),
      counterpartyOrgId: sellerOrg.id,
      isSelfStocked: true,
    };
  }

  // 1. Check if this barcode arrived via dispatch_manifests to sellerOrg
  const { data: dmiRows } = await admin
    .from("dispatch_manifest_items")
    .select("manifest_id, unit_price, created_at")
    .eq("barcode_id", barcode.id)
    .order("created_at", { ascending: false })
    .limit(10);

  if (dmiRows && dmiRows.length > 0) {
    const manifestIds = dmiRows.map((d) => d.manifest_id);
    const { data: manifests } = await admin
      .from("dispatch_manifests")
      .select("id, from_org_id, to_org_id")
      .in("id", manifestIds)
      .eq("to_org_id", sellerOrg.id);

    const manifestMap = new Map((manifests ?? []).map((m) => [m.id, m]));
    for (const dmi of dmiRows) {
      const m = manifestMap.get(dmi.manifest_id);
      if (m) {
        return {
          settlementCost: Number(dmi.unit_price),
          counterpartyOrgId: m.from_org_id,
          isSelfStocked: false,
        };
      }
    }
  }

  // 2. Check if Sub-Dealer received it via parent Shopkeeper allocation
  if (sellerOrg.org_type === "SUB_DEALER") {
    const { data: stiRows } = await admin
      .from("sales_transaction_items")
      .select("transaction_id, sold_unit_price, created_at")
      .eq("barcode_id", barcode.id)
      .order("created_at", { ascending: false })
      .limit(10);

    if (stiRows && stiRows.length > 0) {
      const txIds = stiRows.map((s) => s.transaction_id);
      const { data: txs } = await admin
        .from("sales_transactions")
        .select("id, seller_org_id, buyer_org_id, is_sub_dealer_allocation")
        .in("id", txIds)
        .eq("buyer_org_id", sellerOrg.id)
        .eq("is_sub_dealer_allocation", true);

      const txMap = new Map((txs ?? []).map((t) => [t.id, t]));
      for (const sti of stiRows) {
        const tx = txMap.get(sti.transaction_id);
        if (tx) {
          return {
            settlementCost: Number(sti.sold_unit_price),
            counterpartyOrgId: tx.seller_org_id,
            isSelfStocked: false,
          };
        }
      }
    }
  }

  // 3. Self-stocked (INITIAL_STOCK minted by shop itself): zero Store HQ payable!
  const { data: wholesaleTier } = barcode.product_id
    ? await admin
        .from("product_price_tiers")
        .select("unit_price")
        .eq("product_id", barcode.product_id)
        .eq("tier", "WHOLESALE")
        .eq("is_active", true)
        .maybeSingle()
    : { data: null };

  return {
    settlementCost: Number(wholesaleTier?.unit_price ?? fallbackSoldPrice),
    counterpartyOrgId: sellerOrg.id,
    isSelfStocked: true,
  };
}

async function inspectSaleNeedsVerifiedTsPath(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  sellerOrg: OrganizationRow,
  sale: OfflineSalePayloadInput
): Promise<boolean> {
  if (
    sellerOrg.org_type === "SHOWROOM_HQ" ||
    sellerOrg.org_type === "REGIONAL_WAREHOUSE"
  ) {
    return true;
  }

  const codes = Array.from(
    new Set(sale.items.map((i) => i.barcode.trim()).filter(Boolean))
  );
  if (codes.length === 0) return true;

  const { data: barcodes } = await admin
    .from("barcode_registry")
    .select("*")
    .in("barcode_string", codes);

  if (!barcodes || barcodes.length !== codes.length) {
    return true;
  }

  for (const bc of barcodes) {
    if (bc.status === "IN_SHOWROOM" || bc.status === "RETURNED") {
      return true;
    }
    const origin = await resolveOriginCostAndCounterparty(
      admin,
      sellerOrg,
      bc,
      0
    );
    if (origin.isSelfStocked) {
      return true;
    }
  }

  return false;
}

async function executeVerifiedPosSale(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  sessionUserId: string,
  sellerOrg: OrganizationRow,
  sale: OfflineSalePayloadInput
): Promise<{
  idempotency_key: string;
  status: "PROCESSED" | "DUPLICATE_IGNORED" | "FAILED";
  transaction_id?: string;
  total_amount?: number;
  showroom_settlement_total?: number;
  error?: string;
}> {
  const idemKey = sale.idempotency_key;
  if (!idemKey) {
    return {
      idempotency_key: "",
      status: "FAILED",
      error: "idempotency_key is required.",
    };
  }

  const { data: existingTx } = await admin
    .from("sales_transactions")
    .select("id, seller_org_id, total_amount, showroom_settlement_total")
    .eq("idempotency_key", idemKey)
    .maybeSingle();

  if (existingTx) {
    if (existingTx.seller_org_id !== sellerOrg.id) {
      return {
        idempotency_key: idemKey,
        status: "FAILED",
        error: "Conflicting idempotency key.",
      };
    }
    return {
      idempotency_key: idemKey,
      status: "DUPLICATE_IGNORED",
      transaction_id: existingTx.id,
      total_amount: Number(existingTx.total_amount),
      showroom_settlement_total: Number(existingTx.showroom_settlement_total),
    };
  }

  if (!sale.items || sale.items.length === 0) {
    return {
      idempotency_key: idemKey,
      status: "FAILED",
      error: "Sale must contain at least one item.",
    };
  }

  const isSubAlloc = Boolean(sale.is_sub_dealer_allocation);
  const buyerOrgId =
    sale.buyer_org_id && sale.buyer_org_id.trim() !== ""
      ? sale.buyer_org_id.trim()
      : null;

  let buyerOrg: OrganizationRow | null = null;
  if (isSubAlloc || buyerOrgId) {
    if (!buyerOrgId) {
      return {
        idempotency_key: idemKey,
        status: "FAILED",
        error: "Select a valid Sub-Dealer buyer organization.",
      };
    }
    if (buyerOrgId === sellerOrg.id) {
      return {
        idempotency_key: idemKey,
        status: "FAILED",
        error: "Seller and buyer organizations cannot be the same.",
      };
    }
    if (sellerOrg.org_type === "SUB_DEALER") {
      return {
        idempotency_key: idemKey,
        status: "FAILED",
        error: "Sub-dealers cannot allocate stock to another organization.",
      };
    }
    const { data: bOrg } = await admin
      .from("organizations")
      .select("*")
      .eq("id", buyerOrgId)
      .is("deleted_at", null)
      .eq("is_active", true)
      .maybeSingle();
    if (!bOrg) {
      return {
        idempotency_key: idemKey,
        status: "FAILED",
        error: "Target sub-dealer organization not found or inactive.",
      };
    }
    if (
      sellerOrg.org_type === "SHOPKEEPER" &&
      (bOrg.org_type !== "SUB_DEALER" || bOrg.parent_org_id !== sellerOrg.id)
    ) {
      return {
        idempotency_key: idemKey,
        status: "FAILED",
        error: "Shopkeepers can only allocate stock to their own linked Sub-Dealers.",
      };
    }
    buyerOrg = bOrg;
  }

  // 1. Pre-flight check every item before touching ledger or barcodes
  const sellableStatuses = getSellableStatusesForOrg(sellerOrg.org_type);
  const requestedQtyByBarcode = new Map<string, number>();
  for (const item of sale.items) {
    const code = item.barcode.trim();
    const qty = Math.floor(Number(item.quantity));
    if (!code || !Number.isFinite(qty) || qty <= 0) {
      return {
        idempotency_key: idemKey,
        status: "FAILED",
        error: `Invalid quantity or barcode in sale payload (${code}).`,
      };
    }
    requestedQtyByBarcode.set(code, (requestedQtyByBarcode.get(code) ?? 0) + qty);
  }

  const uniqueCodes = Array.from(requestedQtyByBarcode.keys());
  const { data: barcodeRows, error: bcErr } = await admin
    .from("barcode_registry")
    .select("*")
    .in("barcode_string", uniqueCodes);

  if (bcErr) {
    return { idempotency_key: idemKey, status: "FAILED", error: bcErr.message };
  }

  const barcodeMap = new Map(
    (barcodeRows ?? []).map((b) => [b.barcode_string, b])
  );

  const productIdsNeeded = new Set<string>();
  const requestedQtyByProduct = new Map<string, number>();
  const autoReceiveQtyByProduct = new Map<string, number>();
  const inTransitBarcodes: BarcodeRegistryRow[] = [];

  for (const [code, totalQty] of requestedQtyByBarcode.entries()) {
    const bc = barcodeMap.get(code);
    if (!bc) {
      return {
        idempotency_key: idemKey,
        status: "FAILED",
        error: `Barcode ${code} not found.`,
      };
    }
    if (bc.barcode_type === "MASTER_CARTON") {
      return {
        idempotency_key: idemKey,
        status: "FAILED",
        error: `Cannot sell Master Carton ${code} directly at POS; scan unit or lot barcodes inside.`,
      };
    }
    if (bc.current_holder_org_id !== sellerOrg.id) {
      return {
        idempotency_key: idemKey,
        status: "FAILED",
        error: `Barcode ${code} was not found in ${sellerOrg.code}'s inventory.`,
      };
    }
    if (!sellableStatuses.includes(bc.status)) {
      return {
        idempotency_key: idemKey,
        status: "FAILED",
        error: `Barcode ${code} is not sellable at ${sellerOrg.code} (status: ${bc.status}).`,
      };
    }
    if (bc.remaining_quantity < totalQty) {
      return {
        idempotency_key: idemKey,
        status: "FAILED",
        error: `Insufficient quantity on barcode ${code} (remaining: ${bc.remaining_quantity}, requested: ${totalQty}).`,
      };
    }
    if (!bc.product_id) {
      return {
        idempotency_key: idemKey,
        status: "FAILED",
        error: `Barcode ${code} is missing an assigned product.`,
      };
    }

    productIdsNeeded.add(bc.product_id);
    requestedQtyByProduct.set(
      bc.product_id,
      (requestedQtyByProduct.get(bc.product_id) ?? 0) + totalQty
    );

    if (bc.status === "IN_TRANSIT") {
      inTransitBarcodes.push(bc);
      autoReceiveQtyByProduct.set(
        bc.product_id,
        (autoReceiveQtyByProduct.get(bc.product_id) ?? 0) + bc.remaining_quantity
      );
    }
  }

  // Check active products and price tiers
  const productIdList = Array.from(productIdsNeeded);
  const [{ data: activeProducts }, { data: tiers }, { data: snapshots }] =
    await Promise.all([
      admin
        .from("products")
        .select("id")
        .in("id", productIdList)
        .is("deleted_at", null)
        .eq("is_active", true),
      admin
        .from("product_price_tiers")
        .select("*")
        .in("product_id", productIdList)
        .eq("is_active", true),
      admin
        .from("shop_inventory_snapshots")
        .select("product_id, available_qty")
        .eq("org_id", sellerOrg.id)
        .in("product_id", productIdList),
    ]);

  const activeProdSet = new Set((activeProducts ?? []).map((p) => p.id));
  const snapshotAvailMap = new Map(
    (snapshots ?? []).map((s) => [s.product_id, Number(s.available_qty)])
  );

  for (const [prodId, reqQty] of requestedQtyByProduct.entries()) {
    if (!activeProdSet.has(prodId)) {
      return {
        idempotency_key: idemKey,
        status: "FAILED",
        error: "One or more scanned products are inactive or archived.",
      };
    }
    const avail = snapshotAvailMap.get(prodId) ?? 0;
    const autoRec = autoReceiveQtyByProduct.get(prodId) ?? 0;
    if (avail + autoRec < reqQty) {
      return {
        idempotency_key: idemKey,
        status: "FAILED",
        error: `Insufficient inventory snapshot for product (available: ${avail + autoRec}, requested: ${reqQty}).`,
      };
    }
  }

  // 2. Auto-Receive-on-Sale Guard for IN_TRANSIT barcodes
  const autoReceivedIds = new Set<string>();
  for (const bc of inTransitBarcodes) {
    const { data: dmiRows } = await admin
      .from("dispatch_manifest_items")
      .select("*")
      .eq("barcode_id", bc.id)
      .eq("status", "DISPATCHED")
      .order("created_at", { ascending: false })
      .limit(5);

    if (!dmiRows || dmiRows.length === 0) continue;

    const { data: manifests } = await admin
      .from("dispatch_manifests")
      .select("*")
      .in(
        "id",
        dmiRows.map((d) => d.manifest_id)
      )
      .eq("to_org_id", sellerOrg.id);

    const manifestMap = new Map((manifests ?? []).map((m) => [m.id, m]));
    const openItem = dmiRows.find((d) => manifestMap.has(d.manifest_id));
    if (!openItem) continue;
    const openManifest = manifestMap.get(openItem.manifest_id)!;

    const receivedStatus: BarcodeStatus =
      sellerOrg.org_type === "SUB_DEALER" ? "AT_SUB_DEALER" : "AT_SHOPKEEPER";

    await admin
      .from("barcode_registry")
      .update({ status: receivedStatus })
      .eq("id", bc.id);

    await admin
      .from("dispatch_manifest_items")
      .update({
        received_qty: openItem.dispatched_qty,
        status: "AUTO_RECEIVED_ON_SALE",
        received_scan_at: sale.sold_at_device,
      })
      .eq("id", openItem.id);

    await admin.from("inventory_ledger_events").insert({
      idempotency_key: `${idemKey}-AUTOREC-${bc.id}`,
      org_id: sellerOrg.id,
      counterparty_org_id: openManifest.from_org_id,
      product_id: bc.product_id!,
      barcode_id: bc.id,
      event_type: "AUTO_RECEIVE_ON_SALE",
      quantity_delta: openItem.dispatched_qty,
      unit_valuation: Number(openItem.unit_price),
      reference_type: "DISPATCH_MANIFEST",
      reference_id: openManifest.id,
      device_timestamp: sale.sold_at_device,
      performed_by: sessionUserId,
      metadata: { manifest_number: openManifest.manifest_number },
    });

    const { count: pendingCnt } = await admin
      .from("dispatch_manifest_items")
      .select("id", { count: "exact", head: true })
      .eq("manifest_id", openManifest.id)
      .eq("status", "DISPATCHED");

    await admin
      .from("dispatch_manifests")
      .update({
        total_received_value:
          Number(openManifest.total_received_value) +
          openItem.dispatched_qty * Number(openItem.unit_price),
        status: (pendingCnt ?? 0) === 0 ? "RECEIVED" : "PARTIALLY_RECEIVED",
        received_at:
          (pendingCnt ?? 0) === 0
            ? new Date().toISOString()
            : openManifest.received_at,
      })
      .eq("id", openManifest.id);

    bc.status = receivedStatus;
    autoReceivedIds.add(bc.id);
  }

  // 3. Insert sales_transactions header
  const invoiceNumber =
    sale.invoice_number && sale.invoice_number.trim() !== ""
      ? sale.invoice_number.trim()
      : `POS-${crypto.randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase()}`;

  const discountAmount = Math.max(0, Number(sale.discount_amount ?? 0));
  const taxAmount = Math.max(0, Number(sale.tax_amount ?? 0));

  const { data: insertedTx, error: txErr } = await admin
    .from("sales_transactions")
    .insert({
      idempotency_key: idemKey,
      invoice_number: invoiceNumber,
      seller_org_id: sellerOrg.id,
      buyer_org_id: buyerOrgId,
      buyer_name: sale.buyer_name ?? null,
      buyer_phone: sale.buyer_phone ?? null,
      buyer_pan_vat: sale.buyer_pan_vat ?? null,
      sale_tier: sale.sale_tier,
      is_sub_dealer_allocation: isSubAlloc,
      subtotal_amount: 0,
      discount_amount: discountAmount,
      tax_amount: taxAmount,
      total_amount: 0,
      showroom_settlement_total: 0,
      payment_method: sale.payment_method,
      amount_paid_at_pos: Math.max(0, Number(sale.amount_paid_at_pos ?? 0)),
      sold_by: sessionUserId,
      sold_at_device: sale.sold_at_device,
      synced_at_server: new Date().toISOString(),
      device_id: sale.device_id ?? null,
      offline_batch_id: sale.offline_batch_id ?? null,
      notes: sale.notes ?? null,
    })
    .select("*")
    .single();

  if (txErr || !insertedTx) {
    if (isUniqueViolationError(txErr)) {
      const { data: raceTx } = await admin
        .from("sales_transactions")
        .select("id, seller_org_id, total_amount, showroom_settlement_total")
        .eq("idempotency_key", idemKey)
        .maybeSingle();
      if (raceTx) {
        if (raceTx.seller_org_id !== sellerOrg.id) {
          return {
            idempotency_key: idemKey,
            status: "FAILED",
            error: "Conflicting idempotency key.",
          };
        }
        return {
          idempotency_key: idemKey,
          status: "DUPLICATE_IGNORED",
          transaction_id: raceTx.id,
          total_amount: Number(raceTx.total_amount),
          showroom_settlement_total: Number(raceTx.showroom_settlement_total),
        };
      }
    }
    return {
      idempotency_key: idemKey,
      status: "FAILED",
      error: txErr?.message ?? "Failed to insert sales transaction.",
    };
  }

  const txId = insertedTx.id;
  const tierMap = new Map<string, number>();
  for (const t of tiers ?? []) {
    tierMap.set(`${t.product_id}:${t.tier}`, Number(t.unit_price));
  }

  // Track mutations for deterministic rollback BEFORE immutable ledger inserts
  const barcodeRollbackList: Array<{
    id: string;
    remaining_quantity: number;
    status: BarcodeStatus;
    current_holder_org_id: string;
  }> = [];
  const createdSplitBarcodeIds: string[] = [];

  const rollbackBeforeLedger = async () => {
    for (const snap of barcodeRollbackList) {
      await admin
        .from("barcode_registry")
        .update({
          remaining_quantity: snap.remaining_quantity,
          status: snap.status,
          current_holder_org_id: snap.current_holder_org_id,
        })
        .eq("id", snap.id);
    }
    if (createdSplitBarcodeIds.length > 0) {
      await admin
        .from("barcode_registry")
        .delete()
        .in("id", createdSplitBarcodeIds);
    }
    await admin.from("sales_transactions").delete().eq("id", txId);
  };

  interface PreparedSaleItem {
    targetBarcodeId: string;
    productId: string;
    qty: number;
    basePrice: number;
    soldPrice: number;
    discUnit: number;
    lineTotal: number;
    settlementCost: number;
    counterpartyOrgId: string;
    autoReceived: boolean;
  }

  const preparedItems: PreparedSaleItem[] = [];
  let txSubtotal = 0;
  let txSettlementTotal = 0;
  const settlementByCounterparty = new Map<string, number>();

  try {
    // 4. Perform conditional atomic barcode updates & splits BEFORE immutable ledger writes
    for (const item of sale.items) {
      const code = item.barcode.trim();
      const qty = Math.floor(Number(item.quantity));
      const { data: liveBc } = await admin
        .from("barcode_registry")
        .select("*")
        .eq("barcode_string", code)
        .single();

      if (!liveBc || liveBc.remaining_quantity < qty) {
        throw new Error(
          `Insufficient stock on barcode ${code} (${liveBc?.remaining_quantity ?? 0} remaining).`
        );
      }

      const basePrice =
        tierMap.get(`${liveBc.product_id}:${sale.sale_tier}`) ??
        tierMap.get(`${liveBc.product_id}:RETAIL`) ??
        0;
      const soldPrice =
        item.sold_unit_price !== undefined
          ? Number(item.sold_unit_price)
          : basePrice;
      const discUnit = Number(item.discount_per_unit ?? 0);
      const lineTotal = Number(
        Math.max(0, (soldPrice - discUnit) * qty).toFixed(2)
      );

      const origin = await resolveOriginCostAndCounterparty(
        admin,
        sellerOrg,
        liveBc,
        soldPrice
      );

      let targetBarcodeId = liveBc.id;

      if (
        isSubAlloc &&
        buyerOrgId &&
        liveBc.tracking_mode === "BATCH_QUANTITY" &&
        qty < liveBc.remaining_quantity
      ) {
        const nextRem = liveBc.remaining_quantity - qty;
        const { data: updatedParent, error: updErr } = await admin
          .from("barcode_registry")
          .update({ remaining_quantity: nextRem })
          .eq("id", liveBc.id)
          .gte("remaining_quantity", qty)
          .select("id")
          .maybeSingle();

        if (updErr || !updatedParent) {
          throw new Error(
            updErr?.message ??
              `Concurrent stock update conflict on barcode ${code}.`
          );
        }

        barcodeRollbackList.push({
          id: liveBc.id,
          remaining_quantity: liveBc.remaining_quantity,
          status: liveBc.status,
          current_holder_org_id: liveBc.current_holder_org_id,
        });

        const { count: splitCount } = await admin
          .from("barcode_registry")
          .select("id", { count: "exact", head: true })
          .eq("batch_id", liveBc.batch_id)
          .eq("sku_code", liveBc.sku_code)
          .like("unit_or_lot_id", `${liveBc.unit_or_lot_id}A%`);

        const splitUnitId = `${liveBc.unit_or_lot_id}A${(splitCount ?? 0) + 1}`;
        const splitRaw = `SRA-${liveBc.province_code}-${liveBc.batch_id}-${liveBc.sku_code}-${splitUnitId}`;
        const { data: hmacData } = await admin.rpc("compute_barcode_hmac", {
          p_payload: splitRaw,
        });
        const splitHmac =
          typeof hmacData === "string" && hmacData.length === 4
            ? hmacData.toUpperCase()
            : crypto
                .createHmac(
                  "sha256",
                  process.env.BARCODE_HMAC_SECRET ||
                    "SRA-NEPAL-ERP-DEFAULT-HMAC-KEY-2083"
                )
                .update(splitRaw)
                .digest("hex")
                .slice(0, 4)
                .toUpperCase();
        const splitBarcode = `${splitRaw}-${splitHmac}`;
        const splitQr = JSON.stringify({
          v: 1,
          type: "BATCH_LOT",
          b: splitBarcode,
          sku: liveBc.sku_code,
          batch: liveBc.batch_id,
          qty,
          allocated_from: liveBc.barcode_string,
        });

        const { data: insertedSplit, error: splitErr } = await admin
          .from("barcode_registry")
          .insert({
            barcode_string: splitBarcode,
            qr_signed_payload: splitQr,
            barcode_type: "BATCH_LOT",
            tracking_mode: "BATCH_QUANTITY",
            product_id: liveBc.product_id,
            province_code: liveBc.province_code,
            batch_id: liveBc.batch_id,
            sku_code: liveBc.sku_code,
            unit_or_lot_id: splitUnitId,
            hmac_checksum: splitHmac,
            initial_quantity: qty,
            remaining_quantity: qty,
            status: "AT_SUB_DEALER",
            current_holder_org_id: buyerOrgId,
            manufactured_at: liveBc.manufactured_at,
            expires_at: liveBc.expires_at,
            created_by: sessionUserId,
          })
          .select("id")
          .single();

        if (splitErr || !insertedSplit) {
          throw new Error(
            splitErr?.message ?? "Failed to create sub-dealer split lot."
          );
        }

        targetBarcodeId = insertedSplit.id;
        createdSplitBarcodeIds.push(insertedSplit.id);
      } else {
        const remAfter = liveBc.remaining_quantity - qty;
        const isFullSubTransfer = remAfter === 0 && isSubAlloc && Boolean(buyerOrgId);
        const nextRem = isFullSubTransfer ? qty : remAfter;
        const nextStatus: BarcodeStatus = isFullSubTransfer
          ? "AT_SUB_DEALER"
          : remAfter === 0
            ? "SOLD"
            : liveBc.status;
        const nextHolder = isFullSubTransfer
          ? buyerOrgId!
          : liveBc.current_holder_org_id;

        const { data: updatedBc, error: updErr } = await admin
          .from("barcode_registry")
          .update({
            remaining_quantity: nextRem,
            status: nextStatus,
            current_holder_org_id: nextHolder,
          })
          .eq("id", liveBc.id)
          .gte("remaining_quantity", qty)
          .select("id")
          .maybeSingle();

        if (updErr || !updatedBc) {
          throw new Error(
            updErr?.message ??
              `Concurrent stock update conflict on barcode ${code}.`
          );
        }

        barcodeRollbackList.push({
          id: liveBc.id,
          remaining_quantity: liveBc.remaining_quantity,
          status: liveBc.status,
          current_holder_org_id: liveBc.current_holder_org_id,
        });
      }

      preparedItems.push({
        targetBarcodeId,
        productId: liveBc.product_id!,
        qty,
        basePrice,
        soldPrice,
        discUnit,
        lineTotal,
        settlementCost: origin.settlementCost,
        counterpartyOrgId: origin.counterpartyOrgId,
        autoReceived: autoReceivedIds.has(liveBc.id),
      });

      txSubtotal = Number((txSubtotal + lineTotal).toFixed(2));
      if (origin.counterpartyOrgId !== sellerOrg.id) {
        const lineSettlement = Number((qty * origin.settlementCost).toFixed(2));
        txSettlementTotal = Number(
          (txSettlementTotal + lineSettlement).toFixed(2)
        );
        settlementByCounterparty.set(
          origin.counterpartyOrgId,
          Number(
            (
              (settlementByCounterparty.get(origin.counterpartyOrgId) ?? 0) +
              lineSettlement
            ).toFixed(2)
          )
        );
      }
    }

    // 5. Insert sales_transaction_items and inventory_ledger_events
    const txItemsInsert = preparedItems.map((pi) => ({
      transaction_id: txId,
      barcode_id: pi.targetBarcodeId,
      product_id: pi.productId,
      quantity: pi.qty,
      base_tier_price: pi.basePrice,
      sold_unit_price: pi.soldPrice,
      discount_per_unit: pi.discUnit,
      line_total: pi.lineTotal,
      showroom_settlement_unit_cost: pi.settlementCost,
      auto_received_on_sale: pi.autoReceived,
    }));

    const { error: itemsErr } = await admin
      .from("sales_transaction_items")
      .insert(txItemsInsert);

    if (itemsErr) {
      throw new Error(itemsErr.message);
    }

    const invEventType: InventoryEventType = isSubAlloc
      ? "SUB_ALLOCATION"
      : sale.sale_tier === "WHOLESALE"
        ? "SALE_WHOLESALE"
        : "SALE_RETAIL";

    for (let idx = 0; idx < preparedItems.length; idx++) {
      const pi = preparedItems[idx];
      const { error: invErr } = await admin
        .from("inventory_ledger_events")
        .insert({
          idempotency_key: `${idemKey}-INV-${pi.targetBarcodeId}-${idx}`,
          org_id: sellerOrg.id,
          counterparty_org_id: buyerOrgId,
          product_id: pi.productId,
          barcode_id: pi.targetBarcodeId,
          event_type: invEventType,
          quantity_delta: -pi.qty,
          unit_valuation: pi.settlementCost,
          reference_type: "SALE_TRANSACTION",
          reference_id: txId,
          device_timestamp: sale.sold_at_device,
          performed_by: sessionUserId,
          metadata: {
            sale_tier: sale.sale_tier,
            auto_received: pi.autoReceived,
          },
        });

      if (invErr) {
        throw new Error(invErr.message);
      }

      if (isSubAlloc && buyerOrgId) {
        const { error: subInvErr } = await admin
          .from("inventory_ledger_events")
          .insert({
            idempotency_key: `${idemKey}-SUBIN-${pi.targetBarcodeId}-${idx}`,
            org_id: buyerOrgId,
            counterparty_org_id: sellerOrg.id,
            product_id: pi.productId,
            barcode_id: pi.targetBarcodeId,
            event_type: "SUB_RECEIVE_IN",
            quantity_delta: pi.qty,
            unit_valuation: pi.soldPrice,
            reference_type: "SALE_TRANSACTION",
            reference_id: txId,
            device_timestamp: sale.sold_at_device,
            performed_by: sessionUserId,
            metadata: { allocated_from: sellerOrg.id },
          });
        if (subInvErr) {
          throw new Error(subInvErr.message);
        }
      }
    }

    const grandTotal = Number(
      Math.max(0, txSubtotal - discountAmount + taxAmount).toFixed(2)
    );

    const { error: updTxErr } = await admin
      .from("sales_transactions")
      .update({
        subtotal_amount: txSubtotal,
        total_amount: grandTotal,
        showroom_settlement_total: txSettlementTotal,
      })
      .eq("id", txId);

    if (updTxErr) {
      throw new Error(updTxErr.message);
    }

    // 6. Post financial_settlements_ledger ONLY for upstream dispatched / allocated stock
    let counterpartyIdx = 0;
    for (const [counterpartyId, amt] of settlementByCounterparty.entries()) {
      if (amt <= 0 || counterpartyId === sellerOrg.id) continue;
      const suffix =
        counterpartyIdx === 0 ? "-FIN-SALE" : `-FIN-SALE-${counterpartyIdx}`;
      counterpartyIdx += 1;

      const { error: finErr } = await admin
        .from("financial_settlements_ledger")
        .insert({
          idempotency_key: `${idemKey}${suffix}`,
          shop_org_id: sellerOrg.id,
          counterparty_org_id: counterpartyId,
          entry_type: isSubAlloc
            ? "SUB_ALLOCATION_DEBIT"
            : "CONSIGNMENT_SALE_DEBIT",
          realized_sold_value_delta: amt,
          unsold_inventory_value_delta: -amt,
          payable_debit_delta:
            sellerOrg.settlement_mode === "CREDIT_WHOLESALE" ? 0 : amt,
          reference_type: "SALE_TRANSACTION",
          reference_id: txId,
          description: `POS ${sale.sale_tier} sale realization (${invoiceNumber})`,
          recorded_by: sessionUserId,
          occurred_at: sale.sold_at_device,
        });
      if (finErr) {
        throw new Error(finErr.message);
      }
    }

    // 7. Track Sub-Dealer payable to parent Shopkeeper if allocated to a Sub-Dealer
    if (isSubAlloc && buyerOrgId && buyerOrg && txSubtotal > 0) {
      const { error: subFinErr } = await admin
        .from("financial_settlements_ledger")
        .insert({
          idempotency_key: `${idemKey}-FIN-SUB`,
          shop_org_id: buyerOrgId,
          counterparty_org_id: sellerOrg.id,
          entry_type: "SUB_ALLOCATION_DEBIT",
          dispatched_value_delta: txSubtotal,
          unsold_inventory_value_delta: txSubtotal,
          payable_debit_delta:
            buyerOrg.settlement_mode === "CREDIT_WHOLESALE" ? txSubtotal : 0,
          reference_type: "SALE_TRANSACTION",
          reference_id: txId,
          description: `Stock allocated from parent shopkeeper (${sellerOrg.name})`,
          recorded_by: sessionUserId,
          occurred_at: sale.sold_at_device,
        });
      if (subFinErr) {
        throw new Error(subFinErr.message);
      }
    }

    return {
      idempotency_key: idemKey,
      status: "PROCESSED",
      transaction_id: txId,
      total_amount: grandTotal,
      showroom_settlement_total: txSettlementTotal,
    };
  } catch (err) {
    await rollbackBeforeLedger();
    return {
      idempotency_key: idemKey,
      status: "FAILED",
      error:
        err instanceof Error ? err.message : "Failed to execute verified POS sale.",
    };
  }
}

function isRpcSchemaOrSignatureBug(
  message?: string | null,
  code?: string | null
): boolean {
  const msg = (message ?? "").toLowerCase();
  const c = (code ?? "").toUpperCase();
  return (
    c === "PGRST202" ||
    c === "42601" ||
    c === "42804" ||
    c === "42P01" ||
    msg.includes("process_offline_sales_batch") ||
    msg.includes("more target columns than expressions") ||
    msg.includes("has more expressions than target columns") ||
    msg.includes("does not exist")
  );
}

async function processSingleSaleWithRpcOrVerified(
  supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>,
  admin: ReturnType<typeof createSupabaseAdminClient>,
  sessionUserId: string,
  sellerOrg: OrganizationRow,
  sale: OfflineSalePayloadInput
): Promise<OfflineSalesBatchResult["results"][number]> {
  const needsTsPath = await inspectSaleNeedsVerifiedTsPath(
    admin,
    sellerOrg,
    sale
  );

  if (!needsTsPath) {
    const { data, error } = await supabase.rpc("process_offline_sales_batch", {
      p_seller_org_id: sellerOrg.id,
      p_sales: [sale] as unknown as Json,
    });

    if (!error && data) {
      const parsed = data as unknown as OfflineSalesBatchResult;
      const outcome = parsed.results?.[0];
      if (outcome) {
        if (
          outcome.status === "PROCESSED" ||
          outcome.status === "DUPLICATE_IGNORED"
        ) {
          return outcome;
        }
        // Live deployed RPC from migration 004 fails inside EXCEPTION WHEN OTHERS
        // with "INSERT has more target columns than expressions"; fall back to
        // executeVerifiedPosSale when the RPC hits that SQL schema mismatch.
        if (!isRpcSchemaOrSignatureBug(outcome.error, null)) {
          return outcome;
        }
      }
    } else if (error && !isRpcSchemaOrSignatureBug(error.message, error.code)) {
      return {
        idempotency_key: sale.idempotency_key,
        status: "FAILED",
        error: error.message,
      };
    }
  }

  return executeVerifiedPosSale(admin, sessionUserId, sellerOrg, sale);
}

function revalidatePosPaths() {
  revalidatePath("/pos");
  revalidatePath("/dashboard");
  revalidatePath("/inventory");
  revalidatePath("/settlements");
  revalidatePath("/catalog");
  revalidatePath("/dispatch");
  revalidatePath("/barcodes");
}

export async function lookupBarcodeForPosAction(
  rawInput: string,
  sellerOrgId: string
): Promise<PosBarcodeLookupResult> {
  const session = await requireErpSession([...ALLOWED_POS_ROLES]);
  const admin = createSupabaseAdminClient();

  const auth = await authorizeSellerOrg(admin, session, sellerOrgId);
  if (!auth.ok || !auth.sellerOrg) {
    return { ok: false, error: auth.error };
  }
  const sellerOrg = auth.sellerOrg;

  const cleanCode = extractBarcodeString(rawInput);
  if (!cleanCode) {
    return { ok: false, error: "Scan or enter a barcode or SKU code." };
  }

  const sellableStatuses = getSellableStatusesForOrg(sellerOrg.org_type);

  // 1. Exact barcode_string lookup
  let matchedBy: PosBarcodeLookupResult["matchedBy"] = "BARCODE";
  let { data: barcode } = await admin
    .from("barcode_registry")
    .select("*")
    .eq("barcode_string", cleanCode)
    .maybeSingle();

  // 2. Fallback: serial_number lookup
  if (!barcode) {
    const { data: serialMatch } = await admin
      .from("barcode_registry")
      .select("*")
      .eq("serial_number", cleanCode)
      .maybeSingle();
    if (serialMatch) {
      barcode = serialMatch;
      matchedBy = "SERIAL";
    }
  }

  // 3. Fallback: active tenant-visible product SKU code -> oldest sellable barcode held by sellerOrg
  if (!barcode) {
    const [{ data: skuMatches }, vis] = await Promise.all([
      admin
        .from("products")
        .select("*")
        .is("deleted_at", null)
        .eq("is_active", true)
        .ilike("sku_code", escapeIlikePattern(cleanCode))
        .limit(10),
      getTenantVisibleProductIds(session, { targetOrgId: sellerOrg.id, admin }),
    ]);

    const matchedProduct = (skuMatches ?? []).find(
      (p) =>
        p.sku_code.trim().toUpperCase() === cleanCode &&
        (vis.isUnrestricted || vis.visibleIds.has(p.id))
    );

    if (matchedProduct) {
      const { data: oldestSkuBarcode } = await admin
        .from("barcode_registry")
        .select("*")
        .eq("current_holder_org_id", sellerOrg.id)
        .eq("product_id", matchedProduct.id)
        .neq("barcode_type", "MASTER_CARTON")
        .in("status", sellableStatuses)
        .gt("remaining_quantity", 0)
        .order("created_at", { ascending: true })
        .limit(1)
        .maybeSingle();

      if (!oldestSkuBarcode) {
        return {
          ok: false,
          error: `Product ${matchedProduct.name} (${matchedProduct.sku_code}) has no sellable stock at ${sellerOrg.code}.`,
        };
      }

      const { data: tiers } = await admin
        .from("product_price_tiers")
        .select("*")
        .eq("product_id", matchedProduct.id)
        .eq("is_active", true);

      return {
        ok: true,
        matchedBy: "SKU",
        barcode: oldestSkuBarcode,
        product: sanitizeProductForClient(matchedProduct),
        priceTiers: tiers ?? [],
        childrenIfMasterCarton: [],
      };
    }

    return {
      ok: false,
      error: `No barcode, serial, or SKU matching "${cleanCode}" was found.`,
    };
  }

  if (barcode.current_holder_org_id !== sellerOrg.id) {
    return {
      ok: false,
      error: `Barcode ${barcode.barcode_string} was not found in ${sellerOrg.code}'s inventory.`,
    };
  }

  // Handle MASTER_CARTON scan: return child unit/lot items inside the carton
  if (barcode.barcode_type === "MASTER_CARTON") {
    const [{ data: children }, { data: cartonProduct }] = await Promise.all([
      admin
        .from("barcode_registry")
        .select("*")
        .eq("parent_pack_barcode_id", barcode.id)
        .eq("current_holder_org_id", sellerOrg.id)
        .in("status", sellableStatuses)
        .gt("remaining_quantity", 0)
        .order("created_at", { ascending: true }),
      barcode.product_id
        ? admin
            .from("products")
            .select("*")
            .eq("id", barcode.product_id)
            .is("deleted_at", null)
            .maybeSingle()
        : Promise.resolve({ data: null }),
    ]);

    const childRows = children ?? [];
    const childProductIds = Array.from(
      new Set(
        [barcode.product_id, ...childRows.map((c) => c.product_id)].filter(
          (id): id is string => Boolean(id)
        )
      )
    );

    const [{ data: childProducts }, { data: childTiers }] =
      childProductIds.length > 0
        ? await Promise.all([
            admin
              .from("products")
              .select("*")
              .in("id", childProductIds)
              .is("deleted_at", null),
            admin
              .from("product_price_tiers")
              .select("*")
              .in("product_id", childProductIds)
              .eq("is_active", true),
          ])
        : [{ data: [] as ProductRow[] }, { data: [] as ProductPriceTierRow[] }];

    const prodMap = new Map((childProducts ?? []).map((p) => [p.id, p]));
    const tiersByProd = new Map<string, ProductPriceTierRow[]>();
    for (const t of childTiers ?? []) {
      const list = tiersByProd.get(t.product_id) ?? [];
      list.push(t);
      tiersByProd.set(t.product_id, list);
    }

    return {
      ok: true,
      matchedBy: "MASTER_CARTON",
      barcode,
      product: cartonProduct ? sanitizeProductForClient(cartonProduct) : null,
      priceTiers: barcode.product_id
        ? (tiersByProd.get(barcode.product_id) ?? [])
        : [],
      childrenIfMasterCarton: childRows.map((child) => {
        const p = child.product_id ? (prodMap.get(child.product_id) ?? null) : null;
        return {
          barcode: child,
          product: p ? sanitizeProductForClient(p) : null,
          priceTiers: child.product_id
            ? (tiersByProd.get(child.product_id) ?? [])
            : [],
        };
      }),
    };
  }

  if (!sellableStatuses.includes(barcode.status)) {
    return {
      ok: false,
      error: `Barcode ${barcode.barcode_string} cannot be sold (status: ${barcode.status}).`,
    };
  }
  if (barcode.remaining_quantity <= 0 || !barcode.product_id) {
    return {
      ok: false,
      error: `No remaining stock left on barcode ${barcode.barcode_string}.`,
    };
  }

  const [{ data: product }, { data: priceTiers }] = await Promise.all([
    admin
      .from("products")
      .select("*")
      .eq("id", barcode.product_id)
      .is("deleted_at", null)
      .eq("is_active", true)
      .maybeSingle(),
    admin
      .from("product_price_tiers")
      .select("*")
      .eq("product_id", barcode.product_id)
      .eq("is_active", true),
  ]);

  if (!product) {
    return {
      ok: false,
      error: `Product for barcode ${barcode.barcode_string} is archived or inactive.`,
    };
  }

  return {
    ok: true,
    matchedBy,
    barcode,
    product: sanitizeProductForClient(product),
    priceTiers: priceTiers ?? [],
    childrenIfMasterCarton: [],
  };
}

export async function syncOfflineSalesBatchAction(
  sellerOrgId: string,
  sales: OfflineSalePayloadInput[]
): Promise<OfflineSalesBatchResult> {
  const session = await requireErpSession([...ALLOWED_POS_ROLES]);
  const admin = createSupabaseAdminClient();

  const auth = await authorizeSellerOrg(admin, session, sellerOrgId);
  if (!auth.ok || !auth.sellerOrg) {
    return {
      processed_count: 0,
      duplicate_count: 0,
      failed_count: sales.length,
      results: sales.map((s) => ({
        idempotency_key: s.idempotency_key,
        status: "FAILED",
        error: auth.error ?? "Unauthorized POS organization.",
      })),
    };
  }

  if (!sales || sales.length === 0) {
    return {
      processed_count: 0,
      duplicate_count: 0,
      failed_count: 0,
      results: [],
    };
  }

  const supabase = await createSupabaseServerClient();
  const orderedSales = [...sales].sort(
    (a, b) =>
      new Date(a.sold_at_device).getTime() -
      new Date(b.sold_at_device).getTime()
  );

  let processedCount = 0;
  let duplicateCount = 0;
  let failedCount = 0;
  const results: OfflineSalesBatchResult["results"] = [];

  for (const sale of orderedSales) {
    const outcome = await processSingleSaleWithRpcOrVerified(
      supabase,
      admin,
      session.user.id,
      auth.sellerOrg,
      sale
    );
    results.push(outcome);
    if (outcome.status === "PROCESSED") processedCount += 1;
    else if (outcome.status === "DUPLICATE_IGNORED") duplicateCount += 1;
    else failedCount += 1;
  }

  revalidatePosPaths();

  return {
    processed_count: processedCount,
    duplicate_count: duplicateCount,
    failed_count: failedCount,
    results,
  };
}

export async function quickScanDeductAction(
  input: QuickScanDeductInput
): Promise<QuickScanDeductResult> {
  const session = await requireErpSession([...ALLOWED_POS_ROLES]);
  const admin = createSupabaseAdminClient();

  const auth = await authorizeSellerOrg(admin, session, input.sellerOrgId);
  if (!auth.ok || !auth.sellerOrg) {
    return { ok: false, error: auth.error };
  }
  const sellerOrg = auth.sellerOrg;

  const cleanCode = extractBarcodeString(input.rawCode);
  if (!cleanCode) {
    return { ok: false, error: "Scan or enter a valid QR / barcode or SKU." };
  }

  const qty = Math.max(1, Math.floor(Number(input.quantity ?? 1)));
  const saleTier: PriceTier = input.saleTier ?? "RETAIL";
  const paymentMethod: PaymentMethod = input.paymentMethod ?? "CASH";
  const applyVat13 = Boolean(input.applyVat13);
  const sellableStatuses = getSellableStatusesForOrg(sellerOrg.org_type);

  const idem = normalizeTenantIdempotencyKey(
    sellerOrg.id,
    input.idempotencyKey,
    "QPOS"
  );
  const idempotencyKey = idem.key;

  if (idem.wasProvided) {
    const { data: existingSale } = await admin
      .from("sales_transactions")
      .select("*")
      .eq("idempotency_key", idempotencyKey)
      .maybeSingle();

    if (existingSale) {
      if (existingSale.seller_org_id !== sellerOrg.id) {
        return { ok: false, error: "Conflicting idempotency key." };
      }
      const metrics = await computePosMetricsInternal(admin, sellerOrg.id);
      return {
        ok: true,
        idempotentReplay: true,
        invoiceNumber: existingSale.invoice_number,
        transactionId: existingSale.id,
        totalAmount: Number(existingSale.total_amount),
        taxAmount: Number(existingSale.tax_amount),
        settlementAccrued: Number(existingSale.showroom_settlement_total),
        isSelfStocked: Number(existingSale.showroom_settlement_total) === 0,
        metrics,
      };
    }
  }

  // Resolve exact barcode or serial first; if not found, check tenant-visible product SKU FIFO
  let { data: directBarcode } = await admin
    .from("barcode_registry")
    .select("*")
    .eq("barcode_string", cleanCode)
    .maybeSingle();

  if (!directBarcode) {
    const { data: serialMatch } = await admin
      .from("barcode_registry")
      .select("*")
      .eq("serial_number", cleanCode)
      .maybeSingle();
    if (serialMatch) directBarcode = serialMatch;
  }

  let selectedBarcodes: Array<{ barcode: BarcodeRegistryRow; takeQty: number }> =
    [];
  let resolvedProduct: ProductRow | null = null;

  if (directBarcode) {
    if (directBarcode.current_holder_org_id !== sellerOrg.id) {
      return {
        ok: false,
        error: `Barcode ${directBarcode.barcode_string} was not found in ${sellerOrg.code}'s inventory.`,
      };
    }
    if (directBarcode.barcode_type === "MASTER_CARTON") {
      return {
        ok: false,
        error: `Master Carton ${directBarcode.barcode_string} cannot be auto-deducted in 1 scan. Scan an individual unit/lot QR or switch to Full Counter Cart to unpack it.`,
      };
    }
    if (!sellableStatuses.includes(directBarcode.status)) {
      return {
        ok: false,
        error: `Barcode ${directBarcode.barcode_string} cannot be sold (status: ${directBarcode.status}).`,
      };
    }
    if (directBarcode.remaining_quantity < qty) {
      return {
        ok: false,
        error: `Insufficient stock on ${directBarcode.barcode_string}: ${directBarcode.remaining_quantity} unit(s) remaining, requested ${qty}.`,
      };
    }
    if (!directBarcode.product_id) {
      return {
        ok: false,
        error: `Barcode ${directBarcode.barcode_string} is missing product linkage.`,
      };
    }

    const { data: prod } = await admin
      .from("products")
      .select("*")
      .eq("id", directBarcode.product_id)
      .is("deleted_at", null)
      .eq("is_active", true)
      .maybeSingle();

    if (!prod) {
      return {
        ok: false,
        error: `Product for barcode ${directBarcode.barcode_string} is inactive or archived.`,
      };
    }

    resolvedProduct = prod;
    selectedBarcodes = [{ barcode: directBarcode, takeQty: qty }];
  } else {
    // Match active tenant-visible product by SKU code
    const [{ data: skuMatches }, vis] = await Promise.all([
      admin
        .from("products")
        .select("*")
        .is("deleted_at", null)
        .eq("is_active", true)
        .ilike("sku_code", escapeIlikePattern(cleanCode))
        .limit(10),
      getTenantVisibleProductIds(session, { targetOrgId: sellerOrg.id, admin }),
    ]);

    const matchedProd = (skuMatches ?? []).find(
      (p) =>
        p.sku_code.trim().toUpperCase() === cleanCode &&
        (vis.isUnrestricted || vis.visibleIds.has(p.id))
    );
    if (!matchedProd) {
      return {
        ok: false,
        error: `Code "${cleanCode}" did not match any active barcode, serial, or SKU.`,
      };
    }

    const { data: candidates } = await admin
      .from("barcode_registry")
      .select("*")
      .eq("current_holder_org_id", sellerOrg.id)
      .eq("product_id", matchedProd.id)
      .neq("barcode_type", "MASTER_CARTON")
      .in("status", sellableStatuses)
      .gt("remaining_quantity", 0)
      .order("created_at", { ascending: true })
      .limit(100);

    let remainingNeeded = qty;
    for (const c of candidates ?? []) {
      if (remainingNeeded <= 0) break;
      const take = Math.min(c.remaining_quantity, remainingNeeded);
      selectedBarcodes.push({ barcode: c, takeQty: take });
      remainingNeeded -= take;
    }

    if (remainingNeeded > 0 || selectedBarcodes.length === 0) {
      const totalFound = (candidates ?? []).reduce(
        (sum, c) => sum + c.remaining_quantity,
        0
      );
      return {
        ok: false,
        error: `Insufficient stock for SKU ${matchedProd.sku_code} at ${sellerOrg.code}: ${totalFound} available, requested ${qty}.`,
      };
    }

    resolvedProduct = matchedProd;
  }

  const { data: tiers } = await admin
    .from("product_price_tiers")
    .select("*")
    .eq("product_id", resolvedProduct.id)
    .eq("is_active", true);

  const unitPrice = Number(
    (tiers ?? []).find((t) => t.tier === saleTier)?.unit_price ??
      (tiers ?? []).find((t) => t.tier === "RETAIL")?.unit_price ??
      0
  );

  const subtotalAmount = Number((unitPrice * qty).toFixed(2));
  const taxAmount = applyVat13 ? Number((subtotalAmount * 0.13).toFixed(2)) : 0;
  const totalAmount = Number((subtotalAmount + taxAmount).toFixed(2));

  const invoiceDigest = crypto
    .createHash("sha256")
    .update(idempotencyKey)
    .digest("hex")
    .slice(0, 12)
    .toUpperCase();
  const invoiceNumber = `POS-${invoiceDigest}`;
  const nowIso = new Date().toISOString();

  const salePayload: OfflineSalePayloadInput = {
    idempotency_key: idempotencyKey,
    invoice_number: invoiceNumber,
    sale_tier: saleTier,
    is_sub_dealer_allocation: false,
    buyer_org_id: null,
    buyer_name: input.buyerName?.trim() || null,
    buyer_phone: input.buyerPhone?.trim() || null,
    buyer_pan_vat: input.buyerPanVat?.trim() || null,
    payment_method: paymentMethod,
    amount_paid_at_pos: totalAmount,
    discount_amount: 0,
    tax_amount: taxAmount,
    sold_at_device: nowIso,
    device_id: "express-pos-scanner",
    notes: input.paymentRef?.trim()
      ? `Ref: ${input.paymentRef.trim()}${input.notes ? ` • ${input.notes}` : ""}`
      : (input.notes ?? undefined),
    items: selectedBarcodes.map((s) => ({
      barcode: s.barcode.barcode_string,
      quantity: s.takeQty,
      sold_unit_price: unitPrice,
      discount_per_unit: 0,
    })),
  };

  const supabase = await createSupabaseServerClient();
  const outcome = await processSingleSaleWithRpcOrVerified(
    supabase,
    admin,
    session.user.id,
    sellerOrg,
    salePayload
  );

  if (outcome.status === "FAILED") {
    return {
      ok: false,
      error: outcome.error ?? "Failed to complete express scan deduction.",
    };
  }

  if (outcome.status === "DUPLICATE_IGNORED") {
    const metrics = await computePosMetricsInternal(admin, sellerOrg.id);
    return {
      ok: true,
      idempotentReplay: true,
      invoiceNumber,
      transactionId: outcome.transaction_id,
      productId: resolvedProduct.id,
      productName: resolvedProduct.name,
      skuCode: resolvedProduct.sku_code,
      totalAmount: Number(outcome.total_amount ?? totalAmount),
      taxAmount,
      settlementAccrued: Number(outcome.showroom_settlement_total ?? 0),
      isSelfStocked: Number(outcome.showroom_settlement_total ?? 0) === 0,
      metrics,
    };
  }

  // Fetch post-deduction state for live UI feedback
  const primaryBarcode = selectedBarcodes[0].barcode;
  const usedBarcodeStrings = selectedBarcodes.map(
    (s) => s.barcode.barcode_string
  );
  const [{ data: updatedBarcodes }, { data: prodSnap }, metrics] =
    await Promise.all([
      admin
        .from("barcode_registry")
        .select("barcode_string, remaining_quantity, status")
        .in("barcode_string", usedBarcodeStrings),
      admin
        .from("shop_inventory_snapshots")
        .select("available_qty")
        .eq("org_id", sellerOrg.id)
        .eq("product_id", resolvedProduct.id)
        .maybeSingle(),
      computePosMetricsInternal(admin, sellerOrg.id),
    ]);

  const updatedPrimary = (updatedBarcodes ?? []).find(
    (b) => b.barcode_string === primaryBarcode.barcode_string
  );

  let totalProductAvailableAtOrg = Number(prodSnap?.available_qty ?? 0);
  if (!prodSnap) {
    const { data: prodBarcodes } = await admin
      .from("barcode_registry")
      .select("remaining_quantity")
      .eq("current_holder_org_id", sellerOrg.id)
      .eq("product_id", resolvedProduct.id)
      .neq("barcode_type", "MASTER_CARTON")
      .in("status", sellableStatuses);
    totalProductAvailableAtOrg = (prodBarcodes ?? []).reduce(
      (sum, b) => sum + b.remaining_quantity,
      0
    );
  }

  const settlementAccrued = Number(outcome.showroom_settlement_total ?? 0);
  const wasAutoReceived = selectedBarcodes.some(
    (s) => s.barcode.status === "IN_TRANSIT"
  );

  const receipt: OfflineReceiptRecord = {
    idempotency_key: idempotencyKey,
    invoice_number: invoiceNumber,
    transaction_id: outcome.transaction_id ?? null,
    seller_org_id: sellerOrg.id,
    seller_org_name: sellerOrg.name,
    sale_tier: saleTier,
    is_sub_dealer_allocation: false,
    buyer_name: salePayload.buyer_name ?? null,
    buyer_phone: salePayload.buyer_phone ?? null,
    buyer_pan_vat: salePayload.buyer_pan_vat ?? null,
    notes: salePayload.notes ?? null,
    payment_method: paymentMethod,
    payment_ref: input.paymentRef?.trim() || null,
    subtotal_amount: subtotalAmount,
    discount_amount: 0,
    tax_amount: taxAmount,
    total_amount: totalAmount,
    amount_paid_at_pos: totalAmount,
    settlement_accrued: settlementAccrued,
    sold_at_device: nowIso,
    synced: true,
    items: selectedBarcodes.map((s) => ({
      barcode: s.barcode.barcode_string,
      sku_code: resolvedProduct.sku_code,
      product_name: resolvedProduct.name,
      quantity: s.takeQty,
      unit_price: unitPrice,
      discount_per_unit: 0,
      line_total: Number((unitPrice * s.takeQty).toFixed(2)),
      auto_received_hint: s.barcode.status === "IN_TRANSIT",
    })),
  };

  revalidatePosPaths();

  return {
    ok: true,
    invoiceNumber,
    transactionId: outcome.transaction_id,
    productId: resolvedProduct.id,
    productName: resolvedProduct.name,
    skuCode: resolvedProduct.sku_code,
    barcode:
      selectedBarcodes.length === 1
        ? primaryBarcode.barcode_string
        : `${primaryBarcode.barcode_string} (+${selectedBarcodes.length - 1})`,
    deductedQty: qty,
    remainingOnBarcode: updatedPrimary?.remaining_quantity ?? 0,
    barcodeStatus: updatedPrimary?.status,
    totalProductAvailableAtOrg,
    unitPrice,
    taxAmount,
    totalAmount,
    settlementAccrued,
    isSelfStocked: settlementAccrued === 0,
    autoReceived: wasAutoReceived,
    receipt,
    barcodeUpdates: (updatedBarcodes ?? []).map((b) => ({
      barcodeString: b.barcode_string,
      remainingQuantity: b.remaining_quantity,
      status: b.status,
    })),
    metrics,
  };
}

export async function undoQuickScanSaleAction(input: {
  sellerOrgId: string;
  transactionId: string;
  reason?: string;
}): Promise<UndoQuickScanResult> {
  const session = await requireErpSession([...ALLOWED_POS_ROLES]);
  const admin = createSupabaseAdminClient();

  const auth = await authorizeSellerOrg(admin, session, input.sellerOrgId);
  if (!auth.ok || !auth.sellerOrg) {
    return { ok: false, error: auth.error };
  }
  const sellerOrg = auth.sellerOrg;

  const { data: tx } = await admin
    .from("sales_transactions")
    .select("*")
    .eq("id", input.transactionId)
    .eq("seller_org_id", sellerOrg.id)
    .maybeSingle();

  if (!tx) {
    return {
      ok: false,
      error: "Sale transaction not found for this organization.",
    };
  }

  if (tx.is_sub_dealer_allocation) {
    return {
      ok: false,
      error:
        "Sub-dealer allocation sales must be returned from /inventory RMA rather than quick undo.",
    };
  }

  const { data: alreadyUndone } = await admin
    .from("inventory_ledger_events")
    .select("id")
    .eq("org_id", sellerOrg.id)
    .like("idempotency_key", `UNDO-TX-${tx.id}-%`)
    .limit(1);

  if (alreadyUndone && alreadyUndone.length > 0) {
    const metrics = await computePosMetricsInternal(admin, sellerOrg.id);
    return {
      ok: true,
      idempotentReplay: true,
      restoredUnits: 0,
      barcodeUpdates: [],
      metrics,
      message: `Invoice ${tx.invoice_number} was already reversed (duplicate request safely ignored).`,
    };
  }

  const { data: txItems } = await admin
    .from("sales_transaction_items")
    .select("*")
    .eq("transaction_id", tx.id);

  if (!txItems || txItems.length === 0) {
    return { ok: false, error: "No line items found on transaction." };
  }

  const restoredStatus = getRestoredStatusForOrg(sellerOrg.org_type);
  const barcodeUpdates: UndoQuickScanResult["barcodeUpdates"] = [];
  let restoredUnits = 0;

  for (const item of txItems) {
    const { data: bc } = await admin
      .from("barcode_registry")
      .select("*")
      .eq("id", item.barcode_id)
      .maybeSingle();

    if (!bc || bc.current_holder_org_id !== sellerOrg.id) continue;

    const { error: invErr } = await admin
      .from("inventory_ledger_events")
      .insert({
        idempotency_key: `UNDO-TX-${tx.id}-${item.id}`,
        org_id: sellerOrg.id,
        counterparty_org_id: null,
        product_id: item.product_id,
        barcode_id: item.barcode_id,
        event_type: "RETURN_FROM_CUSTOMER",
        quantity_delta: item.quantity,
        unit_valuation: Number(item.showroom_settlement_unit_cost),
        reference_type: "CUSTOMER_RMA",
        reference_id: item.barcode_id,
        performed_by: session.user.id,
        metadata: {
          reason: input.reason ?? "Express POS scan undo reversal",
          transaction_id: tx.id,
          invoice_number: tx.invoice_number,
        },
      });

    if (invErr) {
      if (isUniqueViolationError(invErr)) {
        continue;
      }
      return { ok: false, error: invErr.message };
    }

    const nextRem = Math.min(
      bc.initial_quantity,
      bc.remaining_quantity + item.quantity
    );
    await admin
      .from("barcode_registry")
      .update({
        remaining_quantity: nextRem,
        status: restoredStatus,
      })
      .eq("id", bc.id);

    barcodeUpdates.push({
      barcodeString: bc.barcode_string,
      remainingQuantity: nextRem,
      status: restoredStatus,
    });
    restoredUnits += item.quantity;
  }

  // Reverse financial settlement entries ONLY if this sale actually posted upstream payables
  const { data: finRows } = await admin
    .from("financial_settlements_ledger")
    .select("*")
    .eq("reference_type", "SALE_TRANSACTION")
    .eq("reference_id", tx.id)
    .eq("shop_org_id", sellerOrg.id);

  for (const row of finRows ?? []) {
    await admin.from("financial_settlements_ledger").insert({
      idempotency_key: `UNDO-FIN-${tx.id}-${row.id}`,
      shop_org_id: row.shop_org_id,
      counterparty_org_id: row.counterparty_org_id,
      entry_type: "RETURN_CREDIT_NOTE",
      realized_sold_value_delta: -Number(row.realized_sold_value_delta),
      unsold_inventory_value_delta: -Number(row.unsold_inventory_value_delta),
      payable_debit_delta: -Number(row.payable_debit_delta),
      reference_type: "CUSTOMER_RMA",
      reference_id: tx.id,
      description: `Express scan undo credit note for ${tx.invoice_number}`,
      recorded_by: session.user.id,
    });
  }

  const metrics = await computePosMetricsInternal(admin, sellerOrg.id);
  revalidatePosPaths();

  return {
    ok: true,
    restoredUnits,
    barcodeUpdates,
    metrics,
    message: `Reversed ${tx.invoice_number} via Customer RMA (+${restoredUnits} unit${restoredUnits === 1 ? "" : "s"} restored).`,
  };
}

export async function getPosLiveMetricsAction(
  sellerOrgId: string
): Promise<{ ok: boolean; metrics?: PosLiveMetrics; error?: string }> {
  const session = await requireErpSession([...ALLOWED_POS_ROLES]);
  const admin = createSupabaseAdminClient();

  const auth = await authorizeSellerOrg(admin, session, sellerOrgId);
  if (!auth.ok || !auth.sellerOrg) {
    return { ok: false, error: auth.error };
  }

  const metrics = await computePosMetricsInternal(admin, sellerOrgId);
  return { ok: true, metrics };
}
