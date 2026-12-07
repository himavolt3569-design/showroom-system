import { InventoryForensicsCenter } from "@/components/inventory/InventoryForensicsCenter";
import { requireErpSession } from "@/lib/auth/session";
import { getTenantCatalogData } from "@/lib/auth/tenant";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function InventoryPage() {
  const [session, supabase] = await Promise.all([
    requireErpSession([
      "SUPER_ADMIN",
      "SHOWROOM_ADMIN",
      "DISPATCH_OFFICER",
      "PROVINCE_MANAGER",
      "SHOPKEEPER",
      "SUB_DEALER",
    ]),
    createSupabaseServerClient(),
  ]);

  const admin = createSupabaseAdminClient();
  const { products, priceTiers, scope } = await getTenantCatalogData(session, {
    admin,
  });

  const orgsQuery = scope.isShopScoped
    ? admin
        .from("organizations")
        .select("*")
        .in("id", scope.ownAndChildOrgIds)
        .is("deleted_at", null)
        .order("name", { ascending: true })
    : supabase
        .from("organizations")
        .select("*")
        .is("deleted_at", null)
        .order("name", { ascending: true });

  const barcodesQuery = scope.isShopScoped
    ? admin
        .from("barcode_registry")
        .select("*")
        .in("current_holder_org_id", scope.ownAndChildOrgIds)
        .order("updated_at", { ascending: false })
        .limit(300)
    : supabase
        .from("barcode_registry")
        .select("*")
        .order("updated_at", { ascending: false })
        .limit(300);

  const ledgerQuery = scope.isShopScoped
    ? admin
        .from("inventory_ledger_events")
        .select("*")
        .in("org_id", scope.ownAndChildOrgIds)
        .order("server_timestamp", { ascending: false })
        .limit(300)
    : supabase
        .from("inventory_ledger_events")
        .select("*")
        .order("server_timestamp", { ascending: false })
        .limit(300);

  const snapshotsQuery = scope.isShopScoped
    ? admin
        .from("shop_inventory_snapshots")
        .select("*")
        .in("org_id", scope.ownAndChildOrgIds)
        .order("last_updated_at", { ascending: false })
    : supabase
        .from("shop_inventory_snapshots")
        .select("*")
        .order("last_updated_at", { ascending: false });

  const [
    { data: organizations },
    { data: recentBarcodes },
    { data: ledgerEvents },
    { data: snapshots },
  ] = await Promise.all([
    orgsQuery,
    barcodesQuery,
    ledgerQuery,
    snapshotsQuery,
  ]);

  const activeOrgIds = new Set((organizations ?? []).map((o) => o.id));
  const activeProductIds = new Set(products.map((p) => p.id));

  const scopedBarcodes = (recentBarcodes ?? []).filter(
    (b) =>
      activeOrgIds.has(b.current_holder_org_id) &&
      (!b.product_id || activeProductIds.has(b.product_id))
  );

  const scopedSnapshots = (snapshots ?? []).filter(
    (s) => activeOrgIds.has(s.org_id) && activeProductIds.has(s.product_id)
  );

  const scopedLedgerEvents = (ledgerEvents ?? []).filter(
    (ev) => activeOrgIds.has(ev.org_id) && activeProductIds.has(ev.product_id)
  );

  return (
    <InventoryForensicsCenter
      currentRole={session.role}
      currentOrgId={session.orgId}
      organizations={organizations ?? []}
      products={products}
      priceTiers={priceTiers}
      recentBarcodes={scopedBarcodes}
      ledgerEvents={scopedLedgerEvents}
      snapshots={scopedSnapshots}
    />
  );
}
