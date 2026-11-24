import { RealtimeCommandCenter } from "@/components/dashboard/RealtimeCommandCenter";
import { requireErpSession } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

interface DashboardPageProps {
  searchParams: Promise<{ error?: string }>;
}

export default async function DashboardPage({ searchParams }: DashboardPageProps) {
  const [session, params, supabase] = await Promise.all([
    requireErpSession(),
    searchParams,
    createSupabaseServerClient(),
  ]);

  const [
    { data: provinces },
    { data: locations },
    { data: organizations },
    { data: invSnapshots },
    { data: finSnapshots },
    { data: manifests },
    { data: salesTransactions },
    { data: salesItems },
    { data: paymentCollections },
  ] = await Promise.all([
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
    supabase.from("shop_inventory_snapshots").select("*"),
    supabase.from("shop_financial_snapshots").select("*"),
    supabase
      .from("dispatch_manifests")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(200),
    supabase
      .from("sales_transactions")
      .select("*")
      .order("sold_at_device", { ascending: false })
      .limit(400),
    supabase
      .from("sales_transaction_items")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(800),
    supabase
      .from("payment_collections")
      .select("*")
      .order("collected_at", { ascending: false })
      .limit(100),
  ]);

  return (
    <RealtimeCommandCenter
      forbiddenError={params.error === "forbidden"}
      fullName={session.profile.full_name}
      currentRole={session.role}
      currentOrgName={session.organization?.name ?? "Central Showroom Network"}
      provinces={provinces ?? []}
      locations={locations ?? []}
      organizations={organizations ?? []}
      inventorySnapshots={invSnapshots ?? []}
      financialSnapshots={finSnapshots ?? []}
      manifests={manifests ?? []}
      salesTransactions={salesTransactions ?? []}
      salesItems={salesItems ?? []}
      paymentCollections={paymentCollections ?? []}
    />
  );
}
