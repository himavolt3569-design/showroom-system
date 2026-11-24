import { SettlementsManager } from "@/components/settlements/SettlementsManager";
import { requireErpSession } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

interface SettlementsPageProps {
  searchParams: Promise<{ shopId?: string }>;
}

export default async function SettlementsPage({
  searchParams,
}: SettlementsPageProps) {
  const [session, params, supabase] = await Promise.all([
    requireErpSession([
      "SUPER_ADMIN",
      "SHOWROOM_ADMIN",
      "PROVINCE_MANAGER",
      "SHOPKEEPER",
      "SUB_DEALER",
    ]),
    searchParams,
    createSupabaseServerClient(),
  ]);

  const [
    { data: provinces },
    { data: organizations },
    { data: financialSnapshots },
    { data: ledgerEntries },
    { data: paymentCollections },
  ] = await Promise.all([
    supabase.from("provinces").select("*").order("id", { ascending: true }),
    supabase
      .from("organizations")
      .select("*")
      .is("deleted_at", null)
      .order("province_id", { ascending: true })
      .order("name", { ascending: true }),
    supabase.from("shop_financial_snapshots").select("*"),
    supabase
      .from("financial_settlements_ledger")
      .select("*")
      .order("occurred_at", { ascending: false })
      .limit(1000),
    supabase
      .from("payment_collections")
      .select("*")
      .order("collected_at", { ascending: false })
      .limit(200),
  ]);

  const hqOrg =
    (organizations ?? []).find((o) => o.org_type === "SHOWROOM_HQ") ?? null;

  return (
    <SettlementsManager
      currentRole={session.role}
      currentOrgId={session.orgId}
      initialShopId={params.shopId}
      hqOrg={hqOrg}
      provinces={provinces ?? []}
      organizations={organizations ?? []}
      financialSnapshots={financialSnapshots ?? []}
      ledgerEntries={ledgerEntries ?? []}
      paymentCollections={paymentCollections ?? []}
    />
  );
}
