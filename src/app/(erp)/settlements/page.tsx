import { SettlementsManager } from "@/components/settlements/SettlementsManager";
import { requireErpSession } from "@/lib/auth/session";
import { getTenantScope } from "@/lib/auth/tenant";
import {
  listGatewayTransactions,
  listShopExpenses,
  listShopPaymentProfiles,
} from "@/lib/finance/store";
import { getEsewaConfig } from "@/lib/payments/esewa";
import { getKhaltiConfig } from "@/lib/payments/khalti";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { OrganizationRow } from "@/types/database";

export const dynamic = "force-dynamic";

interface SettlementsPageProps {
  searchParams: Promise<{
    shopId?: string;
    tab?: string;
    payment?: string;
    provider?: string;
    tx?: string;
    reason?: string;
  }>;
}

export default async function SettlementsPage({
  searchParams,
}: SettlementsPageProps) {
  const [session, params, supabase] = await Promise.all([
    requireErpSession([
      "SUPER_ADMIN",
      "SHOWROOM_ADMIN",
      "PROVINCE_MANAGER",
      "SHOPKEEPER",
      "SUB_DEALER",
    ]),
    searchParams,
    createSupabaseServerClient(),
  ]);

  const admin = createSupabaseAdminClient();
  const scope = await getTenantScope(session, admin);
  const ownJoined = scope.ownAndChildOrgIds.join(",");

  const [
    { data: provinces },
    { data: organizations },
    { data: financialSnapshots },
    { data: ledgerEntries },
    { data: paymentCollections },
    { data: salesTransactions },
  ] = await Promise.all([
    supabase.from("provinces").select("*").order("id", { ascending: true }),
    scope.isShopScoped
      ? admin
          .from("organizations")
          .select("*")
          .in("id", scope.settlementCounterpartyOrgIds)
          .is("deleted_at", null)
          .order("name", { ascending: true })
      : supabase
          .from("organizations")
          .select("*")
          .is("deleted_at", null)
          .order("province_id", { ascending: true })
          .order("name", { ascending: true })
          .limit(5000),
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
          .from("financial_settlements_ledger")
          .select("*")
          .or(
            `shop_org_id.in.(${ownJoined}),counterparty_org_id.in.(${ownJoined})`
          )
          .order("occurred_at", { ascending: false })
          .limit(1000)
      : supabase
          .from("financial_settlements_ledger")
          .select("*")
          .order("occurred_at", { ascending: false })
          .limit(1000),
    scope.isShopScoped
      ? admin
          .from("payment_collections")
          .select("*")
          .or(`payer_org_id.in.(${ownJoined}),receiver_org_id.in.(${ownJoined})`)
          .order("collected_at", { ascending: false })
          .limit(300)
      : supabase
          .from("payment_collections")
          .select("*")
          .order("collected_at", { ascending: false })
          .limit(300),
    scope.isShopScoped
      ? admin
          .from("sales_transactions")
          .select("*")
          .or(`seller_org_id.in.(${ownJoined}),buyer_org_id.in.(${ownJoined})`)
          .order("sold_at_device", { ascending: false })
          .limit(1000)
      : supabase
          .from("sales_transactions")
          .select("*")
          .order("sold_at_device", { ascending: false })
          .limit(1000),
  ]);

  const rawVisibleOrgs = (organizations ?? []) as OrganizationRow[];
  const ownSet = new Set(scope.ownAndChildOrgIds);

  // For Shopkeeper/Sub-Dealer, redact any unnecessary sensitive fields on upstream HQ/parent org object
  const visibleOrgs: OrganizationRow[] = scope.isShopScoped
    ? rawVisibleOrgs.map((org) =>
        ownSet.has(org.id)
          ? org
          : {
              ...org,
              pan_vat_number: null,
              credit_limit: 0,
            }
      )
    : rawVisibleOrgs;

  let scopedFinanceOrgIds: string[] | undefined;
  if (!scope.isGlobalAdmin) {
    if (scope.isProvinceScoped) {
      scopedFinanceOrgIds =
        scope.provinceOrgIds.length > 0
          ? scope.provinceOrgIds
          : [session.orgId];
    } else if (scope.isShopScoped) {
      scopedFinanceOrgIds = scope.ownAndChildOrgIds;
    }
  }

  const profileOrgIds = scope.isGlobalAdmin
    ? undefined
    : scope.isShopScoped
      ? scope.settlementCounterpartyOrgIds
      : Array.from(new Set(visibleOrgs.map((o) => o.id)));

  const [shopExpenses, shopPaymentProfiles, gatewayTransactions] =
    await Promise.all([
      listShopExpenses(scopedFinanceOrgIds),
      listShopPaymentProfiles(profileOrgIds),
      listGatewayTransactions(scopedFinanceOrgIds),
    ]);

  const esewaConfig = getEsewaConfig();
  const khaltiConfig = getKhaltiConfig();
  const hqOrg =
    visibleOrgs.find((o) => o.org_type === "SHOWROOM_HQ") ??
    visibleOrgs.find((o) => o.id === scope.parentOrgId) ??
    null;

  return (
    <SettlementsManager
      currentRole={session.role}
      currentOrgId={session.orgId}
      initialShopId={params.shopId}
      initialTab={params.tab}
      initialPaymentNotice={
        params.payment
          ? {
              status: params.payment,
              provider: params.provider,
              tx: params.tx,
              reason: params.reason,
            }
          : null
      }
      hqOrg={hqOrg}
      provinces={provinces ?? []}
      organizations={visibleOrgs}
      financialSnapshots={financialSnapshots ?? []}
      ledgerEntries={ledgerEntries ?? []}
      paymentCollections={paymentCollections ?? []}
      salesTransactions={salesTransactions ?? []}
      shopExpenses={shopExpenses}
      shopPaymentProfiles={shopPaymentProfiles}
      gatewayTransactions={gatewayTransactions}
      gatewayStatus={{
        esewaConfigured: esewaConfig.configured,
        esewaEnv: esewaConfig.env,
        khaltiConfigured: khaltiConfig.configured,
        khaltiEnv: khaltiConfig.env,
      }}
    />
  );
}
