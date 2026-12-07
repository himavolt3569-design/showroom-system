import {
  RealtimeCommandCenter,
  type LowStockAlertItem,
} from "@/components/dashboard/RealtimeCommandCenter";
import { requireErpSession } from "@/lib/auth/session";
import { getTenantCatalogData } from "@/lib/auth/tenant";
import { listShopExpenses } from "@/lib/finance/store";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  SalesTransactionItemRow,
  ShopExpenseRow,
} from "@/types/database";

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

  const admin = createSupabaseAdminClient();
  const { products: activeProducts, scope } = await getTenantCatalogData(
    session,
    { activeOnly: true, admin }
  );

  const ownJoined = scope.ownAndChildOrgIds.join(",");

  const [
    { data: provinces },
    { data: locations },
    { data: organizations },
    { data: invSnapshots },
    { data: finSnapshots },
    { data: manifests },
    { data: salesTransactions },
    { data: paymentCollections },
  ] = await Promise.all([
    supabase.from("provinces").select("*").order("id", { ascending: true }),
    supabase
      .from("locations")
      .select("*")
      .order("province_id", { ascending: true })
      .order("name_en", { ascending: true }),
    scope.isShopScoped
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
          .order("province_id", { ascending: true })
          .order("name", { ascending: true }),
    scope.isShopScoped
      ? admin
          .from("shop_inventory_snapshots")
          .select("*")
          .in("org_id", scope.ownAndChildOrgIds)
      : supabase.from("shop_inventory_snapshots").select("*"),
    scope.isShopScoped
      ? admin
          .from("shop_financial_snapshots")
          .select("*")
          .or(
            `shop_org_id.in.(${ownJoined}),counterparty_org_id.in.(${ownJoined})`
          )
      : supabase.from("shop_financial_snapshots").select("*"),
    scope.isShopScoped
      ? admin
          .from("dispatch_manifests")
          .select("*")
          .or(`to_org_id.in.(${ownJoined}),from_org_id.in.(${ownJoined})`)
          .order("created_at", { ascending: false })
          .limit(300)
      : supabase
          .from("dispatch_manifests")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(300),
    scope.isShopScoped
      ? admin
          .from("sales_transactions")
          .select("*")
          .or(`seller_org_id.in.(${ownJoined}),buyer_org_id.in.(${ownJoined})`)
          .order("sold_at_device", { ascending: false })
          .limit(600)
      : supabase
          .from("sales_transactions")
          .select("*")
          .order("sold_at_device", { ascending: false })
          .limit(600),
    scope.isShopScoped
      ? admin
          .from("payment_collections")
          .select("*")
          .or(`payer_org_id.in.(${ownJoined}),receiver_org_id.in.(${ownJoined})`)
          .order("collected_at", { ascending: false })
          .limit(200)
      : supabase
          .from("payment_collections")
          .select("*")
          .order("collected_at", { ascending: false })
          .limit(200),
  ]);

  const txIds = (salesTransactions ?? []).map((t) => t.id);
  const { data: salesItemsData } =
    txIds.length > 0
      ? await admin
          .from("sales_transaction_items")
          .select("*")
          .in("transaction_id", txIds)
          .order("created_at", { ascending: false })
      : { data: [] as SalesTransactionItemRow[] };

  const activeOrgs = (organizations ?? []).filter((o) => o.is_active);

  const expenseScopeOrgIds = scope.isShopScoped
    ? scope.ownAndChildOrgIds
    : scope.isProvinceScoped
      ? scope.provinceOrgIds
      : undefined;

  const expenses: ShopExpenseRow[] = await listShopExpenses(
    expenseScopeOrgIds
  ).catch(() => []);

  const orgById = new Map(activeOrgs.map((o) => [o.id, o]));
  const productById = new Map(activeProducts.map((p) => [p.id, p]));
  const snapshotList = invSnapshots ?? [];
  const seenPairs = new Set<string>();
  const lowStockItems: LowStockAlertItem[] = [];

  for (const snap of snapshotList) {
    const org = orgById.get(snap.org_id);
    const prod = productById.get(snap.product_id);
    if (!org || !prod) continue;

    seenPairs.add(`${snap.org_id}:${snap.product_id}`);
    const reorderLevel = Math.max(0, Number(prod.reorder_level ?? 0));
    const isLow =
      (reorderLevel > 0 && snap.available_qty <= reorderLevel) ||
      (reorderLevel === 0 &&
        snap.available_qty === 0 &&
        (snap.sold_qty > 0 || snap.in_transit_qty > 0 || snap.returned_qty > 0));

    if (!isLow) continue;

    lowStockItems.push({
      orgId: org.id,
      orgName: org.name,
      orgCode: org.code,
      provinceId: org.province_id,
      locationId: org.location_id,
      productId: prod.id,
      skuCode: prod.sku_code,
      productName: prod.name,
      category: prod.category,
      unitOfMeasure: prod.unit_of_measure,
      availableQty: snap.available_qty,
      inTransitQty: snap.in_transit_qty,
      reorderLevel,
      severity: snap.available_qty <= 0 ? "OUT" : "LOW",
    });
  }

  const hqOrg = activeOrgs.find((o) => o.org_type === "SHOWROOM_HQ");
  if (hqOrg && scope.isHqStaff) {
    for (const prod of activeProducts) {
      const reorderLevel = Math.max(0, Number(prod.reorder_level ?? 0));
      if (reorderLevel <= 0) continue;
      const key = `${hqOrg.id}:${prod.id}`;
      if (seenPairs.has(key)) continue;

      lowStockItems.push({
        orgId: hqOrg.id,
        orgName: hqOrg.name,
        orgCode: hqOrg.code,
        provinceId: hqOrg.province_id,
        locationId: hqOrg.location_id,
        productId: prod.id,
        skuCode: prod.sku_code,
        productName: prod.name,
        category: prod.category,
        unitOfMeasure: prod.unit_of_measure,
        availableQty: 0,
        inTransitQty: 0,
        reorderLevel,
        severity: "OUT",
      });
    }
  }

  lowStockItems.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === "OUT" ? -1 : 1;
    const deficitA = a.reorderLevel - a.availableQty;
    const deficitB = b.reorderLevel - b.availableQty;
    if (deficitB !== deficitA) return deficitB - deficitA;
    return a.productName.localeCompare(b.productName);
  });

  return (
    <RealtimeCommandCenter
      forbiddenError={params.error === "forbidden"}
      fullName={session.profile.full_name}
      currentRole={session.role}
      currentOrgId={session.orgId}
      currentOrg={session.organization}
      currentProvince={session.province}
      currentOrgName={session.organization?.name ?? "Central Store Network"}
      provinces={provinces ?? []}
      locations={locations ?? []}
      organizations={organizations ?? []}
      products={activeProducts}
      inventorySnapshots={snapshotList}
      financialSnapshots={finSnapshots ?? []}
      manifests={manifests ?? []}
      salesTransactions={salesTransactions ?? []}
      salesItems={salesItemsData ?? []}
      paymentCollections={paymentCollections ?? []}
      expenses={expenses}
      lowStockItems={lowStockItems}
    />
  );
}
