"use server";

import { createHmac } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireErpSession } from "@/lib/auth/session";
import {
  assertProductAccess,
  isUniqueViolationError,
  normalizeTenantIdempotencyKey,
} from "@/lib/auth/tenant";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { BarcodeStatus, OrgType, TrackingMode } from "@/types/database";

export interface GeneratedBarcodeBatchResult {
  status: string;
  batch_id: string;
  product_id: string;
  tracking_mode: string;
  total_units: number;
  master_carton_id?: string | null;
  master_carton_barcode?: string | null;
  barcodes?: Array<{ id: string; barcode: string; qty: number }>;
}

export interface BarcodeActionResult {
  ok: boolean;
  error?: string;
  message?: string;
  idempotentReplay?: boolean;
  batchResult?: GeneratedBarcodeBatchResult;
}

export interface BulkBarcodeMintItemInput {
  productId: string;
  quantity: number;
  createMasterCarton: boolean;
  unitValuation?: number | null;
}

export interface BulkBarcodeActionResult {
  ok: boolean;
  error?: string;
  message?: string;
  idempotentReplay?: boolean;
  mintedIds?: string[];
  productCount?: number;
  totalUnits?: number;
}

const mintSchema = z.object({
  targetOrgId: z.string().uuid().optional().nullable(),
  productId: z.string().uuid("Select a valid product SKU."),
  provinceCode: z.enum(["KOS", "MAD", "BAG", "GAN", "LUM", "KAR", "SUD"]),
  batchId: z
    .string()
    .trim()
    .min(2, "Batch ID must be at least 2 characters.")
    .max(16, "Batch ID must be at most 16 characters.")
    .transform((v) => v.toUpperCase().replace(/[^A-Z0-9]/g, "")),
  quantity: z.coerce
    .number()
    .int()
    .min(1, "Quantity must be at least 1.")
    .max(50000, "Quantity cannot exceed 50,000 per batch."),
  unitValuation: z.string().trim().optional(),
  createMasterCarton: z.boolean(),
  manufacturedAt: z.string().trim().optional(),
  expiresAt: z.string().trim().optional(),
});

const bulkMintSchema = z.object({
  targetOrgId: z.string().uuid().optional().nullable(),
  provinceCode: z.enum(["KOS", "MAD", "BAG", "GAN", "LUM", "KAR", "SUD"]),
  batchId: z
    .string()
    .trim()
    .min(2, "Batch ID must be at least 2 characters.")
    .max(16, "Batch ID must be at most 16 characters.")
    .transform((v) => v.toUpperCase().replace(/[^A-Z0-9]/g, "")),
  manufacturedAt: z.string().trim().optional(),
  expiresAt: z.string().trim().optional(),
  items: z
    .array(
      z.object({
        productId: z.string().uuid(),
        quantity: z.coerce.number().int().min(1).max(50000),
        createMasterCarton: z.boolean(),
        unitValuation: z.number().min(0).nullable().optional(),
      })
    )
    .min(1, "Select at least one product to mint barcodes."),
});

function cleanAlphaNum(value: string): string {
  return value.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function buildSignedQrPayload(params: {
  type: "MASTER_CARTON" | "UNIT_SERIAL" | "BATCH_LOT";
  barcode: string;
  sku: string;
  batch: string;
  qty: number;
}): string {
  const sig = createHmac("sha256", "SRA-QR-V1")
    .update(params.barcode)
    .digest("hex")
    .slice(0, 8);
  return JSON.stringify({
    v: 1,
    type: params.type,
    b: params.barcode,
    sku: params.sku,
    batch: params.batch,
    qty: params.qty,
    sig,
  });
}

function getInitialBarcodeStatusForOrg(orgType: OrgType): BarcodeStatus {
  if (orgType === "SHOPKEEPER") return "AT_SHOPKEEPER";
  if (orgType === "SUB_DEALER") return "AT_SUB_DEALER";
  return "IN_SHOWROOM";
}

function nextSequentialUnitIndex(
  existingIds: string[],
  prefix: "BOX" | "U" | "L"
): number {
  let maxNum = 0;
  const regex = new RegExp(`^${prefix}(\\d+)$`);
  for (const unitId of existingIds) {
    const m = unitId.toUpperCase().match(regex);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > maxNum) {
        maxNum = n;
      }
    }
  }
  return Math.max(existingIds.length, maxNum) + 1;
}

async function computeHmacBatch(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  rawBases: string[]
): Promise<string[]> {
  const results: string[] = [];
  const CHUNK = 25;
  for (let i = 0; i < rawBases.length; i += CHUNK) {
    const slice = rawBases.slice(i, i + CHUNK);
    const chunkHmacs = await Promise.all(
      slice.map(async (pPayload) => {
        const { data, error } = await admin.rpc("compute_barcode_hmac", {
          p_payload: pPayload,
        });
        if (error || typeof data !== "string" || data.trim() === "") {
          throw new Error(
            error?.message ?? "Failed to compute cryptographic barcode HMAC."
          );
        }
        return data.trim().toUpperCase();
      })
    );
    results.push(...chunkHmacs);
  }
  return results;
}

async function mintBarcodesServerSide(params: {
  admin: ReturnType<typeof createSupabaseAdminClient>;
  userId: string;
  targetOrg: { id: string; org_type: OrgType };
  product: { id: string; sku_code: string; tracking_mode: TrackingMode };
  provinceCode: string;
  batchId: string;
  quantity: number;
  unitValuation: number | null;
  createMasterCarton: boolean;
  manufacturedAt: string | null;
  expiresAt: string | null;
  idempotencyKey: string;
}): Promise<GeneratedBarcodeBatchResult> {
  const { admin, targetOrg, product } = params;

  const { data: existingLedger } = await admin
    .from("inventory_ledger_events")
    .select("id, org_id, product_id, quantity_delta")
    .eq("idempotency_key", params.idempotencyKey)
    .maybeSingle();

  if (existingLedger) {
    if (existingLedger.org_id !== targetOrg.id) {
      throw new Error("Conflicting idempotency key.");
    }
    return {
      status: "DUPLICATE_IGNORED",
      batch_id: cleanAlphaNum(params.batchId),
      product_id: product.id,
      tracking_mode: product.tracking_mode,
      total_units: existingLedger.quantity_delta,
      barcodes: [],
    };
  }

  let valuation = params.unitValuation;
  if (valuation === null || !Number.isFinite(valuation)) {
    const { data: tierRow } = await admin
      .from("product_price_tiers")
      .select("unit_price")
      .eq("product_id", product.id)
      .eq("tier", "WHOLESALE")
      .eq("is_active", true)
      .limit(1)
      .maybeSingle();
    valuation = Number(tierRow?.unit_price ?? 0);
  }

  const provCode = cleanAlphaNum(params.provinceCode);
  const batchClean = cleanAlphaNum(params.batchId);
  const skuClean = cleanAlphaNum(product.sku_code);
  const initialStatus = getInitialBarcodeStatusForOrg(targetOrg.org_type);

  const { data: existingBarcodes } = await admin
    .from("barcode_registry")
    .select("barcode_type, unit_or_lot_id")
    .eq("batch_id", batchClean)
    .eq("sku_code", skuClean);

  const boxIds = (existingBarcodes ?? [])
    .filter((b) => b.barcode_type === "MASTER_CARTON")
    .map((b) => b.unit_or_lot_id);
  const unitIds = (existingBarcodes ?? [])
    .filter((b) => b.barcode_type === "UNIT_SERIAL")
    .map((b) => b.unit_or_lot_id);
  const lotIds = (existingBarcodes ?? [])
    .filter((b) => b.barcode_type === "BATCH_LOT")
    .map((b) => b.unit_or_lot_id);

  let cartonId: string | null = null;
  let cartonBarcode: string | null = null;
  const insertedBarcodeIdsToRollback: string[] = [];

  try {
    if (params.createMasterCarton) {
      const boxSeq = nextSequentialUnitIndex(boxIds, "BOX");
      const boxUnitId = `BOX${String(boxSeq).padStart(3, "0")}`;
      const rawBase = `SRA-${provCode}-${batchClean}-${skuClean}-${boxUnitId}`;
      const [hmac] = await computeHmacBatch(admin, [rawBase]);
      cartonBarcode = `${rawBase}-${hmac}`;
      const qrPayload = buildSignedQrPayload({
        type: "MASTER_CARTON",
        barcode: cartonBarcode,
        sku: skuClean,
        batch: batchClean,
        qty: params.quantity,
      });

      const { data: cartonRow, error: cartonErr } = await admin
        .from("barcode_registry")
        .insert({
          barcode_string: cartonBarcode,
          qr_signed_payload: qrPayload,
          barcode_type: "MASTER_CARTON",
          tracking_mode: product.tracking_mode,
          product_id: product.id,
          province_code: provCode,
          batch_id: batchClean,
          sku_code: skuClean,
          unit_or_lot_id: boxUnitId,
          hmac_checksum: hmac,
          initial_quantity: params.quantity,
          remaining_quantity: params.quantity,
          status: initialStatus,
          current_holder_org_id: targetOrg.id,
          manufactured_at: params.manufacturedAt,
          expires_at: params.expiresAt,
          created_by: params.userId,
        })
        .select("id")
        .single();

      if (cartonErr || !cartonRow) {
        throw new Error(
          cartonErr?.message ?? "Failed to create Master Carton barcode."
        );
      }
      cartonId = cartonRow.id;
      insertedBarcodeIdsToRollback.push(cartonRow.id);
    }

    const generatedBarcodes: Array<{ id: string; barcode: string; qty: number }> =
      [];
    let ledgerBarcodeId: string | null = cartonId;

    if (product.tracking_mode === "SERIALIZED") {
      const startIdx = nextSequentialUnitIndex(unitIds, "U");
      const rawBases: string[] = [];
      const unitIdList: string[] = [];

      for (let i = 0; i < params.quantity; i++) {
        const uId = `U${String(startIdx + i).padStart(4, "0")}`;
        unitIdList.push(uId);
        rawBases.push(`SRA-${provCode}-${batchClean}-${skuClean}-${uId}`);
      }

      const hmacs = await computeHmacBatch(admin, rawBases);
      const rowsToInsert = rawBases.map((rawBase, i) => {
        const hmac = hmacs[i];
        const fullBarcode = `${rawBase}-${hmac}`;
        const uId = unitIdList[i];
        return {
          barcode_string: fullBarcode,
          qr_signed_payload: buildSignedQrPayload({
            type: "UNIT_SERIAL",
            barcode: fullBarcode,
            sku: skuClean,
            batch: batchClean,
            qty: 1,
          }),
          barcode_type: "UNIT_SERIAL" as const,
          tracking_mode: "SERIALIZED" as const,
          product_id: product.id,
          parent_pack_barcode_id: cartonId,
          province_code: provCode,
          batch_id: batchClean,
          sku_code: skuClean,
          unit_or_lot_id: uId,
          serial_number: `${batchClean}-${uId}`,
          hmac_checksum: hmac,
          initial_quantity: 1,
          remaining_quantity: 1,
          status: initialStatus,
          current_holder_org_id: targetOrg.id,
          manufactured_at: params.manufacturedAt,
          expires_at: params.expiresAt,
          created_by: params.userId,
        };
      });

      const { data: insertedUnits, error: unitsErr } = await admin
        .from("barcode_registry")
        .insert(rowsToInsert)
        .select("id, barcode_string, initial_quantity");

      if (unitsErr || !insertedUnits) {
        throw new Error(
          unitsErr?.message ?? "Failed to insert serialized unit barcodes."
        );
      }

      for (const row of insertedUnits) {
        insertedBarcodeIdsToRollback.push(row.id);
        generatedBarcodes.push({
          id: row.id,
          barcode: row.barcode_string,
          qty: row.initial_quantity,
        });
      }
      if (!ledgerBarcodeId && insertedUnits[0]) {
        ledgerBarcodeId = insertedUnits[0].id;
      }
    } else {
      const lotSeq = nextSequentialUnitIndex(lotIds, "L");
      const lotUnitId = `L${String(lotSeq).padStart(4, "0")}`;
      const rawBase = `SRA-${provCode}-${batchClean}-${skuClean}-${lotUnitId}`;
      const [hmac] = await computeHmacBatch(admin, [rawBase]);
      const fullBarcode = `${rawBase}-${hmac}`;

      const { data: lotRow, error: lotErr } = await admin
        .from("barcode_registry")
        .insert({
          barcode_string: fullBarcode,
          qr_signed_payload: buildSignedQrPayload({
            type: "BATCH_LOT",
            barcode: fullBarcode,
            sku: skuClean,
            batch: batchClean,
            qty: params.quantity,
          }),
          barcode_type: "BATCH_LOT",
          tracking_mode: "BATCH_QUANTITY",
          product_id: product.id,
          parent_pack_barcode_id: cartonId,
          province_code: provCode,
          batch_id: batchClean,
          sku_code: skuClean,
          unit_or_lot_id: lotUnitId,
          hmac_checksum: hmac,
          initial_quantity: params.quantity,
          remaining_quantity: params.quantity,
          status: initialStatus,
          current_holder_org_id: targetOrg.id,
          manufactured_at: params.manufacturedAt,
          expires_at: params.expiresAt,
          created_by: params.userId,
        })
        .select("id, barcode_string, initial_quantity")
        .single();

      if (lotErr || !lotRow) {
        throw new Error(
          lotErr?.message ?? "Failed to insert batch lot barcode."
        );
      }

      insertedBarcodeIdsToRollback.push(lotRow.id);
      ledgerBarcodeId = lotRow.id;
      generatedBarcodes.push({
        id: lotRow.id,
        barcode: lotRow.barcode_string,
        qty: lotRow.initial_quantity,
      });
    }

    const { error: ledgerErr } = await admin
      .from("inventory_ledger_events")
      .insert({
        idempotency_key: params.idempotencyKey,
        org_id: targetOrg.id,
        product_id: product.id,
        barcode_id:
          product.tracking_mode === "BATCH_QUANTITY"
            ? ledgerBarcodeId
            : cartonId,
        event_type: "INITIAL_STOCK",
        quantity_delta: params.quantity,
        unit_valuation: valuation,
        reference_type: "BARCODE_BATCH",
        reference_id: cartonId ?? ledgerBarcodeId,
        performed_by: params.userId,
        metadata: {
          batch_id: batchClean,
          province_code: provCode,
          target_org_type: targetOrg.org_type,
        },
      });

    if (ledgerErr) {
      if (isUniqueViolationError(ledgerErr)) {
        if (insertedBarcodeIdsToRollback.length > 0) {
          await admin
            .from("barcode_registry")
            .delete()
            .in("id", insertedBarcodeIdsToRollback);
        }
        const { data: raceLedger } = await admin
          .from("inventory_ledger_events")
          .select("id, org_id, quantity_delta")
          .eq("idempotency_key", params.idempotencyKey)
          .maybeSingle();
        if (raceLedger && raceLedger.org_id === targetOrg.id) {
          return {
            status: "DUPLICATE_IGNORED",
            batch_id: batchClean,
            product_id: product.id,
            tracking_mode: product.tracking_mode,
            total_units: raceLedger.quantity_delta,
            barcodes: [],
          };
        }
      }
      throw new Error(ledgerErr.message);
    }

    return {
      status: "CREATED",
      batch_id: batchClean,
      product_id: product.id,
      tracking_mode: product.tracking_mode,
      total_units: params.quantity,
      master_carton_id: cartonId,
      master_carton_barcode: cartonBarcode,
      barcodes: generatedBarcodes,
    };
  } catch (err) {
    if (insertedBarcodeIdsToRollback.length > 0) {
      await admin
        .from("barcode_registry")
        .delete()
        .in("id", insertedBarcodeIdsToRollback);
    }
    throw err;
  }
}

async function resolveTargetOrgForMint(
  session: Awaited<ReturnType<typeof requireErpSession>>,
  requestedOrgId?: string | null
): Promise<
  | { ok: true; org: { id: string; code: string; name: string; org_type: OrgType } }
  | { ok: false; error: string }
> {
  const admin = createSupabaseAdminClient();

  if (session.role === "SHOPKEEPER") {
    if (requestedOrgId && requestedOrgId !== session.orgId) {
      return {
        ok: false,
        error: "Shopkeepers can only mint stock QR/barcodes for their own shop.",
      };
    }
    const { data: ownOrg } = await admin
      .from("organizations")
      .select("id, code, name, org_type")
      .eq("id", session.orgId)
      .eq("is_active", true)
      .is("deleted_at", null)
      .maybeSingle();

    if (!ownOrg) {
      return { ok: false, error: "Your shop organization is inactive or missing." };
    }
    return { ok: true, org: ownOrg };
  }

  if (requestedOrgId) {
    const { data: targetOrg } = await admin
      .from("organizations")
      .select("id, code, name, org_type")
      .eq("id", requestedOrgId)
      .eq("is_active", true)
      .is("deleted_at", null)
      .maybeSingle();

    if (!targetOrg) {
      return {
        ok: false,
        error: "Selected target organization was not found or is inactive.",
      };
    }
    return { ok: true, org: targetOrg };
  }

  const { data: hqOrg } = await admin
    .from("organizations")
    .select("id, code, name, org_type")
    .eq("org_type", "SHOWROOM_HQ")
    .eq("is_active", true)
    .is("deleted_at", null)
    .limit(1)
    .maybeSingle();

  if (!hqOrg) {
    return {
      ok: false,
      error: "Central Store HQ (SHOWROOM_HQ) was not found.",
    };
  }
  return { ok: true, org: hqOrg };
}

async function executeSingleMint(params: {
  session: Awaited<ReturnType<typeof requireErpSession>>;
  supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>;
  admin: ReturnType<typeof createSupabaseAdminClient>;
  targetOrg: { id: string; org_type: OrgType };
  product: { id: string; sku_code: string; tracking_mode: TrackingMode };
  provinceCode: string;
  batchId: string;
  quantity: number;
  unitValuation: number | null;
  createMasterCarton: boolean;
  manufacturedAt: string | null;
  expiresAt: string | null;
  idempotencyKey: string;
}): Promise<GeneratedBarcodeBatchResult> {
  const canTryHqRpc =
    params.session.role !== "SHOPKEEPER" &&
    (params.targetOrg.org_type === "SHOWROOM_HQ" ||
      params.targetOrg.org_type === "REGIONAL_WAREHOUSE");

  if (canTryHqRpc) {
    const { data, error } = await params.supabase.rpc("generate_barcode_batch", {
      p_product_id: params.product.id,
      p_showroom_org_id: params.targetOrg.id,
      p_province_code: params.provinceCode,
      p_batch_id: params.batchId,
      p_quantity: params.quantity,
      p_unit_valuation: params.unitValuation,
      p_create_master_carton: params.createMasterCarton,
      p_manufactured_at: params.manufacturedAt,
      p_expires_at: params.expiresAt,
      p_idempotency_key: params.idempotencyKey,
    });

    if (!error && data) {
      return data as unknown as GeneratedBarcodeBatchResult;
    }
  }

  return mintBarcodesServerSide({
    admin: params.admin,
    userId: params.session.user.id,
    targetOrg: params.targetOrg,
    product: params.product,
    provinceCode: params.provinceCode,
    batchId: params.batchId,
    quantity: params.quantity,
    unitValuation: params.unitValuation,
    createMasterCarton: params.createMasterCarton,
    manufacturedAt: params.manufacturedAt,
    expiresAt: params.expiresAt,
    idempotencyKey: params.idempotencyKey,
  });
}

function revalidateBarcodePaths(): void {
  revalidatePath("/barcodes");
  revalidatePath("/catalog");
  revalidatePath("/dashboard");
  revalidatePath("/dispatch");
  revalidatePath("/inventory");
  revalidatePath("/pos");
}

export async function generateBarcodeBatchAction(
  _prevState: BarcodeActionResult,
  formData: FormData
): Promise<BarcodeActionResult> {
  const session = await requireErpSession([
    "SUPER_ADMIN",
    "SHOWROOM_ADMIN",
    "DISPATCH_OFFICER",
    "SHOPKEEPER",
  ]);

  const parsed = mintSchema.safeParse({
    targetOrgId: formData.get("targetOrgId")?.toString() || null,
    productId: formData.get("productId"),
    provinceCode: formData.get("provinceCode") || "BAG",
    batchId: formData.get("batchId"),
    quantity: formData.get("quantity"),
    unitValuation: formData.get("unitValuation")?.toString() ?? "",
    createMasterCarton: formData.get("createMasterCarton") === "on",
    manufacturedAt: formData.get("manufacturedAt")?.toString() ?? "",
    expiresAt: formData.get("expiresAt")?.toString() ?? "",
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid batch parameters.",
    };
  }

  const d = parsed.data;
  if (d.batchId.length < 2) {
    return {
      ok: false,
      error: "Batch ID must contain at least 2 alphanumeric characters.",
    };
  }

  const orgResolution = await resolveTargetOrgForMint(session, d.targetOrgId);
  if (!orgResolution.ok) {
    return { ok: false, error: orgResolution.error };
  }

  const supabase = await createSupabaseServerClient();
  const admin = createSupabaseAdminClient();

  const prodAccess = await assertProductAccess(
    session,
    d.productId,
    "MINT_OR_STOCK",
    { targetOrgId: orgResolution.org.id, admin }
  );
  if (!prodAccess.ok) {
    return { ok: false, error: prodAccess.error };
  }

  const product = prodAccess.product;
  if (!product.is_active) {
    return { ok: false, error: "Selected product SKU was not found or is archived." };
  }

  if (product.tracking_mode === "SERIALIZED" && d.quantity > 500) {
    return {
      ok: false,
      error:
        "Serialized SKUs are capped at 500 individual unit barcodes per batch call.",
    };
  }

  let numericValuation: number | null = null;
  if (d.unitValuation && d.unitValuation !== "") {
    const val = Number(d.unitValuation);
    if (!Number.isFinite(val) || val < 0) {
      return { ok: false, error: "Unit valuation must be a valid NPR number." };
    }
    numericValuation = val;
  }

  const rawIdemKey = formData.get("idempotencyKey")?.toString();
  const idem = normalizeTenantIdempotencyKey(
    orgResolution.org.id,
    rawIdemKey,
    `MINT:${product.sku_code}:${d.batchId}`
  );

  try {
    const batchResult = await executeSingleMint({
      session,
      supabase,
      admin,
      targetOrg: orgResolution.org,
      product,
      provinceCode: d.provinceCode,
      batchId: d.batchId,
      quantity: d.quantity,
      unitValuation: numericValuation,
      createMasterCarton: d.createMasterCarton,
      manufacturedAt: d.manufacturedAt ? d.manufacturedAt : null,
      expiresAt: d.expiresAt ? d.expiresAt : null,
      idempotencyKey: idem.key,
    });

    const isReplay = batchResult.status === "DUPLICATE_IGNORED";
    if (!isReplay) {
      revalidateBarcodePaths();
    }

    return {
      ok: true,
      idempotentReplay: isReplay,
      message: isReplay
        ? `Barcode batch for ${product.sku_code} already minted (duplicate submission safely ignored).`
        : `Minted ${batchResult.total_units} ${
            product.tracking_mode === "SERIALIZED"
              ? "serialized units"
              : "batch lot units"
          } for ${product.sku_code} into ${orgResolution.org.name} (Batch ${batchResult.batch_id})${
            batchResult.master_carton_barcode
              ? ` + Master Carton ${batchResult.master_carton_barcode}`
              : ""
          }.`,
      batchResult,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Failed to mint barcodes.",
    };
  }
}

export async function generateBulkBarcodeBatchesAction(rawInput: {
  idempotencyKey?: string;
  targetOrgId?: string | null;
  provinceCode: "KOS" | "MAD" | "BAG" | "GAN" | "LUM" | "KAR" | "SUD";
  batchId: string;
  manufacturedAt?: string;
  expiresAt?: string;
  items: BulkBarcodeMintItemInput[];
}): Promise<BulkBarcodeActionResult> {
  const session = await requireErpSession([
    "SUPER_ADMIN",
    "SHOWROOM_ADMIN",
    "DISPATCH_OFFICER",
    "SHOPKEEPER",
  ]);

  const parsed = bulkMintSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ?? "Invalid bulk minting payload.",
    };
  }

  const d = parsed.data;
  if (d.batchId.length < 2) {
    return {
      ok: false,
      error: "Batch ID must contain at least 2 alphanumeric characters.",
    };
  }

  const orgResolution = await resolveTargetOrgForMint(session, d.targetOrgId);
  if (!orgResolution.ok) {
    return { ok: false, error: orgResolution.error };
  }

  const supabase = await createSupabaseServerClient();
  const admin = createSupabaseAdminClient();

  const { data: products } = await admin
    .from("products")
    .select("*")
    .in(
      "id",
      d.items.map((i) => i.productId)
    )
    .is("deleted_at", null);

  const productMap = new Map((products ?? []).map((p) => [p.id, p]));

  for (const item of d.items) {
    const prod = productMap.get(item.productId);
    if (!prod || !prod.is_active) {
      return {
        ok: false,
        error: "One or more selected product SKUs were not found or are archived.",
      };
    }
    const itemAccess = await assertProductAccess(
      session,
      prod.id,
      "MINT_OR_STOCK",
      { targetOrgId: orgResolution.org.id, admin }
    );
    if (!itemAccess.ok) {
      return { ok: false, error: itemAccess.error };
    }
    if (prod.tracking_mode === "SERIALIZED" && item.quantity > 500) {
      return {
        ok: false,
        error: `${prod.sku_code} is SERIALIZED and capped at 500 units per batch.`,
      };
    }
  }

  const bulkIdem = normalizeTenantIdempotencyKey(
    orgResolution.org.id,
    rawInput.idempotencyKey,
    `BMINT:${d.batchId}`
  );

  const mintedIds: string[] = [];
  let totalUnits = 0;
  let totalCartons = 0;
  let duplicateCount = 0;

  for (let idx = 0; idx < d.items.length; idx++) {
    const item = d.items[idx];
    const prod = productMap.get(item.productId)!;
    const itemIdempotencyKey = `${bulkIdem.key}:${prod.sku_code}:${idx}`;

    try {
      const res = await executeSingleMint({
        session,
        supabase,
        admin,
        targetOrg: orgResolution.org,
        product: prod,
        provinceCode: d.provinceCode,
        batchId: d.batchId,
        quantity: item.quantity,
        unitValuation: item.unitValuation ?? null,
        createMasterCarton: item.createMasterCarton,
        manufacturedAt: d.manufacturedAt ? d.manufacturedAt : null,
        expiresAt: d.expiresAt ? d.expiresAt : null,
        idempotencyKey: itemIdempotencyKey,
      });

      if (res.status === "DUPLICATE_IGNORED") {
        duplicateCount += 1;
      } else {
        totalUnits += Number(res.total_units ?? item.quantity);
        if (res.master_carton_id) {
          mintedIds.push(res.master_carton_id);
          totalCartons += 1;
        }
        for (const b of res.barcodes ?? []) {
          mintedIds.push(b.id);
        }
      }
    } catch (err) {
      return {
        ok: false,
        error: `Failed on ${prod.sku_code}: ${
          err instanceof Error ? err.message : "Unknown error"
        }`,
      };
    }
  }

  const allReplayed = duplicateCount === d.items.length;
  if (!allReplayed) {
    revalidateBarcodePaths();
  }

  return {
    ok: true,
    idempotentReplay: allReplayed,
    message: allReplayed
      ? `Bulk barcode batch ${d.batchId} already minted (duplicate submission safely ignored).`
      : `Bulk minted ${totalUnits.toLocaleString()} total units into ${orgResolution.org.name} across ${d.items.length - duplicateCount} SKU(s) in Batch ${d.batchId}${
          totalCartons > 0 ? ` + ${totalCartons} Master Carton(s)` : ""
        }.`,
    mintedIds,
    productCount: d.items.length,
    totalUnits,
  };
}
