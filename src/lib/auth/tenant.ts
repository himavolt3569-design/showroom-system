import crypto from "node:crypto";
import type { ErpSessionContext } from "@/lib/auth/session";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type {
  Json,
  OrganizationRow,
  ProductPriceTierRow,
  ProductRow,
} from "@/types/database";

type AdminClient = ReturnType<typeof createSupabaseAdminClient>;

export interface TenantScope {
  isHqStaff: boolean;
  isGlobalAdmin: boolean;
  isProvinceScoped: boolean;
  isShopScoped: boolean;
  orgId: string;
  hqOrgId: string | null;
  parentOrgId: string | null;
  ownAndChildOrgIds: string[];
  provinceOrgIds: string[];
  settlementCounterpartyOrgIds: string[];
}

export interface TenantVisibleProductSet {
  isUnrestricted: boolean;
  visibleIds: Set<string>;
  ownedIds: Set<string>;
  scope: TenantScope;
}

export interface TenantCatalogData {
  products: ProductRow[];
  priceTiers: ProductPriceTierRow[];
  ownedProductIds: string[];
  scope: TenantScope;
}

export function isMissingColumnError(
  error: { code?: string | null; message?: string | null; details?: string | null } | null
): boolean {
  if (!error) return false;
  const code = (error.code ?? "").toUpperCase();
  const msg = `${error.message ?? ""} ${error.details ?? ""}`.toLowerCase();
  return (
    code === "42703" ||
    code === "PGRST204" ||
    msg.includes("does not exist") ||
    msg.includes("schema cache")
  );
}

export function isUniqueViolationError(
  error: { code?: string | null; message?: string | null } | null
): boolean {
  if (!error) return false;
  const code = (error.code ?? "").toUpperCase();
  const msg = (error.message ?? "").toLowerCase();
  return code === "23505" || msg.includes("duplicate key value violates unique constraint");
}

function asSpecObject(specs: Json | null | undefined): Record<string, Json | undefined> {
  if (!specs || typeof specs !== "object" || Array.isArray(specs)) {
    return {};
  }
  return specs as Record<string, Json | undefined>;
}

export function getProductOwnerOrgId(
  product: Pick<ProductRow, "specifications"> & { owner_org_id?: string | null },
  fallbackHqOrgId?: string | null
): string | null {
  if (typeof product.owner_org_id === "string" && product.owner_org_id.trim() !== "") {
    return product.owner_org_id.trim();
  }
  const specs = asSpecObject(product.specifications);
  const specOwner = specs._owner_org_id;
  if (typeof specOwner === "string" && specOwner.trim() !== "") {
    return specOwner.trim();
  }
  return fallbackHqOrgId ?? null;
}

export function getProductIdempotencyKey(
  product: Pick<ProductRow, "specifications"> & { idempotency_key?: string | null }
): string | null {
  if (typeof product.idempotency_key === "string" && product.idempotency_key.trim() !== "") {
    return product.idempotency_key.trim();
  }
  const specs = asSpecObject(product.specifications);
  const specKey = specs._idempotency_key;
  if (typeof specKey === "string" && specKey.trim() !== "") {
    return specKey.trim();
  }
  return null;
}

export function sanitizeProductForClient(product: ProductRow): ProductRow {
  const specs = asSpecObject(product.specifications);
  if (
    specs._owner_org_id === undefined &&
    specs._idempotency_key === undefined &&
    product.idempotency_key === undefined
  ) {
    return product;
  }

  const cleanedSpecs: Record<string, Json | undefined> = {};
  for (const [k, v] of Object.entries(specs)) {
    if (k === "_owner_org_id" || k === "_idempotency_key") continue;
    cleanedSpecs[k] = v;
  }

  return {
    ...product,
    idempotency_key: undefined,
    specifications: cleanedSpecs,
  };
}

export function mergeInternalProductSpecs(
  userSpecs: Json,
  internal: {
    ownerOrgId?: string | null;
    idempotencyKey?: string | null;
  }
): Json {
  const rawObj = asSpecObject(userSpecs);
  const next: Record<string, Json | undefined> = {};
  for (const [k, v] of Object.entries(rawObj)) {
    if (k === "_owner_org_id" || k === "_idempotency_key") continue;
    next[k] = v;
  }
  if (internal.ownerOrgId) {
    next._owner_org_id = internal.ownerOrgId;
  }
  if (internal.idempotencyKey) {
    next._idempotency_key = internal.idempotencyKey;
  }
  return next;
}

/**
 * Normalizes a caller-supplied idempotency key and scopes it strictly to the
 * tenant organization ID so Shop A can never collide with or probe Shop B's keys.
 */
export function normalizeTenantIdempotencyKey(
  tenantOrgId: string,
  rawKey?: string | null,
  prefix = "OP"
): { key: string; wasProvided: boolean } {
  const cleanedRaw = typeof rawKey === "string" ? rawKey.trim() : "";
  if (cleanedRaw.length >= 4 && cleanedRaw.length <= 160) {
    const safeClientKey = cleanedRaw.replace(/[^a-zA-Z0-9:_-]/g, "_");
    return {
      key: `${prefix}:${tenantOrgId}:${safeClientKey}`,
      wasProvided: true,
    };
  }
  return {
    key: `${prefix}:${tenantOrgId}:${crypto.randomUUID()}`,
    wasProvided: false,
  };
}

export async function resolveHqOrgId(admin?: AdminClient): Promise<string | null> {
  const db = admin ?? createSupabaseAdminClient();
  const { data } = await db
    .from("organizations")
    .select("id")
    .eq("org_type", "SHOWROOM_HQ")
    .is("deleted_at", null)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  return data?.id ?? null;
}

export async function getTenantScope(
  session: ErpSessionContext,
  admin?: AdminClient
): Promise<TenantScope> {
  const db = admin ?? createSupabaseAdminClient();
  const isGlobalAdmin =
    session.role === "SUPER_ADMIN" || session.role === "SHOWROOM_ADMIN";
  const isHqStaff = isGlobalAdmin || session.role === "DISPATCH_OFFICER";
  const isProvinceScoped = session.role === "PROVINCE_MANAGER";
  const isShopScoped =
    session.role === "SHOPKEEPER" || session.role === "SUB_DEALER";

  const hqOrgId =
    session.organization?.org_type === "SHOWROOM_HQ"
      ? session.organization.id
      : await resolveHqOrgId(db);

  const parentOrgId = session.organization?.parent_org_id ?? null;
  let ownAndChildOrgIds: string[] = [session.orgId];
  let provinceOrgIds: string[] = [];

  if (session.role === "SHOPKEEPER") {
    const { data: subDealers } = await db
      .from("organizations")
      .select("id")
      .eq("org_type", "SUB_DEALER")
      .eq("parent_org_id", session.orgId)
      .is("deleted_at", null);

    ownAndChildOrgIds = Array.from(
      new Set([session.orgId, ...(subDealers ?? []).map((o) => o.id)])
    );
  } else if (isProvinceScoped && session.provinceId !== null) {
    const { data: provOrgs } = await db
      .from("organizations")
      .select("id")
      .eq("province_id", session.provinceId)
      .neq("org_type", "SHOWROOM_HQ")
      .is("deleted_at", null);

    provinceOrgIds = Array.from(
      new Set([session.orgId, ...(provOrgs ?? []).map((o) => o.id)])
    );
    ownAndChildOrgIds = provinceOrgIds;
  }

  const counterpartySet = new Set<string>(ownAndChildOrgIds);
  if (parentOrgId) {
    counterpartySet.add(parentOrgId);
  } else if (isShopScoped && hqOrgId) {
    counterpartySet.add(hqOrgId);
  }

  return {
    isHqStaff,
    isGlobalAdmin,
    isProvinceScoped,
    isShopScoped,
    orgId: session.orgId,
    hqOrgId,
    parentOrgId,
    ownAndChildOrgIds,
    provinceOrgIds,
    settlementCounterpartyOrgIds: Array.from(counterpartySet),
  };
}

/**
 * Computes the strict set of product IDs visible to a shop / tenant:
 *   1. Products owned by any org in targetTenantOrgIds, OR
 *   2. Products held, stocked, dispatched to, received by, or transacted by any org in targetTenantOrgIds.
 *
 * Shop A NEVER sees Shop B's products, Shop B's categories, or HQ products Shop A never purchased.
 */
export async function getTenantVisibleProductIds(
  session: ErpSessionContext,
  opts?: {
    targetOrgId?: string | null;
    admin?: AdminClient;
    productsSnapshot?: ProductRow[];
  }
): Promise<TenantVisibleProductSet> {
  const db = opts?.admin ?? createSupabaseAdminClient();
  const scope = await getTenantScope(session, db);

  const requestedTarget = opts?.targetOrgId?.trim() || null;

  if (scope.isHqStaff && !requestedTarget) {
    return {
      isUnrestricted: true,
      visibleIds: new Set<string>(),
      ownedIds: new Set<string>(),
      scope,
    };
  }

  let effectiveOrgIds = scope.ownAndChildOrgIds;
  if (requestedTarget) {
    if (scope.isHqStaff) {
      const { data: targetOrg } = await db
        .from("organizations")
        .select("id, org_type")
        .eq("id", requestedTarget)
        .is("deleted_at", null)
        .maybeSingle();

      if (
        !targetOrg ||
        targetOrg.org_type === "SHOWROOM_HQ" ||
        targetOrg.org_type === "REGIONAL_WAREHOUSE"
      ) {
        return {
          isUnrestricted: true,
          visibleIds: new Set<string>(),
          ownedIds: new Set<string>(),
          scope,
        };
      }

      if (targetOrg.org_type === "SHOPKEEPER") {
        const { data: childSubs } = await db
          .from("organizations")
          .select("id")
          .eq("org_type", "SUB_DEALER")
          .eq("parent_org_id", targetOrg.id)
          .is("deleted_at", null);
        effectiveOrgIds = Array.from(
          new Set([targetOrg.id, ...(childSubs ?? []).map((c) => c.id)])
        );
      } else {
        effectiveOrgIds = [targetOrg.id];
      }
    } else if (scope.ownAndChildOrgIds.includes(requestedTarget)) {
      effectiveOrgIds =
        requestedTarget === session.orgId
          ? scope.ownAndChildOrgIds
          : [requestedTarget];
    } else {
      return {
        isUnrestricted: false,
        visibleIds: new Set<string>(),
        ownedIds: new Set<string>(),
        scope,
      };
    }
  }

  const orgIdSet = new Set(effectiveOrgIds);
  const ownedIds = new Set<string>();
  const visibleIds = new Set<string>();

  const allProducts =
    opts?.productsSnapshot ??
    ((
      await db
        .from("products")
        .select("*")
        .is("deleted_at", null)
        .order("category", { ascending: true })
        .order("name", { ascending: true })
    ).data ??
      []);

  for (const p of allProducts) {
    const ownerId = getProductOwnerOrgId(p, scope.hqOrgId);
    if (ownerId && orgIdSet.has(ownerId)) {
      ownedIds.add(p.id);
      visibleIds.add(p.id);
    } else if (
      scope.isProvinceScoped &&
      ownerId &&
      scope.hqOrgId &&
      ownerId === scope.hqOrgId
    ) {
      visibleIds.add(p.id);
    }
  }

  const orgJoined = effectiveOrgIds.join(",");

  const [
    { data: snapRows },
    { data: barcodeRows },
    { data: ledgerRows },
    { data: incomingManifests },
    { data: tenantSales },
  ] = await Promise.all([
    db
      .from("shop_inventory_snapshots")
      .select("product_id")
      .in("org_id", effectiveOrgIds),
    db
      .from("barcode_registry")
      .select("product_id")
      .in("current_holder_org_id", effectiveOrgIds),
    db
      .from("inventory_ledger_events")
      .select("product_id")
      .in("org_id", effectiveOrgIds)
      .limit(2000),
    db
      .from("dispatch_manifests")
      .select("id")
      .in("to_org_id", effectiveOrgIds)
      .limit(500),
    db
      .from("sales_transactions")
      .select("id")
      .or(`seller_org_id.in.(${orgJoined}),buyer_org_id.in.(${orgJoined})`)
      .limit(1000),
  ]);

  for (const r of snapRows ?? []) {
    if (r.product_id) visibleIds.add(r.product_id);
  }
  for (const r of barcodeRows ?? []) {
    if (r.product_id) visibleIds.add(r.product_id);
  }
  for (const r of ledgerRows ?? []) {
    if (r.product_id) visibleIds.add(r.product_id);
  }

  const manifestIds = (incomingManifests ?? []).map((m) => m.id);
  const salesIds = (tenantSales ?? []).map((s) => s.id);

  const [{ data: manifestItems }, { data: saleItems }] = await Promise.all([
    manifestIds.length > 0
      ? db
          .from("dispatch_manifest_items")
          .select("product_id")
          .in("manifest_id", manifestIds)
      : Promise.resolve({ data: [] as Array<{ product_id: string }> }),
    salesIds.length > 0
      ? db
          .from("sales_transaction_items")
          .select("product_id")
          .in("transaction_id", salesIds)
      : Promise.resolve({ data: [] as Array<{ product_id: string }> }),
  ]);

  for (const r of manifestItems ?? []) {
    if (r.product_id) visibleIds.add(r.product_id);
  }
  for (const r of saleItems ?? []) {
    if (r.product_id) visibleIds.add(r.product_id);
  }

  return {
    isUnrestricted: false,
    visibleIds,
    ownedIds,
    scope,
  };
}

export async function getTenantCatalogData(
  session: ErpSessionContext,
  opts?: {
    activeOnly?: boolean;
    targetOrgId?: string | null;
    admin?: AdminClient;
  }
): Promise<TenantCatalogData> {
  const db = opts?.admin ?? createSupabaseAdminClient();

  let prodQuery = db
    .from("products")
    .select("*")
    .is("deleted_at", null)
    .order("category", { ascending: true })
    .order("name", { ascending: true });

  if (opts?.activeOnly) {
    prodQuery = prodQuery.eq("is_active", true);
  }

  const { data: rawProducts } = await prodQuery;
  const allProducts = (rawProducts ?? []) as ProductRow[];

  const vis = await getTenantVisibleProductIds(session, {
    targetOrgId: opts?.targetOrgId,
    admin: db,
    productsSnapshot: allProducts,
  });

  const filteredProducts = vis.isUnrestricted
    ? allProducts
    : allProducts.filter((p) => vis.visibleIds.has(p.id));

  const sanitizedProducts = filteredProducts.map(sanitizeProductForClient);
  const visibleIdList = sanitizedProducts.map((p) => p.id);

  let priceTiers: ProductPriceTierRow[] = [];
  if (visibleIdList.length > 0) {
    const { data: tiersData } = await db
      .from("product_price_tiers")
      .select("*")
      .in("product_id", visibleIdList)
      .eq("is_active", true);
    priceTiers = (tiersData ?? []) as ProductPriceTierRow[];
  }

  const ownedProductIds = vis.isUnrestricted
    ? sanitizedProducts.map((p) => p.id)
    : Array.from(vis.ownedIds);

  return {
    products: sanitizedProducts,
    priceTiers,
    ownedProductIds,
    scope: vis.scope,
  };
}

export async function assertProductAccess(
  session: ErpSessionContext,
  productId: string,
  mode: "READ" | "WRITE" | "MINT_OR_STOCK",
  opts?: { targetOrgId?: string | null; admin?: AdminClient }
): Promise<
  | { ok: true; product: ProductRow; ownerOrgId: string | null; scope: TenantScope }
  | { ok: false; error: string }
> {
  const db = opts?.admin ?? createSupabaseAdminClient();
  const scope = await getTenantScope(session, db);

  const { data: product } = await db
    .from("products")
    .select("*")
    .eq("id", productId)
    .is("deleted_at", null)
    .maybeSingle();

  if (!product) {
    return { ok: false, error: "Product SKU not found or archived." };
  }

  const ownerOrgId = getProductOwnerOrgId(product as ProductRow, scope.hqOrgId);

  if (mode === "WRITE") {
    if (scope.isGlobalAdmin) {
      return { ok: true, product: product as ProductRow, ownerOrgId, scope };
    }
    if (session.role === "SHOPKEEPER") {
      if (ownerOrgId !== session.orgId) {
        return {
          ok: false,
          error: "Product SKU not found or you do not own this product.",
        };
      }
      return { ok: true, product: product as ProductRow, ownerOrgId, scope };
    }
    return {
      ok: false,
      error: "Unauthorized: your role cannot modify catalog products.",
    };
  }

  const vis = await getTenantVisibleProductIds(session, {
    targetOrgId: opts?.targetOrgId,
    admin: db,
    productsSnapshot: [product as ProductRow],
  });

  if (vis.isUnrestricted || vis.visibleIds.has(product.id)) {
    return { ok: true, product: product as ProductRow, ownerOrgId, scope };
  }

  return {
    ok: false,
    error: "Product SKU was not found in your shop's catalog.",
  };
}

export async function validateSettlementCounterparty(params: {
  session: ErpSessionContext;
  payerOrg: Pick<
    OrganizationRow,
    "id" | "org_type" | "parent_org_id" | "province_id"
  >;
  receiverOrgId: string | null | undefined;
  admin?: AdminClient;
}): Promise<
  | { ok: true; receiverOrgId: string; hqOrgId: string | null }
  | { ok: false; error: string }
> {
  const db = params.admin ?? createSupabaseAdminClient();
  const { session, payerOrg } = params;
  const hqOrgId = await resolveHqOrgId(db);

  const rawReceiverId = params.receiverOrgId?.trim() || null;

  if (session.role === "SUB_DEALER") {
    if (payerOrg.id !== session.orgId) {
      return {
        ok: false,
        error: "Unauthorized: sub-dealers can only pay for their own organization.",
      };
    }
    const allowedParentId = payerOrg.parent_org_id ?? hqOrgId;
    if (!allowedParentId) {
      return { ok: false, error: "Upstream parent organization was not found." };
    }
    if (rawReceiverId && rawReceiverId !== allowedParentId) {
      return {
        ok: false,
        error: "Sub-dealers can only remit payments to their parent distributor.",
      };
    }
    return { ok: true, receiverOrgId: allowedParentId, hqOrgId };
  }

  if (session.role === "SHOPKEEPER") {
    if (payerOrg.id === session.orgId) {
      const allowedParentId = payerOrg.parent_org_id ?? hqOrgId;
      if (!allowedParentId) {
        return { ok: false, error: "Central Store HQ organization was not found." };
      }
      if (rawReceiverId && rawReceiverId !== allowedParentId) {
        return {
          ok: false,
          error:
            "Unauthorized: shop payments can only be remitted to your upstream Store HQ / hub.",
        };
      }
      return { ok: true, receiverOrgId: allowedParentId, hqOrgId };
    }

    if (
      payerOrg.org_type === "SUB_DEALER" &&
      payerOrg.parent_org_id === session.orgId
    ) {
      if (rawReceiverId && rawReceiverId !== session.orgId) {
        return {
          ok: false,
          error:
            "Unauthorized: collections from linked sub-dealers must be received into your own shop.",
        };
      }
      return { ok: true, receiverOrgId: session.orgId, hqOrgId };
    }

    return {
      ok: false,
      error:
        "Unauthorized: you can only pay for your shop or collect from linked sub-dealers.",
    };
  }

  if (session.role === "PROVINCE_MANAGER") {
    if (
      session.provinceId === null ||
      payerOrg.province_id !== session.provinceId
    ) {
      return {
        ok: false,
        error: "Unauthorized: organization is outside your assigned province.",
      };
    }
  }

  const resolvedReceiverId = rawReceiverId ?? payerOrg.parent_org_id ?? hqOrgId;
  if (!resolvedReceiverId) {
    return {
      ok: false,
      error: "Receiving organization could not be resolved.",
    };
  }
  if (resolvedReceiverId === payerOrg.id) {
    return {
      ok: false,
      error: "Paying and receiving organizations cannot be the same.",
    };
  }

  const { data: receiverOrg } = await db
    .from("organizations")
    .select("id")
    .eq("id", resolvedReceiverId)
    .eq("is_active", true)
    .is("deleted_at", null)
    .maybeSingle();

  if (!receiverOrg) {
    return {
      ok: false,
      error: "Receiving organization not found or inactive.",
    };
  }

  return { ok: true, receiverOrgId: resolvedReceiverId, hqOrgId };
}
