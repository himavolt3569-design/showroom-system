"use server";

import { createHmac } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireErpSession } from "@/lib/auth/session";
import {
  assertProductAccess,
  getTenantScope,
  isUniqueViolationError,
  normalizeTenantIdempotencyKey,
  sanitizeProductForClient,
} from "@/lib/auth/tenant";
import { extractBarcodeString } from "@/lib/offline/syncEngine";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  BarcodeRegistryRow,
  BarcodeStatus,
  DispatchManifestRow,
  InventoryLedgerEventRow,
  OrganizationRow,
  OrgType,
  ProductRow,
  SalesTransactionRow,
} from "@/types/database";

export type StockAdjustmentType =
  | "STOCK_IN"
  | "CYCLE_COUNT_ADD"
  | "CYCLE_COUNT_DEDUCT";

export interface AdjustStockActionResult {
  ok: boolean;
  error?: string;
  message?: string;
  idempotentReplay?: boolean;
  barcodeString?: string;
  newAvailableQty?: number;
}

export interface ReturnActionResult {
  ok: boolean;
  error?: string;
  message?: string;
  idempotentReplay?: boolean;
}

export interface BarcodeForensicsResult {
  ok: boolean;
  error?: string;
  scannedCode: string;
  hmacValid: boolean;
  expectedHmac: string | null;
  barcode: BarcodeRegistryRow | null;
  product: ProductRow | null;
  holderOrg: OrganizationRow | null;
  parentCarton: BarcodeRegistryRow | null;
  manifests: Array<{
    manifest: DispatchManifestRow;
    fromOrgName: string;
    toOrgName: string;
    dispatchedQty: number;
    receivedQty: number;
    damagedQty: number;
    shortQty: number;
    unitPrice: number;
  }>;
  sales: Array<{
    tx: SalesTransactionRow;
    sellerOrgName: string;
    quantity: number;
    soldUnitPrice: number;
    autoReceived: boolean;
  }>;
  ledgerEvents: Array<
    InventoryLedgerEventRow & {
      orgName: string;
      counterpartyOrgName: string | null;
    }
  >;
}

const PROVINCE_CODE_BY_ID: Record<number, string> = {
  1: "KOS",
  2: "MAD",
  3: "BAG",
  4: "GAN",
  5: "LUM",
  6: "KAR",
  7: "SUD",
};

const adjustStockSchema = z.object({
  orgId: z.string().uuid("Select a valid organization."),
  productId: z.string().uuid("Select a valid product SKU."),
  adjustmentType: z.enum([
    "STOCK_IN",
    "CYCLE_COUNT_ADD",
    "CYCLE_COUNT_DEDUCT",
  ]),
  quantity: z.coerce
    .number()
    .int()
    .positive("Quantity must be at least 1.")
    .max(50000, "Quantity cannot exceed 50,000 per adjustment."),
  barcode: z.string().trim().optional().nullable(),
  unitValuation: z
    .union([z.coerce.number().min(0), z.literal(""), z.null(), z.undefined()])
    .optional(),
  reason: z
    .string()
    .trim()
    .min(3, "Mandatory audit reason must be at least 3 characters.")
    .max(300, "Audit reason must be at most 300 characters."),
});

const returnSchema = z.object({
  barcode: z.string().trim().min(4, "Enter or scan a valid barcode."),
  returnType: z.enum([
    "RETURN_TO_SHOWROOM",
    "RETURN_FROM_CUSTOMER",
    "DAMAGE_QUARANTINE",
  ]),
  quantity: z.coerce.number().int().positive("Quantity must be at least 1."),
  isDefective: z.boolean(),
  reason: z.string().trim().max(300).optional(),
});

function statusForOrgType(orgType: OrgType): BarcodeStatus {
  if (orgType === "SHOPKEEPER") return "AT_SHOPKEEPER";
  if (orgType === "SUB_DEALER") return "AT_SUB_DEALER";
  return "IN_SHOWROOM";
}

function revalidateInventoryPaths(): void {
  revalidatePath("/inventory");
  revalidatePath("/barcodes");
  revalidatePath("/catalog");
  revalidatePath("/dashboard");
  revalidatePath("/settlements");
  revalidatePath("/pos");
  revalidatePath("/dispatch");
}

async function mintAdjustmentBarcodes(params: {
  admin: ReturnType<typeof createSupabaseAdminClient>;
  userId: string;
  org: OrganizationRow;
  product: ProductRow;
  quantity: number;
  isSerializedUnits: boolean;
  ledgerEventType: "INITIAL_STOCK" | "ADJUSTMENT";
  unitValuation: number;
  reason: string;
  idempotencyKey: string;
  referenceType: string;
}): Promise<{ barcodeIds: string[]; primaryBarcode: string }> {
  const { admin, org, product } = params;
  const provCode = PROVINCE_CODE_BY_ID[org.province_id] ?? "BAG";
  const now = new Date();
  const batchClean = `ADJ${String(now.getFullYear()).slice(-2)}${String(
    now.getMonth() + 1
  ).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
  const skuClean = product.sku_code.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const targetStatus = statusForOrgType(org.org_type);

  const { data: existingRows } = await admin
    .from("barcode_registry")
    .select("barcode_type, unit_or_lot_id")
    .eq("batch_id", batchClean)
    .eq("sku_code", skuClean);

  const prefix = params.isSerializedUnits ? "U" : "L";
  let maxSeq = 0;
  const regex = new RegExp(`^${prefix}(\\d+)$`);
  for (const r of existingRows ?? []) {
    const m = r.unit_or_lot_id.toUpperCase().match(regex);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }
  const startSeq = Math.max((existingRows ?? []).length, maxSeq) + 1;

  const count = params.isSerializedUnits ? params.quantity : 1;
  const rowsToInsert: Array<{
    barcode_string: string;
    qr_signed_payload: string;
    barcode_type: "UNIT_SERIAL" | "BATCH_LOT";
    tracking_mode: ProductRow["tracking_mode"];
    product_id: string;
    province_code: string;
    batch_id: string;
    sku_code: string;
    unit_or_lot_id: string;
    serial_number: string | null;
    hmac_checksum: string;
    initial_quantity: number;
    remaining_quantity: number;
    status: BarcodeStatus;
    current_holder_org_id: string;
    created_by: string;
  }> = [];

  for (let i = 0; i < count; i++) {
    const unitOrLotId = `${prefix}${String(startSeq + i).padStart(4, "0")}`;
    const rawBase = `SRA-${provCode}-${batchClean}-${skuClean}-${unitOrLotId}`;
    const { data: hmacRes, error: hmacErr } = await admin.rpc(
      "compute_barcode_hmac",
      { p_payload: rawBase }
    );
    if (hmacErr || typeof hmacRes !== "string") {
      throw new Error(
        hmacErr?.message ?? "Failed to compute cryptographic HMAC."
      );
    }
    const hmac = hmacRes.trim().toUpperCase();
    const fullBarcode = `${rawBase}-${hmac}`;
    const barcodeType = params.isSerializedUnits ? "UNIT_SERIAL" : "BATCH_LOT";
    const rowQty = params.isSerializedUnits ? 1 : params.quantity;
    const sig = createHmac("sha256", "SRA-QR-V1")
      .update(fullBarcode)
      .digest("hex")
      .slice(0, 8);
    const qrPayload = JSON.stringify({
      v: 1,
      type: barcodeType,
      b: fullBarcode,
      sku: skuClean,
      batch: batchClean,
      qty: rowQty,
      sig,
    });

    rowsToInsert.push({
      barcode_string: fullBarcode,
      qr_signed_payload: qrPayload,
      barcode_type: barcodeType,
      tracking_mode: product.tracking_mode,
      product_id: product.id,
      province_code: provCode,
      batch_id: batchClean,
      sku_code: skuClean,
      unit_or_lot_id: unitOrLotId,
      serial_number: params.isSerializedUnits
        ? `${batchClean}-${unitOrLotId}`
        : null,
      hmac_checksum: hmac,
      initial_quantity: rowQty,
      remaining_quantity: rowQty,
      status: targetStatus,
      current_holder_org_id: org.id,
      created_by: params.userId,
    });
  }

  const { data: inserted, error: insertErr } = await admin
    .from("barcode_registry")
    .insert(rowsToInsert)
    .select("id, barcode_string");

  if (insertErr || !inserted || inserted.length === 0) {
    throw new Error(insertErr?.message ?? "Failed to mint stock barcodes.");
  }

  const barcodeIds = inserted.map((r) => r.id);
  const { error: ledgerErr } = await admin
    .from("inventory_ledger_events")
    .insert({
      idempotency_key: params.idempotencyKey,
      org_id: org.id,
      product_id: product.id,
      barcode_id: barcodeIds[0],
      event_type: params.ledgerEventType,
      quantity_delta: params.quantity,
      unit_valuation: params.unitValuation,
      reference_type: params.referenceType,
      reference_id: barcodeIds[0],
      performed_by: params.userId,
      metadata: {
        reason: params.reason,
        batch_id: batchClean,
        minted_count: barcodeIds.length,
      },
    });

  if (ledgerErr) {
    await admin.from("barcode_registry").delete().in("id", barcodeIds);
    throw new Error(ledgerErr.message);
  }

  return { barcodeIds, primaryBarcode: inserted[0].barcode_string };
}

export async function adjustStockAction(
  rawInput:
    | {
        idempotencyKey?: string;
        orgId: string;
        productId: string;
        adjustmentType: StockAdjustmentType;
        quantity: number;
        barcode?: string | null;
        unitValuation?: number | null;
        reason: string;
      }
    | FormData
): Promise<AdjustStockActionResult> {
  const session = await requireErpSession([
    "SUPER_ADMIN",
    "SHOWROOM_ADMIN",
    "DISPATCH_OFFICER",
    "PROVINCE_MANAGER",
    "SHOPKEEPER",
  ]);

  const rawIdemKey =
    rawInput instanceof FormData
      ? rawInput.get("idempotencyKey")?.toString()
      : rawInput.idempotencyKey;

  const rawObj =
    rawInput instanceof FormData
      ? {
          orgId: rawInput.get("orgId"),
          productId: rawInput.get("productId"),
          adjustmentType: rawInput.get("adjustmentType"),
          quantity: rawInput.get("quantity"),
          barcode: rawInput.get("barcode")?.toString() ?? "",
          unitValuation: rawInput.get("unitValuation")?.toString() ?? "",
          reason: rawInput.get("reason")?.toString() ?? "",
        }
      : rawInput;

  const parsed = adjustStockSchema.safeParse(rawObj);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid stock adjustment data.",
    };
  }

  const d = parsed.data;
  const cleanBarcode =
    d.barcode && d.barcode.trim() !== ""
      ? extractBarcodeString(d.barcode)
      : "";

  const admin = createSupabaseAdminClient();

  const { data: targetOrg } = await admin
    .from("organizations")
    .select("*")
    .eq("id", d.orgId)
    .eq("is_active", true)
    .is("deleted_at", null)
    .maybeSingle();

  if (!targetOrg) {
    return {
      ok: false,
      error: "Target organization not found or is inactive.",
    };
  }

  // Strict RBAC authorization BEFORE looking up product or mutating inventory
  if (session.role === "SHOPKEEPER" && targetOrg.id !== session.orgId) {
    return {
      ok: false,
      error: "Shopkeepers can only adjust stock in their own organization.",
    };
  }
  if (
    session.role === "PROVINCE_MANAGER" &&
    targetOrg.province_id !== session.provinceId
  ) {
    return {
      ok: false,
      error:
        "Province Managers can only adjust stock for organizations inside their province.",
    };
  }

  const prodAccess = await assertProductAccess(
    session,
    d.productId,
    "MINT_OR_STOCK",
    { targetOrgId: targetOrg.id, admin }
  );
  if (!prodAccess.ok) {
    return { ok: false, error: prodAccess.error };
  }
  const product = prodAccess.product;
  if (!product.is_active) {
    return { ok: false, error: "Target product SKU not found or archived." };
  }

  let unitValuation: number;
  if (
    d.unitValuation !== undefined &&
    d.unitValuation !== null &&
    d.unitValuation !== "" &&
    Number.isFinite(Number(d.unitValuation))
  ) {
    unitValuation = Number(d.unitValuation);
  } else {
    const { data: tierRow } = await admin
      .from("product_price_tiers")
      .select("unit_price")
      .eq("product_id", product.id)
      .eq("tier", "WHOLESALE")
      .eq("is_active", true)
      .limit(1)
      .maybeSingle();
    unitValuation = Number(tierRow?.unit_price ?? 0);
  }

  const { data: currentSnap } = await admin
    .from("shop_inventory_snapshots")
    .select("*")
    .eq("org_id", targetOrg.id)
    .eq("product_id", product.id)
    .maybeSingle();

  const currentAvailable = currentSnap?.available_qty ?? 0;
  const idem = normalizeTenantIdempotencyKey(
    targetOrg.id,
    rawIdemKey,
    `ADJ:${d.adjustmentType}`
  );
  const idemKey = idem.key;

  if (idem.wasProvided) {
    const { data: existingEv } = await admin
      .from("inventory_ledger_events")
      .select("id, org_id, barcode_id")
      .eq("idempotency_key", idemKey)
      .maybeSingle();

    if (existingEv) {
      if (existingEv.org_id !== targetOrg.id) {
        return { ok: false, error: "Conflicting idempotency key." };
      }
      return {
        ok: true,
        idempotentReplay: true,
        newAvailableQty: currentAvailable,
        message: `Stock adjustment already applied for ${product.sku_code} (duplicate submission safely ignored).`,
      };
    }
  }

  const targetRestoredStatus = statusForOrgType(targetOrg.org_type);

  try {
    if (d.adjustmentType === "CYCLE_COUNT_DEDUCT") {
      if (currentAvailable < d.quantity) {
        return {
          ok: false,
          error: `Negative stock rejected: ${targetOrg.name} only has ${currentAvailable} unit(s) of ${product.sku_code} on hand (requested deduction: ${d.quantity}).`,
        };
      }

      if (cleanBarcode) {
        const { data: barcode } = await admin
          .from("barcode_registry")
          .select("*")
          .eq("barcode_string", cleanBarcode)
          .maybeSingle();

        if (!barcode || barcode.current_holder_org_id !== targetOrg.id) {
          return {
            ok: false,
            error: `Barcode ${cleanBarcode} was not found in ${targetOrg.name}'s inventory.`,
          };
        }
        if (barcode.product_id !== product.id) {
          return {
            ok: false,
            error: `Barcode ${cleanBarcode} belongs to SKU ${barcode.sku_code}, not ${product.sku_code}.`,
          };
        }
        if (barcode.barcode_type === "MASTER_CARTON") {
          return {
            ok: false,
            error: "Adjust individual unit or lot barcodes rather than Master Cartons.",
          };
        }
        if (barcode.remaining_quantity < d.quantity) {
          return {
            ok: false,
            error: `Barcode ${cleanBarcode} only has ${barcode.remaining_quantity} remaining unit(s).`,
          };
        }

        const { error: ledgerErr } = await admin
          .from("inventory_ledger_events")
          .insert({
            idempotency_key: idemKey,
            org_id: targetOrg.id,
            product_id: product.id,
            barcode_id: barcode.id,
            event_type: "ADJUSTMENT",
            quantity_delta: -d.quantity,
            unit_valuation: unitValuation,
            reference_type: "CYCLE_COUNT_DEDUCT",
            reference_id: barcode.id,
            performed_by: session.user.id,
            metadata: {
              adjustment_type: "CYCLE_COUNT_DEDUCT",
              reason: d.reason,
            },
          });

        if (ledgerErr) {
          if (isUniqueViolationError(ledgerErr)) {
            return {
              ok: true,
              idempotentReplay: true,
              barcodeString: cleanBarcode,
              newAvailableQty: currentAvailable,
              message: `Stock adjustment already applied for ${cleanBarcode}.`,
            };
          }
          return { ok: false, error: ledgerErr.message };
        }

        const nextRem = barcode.remaining_quantity - d.quantity;
        await admin
          .from("barcode_registry")
          .update({
            remaining_quantity: nextRem,
            status: nextRem === 0 ? "DAMAGED" : barcode.status,
          })
          .eq("id", barcode.id);

        revalidateInventoryPaths();
        return {
          ok: true,
          message: `Deducted ${d.quantity} unit(s) from ${cleanBarcode} (${product.sku_code}). New on-hand balance: ${currentAvailable - d.quantity}.`,
          barcodeString: cleanBarcode,
          newAvailableQty: currentAvailable - d.quantity,
        };
      }

      // SKU-level cycle count deduction: distribute across active held barcodes FIFO
      const { data: activeBarcodes } = await admin
        .from("barcode_registry")
        .select("*")
        .eq("current_holder_org_id", targetOrg.id)
        .eq("product_id", product.id)
        .neq("barcode_type", "MASTER_CARTON")
        .in("status", ["IN_SHOWROOM", "GENERATED", "AT_SHOPKEEPER", "AT_SUB_DEALER", "RETURNED"])
        .gt("remaining_quantity", 0)
        .order("created_at", { ascending: true });

      const totalBarcodeQty = (activeBarcodes ?? []).reduce(
        (s, b) => s + b.remaining_quantity,
        0
      );
      if (totalBarcodeQty < d.quantity) {
        return {
          ok: false,
          error: `Only ${totalBarcodeQty} deductable unit(s) exist across active barcodes at ${targetOrg.name}.`,
        };
      }

      const { error: ledgerErr } = await admin
        .from("inventory_ledger_events")
        .insert({
          idempotency_key: idemKey,
          org_id: targetOrg.id,
          product_id: product.id,
          barcode_id: activeBarcodes?.[0]?.id ?? null,
          event_type: "ADJUSTMENT",
          quantity_delta: -d.quantity,
          unit_valuation: unitValuation,
          reference_type: "CYCLE_COUNT_DEDUCT",
          reference_id: activeBarcodes?.[0]?.id ?? product.id,
          performed_by: session.user.id,
          metadata: {
            adjustment_type: "CYCLE_COUNT_DEDUCT",
            reason: d.reason,
          },
        });

      if (ledgerErr) {
        if (isUniqueViolationError(ledgerErr)) {
          return {
            ok: true,
            idempotentReplay: true,
            newAvailableQty: currentAvailable,
            message: `Stock deduction already applied for ${product.sku_code}.`,
          };
        }
        return { ok: false, error: ledgerErr.message };
      }

      let leftToDeduct = d.quantity;
      for (const b of activeBarcodes ?? []) {
        if (leftToDeduct <= 0) break;
        const take = Math.min(b.remaining_quantity, leftToDeduct);
        const nextRem = b.remaining_quantity - take;
        await admin
          .from("barcode_registry")
          .update({
            remaining_quantity: nextRem,
            status: nextRem === 0 ? "DAMAGED" : b.status,
          })
          .eq("id", b.id);
        leftToDeduct -= take;
      }

      revalidateInventoryPaths();
      return {
        ok: true,
        message: `Deducted ${d.quantity} unit(s) of ${product.sku_code} at ${targetOrg.name}. New on-hand balance: ${currentAvailable - d.quantity}.`,
        newAvailableQty: currentAvailable - d.quantity,
      };
    }

    // STOCK_IN or CYCLE_COUNT_ADD
    const isStockIn = d.adjustmentType === "STOCK_IN";
    const ledgerEventType = isStockIn ? "INITIAL_STOCK" : "ADJUSTMENT";

    if (cleanBarcode) {
      const { data: barcode } = await admin
        .from("barcode_registry")
        .select("*")
        .eq("barcode_string", cleanBarcode)
        .maybeSingle();

      if (!barcode || barcode.current_holder_org_id !== targetOrg.id) {
        return {
          ok: false,
          error: `Barcode ${cleanBarcode} was not found in ${targetOrg.name}'s inventory. Leave Barcode empty to mint a fresh batch/lot.`,
        };
      }
      if (barcode.product_id !== product.id) {
        return {
          ok: false,
          error: `Barcode ${cleanBarcode} belongs to SKU ${barcode.sku_code}, not ${product.sku_code}.`,
        };
      }
      if (barcode.barcode_type === "MASTER_CARTON") {
        return {
          ok: false,
          error: "Cannot adjust a Master Carton directly; target a lot or unit barcode.",
        };
      }
      if (
        barcode.tracking_mode === "SERIALIZED" &&
        barcode.remaining_quantity + d.quantity > 1
      ) {
        return {
          ok: false,
          error: `Serialized unit ${cleanBarcode} cannot hold more than 1 unit. Leave Barcode blank to mint ${d.quantity} new unit QR(s).`,
        };
      }

      const nextRem = barcode.remaining_quantity + d.quantity;
      const nextInit = Math.max(barcode.initial_quantity, nextRem);

      const { error: ledgerErr } = await admin
        .from("inventory_ledger_events")
        .insert({
          idempotency_key: idemKey,
          org_id: targetOrg.id,
          product_id: product.id,
          barcode_id: barcode.id,
          event_type: ledgerEventType,
          quantity_delta: d.quantity,
          unit_valuation: unitValuation,
          reference_type: d.adjustmentType,
          reference_id: barcode.id,
          performed_by: session.user.id,
          metadata: {
            adjustment_type: d.adjustmentType,
            reason: d.reason,
          },
        });

      if (ledgerErr) {
        if (isUniqueViolationError(ledgerErr)) {
          return {
            ok: true,
            idempotentReplay: true,
            barcodeString: cleanBarcode,
            newAvailableQty: currentAvailable,
            message: `Stock adjustment already applied for ${cleanBarcode}.`,
          };
        }
        return { ok: false, error: ledgerErr.message };
      }

      await admin
        .from("barcode_registry")
        .update({
          initial_quantity: nextInit,
          remaining_quantity: nextRem,
          status: targetRestoredStatus,
        })
        .eq("id", barcode.id);

      revalidateInventoryPaths();
      return {
        ok: true,
        message: `${
          isStockIn ? "Restocked" : "Added cycle-count surplus of"
        } +${d.quantity} unit(s) onto ${cleanBarcode}. New on-hand balance: ${currentAvailable + d.quantity}.`,
        barcodeString: cleanBarcode,
        newAvailableQty: currentAvailable + d.quantity,
      };
    }

    // No barcode specified: if CYCLE_COUNT_ADD on BATCH_QUANTITY and an existing lot exists, top it up; otherwise mint new barcode(s)
    if (!isStockIn && product.tracking_mode === "BATCH_QUANTITY") {
      const { data: existingLot } = await admin
        .from("barcode_registry")
        .select("*")
        .eq("current_holder_org_id", targetOrg.id)
        .eq("product_id", product.id)
        .eq("barcode_type", "BATCH_LOT")
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (existingLot) {
        const nextRem = existingLot.remaining_quantity + d.quantity;
        const nextInit = Math.max(existingLot.initial_quantity, nextRem);

        const { error: ledgerErr } = await admin
          .from("inventory_ledger_events")
          .insert({
            idempotency_key: idemKey,
            org_id: targetOrg.id,
            product_id: product.id,
            barcode_id: existingLot.id,
            event_type: "ADJUSTMENT",
            quantity_delta: d.quantity,
            unit_valuation: unitValuation,
            reference_type: "CYCLE_COUNT_ADD",
            reference_id: existingLot.id,
            performed_by: session.user.id,
            metadata: {
              adjustment_type: "CYCLE_COUNT_ADD",
              reason: d.reason,
            },
          });

        if (ledgerErr) {
          if (isUniqueViolationError(ledgerErr)) {
            return {
              ok: true,
              idempotentReplay: true,
              barcodeString: existingLot.barcode_string,
              newAvailableQty: currentAvailable,
              message: `Cycle-count addition already applied for ${product.sku_code}.`,
            };
          }
          return { ok: false, error: ledgerErr.message };
        }

        await admin
          .from("barcode_registry")
          .update({
            initial_quantity: nextInit,
            remaining_quantity: nextRem,
            status: targetRestoredStatus,
          })
          .eq("id", existingLot.id);

        revalidateInventoryPaths();
        return {
          ok: true,
          message: `Added cycle-count surplus +${d.quantity} to ${product.sku_code} (${existingLot.barcode_string}). New on-hand balance: ${currentAvailable + d.quantity}.`,
          barcodeString: existingLot.barcode_string,
          newAvailableQty: currentAvailable + d.quantity,
        };
      }
    }

    // Mint fresh barcode(s) for STOCK_IN or CYCLE_COUNT_ADD when no reusable lot exists
    const useSerializedUnits =
      product.tracking_mode === "SERIALIZED" && d.quantity <= 500;
    if (product.tracking_mode === "SERIALIZED" && d.quantity > 500) {
      return {
        ok: false,
        error:
          "Serialized SKUs are capped at 500 units per Stock-In adjustment.",
      };
    }

    const minted = await mintAdjustmentBarcodes({
      admin,
      userId: session.user.id,
      org: targetOrg,
      product,
      quantity: d.quantity,
      isSerializedUnits: useSerializedUnits,
      ledgerEventType,
      unitValuation,
      reason: d.reason,
      idempotencyKey: idemKey,
      referenceType: d.adjustmentType,
    });

    revalidateInventoryPaths();
    return {
      ok: true,
      message: `${
        isStockIn ? "Stock-In" : "Cycle-Count Add"
      } posted (+${d.quantity} ${product.sku_code}) at ${targetOrg.name}. Ref QR: ${minted.primaryBarcode}. New on-hand balance: ${currentAvailable + d.quantity}.`,
      barcodeString: minted.primaryBarcode,
      newAvailableQty: currentAvailable + d.quantity,
    };
  } catch (err) {
    if (
      err instanceof Error &&
      err.message.toLowerCase().includes("duplicate key value")
    ) {
      return {
        ok: true,
        idempotentReplay: true,
        newAvailableQty: currentAvailable,
        message: `Stock adjustment already applied for ${product.sku_code}.`,
      };
    }
    return {
      ok: false,
      error:
        err instanceof Error ? err.message : "Failed to adjust inventory stock.",
    };
  }
}

export async function processInventoryReturnAction(
  _prevState: ReturnActionResult,
  formData: FormData
): Promise<ReturnActionResult> {
  const session = await requireErpSession([
    "SUPER_ADMIN",
    "SHOWROOM_ADMIN",
    "DISPATCH_OFFICER",
    "PROVINCE_MANAGER",
    "SHOPKEEPER",
  ]);

  const parsed = returnSchema.safeParse({
    barcode: extractBarcodeString(String(formData.get("barcode") ?? "")),
    returnType: formData.get("returnType"),
    quantity: formData.get("quantity") || 1,
    isDefective: formData.get("isDefective") === "on",
    reason: formData.get("reason")?.toString() ?? "",
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid RMA return payload.",
    };
  }

  const d = parsed.data;
  const supabase = await createSupabaseServerClient();
  const idem = normalizeTenantIdempotencyKey(
    session.orgId,
    formData.get("idempotencyKey")?.toString(),
    "RMA"
  );
  const idemKey = idem.key;

  // Use TypeScript verified handler for RETURN_TO_SHOWROOM so non-defective RECEIVE_IN
  // never passes spurious source: 'IN_TRANSIT' metadata even against pre-009 live RPCs.
  const shouldUseVerifiedTsHandler = d.returnType === "RETURN_TO_SHOWROOM";

  let rpcData: unknown = null;
  let rpcError: { code?: string; message: string } | null = null;

  if (!shouldUseVerifiedTsHandler) {
    const res = await supabase.rpc("process_inventory_return", {
      p_idempotency_key: idemKey,
      p_barcode: d.barcode,
      p_return_type: d.returnType,
      p_quantity: d.quantity,
      p_is_defective: d.isDefective,
      p_reason: d.reason || null,
    });
    rpcData = res.data;
    rpcError = res.error;
  }

  if (
    shouldUseVerifiedTsHandler ||
    (rpcError &&
      (rpcError.code === "PGRST202" ||
        rpcError.message.includes("process_inventory_return")))
  ) {
    const admin = createSupabaseAdminClient();
    const { data: barcode } = await admin
      .from("barcode_registry")
      .select("*")
      .eq("barcode_string", d.barcode)
      .maybeSingle();

    if (!barcode) {
      return {
        ok: false,
        error: `Barcode ${d.barcode} was not found in your inventory.`,
      };
    }
    if (barcode.barcode_type === "MASTER_CARTON") {
      return {
        ok: false,
        error:
          "Process returns on individual unit or lot barcodes, not Master Cartons.",
      };
    }

    const { data: shopOrg } = await admin
      .from("organizations")
      .select("*")
      .eq("id", barcode.current_holder_org_id)
      .single();

    if (!shopOrg) {
      return { ok: false, error: "Holding organization not found." };
    }

    if (
      session.role === "SHOPKEEPER" &&
      barcode.current_holder_org_id !== session.orgId
    ) {
      return {
        ok: false,
        error: `Barcode ${d.barcode} was not found in your shop's inventory.`,
      };
    }
    if (
      session.role === "PROVINCE_MANAGER" &&
      shopOrg.province_id !== session.provinceId
    ) {
      return {
        ok: false,
        error:
          "Province Managers may only process returns in their assigned province.",
      };
    }

    if (idem.wasProvided) {
      const { data: existingRetEv } = await admin
        .from("inventory_ledger_events")
        .select("id, org_id")
        .eq("idempotency_key", `${idemKey}-RET`)
        .maybeSingle();
      if (existingRetEv) {
        if (existingRetEv.org_id !== shopOrg.id) {
          return { ok: false, error: "Conflicting idempotency key." };
        }
        return {
          ok: true,
          idempotentReplay: true,
          message: `${d.returnType} for ${d.barcode} was already processed (duplicate submission safely ignored).`,
        };
      }
    }

    const { data: hqOrg } = await admin
      .from("organizations")
      .select("*")
      .eq("org_type", "SHOWROOM_HQ")
      .is("deleted_at", null)
      .limit(1)
      .maybeSingle();

    // Check whether this barcode actually originated via dispatch manifest (vs self-stocked)
    const { data: dispatchItemRows } = await admin
      .from("dispatch_manifest_items")
      .select("unit_price, manifest_id")
      .eq("barcode_id", barcode.id)
      .order("created_at", { ascending: false })
      .limit(1);

    let unitCost = Number(dispatchItemRows?.[0]?.unit_price ?? NaN);
    let dispatchedFromOrgId: string | null = null;
    if (dispatchItemRows?.[0]?.manifest_id) {
      const { data: mRow } = await admin
        .from("dispatch_manifests")
        .select("from_org_id, to_org_id")
        .eq("id", dispatchItemRows[0].manifest_id)
        .maybeSingle();
      if (mRow && mRow.to_org_id === shopOrg.id) {
        dispatchedFromOrgId = mRow.from_org_id;
      }
    }

    if (!Number.isFinite(unitCost)) {
      const { data: tierRow } = await admin
        .from("product_price_tiers")
        .select("unit_price")
        .eq("product_id", barcode.product_id ?? "")
        .eq("tier", "WHOLESALE")
        .eq("is_active", true)
        .maybeSingle();
      unitCost = Number(tierRow?.unit_price ?? 0);
    }

    const totalCredit = unitCost * d.quantity;
    const counterpartyId = dispatchedFromOrgId;

    if (d.returnType === "RETURN_TO_SHOWROOM") {
      if (
        !["AT_SHOPKEEPER", "AT_SUB_DEALER", "RETURNED"].includes(barcode.status)
      ) {
        return {
          ok: false,
          error: `Cannot return barcode from status ${barcode.status}.`,
        };
      }
      if (
        barcode.remaining_quantity < d.quantity ||
        !hqOrg ||
        !barcode.product_id
      ) {
        return {
          ok: false,
          error: "Insufficient quantity or missing Store HQ / product.",
        };
      }

      const { error: e1 } = await admin.from("inventory_ledger_events").insert({
        idempotency_key: `${idemKey}-RET`,
        org_id: shopOrg.id,
        counterparty_org_id: hqOrg.id,
        product_id: barcode.product_id,
        barcode_id: barcode.id,
        event_type: "RETURN_TO_SHOWROOM",
        quantity_delta: -d.quantity,
        unit_valuation: unitCost,
        reference_type: "RMA_RETURN",
        reference_id: barcode.id,
        performed_by: session.user.id,
        metadata: { defective: d.isDefective, reason: d.reason ?? "" },
      });
      if (e1) return { ok: false, error: e1.message };

      // Non-defective RECEIVE_IN at HQ does NOT pass source: "IN_TRANSIT"
      const { error: e2 } = await admin.from("inventory_ledger_events").insert({
        idempotency_key: `${idemKey}-HQIN`,
        org_id: hqOrg.id,
        counterparty_org_id: shopOrg.id,
        product_id: barcode.product_id,
        barcode_id: barcode.id,
        event_type: d.isDefective ? "DAMAGE_QUARANTINE" : "RECEIVE_IN",
        quantity_delta: d.isDefective ? -d.quantity : d.quantity,
        unit_valuation: unitCost,
        reference_type: "RMA_RETURN",
        reference_id: barcode.id,
        performed_by: session.user.id,
        metadata: d.isDefective
          ? { source: "IN_TRANSIT", defective: true, reason: d.reason ?? "" }
          : { defective: false, reason: d.reason ?? "" },
      });
      if (e2) return { ok: false, error: e2.message };

      if (barcode.remaining_quantity === d.quantity) {
        await admin
          .from("barcode_registry")
          .update({
            status: d.isDefective ? "DAMAGED" : "IN_SHOWROOM",
            current_holder_org_id: hqOrg.id,
            current_manifest_id: null,
          })
          .eq("id", barcode.id);
      } else {
        await admin
          .from("barcode_registry")
          .update({
            remaining_quantity: barcode.remaining_quantity - d.quantity,
          })
          .eq("id", barcode.id);
      }

      if (counterpartyId && counterpartyId !== shopOrg.id && totalCredit > 0) {
        await admin.from("financial_settlements_ledger").insert({
          idempotency_key: `${idemKey}-FIN`,
          shop_org_id: shopOrg.id,
          counterparty_org_id: counterpartyId,
          entry_type: "RETURN_CREDIT_NOTE",
          dispatched_value_delta: -totalCredit,
          unsold_inventory_value_delta: -totalCredit,
          payable_debit_delta:
            shopOrg.settlement_mode === "CREDIT_WHOLESALE" ? -totalCredit : 0,
          reference_type: "RMA_RETURN",
          reference_id: barcode.id,
          description: `RMA return to Central Store HQ (${d.quantity} × ${d.barcode})`,
          recorded_by: session.user.id,
        });
      }
    } else if (d.returnType === "RETURN_FROM_CUSTOMER") {
      if (!barcode.product_id) {
        return { ok: false, error: "Barcode missing product." };
      }
      if (barcode.remaining_quantity + d.quantity > barcode.initial_quantity) {
        return {
          ok: false,
          error: "Return quantity exceeds initial barcode quantity.",
        };
      }

      const { error: e1 } = await admin.from("inventory_ledger_events").insert({
        idempotency_key: `${idemKey}-RET`,
        org_id: shopOrg.id,
        product_id: barcode.product_id,
        barcode_id: barcode.id,
        event_type: "RETURN_FROM_CUSTOMER",
        quantity_delta: d.quantity,
        unit_valuation: unitCost,
        reference_type: "CUSTOMER_RMA",
        reference_id: barcode.id,
        performed_by: session.user.id,
        metadata: { defective: d.isDefective, reason: d.reason ?? "" },
      });
      if (e1) return { ok: false, error: e1.message };

      if (d.isDefective) {
        await admin.from("inventory_ledger_events").insert({
          idempotency_key: `${idemKey}-DMG`,
          org_id: shopOrg.id,
          product_id: barcode.product_id,
          barcode_id: barcode.id,
          event_type: "DAMAGE_QUARANTINE",
          quantity_delta: -d.quantity,
          unit_valuation: unitCost,
          reference_type: "CUSTOMER_RMA",
          reference_id: barcode.id,
          performed_by: session.user.id,
          metadata: { reason: d.reason ?? "" },
        });
        await admin
          .from("barcode_registry")
          .update({
            status:
              barcode.remaining_quantity === 0 ? "DAMAGED" : barcode.status,
          })
          .eq("id", barcode.id);
      } else {
        await admin
          .from("barcode_registry")
          .update({
            status: statusForOrgType(shopOrg.org_type),
            remaining_quantity: barcode.remaining_quantity + d.quantity,
          })
          .eq("id", barcode.id);
      }

      if (counterpartyId && counterpartyId !== shopOrg.id && totalCredit > 0) {
        await admin.from("financial_settlements_ledger").insert({
          idempotency_key: `${idemKey}-FIN`,
          shop_org_id: shopOrg.id,
          counterparty_org_id: counterpartyId,
          entry_type: "RETURN_CREDIT_NOTE",
          realized_sold_value_delta: -totalCredit,
          unsold_inventory_value_delta: d.isDefective ? 0 : totalCredit,
          payable_debit_delta:
            shopOrg.settlement_mode === "CREDIT_WHOLESALE" ? 0 : -totalCredit,
          reference_type: "CUSTOMER_RMA",
          reference_id: barcode.id,
          description: `Customer return credit note (${d.quantity} × ${d.barcode})`,
          recorded_by: session.user.id,
        });
      }
    } else {
      if (
        !["IN_SHOWROOM", "AT_SHOPKEEPER", "AT_SUB_DEALER", "RETURNED"].includes(
          barcode.status
        )
      ) {
        return {
          ok: false,
          error: `Cannot quarantine from status ${barcode.status}.`,
        };
      }
      if (barcode.remaining_quantity < d.quantity || !barcode.product_id) {
        return {
          ok: false,
          error: "Insufficient remaining quantity to quarantine.",
        };
      }

      const { error: e1 } = await admin.from("inventory_ledger_events").insert({
        idempotency_key: `${idemKey}-RET`,
        org_id: shopOrg.id,
        product_id: barcode.product_id,
        barcode_id: barcode.id,
        event_type: "DAMAGE_QUARANTINE",
        quantity_delta: -d.quantity,
        unit_valuation: unitCost,
        reference_type: "DAMAGE_QUARANTINE",
        reference_id: barcode.id,
        performed_by: session.user.id,
        metadata: { reason: d.reason ?? "" },
      });
      if (e1) return { ok: false, error: e1.message };

      const nextRem = barcode.remaining_quantity - d.quantity;
      await admin
        .from("barcode_registry")
        .update({
          remaining_quantity: nextRem,
          status: nextRem === 0 ? "DAMAGED" : barcode.status,
        })
        .eq("id", barcode.id);
    }

    revalidateInventoryPaths();
    return {
      ok: true,
      message: `${d.returnType} processed for ${d.barcode} (${d.quantity} unit(s)).`,
    };
  }

  if (rpcError) {
    return { ok: false, error: rpcError.message };
  }

  const res = (rpcData ?? {}) as { status?: string; credit_note_npr?: number };
  if (res.status === "DUPLICATE_IGNORED") {
    return {
      ok: true,
      idempotentReplay: true,
      message: `${d.returnType} for ${d.barcode} was already processed (duplicate submission safely ignored).`,
    };
  }
  revalidateInventoryPaths();

  return {
    ok: true,
    message: `${d.returnType} processed for ${d.barcode} (${d.quantity} unit(s))${
      res.credit_note_npr ? ` • Credit Note Rs. ${res.credit_note_npr}` : ""
    }.`,
  };
}

export async function verifyBarcodeForensicsAction(
  rawInput: string
): Promise<BarcodeForensicsResult> {
  const session = await requireErpSession([
    "SUPER_ADMIN",
    "SHOWROOM_ADMIN",
    "DISPATCH_OFFICER",
    "PROVINCE_MANAGER",
    "SHOPKEEPER",
    "SUB_DEALER",
  ]);

  const scannedCode = extractBarcodeString(rawInput);
  if (!scannedCode) {
    return {
      ok: false,
      error: "Enter or scan a valid barcode.",
      scannedCode: "",
      hmacValid: false,
      expectedHmac: null,
      barcode: null,
      product: null,
      holderOrg: null,
      parentCarton: null,
      manifests: [],
      sales: [],
      ledgerEvents: [],
    };
  }

  const supabase = await createSupabaseServerClient();
  const admin = createSupabaseAdminClient();
  const scope = await getTenantScope(session, admin);

  const { data: barcode } = await supabase
    .from("barcode_registry")
    .select("*")
    .eq("barcode_string", scannedCode)
    .maybeSingle();

  const parts = scannedCode.split("-");
  let expectedHmac: string | null = null;
  let hmacValid = false;
  if (parts.length >= 6) {
    const rawBase = parts.slice(0, -1).join("-");
    const providedChecksum = parts[parts.length - 1];
    const { data: hmacRes } = await supabase.rpc("compute_barcode_hmac", {
      p_payload: rawBase,
    });
    if (typeof hmacRes === "string") {
      expectedHmac = hmacRes;
      hmacValid =
        Boolean(barcode) &&
        hmacRes.toUpperCase() === providedChecksum.toUpperCase() &&
        barcode!.hmac_checksum.toUpperCase() === hmacRes.toUpperCase();
    }
  }

  if (
    !barcode ||
    (scope.isShopScoped &&
      !scope.ownAndChildOrgIds.includes(barcode.current_holder_org_id))
  ) {
    return {
      ok: false,
      error: `Barcode ${scannedCode} was not found in your visible registry.`,
      scannedCode,
      hmacValid: false,
      expectedHmac,
      barcode: null,
      product: null,
      holderOrg: null,
      parentCarton: null,
      manifests: [],
      sales: [],
      ledgerEvents: [],
    };
  }

  const allowedOrgSet = new Set(scope.ownAndChildOrgIds);

  const [
    { data: orgs },
    { data: product },
    { data: parentCarton },
    { data: manifestItems },
    { data: saleItems },
    { data: ledgerRows },
  ] = await Promise.all([
    supabase.from("organizations").select("*"),
    barcode.product_id
      ? admin
          .from("products")
          .select("*")
          .eq("id", barcode.product_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    barcode.parent_pack_barcode_id
      ? supabase
          .from("barcode_registry")
          .select("*")
          .eq("id", barcode.parent_pack_barcode_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    supabase
      .from("dispatch_manifest_items")
      .select("*")
      .eq("barcode_id", barcode.id)
      .order("created_at", { ascending: true }),
    supabase
      .from("sales_transaction_items")
      .select("*")
      .eq("barcode_id", barcode.id)
      .order("created_at", { ascending: true }),
    supabase
      .from("inventory_ledger_events")
      .select("*")
      .eq("barcode_id", barcode.id)
      .order("server_timestamp", { ascending: true }),
  ]);

  const orgMap = new Map((orgs ?? []).map((o) => [o.id, o]));
  const manifestIds = (manifestItems ?? []).map((i) => i.manifest_id);
  const txIds = (saleItems ?? []).map((i) => i.transaction_id);

  const [{ data: manifests }, { data: transactions }] = await Promise.all([
    manifestIds.length > 0
      ? supabase.from("dispatch_manifests").select("*").in("id", manifestIds)
      : Promise.resolve({ data: [] as DispatchManifestRow[] }),
    txIds.length > 0
      ? supabase.from("sales_transactions").select("*").in("id", txIds)
      : Promise.resolve({ data: [] as SalesTransactionRow[] }),
  ]);

  const scopedManifests = scope.isShopScoped
    ? (manifests ?? []).filter(
        (m) => allowedOrgSet.has(m.to_org_id) || allowedOrgSet.has(m.from_org_id)
      )
    : (manifests ?? []);
  const scopedTxs = scope.isShopScoped
    ? (transactions ?? []).filter(
        (t) =>
          allowedOrgSet.has(t.seller_org_id) ||
          (t.buyer_org_id !== null && allowedOrgSet.has(t.buyer_org_id))
      )
    : (transactions ?? []);
  const scopedLedgerRows = scope.isShopScoped
    ? (ledgerRows ?? []).filter((ev) => allowedOrgSet.has(ev.org_id))
    : (ledgerRows ?? []);

  const manifestMap = new Map(scopedManifests.map((m) => [m.id, m]));
  const txMap = new Map(scopedTxs.map((t) => [t.id, t]));

  return {
    ok: true,
    scannedCode,
    hmacValid,
    expectedHmac,
    barcode,
    product: product ? sanitizeProductForClient(product as ProductRow) : null,
    holderOrg: orgMap.get(barcode.current_holder_org_id) ?? null,
    parentCarton: parentCarton ?? null,
    manifests: (manifestItems ?? [])
      .map((item) => {
        const m = manifestMap.get(item.manifest_id);
        if (!m) return null;
        return {
          manifest: m,
          fromOrgName: orgMap.get(m.from_org_id)?.name ?? m.from_org_id,
          toOrgName: orgMap.get(m.to_org_id)?.name ?? m.to_org_id,
          dispatchedQty: item.dispatched_qty,
          receivedQty: item.received_qty,
          damagedQty: item.damaged_qty,
          shortQty: item.short_qty,
          unitPrice: Number(item.unit_price),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null),
    sales: (saleItems ?? [])
      .map((item) => {
        const tx = txMap.get(item.transaction_id);
        if (!tx) return null;
        return {
          tx,
          sellerOrgName: orgMap.get(tx.seller_org_id)?.name ?? tx.seller_org_id,
          quantity: item.quantity,
          soldUnitPrice: Number(item.sold_unit_price),
          autoReceived: item.auto_received_on_sale,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null),
    ledgerEvents: scopedLedgerRows.map((ev) => ({
      ...ev,
      orgName: orgMap.get(ev.org_id)?.name ?? ev.org_id,
      counterpartyOrgName: ev.counterparty_org_id
        ? (orgMap.get(ev.counterparty_org_id)?.name ?? ev.counterparty_org_id)
        : null,
    })),
  };
}
