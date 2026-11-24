import { DispatchManager } from "@/components/dispatch/DispatchManager";
import { requireErpSession } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";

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

  const [
    { data: organizations },
    { data: provinces },
    { data: products },
    { data: priceTiers },
    { data: manifests },
    { data: allManifestItems },
    { data: dispatchableBarcodes },
    { data: transitBarcodes },
    { data: financialSnapshots },
  ] = await Promise.all([
    supabase
      .from("organizations")
      .select("*")
      .is("deleted_at", null)
      .order("province_id", { ascending: true })
      .order("name", { ascending: true }),
    supabase.from("provinces").select("*").order("id", { ascending: true }),
    supabase
      .from("products")
      .select("*")
      .is("deleted_at", null)
      .order("name", { ascending: true }),
    supabase.from("product_price_tiers").select("*").eq("is_active", true),
    supabase
      .from("dispatch_manifests")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(50),
    supabase
      .from("dispatch_manifest_items")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(300),
    supabase
      .from("barcode_registry")
      .select("*")
      .in("status", ["IN_SHOWROOM", "GENERATED", "RETURNED"])
      .order("created_at", { ascending: false })
      .limit(250),
    supabase
      .from("barcode_registry")
      .select("*")
      .in("status", ["IN_TRANSIT", "AT_SHOPKEEPER", "AT_SUB_DEALER", "DAMAGED", "DISPUTED_IN_TRANSIT"])
      .order("updated_at", { ascending: false })
      .limit(400),
    supabase.from("shop_financial_snapshots").select("*"),
  ]);

  const manifestIdSet = new Set((manifests ?? []).map((m) => m.id));
  const manifestItems = (allManifestItems ?? []).filter((item) =>
    manifestIdSet.has(item.manifest_id)
  );

  const hqOrg =
    (organizations ?? []).find((o) => o.org_type === "SHOWROOM_HQ") ?? null;

  return (
    <DispatchManager
      currentRole={session.role}
      currentOrgId={session.orgId}
      hqOrg={hqOrg}
      organizations={organizations ?? []}
      provinces={provinces ?? []}
      products={products ?? []}
      priceTiers={priceTiers ?? []}
      dispatchableBarcodes={dispatchableBarcodes ?? []}
      manifestBarcodes={transitBarcodes ?? []}
      manifests={manifests ?? []}
      manifestItems={manifestItems ?? []}
      financialSnapshots={financialSnapshots ?? []}
    />
  );
}
