"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireErpSession } from "@/lib/auth/session";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface OrgActionResult {
  ok: boolean;
  error?: string;
  message?: string;
}

const orgSchema = z.object({
  code: z
    .string()
    .trim()
    .min(3, "Organization code must be at least 3 characters.")
    .max(32)
    .transform((v) => v.toUpperCase().replace(/[^A-Z0-9-]/g, "")),
  name: z.string().trim().min(2, "Organization name is required."),
  orgType: z.enum(["REGIONAL_WAREHOUSE", "SHOPKEEPER", "SUB_DEALER"]),
  parentOrgId: z.string().uuid().nullable().optional(),
  provinceId: z.coerce.number().int().min(1).max(7),
  locationId: z.string().uuid().nullable().optional(),
  panVatNumber: z.string().trim().max(32).optional().nullable(),
  contactPerson: z.string().trim().min(2, "Contact person is required."),
  phone: z.string().trim().min(7, "Phone number is required."),
  altPhone: z.string().trim().optional().nullable(),
  addressDetail: z.string().trim().optional().nullable(),
  settlementMode: z.enum(["CONSIGNMENT", "CREDIT_WHOLESALE", "HYBRID"]),
  defaultPriceTier: z.enum(["RETAIL", "WHOLESALE", "SUB_DEALER"]),
  creditLimit: z.coerce.number().min(0, "Credit limit cannot be negative."),
});

export async function createOrganizationAction(
  _prevState: OrgActionResult,
  formData: FormData
): Promise<OrgActionResult> {
  const session = await requireErpSession([
    "SUPER_ADMIN",
    "SHOWROOM_ADMIN",
    "SHOPKEEPER",
  ]);

  const rawParent = formData.get("parentOrgId");
  const rawLocation = formData.get("locationId");

  const parsed = orgSchema.safeParse({
    code: formData.get("code"),
    name: formData.get("name"),
    orgType: formData.get("orgType"),
    parentOrgId:
      typeof rawParent === "string" && rawParent.trim() !== ""
        ? rawParent.trim()
        : null,
    provinceId: formData.get("provinceId"),
    locationId:
      typeof rawLocation === "string" && rawLocation.trim() !== ""
        ? rawLocation.trim()
        : null,
    panVatNumber: formData.get("panVatNumber"),
    contactPerson: formData.get("contactPerson"),
    phone: formData.get("phone"),
    altPhone: formData.get("altPhone"),
    addressDetail: formData.get("addressDetail"),
    settlementMode: formData.get("settlementMode"),
    defaultPriceTier: formData.get("defaultPriceTier"),
    creditLimit: formData.get("creditLimit") || 0,
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid organization data.",
    };
  }

  const d = parsed.data;
  let effectiveOrgType = d.orgType;
  let effectiveParentId = d.parentOrgId ?? null;

  if (session.role === "SHOPKEEPER") {
    effectiveOrgType = "SUB_DEALER";
    effectiveParentId = session.orgId;
  } else if (!effectiveParentId) {
    const admin = createSupabaseAdminClient();
    const { data: hq } = await admin
      .from("organizations")
      .select("id")
      .eq("org_type", "SHOWROOM_HQ")
      .limit(1)
      .maybeSingle();
    effectiveParentId = hq?.id ?? null;
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("organizations").insert({
    code: d.code,
    name: d.name,
    org_type: effectiveOrgType,
    parent_org_id: effectiveParentId,
    province_id: d.provinceId,
    location_id: d.locationId ?? null,
    pan_vat_number: d.panVatNumber || null,
    contact_person: d.contactPerson,
    phone: d.phone,
    alt_phone: d.altPhone || null,
    address_detail: d.addressDetail || null,
    settlement_mode: d.settlementMode,
    default_price_tier: d.defaultPriceTier,
    credit_limit: d.creditLimit,
    is_active: true,
  });

  if (error) {
    return { ok: false, error: error.message };
  }

  revalidatePath("/organizations");
  revalidatePath("/dashboard");
  return { ok: true, message: `Organization ${d.code} created.` };
}

export async function updateOrganizationAction(
  _prevState: OrgActionResult,
  formData: FormData
): Promise<OrgActionResult> {
  const session = await requireErpSession([
    "SUPER_ADMIN",
    "SHOWROOM_ADMIN",
    "SHOPKEEPER",
  ]);

  const id = formData.get("id");
  if (typeof id !== "string" || id.trim() === "") {
    return { ok: false, error: "Organization ID is required." };
  }

  const rawParent = formData.get("parentOrgId");
  const rawLocation = formData.get("locationId");

  const parsed = orgSchema.safeParse({
    code: formData.get("code"),
    name: formData.get("name"),
    orgType: formData.get("orgType"),
    parentOrgId:
      typeof rawParent === "string" && rawParent.trim() !== ""
        ? rawParent.trim()
        : null,
    provinceId: formData.get("provinceId"),
    locationId:
      typeof rawLocation === "string" && rawLocation.trim() !== ""
        ? rawLocation.trim()
        : null,
    panVatNumber: formData.get("panVatNumber"),
    contactPerson: formData.get("contactPerson"),
    phone: formData.get("phone"),
    altPhone: formData.get("altPhone"),
    addressDetail: formData.get("addressDetail"),
    settlementMode: formData.get("settlementMode"),
    defaultPriceTier: formData.get("defaultPriceTier"),
    creditLimit: formData.get("creditLimit") || 0,
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid organization data.",
    };
  }

  const d = parsed.data;
  const supabase = await createSupabaseServerClient();

  if (session.role === "SHOPKEEPER") {
    const { data: target } = await supabase
      .from("organizations")
      .select("parent_org_id, org_type")
      .eq("id", id)
      .maybeSingle();

    if (
      !target ||
      target.org_type !== "SUB_DEALER" ||
      target.parent_org_id !== session.orgId
    ) {
      return {
        ok: false,
        error: "Shopkeepers can only edit their own linked Sub-Dealers.",
      };
    }
  }

  const { error } = await supabase
    .from("organizations")
    .update({
      name: d.name,
      org_type: session.role === "SHOPKEEPER" ? "SUB_DEALER" : d.orgType,
      parent_org_id:
        session.role === "SHOPKEEPER" ? session.orgId : (d.parentOrgId ?? null),
      province_id: d.provinceId,
      location_id: d.locationId ?? null,
      pan_vat_number: d.panVatNumber || null,
      contact_person: d.contactPerson,
      phone: d.phone,
      alt_phone: d.altPhone || null,
      address_detail: d.addressDetail || null,
      settlement_mode: d.settlementMode,
      default_price_tier: d.defaultPriceTier,
      credit_limit: d.creditLimit,
    })
    .eq("id", id);

  if (error) {
    return { ok: false, error: error.message };
  }

  revalidatePath("/organizations");
  revalidatePath("/dashboard");
  return { ok: true, message: `Updated ${d.name}.` };
}

export async function toggleOrganizationStatusAction(
  orgId: string,
  nextActive: boolean
): Promise<OrgActionResult> {
  const session = await requireErpSession([
    "SUPER_ADMIN",
    "SHOWROOM_ADMIN",
    "SHOPKEEPER",
  ]);

  const supabase = await createSupabaseServerClient();

  if (orgId === session.orgId) {
    return { ok: false, error: "You cannot deactivate your own organization." };
  }

  const { error } = await supabase
    .from("organizations")
    .update({ is_active: nextActive })
    .eq("id", orgId);

  if (error) {
    return { ok: false, error: error.message };
  }

  revalidatePath("/organizations");
  revalidatePath("/dashboard");
  return {
    ok: true,
    message: nextActive ? "Organization reactivated." : "Organization paused.",
  };
}
