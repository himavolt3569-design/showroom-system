"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireErpSession } from "@/lib/auth/session";
import {
  assertProductAccess,
  getProductIdempotencyKey,
  getProductOwnerOrgId,
  getTenantScope,
  isMissingColumnError,
  isUniqueViolationError,
  mergeInternalProductSpecs,
  normalizeTenantIdempotencyKey,
} from "@/lib/auth/tenant";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { Json, PriceTier, ProductRow } from "@/types/database";

export interface CatalogActionResult {
  ok: boolean;
  error?: string;
  message?: string;
  idempotentReplay?: boolean;
  productId?: string;
  skuCode?: string;
}

export interface BulkProductImportInputRow {
  skuCode?: string | null;
  name: string;
  category: string;
  brand?: string | null;
  unitOfMeasure?: string | null;
  trackingMode?: "SERIALIZED" | "BATCH_QUANTITY";
  taxRatePct?: number;
  reorderLevel?: number;
  wholesalePrice: number;
  subDealerPrice: number;
  retailPrice: number;
  wholesaleMinQty?: number;
  subDealerMinQty?: number;
}

export interface BulkImportCatalogResult {
  ok: boolean;
  error?: string;
  message?: string;
  createdCount: number;
  skippedDuplicateCount?: number;
  failedCount: number;
  rowErrors: Array<{ rowNumber: number; name: string; error: string }>;
}

const createProductSchema = z.object({
  name: z.string().trim().min(2, "Product name is required."),
  category: z.string().trim().min(2, "Category is required."),
  brand: z.string().trim().optional().nullable(),
  unitOfMeasure: z.string().trim().min(1, "Unit of measure is required."),
  trackingMode: z.enum(["SERIALIZED", "BATCH_QUANTITY"]),
  taxRatePct: z.coerce.number().min(0).max(100),
  reorderLevel: z.coerce.number().int().min(0),
  retailPrice: z.coerce.number().min(0, "Retail price cannot be negative."),
  wholesalePrice: z.coerce
    .number()
    .min(0, "Wholesale price cannot be negative."),
  subDealerPrice: z.coerce
    .number()
    .min(0, "Sub-Dealer price cannot be negative."),
  wholesaleMinQty: z.coerce.number().int().min(1),
  subDealerMinQty: z.coerce.number().int().min(1),
  specificationsRaw: z.string().trim().optional(),
});

const bulkImportRowSchema = createProductSchema.extend({
  skuCode: z.string().trim().optional().nullable(),
});

function buildSkuPrefix(category: string, name: string): string {
  const cleanCat = category
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 3)
    .padEnd(3, "X");
  const cleanName = name
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 3)
    .padEnd(3, "X");
  return `${cleanCat}${cleanName}`;
}

function generateNextSku(
  category: string,
  name: string,
  existingSet: Set<string>
): string {
  const prefix = buildSkuPrefix(category, name);
  let seq = existingSet.size + 1;
  let candidate = `${prefix}${String(seq).padStart(3, "0")}`;
  while (existingSet.has(candidate)) {
    seq += 1;
    candidate = `${prefix}${String(seq).padStart(3, "0")}`;
  }
  existingSet.add(candidate);
  return candidate;
}

function parseSpecifications(
  raw?: string
): { ok: true; value: Json } | { ok: false; error: string } {
  if (!raw || raw.trim() === "") {
    return { ok: true, value: {} };
  }
  try {
    const parsed = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return {
        ok: false,
        error:
          'Specifications must be a JSON object (e.g. {"warranty_months": 24}).',
      };
    }
    return { ok: true, value: parsed as Json };
  } catch {
    return {
      ok: false,
      error:
        'Invalid JSON in Specifications field. Example: {"warranty_months": 24}',
    };
  }
}

function buildTierRows(params: {
  productId: string;
  retailPrice: number;
  wholesalePrice: number;
  subDealerPrice: number;
  wholesaleMinQty: number;
  subDealerMinQty: number;
  userId: string;
}): Array<{
  product_id: string;
  tier: PriceTier;
  unit_price: number;
  min_quantity: number;
  currency: string;
  is_active: boolean;
  created_by: string;
}> {
  return [
    {
      product_id: params.productId,
      tier: "RETAIL",
      unit_price: params.retailPrice,
      min_quantity: 1,
      currency: "NPR",
      is_active: true,
      created_by: params.userId,
    },
    {
      product_id: params.productId,
      tier: "WHOLESALE",
      unit_price: params.wholesalePrice,
      min_quantity: params.wholesaleMinQty,
      currency: "NPR",
      is_active: true,
      created_by: params.userId,
    },
    {
      product_id: params.productId,
      tier: "SUB_DEALER",
      unit_price: params.subDealerPrice,
      min_quantity: params.subDealerMinQty,
      currency: "NPR",
      is_active: true,
      created_by: params.userId,
    },
  ];
}

function revalidateCatalogPaths(): void {
  revalidatePath("/catalog");
  revalidatePath("/barcodes");
  revalidatePath("/pos");
  revalidatePath("/inventory");
  revalidatePath("/dispatch");
  revalidatePath("/dashboard");
}

async function findExistingProductByIdempotencyKey(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  ownerOrgId: string,
  idemKey: string
): Promise<ProductRow | null> {
  const { data: byCol, error: colErr } = await admin
    .from("products")
    .select("*")
    .eq("idempotency_key", idemKey)
    .is("deleted_at", null)
    .maybeSingle();

  if (!colErr && byCol) {
    const actualOwner = getProductOwnerOrgId(byCol as ProductRow);
    if (!actualOwner || actualOwner === ownerOrgId) {
      return byCol as ProductRow;
    }
    return null;
  }

  if (colErr && !isMissingColumnError(colErr)) {
    return null;
  }

  const { data: bySpec } = await admin
    .from("products")
    .select("*")
    .filter("specifications->>_idempotency_key", "eq", idemKey)
    .is("deleted_at", null)
    .maybeSingle();

  if (bySpec) {
    const actualOwner = getProductOwnerOrgId(bySpec as ProductRow);
    if (!actualOwner || actualOwner === ownerOrgId) {
      return bySpec as ProductRow;
    }
  }
  return null;
}

async function insertProductCompatible(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  baseRow: {
    sku_code: string;
    name: string;
    category: string;
    brand: string | null;
    unit_of_measure: string;
    tracking_mode: "SERIALIZED" | "BATCH_QUANTITY";
    tax_rate_pct: number;
    reorder_level: number;
    specifications: Json;
    is_active: boolean;
  },
  ownerOrgId: string,
  idempotencyKey: string
): Promise<{
  product: ProductRow | null;
  idempotentReplay: boolean;
  error?: string;
}> {
  const { data, error } = await admin
    .from("products")
    .insert({
      ...baseRow,
      owner_org_id: ownerOrgId,
      idempotency_key: idempotencyKey,
    })
    .select("*")
    .single();

  if (!error && data) {
    return { product: data as ProductRow, idempotentReplay: false };
  }

  if (isUniqueViolationError(error)) {
    const raceExisting = await findExistingProductByIdempotencyKey(
      admin,
      ownerOrgId,
      idempotencyKey
    );
    if (raceExisting) {
      return { product: raceExisting, idempotentReplay: true };
    }
  }

  if (error && isMissingColumnError(error)) {
    const retry = await admin
      .from("products")
      .insert(baseRow)
      .select("*")
      .single();

    if (!retry.error && retry.data) {
      return { product: retry.data as ProductRow, idempotentReplay: false };
    }
    return {
      product: null,
      idempotentReplay: false,
      error: retry.error?.message ?? "Failed to insert product SKU.",
    };
  }

  return {
    product: null,
    idempotentReplay: false,
    error: error?.message ?? "Failed to create product SKU.",
  };
}

export async function createProductWithTiersAction(
  _prevState: CatalogActionResult,
  formData: FormData
): Promise<CatalogActionResult> {
  const session = await requireErpSession([
    "SUPER_ADMIN",
    "SHOWROOM_ADMIN",
    "SHOPKEEPER",
  ]);

  const parsed = createProductSchema.safeParse({
    name: formData.get("name"),
    category: formData.get("category"),
    brand: formData.get("brand"),
    unitOfMeasure: formData.get("unitOfMeasure") || "PCS",
    trackingMode: formData.get("trackingMode"),
    taxRatePct: formData.get("taxRatePct") ?? 13,
    reorderLevel: formData.get("reorderLevel") ?? 10,
    retailPrice: formData.get("retailPrice"),
    wholesalePrice: formData.get("wholesalePrice"),
    subDealerPrice: formData.get("subDealerPrice"),
    wholesaleMinQty: formData.get("wholesaleMinQty") || 1,
    subDealerMinQty: formData.get("subDealerMinQty") || 1,
    specificationsRaw: formData.get("specificationsRaw") ?? "",
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid product details.",
    };
  }

  const d = parsed.data;
  const specCheck = parseSpecifications(d.specificationsRaw);
  if (!specCheck.ok) {
    return { ok: false, error: specCheck.error };
  }

  const admin = createSupabaseAdminClient();
  const scope = await getTenantScope(session, admin);
  const ownerOrgId =
    session.role === "SHOPKEEPER"
      ? session.orgId
      : (scope.hqOrgId ?? session.orgId);

  const rawIdemKey = formData.get("idempotencyKey")?.toString() ?? "";
  const idem = normalizeTenantIdempotencyKey(ownerOrgId, rawIdemKey, "PROD");

  if (idem.wasProvided) {
    const existing = await findExistingProductByIdempotencyKey(
      admin,
      ownerOrgId,
      idem.key
    );
    if (existing) {
      return {
        ok: true,
        idempotentReplay: true,
        productId: existing.id,
        skuCode: existing.sku_code,
        message: `Product SKU ${existing.sku_code} (${existing.name}) already created (duplicate request safely ignored).`,
      };
    }
  }

  const { data: existingSkus } = await admin.from("products").select("sku_code");
  const existingSet = new Set(
    (existingSkus ?? []).map((r) => r.sku_code.toUpperCase())
  );
  const generatedSku = generateNextSku(d.category, d.name, existingSet);
  const storedSpecs = mergeInternalProductSpecs(specCheck.value, {
    ownerOrgId,
    idempotencyKey: idem.key,
  });

  const inserted = await insertProductCompatible(
    admin,
    {
      sku_code: generatedSku,
      name: d.name,
      category: d.category,
      brand: d.brand || null,
      unit_of_measure: d.unitOfMeasure.toUpperCase(),
      tracking_mode: d.trackingMode,
      tax_rate_pct: d.taxRatePct,
      reorder_level: d.reorderLevel,
      specifications: storedSpecs,
      is_active: true,
    },
    ownerOrgId,
    idem.key
  );

  if (!inserted.product) {
    return {
      ok: false,
      error: inserted.error ?? "Failed to create product SKU.",
    };
  }

  if (inserted.idempotentReplay) {
    return {
      ok: true,
      idempotentReplay: true,
      productId: inserted.product.id,
      skuCode: inserted.product.sku_code,
      message: `Product SKU ${inserted.product.sku_code} (${inserted.product.name}) already created.`,
    };
  }

  const tierRows = buildTierRows({
    productId: inserted.product.id,
    retailPrice: d.retailPrice,
    wholesalePrice: d.wholesalePrice,
    subDealerPrice: d.subDealerPrice,
    wholesaleMinQty: d.wholesaleMinQty,
    subDealerMinQty: d.subDealerMinQty,
    userId: session.user.id,
  });

  const { error: tierError } = await admin
    .from("product_price_tiers")
    .insert(tierRows);

  if (tierError) {
    await admin.from("products").delete().eq("id", inserted.product.id);
    return {
      ok: false,
      error: `Failed to save pricing tiers: ${tierError.message}`,
    };
  }

  revalidateCatalogPaths();
  return {
    ok: true,
    idempotentReplay: false,
    productId: inserted.product.id,
    skuCode: inserted.product.sku_code,
    message: `Auto-generated SKU ${inserted.product.sku_code} (${d.name}) with 3-tier NPR pricing.`,
  };
}

export async function updateProductWithTiersAction(
  _prevState: CatalogActionResult,
  formData: FormData
): Promise<CatalogActionResult> {
  const session = await requireErpSession([
    "SUPER_ADMIN",
    "SHOWROOM_ADMIN",
    "SHOPKEEPER",
  ]);

  const productId = formData.get("id");
  if (typeof productId !== "string" || !z.string().uuid().safeParse(productId).success) {
    return { ok: false, error: "Valid Product ID is required." };
  }

  const parsed = createProductSchema.safeParse({
    name: formData.get("name"),
    category: formData.get("category"),
    brand: formData.get("brand"),
    unitOfMeasure: formData.get("unitOfMeasure") || "PCS",
    trackingMode: formData.get("trackingMode"),
    taxRatePct: formData.get("taxRatePct") ?? 13,
    reorderLevel: formData.get("reorderLevel") ?? 10,
    retailPrice: formData.get("retailPrice"),
    wholesalePrice: formData.get("wholesalePrice"),
    subDealerPrice: formData.get("subDealerPrice"),
    wholesaleMinQty: formData.get("wholesaleMinQty") || 1,
    subDealerMinQty: formData.get("subDealerMinQty") || 1,
    specificationsRaw: formData.get("specificationsRaw") ?? "",
  });

  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ?? "Invalid product update payload.",
    };
  }

  const d = parsed.data;
  const specCheck = parseSpecifications(d.specificationsRaw);
  if (!specCheck.ok) {
    return { ok: false, error: specCheck.error };
  }

  const admin = createSupabaseAdminClient();
  const access = await assertProductAccess(session, productId, "WRITE", {
    admin,
  });
  if (!access.ok) {
    return { ok: false, error: access.error };
  }

  const preservedSpecs = mergeInternalProductSpecs(specCheck.value, {
    ownerOrgId: access.ownerOrgId,
    idempotencyKey: getProductIdempotencyKey(access.product),
  });

  const { data: updatedProd, error: prodErr } = await admin
    .from("products")
    .update({
      name: d.name,
      category: d.category,
      brand: d.brand || null,
      unit_of_measure: d.unitOfMeasure.toUpperCase(),
      tax_rate_pct: d.taxRatePct,
      reorder_level: d.reorderLevel,
      specifications: preservedSpecs,
    })
    .eq("id", productId)
    .is("deleted_at", null)
    .select("sku_code")
    .maybeSingle();

  if (prodErr) {
    return { ok: false, error: prodErr.message };
  }
  if (!updatedProd) {
    return { ok: false, error: "Product SKU not found or deleted." };
  }

  const { data: existingTiers } = await admin
    .from("product_price_tiers")
    .select("*")
    .eq("product_id", productId)
    .eq("is_active", true);

  const desiredTiers: Array<{
    tier: PriceTier;
    unitPrice: number;
    minQuantity: number;
  }> = [
    { tier: "RETAIL", unitPrice: d.retailPrice, minQuantity: 1 },
    {
      tier: "WHOLESALE",
      unitPrice: d.wholesalePrice,
      minQuantity: d.wholesaleMinQty,
    },
    {
      tier: "SUB_DEALER",
      unitPrice: d.subDealerPrice,
      minQuantity: d.subDealerMinQty,
    },
  ];

  for (const target of desiredTiers) {
    const existing = (existingTiers ?? []).find((t) => t.tier === target.tier);
    if (
      existing &&
      Number(existing.unit_price) === target.unitPrice &&
      existing.min_quantity === target.minQuantity
    ) {
      continue;
    }

    if (existing) {
      const { error: deactivateErr } = await admin
        .from("product_price_tiers")
        .update({
          is_active: false,
          effective_to: new Date().toISOString(),
        })
        .eq("id", existing.id);

      if (deactivateErr) {
        return { ok: false, error: deactivateErr.message };
      }
    }

    const { error: insertTierErr } = await admin
      .from("product_price_tiers")
      .insert({
        product_id: productId,
        tier: target.tier,
        unit_price: target.unitPrice,
        min_quantity: target.minQuantity,
        currency: "NPR",
        is_active: true,
        created_by: session.user.id,
      });

    if (insertTierErr) {
      return { ok: false, error: insertTierErr.message };
    }
  }

  revalidateCatalogPaths();
  return {
    ok: true,
    productId,
    skuCode: updatedProd.sku_code,
    message: `Updated ${updatedProd.sku_code} and price tiers.`,
  };
}

export async function toggleProductStatusAction(
  productId: string,
  nextActive: boolean
): Promise<CatalogActionResult> {
  const session = await requireErpSession([
    "SUPER_ADMIN",
    "SHOWROOM_ADMIN",
    "SHOPKEEPER",
  ]);
  if (!z.string().uuid().safeParse(productId).success) {
    return { ok: false, error: "Invalid product ID." };
  }

  const admin = createSupabaseAdminClient();
  const access = await assertProductAccess(session, productId, "WRITE", {
    admin,
  });
  if (!access.ok) {
    return { ok: false, error: access.error };
  }

  const { data, error } = await admin
    .from("products")
    .update({ is_active: nextActive })
    .eq("id", productId)
    .is("deleted_at", null)
    .select("id")
    .maybeSingle();

  if (error) {
    return { ok: false, error: error.message };
  }
  if (!data) {
    return { ok: false, error: "Product SKU not found." };
  }

  revalidateCatalogPaths();
  return {
    ok: true,
    productId,
    message: nextActive ? "Product SKU activated." : "Product SKU archived.",
  };
}

export async function bulkImportProductsAction(
  rows: BulkProductImportInputRow[],
  idempotencyKey?: string
): Promise<BulkImportCatalogResult> {
  const session = await requireErpSession([
    "SUPER_ADMIN",
    "SHOWROOM_ADMIN",
    "SHOPKEEPER",
  ]);

  if (!Array.isArray(rows) || rows.length === 0) {
    return {
      ok: false,
      error: "Provide at least one product row to import.",
      createdCount: 0,
      failedCount: 0,
      rowErrors: [],
    };
  }

  if (rows.length > 500) {
    return {
      ok: false,
      error: "Bulk import is capped at 500 products per upload.",
      createdCount: 0,
      failedCount: 0,
      rowErrors: [],
    };
  }

  const admin = createSupabaseAdminClient();
  const scope = await getTenantScope(session, admin);
  const ownerOrgId =
    session.role === "SHOPKEEPER"
      ? session.orgId
      : (scope.hqOrgId ?? session.orgId);

  const batchIdem = normalizeTenantIdempotencyKey(
    ownerOrgId,
    idempotencyKey,
    "BULKPROD"
  );

  const { data: existingSkus } = await admin.from("products").select("sku_code");
  const existingSet = new Set(
    (existingSkus ?? []).map((r) => r.sku_code.toUpperCase())
  );

  let createdCount = 0;
  let skippedDuplicateCount = 0;
  const rowErrors: Array<{ rowNumber: number; name: string; error: string }> =
    [];

  for (let idx = 0; idx < rows.length; idx++) {
    const raw = rows[idx];
    const rowNumber = idx + 1;

    const parsed = bulkImportRowSchema.safeParse({
      skuCode: raw.skuCode ?? null,
      name: raw.name,
      category: raw.category,
      brand: raw.brand ?? null,
      unitOfMeasure: raw.unitOfMeasure || "PCS",
      trackingMode: raw.trackingMode || "BATCH_QUANTITY",
      taxRatePct: raw.taxRatePct ?? 13,
      reorderLevel: raw.reorderLevel ?? 10,
      wholesalePrice: raw.wholesalePrice,
      subDealerPrice: raw.subDealerPrice,
      retailPrice: raw.retailPrice,
      wholesaleMinQty: raw.wholesaleMinQty ?? 1,
      subDealerMinQty: raw.subDealerMinQty ?? 1,
    });

    if (!parsed.success) {
      rowErrors.push({
        rowNumber,
        name: String(raw.name || `Row ${rowNumber}`),
        error: parsed.error.issues[0]?.message ?? "Invalid product row.",
      });
      continue;
    }

    const rowIdemKey = `${batchIdem.key}:R${rowNumber}`;
    if (batchIdem.wasProvided) {
      const existing = await findExistingProductByIdempotencyKey(
        admin,
        ownerOrgId,
        rowIdemKey
      );
      if (existing) {
        skippedDuplicateCount += 1;
        continue;
      }
    }

    const d = parsed.data;
    let finalSku: string;
    const requestedSku = (d.skuCode ?? "")
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "");

    if (requestedSku.length > 0) {
      if (requestedSku.length < 3) {
        rowErrors.push({
          rowNumber,
          name: d.name,
          error: `SKU code "${requestedSku}" must be at least 3 alphanumeric characters.`,
        });
        continue;
      }
      if (existingSet.has(requestedSku)) {
        rowErrors.push({
          rowNumber,
          name: d.name,
          error: `SKU code "${requestedSku}" is already in use or unavailable.`,
        });
        continue;
      }
      finalSku = requestedSku;
      existingSet.add(finalSku);
    } else {
      finalSku = generateNextSku(d.category, d.name, existingSet);
    }

    const storedSpecs = mergeInternalProductSpecs(
      {},
      { ownerOrgId, idempotencyKey: rowIdemKey }
    );

    const inserted = await insertProductCompatible(
      admin,
      {
        sku_code: finalSku,
        name: d.name,
        category: d.category,
        brand: d.brand || null,
        unit_of_measure: d.unitOfMeasure.toUpperCase(),
        tracking_mode: d.trackingMode,
        tax_rate_pct: d.taxRatePct,
        reorder_level: d.reorderLevel,
        specifications: storedSpecs,
        is_active: true,
      },
      ownerOrgId,
      rowIdemKey
    );

    if (!inserted.product) {
      rowErrors.push({
        rowNumber,
        name: d.name,
        error: inserted.error ?? "Failed to insert product.",
      });
      continue;
    }

    if (inserted.idempotentReplay) {
      skippedDuplicateCount += 1;
      continue;
    }

    const tierRows = buildTierRows({
      productId: inserted.product.id,
      retailPrice: d.retailPrice,
      wholesalePrice: d.wholesalePrice,
      subDealerPrice: d.subDealerPrice,
      wholesaleMinQty: d.wholesaleMinQty,
      subDealerMinQty: d.subDealerMinQty,
      userId: session.user.id,
    });

    const { error: tierError } = await admin
      .from("product_price_tiers")
      .insert(tierRows);

    if (tierError) {
      await admin.from("products").delete().eq("id", inserted.product.id);
      rowErrors.push({
        rowNumber,
        name: d.name,
        error: `Price tier error: ${tierError.message}`,
      });
      continue;
    }

    createdCount += 1;
  }

  if (createdCount > 0) {
    revalidateCatalogPaths();
  }

  return {
    ok: createdCount > 0 || (skippedDuplicateCount > 0 && rowErrors.length === 0),
    error:
      createdCount === 0 && skippedDuplicateCount === 0
        ? rowErrors[0]?.error ?? "No products were imported."
        : undefined,
    message:
      createdCount === 0 && skippedDuplicateCount > 0
        ? `All ${skippedDuplicateCount} product row(s) were already imported (duplicate submission safely ignored).`
        : `Imported ${createdCount} product(s)${
            skippedDuplicateCount > 0
              ? ` (${skippedDuplicateCount} already imported)`
              : ""
          }${rowErrors.length > 0 ? ` (${rowErrors.length} skipped)` : ""}.`,
    createdCount,
    skippedDuplicateCount,
    failedCount: rowErrors.length,
    rowErrors,
  };
}
