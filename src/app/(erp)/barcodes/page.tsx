import { BarcodeStudio } from "@/components/barcodes/BarcodeStudio";
import { requireErpSession } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

interface BarcodesPageProps {
  searchParams: Promise<{ productId?: string }>;
}

export default async function BarcodesPage({
  searchParams,
}: BarcodesPageProps) {
  const [, params, supabase] = await Promise.all([
    requireErpSession(["SUPER_ADMIN", "SHOWROOM_ADMIN", "DISPATCH_OFFICER"]),
    searchParams,
    createSupabaseServerClient(),
  ]);

  const [
    { data: products },
    { data: priceTiers },
    { data: provinces },
    { data: barcodes },
  ] = await Promise.all([
    supabase
      .from("products")
      .select("*")
      .is("deleted_at", null)
      .order("name", { ascending: true }),
    supabase.from("product_price_tiers").select("*").eq("is_active", true),
    supabase.from("provinces").select("*").order("id", { ascending: true }),
    supabase
      .from("barcode_registry")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(200),
  ]);

  return (
    <BarcodeStudio
      initialProductId={params.productId}
      products={products ?? []}
      priceTiers={priceTiers ?? []}
      provinces={provinces ?? []}
      barcodes={barcodes ?? []}
    />
  );
}
