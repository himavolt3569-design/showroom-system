"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireErpSession } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";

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
  mintedIds?: string[];
  productCount?: number;
  totalUnits?: number;
}

const mintSchema = z.object({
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

export async function generateBarcodeBatchAction(
  _prevState: BarcodeActionResult,
  formData: FormData
): Promise<BarcodeActionResult> {
  await requireErpSession([
    "SUPER_ADMIN",
    "SHOWROOM_ADMIN",
    "DISPATCH_OFFICER",
  ]);

  const parsed = mintSchema.safeParse({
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

  const supabase = await createSupabaseServerClient();

  const [{ data: hqOrg }, { data: product }] = await Promise.all([
    supabase
      .from("organizations")
      .select("id, code, name")
      .eq("org_type", "SHOWROOM_HQ")
      .is("deleted_at", null)
      .limit(1)
      .maybeSingle(),
    supabase
      .from("products")
      .select("id, sku_code, tracking_mode")
      .eq("id", d.productId)
      .is("deleted_at", null)
      .maybeSingle(),
  ]);

  if (!hqOrg) {
    return {
      ok: false,
      error: "Central Showroom HQ (SHOWROOM_HQ) was not found.",
    };
  }

  if (!product) {
    return { ok: false, error: "Selected product SKU was not found." };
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

  const idempotencyKey = `MINT-${product.sku_code}-${d.batchId}-${crypto.randomUUID()}`;

  const { data, error } = await supabase.rpc("generate_barcode_batch", {
    p_product_id: product.id,
    p_showroom_org_id: hqOrg.id,
    p_province_code: d.provinceCode,
    p_batch_id: d.batchId,
    p_quantity: d.quantity,
    p_unit_valuation: numericValuation,
    p_create_master_carton: d.createMasterCarton,
    p_manufactured_at: d.manufacturedAt ? d.manufacturedAt : null,
    p_expires_at: d.expiresAt ? d.expiresAt : null,
    p_idempotency_key: idempotencyKey,
  });

  if (error) {
    return { ok: false, error: error.message };
  }

  const batchResult = data as unknown as GeneratedBarcodeBatchResult;

  revalidatePath("/barcodes");
  revalidatePath("/catalog");
  revalidatePath("/dashboard");
  revalidatePath("/dispatch");

  return {
    ok: true,
    message: `Minted ${batchResult.total_units} ${
      product.tracking_mode === "SERIALIZED" ? "serialized units" : "batch lot units"
    } for ${product.sku_code} (Batch ${batchResult.batch_id})${
      batchResult.master_carton_barcode
        ? ` + Master Carton ${batchResult.master_carton_barcode}`
        : ""
    }.`,
    batchResult,
  };
}

export async function generateBulkBarcodeBatchesAction(rawInput: {
  provinceCode: "KOS" | "MAD" | "BAG" | "GAN" | "LUM" | "KAR" | "SUD";
  batchId: string;
  manufacturedAt?: string;
  expiresAt?: string;
  items: BulkBarcodeMintItemInput[];
}): Promise<BulkBarcodeActionResult> {
  await requireErpSession([
    "SUPER_ADMIN",
    "SHOWROOM_ADMIN",
    "DISPATCH_OFFICER",
  ]);

  const parsed = bulkMintSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid bulk minting payload.",
    };
  }

  const d = parsed.data;
  if (d.batchId.length < 2) {
    return {
      ok: false,
      error: "Batch ID must contain at least 2 alphanumeric characters.",
    };
  }

  const supabase = await createSupabaseServerClient();

  const [{ data: hqOrg }, { data: products }] = await Promise.all([
    supabase
      .from("organizations")
      .select("id")
      .eq("org_type", "SHOWROOM_HQ")
      .is("deleted_at", null)
      .limit(1)
      .maybeSingle(),
    supabase
      .from("products")
      .select("id, sku_code, name, tracking_mode")
      .in(
        "id",
        d.items.map((i) => i.productId)
      )
      .is("deleted_at", null),
  ]);

  if (!hqOrg) {
    return { ok: false, error: "Central Showroom HQ not found." };
  }

  const productMap = new Map((products ?? []).map((p) => [p.id, p]));

  for (const item of d.items) {
    const prod = productMap.get(item.productId);
    if (!prod) {
      return { ok: false, error: `Product ${item.productId} not found.` };
    }
    if (prod.tracking_mode === "SERIALIZED" && item.quantity > 500) {
      return {
        ok: false,
        error: `${prod.sku_code} is SERIALIZED and capped at 500 units per batch.`,
      };
    }
  }

  const mintedIds: string[] = [];
  let totalUnits = 0;
  let totalCartons = 0;

  for (const item of d.items) {
    const prod = productMap.get(item.productId)!;
    const idempotencyKey = `BMINT-${prod.sku_code}-${d.batchId}-${crypto.randomUUID()}`;

    const { data, error } = await supabase.rpc("generate_barcode_batch", {
      p_product_id: prod.id,
      p_showroom_org_id: hqOrg.id,
      p_province_code: d.provinceCode,
      p_batch_id: d.batchId,
      p_quantity: item.quantity,
      p_unit_valuation: item.unitValuation ?? null,
      p_create_master_carton: item.createMasterCarton,
      p_manufactured_at: d.manufacturedAt ? d.manufacturedAt : null,
      p_expires_at: d.expiresAt ? d.expiresAt : null,
      p_idempotency_key: idempotencyKey,
    });

    if (error) {
      return {
        ok: false,
        error: `Failed on ${prod.sku_code}: ${error.message}`,
      };
    }

    const res = data as unknown as GeneratedBarcodeBatchResult;
    totalUnits += Number(res.total_units ?? item.quantity);
    if (res.master_carton_id) {
      mintedIds.push(res.master_carton_id);
      totalCartons += 1;
    }
    for (const b of res.barcodes ?? []) {
      mintedIds.push(b.id);
    }
  }

  revalidatePath("/barcodes");
  revalidatePath("/catalog");
  revalidatePath("/dashboard");
  revalidatePath("/dispatch");

  return {
    ok: true,
    message: `Bulk minted ${totalUnits.toLocaleString()} total units across ${d.items.length} SKU(s) in Batch ${d.batchId}${
      totalCartons > 0 ? ` + ${totalCartons} Master Carton(s)` : ""
    }.`,
    mintedIds,
    productCount: d.items.length,
    totalUnits,
  };
}
