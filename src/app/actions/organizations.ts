"use server";

import { randomInt } from "crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  invalidateErpSessionCache,
  requireErpSession,
} from "@/lib/auth/session";
import {
  isMissingColumnError,
  normalizeTenantIdempotencyKey,
} from "@/lib/auth/tenant";
import { hashOfflinePin } from "@/lib/nepal";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { OrgType, PriceTier, SettlementMode, UserRole } from "@/types/database";

export interface OrgActionResult {
  ok: boolean;
  error?: string;
  message?: string;
  idempotentReplay?: boolean;
}

export interface BulkShopImportRow {
  name: string;
  province_code: string;
  contact_person: string;
  phone: string;
  pan_vat?: string;
  address?: string;
  settlement_mode?: string;
  credit_limit?: string | number;
  owner_email?: string;
  owner_password?: string;
  offline_pin?: string;
}

export interface BulkShopRowStatus {
  rowNumber: number;
  name: string;
  code?: string;
  ownerEmail?: string;
  status: "CREATED" | "FAILED";
  message: string;
}

export interface BulkShopImportResult {
  ok: boolean;
  error?: string;
  totalRows: number;
  createdCount: number;
  failedCount: number;
  results: BulkShopRowStatus[];
}

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function randomCodeSuffix(length = 4): string {
  let out = "";
  for (let i = 0; i < length; i++) {
    out += CODE_ALPHABET[randomInt(0, CODE_ALPHABET.length)];
  }
  return out;
}

function getOrgCodePrefix(orgType: "REGIONAL_WAREHOUSE" | "SHOPKEEPER" | "SUB_DEALER"): string {
  if (orgType === "SUB_DEALER") return "SUB";
  if (orgType === "REGIONAL_WAREHOUSE") return "WH";
  return "SHP";
}

async function generateUniqueOrgCode(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  orgType: "REGIONAL_WAREHOUSE" | "SHOPKEEPER" | "SUB_DEALER",
  provinceId: number,
  knownCodes?: Set<string>
): Promise<string> {
  const { data: province } = await admin
    .from("provinces")
    .select("code")
    .eq("id", provinceId)
    .maybeSingle();

  const provCode =
    (province?.code ?? `P${provinceId}`)
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "")
      .slice(0, 4) || "NP";
  const prefix = getOrgCodePrefix(orgType);

  for (let attempt = 0; attempt < 20; attempt++) {
    const candidate = `${prefix}-${provCode}-${randomCodeSuffix(4)}`;
    if (knownCodes?.has(candidate)) {
      continue;
    }
    const { data } = await admin
      .from("organizations")
      .select("id")
      .eq("code", candidate)
      .maybeSingle();
    if (!data) {
      knownCodes?.add(candidate);
      return candidate;
    }
  }

  const fallback = `${prefix}-${provCode}-${randomCodeSuffix(6)}`;
  knownCodes?.add(fallback);
  return fallback;
}

const orgSchema = z.object({
  code: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase().replace(/[^A-Z0-9-]/g, ""))
    .refine(
      (v) => v === "" || (v.length >= 3 && v.length <= 32),
      "Organization code must be 3–32 characters (or leave blank to auto-generate)."
    ),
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

const shopWithOwnerSchema = orgSchema.extend({
  ownerFullName: z.string().trim().max(120).optional().nullable(),
  ownerEmail: z
    .string()
    .trim()
    .toLowerCase()
    .email("Enter a valid owner login email."),
  ownerPassword: z
    .string()
    .min(8, "Owner password must be at least 8 characters."),
  offlinePin: z
    .string()
    .trim()
    .regex(/^\d{4,6}$/, "Offline POS PIN must be 4 to 6 numeric digits."),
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
    code: formData.get("code") ?? "",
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
  const admin = createSupabaseAdminClient();

  let effectiveOrgType = d.orgType;
  let effectiveParentId = d.parentOrgId ?? null;

  if (session.role === "SHOPKEEPER") {
    effectiveOrgType = "SUB_DEALER";
    effectiveParentId = session.orgId;
  } else if (!effectiveParentId) {
    const { data: hq } = await admin
      .from("organizations")
      .select("id")
      .eq("org_type", "SHOWROOM_HQ")
      .is("deleted_at", null)
      .limit(1)
      .maybeSingle();
    effectiveParentId = hq?.id ?? null;
  }

  const supabase = await createSupabaseServerClient();
  const idem = normalizeTenantIdempotencyKey(
    session.orgId,
    formData.get("idempotencyKey")?.toString(),
    "ORG"
  );

  if (idem.wasProvided) {
    const { data: existingOrg, error: idemErr } = await admin
      .from("organizations")
      .select("id, code, name")
      .eq("idempotency_key", idem.key)
      .is("deleted_at", null)
      .maybeSingle();

    if (!idemErr && existingOrg) {
      return {
        ok: true,
        idempotentReplay: true,
        message: `Organization ${existingOrg.code} already created (duplicate request safely ignored).`,
      };
    }
  }

  const isAutoCode = d.code === "";
  let finalCode = d.code;
  let insertErrorMsg = "Failed to create organization.";

  for (let attempt = 0; attempt < (isAutoCode ? 5 : 1); attempt++) {
    if (isAutoCode) {
      finalCode = await generateUniqueOrgCode(
        admin,
        effectiveOrgType,
        d.provinceId
      );
    }

    const baseOrgRow = {
      code: finalCode,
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
    };

    const insertPayload = {
      ...baseOrgRow,
      ...(idem.wasProvided ? { idempotency_key: idem.key } : {}),
    } as Partial<import("@/types/database").OrganizationRow>;

    let { error } = await supabase
      .from("organizations")
      .insert(insertPayload);

    if (error && isMissingColumnError(error)) {
      const retry = await supabase.from("organizations").insert(baseOrgRow);
      error = retry.error;
    }

    if (!error) {
      revalidatePath("/organizations");
      revalidatePath("/users");
      revalidatePath("/dashboard");
      return { ok: true, message: `Organization ${finalCode} created.` };
    }

    insertErrorMsg = error.message;
    if (!isAutoCode || error.code !== "23505") {
      break;
    }
  }

  return { ok: false, error: insertErrorMsg };
}

export async function createShopWithOwnerAction(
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
  const rawOrgType = formData.get("orgType");
  const rawSettlement = formData.get("settlementMode");
  const rawTier = formData.get("defaultPriceTier");

  const parsed = shopWithOwnerSchema.safeParse({
    code: formData.get("code") ?? "",
    name: formData.get("name"),
    orgType:
      typeof rawOrgType === "string" && rawOrgType !== ""
        ? rawOrgType
        : session.role === "SHOPKEEPER"
          ? "SUB_DEALER"
          : "SHOPKEEPER",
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
    settlementMode:
      typeof rawSettlement === "string" && rawSettlement !== ""
        ? rawSettlement
        : "CONSIGNMENT",
    defaultPriceTier:
      typeof rawTier === "string" && rawTier !== ""
        ? rawTier
        : session.role === "SHOPKEEPER"
          ? "SUB_DEALER"
          : "WHOLESALE",
    creditLimit: formData.get("creditLimit") || 500000,
    ownerFullName: formData.get("ownerFullName"),
    ownerEmail: formData.get("ownerEmail"),
    ownerPassword: formData.get("ownerPassword"),
    offlinePin: formData.get("offlinePin"),
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid shop or owner details.",
    };
  }

  const d = parsed.data;
  const admin = createSupabaseAdminClient();

  let effectiveOrgType: "REGIONAL_WAREHOUSE" | "SHOPKEEPER" | "SUB_DEALER" =
    d.orgType;
  let effectiveParentId = d.parentOrgId ?? null;

  if (session.role === "SHOPKEEPER") {
    effectiveOrgType = "SUB_DEALER";
    effectiveParentId = session.orgId;
  } else if (!effectiveParentId) {
    const { data: hq } = await admin
      .from("organizations")
      .select("id")
      .eq("org_type", "SHOWROOM_HQ")
      .is("deleted_at", null)
      .limit(1)
      .maybeSingle();
    effectiveParentId = hq?.id ?? null;
  }

  const shopIdem = normalizeTenantIdempotencyKey(
    session.orgId,
    formData.get("idempotencyKey")?.toString(),
    "SHOPOWN"
  );

  if (shopIdem.wasProvided) {
    const { data: existingOrg, error: idemErr } = await admin
      .from("organizations")
      .select("id, code, name")
      .eq("idempotency_key", shopIdem.key)
      .is("deleted_at", null)
      .maybeSingle();

    if (!idemErr && existingOrg) {
      return {
        ok: true,
        idempotentReplay: true,
        message: `${existingOrg.name} (${existingOrg.code}) already created (duplicate submission safely ignored).`,
      };
    }
  }

  const { data: existingUser } = await admin
    .from("users")
    .select("id")
    .eq("email", d.ownerEmail)
    .maybeSingle();

  if (existingUser) {
    return {
      ok: false,
      error: `Email ${d.ownerEmail} is already registered to another ERP user.`,
    };
  }

  const ownerRole: UserRole =
    effectiveOrgType === "SUB_DEALER"
      ? "SUB_DEALER"
      : effectiveOrgType === "REGIONAL_WAREHOUSE"
        ? "PROVINCE_MANAGER"
        : "SHOPKEEPER";
  const ownerName =
    d.ownerFullName && d.ownerFullName.length >= 2
      ? d.ownerFullName
      : d.contactPerson;

  const isAutoCode = d.code === "";
  let createdOrg: { id: string; code: string } | null = null;
  let orgErrMsg = "Failed to create shop organization.";

  for (let attempt = 0; attempt < (isAutoCode ? 5 : 1); attempt++) {
    const candidateCode = isAutoCode
      ? await generateUniqueOrgCode(admin, effectiveOrgType, d.provinceId)
      : d.code;

    const baseRow = {
      code: candidateCode,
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
    };

    const insertPayload = {
      ...baseRow,
      ...(shopIdem.wasProvided ? { idempotency_key: shopIdem.key } : {}),
    } as Partial<import("@/types/database").OrganizationRow>;

    let { data: insertedOrg, error: orgErr } = await admin
      .from("organizations")
      .insert(insertPayload)
      .select("id, code")
      .single();

    if (orgErr && isMissingColumnError(orgErr)) {
      const retry = await admin
        .from("organizations")
        .insert(baseRow)
        .select("id, code")
        .single();
      insertedOrg = retry.data;
      orgErr = retry.error;
    }

    if (!orgErr && insertedOrg) {
      createdOrg = insertedOrg;
      break;
    }

    orgErrMsg = orgErr?.message ?? orgErrMsg;
    if (!isAutoCode || orgErr?.code !== "23505") {
      break;
    }
  }

  if (!createdOrg) {
    return { ok: false, error: orgErrMsg };
  }

  const { data: createdAuth, error: authErr } =
    await admin.auth.admin.createUser({
      email: d.ownerEmail,
      password: d.ownerPassword,
      email_confirm: true,
      user_metadata: { full_name: ownerName },
      app_metadata: {
        role: ownerRole,
        org_id: createdOrg.id,
        province_id: d.provinceId,
        shop_id: createdOrg.id,
      },
    });

  if (authErr || !createdAuth.user) {
    await admin.from("organizations").delete().eq("id", createdOrg.id);
    return {
      ok: false,
      error: authErr?.message ?? "Failed to create owner auth login.",
    };
  }

  const userId = createdAuth.user.id;
  const pinHash = await hashOfflinePin(d.offlinePin);

  const { error: userErr } = await admin.from("users").insert({
    id: userId,
    full_name: ownerName,
    email: d.ownerEmail,
    phone: d.phone,
    primary_org_id: createdOrg.id,
    offline_pin_hash: pinHash,
    is_active: true,
  });

  if (userErr) {
    await admin.auth.admin.deleteUser(userId);
    await admin.from("organizations").delete().eq("id", createdOrg.id);
    return { ok: false, error: `Failed to insert owner profile: ${userErr.message}` };
  }

  const { error: roleErr } = await admin.from("user_roles").insert({
    user_id: userId,
    role: ownerRole,
    org_id: createdOrg.id,
    province_id: d.provinceId,
    shop_id: createdOrg.id,
    is_primary: true,
    assigned_by: session.user.id,
  });

  if (roleErr) {
    await admin.auth.admin.deleteUser(userId);
    await admin.from("organizations").delete().eq("id", createdOrg.id);
    return { ok: false, error: `Failed to assign owner role: ${roleErr.message}` };
  }

  revalidatePath("/organizations");
  revalidatePath("/users");
  revalidatePath("/dashboard");
  return {
    ok: true,
    message: `Created ${d.name} (${createdOrg.code}) with owner login ${d.ownerEmail}.`,
  };
}

export async function bulkImportShopsCsvAction(
  rows: BulkShopImportRow[]
): Promise<BulkShopImportResult> {
  const session = await requireErpSession(["SUPER_ADMIN", "SHOWROOM_ADMIN"]);

  if (!Array.isArray(rows) || rows.length === 0) {
    return {
      ok: false,
      error: "Provide at least 1 shop row to import.",
      totalRows: 0,
      createdCount: 0,
      failedCount: 0,
      results: [],
    };
  }

  if (rows.length > 500) {
    return {
      ok: false,
      error: "Maximum 500 shops per CSV batch. Split larger lists into multiple batches.",
      totalRows: rows.length,
      createdCount: 0,
      failedCount: rows.length,
      results: [],
    };
  }

  const admin = createSupabaseAdminClient();
  const [
    { data: provinces },
    { data: hqOrg },
    { data: existingOrgs },
    { data: existingUsers },
  ] = await Promise.all([
    admin.from("provinces").select("id, code, name_en"),
    admin
      .from("organizations")
      .select("id")
      .eq("org_type", "SHOWROOM_HQ")
      .is("deleted_at", null)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle(),
    admin.from("organizations").select("code"),
    admin.from("users").select("email").not("email", "is", null),
  ]);

  if (!hqOrg) {
    return {
      ok: false,
      error: "Central Store HQ (SRA-HQ-001) not found.",
      totalRows: rows.length,
      createdCount: 0,
      failedCount: rows.length,
      results: [],
    };
  }

  const provinceList = provinces ?? [];
  const knownCodes = new Set(
    (existingOrgs ?? []).map((o) => o.code.toUpperCase())
  );
  const knownEmails = new Set(
    (existingUsers ?? [])
      .map((u) => (u.email ?? "").trim().toLowerCase())
      .filter(Boolean)
  );

  function resolveProvince(raw: string): { id: number; code: string } | null {
    const val = raw.trim().toUpperCase();
    if (!val) return null;
    const numericMatch = val.match(/^P?([1-7])$/);
    if (numericMatch) {
      const id = Number(numericMatch[1]);
      const found = provinceList.find((p) => p.id === id);
      return found ? { id: found.id, code: found.code } : null;
    }
    const byCode = provinceList.find((p) => p.code.toUpperCase() === val);
    if (byCode) return { id: byCode.id, code: byCode.code };
    const byName = provinceList.find((p) =>
      p.name_en.toUpperCase().includes(val)
    );
    return byName ? { id: byName.id, code: byName.code } : null;
  }

  const results: BulkShopRowStatus[] = [];
  let createdCount = 0;
  let failedCount = 0;

  for (let i = 0; i < rows.length; i++) {
    const rowNumber = i + 1;
    const raw = rows[i];
    const name = String(raw.name ?? "").trim();
    const contactPerson = String(raw.contact_person ?? "").trim();
    const phone = String(raw.phone ?? "").trim();
    const panVat = String(raw.pan_vat ?? "").trim() || null;
    const address = String(raw.address ?? "").trim() || null;
    const ownerEmail = String(raw.owner_email ?? "").trim().toLowerCase();
    const ownerPassword = String(raw.owner_password ?? "");
    const offlinePin = String(raw.offline_pin ?? "").trim();

    if (name.length < 2) {
      failedCount++;
      results.push({
        rowNumber,
        name: name || `Row ${rowNumber}`,
        ownerEmail: ownerEmail || undefined,
        status: "FAILED",
        message: "Shop name must be at least 2 characters.",
      });
      continue;
    }

    const province = resolveProvince(String(raw.province_code ?? ""));
    if (!province) {
      failedCount++;
      results.push({
        rowNumber,
        name,
        ownerEmail: ownerEmail || undefined,
        status: "FAILED",
        message: `Invalid province_code "${raw.province_code}". Use KOS, MAD, BAG, GAN, LUM, KAR, SUD or 1–7.`,
      });
      continue;
    }

    if (contactPerson.length < 2 || phone.length < 7) {
      failedCount++;
      results.push({
        rowNumber,
        name,
        ownerEmail: ownerEmail || undefined,
        status: "FAILED",
        message: "Contact person (min 2 chars) and phone (min 7 chars) are required.",
      });
      continue;
    }

    const rawSettlement = String(raw.settlement_mode ?? "")
      .trim()
      .toUpperCase();
    const settlementMode: SettlementMode =
      rawSettlement === ""
        ? "CONSIGNMENT"
        : rawSettlement === "CONSIGNMENT" ||
            rawSettlement === "CREDIT_WHOLESALE" ||
            rawSettlement === "HYBRID"
          ? rawSettlement
          : ("INVALID" as SettlementMode);

    if ((settlementMode as string) === "INVALID") {
      failedCount++;
      results.push({
        rowNumber,
        name,
        ownerEmail: ownerEmail || undefined,
        status: "FAILED",
        message: `Invalid settlement_mode "${raw.settlement_mode}". Use CONSIGNMENT, CREDIT_WHOLESALE, or HYBRID.`,
      });
      continue;
    }

    const rawCredit =
      raw.credit_limit === undefined ||
      raw.credit_limit === null ||
      String(raw.credit_limit).trim() === ""
        ? 500000
        : Number(raw.credit_limit);

    if (!Number.isFinite(rawCredit) || rawCredit < 0) {
      failedCount++;
      results.push({
        rowNumber,
        name,
        ownerEmail: ownerEmail || undefined,
        status: "FAILED",
        message: "credit_limit must be a valid non-negative number.",
      });
      continue;
    }

    if (ownerEmail) {
      const emailCheck = z.string().email().safeParse(ownerEmail);
      if (!emailCheck.success) {
        failedCount++;
        results.push({
          rowNumber,
          name,
          ownerEmail,
          status: "FAILED",
          message: "Invalid owner_email format.",
        });
        continue;
      }
      if (knownEmails.has(ownerEmail)) {
        failedCount++;
        results.push({
          rowNumber,
          name,
          ownerEmail,
          status: "FAILED",
          message: `Email ${ownerEmail} is already registered.`,
        });
        continue;
      }
      if (ownerPassword.length < 8) {
        failedCount++;
        results.push({
          rowNumber,
          name,
          ownerEmail,
          status: "FAILED",
          message: "owner_password must be at least 8 characters when owner_email is provided.",
        });
        continue;
      }
      if (!/^\d{4,6}$/.test(offlinePin)) {
        failedCount++;
        results.push({
          rowNumber,
          name,
          ownerEmail,
          status: "FAILED",
          message: "offline_pin must be 4 to 6 digits when owner_email is provided.",
        });
        continue;
      }
    }

    const provPrefix = province.code.toUpperCase().slice(0, 4);
    let shopCode = `SHP-${provPrefix}-${randomCodeSuffix(4)}`;
    while (knownCodes.has(shopCode)) {
      shopCode = `SHP-${provPrefix}-${randomCodeSuffix(4)}`;
    }
    knownCodes.add(shopCode);

    const { data: createdOrg, error: orgErr } = await admin
      .from("organizations")
      .insert({
        code: shopCode,
        name,
        org_type: "SHOPKEEPER" satisfies OrgType,
        parent_org_id: hqOrg.id,
        province_id: province.id,
        pan_vat_number: panVat,
        contact_person: contactPerson,
        phone,
        address_detail: address,
        settlement_mode: settlementMode,
        default_price_tier: "WHOLESALE" satisfies PriceTier,
        credit_limit: rawCredit,
        is_active: true,
      })
      .select("id, code")
      .single();

    if (orgErr || !createdOrg) {
      failedCount++;
      results.push({
        rowNumber,
        name,
        code: shopCode,
        ownerEmail: ownerEmail || undefined,
        status: "FAILED",
        message: orgErr?.message ?? "Failed to create shop organization.",
      });
      continue;
    }

    if (ownerEmail) {
      const { data: authCreated, error: authErr } =
        await admin.auth.admin.createUser({
          email: ownerEmail,
          password: ownerPassword,
          email_confirm: true,
          user_metadata: { full_name: contactPerson },
          app_metadata: {
            role: "SHOPKEEPER",
            org_id: createdOrg.id,
            province_id: province.id,
            shop_id: createdOrg.id,
          },
        });

      if (authErr || !authCreated.user) {
        await admin.from("organizations").delete().eq("id", createdOrg.id);
        failedCount++;
        results.push({
          rowNumber,
          name,
          code: createdOrg.code,
          ownerEmail,
          status: "FAILED",
          message: authErr?.message ?? "Failed to create owner Auth login.",
        });
        continue;
      }

      const userId = authCreated.user.id;
      const pinHash = await hashOfflinePin(offlinePin);

      const { error: userErr } = await admin.from("users").insert({
        id: userId,
        full_name: contactPerson,
        email: ownerEmail,
        phone,
        primary_org_id: createdOrg.id,
        offline_pin_hash: pinHash,
        is_active: true,
      });

      if (userErr) {
        await admin.auth.admin.deleteUser(userId);
        await admin.from("organizations").delete().eq("id", createdOrg.id);
        failedCount++;
        results.push({
          rowNumber,
          name,
          code: createdOrg.code,
          ownerEmail,
          status: "FAILED",
          message: userErr.message,
        });
        continue;
      }

      const { error: roleErr } = await admin.from("user_roles").insert({
        user_id: userId,
        role: "SHOPKEEPER",
        org_id: createdOrg.id,
        province_id: province.id,
        shop_id: createdOrg.id,
        is_primary: true,
        assigned_by: session.user.id,
      });

      if (roleErr) {
        await admin.auth.admin.deleteUser(userId);
        await admin.from("organizations").delete().eq("id", createdOrg.id);
        failedCount++;
        results.push({
          rowNumber,
          name,
          code: createdOrg.code,
          ownerEmail,
          status: "FAILED",
          message: roleErr.message,
        });
        continue;
      }

      knownEmails.add(ownerEmail);
    }

    createdCount++;
    results.push({
      rowNumber,
      name,
      code: createdOrg.code,
      ownerEmail: ownerEmail || undefined,
      status: "CREATED",
      message: ownerEmail
        ? `Created shop ${createdOrg.code} + owner login.`
        : `Created shop ${createdOrg.code} (no owner login).`,
    });
  }

  revalidatePath("/organizations");
  revalidatePath("/users");
  revalidatePath("/dashboard");

  return {
    ok: createdCount > 0,
    totalRows: rows.length,
    createdCount,
    failedCount,
    results,
  };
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
    code: formData.get("code") ?? "",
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
  if (d.parentOrgId === id) {
    return {
      ok: false,
      error: "An organization cannot be its own parent.",
    };
  }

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

  invalidateErpSessionCache();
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

  if (session.role === "SHOPKEEPER") {
    const { data: target } = await supabase
      .from("organizations")
      .select("parent_org_id, org_type")
      .eq("id", orgId)
      .maybeSingle();

    if (
      !target ||
      target.org_type !== "SUB_DEALER" ||
      target.parent_org_id !== session.orgId
    ) {
      return {
        ok: false,
        error: "Shopkeepers can only pause/activate their own linked Sub-Dealers.",
      };
    }
  }

  const { error } = await supabase
    .from("organizations")
    .update({ is_active: nextActive })
    .eq("id", orgId);

  if (error) {
    return { ok: false, error: error.message };
  }

  invalidateErpSessionCache();
  revalidatePath("/organizations");
  revalidatePath("/dashboard");
  return {
    ok: true,
    message: nextActive ? "Organization reactivated." : "Organization paused.",
  };
}
