import {
  UserRoleManager,
  type DirectoryUserItem,
} from "@/components/users/UserRoleManager";
import { requireErpSession } from "@/lib/auth/session";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export default async function UsersPage() {
  const admin = createSupabaseAdminClient();

  const [
    session,
    { data: provinces },
    { data: organizations },
    { data: userRows },
    { data: roleRows },
  ] = await Promise.all([
    requireErpSession([
      "SUPER_ADMIN",
      "SHOWROOM_ADMIN",
      "SHOPKEEPER",
    ]),
    admin.from("provinces").select("*").order("id", { ascending: true }),
    admin
      .from("organizations")
      .select("*")
      .is("deleted_at", null)
      .order("province_id", { ascending: true })
      .order("name", { ascending: true }),
    admin
      .from("users")
      .select("*")
      .is("deleted_at", null)
      .order("created_at", { ascending: false }),
    admin.from("user_roles").select("*").eq("is_primary", true),
  ]);

  const orgList = organizations ?? [];
  const scopedOrgs =
    session.role === "SHOPKEEPER"
      ? orgList.filter(
          (o) =>
            o.org_type === "SUB_DEALER" && o.parent_org_id === session.orgId
        )
      : orgList;

  const allowedOrgIds = new Set(scopedOrgs.map((o) => o.id));
  const roleByUserId = new Map((roleRows ?? []).map((r) => [r.user_id, r]));

  const directoryUsers: DirectoryUserItem[] = (userRows ?? [])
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
    .filter((item) => {
      if (session.role === "SHOPKEEPER") {
        return allowedOrgIds.has(item.orgId);
      }
      return true;
    });

  return (
    <UserRoleManager
      currentUserId={session.user.id}
      currentRole={session.role}
      provinces={provinces ?? []}
      organizations={scopedOrgs}
      users={directoryUsers}
    />
  );
}
