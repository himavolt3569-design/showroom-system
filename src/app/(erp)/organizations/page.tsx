import { OrganizationManager } from "@/components/organizations/OrganizationManager";
import { requireErpSession } from "@/lib/auth/session";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { OrganizationRow } from "@/types/database";

export const dynamic = "force-dynamic";

interface OrganizationsPageProps {
  searchParams: Promise<{ provinceId?: string }>;
}

async function fetchScopedOrganizations(params: {
  role: string;
  orgId: string;
  provinceId: number | null;
  supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>;
}): Promise<OrganizationRow[]> {
  if (params.role === "SHOPKEEPER") {
    const admin = createSupabaseAdminClient();
    const { data } = await admin
      .from("organizations")
      .select("*")
      .is("deleted_at", null)
      .or(
        `id.eq.${params.orgId},and(org_type.eq.SUB_DEALER,parent_org_id.eq.${params.orgId})`
      )
      .order("name", { ascending: true });
    return (data ?? []) as OrganizationRow[];
  }

  const all: OrganizationRow[] = [];
  const pageSize = 1000;

  for (let page = 0; page < 5; page++) {
    const from = page * pageSize;
    const to = from + pageSize - 1;
    let query = params.supabase
      .from("organizations")
      .select("*")
      .is("deleted_at", null)
      .order("province_id", { ascending: true })
      .order("name", { ascending: true })
      .range(from, to);

    if (params.role === "PROVINCE_MANAGER" && params.provinceId !== null) {
      query = query
        .eq("province_id", params.provinceId)
        .neq("org_type", "SHOWROOM_HQ");
    }

    const { data, error } = await query;
    if (error || !data || data.length === 0) {
      break;
    }

    all.push(...data);
    if (data.length < pageSize) {
      break;
    }
  }

  return all;
}

export default async function OrganizationsPage({
  searchParams,
}: OrganizationsPageProps) {
  const [session, params, supabase] = await Promise.all([
    requireErpSession([
      "SUPER_ADMIN",
      "SHOWROOM_ADMIN",
      "DISPATCH_OFFICER",
      "PROVINCE_MANAGER",
      "SHOPKEEPER",
    ]),
    searchParams,
    createSupabaseServerClient(),
  ]);

  const [{ data: provinces }, { data: locations }, organizations] =
    await Promise.all([
      supabase.from("provinces").select("*").order("id", { ascending: true }),
      supabase
        .from("locations")
        .select("*")
        .order("province_id", { ascending: true })
        .order("name_en", { ascending: true }),
      fetchScopedOrganizations({
        role: session.role,
        orgId: session.orgId,
        provinceId: session.provinceId,
        supabase,
      }),
    ]);

  const initialProvinceFilter =
    params.provinceId && /^[1-7]$/.test(params.provinceId)
      ? params.provinceId
      : "ALL";

  return (
    <OrganizationManager
      currentRole={session.role}
      currentOrgId={session.orgId}
      currentProvinceId={session.provinceId}
      initialProvinceFilter={initialProvinceFilter}
      provinces={provinces ?? []}
      locations={locations ?? []}
      organizations={organizations}
    />
  );
}
