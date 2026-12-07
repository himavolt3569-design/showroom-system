import { DispatchManager } from "@/components/dispatch/DispatchManager";
import { requireErpSession } from "@/lib/auth/session";
import { getTenantCatalogData } from "@/lib/auth/tenant";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { BarcodeRegistryRow, OrganizationRow } from "@/types/database";

export const dynamic = "force-dynamic";

export default async function DispatchPage() {
  const [session, supabase] = await Promise.all([
    requireErpSession([
      "SUPER_ADMIN",
      "SHOWROOM_ADMIN",
      "DISPATCH_OFFICER",
      "PROVINCE_MANAGER",
      "SHOPKEEPER",
    ]),
    createSupabaseServerClient(),
  ]);

  const admin = createSupabaseAdminClient();
  const { products, priceTiers, scope } = await getTenantCatalogData(session, {
    admin,
  });

  const ownJoined = scope.ownAndChildOrgIds.join(",");

  const [
    { data: provinces },
    { data: manifests },
    { data: transitBarcodes },
    { data: financialSnapshots },
    { data: dispatchableBarcodes },
  ] = await Promise.all([
    supabase.from("provinces").select("*").order("id", { ascending: true }),
    scope.isShopScoped
      ? admin
          .from("dispatch_manifests")
          .select("*")
          .or(`to_org_id.in.(${ownJoined}),from_org_id.in.(${ownJoined})`)
          .order("created_at", { ascending: false })
          .limit(100)
      : supabase
          .from("dispatch_manifests")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(100),
    scope.isShopScoped
      ? admin
          .from("barcode_registry")
          .select("*")
          .in("current_holder_org_id", scope.ownAndChildOrgIds)
          .in("status", [
            "IN_TRANSIT",
            "AT_SHOPKEEPER",
            "AT_SUB_DEALER",
            "DAMAGED",
            "DISPUTED_IN_TRANSIT",
          ])
          .order("updated_at", { ascending: false })
          .limit(500)
      : supabase
          .from("barcode_registry")
          .select("*")
          .in("status", [
            "IN_TRANSIT",
            "AT_SHOPKEEPER",
            "AT_SUB_DEALER",
            "DAMAGED",
            "DISPUTED_IN_TRANSIT",
          ])
          .order("updated_at", { ascending: false })
          .limit(500),
    scope.isShopScoped
      ? admin
          .from("shop_financial_snapshots")
          .select("*")
          .in("shop_org_id", scope.ownAndChildOrgIds)
      : supabase.from("shop_financial_snapshots").select("*"),
    scope.isHqStaff
      ? supabase
          .from("barcode_registry")
          .select("*")
          .in("status", ["IN_SHOWROOM", "GENERATED", "RETURNED"])
          .order("created_at", { ascending: false })
          .limit(500)
      : Promise.resolve({ data: [] as BarcodeRegistryRow[] }),
  ]);

  const manifestList = manifests ?? [];
  const manifestIds = manifestList.map((m) => m.id);

  // Scope organizations strictly: for shops include only own/child orgs + upstream sender orgs on their manifests (never Shop B!)
  let visibleOrgIds: string[] = [];
  if (scope.isShopScoped) {
    const set = new Set(scope.ownAndChildOrgIds);
    for (const m of manifestList) {
      set.add(m.from_org_id);
    }
    visibleOrgIds = Array.from(set);
  }

  const [{ data: organizations }, { data: manifestItemsData }] =
    await Promise.all([
      scope.isShopScoped
        ? admin
            .from("organizations")
            .select("*")
            .in("id", visibleOrgIds)
            .is("deleted_at", null)
            .order("name", { ascending: true })
        : supabase
            .from("organizations")
            .select("*")
            .is("deleted_at", null)
            .order("province_id", { ascending: true })
            .order("name", { ascending: true }),
      manifestIds.length > 0
        ? admin
            .from("dispatch_manifest_items")
            .select("*")
            .in("manifest_id", manifestIds)
            .order("created_at", { ascending: false })
        : Promise.resolve({ data: [] }),
    ]);

  const orgList = (organizations ?? []) as OrganizationRow[];
  const activeOrgIds = new Set(orgList.map((o) => o.id));
  const activeProductIds = new Set(products.map((p) => p.id));

  const hqOrg =
    orgList.find((o) => o.org_type === "SHOWROOM_HQ" && o.is_active) ?? null;

  const filteredDispatchable = (dispatchableBarcodes ?? []).filter(
    (b) =>
      (!b.product_id || activeProductIds.has(b.product_id)) &&
      activeOrgIds.has(b.current_holder_org_id) &&
      (!hqOrg || b.current_holder_org_id === hqOrg.id) &&
      b.remaining_quantity > 0
  );

  return (
    <DispatchManager
      currentRole={session.role}
      currentOrgId={session.orgId}
      hqOrg={hqOrg}
      organizations={orgList}
      provinces={provinces ?? []}
      products={products}
      priceTiers={priceTiers}
      dispatchableBarcodes={filteredDispatchable}
      manifestBarcodes={transitBarcodes ?? []}
      manifests={manifestList}
      manifestItems={manifestItemsData ?? []}
      financialSnapshots={financialSnapshots ?? []}
    />
  );
}
