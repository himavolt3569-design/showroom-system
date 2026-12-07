import { BarcodeStudio } from "@/components/barcodes/BarcodeStudio";
import { requireErpSession } from "@/lib/auth/session";
import { getTenantCatalogData } from "@/lib/auth/tenant";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

interface BarcodesPageProps {
  searchParams: Promise<{ productId?: string }>;
}

export default async function BarcodesPage({
  searchParams,
}: BarcodesPageProps) {
  const [session, params, supabase] = await Promise.all([
    requireErpSession([
      "SUPER_ADMIN",
      "SHOWROOM_ADMIN",
      "DISPATCH_OFFICER",
      "SHOPKEEPER",
    ]),
    searchParams,
    createSupabaseServerClient(),
  ]);

  const admin = createSupabaseAdminClient();
  const isShopkeeper = session.role === "SHOPKEEPER";

  const barcodesQuery = supabase
    .from("barcode_registry")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(isShopkeeper ? 300 : 500);

  const scopedBarcodesQuery = isShopkeeper
    ? barcodesQuery.eq("current_holder_org_id", session.orgId)
    : barcodesQuery;

  const orgsQuery = isShopkeeper
    ? supabase
        .from("organizations")
        .select("*")
        .eq("id", session.orgId)
        .is("deleted_at", null)
    : supabase
        .from("organizations")
        .select("*")
        .eq("is_active", true)
        .is("deleted_at", null)
        .order("province_id", { ascending: true })
        .order("name", { ascending: true });

  const [
    { products, priceTiers },
    { data: provinces },
    { data: organizations },
    { data: barcodes },
  ] = await Promise.all([
    getTenantCatalogData(session, { admin }),
    supabase.from("provinces").select("*").order("id", { ascending: true }),
    orgsQuery,
    scopedBarcodesQuery,
  ]);

  const activeProductIds = new Set(products.map((p) => p.id));
  const activeBarcodes = (barcodes ?? []).filter(
    (b) => !b.product_id || activeProductIds.has(b.product_id)
  );

  return (
    <BarcodeStudio
      currentRole={session.role}
      currentOrgId={session.orgId}
      currentProvinceId={session.provinceId}
      initialProductId={params.productId}
      organizations={organizations ?? []}
      products={products}
      priceTiers={priceTiers}
      provinces={provinces ?? []}
      barcodes={activeBarcodes}
    />
  );
}
