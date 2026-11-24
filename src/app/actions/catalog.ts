"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireErpSession } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { Json, PriceTier } from "@/types/database";

export interface CatalogActionResult {
  ok: boolean;
  error?: string;
  message?: string;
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

function parseSpecifications(raw?: string): { ok: true; value: Json } | { ok: false; error: string } {
  if (!raw || raw.trim() === "") {
    return { ok: true, value: {} };
  }
  try {
    const parsed = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return { ok: false, error: "Specifications must be a JSON object (e.g. {\"warranty_months\": 24})." };
    }
    return { ok: true, value: parsed as Json };
  } catch {
    return {
      ok: false,
      error: "Invalid JSON in Specifications field. Example: {\"warranty_months\": 24}",
    };
  }
}

export async function createProductWithTiersAction(
  _prevState: CatalogActionResult,
  formData: FormData
): Promise<CatalogActionResult> {
  const session = await requireErpSession(["SUPER_ADMIN", "SHOWROOM_ADMIN"]);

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

  const supabase = await createSupabaseServerClient();

  // Auto-generate guaranteed unique uppercase alphanumeric SKU code
  const prefix = buildSkuPrefix(d.category, d.name);
  const { data: existingSkus } = await supabase
    .from("products")
    .select("sku_code");
  const existingSet = new Set(
    (existingSkus ?? []).map((r) => r.sku_code.toUpperCase())
  );
  let seq = existingSet.size + 1;
  let generatedSku = `${prefix}${String(seq).padStart(3, "0")}`;
  while (existingSet.has(generatedSku)) {
    seq += 1;
    generatedSku = `${prefix}${String(seq).padStart(3, "0")}`;
  }

  const { data: insertedProduct, error: prodError } = await supabase
    .from("products")
    .insert({
      sku_code: generatedSku,
      name: d.name,
      category: d.category,
      brand: d.brand || null,
      unit_of_measure: d.unitOfMeasure.toUpperCase(),
      tracking_mode: d.trackingMode,
      tax_rate_pct: d.taxRatePct,
      reorder_level: d.reorderLevel,
      specifications: specCheck.value,
      is_active: true,
    })
    .select("*")
    .single();

  if (prodError || !insertedProduct) {
    return {
      ok: false,
      error: prodError?.message ?? "Failed to create product SKU.",
    };
  }

  const tierRows: Array<{
    product_id: string;
    tier: PriceTier;
    unit_price: number;
    min_quantity: number;
    currency: string;
    is_active: boolean;
    created_by: string;
  }> = [
    {
      product_id: insertedProduct.id,
      tier: "RETAIL",
      unit_price: d.retailPrice,
      min_quantity: 1,
      currency: "NPR",
      is_active: true,
      created_by: session.user.id,
    },
    {
      product_id: insertedProduct.id,
      tier: "WHOLESALE",
      unit_price: d.wholesalePrice,
      min_quantity: d.wholesaleMinQty,
      currency: "NPR",
      is_active: true,
      created_by: session.user.id,
    },
    {
      product_id: insertedProduct.id,
      tier: "SUB_DEALER",
      unit_price: d.subDealerPrice,
      min_quantity: d.subDealerMinQty,
      currency: "NPR",
      is_active: true,
      created_by: session.user.id,
    },
  ];

  const { error: tierError } = await supabase
    .from("product_price_tiers")
    .insert(tierRows);

  if (tierError) {
    return {
      ok: false,
      error: `SKU saved, but pricing tiers failed: ${tierError.message}`,
    };
  }

  revalidatePath("/catalog");
  revalidatePath("/barcodes");
  return {
    ok: true,
    message: `Auto-generated SKU ${generatedSku} (${d.name}) with 3-tier NPR pricing.`,
  };
}

export async function updateProductWithTiersAction(
  _prevState: CatalogActionResult,
  formData: FormData
): Promise<CatalogActionResult> {
  const session = await requireErpSession(["SUPER_ADMIN", "SHOWROOM_ADMIN"]);

  const productId = formData.get("id");
  if (typeof productId !== "string" || productId.trim() === "") {
    return { ok: false, error: "Product ID is required." };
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
      error: parsed.error.issues[0]?.message ?? "Invalid product update payload.",
    };
  }

  const d = parsed.data;
  const specCheck = parseSpecifications(d.specificationsRaw);
  if (!specCheck.ok) {
    return { ok: false, error: specCheck.error };
  }

  const supabase = await createSupabaseServerClient();

  const { data: updatedProd, error: prodErr } = await supabase
    .from("products")
    .update({
      name: d.name,
      category: d.category,
      brand: d.brand || null,
      unit_of_measure: d.unitOfMeasure.toUpperCase(),
      tax_rate_pct: d.taxRatePct,
      reorder_level: d.reorderLevel,
      specifications: specCheck.value,
    })
    .eq("id", productId)
    .select("sku_code")
    .single();

  if (prodErr) {
    return { ok: false, error: prodErr.message };
  }

  const { data: existingTiers } = await supabase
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
      const { error: deactivateErr } = await supabase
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

    const { error: insertTierErr } = await supabase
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

  revalidatePath("/catalog");
  revalidatePath("/barcodes");
  return {
    ok: true,
    message: `Updated ${updatedProd?.sku_code ?? d.name} and price tiers.`,
  };
}

export async function toggleProductStatusAction(
  productId: string,
  nextActive: boolean
): Promise<CatalogActionResult> {
  await requireErpSession(["SUPER_ADMIN", "SHOWROOM_ADMIN"]);
  const supabase = await createSupabaseServerClient();

  const { error } = await supabase
    .from("products")
    .update({ is_active: nextActive })
    .eq("id", productId);

  if (error) {
    return { ok: false, error: error.message };
  }

  revalidatePath("/catalog");
  revalidatePath("/barcodes");
  return {
    ok: true,
    message: nextActive ? "Product SKU activated." : "Product SKU archived.",
  };
}
