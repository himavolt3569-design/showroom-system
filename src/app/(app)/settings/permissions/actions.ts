"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireSuperAdmin } from "@/lib/auth";
import { PERMISSIONS, isPermissionKey, isSuperAdminOnly, personSwitchFor } from "@/lib/permission-rules";
import { isUuid } from "@/lib/staff";
import { createClient } from "@/lib/supabase/server";

// Permission changes (T6). Only Super Admin; each runs as him (RLS checks it,
// and T7's log will know who did it). Switches are turned on and off by
// updating rows; nothing is deleted.

export type SwitchResult = { ok: boolean };

function done(): SwitchResult {
  revalidatePath("/settings", "layout");
  return { ok: true };
}

function failed(where: string, message: string): SwitchResult {
  console.error(`${where}:`, message);
  return { ok: false };
}

/** Layer 1: on or off for everyone except Super Admin. */
export async function setGlobalSwitch(key: string, on: boolean): Promise<SwitchResult> {
  await requireSuperAdmin();
  if (!isPermissionKey(key) || isSuperAdminOnly(key)) return { ok: false };
  const supabase = await createClient();
  const { error } = await supabase.from("feature_switches").update({ is_on: on }).eq("permission_key", key);
  return error ? failed("setGlobalSwitch", error.message) : done();
}

/** Layer 2: a role's default switch. Every role has a row for every permission. */
export async function setRoleSwitch(roleId: string, key: string, allowed: boolean): Promise<SwitchResult> {
  await requireSuperAdmin();
  if (!isUuid(roleId) || !isPermissionKey(key) || isSuperAdminOnly(key)) return { ok: false };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("role_permissions")
    .update({ allowed })
    .eq("role_id", roleId)
    .eq("permission_key", key)
    .select("role_id");
  if (error) return failed("setRoleSwitch", error.message);
  if (!data?.length) return failed("setRoleSwitch", "no such role switch");
  return done();
}

/**
 * Layer 3: one person's switch. `wanted` is what Super Admin flipped it to, or
 * "role" to follow the role again. Matching the role stores nothing of their own.
 */
export async function setPersonSwitch(profileId: string, key: string, wanted: boolean | "role"): Promise<SwitchResult> {
  const me = await requireSuperAdmin();
  if (!isUuid(profileId) || profileId === me.id || !isPermissionKey(key) || isSuperAdminOnly(key)) return { ok: false };

  const supabase = await createClient();
  const { data: person, error: personError } = await supabase
    .from("profiles")
    .select("role, role_id")
    .eq("id", profileId)
    .maybeSingle<{ role: string; role_id: string | null }>();
  if (personError || !person || person.role === "super_admin") return { ok: false };

  let roleAllowed: boolean | null = null;
  if (person.role_id) {
    const { data } = await supabase
      .from("role_permissions")
      .select("allowed")
      .eq("role_id", person.role_id)
      .eq("permission_key", key)
      .maybeSingle<{ allowed: boolean }>();
    roleAllowed = data?.allowed ?? null;
  }
  const allowed = wanted === "role" ? null : personSwitchFor(wanted, roleAllowed);

  const { data: updated, error } = await supabase
    .from("person_permissions")
    .update({ allowed })
    .eq("profile_id", profileId)
    .eq("permission_key", key)
    .select("profile_id");
  if (error) return failed("setPersonSwitch", error.message);
  if (!updated?.length && allowed !== null) {
    const { error: insertError } = await supabase
      .from("person_permissions")
      .insert({ profile_id: profileId, permission_key: key, allowed });
    if (insertError) return failed("setPersonSwitch: insert", insertError.message);
  }
  return done();
}

export type RoleFormState = { status: "idle" | "badRoleName" | "roleTaken" | "failed" | "saved"; at?: number };

function readRoleName(formData: FormData): string | null {
  const name = String(formData.get("name") ?? "").replace(/\s+/g, " ").trim();
  return name && name.length <= 40 ? name : null;
}

/** A new role, with every switch off. Opens it on the Permissions page. */
export async function addRole(_previous: RoleFormState, formData: FormData): Promise<RoleFormState> {
  await requireSuperAdmin();
  const name = readRoleName(formData);
  if (!name) return { status: "badRoleName" };

  const supabase = await createClient();
  const { data: role, error } = await supabase.from("roles").insert({ name }).select("id").single<{ id: string }>();
  if (error) {
    if (error.code === "23505") return { status: "roleTaken" };
    console.error("addRole:", error.message);
    return { status: "failed" };
  }
  const { error: switchError } = await supabase.from("role_permissions").insert(
    PERMISSIONS.filter((p) => !isSuperAdminOnly(p.key)).map((p) => ({ role_id: role.id, permission_key: p.key, allowed: false })),
  );
  if (switchError) {
    console.error("addRole: switches", switchError.message);
    return { status: "failed" };
  }
  revalidatePath("/settings", "layout");
  redirect(`/settings/permissions?view=${role.id}`);
}

export async function renameRole(roleId: string, _previous: RoleFormState, formData: FormData): Promise<RoleFormState> {
  await requireSuperAdmin();
  const name = readRoleName(formData);
  if (!name) return { status: "badRoleName" };
  if (!isUuid(roleId)) return { status: "failed" };

  const supabase = await createClient();
  const { error } = await supabase.from("roles").update({ name }).eq("id", roleId).is("deleted_at", null);
  if (error) {
    if (error.code === "23505") return { status: "roleTaken" };
    console.error("renameRole:", error.message);
    return { status: "failed" };
  }
  revalidatePath("/settings", "layout");
  return { status: "saved", at: Date.now() };
}

export type DeleteRoleResult = { ok: true } | { ok: false; reason: "inUse" | "failed" };

/**
 * Deletes a role nobody has (T7): it moves to Settings → Records → Deleted
 * items, where it can be restored. The database refuses while staff have it.
 */
export async function deleteRole(roleId: string): Promise<DeleteRoleResult> {
  await requireSuperAdmin();
  if (!isUuid(roleId)) return { ok: false, reason: "failed" };

  const supabase = await createClient();
  // The database stamps the real time and who did it.
  const { data, error } = await supabase
    .from("roles")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", roleId)
    .eq("is_shop", false) // new shop logins need the Shop login role (T57)
    .is("deleted_at", null)
    .select("id");
  if (error) {
    if (error.message.includes("role_in_use")) return { ok: false, reason: "inUse" };
    console.error("deleteRole:", error.code, error.message);
    return { ok: false, reason: "failed" };
  }
  if (!data?.length) return { ok: false, reason: "failed" };
  revalidatePath("/settings", "layout");
  return { ok: true };
}

/** Layer 3 back to "follow the role". */
export async function resetPersonSwitch(profileId: string, key: string): Promise<SwitchResult> {
  return setPersonSwitch(profileId, key, "role");
}
