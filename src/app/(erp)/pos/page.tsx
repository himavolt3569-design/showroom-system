import { OfflinePosTerminal } from "@/components/pos/OfflinePosTerminal";
import { requireErpSession } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

interface PosPageProps {
  searchParams: Promise<{ orgId?: string }>;
}

export default async function PosPage({ searchParams }: PosPageProps) {
  const supabasePromise = createSupabaseServerClient();

  const [
    session,
    params,
    supabase,
    { data: allOrgs },
    { data: products },
    { data: priceTiers },
  ] = await Promise.all([
    requireErpSession([
      "SUPER_ADMIN",
      "SHOWROOM_ADMIN",
      "SHOPKEEPER",
      "SUB_DEALER",
    ]),
    searchParams,
    supabasePromise,
    supabasePromise.then((sb) =>
      sb
        .from("organizations")
        .select("*")
        .is("deleted_at", null)
        .eq("is_active", true)
        .order("name", { ascending: true })
    ),
    supabasePromise.then((sb) =>
      sb
        .from("products")
        .select("*")
        .is("deleted_at", null)
        .eq("is_active", true)
        .order("name", { ascending: true })
    ),
    supabasePromise.then((sb) =>
      sb.from("product_price_tiers").select("*").eq("is_active", true)
    ),
  ]);

  const isHqAdmin =
    session.role === "SUPER_ADMIN" || session.role === "SHOWROOM_ADMIN";

  const orgList = allOrgs ?? [];
  const switchableOrgs = isHqAdmin
    ? orgList.filter(
        (o) => o.org_type === "SHOPKEEPER" || o.org_type === "SUB_DEALER"
      )
    : [];

  let activeSellerOrg = session.organization;
  if (isHqAdmin) {
    const requested = params.orgId
      ? orgList.find((o) => o.id === params.orgId)
      : undefined;
    activeSellerOrg =
      requested ?? switchableOrgs[0] ?? session.organization ?? orgList[0] ?? null;
  }

  if (!activeSellerOrg) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
        No active Shopkeeper or Sub-Dealer organization is assigned for this
        POS terminal. Create one in /organizations first.
      </div>
    );
  }

  const subDealers = orgList.filter(
    (o) => o.org_type === "SUB_DEALER" && o.parent_org_id === activeSellerOrg.id
  );

  const [
    { data: barcodes },
    { data: recentSales },
    { data: recentSaleItemsAll },
  ] = await Promise.all([
    supabase
      .from("barcode_registry")
      .select("*")
      .eq("current_holder_org_id", activeSellerOrg.id)
      .in("status", ["AT_SHOPKEEPER", "AT_SUB_DEALER", "IN_TRANSIT"])
      .gt("remaining_quantity", 0)
      .order("created_at", { ascending: false })
      .limit(500),
    supabase
      .from("sales_transactions")
      .select("*")
      .eq("seller_org_id", activeSellerOrg.id)
      .order("sold_at_device", { ascending: false })
      .limit(20),
    supabase
      .from("sales_transaction_items")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(100),
  ]);

  const saleIdSet = new Set((recentSales ?? []).map((s) => s.id));
  const recentSaleItems = (recentSaleItemsAll ?? []).filter((item) =>
    saleIdSet.has(item.transaction_id)
  );

  return (
    <OfflinePosTerminal
      currentRole={session.role}
      activeSellerOrg={activeSellerOrg}
      switchableOrgs={switchableOrgs}
      sessionCache={{
        user_id: session.user.id,
        full_name: session.profile.full_name,
        email: session.profile.email,
        role: session.role,
        org_id: activeSellerOrg.id,
        org_name: activeSellerOrg.name,
        org_code: activeSellerOrg.code,
        offline_pin_hash: session.profile.offline_pin_hash,
        last_hydrated_at: new Date().toISOString(),
      }}
      initialProducts={products ?? []}
      initialPriceTiers={priceTiers ?? []}
      initialBarcodes={barcodes ?? []}
      initialSubDealers={subDealers}
      initialRecentSales={recentSales ?? []}
      initialRecentSaleItems={recentSaleItems ?? []}
    />
  );
}
