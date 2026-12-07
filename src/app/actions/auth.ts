"use server";

import { randomInt } from "crypto";
import { redirect } from "next/navigation";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { invalidateErpSessionCache } from "@/lib/auth/session";
import {
  isMissingColumnError,
  normalizeTenantIdempotencyKey,
} from "@/lib/auth/tenant";
import { hashOfflinePin } from "@/lib/nepal";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface AuthActionState {
  error?: string;
}

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function randomCodeSuffix(length = 4): string {
  let out = "";
  for (let i = 0; i < length; i++) {
    out += CODE_ALPHABET[randomInt(0, CODE_ALPHABET.length)];
  }
  return out;
}

async function generateCollisionFreeShopCode(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  provinceCode: string
): Promise<string> {
  const normalizedProv = provinceCode.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4) || "NP";
  for (let attempt = 0; attempt < 15; attempt++) {
    const candidate = `SHP-${normalizedProv}-${randomCodeSuffix(4)}`;
    const { data } = await admin
      .from("organizations")
      .select("id")
      .eq("code", candidate)
      .maybeSingle();
    if (!data) {
      return candidate;
    }
  }
  return `SHP-${normalizedProv}-${randomCodeSuffix(6)}`;
}

const signInSchema = z.object({
  email: z.string().trim().email("Enter a valid corporate email address."),
  password: z.string().min(1, "Password is required."),
});

const bootstrapSchema = z.object({
  fullName: z.string().trim().min(2, "Full name must be at least 2 characters."),
  email: z.string().trim().email("Enter a valid administrator email."),
  phone: z.string().trim().min(7, "Enter a valid Nepal phone number."),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters long."),
  offlinePin: z
    .string()
    .trim()
    .regex(/^\d{4,6}$/, "Offline POS PIN must be 4 to 6 numeric digits."),
});

const registerShopSchema = z.object({
  shopName: z
    .string()
    .trim()
    .min(2, "Shop name must be at least 2 characters.")
    .max(120, "Shop name is too long."),
  provinceId: z.coerce
    .number()
    .int()
    .min(1, "Select a valid Nepal province (1–7).")
    .max(7, "Select a valid Nepal province (1–7)."),
  locationId: z
    .string()
    .uuid("Select a valid district or municipality.")
    .nullable()
    .optional(),
  addressDetail: z
    .string()
    .trim()
    .min(2, "Shop address is required.")
    .max(240, "Address is too long."),
  contactPerson: z
    .string()
    .trim()
    .min(2, "Contact person name must be at least 2 characters.")
    .max(120, "Contact person name is too long."),
  phone: z
    .string()
    .trim()
    .min(7, "Enter a valid Nepal phone number.")
    .max(24, "Phone number is too long."),
  panVatNumber: z
    .string()
    .trim()
    .max(32, "PAN/VAT number cannot exceed 32 characters.")
    .nullable()
    .optional(),
  parentOrgId: z
    .string()
    .uuid("Select a valid parent organization.")
    .nullable()
    .optional(),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email("Enter a valid owner email address."),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters long."),
  offlinePin: z
    .string()
    .trim()
    .regex(/^\d{4,6}$/, "Offline POS PIN must be 4 to 6 numeric digits."),
});

export async function checkSystemInitialized(): Promise<boolean> {
  const admin = createSupabaseAdminClient();
  const { count, error } = await admin
    .from("user_roles")
    .select("id", { count: "exact", head: true })
    .eq("role", "SUPER_ADMIN");

  if (error) {
    console.error("Failed to check system initialization:", error.message);
    return true;
  }

  return (count ?? 0) > 0;
}

export async function signInAction(
  _prevState: AuthActionState,
  formData: FormData
): Promise<AuthActionState> {
  const parsed = signInSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid credentials." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.signInWithPassword({
    email: parsed.data.email,
    password: parsed.data.password,
  });

  if (error || !data.user) {
    return { error: error?.message ?? "Invalid email or password." };
  }

  const admin = createSupabaseAdminClient();
  const [{ data: profile }, { data: roleRow }] = await Promise.all([
    admin
      .from("users")
      .select("is_active, deleted_at, primary_org_id")
      .eq("id", data.user.id)
      .maybeSingle(),
    admin
      .from("user_roles")
      .select("org_id")
      .eq("user_id", data.user.id)
      .eq("is_primary", true)
      .maybeSingle(),
  ]);

  if (!profile || !profile.is_active || profile.deleted_at) {
    await supabase.auth.signOut();
    invalidateErpSessionCache(data.user.id);
    return {
      error:
        "This account is not active in the ERP directory. Contact your administrator.",
    };
  }

  const effectiveOrgId = roleRow?.org_id ?? profile.primary_org_id;
  if (!effectiveOrgId) {
    await supabase.auth.signOut();
    invalidateErpSessionCache(data.user.id);
    return {
      error: "No active shop or organization is linked to this account.",
    };
  }

  const { data: org } = await admin
    .from("organizations")
    .select("is_active, deleted_at")
    .eq("id", effectiveOrgId)
    .maybeSingle();

  if (!org || !org.is_active || org.deleted_at) {
    await supabase.auth.signOut();
    invalidateErpSessionCache(data.user.id);
    return {
      error:
        "Your shop or organization is currently paused. Contact Central Store HQ.",
    };
  }

  invalidateErpSessionCache(data.user.id);

  const nextPath = formData.get("next");
  const safeRedirect =
    typeof nextPath === "string" &&
    nextPath.startsWith("/") &&
    !nextPath.startsWith("//")
      ? nextPath
      : "/dashboard";

  redirect(safeRedirect);
}

export async function bootstrapSuperAdminAction(
  _prevState: AuthActionState,
  formData: FormData
): Promise<AuthActionState> {
  const admin = createSupabaseAdminClient();

  const { count } = await admin
    .from("user_roles")
    .select("id", { count: "exact", head: true })
    .eq("role", "SUPER_ADMIN");

  if ((count ?? 0) > 0) {
    return {
      error: "A Super Admin already exists. Please sign in at /login.",
    };
  }

  const parsed = bootstrapSchema.safeParse({
    fullName: formData.get("fullName"),
    email: formData.get("email"),
    phone: formData.get("phone"),
    password: formData.get("password"),
    offlinePin: formData.get("offlinePin"),
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  }

  const { data: hqOrg, error: orgError } = await admin
    .from("organizations")
    .select("*")
    .eq("org_type", "SHOWROOM_HQ")
    .is("deleted_at", null)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (orgError || !hqOrg) {
    return {
      error:
        "Central Store HQ organization (SRA-HQ-001) was not found. Ensure Phase 1 seed data was executed.",
    };
  }

  const { data: createdAuth, error: createAuthError } =
    await admin.auth.admin.createUser({
      email: parsed.data.email,
      password: parsed.data.password,
      email_confirm: true,
      user_metadata: { full_name: parsed.data.fullName },
      app_metadata: {
        role: "SUPER_ADMIN",
        org_id: hqOrg.id,
        province_id: hqOrg.province_id,
        shop_id: hqOrg.id,
      },
    });

  if (createAuthError || !createdAuth.user) {
    return {
      error:
        createAuthError?.message ??
        "Could not create Super Admin auth account.",
    };
  }

  const userId = createdAuth.user.id;
  const pinHash = await hashOfflinePin(parsed.data.offlinePin);

  const { error: userInsertError } = await admin.from("users").insert({
    id: userId,
    full_name: parsed.data.fullName,
    email: parsed.data.email,
    phone: parsed.data.phone,
    primary_org_id: hqOrg.id,
    offline_pin_hash: pinHash,
    is_active: true,
  });

  if (userInsertError) {
    await admin.auth.admin.deleteUser(userId);
    return { error: `Failed to insert user profile: ${userInsertError.message}` };
  }

  const { error: roleInsertError } = await admin.from("user_roles").insert({
    user_id: userId,
    role: "SUPER_ADMIN",
    org_id: hqOrg.id,
    province_id: hqOrg.province_id,
    shop_id: hqOrg.id,
    is_primary: true,
  });

  if (roleInsertError) {
    await admin.auth.admin.deleteUser(userId);
    return { error: `Failed to assign Super Admin role: ${roleInsertError.message}` };
  }

  invalidateErpSessionCache(userId);
  revalidatePath("/organizations");
  revalidatePath("/users");

  const supabase = await createSupabaseServerClient();
  const { error: signInError } = await supabase.auth.signInWithPassword({
    email: parsed.data.email,
    password: parsed.data.password,
  });

  if (signInError) {
    redirect("/login?setup=complete");
  }

  redirect("/dashboard");
}

export async function registerShopAccountAction(
  _prevState: AuthActionState,
  formData: FormData
): Promise<AuthActionState> {
  const initialized = await checkSystemInitialized();
  if (!initialized) {
    return {
      error:
        "System setup is not complete yet. Please initialize Super Admin at /setup first.",
    };
  }

  const rawLocation = formData.get("locationId");
  const rawParent = formData.get("parentOrgId");
  const rawPanVat = formData.get("panVatNumber");

  const parsed = registerShopSchema.safeParse({
    shopName: formData.get("shopName"),
    provinceId: formData.get("provinceId"),
    locationId:
      typeof rawLocation === "string" && rawLocation.trim() !== ""
        ? rawLocation.trim()
        : null,
    addressDetail: formData.get("addressDetail"),
    contactPerson: formData.get("contactPerson"),
    phone: formData.get("phone"),
    panVatNumber:
      typeof rawPanVat === "string" && rawPanVat.trim() !== ""
        ? rawPanVat.trim()
        : null,
    parentOrgId:
      typeof rawParent === "string" && rawParent.trim() !== ""
        ? rawParent.trim()
        : null,
    email: formData.get("email"),
    password: formData.get("password"),
    offlinePin: formData.get("offlinePin"),
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid shop details." };
  }

  const d = parsed.data;
  const admin = createSupabaseAdminClient();

  const [{ data: province }, { data: existingUser }] = await Promise.all([
    admin
      .from("provinces")
      .select("id, code")
      .eq("id", d.provinceId)
      .maybeSingle(),
    admin
      .from("users")
      .select("id")
      .eq("email", d.email)
      .maybeSingle(),
  ]);

  if (!province) {
    return { error: "Selected Nepal province was not found." };
  }

  if (existingUser) {
    return {
      error:
        "An account with this email already exists. Please sign in at /login.",
    };
  }

  if (d.locationId) {
    const { data: loc } = await admin
      .from("locations")
      .select("id, province_id")
      .eq("id", d.locationId)
      .maybeSingle();
    if (!loc || loc.province_id !== d.provinceId) {
      return {
        error: "Selected district/municipality does not belong to the chosen province.",
      };
    }
  }

  let resolvedParentId: string | null = null;
  if (d.parentOrgId) {
    const { data: parentOrg } = await admin
      .from("organizations")
      .select("id, org_type, is_active, deleted_at")
      .eq("id", d.parentOrgId)
      .maybeSingle();
    if (
      !parentOrg ||
      !parentOrg.is_active ||
      parentOrg.deleted_at ||
      !["SHOWROOM_HQ", "REGIONAL_WAREHOUSE"].includes(parentOrg.org_type)
    ) {
      return {
        error: "Selected parent Store HQ or warehouse is invalid or inactive.",
      };
    }
    resolvedParentId = parentOrg.id;
  } else {
    const { data: hqOrg } = await admin
      .from("organizations")
      .select("id")
      .eq("org_type", "SHOWROOM_HQ")
      .is("deleted_at", null)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();

    if (!hqOrg) {
      return {
        error:
          "Central Store HQ (SRA-HQ-001) was not found. Contact your system administrator.",
      };
    }
    resolvedParentId = hqOrg.id;
  }

  const rawIdemKey = formData.get("idempotencyKey")?.toString();
  const idem = normalizeTenantIdempotencyKey("public-reg", rawIdemKey, "REG");

  if (idem.wasProvided) {
    const { data: existingOrgByIdem, error: idemLookupErr } = await admin
      .from("organizations")
      .select("id")
      .eq("idempotency_key", idem.key)
      .is("deleted_at", null)
      .maybeSingle();

    if (!idemLookupErr && existingOrgByIdem) {
      const supabaseSignIn = await createSupabaseServerClient();
      const { error: replaySignInErr } = await supabaseSignIn.auth.signInWithPassword({
        email: d.email,
        password: d.password,
      });
      if (!replaySignInErr) {
        redirect("/dashboard");
      }
      redirect("/login?registered=1");
    }
  }

  let createdOrgId: string | null = null;
  let orgInsertErrorMessage = "Failed to register shop organization.";

  for (let attempt = 0; attempt < 5; attempt++) {
    const generatedCode = await generateCollisionFreeShopCode(
      admin,
      province.code
    );
    const baseInsert = {
      code: generatedCode,
      name: d.shopName,
      org_type: "SHOPKEEPER" as const,
      parent_org_id: resolvedParentId,
      province_id: d.provinceId,
      location_id: d.locationId ?? null,
      pan_vat_number: d.panVatNumber ?? null,
      contact_person: d.contactPerson,
      phone: d.phone,
      address_detail: d.addressDetail,
      settlement_mode: "CONSIGNMENT" as const,
      default_price_tier: "WHOLESALE" as const,
      credit_limit: 500000,
      is_active: true,
    };

    const insertPayload = {
      ...baseInsert,
      ...(idem.wasProvided ? { idempotency_key: idem.key } : {}),
    } as Partial<import("@/types/database").OrganizationRow>;

    let { data: insertedOrg, error: orgInsertError } = await admin
      .from("organizations")
      .insert(insertPayload)
      .select("id")
      .single();

    if (orgInsertError && isMissingColumnError(orgInsertError)) {
      const retry = await admin
        .from("organizations")
        .insert(baseInsert)
        .select("id")
        .single();
      insertedOrg = retry.data;
      orgInsertError = retry.error;
    }

    if (!orgInsertError && insertedOrg) {
      createdOrgId = insertedOrg.id;
      break;
    }

    orgInsertErrorMessage = orgInsertError?.message ?? orgInsertErrorMessage;
    if (orgInsertError?.code !== "23505") {
      break;
    }
  }

  if (!createdOrgId) {
    return { error: orgInsertErrorMessage };
  }

  const { data: createdAuth, error: createAuthError } =
    await admin.auth.admin.createUser({
      email: d.email,
      password: d.password,
      email_confirm: true,
      user_metadata: { full_name: d.contactPerson },
      app_metadata: {
        role: "SHOPKEEPER",
        org_id: createdOrgId,
        province_id: d.provinceId,
        shop_id: createdOrgId,
      },
    });

  if (createAuthError || !createdAuth.user) {
    await admin.from("organizations").delete().eq("id", createdOrgId);
    return {
      error:
        createAuthError?.message ??
        "Could not create shop owner login account.",
    };
  }

  const userId = createdAuth.user.id;
  const pinHash = await hashOfflinePin(d.offlinePin);

  const { error: userInsertError } = await admin.from("users").insert({
    id: userId,
    full_name: d.contactPerson,
    email: d.email,
    phone: d.phone,
    primary_org_id: createdOrgId,
    offline_pin_hash: pinHash,
    is_active: true,
  });

  if (userInsertError) {
    await admin.auth.admin.deleteUser(userId);
    await admin.from("organizations").delete().eq("id", createdOrgId);
    return {
      error: `Failed to save shop owner profile: ${userInsertError.message}`,
    };
  }

  const { error: roleInsertError } = await admin.from("user_roles").insert({
    user_id: userId,
    role: "SHOPKEEPER",
    org_id: createdOrgId,
    province_id: d.provinceId,
    shop_id: createdOrgId,
    is_primary: true,
  });

  if (roleInsertError) {
    await admin.auth.admin.deleteUser(userId);
    await admin.from("organizations").delete().eq("id", createdOrgId);
    return {
      error: `Failed to assign shopkeeper role: ${roleInsertError.message}`,
    };
  }

  invalidateErpSessionCache(userId);
  revalidatePath("/organizations");
  revalidatePath("/users");

  const supabase = await createSupabaseServerClient();
  const { error: signInError } = await supabase.auth.signInWithPassword({
    email: d.email,
    password: d.password,
  });

  if (signInError) {
    redirect("/login?registered=1");
  }

  redirect("/dashboard");
}

export async function signOutAction(): Promise<void> {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (user?.id) {
    invalidateErpSessionCache(user.id);
  }
  await supabase.auth.signOut();
  redirect("/login");
}
