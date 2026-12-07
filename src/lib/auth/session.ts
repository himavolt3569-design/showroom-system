import { cache } from "react";
import { redirect } from "next/navigation";
import type { User } from "@supabase/supabase-js";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type {
  OrganizationRow,
  ProvinceRow,
  UserRole,
  UserRow,
} from "@/types/database";

export interface ErpSessionContext {
  user: User;
  profile: UserRow;
  role: UserRole;
  orgId: string;
  provinceId: number | null;
  shopId: string;
  organization: OrganizationRow | null;
  province: ProvinceRow | null;
}

const SESSION_CACHE_TTL_MS = 60_000;
const SESSION_CACHE = new Map<
  string,
  { data: ErpSessionContext; expiresAt: number }
>();

export function invalidateErpSessionCache(userId?: string): void {
  if (userId) {
    SESSION_CACHE.delete(userId);
  } else {
    SESSION_CACHE.clear();
  }
}

export const getCurrentErpSession = cache(
  async (): Promise<ErpSessionContext | null> => {
    const supabase = await createSupabaseServerClient();
    const {
      data: { session },
      error: sessionError,
    } = await supabase.auth.getSession();

    let user = session?.user ?? null;
    if ((!user && session) || sessionError) {
      const {
        data: { user: fallbackUser },
        error: userError,
      } = await supabase.auth.getUser();
      if (userError) {
        return null;
      }
      user = fallbackUser;
    }

    if (!user) {
      return null;
    }

    const cached = SESSION_CACHE.get(user.id);
    if (cached && cached.expiresAt > Date.now()) {
      return {
        ...cached.data,
        user,
      };
    }

    const admin = createSupabaseAdminClient();

    const [{ data: profile }, { data: roleRow }] = await Promise.all([
      admin
        .from("users")
        .select("*")
        .eq("id", user.id)
        .is("deleted_at", null)
        .maybeSingle(),
      admin
        .from("user_roles")
        .select("*")
        .eq("user_id", user.id)
        .order("is_primary", { ascending: false })
        .order("created_at", { ascending: true })
        .limit(1)
        .maybeSingle(),
    ]);

    if (!profile || !profile.is_active) {
      SESSION_CACHE.delete(user.id);
      return null;
    }

    const appMeta = (user.app_metadata ?? {}) as Record<string, unknown>;
    const role =
      typeof appMeta.role === "string"
        ? (appMeta.role as UserRole)
        : (roleRow?.role ?? null);
    const orgId =
      typeof appMeta.org_id === "string"
        ? appMeta.org_id
        : (roleRow?.org_id ?? null);
    const metaProvinceId =
      typeof appMeta.province_id === "number"
        ? appMeta.province_id
        : typeof appMeta.province_id === "string" && appMeta.province_id !== ""
          ? Number(appMeta.province_id)
          : null;
    const provinceId = metaProvinceId ?? roleRow?.province_id ?? null;
    const shopId =
      typeof appMeta.shop_id === "string"
        ? appMeta.shop_id
        : (roleRow?.shop_id ?? roleRow?.org_id ?? null);

    if (!role || !orgId) {
      return null;
    }

    const [{ data: organization }, { data: provinceList }] = await Promise.all([
      admin
        .from("organizations")
        .select("*")
        .eq("id", orgId)
        .maybeSingle(),
      provinceId !== null
        ? admin.from("provinces").select("*").eq("id", provinceId)
        : admin.from("provinces").select("*"),
    ]);

    if (!organization || !organization.is_active || organization.deleted_at) {
      SESSION_CACHE.delete(user.id);
      return null;
    }

    const effectiveProvinceId = provinceId ?? organization.province_id ?? null;
    const province =
      effectiveProvinceId !== null
        ? ((provinceList ?? []).find((p) => p.id === effectiveProvinceId) ?? null)
        : null;

    const context: ErpSessionContext = {
      user,
      profile,
      role,
      orgId,
      provinceId: effectiveProvinceId,
      shopId: shopId ?? orgId,
      organization,
      province,
    };

    SESSION_CACHE.set(user.id, {
      data: context,
      expiresAt: Date.now() + SESSION_CACHE_TTL_MS,
    });

    return context;
  }
);

export async function requireErpSession(
  allowedRoles?: UserRole[]
): Promise<ErpSessionContext> {
  const session = await getCurrentErpSession();
  if (!session) {
    redirect("/login?session=invalid");
  }

  if (allowedRoles && !allowedRoles.includes(session.role)) {
    redirect("/dashboard?error=forbidden");
  }

  return session;
}
