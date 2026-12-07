"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  invalidateErpSessionCache,
  requireErpSession,
} from "@/lib/auth/session";
import { hashOfflinePin } from "@/lib/nepal";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { UserRole } from "@/types/database";

export interface UserActionResult {
  ok: boolean;
  error?: string;
  message?: string;
}

const ALL_ROLES = [
  "SUPER_ADMIN",
  "SHOWROOM_ADMIN",
  "DISPATCH_OFFICER",
  "PROVINCE_MANAGER",
  "SHOPKEEPER",
  "SUB_DEALER",
] as const;

const provisionSchema = z.object({
  fullName: z.string().trim().min(2, "Full name is required."),
  email: z.string().trim().toLowerCase().email("Enter a valid email address."),
  phone: z.string().trim().min(7, "Phone number is required."),
  password: z.string().min(8, "Password must be at least 8 characters."),
  offlinePin: z
    .string()
    .trim()
    .regex(/^\d{4,6}$/, "Offline POS PIN must be 4 to 6 digits."),
  role: z.enum(ALL_ROLES),
  orgId: z.string().uuid("Select a valid organization."),
  provinceId: z.coerce.number().int().min(1).max(7).optional().nullable(),
});

const updateUserSchema = z.object({
  userId: z.string().uuid(),
  fullName: z.string().trim().min(2, "Full name is required."),
  phone: z.string().trim().min(7, "Phone number is required."),
  role: z.enum(ALL_ROLES),
  orgId: z.string().uuid(),
  provinceId: z.coerce.number().int().min(1).max(7).optional().nullable(),
  offlinePin: z
    .string()
    .trim()
    .regex(/^(\d{4,6})?$/, "Offline POS PIN must be 4 to 6 digits if entered.")
    .optional(),
});

function isOrgManageableByShopkeeper(
  shopkeeperOrgId: string,
  role: UserRole,
  org: { id: string; org_type: string; parent_org_id: string | null }
): boolean {
  if (role === "SHOPKEEPER") {
    return org.id === shopkeeperOrgId;
  }
  if (role === "SUB_DEALER") {
    return org.org_type === "SUB_DEALER" && org.parent_org_id === shopkeeperOrgId;
  }
  return false;
}

export async function provisionUserAction(
  _prevState: UserActionResult,
  formData: FormData
): Promise<UserActionResult> {
  const session = await requireErpSession([
    "SUPER_ADMIN",
    "SHOWROOM_ADMIN",
    "SHOPKEEPER",
  ]);

  const rawProvince = formData.get("provinceId");

  const parsed = provisionSchema.safeParse({
    fullName: formData.get("fullName"),
    email: formData.get("email"),
    phone: formData.get("phone"),
    password: formData.get("password"),
    offlinePin: formData.get("offlinePin"),
    role: formData.get("role"),
    orgId: formData.get("orgId"),
    provinceId:
      typeof rawProvince === "string" && rawProvince.trim() !== ""
        ? rawProvince.trim()
        : null,
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid user fields.",
    };
  }

  const d = parsed.data;
  if (d.role === "SUPER_ADMIN") {
    return {
      ok: false,
      error: "Only one Super Admin is permitted for the Central Store HQ.",
    };
  }

  if (
    session.role === "SHOPKEEPER" &&
    d.role !== "SHOPKEEPER" &&
    d.role !== "SUB_DEALER"
  ) {
    return {
      ok: false,
      error:
        "Shopkeepers can only provision Shopkeeper staff (for their own shop) or Sub-Dealer accounts.",
    };
  }

  const admin = createSupabaseAdminClient();
  const [{ data: targetOrg, error: orgError }, { data: existingUser }] =
    await Promise.all([
      admin
        .from("organizations")
        .select("*")
        .eq("id", d.orgId)
        .is("deleted_at", null)
        .maybeSingle(),
      admin
        .from("users")
        .select("id")
        .eq("email", d.email)
        .maybeSingle(),
    ]);

  if (orgError || !targetOrg) {
    return { ok: false, error: "Selected organization was not found." };
  }

  if (existingUser) {
    return {
      ok: false,
      error: `Email ${d.email} is already registered to an existing user.`,
    };
  }

  if (
    session.role === "SHOPKEEPER" &&
    !isOrgManageableByShopkeeper(session.orgId, d.role, targetOrg)
  ) {
    return {
      ok: false,
      error:
        d.role === "SHOPKEEPER"
          ? "Shopkeepers can only add Shopkeeper staff under their own shop."
          : "You can only provision Sub-Dealer users under your own linked Sub-Dealers.",
    };
  }

  const effectiveProvinceId =
    d.role === "PROVINCE_MANAGER"
      ? (d.provinceId ?? targetOrg.province_id)
      : targetOrg.province_id;

  const { data: authCreated, error: authError } =
    await admin.auth.admin.createUser({
      email: d.email,
      password: d.password,
      email_confirm: true,
      user_metadata: { full_name: d.fullName },
      app_metadata: {
        role: d.role,
        org_id: targetOrg.id,
        province_id: effectiveProvinceId,
        shop_id: targetOrg.id,
      },
    });

  if (authError || !authCreated.user) {
    return {
      ok: false,
      error: authError?.message ?? "Failed to create Auth user.",
    };
  }

  const newUserId = authCreated.user.id;
  const pinHash = await hashOfflinePin(d.offlinePin);

  const { error: userErr } = await admin.from("users").insert({
    id: newUserId,
    full_name: d.fullName,
    email: d.email,
    phone: d.phone,
    primary_org_id: targetOrg.id,
    offline_pin_hash: pinHash,
    is_active: true,
  });

  if (userErr) {
    await admin.auth.admin.deleteUser(newUserId);
    return { ok: false, error: userErr.message };
  }

  const { error: roleErr } = await admin.from("user_roles").insert({
    user_id: newUserId,
    role: d.role,
    org_id: targetOrg.id,
    province_id: effectiveProvinceId,
    shop_id: targetOrg.id,
    is_primary: true,
    assigned_by: session.user.id,
  });

  if (roleErr) {
    await admin.auth.admin.deleteUser(newUserId);
    return { ok: false, error: roleErr.message };
  }

  revalidatePath("/users");
  return {
    ok: true,
    message: `Provisioned ${d.fullName} (${d.role}) under ${targetOrg.name}.`,
  };
}

export async function updateUserRoleAndPinAction(
  _prevState: UserActionResult,
  formData: FormData
): Promise<UserActionResult> {
  const session = await requireErpSession([
    "SUPER_ADMIN",
    "SHOWROOM_ADMIN",
    "SHOPKEEPER",
  ]);

  const rawProvince = formData.get("provinceId");

  const parsed = updateUserSchema.safeParse({
    userId: formData.get("userId"),
    fullName: formData.get("fullName"),
    phone: formData.get("phone"),
    role: formData.get("role"),
    orgId: formData.get("orgId"),
    provinceId:
      typeof rawProvince === "string" && rawProvince.trim() !== ""
        ? rawProvince.trim()
        : null,
    offlinePin: formData.get("offlinePin") || "",
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid user update payload.",
    };
  }

  const d = parsed.data;
  const admin = createSupabaseAdminClient();

  const [{ data: existingUser }, { data: currentRole }, { data: targetOrg }] =
    await Promise.all([
      admin
        .from("users")
        .select("id, primary_org_id")
        .eq("id", d.userId)
        .is("deleted_at", null)
        .maybeSingle(),
      admin
        .from("user_roles")
        .select("*")
        .eq("user_id", d.userId)
        .eq("is_primary", true)
        .maybeSingle(),
      admin
        .from("organizations")
        .select("*")
        .eq("id", d.orgId)
        .is("deleted_at", null)
        .maybeSingle(),
    ]);

  if (!existingUser) {
    return { ok: false, error: "User record not found." };
  }

  if (!targetOrg) {
    return { ok: false, error: "Target organization not found." };
  }

  if (d.role === "SUPER_ADMIN" && currentRole?.role !== "SUPER_ADMIN") {
    return {
      ok: false,
      error:
        "Cannot promote another user to Super Admin; only one Super Admin is allowed.",
    };
  }

  if (currentRole?.role === "SUPER_ADMIN" && d.role !== "SUPER_ADMIN") {
    return {
      ok: false,
      error: "Cannot demote the sole Super Admin account.",
    };
  }

  if (session.role === "SHOWROOM_ADMIN" && currentRole?.role === "SUPER_ADMIN") {
    return {
      ok: false,
      error: "Store Admins cannot modify the Super Admin account.",
    };
  }

  if (session.role === "SHOPKEEPER") {
    const currentOrgId = currentRole?.org_id ?? existingUser.primary_org_id ?? "";
    const { data: currentOrg } = await admin
      .from("organizations")
      .select("id, org_type, parent_org_id")
      .eq("id", currentOrgId)
      .maybeSingle();

    const currentUserIsManaged =
      Boolean(currentOrg) &&
      (currentOrg!.id === session.orgId ||
        (currentOrg!.org_type === "SUB_DEALER" &&
          currentOrg!.parent_org_id === session.orgId));

    if (!currentUserIsManaged) {
      return {
        ok: false,
        error: "User record not found or outside your shop scope.",
      };
    }

    if (d.userId === session.user.id && d.role !== "SHOPKEEPER") {
      return {
        ok: false,
        error: "You cannot downgrade your own Shopkeeper role.",
      };
    }

    if (!isOrgManageableByShopkeeper(session.orgId, d.role, targetOrg)) {
      return {
        ok: false,
        error:
          "Shopkeepers can only assign Shopkeeper role to their own shop or Sub-Dealer role to linked Sub-Dealers.",
      };
    }
  }

  const effectiveProvinceId =
    d.role === "PROVINCE_MANAGER"
      ? (d.provinceId ?? targetOrg.province_id)
      : targetOrg.province_id;

  const userPatch: {
    full_name: string;
    phone: string;
    primary_org_id: string;
    offline_pin_hash?: string;
  } = {
    full_name: d.fullName,
    phone: d.phone,
    primary_org_id: targetOrg.id,
  };

  if (d.offlinePin && d.offlinePin.length >= 4) {
    userPatch.offline_pin_hash = await hashOfflinePin(d.offlinePin);
  }

  const { error: userUpdateErr } = await admin
    .from("users")
    .update(userPatch)
    .eq("id", d.userId);

  if (userUpdateErr) {
    return { ok: false, error: userUpdateErr.message };
  }

  if (currentRole) {
    const { error: roleUpdateErr } = await admin
      .from("user_roles")
      .update({
        role: d.role,
        org_id: targetOrg.id,
        province_id: effectiveProvinceId,
        shop_id: targetOrg.id,
        assigned_by: session.user.id,
      })
      .eq("id", currentRole.id);

    if (roleUpdateErr) {
      return { ok: false, error: roleUpdateErr.message };
    }
  } else {
    const { error: roleInsertErr } = await admin.from("user_roles").insert({
      user_id: d.userId,
      role: d.role,
      org_id: targetOrg.id,
      province_id: effectiveProvinceId,
      shop_id: targetOrg.id,
      is_primary: true,
      assigned_by: session.user.id,
    });
    if (roleInsertErr) {
      return { ok: false, error: roleInsertErr.message };
    }
  }

  await admin.auth.admin.updateUserById(d.userId, {
    user_metadata: { full_name: d.fullName },
    app_metadata: {
      role: d.role,
      org_id: targetOrg.id,
      province_id: effectiveProvinceId,
      shop_id: targetOrg.id,
    },
  });

  invalidateErpSessionCache(d.userId);
  revalidatePath("/users");
  return { ok: true, message: `Updated ${d.fullName} (${d.role}).` };
}

export async function toggleUserActiveAction(
  userId: string,
  nextActive: boolean
): Promise<UserActionResult> {
  const session = await requireErpSession([
    "SUPER_ADMIN",
    "SHOWROOM_ADMIN",
    "SHOPKEEPER",
  ]);

  if (userId === session.user.id) {
    return { ok: false, error: "You cannot deactivate your own account." };
  }

  const admin = createSupabaseAdminClient();
  const [{ data: targetRole }, { data: targetUser }] = await Promise.all([
    admin
      .from("user_roles")
      .select("role, org_id")
      .eq("user_id", userId)
      .eq("is_primary", true)
      .maybeSingle(),
    admin
      .from("users")
      .select("primary_org_id")
      .eq("id", userId)
      .maybeSingle(),
  ]);

  if (
    session.role === "SHOWROOM_ADMIN" &&
    (targetRole?.role as UserRole | undefined) === "SUPER_ADMIN"
  ) {
    return {
      ok: false,
      error: "Store Admins cannot deactivate a Super Admin.",
    };
  }

  if (session.role === "SHOPKEEPER") {
    const targetOrgId = targetRole?.org_id ?? targetUser?.primary_org_id ?? "";
    const { data: org } = await admin
      .from("organizations")
      .select("id, parent_org_id, org_type")
      .eq("id", targetOrgId)
      .maybeSingle();

    const allowed =
      Boolean(targetUser) &&
      Boolean(org) &&
      (org!.id === session.orgId ||
        (org!.org_type === "SUB_DEALER" &&
          org!.parent_org_id === session.orgId));

    if (!allowed) {
      return {
        ok: false,
        error: "User record not found or outside your shop scope.",
      };
    }
  }

  const { error: dbErr } = await admin
    .from("users")
    .update({ is_active: nextActive })
    .eq("id", userId);

  if (dbErr) {
    return { ok: false, error: dbErr.message };
  }

  await admin.auth.admin.updateUserById(userId, {
    ban_duration: nextActive ? "none" : "876000h",
  });

  invalidateErpSessionCache(userId);
  revalidatePath("/users");
  return {
    ok: true,
    message: nextActive ? "User account reactivated." : "User account suspended.",
  };
}
