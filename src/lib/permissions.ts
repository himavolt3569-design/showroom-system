import "server-only";
import { io } from "next/cache";
import { cache } from "react";
import { getCurrentUser } from "./auth";
import { PERMISSIONS, isPermissionKey, resolvePermission, type Effective, type PermissionKey } from "./permission-rules";
import { createClient } from "./supabase/server";

/**
 * What the logged-in person may do, read once per request from the database's
 * my_permissions() (the same has_permission rule RLS uses).
 */
export const getMyPermissions = cache(async (): Promise<ReadonlySet<PermissionKey>> => {
  await getCurrentUser();
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_permissions");
  if (error) throw new Error(`Couldn't read permissions: ${error.message}`);
  return new Set((data as string[]).filter(isPermissionKey));
});

export async function can(key: PermissionKey): Promise<boolean> {
  return (await getMyPermissions()).has(key);
}

/** isShop: the Shop login role (T57), for shops' logins only, never staff. */
export type Role = { id: string; name: string; sort: number; staffCount: number; isShop: boolean };

/** Everything the Permissions page and a person's switches need. Super Admin reads it (RLS). */
export type PermissionSetup = {
  roles: Role[];
  globalOn: Map<PermissionKey, boolean>;
  /** roleId → key → allowed */
  roleSwitches: Map<string, Map<PermissionKey, boolean>>;
};

export async function loadPermissionSetup(): Promise<PermissionSetup> {
  const supabase = await createClient();
  const [roles, switches, roleRows, profiles] = await Promise.all([
    supabase.from("roles").select("id, name, sort, is_shop").is("deleted_at", null).order("sort").order("name"),
    supabase.from("feature_switches").select("permission_key, is_on"),
    supabase.from("role_permissions").select("role_id, permission_key, allowed"),
    supabase.from("profiles").select("role_id").not("role_id", "is", null),
  ]);
  for (const result of [roles, switches, roleRows, profiles]) {
    if (result.error) throw new Error(`Couldn't read permissions setup: ${result.error.message}`);
  }

  const counts = new Map<string, number>();
  for (const p of profiles.data as { role_id: string }[]) counts.set(p.role_id, (counts.get(p.role_id) ?? 0) + 1);

  const globalOn = new Map<PermissionKey, boolean>();
  for (const s of switches.data as { permission_key: string; is_on: boolean }[]) {
    if (isPermissionKey(s.permission_key)) globalOn.set(s.permission_key, s.is_on);
  }

  const roleSwitches = new Map<string, Map<PermissionKey, boolean>>();
  for (const r of roleRows.data as { role_id: string; permission_key: string; allowed: boolean }[]) {
    if (!isPermissionKey(r.permission_key)) continue;
    if (!roleSwitches.has(r.role_id)) roleSwitches.set(r.role_id, new Map());
    roleSwitches.get(r.role_id)!.set(r.permission_key, r.allowed);
  }

  return {
    roles: (roles.data as { id: string; name: string; sort: number; is_shop: boolean }[]).map(({ is_shop, ...r }) => ({
      ...r,
      isShop: is_shop,
      staffCount: counts.get(r.id) ?? 0,
    })),
    globalOn,
    roleSwitches,
  };
}

/** One person's switch for a permission, with where its answer comes from. */
export type PersonSwitch = { key: PermissionKey; own: boolean | null; roleAllowed: boolean | null; effective: Effective };

export async function loadPersonSwitches(
  person: { id: string; roleId: string | null; isActive: boolean; isSuperAdmin: boolean },
  setup: PermissionSetup,
): Promise<PersonSwitch[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("person_permissions")
    .select("permission_key, allowed")
    .eq("profile_id", person.id);
  if (error) throw new Error(`Couldn't read the person's switches: ${error.message}`);
  const own = new Map((data as { permission_key: string; allowed: boolean | null }[]).map((r) => [r.permission_key, r.allowed]));
  const roleMap = person.roleId ? setup.roleSwitches.get(person.roleId) : undefined;

  return PERMISSIONS.map((p) => {
    const personAllowed = own.get(p.key) ?? null;
    const roleAllowed = roleMap?.get(p.key) ?? null;
    return {
      key: p.key,
      own: personAllowed,
      roleAllowed,
      effective: resolvePermission({
        isActive: person.isActive,
        isSuperAdmin: person.isSuperAdmin,
        superAdminOnly: "superAdminOnly" in p && p.superAdminOnly,
        globalOn: setup.globalOn.get(p.key) ?? true,
        personAllowed,
        roleAllowed,
      }),
    };
  });
}
