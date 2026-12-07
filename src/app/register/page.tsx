import { redirect } from "next/navigation";
import { checkSystemInitialized } from "@/app/actions/auth";
import { RegisterShopForm } from "@/components/auth/RegisterShopForm";
import { getCurrentErpSession } from "@/lib/auth/session";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { OrgType } from "@/types/database";

export const dynamic = "force-dynamic";

export interface PublicParentOrgOption {
  id: string;
  code: string;
  name: string;
  org_type: OrgType;
  province_id: number;
}

async function fetchPublicParentOrgs(): Promise<PublicParentOrgOption[]> {
  const admin = createSupabaseAdminClient();
  const rows: PublicParentOrgOption[] = [];
  const pageSize = 1000;

  for (let page = 0; page < 5; page++) {
    const from = page * pageSize;
    const to = from + pageSize - 1;
    const { data, error } = await admin
      .from("organizations")
      .select("id, code, name, org_type, province_id")
      .is("deleted_at", null)
      .eq("is_active", true)
      .in("org_type", ["SHOWROOM_HQ", "REGIONAL_WAREHOUSE"])
      .order("org_type", { ascending: true })
      .order("name", { ascending: true })
      .range(from, to);

    if (error || !data || data.length === 0) {
      break;
    }

    rows.push(...(data as PublicParentOrgOption[]));
    if (data.length < pageSize) {
      break;
    }
  }

  return rows;
}

export default async function RegisterPage() {
  const session = await getCurrentErpSession();
  if (session) {
    redirect("/dashboard");
  }

  const initialized = await checkSystemInitialized();
  if (!initialized) {
    redirect("/setup");
  }

  const admin = createSupabaseAdminClient();
  const [{ data: provinces }, { data: locations }, parentOrgs] =
    await Promise.all([
      admin.from("provinces").select("*").order("id", { ascending: true }),
      admin
        .from("locations")
        .select("*")
        .eq("is_active", true)
        .order("province_id", { ascending: true })
        .order("name_en", { ascending: true }),
      fetchPublicParentOrgs(),
    ]);

  const defaultParent =
    parentOrgs.find((o) => o.org_type === "SHOWROOM_HQ") ?? parentOrgs[0];

  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-slate-50 px-4 py-10">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(#cbd5e1_1px,transparent_1px)] [background-size:20px_20px] opacity-55"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-40 left-1/2 h-96 w-[48rem] -translate-x-1/2 rounded-full bg-emerald-500/10 blur-3xl"
      />
      <div className="relative z-10 flex w-full justify-center">
        <RegisterShopForm
          provinces={provinces ?? []}
          locations={locations ?? []}
          parentOrgs={parentOrgs}
          defaultParentId={defaultParent?.id ?? ""}
        />
      </div>
    </main>
  );
}
