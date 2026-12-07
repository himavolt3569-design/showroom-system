import { OfflinePosTerminal } from "@/components/pos/OfflinePosTerminal";
import { requireErpSession } from "@/lib/auth/session";
import { getTenantCatalogData } from "@/lib/auth/tenant";
import { getShopPaymentProfile } from "@/lib/finance/store";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  OrganizationRow,
  OrgType,
  SalesTransactionItemRow,
} from "@/types/database";

export const dynamic = "force-dynamic";

interface PosPageProps {
  searchParams: Promise<{
    orgId?: string;
    payment?: string;
    tx?: string;
    provider?: string;
    message?: string;
  }>;
}

const ORG_TYPE_SORT_ORDER: Record<OrgType, number> = {
  SHOWROOM_HQ: 0,
  REGIONAL_WAREHOUSE: 1,
  SHOPKEEPER: 2,
  SUB_DEALER: 3,
};

function getNstDayStartIso(): string {
  const NST_OFFSET_MS = 345 * 60 * 1000;
  const nstNow = new Date(Date.now() + NST_OFFSET_MS);
  const startUtcMs =
    Date.UTC(
      nstNow.getUTCFullYear(),
      nstNow.getUTCMonth(),
      nstNow.getUTCDate()
    ) - NST_OFFSET_MS;
  return new Date(startUtcMs).toISOString();
}

export default async function PosPage({ searchParams }: PosPageProps) {
  const [session, params, supabase] = await Promise.all([
    requireErpSession([
      "SUPER_ADMIN",
      "SHOWROOM_ADMIN",
      "SHOPKEEPER",
      "SUB_DEALER",
    ]),
    searchParams,
    createSupabaseServerClient(),
  ]);

  const admin = createSupabaseAdminClient();
  const isHqAdmin =
    session.role === "SUPER_ADMIN" || session.role === "SHOWROOM_ADMIN";

  let switchableOrgs: OrganizationRow[] = [];
  let activeSellerOrg = session.organization;
  let subDealers: OrganizationRow[] = [];

  if (isHqAdmin) {
    const { data: allOrgs } = await supabase
      .from("organizations")
      .select("*")
      .is("deleted_at", null)
      .eq("is_active", true)
      .order("name", { ascending: true });

    const orgList = allOrgs ?? [];
    switchableOrgs = [...orgList].sort((a, b) => {
      const orderDiff =
        ORG_TYPE_SORT_ORDER[a.org_type] - ORG_TYPE_SORT_ORDER[b.org_type];
      return orderDiff !== 0 ? orderDiff : a.name.localeCompare(b.name);
    });

    const requested = params.orgId
      ? orgList.find((o) => o.id === params.orgId)
      : undefined;
    activeSellerOrg =
      requested ??
      session.organization ??
      switchableOrgs[0] ??
      orgList[0] ??
      null;

    if (activeSellerOrg) {
      subDealers = orgList.filter(
        (o) =>
          o.org_type === "SUB_DEALER" &&
          o.parent_org_id === activeSellerOrg!.id
      );
    }
  } else if (session.role === "SHOPKEEPER" && activeSellerOrg) {
    const { data: ownSubs } = await admin
      .from("organizations")
      .select("*")
      .eq("org_type", "SUB_DEALER")
      .eq("parent_org_id", activeSellerOrg.id)
      .eq("is_active", true)
      .is("deleted_at", null)
      .order("name", { ascending: true });
    subDealers = (ownSubs ?? []) as OrganizationRow[];
  }

  if (!activeSellerOrg) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
        No active Store HQ, Shop, or Sub-Dealer organization is assigned for
        this POS terminal. Create or activate one in /organizations first.
      </div>
    );
  }

  const todayStartIso = getNstDayStartIso();

  const [
    { products, priceTiers },
    { data: barcodes },
    { data: recentSales },
    { data: invSnapshots },
    { data: finSnapshots },
    { data: todaySales },
    { data: todayUndos },
    paymentProfile,
  ] = await Promise.all([
    getTenantCatalogData(session, {
      activeOnly: true,
      targetOrgId: activeSellerOrg.id,
      admin,
    }),
    admin
      .from("barcode_registry")
      .select("*")
      .eq("current_holder_org_id", activeSellerOrg.id)
      .in("status", [
        "IN_SHOWROOM",
        "AT_SHOPKEEPER",
        "AT_SUB_DEALER",
        "IN_TRANSIT",
      ])
      .gt("remaining_quantity", 0)
      .order("created_at", { ascending: false })
      .limit(2000),
    admin
      .from("sales_transactions")
      .select("*")
      .eq("seller_org_id", activeSellerOrg.id)
      .order("sold_at_device", { ascending: false })
      .limit(20),
    admin
      .from("shop_inventory_snapshots")
      .select("product_id, available_qty")
      .eq("org_id", activeSellerOrg.id),
    admin
      .from("shop_financial_snapshots")
      .select("pending_receivables")
      .eq("shop_org_id", activeSellerOrg.id),
    admin
      .from("sales_transactions")
      .select("id, total_amount")
      .eq("seller_org_id", activeSellerOrg.id)
      .gte("sold_at_device", todayStartIso),
    admin
      .from("inventory_ledger_events")
      .select("idempotency_key, quantity_delta")
      .eq("org_id", activeSellerOrg.id)
      .eq("event_type", "RETURN_FROM_CUSTOMER")
      .gte("server_timestamp", todayStartIso)
      .like("idempotency_key", "UNDO-TX-%"),
    getShopPaymentProfile(activeSellerOrg.id).catch(() => null),
  ]);

  const recentSaleIds = (recentSales ?? []).map((s) => s.id);
  const todayTxIds = (todaySales ?? []).map((s) => s.id);

  const [{ data: recentSaleItemsData }, { data: todaySaleItemsData }] =
    await Promise.all([
      recentSaleIds.length > 0
        ? admin
            .from("sales_transaction_items")
            .select("*")
            .in("transaction_id", recentSaleIds)
        : Promise.resolve({ data: [] as SalesTransactionItemRow[] }),
      todayTxIds.length > 0
        ? admin
            .from("sales_transaction_items")
            .select("quantity")
            .in("transaction_id", todayTxIds)
        : Promise.resolve({ data: [] as Array<{ quantity: number }> }),
    ]);

  const activeProductIds = new Set(products.map((p) => p.id));
  const totalAvailableUnits = (invSnapshots ?? []).reduce(
    (sum, snap) =>
      activeProductIds.has(snap.product_id)
        ? sum + Number(snap.available_qty)
        : sum,
    0
  );

  const reversedTxIds = new Set<string>();
  let undoneUnits = 0;
  for (const undoEv of todayUndos ?? []) {
    const parts = undoEv.idempotency_key.split("-");
    if (parts.length >= 7) {
      reversedTxIds.add(parts.slice(2, 7).join("-"));
    }
    undoneUnits += Math.abs(Number(undoEv.quantity_delta));
  }

  const todayRevenue = Number(
    (todaySales ?? [])
      .filter((s) => !reversedTxIds.has(s.id))
      .reduce((sum, s) => sum + Number(s.total_amount), 0)
      .toFixed(2)
  );
  const todayGrossUnits = (todaySaleItemsData ?? []).reduce(
    (sum, item) => sum + Number(item.quantity),
    0
  );
  const todayUnitsSold = Math.max(0, todayGrossUnits - undoneUnits);
  const payableDue = Number(
    (finSnapshots ?? [])
      .reduce((sum, f) => sum + Number(f.pending_receivables), 0)
      .toFixed(2)
  );

  const paymentCallbackNotice =
    params.payment && params.payment.trim() !== ""
      ? {
          status: params.payment,
          tx: params.tx ?? null,
          provider: params.provider ?? null,
          message: params.message ?? null,
        }
      : null;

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
      initialProducts={products}
      initialPriceTiers={priceTiers}
      initialBarcodes={barcodes ?? []}
      initialSubDealers={subDealers}
      initialRecentSales={recentSales ?? []}
      initialRecentSaleItems={recentSaleItemsData ?? []}
      initialMetrics={{
        totalAvailableUnits,
        todayUnitsSold,
        todayRevenue,
        payableDue,
      }}
      initialPaymentProfile={paymentProfile}
      paymentCallbackNotice={paymentCallbackNotice}
    />
  );
}
