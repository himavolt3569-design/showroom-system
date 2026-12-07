import {
  offlineDB,
  type OfflineReceiptItem,
  type OfflineReceiptRecord,
  type OfflineSessionCacheRecord,
  type PreviousBarcodeCacheState,
} from "@/lib/offline/db";
import { generateUUIDv7 } from "@/lib/offline/uuidv7";
import type {
  BarcodeRegistryRow,
  BarcodeStatus,
  OfflineSalePayloadInput,
  OfflineSalesBatchResult,
  OrganizationRow,
  PaymentMethod,
  PriceTier,
  ProductPriceTierRow,
  ProductRow,
} from "@/types/database";

/**
 * Extracts deterministic SRA-... barcode string, standard product barcode, or
 * SKU code from either a 1D scan or a JSON-encoded Signed QR payload.
 */
export function extractBarcodeString(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (!trimmed) return "";

  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as {
        b?: unknown;
        barcode?: unknown;
        sku?: unknown;
      };
      const candidate =
        typeof parsed.b === "string" && parsed.b.trim() !== ""
          ? parsed.b
          : typeof parsed.barcode === "string" && parsed.barcode.trim() !== ""
            ? parsed.barcode
            : typeof parsed.sku === "string" && parsed.sku.trim() !== ""
              ? parsed.sku
              : null;
      if (candidate) {
        return candidate.trim().toUpperCase();
      }
    } catch {
      // Fall back to trimmed text if not valid JSON
    }
  }
  return trimmed.toUpperCase();
}

export async function clearOfflineStoreForSignOut(): Promise<void> {
  await offlineDB.transaction(
    "rw",
    [
      offlineDB.products,
      offlineDB.priceTiers,
      offlineDB.barcodes,
      offlineDB.subDealers,
      offlineDB.syncQueue,
      offlineDB.offlineReceipts,
      offlineDB.sessionCache,
    ],
    async () => {
      await Promise.all([
        offlineDB.products.clear(),
        offlineDB.priceTiers.clear(),
        offlineDB.barcodes.clear(),
        offlineDB.subDealers.clear(),
        offlineDB.syncQueue.clear(),
        offlineDB.offlineReceipts.clear(),
        offlineDB.sessionCache.clear(),
      ]);
    }
  );
}

export async function hydrateOfflineStore(params: {
  products: ProductRow[];
  priceTiers: ProductPriceTierRow[];
  barcodes: BarcodeRegistryRow[];
  subDealers: OrganizationRow[];
  sessionCache: OfflineSessionCacheRecord;
}): Promise<void> {
  const { products, priceTiers, barcodes, subDealers, sessionCache } = params;

  await offlineDB.transaction(
    "rw",
    [
      offlineDB.products,
      offlineDB.priceTiers,
      offlineDB.barcodes,
      offlineDB.subDealers,
      offlineDB.syncQueue,
      offlineDB.offlineReceipts,
      offlineDB.sessionCache,
    ],
    async () => {
      const existingSessions = await offlineDB.sessionCache.toArray();
      const switchedTenantOrUser = existingSessions.some(
        (s) =>
          s.org_id !== sessionCache.org_id || s.user_id !== sessionCache.user_id
      );

      if (switchedTenantOrUser) {
        await offlineDB.sessionCache.clear();
        await offlineDB.offlineReceipts.clear();
        await offlineDB.syncQueue
          .where("seller_org_id")
          .notEqual(sessionCache.org_id)
          .delete();
      }

      await offlineDB.products.clear();
      if (products.length > 0) {
        await offlineDB.products.bulkPut(products);
      }

      await offlineDB.priceTiers.clear();
      if (priceTiers.length > 0) {
        await offlineDB.priceTiers.bulkPut(priceTiers);
      }

      // Preserve local optimistic decrements ONLY for this active seller org's pending queue
      const pendingItems = await offlineDB.syncQueue
        .where("seller_org_id")
        .equals(sessionCache.org_id)
        .filter((q) => q.status === "PENDING" || q.status === "FAILED")
        .toArray();
      const pendingBarcodeUsage = new Map<string, number>();
      for (const q of pendingItems) {
        for (const item of q.payload.items) {
          pendingBarcodeUsage.set(
            item.barcode,
            (pendingBarcodeUsage.get(item.barcode) ?? 0) + item.quantity
          );
        }
      }

      const mergedBarcodes = barcodes.map((b) => {
        const used = pendingBarcodeUsage.get(b.barcode_string) ?? 0;
        if (used <= 0) return b;
        const nextRemaining = Math.max(0, b.remaining_quantity - used);
        return {
          ...b,
          remaining_quantity: nextRemaining,
          status: nextRemaining === 0 ? ("SOLD" as const) : b.status,
        };
      });

      await offlineDB.barcodes.clear();
      if (mergedBarcodes.length > 0) {
        await offlineDB.barcodes.bulkPut(mergedBarcodes);
      }

      await offlineDB.subDealers.clear();
      if (subDealers.length > 0) {
        await offlineDB.subDealers.bulkPut(subDealers);
      }

      await offlineDB.sessionCache.put(sessionCache);
    }
  );
}

export interface CreateOfflineSaleInput {
  sellerOrgId: string;
  sellerOrgName: string;
  saleTier: PriceTier;
  isSubDealerAllocation: boolean;
  buyerOrgId?: string | null;
  buyerName?: string | null;
  buyerPhone?: string | null;
  buyerPanVat?: string | null;
  paymentMethod: PaymentMethod;
  amountPaidAtPos: number;
  discountAmount: number;
  applyVat13: boolean;
  notes?: string;
  cartItems: Array<{
    barcodeId: string;
    barcode: string;
    productId: string;
    skuCode: string;
    productName: string;
    quantity: number;
    unitPrice: number;
    discountPerUnit: number;
    autoReceivedHint: boolean;
  }>;
}

export async function recordOfflinePosSale(
  input: CreateOfflineSaleInput
): Promise<{
  receipt: OfflineReceiptRecord;
  payload: OfflineSalePayloadInput;
}> {
  const nowIso = new Date().toISOString();
  const idempotencyKey = generateUUIDv7();
  const invoiceNumber = `POS-${idempotencyKey.replace(/-/g, "").slice(-12).toUpperCase()}`;

  const receiptItems: OfflineReceiptItem[] = input.cartItems.map((c) => {
    const netUnit = Math.max(0, c.unitPrice - c.discountPerUnit);
    return {
      barcode: c.barcode,
      sku_code: c.skuCode,
      product_name: c.productName,
      quantity: c.quantity,
      unit_price: c.unitPrice,
      discount_per_unit: c.discountPerUnit,
      line_total: Number((netUnit * c.quantity).toFixed(2)),
      auto_received_hint: c.autoReceivedHint,
    };
  });

  const subtotalAmount = Number(
    receiptItems.reduce((sum, i) => sum + i.line_total, 0).toFixed(2)
  );
  const taxableBase = Math.max(0, subtotalAmount - input.discountAmount);
  const taxAmount = input.applyVat13
    ? Number((taxableBase * 0.13).toFixed(2))
    : 0;
  const totalAmount = Number((taxableBase + taxAmount).toFixed(2));

  const payload: OfflineSalePayloadInput = {
    idempotency_key: idempotencyKey,
    invoice_number: invoiceNumber,
    sale_tier: input.saleTier,
    is_sub_dealer_allocation: input.isSubDealerAllocation,
    buyer_org_id: input.buyerOrgId ?? null,
    buyer_name: input.buyerName ?? null,
    buyer_phone: input.buyerPhone ?? null,
    buyer_pan_vat: input.buyerPanVat ?? null,
    payment_method: input.paymentMethod,
    amount_paid_at_pos: input.amountPaidAtPos,
    discount_amount: input.discountAmount,
    tax_amount: taxAmount,
    sold_at_device: nowIso,
    device_id:
      typeof navigator !== "undefined"
        ? navigator.userAgent.slice(0, 64)
        : "browser-pos",
    notes: input.notes,
    items: input.cartItems.map((c) => ({
      barcode: c.barcode,
      quantity: c.quantity,
      sold_unit_price: c.unitPrice,
      discount_per_unit: c.discountPerUnit,
    })),
  };

  const receipt: OfflineReceiptRecord = {
    idempotency_key: idempotencyKey,
    invoice_number: invoiceNumber,
    seller_org_id: input.sellerOrgId,
    seller_org_name: input.sellerOrgName,
    sale_tier: input.saleTier,
    is_sub_dealer_allocation: input.isSubDealerAllocation,
    buyer_name: input.buyerName ?? null,
    buyer_phone: input.buyerPhone ?? null,
    buyer_pan_vat: input.buyerPanVat ?? null,
    notes: input.notes ?? null,
    payment_method: input.paymentMethod,
    subtotal_amount: subtotalAmount,
    discount_amount: input.discountAmount,
    tax_amount: taxAmount,
    total_amount: totalAmount,
    amount_paid_at_pos: input.amountPaidAtPos,
    sold_at_device: nowIso,
    synced: false,
    items: receiptItems,
  };

  await offlineDB.transaction(
    "rw",
    [offlineDB.barcodes, offlineDB.syncQueue, offlineDB.offlineReceipts],
    async () => {
      const previousStates: PreviousBarcodeCacheState[] = [];

      for (const item of input.cartItems) {
        const existing = await offlineDB.barcodes.get(item.barcodeId);
        if (!existing) {
          throw new Error(`Barcode ${item.barcode} missing from local cache.`);
        }
        if (existing.remaining_quantity < item.quantity) {
          throw new Error(
            `Insufficient local stock on ${item.barcode} (${existing.remaining_quantity} left).`
          );
        }

        previousStates.push({
          barcode_id: existing.id,
          status: existing.status,
          remaining_quantity: existing.remaining_quantity,
        });

        const nextRem = existing.remaining_quantity - item.quantity;
        const nextStatus: BarcodeStatus =
          nextRem === 0
            ? input.isSubDealerAllocation && input.buyerOrgId
              ? "AT_SUB_DEALER"
              : "SOLD"
            : existing.status;

        await offlineDB.barcodes.update(existing.id, {
          remaining_quantity: nextRem,
          status: nextStatus,
        });
      }

      await offlineDB.syncQueue.put({
        idempotency_key: idempotencyKey,
        seller_org_id: input.sellerOrgId,
        sold_at_device: nowIso,
        status: "PENDING",
        attempts: 0,
        last_error: null,
        synced_at: null,
        payload,
        previous_states: previousStates,
      });

      await offlineDB.offlineReceipts.put(receipt);
    }
  );

  return { receipt, payload };
}

/**
 * Rolls back a local Dexie POS decrement and queue entry if an online checkout
 * was explicitly rejected by the server.
 */
export async function rollbackOfflinePosSale(
  idempotencyKey: string
): Promise<void> {
  await offlineDB.transaction(
    "rw",
    [offlineDB.barcodes, offlineDB.syncQueue, offlineDB.offlineReceipts],
    async () => {
      const queued = await offlineDB.syncQueue.get(idempotencyKey);
      if (queued?.previous_states && queued.previous_states.length > 0) {
        for (const prev of queued.previous_states) {
          await offlineDB.barcodes.update(prev.barcode_id, {
            remaining_quantity: prev.remaining_quantity,
            status: prev.status,
          });
        }
      } else if (queued) {
        for (const item of queued.payload.items) {
          const existing = await offlineDB.barcodes
            .where("barcode_string")
            .equals(item.barcode)
            .first();
          if (existing) {
            await offlineDB.barcodes.update(existing.id, {
              remaining_quantity: existing.remaining_quantity + item.quantity,
              status:
                existing.status === "SOLD" ? "AT_SHOPKEEPER" : existing.status,
            });
          }
        }
      }

      await offlineDB.syncQueue.delete(idempotencyKey);
      await offlineDB.offlineReceipts.delete(idempotencyKey);
    }
  );
}

/**
 * Syncs a single freshly created sale immediately while online. If the server
 * rejects it with a business error, rolls back the local Dexie stock decrement
 * and returns the exact server error. If a network drop happens mid-flight,
 * leaves it safely queued in IndexedDB for later sync.
 */
export async function syncQueuedSaleNow(
  sellerOrgId: string,
  idempotencyKey: string,
  syncBatchRpc: (
    sellerOrgId: string,
    sales: OfflineSalePayloadInput[]
  ) => Promise<OfflineSalesBatchResult>
): Promise<{
  ok: boolean;
  synced: boolean;
  queuedOffline: boolean;
  transactionId?: string;
  error?: string;
}> {
  const item = await offlineDB.syncQueue.get(idempotencyKey);
  if (!item) {
    return {
      ok: false,
      synced: false,
      queuedOffline: false,
      error: "Queued sale record missing.",
    };
  }

  let result: OfflineSalesBatchResult;
  try {
    result = await syncBatchRpc(sellerOrgId, [item.payload]);
  } catch (err) {
    return {
      ok: true,
      synced: false,
      queuedOffline: true,
      error:
        err instanceof Error
          ? err.message
          : "Network unreachable; sale saved to offline queue.",
    };
  }

  const outcome = result.results.find(
    (r) => r.idempotency_key === idempotencyKey
  );

  if (
    outcome &&
    (outcome.status === "PROCESSED" || outcome.status === "DUPLICATE_IGNORED")
  ) {
    const nowIso = new Date().toISOString();
    await offlineDB.transaction(
      "rw",
      [offlineDB.syncQueue, offlineDB.offlineReceipts],
      async () => {
        await offlineDB.syncQueue.update(idempotencyKey, {
          status: "SYNCED",
          attempts: item.attempts + 1,
          last_error: null,
          synced_at: nowIso,
        });
        await offlineDB.offlineReceipts.update(idempotencyKey, {
          synced: true,
          transaction_id: outcome.transaction_id ?? null,
        });
      }
    );
    return {
      ok: true,
      synced: true,
      queuedOffline: false,
      transactionId: outcome.transaction_id,
    };
  }

  const errMsg = outcome?.error ?? "Server rejected POS sale.";
  await rollbackOfflinePosSale(idempotencyKey);
  return {
    ok: false,
    synced: false,
    queuedOffline: false,
    error: errMsg,
  };
}

/**
 * Updates local IndexedDB barcode cache & receipt history after a direct
 * online server action (Express QR Scan & Deduct or Undo).
 */
export async function applyVerifiedServerCacheUpdate(params: {
  barcodeUpdates: Array<{
    barcodeString: string;
    remainingQuantity: number;
    status: BarcodeStatus;
  }>;
  receipt?: OfflineReceiptRecord;
}): Promise<void> {
  await offlineDB.transaction(
    "rw",
    [offlineDB.barcodes, offlineDB.offlineReceipts],
    async () => {
      for (const upd of params.barcodeUpdates) {
        const existing = await offlineDB.barcodes
          .where("barcode_string")
          .equals(upd.barcodeString)
          .first();
        if (existing) {
          await offlineDB.barcodes.update(existing.id, {
            remaining_quantity: upd.remainingQuantity,
            status: upd.status,
          });
        }
      }
      if (params.receipt) {
        await offlineDB.offlineReceipts.put(params.receipt);
      }
    }
  );
}

export async function flushPendingSalesQueue(
  sellerOrgId: string,
  syncBatchRpc: (
    sellerOrgId: string,
    sales: OfflineSalePayloadInput[]
  ) => Promise<OfflineSalesBatchResult>
): Promise<{
  syncedCount: number;
  failedCount: number;
  errors: string[];
}> {
  const queued = await offlineDB.syncQueue
    .where("seller_org_id")
    .equals(sellerOrgId)
    .filter((item) => item.status === "PENDING" || item.status === "FAILED")
    .sortBy("sold_at_device");

  if (queued.length === 0) {
    return { syncedCount: 0, failedCount: 0, errors: [] };
  }

  let syncedCount = 0;
  let failedCount = 0;
  const errors: string[] = [];
  const CHUNK_SIZE = 25;

  for (let i = 0; i < queued.length; i += CHUNK_SIZE) {
    const chunk = queued.slice(i, i + CHUNK_SIZE);
    const result = await syncBatchRpc(
      sellerOrgId,
      chunk.map((c) => c.payload)
    );

    const nowIso = new Date().toISOString();
    const byKey = new Map(
      result.results.map((r) => [r.idempotency_key, r])
    );

    await offlineDB.transaction(
      "rw",
      [offlineDB.syncQueue, offlineDB.offlineReceipts],
      async () => {
        for (const item of chunk) {
          const outcome = byKey.get(item.idempotency_key);
          if (
            outcome &&
            (outcome.status === "PROCESSED" ||
              outcome.status === "DUPLICATE_IGNORED")
          ) {
            syncedCount += 1;
            await offlineDB.syncQueue.update(item.idempotency_key, {
              status: "SYNCED",
              attempts: item.attempts + 1,
              last_error: null,
              synced_at: nowIso,
            });
            await offlineDB.offlineReceipts.update(item.idempotency_key, {
              synced: true,
              transaction_id: outcome.transaction_id ?? null,
            });
          } else {
            failedCount += 1;
            const errMsg = outcome?.error ?? "Unknown server sync failure.";
            errors.push(
              `${item.payload.invoice_number ?? item.idempotency_key}: ${errMsg}`
            );
            await offlineDB.syncQueue.update(item.idempotency_key, {
              status: "FAILED",
              attempts: item.attempts + 1,
              last_error: errMsg,
            });
          }
        }
      }
    );
  }

  return { syncedCount, failedCount, errors };
}
