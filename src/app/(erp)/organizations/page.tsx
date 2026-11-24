import { OrganizationManager } from "@/components/organizations/OrganizationManager";
import { requireErpSession } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

interface OrganizationsPageProps {
  searchParams: Promise<{ provinceId?: string }>;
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

  const [{ data: provinces }, { data: locations }, { data: organizations }] =
    await Promise.all([
      supabase.from("provinces").select("*").order("id", { ascending: true }),
      supabase
        .from("locations")
        .select("*")
        .order("province_id", { ascending: true })
        .order("name_en", { ascending: true }),
      supabase
        .from("organizations")
        .select("*")
        .is("deleted_at", null)
        .order("province_id", { ascending: true })
        .order("name", { ascending: true }),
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
      organizations={organizations ?? []}
    />
  );
}
