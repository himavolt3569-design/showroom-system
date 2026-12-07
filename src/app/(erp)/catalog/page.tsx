import {
  CatalogManager,
  type CatalogProductStockSummary,
} from "@/components/catalog/CatalogManager";
import { requireErpSession } from "@/lib/auth/session";
import { getTenantCatalogData } from "@/lib/auth/tenant";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function CatalogPage() {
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
  const isShopScope =
    session.role === "SHOPKEEPER" || session.role === "SUB_DEALER";
  const isProvinceScope = session.role === "PROVINCE_MANAGER";

  const [{ products, priceTiers, ownedProductIds, scope }, snapshotsRes] =
    await Promise.all([
      getTenantCatalogData(session, { admin }),
      isShopScope
        ? admin
            .from("shop_inventory_snapshots")
            .select("*")
            .in("org_id", [session.orgId])
        : supabase.from("shop_inventory_snapshots").select("*"),
    ]);

  const snapshots = snapshotsRes.data ?? [];
  const hqOrgId = scope.hqOrgId;

  const stockByProductId: Record<string, CatalogProductStockSummary> = {};
  for (const snap of snapshots) {
    const entry = stockByProductId[snap.product_id] ?? {
      scopedAvailable: 0,
      secondaryAvailable: 0,
      inTransit: 0,
    };

    if (isShopScope) {
      if (snap.org_id === session.orgId) {
        entry.scopedAvailable += snap.available_qty;
        entry.inTransit += snap.in_transit_qty;
      } else {
        entry.secondaryAvailable += snap.available_qty;
      }
    } else if (isProvinceScope) {
      entry.scopedAvailable += snap.available_qty;
      entry.inTransit += snap.in_transit_qty;
    } else if (hqOrgId && snap.org_id === hqOrgId) {
      entry.scopedAvailable += snap.available_qty;
      entry.inTransit += snap.in_transit_qty;
    } else {
      entry.secondaryAvailable += snap.available_qty;
      entry.inTransit += snap.in_transit_qty;
    }

    stockByProductId[snap.product_id] = entry;
  }

  return (
    <CatalogManager
      currentRole={session.role}
      scopeLabel={
        isShopScope
          ? session.organization?.name ?? "Shop Stock"
          : isProvinceScope
            ? "Province Stock"
            : "Central Store HQ"
      }
      isShopScope={isShopScope}
      products={products}
      priceTiers={priceTiers}
      ownedProductIds={ownedProductIds}
      stockByProductId={stockByProductId}
    />
  );
}
