import {
  UserRoleManager,
  type DirectoryUserItem,
} from "@/components/users/UserRoleManager";
import { requireErpSession } from "@/lib/auth/session";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { OrganizationRow, UserRoleRow, UserRow } from "@/types/database";

export const dynamic = "force-dynamic";

async function fetchAllActiveOrgs(
  admin: ReturnType<typeof createSupabaseAdminClient>
): Promise<OrganizationRow[]> {
  const all: OrganizationRow[] = [];
  const pageSize = 1000;
  for (let page = 0; page < 5; page++) {
    const from = page * pageSize;
    const { data, error } = await admin
      .from("organizations")
      .select("*")
      .is("deleted_at", null)
      .order("province_id", { ascending: true })
      .order("name", { ascending: true })
      .range(from, from + pageSize - 1);
    if (error || !data || data.length === 0) break;
    all.push(...data);
    if (data.length < pageSize) break;
  }
  return all;
}

async function fetchAllActiveUsers(
  admin: ReturnType<typeof createSupabaseAdminClient>
): Promise<UserRow[]> {
  const all: UserRow[] = [];
  const pageSize = 1000;
  for (let page = 0; page < 5; page++) {
    const from = page * pageSize;
    const { data, error } = await admin
      .from("users")
      .select("*")
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .range(from, from + pageSize - 1);
    if (error || !data || data.length === 0) break;
    all.push(...data);
    if (data.length < pageSize) break;
  }
  return all;
}

async function fetchAllPrimaryRoles(
  admin: ReturnType<typeof createSupabaseAdminClient>
): Promise<UserRoleRow[]> {
  const all: UserRoleRow[] = [];
  const pageSize = 1000;
  for (let page = 0; page < 5; page++) {
    const from = page * pageSize;
    const { data, error } = await admin
      .from("user_roles")
      .select("*")
      .eq("is_primary", true)
      .range(from, from + pageSize - 1);
    if (error || !data || data.length === 0) break;
    all.push(...data);
    if (data.length < pageSize) break;
  }
  return all;
}

export default async function UsersPage() {
  const admin = createSupabaseAdminClient();
  const [session, { data: provinces }] = await Promise.all([
    requireErpSession(["SUPER_ADMIN", "SHOWROOM_ADMIN", "SHOPKEEPER"]),
    admin.from("provinces").select("*").order("id", { ascending: true }),
  ]);

  let scopedOrgs: OrganizationRow[] = [];
  let userRows: UserRow[] = [];
  let roleRows: UserRoleRow[] = [];

  if (session.role === "SHOPKEEPER") {
    const { data: ownAndSubOrgs } = await admin
      .from("organizations")
      .select("*")
      .is("deleted_at", null)
      .or(
        `id.eq.${session.orgId},and(org_type.eq.SUB_DEALER,parent_org_id.eq.${session.orgId})`
      )
      .order("name", { ascending: true });

    scopedOrgs = (ownAndSubOrgs ?? []) as OrganizationRow[];
    const allowedOrgIds = scopedOrgs.map((o) => o.id);

    const [{ data: uRows }, { data: rRows }] = await Promise.all([
      admin
        .from("users")
        .select("*")
        .is("deleted_at", null)
        .in("primary_org_id", allowedOrgIds)
        .order("created_at", { ascending: false }),
      admin
        .from("user_roles")
        .select("*")
        .eq("is_primary", true)
        .in("org_id", allowedOrgIds),
    ]);

    userRows = (uRows ?? []) as UserRow[];
    roleRows = (rRows ?? []) as UserRoleRow[];
  } else {
    [scopedOrgs, userRows, roleRows] = await Promise.all([
      fetchAllActiveOrgs(admin),
      fetchAllActiveUsers(admin),
      fetchAllPrimaryRoles(admin),
    ]);
  }

  const allowedOrgIds = new Set(scopedOrgs.map((o) => o.id));
  const roleByUserId = new Map(roleRows.map((r) => [r.user_id, r]));

  const directoryUsers: DirectoryUserItem[] = userRows
    .map((u) => {
      const roleInfo = roleByUserId.get(u.id);
      const effectiveOrgId = roleInfo?.org_id ?? u.primary_org_id ?? "";
      return {
        id: u.id,
        fullName: u.full_name,
        email: u.email,
        phone: u.phone,
        isActive: u.is_active,
        hasPin: Boolean(u.offline_pin_hash),
        role: roleInfo?.role ?? "SHOPKEEPER",
        orgId: effectiveOrgId,
        provinceId: roleInfo?.province_id ?? null,
      };
    })
    .filter((item) => allowedOrgIds.has(item.orgId));

  return (
    <UserRoleManager
      currentUserId={session.user.id}
      currentRole={session.role}
      currentOrgId={session.orgId}
      provinces={provinces ?? []}
      organizations={scopedOrgs}
      users={directoryUsers}
    />
  );
}
