import { offlineDB, type OfflineReceiptItem, type OfflineReceiptRecord, type OfflineSessionCacheRecord } from "@/lib/offline/db";
import { generateUUIDv7 } from "@/lib/offline/uuidv7";
import type {
  BarcodeRegistryRow,
  OfflineSalePayloadInput,
  OfflineSalesBatchResult,
  OrganizationRow,
  PaymentMethod,
  PriceTier,
  ProductPriceTierRow,
  ProductRow,
} from "@/types/database";

/**
 * Extracts deterministic SRA-... barcode string from either a 1D Code-128
 * scan or a JSON-encoded Signed QR payload.
 */
export function extractBarcodeString(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as { b?: unknown };
      if (typeof parsed.b === "string" && parsed.b.trim() !== "") {
        return parsed.b.trim().toUpperCase();
      }
    } catch {
      // Fall back to trimmed text if not valid JSON
    }
  }
  return trimmed.toUpperCase();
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
      offlineDB.sessionCache,
    ],
    async () => {
      await offlineDB.products.clear();
      if (products.length > 0) {
        await offlineDB.products.bulkPut(products);
      }

      await offlineDB.priceTiers.clear();
      if (priceTiers.length > 0) {
        await offlineDB.priceTiers.bulkPut(priceTiers);
      }

      // Preserve local optimistic decrements for any barcodes still pending sync
      const pendingItems = await offlineDB.syncQueue
        .where("status")
        .anyOf(["PENDING", "FAILED"])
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
): Promise<OfflineReceiptRecord> {
  const nowIso = new Date().toISOString();
  const idempotencyKey = generateUUIDv7();
  const invoiceNumber = `POS-${idempotencyKey.slice(0, 8).toUpperCase()}`;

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

        const nextRem = existing.remaining_quantity - item.quantity;
        const nextStatus =
          nextRem === 0
            ? input.isSubDealerAllocation && input.buyerOrgId
              ? ("AT_SUB_DEALER" as const)
              : ("SOLD" as const)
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
      });

      await offlineDB.offlineReceipts.put(receipt);
    }
  );

  return receipt;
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
            });
          } else {
            failedCount += 1;
            const errMsg = outcome?.error ?? "Unknown server sync failure.";
            errors.push(`${item.payload.invoice_number ?? item.idempotency_key}: ${errMsg}`);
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
