import {
  CatalogManager,
  type CatalogProductStockSummary,
} from "@/components/catalog/CatalogManager";
import { requireErpSession } from "@/lib/auth/session";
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

  const sessionHqId =
    session.organization?.org_type === "SHOWROOM_HQ"
      ? session.organization.id
      : null;

  const [
    { data: products },
    { data: priceTiers },
    { data: hqOrg },
    { data: snapshots },
  ] = await Promise.all([
    supabase
      .from("products")
      .select("*")
      .is("deleted_at", null)
      .order("category", { ascending: true })
      .order("name", { ascending: true }),
    supabase.from("product_price_tiers").select("*").eq("is_active", true),
    sessionHqId
      ? Promise.resolve({ data: { id: sessionHqId } })
      : supabase
          .from("organizations")
          .select("id")
          .eq("org_type", "SHOWROOM_HQ")
          .is("deleted_at", null)
          .limit(1)
          .maybeSingle(),
    supabase.from("shop_inventory_snapshots").select("*"),
  ]);

  const stockByProductId: Record<string, CatalogProductStockSummary> = {};
  for (const snap of snapshots ?? []) {
    const entry = stockByProductId[snap.product_id] ?? {
      hqAvailable: 0,
      networkAvailable: 0,
      inTransit: 0,
    };
    if (hqOrg && snap.org_id === hqOrg.id) {
      entry.hqAvailable += snap.available_qty;
    } else {
      entry.networkAvailable += snap.available_qty;
      entry.inTransit += snap.in_transit_qty;
    }
    stockByProductId[snap.product_id] = entry;
  }

  return (
    <CatalogManager
      currentRole={session.role}
      products={products ?? []}
      priceTiers={priceTiers ?? []}
      stockByProductId={stockByProductId}
    />
  );
}
