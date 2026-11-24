-- ============================================================================
-- Phase 1 / Migration 003: Row-Level Security (RLS), Claims Helpers & Realtime
-- Showroom A Enterprise ERP (Multi-Tenant, Offline-First, Ledger-Backed)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Fast JWT Custom Claim Extractors (Zero-Join RLS)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.auth_role()
RETURNS public.user_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT NULLIF(auth.jwt() -> 'app_metadata' ->> 'role', '')::public.user_role;
$$;

CREATE OR REPLACE FUNCTION public.auth_org_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT NULLIF(auth.jwt() -> 'app_metadata' ->> 'org_id', '')::UUID;
$$;

CREATE OR REPLACE FUNCTION public.auth_province_id()
RETURNS SMALLINT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT NULLIF(auth.jwt() -> 'app_metadata' ->> 'province_id', '')::SMALLINT;
$$;

CREATE OR REPLACE FUNCTION public.auth_shop_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    NULLIF(auth.jwt() -> 'app_metadata' ->> 'shop_id', '')::UUID,
    NULLIF(auth.jwt() -> 'app_metadata' ->> 'org_id', '')::UUID
  );
$$;

CREATE OR REPLACE FUNCTION public.is_admin_or_showroom()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.auth_role() IN ('SUPER_ADMIN', 'SHOWROOM_ADMIN');
$$;

CREATE OR REPLACE FUNCTION public.is_hq_staff()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.auth_role() IN ('SUPER_ADMIN', 'SHOWROOM_ADMIN', 'DISPATCH_OFFICER');
$$;

CREATE OR REPLACE FUNCTION public.is_org_visible(p_target_org_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN public.is_hq_staff() THEN true
    WHEN p_target_org_id = public.auth_org_id() THEN true
    WHEN public.auth_role() = 'PROVINCE_MANAGER' THEN EXISTS (
      SELECT 1 FROM public.organizations o
      WHERE o.id = p_target_org_id
        AND (o.province_id = public.auth_province_id() OR o.org_type = 'SHOWROOM_HQ')
    )
    WHEN public.auth_role() = 'SHOPKEEPER' THEN EXISTS (
      SELECT 1 FROM public.organizations o
      WHERE o.id = p_target_org_id
        AND (o.parent_org_id = public.auth_org_id() OR o.org_type = 'SHOWROOM_HQ')
    )
    WHEN public.auth_role() = 'SUB_DEALER' THEN EXISTS (
      SELECT 1 FROM public.organizations o
      WHERE o.id = public.auth_org_id()
        AND o.parent_org_id = p_target_org_id
    )
    ELSE false
  END;
$$;

-- ----------------------------------------------------------------------------
-- Enable RLS Across All 15 Domain Tables
-- ----------------------------------------------------------------------------
ALTER TABLE public.provinces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_price_tiers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.barcode_registry ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dispatch_manifests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dispatch_manifest_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_ledger_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_inventory_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales_transaction_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_collections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_settlements_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_financial_snapshots ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- 1. Geographic Tables: provinces & locations
-- ----------------------------------------------------------------------------
CREATE POLICY "provinces_select_authenticated"
  ON public.provinces FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY "provinces_manage_super_admin"
  ON public.provinces FOR ALL
  TO authenticated
  USING (public.auth_role() = 'SUPER_ADMIN')
  WITH CHECK (public.auth_role() = 'SUPER_ADMIN');

CREATE POLICY "locations_select_authenticated"
  ON public.locations FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY "locations_manage_admins"
  ON public.locations FOR ALL
  TO authenticated
  USING (public.is_admin_or_showroom())
  WITH CHECK (public.is_admin_or_showroom());

-- ----------------------------------------------------------------------------
-- 2. Organizations
-- ----------------------------------------------------------------------------
CREATE POLICY "organizations_select_scoped"
  ON public.organizations FOR SELECT
  TO authenticated
  USING (public.is_org_visible(id));

CREATE POLICY "organizations_insert_admin_or_shopkeeper_subdealer"
  ON public.organizations FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_admin_or_showroom()
    OR (
      public.auth_role() = 'SHOPKEEPER'
      AND org_type = 'SUB_DEALER'
      AND parent_org_id = public.auth_org_id()
    )
  );

CREATE POLICY "organizations_update_admin_or_shopkeeper_subdealer"
  ON public.organizations FOR UPDATE
  TO authenticated
  USING (
    public.is_admin_or_showroom()
    OR (
      public.auth_role() = 'SHOPKEEPER'
      AND org_type = 'SUB_DEALER'
      AND parent_org_id = public.auth_org_id()
    )
  )
  WITH CHECK (
    public.is_admin_or_showroom()
    OR (
      public.auth_role() = 'SHOPKEEPER'
      AND org_type = 'SUB_DEALER'
      AND parent_org_id = public.auth_org_id()
    )
  );

CREATE POLICY "organizations_delete_super_admin"
  ON public.organizations FOR DELETE
  TO authenticated
  USING (public.auth_role() = 'SUPER_ADMIN');

-- ----------------------------------------------------------------------------
-- 3. Users & User Roles
-- ----------------------------------------------------------------------------
CREATE POLICY "users_select_scoped"
  ON public.users FOR SELECT
  TO authenticated
  USING (
    id = auth.uid()
    OR public.is_admin_or_showroom()
    OR (primary_org_id IS NOT NULL AND public.is_org_visible(primary_org_id))
  );

CREATE POLICY "users_insert_admin"
  ON public.users FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin_or_showroom());

CREATE POLICY "users_update_self_or_admin"
  ON public.users FOR UPDATE
  TO authenticated
  USING (id = auth.uid() OR public.is_admin_or_showroom())
  WITH CHECK (id = auth.uid() OR public.is_admin_or_showroom());

CREATE POLICY "user_roles_select_scoped"
  ON public.user_roles FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_admin_or_showroom()
    OR public.is_org_visible(org_id)
  );

CREATE POLICY "user_roles_manage_admin_or_shopkeeper_subdealer"
  ON public.user_roles FOR ALL
  TO authenticated
  USING (
    public.is_admin_or_showroom()
    OR (
      public.auth_role() = 'SHOPKEEPER'
      AND role = 'SUB_DEALER'
      AND EXISTS (
        SELECT 1 FROM public.organizations o
        WHERE o.id = org_id AND o.parent_org_id = public.auth_org_id()
      )
    )
  )
  WITH CHECK (
    public.is_admin_or_showroom()
    OR (
      public.auth_role() = 'SHOPKEEPER'
      AND role = 'SUB_DEALER'
      AND EXISTS (
        SELECT 1 FROM public.organizations o
        WHERE o.id = org_id AND o.parent_org_id = public.auth_org_id()
      )
    )
  );

-- ----------------------------------------------------------------------------
-- 4. Product Catalog & Tiered Pricing
-- ----------------------------------------------------------------------------
CREATE POLICY "products_select_authenticated"
  ON public.products FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY "products_manage_admins"
  ON public.products FOR ALL
  TO authenticated
  USING (public.is_admin_or_showroom())
  WITH CHECK (public.is_admin_or_showroom());

CREATE POLICY "price_tiers_select_authenticated"
  ON public.product_price_tiers FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY "price_tiers_manage_admins"
  ON public.product_price_tiers FOR ALL
  TO authenticated
  USING (public.is_admin_or_showroom())
  WITH CHECK (public.is_admin_or_showroom());

-- ----------------------------------------------------------------------------
-- 5. Barcode Registry (Read Scoped; Writes Strictly via SECURITY DEFINER RPCs)
-- ----------------------------------------------------------------------------
CREATE POLICY "barcode_registry_select_scoped"
  ON public.barcode_registry FOR SELECT
  TO authenticated
  USING (
    public.is_hq_staff()
    OR current_holder_org_id = public.auth_org_id()
    OR (
      public.auth_role() = 'PROVINCE_MANAGER'
      AND (
        EXISTS (
          SELECT 1 FROM public.organizations o
          WHERE o.id = current_holder_org_id AND o.province_id = public.auth_province_id()
        )
        OR EXISTS (
          SELECT 1 FROM public.dispatch_manifests dm
          WHERE dm.id = current_manifest_id AND dm.target_province_id = public.auth_province_id()
        )
      )
    )
    OR (
      public.auth_role() = 'SHOPKEEPER'
      AND (
        EXISTS (
          SELECT 1 FROM public.organizations o
          WHERE o.id = current_holder_org_id AND o.parent_org_id = public.auth_org_id()
        )
        OR EXISTS (
          SELECT 1 FROM public.dispatch_manifests dm
          WHERE dm.id = current_manifest_id AND dm.to_org_id = public.auth_org_id()
        )
      )
    )
    OR (
      public.auth_role() = 'SUB_DEALER'
      AND EXISTS (
        SELECT 1 FROM public.dispatch_manifests dm
        WHERE dm.id = current_manifest_id AND dm.to_org_id = public.auth_org_id()
      )
    )
  );

-- ----------------------------------------------------------------------------
-- 6. Dispatch Manifests & Items (Read Scoped; Writes Strictly via RPCs)
-- ----------------------------------------------------------------------------
CREATE POLICY "manifests_select_scoped"
  ON public.dispatch_manifests FOR SELECT
  TO authenticated
  USING (
    public.is_hq_staff()
    OR from_org_id = public.auth_org_id()
    OR to_org_id = public.auth_org_id()
    OR (public.auth_role() = 'PROVINCE_MANAGER' AND target_province_id = public.auth_province_id())
    OR (
      public.auth_role() = 'SHOPKEEPER'
      AND EXISTS (
        SELECT 1 FROM public.organizations o
        WHERE o.id = to_org_id AND o.parent_org_id = public.auth_org_id()
      )
    )
  );

CREATE POLICY "manifest_items_select_scoped"
  ON public.dispatch_manifest_items FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.dispatch_manifests dm
      WHERE dm.id = manifest_id
        AND (
          public.is_hq_staff()
          OR dm.from_org_id = public.auth_org_id()
          OR dm.to_org_id = public.auth_org_id()
          OR (public.auth_role() = 'PROVINCE_MANAGER' AND dm.target_province_id = public.auth_province_id())
        )
    )
  );

-- ----------------------------------------------------------------------------
-- 7. Inventory Ledger & Snapshots (Read Scoped; Writes Strictly via RPCs)
-- ----------------------------------------------------------------------------
CREATE POLICY "inventory_ledger_select_scoped"
  ON public.inventory_ledger_events FOR SELECT
  TO authenticated
  USING (
    public.is_hq_staff()
    OR org_id = public.auth_org_id()
    OR (
      public.auth_role() = 'PROVINCE_MANAGER'
      AND EXISTS (
        SELECT 1 FROM public.organizations o
        WHERE o.id = org_id AND o.province_id = public.auth_province_id()
      )
    )
    OR (
      public.auth_role() = 'SHOPKEEPER'
      AND EXISTS (
        SELECT 1 FROM public.organizations o
        WHERE o.id = org_id AND o.parent_org_id = public.auth_org_id()
      )
    )
  );

CREATE POLICY "inventory_snapshots_select_scoped"
  ON public.shop_inventory_snapshots FOR SELECT
  TO authenticated
  USING (
    public.is_hq_staff()
    OR org_id = public.auth_org_id()
    OR (
      public.auth_role() = 'PROVINCE_MANAGER'
      AND EXISTS (
        SELECT 1 FROM public.organizations o
        WHERE o.id = org_id AND o.province_id = public.auth_province_id()
      )
    )
    OR (
      public.auth_role() = 'SHOPKEEPER'
      AND EXISTS (
        SELECT 1 FROM public.organizations o
        WHERE o.id = org_id AND o.parent_org_id = public.auth_org_id()
      )
    )
  );

-- ----------------------------------------------------------------------------
-- 8. Sales Transactions & Line Items (Read Scoped; Writes Strictly via RPCs)
-- ----------------------------------------------------------------------------
CREATE POLICY "sales_transactions_select_scoped"
  ON public.sales_transactions FOR SELECT
  TO authenticated
  USING (
    public.is_hq_staff()
    OR seller_org_id = public.auth_org_id()
    OR buyer_org_id = public.auth_org_id()
    OR (
      public.auth_role() = 'PROVINCE_MANAGER'
      AND EXISTS (
        SELECT 1 FROM public.organizations o
        WHERE o.id = seller_org_id AND o.province_id = public.auth_province_id()
      )
    )
    OR (
      public.auth_role() = 'SHOPKEEPER'
      AND EXISTS (
        SELECT 1 FROM public.organizations o
        WHERE o.id = seller_org_id AND o.parent_org_id = public.auth_org_id()
      )
    )
  );

CREATE POLICY "sales_items_select_scoped"
  ON public.sales_transaction_items FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.sales_transactions st
      WHERE st.id = transaction_id
        AND (
          public.is_hq_staff()
          OR st.seller_org_id = public.auth_org_id()
          OR st.buyer_org_id = public.auth_org_id()
          OR (
            public.auth_role() = 'PROVINCE_MANAGER'
            AND EXISTS (
              SELECT 1 FROM public.organizations o
              WHERE o.id = st.seller_org_id AND o.province_id = public.auth_province_id()
            )
          )
        )
    )
  );

-- ----------------------------------------------------------------------------
-- 9. Payment Collections, Financial Ledger & Snapshots
-- ----------------------------------------------------------------------------
CREATE POLICY "payment_collections_select_scoped"
  ON public.payment_collections FOR SELECT
  TO authenticated
  USING (
    public.is_hq_staff()
    OR payer_org_id = public.auth_org_id()
    OR receiver_org_id = public.auth_org_id()
    OR (
      public.auth_role() = 'PROVINCE_MANAGER'
      AND EXISTS (
        SELECT 1 FROM public.organizations o
        WHERE o.id = payer_org_id AND o.province_id = public.auth_province_id()
      )
    )
  );

CREATE POLICY "financial_ledger_select_scoped"
  ON public.financial_settlements_ledger FOR SELECT
  TO authenticated
  USING (
    public.is_hq_staff()
    OR shop_org_id = public.auth_org_id()
    OR counterparty_org_id = public.auth_org_id()
    OR (
      public.auth_role() = 'PROVINCE_MANAGER'
      AND EXISTS (
        SELECT 1 FROM public.organizations o
        WHERE o.id = shop_org_id AND o.province_id = public.auth_province_id()
      )
    )
  );

CREATE POLICY "financial_snapshots_select_scoped"
  ON public.shop_financial_snapshots FOR SELECT
  TO authenticated
  USING (
    public.is_hq_staff()
    OR shop_org_id = public.auth_org_id()
    OR counterparty_org_id = public.auth_org_id()
    OR (
      public.auth_role() = 'PROVINCE_MANAGER'
      AND EXISTS (
        SELECT 1 FROM public.organizations o
        WHERE o.id = shop_org_id AND o.province_id = public.auth_province_id()
      )
    )
  );

-- ----------------------------------------------------------------------------
-- Enable Supabase Realtime Subscriptions for Live Telemetry Dashboard
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_table TEXT;
  v_tables TEXT[] := ARRAY[
    'dispatch_manifests',
    'shop_inventory_snapshots',
    'shop_financial_snapshots',
    'sales_transactions',
    'payment_collections'
  ];
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH v_table IN ARRAY v_tables LOOP
      IF NOT EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = v_table
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_table);
      END IF;
    END LOOP;
  END IF;
END $$;
