import { InventoryForensicsCenter } from "@/components/inventory/InventoryForensicsCenter";
import { requireErpSession } from "@/lib/auth/session";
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

  const [
    { data: organizations },
    { data: products },
    { data: recentBarcodes },
    { data: ledgerEvents },
    { data: snapshots },
  ] = await Promise.all([
    supabase
      .from("organizations")
      .select("*")
      .is("deleted_at", null)
      .order("name", { ascending: true }),
    supabase
      .from("products")
      .select("*")
      .is("deleted_at", null)
      .order("name", { ascending: true }),
    supabase
      .from("barcode_registry")
      .select("*")
      .order("updated_at", { ascending: false })
      .limit(120),
    supabase
      .from("inventory_ledger_events")
      .select("*")
      .order("server_timestamp", { ascending: false })
      .limit(200),
    supabase
      .from("shop_inventory_snapshots")
      .select("*")
      .order("last_updated_at", { ascending: false }),
  ]);

  return (
    <InventoryForensicsCenter
      currentRole={session.role}
      organizations={organizations ?? []}
      products={products ?? []}
      recentBarcodes={recentBarcodes ?? []}
      ledgerEvents={ledgerEvents ?? []}
      snapshots={snapshots ?? []}
    />
  );
}
