-- ============================================================================
-- Migration 009 (Consolidated): Strict Multi-Tenancy, Full Idempotency,
-- Shop Portal Finance, Payment Gateways & Hardened Production RPCs
-- Central Store & Retail Network Enterprise ERP
-- Safe to run once (or repeatedly) on top of supabase/full_phase1_schema.sql
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Shop Operating Expenses (shop_expenses)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.shop_expenses (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id           UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  category         TEXT NOT NULL CHECK (
    category IN (
      'RENT',
      'SALARY',
      'UTILITIES',
      'TRANSPORT_FREIGHT',
      'PACKAGING_SUPPLIES',
      'MARKETING',
      'MAINTENANCE',
      'OTHER'
    )
  ),
  amount           NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  payment_method   public.payment_method NOT NULL DEFAULT 'CASH',
  description      TEXT NOT NULL,
  reference_number TEXT,
  idempotency_key  TEXT,
  incurred_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  recorded_by      UUID REFERENCES public.users(id),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.shop_expenses
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

CREATE INDEX IF NOT EXISTS idx_shop_expenses_org_incurred
  ON public.shop_expenses(org_id, incurred_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_shop_expenses_idempotency
  ON public.shop_expenses(idempotency_key)
  WHERE idempotency_key IS NOT NULL;

ALTER TABLE public.shop_expenses ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- 2. Shop Merchant Payment Profiles (shop_payment_profiles)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.shop_payment_profiles (
  org_id                UUID PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  merchant_display_name TEXT,
  esewa_id              TEXT,
  khalti_id             TEXT,
  fonepay_merchant_id   TEXT,
  bank_name             TEXT,
  bank_account_name     TEXT,
  bank_account_number   TEXT,
  bank_branch           TEXT,
  qr_note               TEXT,
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_shop_payment_profiles_updated_at ON public.shop_payment_profiles;
CREATE TRIGGER trg_shop_payment_profiles_updated_at
  BEFORE UPDATE ON public.shop_payment_profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.shop_payment_profiles ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- 3. Payment Gateway Transactions (payment_gateway_transactions)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payment_gateway_transactions (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider            TEXT NOT NULL CHECK (provider IN ('ESEWA', 'KHALTI', 'DYNAMIC_QR')),
  purpose             TEXT NOT NULL CHECK (purpose IN ('POS_SALE', 'SETTLEMENT_COLLECTION')),
  org_id              UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  counterparty_org_id UUID REFERENCES public.organizations(id),
  reference_id        TEXT,
  idempotency_key     TEXT,
  transaction_uuid    TEXT NOT NULL UNIQUE,
  gateway_ref_id      TEXT,
  amount              NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  status              TEXT NOT NULL DEFAULT 'INITIATED' CHECK (
    status IN ('INITIATED', 'COMPLETED', 'FAILED', 'CANCELLED', 'REFUNDED')
  ),
  raw_response        JSONB NOT NULL DEFAULT '{}'::jsonb,
  initiated_by        UUID REFERENCES public.users(id),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.payment_gateway_transactions
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

CREATE INDEX IF NOT EXISTS idx_pg_tx_org_created
  ON public.payment_gateway_transactions(org_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_pg_tx_gateway_ref
  ON public.payment_gateway_transactions(gateway_ref_id)
  WHERE gateway_ref_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_pg_tx_idempotency
  ON public.payment_gateway_transactions(idempotency_key)
  WHERE idempotency_key IS NOT NULL;

DROP TRIGGER IF EXISTS trg_payment_gateway_transactions_updated_at ON public.payment_gateway_transactions;
CREATE TRIGGER trg_payment_gateway_transactions_updated_at
  BEFORE UPDATE ON public.payment_gateway_transactions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.payment_gateway_transactions ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- 4. Multi-Tenant Product Ownership & Global Entity Idempotency Columns
-- ----------------------------------------------------------------------------
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS owner_org_id UUID REFERENCES public.organizations(id),
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

CREATE INDEX IF NOT EXISTS idx_products_owner_org
  ON public.products(owner_org_id)
  WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_products_idempotency
  ON public.products(idempotency_key)
  WHERE idempotency_key IS NOT NULL;

ALTER TABLE public.organizations
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_organizations_idempotency
  ON public.organizations(idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- Backfill products.owner_org_id safely from specifications._owner_org_id or SHOWROOM_HQ
DO $$
DECLARE
  v_hq_org_id UUID;
BEGIN
  SELECT id INTO v_hq_org_id
  FROM public.organizations
  WHERE org_type = 'SHOWROOM_HQ' AND deleted_at IS NULL
  ORDER BY created_at ASC
  LIMIT 1;

  UPDATE public.products p
  SET owner_org_id = COALESCE(
    (
      SELECT o.id
      FROM public.organizations o
      WHERE o.id::text = NULLIF(TRIM(p.specifications ->> '_owner_org_id'), '')
        AND o.deleted_at IS NULL
      LIMIT 1
    ),
    v_hq_org_id
  )
  WHERE p.owner_org_id IS NULL;

  UPDATE public.products p
  SET idempotency_key = NULLIF(TRIM(p.specifications ->> '_idempotency_key'), '')
  WHERE p.idempotency_key IS NULL
    AND NULLIF(TRIM(p.specifications ->> '_idempotency_key'), '') IS NOT NULL;
END $$;

-- ----------------------------------------------------------------------------
-- 5. Strict Tenant Scope & Product Visibility RLS Helper Functions
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_org_managed_tenant(p_target_org_id UUID)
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
        AND o.deleted_at IS NULL
        AND o.province_id = public.auth_province_id()
        AND o.org_type <> 'SHOWROOM_HQ'
    )
    WHEN public.auth_role() = 'SHOPKEEPER' THEN EXISTS (
      SELECT 1 FROM public.organizations o
      WHERE o.id = p_target_org_id
        AND o.deleted_at IS NULL
        AND o.org_type = 'SUB_DEALER'
        AND o.parent_org_id = public.auth_org_id()
    )
    ELSE false
  END;
$$;

CREATE OR REPLACE FUNCTION public.is_product_visible(p_product_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN public.is_hq_staff() THEN true
    WHEN EXISTS (
      SELECT 1 FROM public.products p
      WHERE p.id = p_product_id
        AND p.deleted_at IS NULL
        AND (
          public.is_org_managed_tenant(p.owner_org_id)
          OR (
            public.auth_role() = 'PROVINCE_MANAGER'
            AND EXISTS (
              SELECT 1 FROM public.organizations hq
              WHERE hq.id = p.owner_org_id
                AND hq.org_type = 'SHOWROOM_HQ'
                AND hq.deleted_at IS NULL
            )
          )
        )
    ) THEN true
    WHEN EXISTS (
      SELECT 1 FROM public.shop_inventory_snapshots s
      WHERE s.product_id = p_product_id
        AND public.is_org_managed_tenant(s.org_id)
    ) THEN true
    WHEN EXISTS (
      SELECT 1 FROM public.barcode_registry b
      WHERE b.product_id = p_product_id
        AND public.is_org_managed_tenant(b.current_holder_org_id)
    ) THEN true
    WHEN EXISTS (
      SELECT 1 FROM public.inventory_ledger_events le
      WHERE le.product_id = p_product_id
        AND public.is_org_managed_tenant(le.org_id)
    ) THEN true
    WHEN EXISTS (
      SELECT 1 FROM public.dispatch_manifest_items dmi
      JOIN public.dispatch_manifests dm ON dm.id = dmi.manifest_id
      WHERE dmi.product_id = p_product_id
        AND public.is_org_managed_tenant(dm.to_org_id)
    ) THEN true
    WHEN EXISTS (
      SELECT 1 FROM public.sales_transaction_items sti
      JOIN public.sales_transactions st ON st.id = sti.transaction_id
      WHERE sti.product_id = p_product_id
        AND (
          public.is_org_managed_tenant(st.seller_org_id)
          OR (st.buyer_org_id IS NOT NULL AND public.is_org_managed_tenant(st.buyer_org_id))
        )
    ) THEN true
    ELSE false
  END;
$$;

-- ----------------------------------------------------------------------------
-- 6. Strict Multi-Tenant RLS Policies (Eliminating Cross-Shop Visibility)
-- ----------------------------------------------------------------------------

-- 6a. Products & Price Tiers
DROP POLICY IF EXISTS "products_select_authenticated" ON public.products;
DROP POLICY IF EXISTS "products_select_tenant_scoped" ON public.products;
CREATE POLICY "products_select_tenant_scoped"
  ON public.products FOR SELECT
  TO authenticated
  USING (public.is_product_visible(id));

DROP POLICY IF EXISTS "products_manage_admins" ON public.products;
DROP POLICY IF EXISTS "products_insert_shopkeeper" ON public.products;
DROP POLICY IF EXISTS "products_update_shopkeeper" ON public.products;
CREATE POLICY "products_manage_admins"
  ON public.products FOR ALL
  TO authenticated
  USING (public.is_admin_or_showroom())
  WITH CHECK (public.is_admin_or_showroom());

CREATE POLICY "products_insert_shopkeeper"
  ON public.products FOR INSERT
  TO authenticated
  WITH CHECK (
    public.auth_role() = 'SHOPKEEPER'
    AND owner_org_id = public.auth_org_id()
  );

CREATE POLICY "products_update_shopkeeper"
  ON public.products FOR UPDATE
  TO authenticated
  USING (
    public.auth_role() = 'SHOPKEEPER'
    AND owner_org_id = public.auth_org_id()
  )
  WITH CHECK (
    public.auth_role() = 'SHOPKEEPER'
    AND owner_org_id = public.auth_org_id()
  );

DROP POLICY IF EXISTS "price_tiers_select_authenticated" ON public.product_price_tiers;
DROP POLICY IF EXISTS "price_tiers_select_tenant_scoped" ON public.product_price_tiers;
CREATE POLICY "price_tiers_select_tenant_scoped"
  ON public.product_price_tiers FOR SELECT
  TO authenticated
  USING (public.is_product_visible(product_id));

DROP POLICY IF EXISTS "price_tiers_manage_admins" ON public.product_price_tiers;
DROP POLICY IF EXISTS "price_tiers_manage_shopkeeper_owned" ON public.product_price_tiers;
CREATE POLICY "price_tiers_manage_admins"
  ON public.product_price_tiers FOR ALL
  TO authenticated
  USING (public.is_admin_or_showroom())
  WITH CHECK (public.is_admin_or_showroom());

CREATE POLICY "price_tiers_manage_shopkeeper_owned"
  ON public.product_price_tiers FOR ALL
  TO authenticated
  USING (
    public.auth_role() = 'SHOPKEEPER'
    AND EXISTS (
      SELECT 1 FROM public.products p
      WHERE p.id = product_id
        AND p.owner_org_id = public.auth_org_id()
    )
  )
  WITH CHECK (
    public.auth_role() = 'SHOPKEEPER'
    AND EXISTS (
      SELECT 1 FROM public.products p
      WHERE p.id = product_id
        AND p.owner_org_id = public.auth_org_id()
    )
  );

-- 6b. Users & User Roles (Never expose HQ staff accounts to unrelated shops)
DROP POLICY IF EXISTS "users_select_scoped" ON public.users;
CREATE POLICY "users_select_scoped"
  ON public.users FOR SELECT
  TO authenticated
  USING (
    id = auth.uid()
    OR public.is_admin_or_showroom()
    OR (primary_org_id IS NOT NULL AND public.is_org_managed_tenant(primary_org_id))
  );

DROP POLICY IF EXISTS "user_roles_select_scoped" ON public.user_roles;
CREATE POLICY "user_roles_select_scoped"
  ON public.user_roles FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_admin_or_showroom()
    OR public.is_org_managed_tenant(org_id)
  );

-- 6c. Shop Expenses (Strict Shop A vs Shop B isolation)
DROP POLICY IF EXISTS "shop_expenses_select_scoped" ON public.shop_expenses;
CREATE POLICY "shop_expenses_select_scoped"
  ON public.shop_expenses FOR SELECT
  TO authenticated
  USING (public.is_org_managed_tenant(org_id));

DROP POLICY IF EXISTS "shop_expenses_manage_scoped" ON public.shop_expenses;
CREATE POLICY "shop_expenses_manage_scoped"
  ON public.shop_expenses FOR ALL
  TO authenticated
  USING (public.is_admin_or_showroom() OR public.is_org_managed_tenant(org_id))
  WITH CHECK (public.is_admin_or_showroom() OR public.is_org_managed_tenant(org_id));

-- 6d. Shop Payment Profiles (Only own org, own sub-dealers, or upstream HQ/parent for paying settlements)
DROP POLICY IF EXISTS "shop_payment_profiles_select_scoped" ON public.shop_payment_profiles;
CREATE POLICY "shop_payment_profiles_select_scoped"
  ON public.shop_payment_profiles FOR SELECT
  TO authenticated
  USING (
    public.is_hq_staff()
    OR public.is_org_managed_tenant(org_id)
    OR (
      public.auth_role() IN ('SHOPKEEPER', 'SUB_DEALER')
      AND org_id = (
        SELECT COALESCE(
          cur.parent_org_id,
          (SELECT id FROM public.organizations WHERE org_type = 'SHOWROOM_HQ' AND deleted_at IS NULL LIMIT 1)
        )
        FROM public.organizations cur
        WHERE cur.id = public.auth_org_id()
      )
    )
  );

DROP POLICY IF EXISTS "shop_payment_profiles_manage_scoped" ON public.shop_payment_profiles;
CREATE POLICY "shop_payment_profiles_manage_scoped"
  ON public.shop_payment_profiles FOR ALL
  TO authenticated
  USING (public.is_admin_or_showroom() OR org_id = public.auth_org_id())
  WITH CHECK (public.is_admin_or_showroom() OR org_id = public.auth_org_id());

-- 6e. Payment Gateway Transactions (Strict payer/payee isolation)
DROP POLICY IF EXISTS "pg_transactions_select_scoped" ON public.payment_gateway_transactions;
CREATE POLICY "pg_transactions_select_scoped"
  ON public.payment_gateway_transactions FOR SELECT
  TO authenticated
  USING (
    public.is_org_managed_tenant(org_id)
    OR (counterparty_org_id IS NOT NULL AND counterparty_org_id = public.auth_org_id())
  );

DROP POLICY IF EXISTS "pg_transactions_insert_scoped" ON public.payment_gateway_transactions;
CREATE POLICY "pg_transactions_insert_scoped"
  ON public.payment_gateway_transactions FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_admin_or_showroom()
    OR org_id = public.auth_org_id()
    OR (
      public.auth_role() = 'SHOPKEEPER'
      AND counterparty_org_id = public.auth_org_id()
      AND public.is_org_managed_tenant(org_id)
    )
  );

DROP POLICY IF EXISTS "pg_transactions_update_scoped" ON public.payment_gateway_transactions;
CREATE POLICY "pg_transactions_update_scoped"
  ON public.payment_gateway_transactions FOR UPDATE
  TO authenticated
  USING (public.is_admin_or_showroom() OR org_id = public.auth_org_id())
  WITH CHECK (public.is_admin_or_showroom() OR org_id = public.auth_org_id());

-- ----------------------------------------------------------------------------
-- 7. RPC Fix (a): generate_barcode_batch
-- Strict product visibility + shopkeeper tenant ownership + idempotency scoping.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.generate_barcode_batch(
  p_product_id UUID,
  p_showroom_org_id UUID,
  p_province_code TEXT,
  p_batch_id TEXT,
  p_quantity INTEGER,
  p_unit_valuation NUMERIC(14,2) DEFAULT NULL,
  p_create_master_carton BOOLEAN DEFAULT false,
  p_manufactured_at DATE DEFAULT NULL,
  p_expires_at DATE DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_role public.user_role;
  v_org public.organizations%ROWTYPE;
  v_product public.products%ROWTYPE;
  v_existing_event public.inventory_ledger_events%ROWTYPE;
  v_valuation NUMERIC(14,2);
  v_prov_code TEXT;
  v_batch_clean TEXT;
  v_sku_clean TEXT;
  v_idem_key TEXT;
  v_initial_status public.barcode_status;
  v_carton_id UUID := NULL;
  v_carton_barcode TEXT := NULL;
  v_existing_count INTEGER := 0;
  v_unit_id TEXT;
  v_raw_base TEXT;
  v_hmac CHAR(4);
  v_full_barcode TEXT;
  v_qr_sig TEXT;
  v_qr_payload TEXT;
  v_new_id UUID;
  v_generated_barcodes JSONB := '[]'::jsonb;
  i INTEGER;
BEGIN
  IF auth.uid() IS NOT NULL THEN
    v_role := public.auth_role();
    IF v_role NOT IN ('SUPER_ADMIN', 'SHOWROOM_ADMIN', 'DISPATCH_OFFICER', 'SHOPKEEPER') THEN
      RAISE EXCEPTION 'Unauthorized: only HQ admins, dispatch officers, or active shopkeepers may generate barcodes.'
        USING ERRCODE = '42501';
    END IF;
    IF v_role = 'SHOPKEEPER' AND p_showroom_org_id <> public.auth_org_id() THEN
      RAISE EXCEPTION 'Unauthorized: shopkeepers may only mint barcodes into their own active shop.'
        USING ERRCODE = '42501';
    END IF;
    IF NOT public.is_product_visible(p_product_id) THEN
      RAISE EXCEPTION 'Product % was not found in your catalog.', p_product_id
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'Quantity must be greater than zero.';
  END IF;

  v_idem_key := COALESCE(
    NULLIF(TRIM(p_idempotency_key), ''),
    'INIT:' || p_showroom_org_id::text || ':' || gen_random_uuid()::text
  );

  SELECT * INTO v_existing_event
  FROM public.inventory_ledger_events
  WHERE idempotency_key = v_idem_key;

  IF FOUND THEN
    IF v_existing_event.org_id <> p_showroom_org_id THEN
      RAISE EXCEPTION 'Idempotency key belongs to another organization.'
        USING ERRCODE = '42501';
    END IF;
    RETURN jsonb_build_object(
      'status', 'DUPLICATE_IGNORED',
      'ledger_event_id', v_existing_event.id,
      'product_id', v_existing_event.product_id,
      'total_units', v_existing_event.quantity_delta
    );
  END IF;

  SELECT * INTO v_org
  FROM public.organizations
  WHERE id = p_showroom_org_id AND deleted_at IS NULL AND is_active = true;

  IF NOT FOUND OR v_org.org_type NOT IN ('SHOWROOM_HQ', 'REGIONAL_WAREHOUSE', 'SHOPKEEPER') THEN
    RAISE EXCEPTION 'Target origin organization must be an active Central Store HQ, Regional Hub, or Shopkeeper.';
  END IF;

  v_initial_status := CASE
    WHEN v_org.org_type = 'SHOPKEEPER' THEN 'AT_SHOPKEEPER'::public.barcode_status
    ELSE 'IN_SHOWROOM'::public.barcode_status
  END;

  SELECT * INTO v_product
  FROM public.products
  WHERE id = p_product_id AND deleted_at IS NULL AND is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product % not found or inactive.', p_product_id;
  END IF;

  IF p_unit_valuation IS NOT NULL THEN
    v_valuation := p_unit_valuation;
  ELSE
    SELECT unit_price INTO v_valuation
    FROM public.product_price_tiers
    WHERE product_id = p_product_id AND tier = 'WHOLESALE' AND is_active = true
    LIMIT 1;
    v_valuation := COALESCE(v_valuation, 0.00);
  END IF;

  v_prov_code := UPPER(REGEXP_REPLACE(TRIM(p_province_code), '[^A-Za-z0-9]', '', 'g'));
  v_batch_clean := UPPER(REGEXP_REPLACE(TRIM(p_batch_id), '[^A-Za-z0-9]', '', 'g'));
  v_sku_clean := UPPER(REGEXP_REPLACE(TRIM(v_product.sku_code), '[^A-Za-z0-9]', '', 'g'));

  IF p_create_master_carton THEN
    SELECT COUNT(*) INTO v_existing_count
    FROM public.barcode_registry
    WHERE batch_id = v_batch_clean AND sku_code = v_sku_clean AND barcode_type = 'MASTER_CARTON';

    v_unit_id := 'BOX' || LPAD((v_existing_count + 1)::text, 3, '0');
    v_raw_base := format('SRA-%s-%s-%s-%s', v_prov_code, v_batch_clean, v_sku_clean, v_unit_id);
    v_hmac := public.compute_barcode_hmac(v_raw_base);
    v_carton_barcode := v_raw_base || '-' || v_hmac;
    v_qr_sig := encode(hmac(v_carton_barcode::bytea, 'SRA-QR-V1'::bytea, 'sha256'), 'hex');
    v_qr_payload := jsonb_build_object(
      'v', 1,
      'type', 'MASTER_CARTON',
      'b', v_carton_barcode,
      'sku', v_sku_clean,
      'batch', v_batch_clean,
      'qty', p_quantity,
      'sig', SUBSTRING(v_qr_sig FROM 1 FOR 8)
    )::text;

    INSERT INTO public.barcode_registry (
      barcode_string, qr_signed_payload, barcode_type, tracking_mode, product_id,
      province_code, batch_id, sku_code, unit_or_lot_id, hmac_checksum,
      initial_quantity, remaining_quantity, status, current_holder_org_id,
      manufactured_at, expires_at, created_by
    ) VALUES (
      v_carton_barcode, v_qr_payload, 'MASTER_CARTON', v_product.tracking_mode, p_product_id,
      v_prov_code, v_batch_clean, v_sku_clean, v_unit_id, v_hmac,
      p_quantity, p_quantity, v_initial_status, p_showroom_org_id,
      p_manufactured_at, p_expires_at, auth.uid()
    )
    RETURNING id INTO v_carton_id;
  END IF;

  IF v_product.tracking_mode = 'SERIALIZED' THEN
    SELECT COUNT(*) INTO v_existing_count
    FROM public.barcode_registry
    WHERE batch_id = v_batch_clean AND sku_code = v_sku_clean AND barcode_type = 'UNIT_SERIAL';

    FOR i IN 1..p_quantity LOOP
      v_unit_id := 'U' || LPAD((v_existing_count + i)::text, 4, '0');
      v_raw_base := format('SRA-%s-%s-%s-%s', v_prov_code, v_batch_clean, v_sku_clean, v_unit_id);
      v_hmac := public.compute_barcode_hmac(v_raw_base);
      v_full_barcode := v_raw_base || '-' || v_hmac;
      v_qr_sig := encode(hmac(v_full_barcode::bytea, 'SRA-QR-V1'::bytea, 'sha256'), 'hex');
      v_qr_payload := jsonb_build_object(
        'v', 1,
        'type', 'UNIT_SERIAL',
        'b', v_full_barcode,
        'sku', v_sku_clean,
        'batch', v_batch_clean,
        'qty', 1,
        'sig', SUBSTRING(v_qr_sig FROM 1 FOR 8)
      )::text;

      INSERT INTO public.barcode_registry (
        barcode_string, qr_signed_payload, barcode_type, tracking_mode, product_id,
        parent_pack_barcode_id, province_code, batch_id, sku_code, unit_or_lot_id,
        serial_number, hmac_checksum, initial_quantity, remaining_quantity,
        status, current_holder_org_id, manufactured_at, expires_at, created_by
      ) VALUES (
        v_full_barcode, v_qr_payload, 'UNIT_SERIAL', 'SERIALIZED', p_product_id,
        v_carton_id, v_prov_code, v_batch_clean, v_sku_clean, v_unit_id,
        v_batch_clean || '-' || v_unit_id, v_hmac, 1, 1,
        v_initial_status, p_showroom_org_id, p_manufactured_at, p_expires_at, auth.uid()
      )
      RETURNING id INTO v_new_id;

      v_generated_barcodes := v_generated_barcodes || jsonb_build_array(
        jsonb_build_object('id', v_new_id, 'barcode', v_full_barcode, 'qty', 1)
      );
    END LOOP;
  ELSE
    SELECT COUNT(*) INTO v_existing_count
    FROM public.barcode_registry
    WHERE batch_id = v_batch_clean AND sku_code = v_sku_clean AND barcode_type = 'BATCH_LOT';

    v_unit_id := 'L' || LPAD((v_existing_count + 1)::text, 4, '0');
    v_raw_base := format('SRA-%s-%s-%s-%s', v_prov_code, v_batch_clean, v_sku_clean, v_unit_id);
    v_hmac := public.compute_barcode_hmac(v_raw_base);
    v_full_barcode := v_raw_base || '-' || v_hmac;
    v_qr_sig := encode(hmac(v_full_barcode::bytea, 'SRA-QR-V1'::bytea, 'sha256'), 'hex');
    v_qr_payload := jsonb_build_object(
      'v', 1,
      'type', 'BATCH_LOT',
      'b', v_full_barcode,
      'sku', v_sku_clean,
      'batch', v_batch_clean,
      'qty', p_quantity,
      'sig', SUBSTRING(v_qr_sig FROM 1 FOR 8)
    )::text;

    INSERT INTO public.barcode_registry (
      barcode_string, qr_signed_payload, barcode_type, tracking_mode, product_id,
      parent_pack_barcode_id, province_code, batch_id, sku_code, unit_or_lot_id,
      hmac_checksum, initial_quantity, remaining_quantity, status,
      current_holder_org_id, manufactured_at, expires_at, created_by
    ) VALUES (
      v_full_barcode, v_qr_payload, 'BATCH_LOT', 'BATCH_QUANTITY', p_product_id,
      v_carton_id, v_prov_code, v_batch_clean, v_sku_clean, v_unit_id,
      v_hmac, p_quantity, p_quantity, v_initial_status,
      p_showroom_org_id, p_manufactured_at, p_expires_at, auth.uid()
    )
    RETURNING id INTO v_new_id;

    v_generated_barcodes := jsonb_build_array(
      jsonb_build_object('id', v_new_id, 'barcode', v_full_barcode, 'qty', p_quantity)
    );
  END IF;

  INSERT INTO public.inventory_ledger_events (
    idempotency_key, org_id, product_id, barcode_id, event_type,
    quantity_delta, unit_valuation, reference_type, reference_id,
    performed_by, metadata
  ) VALUES (
    v_idem_key, p_showroom_org_id, p_product_id,
    CASE WHEN v_product.tracking_mode = 'BATCH_QUANTITY' THEN v_new_id ELSE v_carton_id END,
    'INITIAL_STOCK', p_quantity, v_valuation, 'BARCODE_BATCH',
    COALESCE(v_carton_id, v_new_id), auth.uid(),
    jsonb_build_object(
      'batch_id', v_batch_clean,
      'province_code', v_prov_code,
      'initial_status', v_initial_status::text
    )
  );

  RETURN jsonb_build_object(
    'status', 'CREATED',
    'batch_id', v_batch_clean,
    'product_id', p_product_id,
    'tracking_mode', v_product.tracking_mode,
    'initial_status', v_initial_status,
    'total_units', p_quantity,
    'master_carton_id', v_carton_id,
    'master_carton_barcode', v_carton_barcode,
    'barcodes', v_generated_barcodes
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 8. RPC Fix (b): process_offline_sales_batch
-- Fixes:
--   - 13/13 INSERT columns on inventory_ledger_events (resolves Migration 004 bug)
--   - Direct sales at SHOWROOM_HQ / REGIONAL_WAREHOUSE
--   - Zero HQ consignment payable for self-stocked shop items
--   - Strict buyer_org_id validation (blocks Shop A -> Shop B allocation IDOR)
--   - Tenant-scoped idempotency replay protection
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.process_offline_sales_batch(
  p_seller_org_id UUID,
  p_sales JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_role public.user_role;
  v_seller_org public.organizations%ROWTYPE;
  v_sale JSONB;
  v_existing_tx public.sales_transactions%ROWTYPE;
  v_tx_id UUID;
  v_item JSONB;
  v_barcode public.barcode_registry%ROWTYPE;
  v_qty INTEGER;
  v_base_price NUMERIC(14,2);
  v_sold_price NUMERIC(14,2);
  v_disc_unit NUMERIC(14,2);
  v_inv_valuation NUMERIC(14,2);
  v_settlement_cost NUMERIC(14,2);
  v_line_total NUMERIC(14,2);
  v_tx_subtotal NUMERIC(14,2);
  v_tx_settlement_total NUMERIC(14,2);
  v_is_sub_alloc BOOLEAN;
  v_sale_tier public.price_tier;
  v_buyer_org_id UUID;
  v_auto_received BOOLEAN;
  v_open_manifest_item public.dispatch_manifest_items%ROWTYPE;
  v_open_manifest public.dispatch_manifests%ROWTYPE;
  v_pending_cnt INTEGER;
  v_counterparty_id UUID;
  v_payable_counterparty_id UUID;
  v_processed_count INTEGER := 0;
  v_duplicate_count INTEGER := 0;
  v_failed_count INTEGER := 0;
  v_results JSONB := '[]'::jsonb;
  v_idem_key TEXT;
  v_inv_event public.inventory_event_type;
  v_target_barcode_id UUID;
  v_split_unit_id TEXT;
  v_split_raw TEXT;
  v_split_hmac CHAR(4);
  v_split_barcode TEXT;
  v_split_qr TEXT;
  v_split_count INTEGER;
  v_buyer_org public.organizations%ROWTYPE;
BEGIN
  IF auth.uid() IS NOT NULL THEN
    v_role := public.auth_role();
    IF v_role NOT IN ('SUPER_ADMIN', 'SHOWROOM_ADMIN') THEN
      IF v_role NOT IN ('SHOPKEEPER', 'SUB_DEALER') OR p_seller_org_id <> public.auth_org_id() THEN
        RAISE EXCEPTION 'Unauthorized: cannot sync sales for another organization.'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;

  SELECT * INTO v_seller_org
  FROM public.organizations
  WHERE id = p_seller_org_id AND deleted_at IS NULL AND is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Seller organization % not found or inactive.', p_seller_org_id;
  END IF;

  FOR v_sale IN
    SELECT elem
    FROM jsonb_array_elements(p_sales) AS elem
    ORDER BY (elem->>'sold_at_device')::timestamptz ASC
  LOOP
    v_idem_key := TRIM(COALESCE(v_sale->>'idempotency_key', ''));
    IF v_idem_key = '' THEN
      v_failed_count := v_failed_count + 1;
      v_results := v_results || jsonb_build_array(jsonb_build_object(
        'idempotency_key', '',
        'status', 'FAILED',
        'error', 'idempotency_key is required.'
      ));
      CONTINUE;
    END IF;

    SELECT * INTO v_existing_tx
    FROM public.sales_transactions
    WHERE idempotency_key = v_idem_key;

    IF FOUND THEN
      IF v_existing_tx.seller_org_id <> p_seller_org_id THEN
        v_failed_count := v_failed_count + 1;
        v_results := v_results || jsonb_build_array(jsonb_build_object(
          'idempotency_key', v_idem_key,
          'status', 'FAILED',
          'error', 'Conflicting idempotency key.'
        ));
      ELSE
        v_duplicate_count := v_duplicate_count + 1;
        v_results := v_results || jsonb_build_array(jsonb_build_object(
          'idempotency_key', v_idem_key,
          'status', 'DUPLICATE_IGNORED',
          'transaction_id', v_existing_tx.id
        ));
      END IF;
      CONTINUE;
    END IF;

    BEGIN
      v_is_sub_alloc := COALESCE((v_sale->>'is_sub_dealer_allocation')::boolean, false);
      v_sale_tier := (v_sale->>'sale_tier')::public.price_tier;
      v_buyer_org_id := NULLIF(v_sale->>'buyer_org_id', '')::UUID;
      v_tx_subtotal := 0.00;
      v_tx_settlement_total := 0.00;
      v_payable_counterparty_id := NULL;

      IF v_is_sub_alloc OR v_buyer_org_id IS NOT NULL THEN
        IF v_buyer_org_id IS NULL THEN
          RAISE EXCEPTION 'Target Sub-Dealer organization is required for sub-dealer allocation.';
        END IF;
        IF v_buyer_org_id = p_seller_org_id THEN
          RAISE EXCEPTION 'Seller and Sub-Dealer buyer organization cannot be the same.';
        END IF;
        IF v_seller_org.org_type = 'SUB_DEALER' THEN
          RAISE EXCEPTION 'Sub-dealers cannot allocate stock to another organization.'
            USING ERRCODE = '42501';
        END IF;

        SELECT * INTO v_buyer_org
        FROM public.organizations
        WHERE id = v_buyer_org_id AND deleted_at IS NULL AND is_active = true;

        IF NOT FOUND THEN
          RAISE EXCEPTION 'Target Sub-Dealer organization not found or inactive.';
        END IF;

        IF v_seller_org.org_type = 'SHOPKEEPER'
           AND (v_buyer_org.org_type <> 'SUB_DEALER' OR v_buyer_org.parent_org_id <> p_seller_org_id) THEN
          RAISE EXCEPTION 'Shopkeepers can only allocate stock to their own linked Sub-Dealers.'
            USING ERRCODE = '42501';
        END IF;
      END IF;

      INSERT INTO public.sales_transactions (
        idempotency_key, invoice_number, seller_org_id, buyer_org_id,
        buyer_name, buyer_phone, buyer_pan_vat, sale_tier,
        is_sub_dealer_allocation, subtotal_amount, discount_amount,
        tax_amount, total_amount, showroom_settlement_total,
        payment_method, amount_paid_at_pos, sold_by, sold_at_device,
        synced_at_server, device_id, offline_batch_id, notes
      ) VALUES (
        v_idem_key,
        COALESCE(NULLIF(v_sale->>'invoice_number', ''), 'POS-' || UPPER(SUBSTRING(gen_random_uuid()::text FROM 1 FOR 8))),
        p_seller_org_id,
        v_buyer_org_id,
        v_sale->>'buyer_name',
        v_sale->>'buyer_phone',
        v_sale->>'buyer_pan_vat',
        v_sale_tier,
        v_is_sub_alloc,
        0.00,
        COALESCE((v_sale->>'discount_amount')::numeric(14,2), 0.00),
        COALESCE((v_sale->>'tax_amount')::numeric(14,2), 0.00),
        0.00,
        0.00,
        COALESCE((v_sale->>'payment_method')::public.payment_method, 'CASH'),
        COALESCE((v_sale->>'amount_paid_at_pos')::numeric(14,2), 0.00),
        auth.uid(),
        (v_sale->>'sold_at_device')::timestamptz,
        now(),
        v_sale->>'device_id',
        v_sale->>'offline_batch_id',
        v_sale->>'notes'
      )
      RETURNING id INTO v_tx_id;

      FOR v_item IN SELECT * FROM jsonb_array_elements(v_sale->'items') LOOP
        v_qty := COALESCE((v_item->>'quantity')::integer, 1);
        v_auto_received := false;
        v_settlement_cost := NULL;
        v_counterparty_id := p_seller_org_id;

        SELECT * INTO v_barcode
        FROM public.barcode_registry
        WHERE barcode_string = TRIM(v_item->>'barcode')
        FOR UPDATE;

        IF NOT FOUND THEN
          RAISE EXCEPTION 'Barcode % was not found in seller inventory.', v_item->>'barcode';
        END IF;

        IF v_barcode.barcode_type = 'MASTER_CARTON' THEN
          RAISE EXCEPTION 'Cannot sell Master Carton % directly at POS; scan unit or lot barcodes inside.', v_barcode.barcode_string;
        END IF;

        IF v_barcode.status = 'IN_TRANSIT' AND v_barcode.current_holder_org_id = p_seller_org_id THEN
          SELECT dmi.* INTO v_open_manifest_item
          FROM public.dispatch_manifest_items dmi
          JOIN public.dispatch_manifests dm ON dm.id = dmi.manifest_id
          WHERE dmi.barcode_id = v_barcode.id
            AND dm.to_org_id = p_seller_org_id
            AND dmi.status = 'DISPATCHED'
          ORDER BY dm.created_at DESC
          LIMIT 1
          FOR UPDATE OF dmi;

          IF FOUND THEN
            SELECT * INTO v_open_manifest FROM public.dispatch_manifests WHERE id = v_open_manifest_item.manifest_id FOR UPDATE;

            UPDATE public.barcode_registry
            SET status = CASE WHEN v_seller_org.org_type = 'SUB_DEALER' THEN 'AT_SUB_DEALER'::public.barcode_status ELSE 'AT_SHOPKEEPER'::public.barcode_status END
            WHERE id = v_barcode.id;

            UPDATE public.dispatch_manifest_items
            SET received_qty = dispatched_qty,
                status = 'AUTO_RECEIVED_ON_SALE',
                received_scan_at = (v_sale->>'sold_at_device')::timestamptz
            WHERE id = v_open_manifest_item.id;

            INSERT INTO public.inventory_ledger_events (
              idempotency_key, org_id, counterparty_org_id, product_id, barcode_id,
              event_type, quantity_delta, unit_valuation, reference_type, reference_id,
              device_timestamp, performed_by, metadata
            ) VALUES (
              v_idem_key || '-AUTOREC-' || v_barcode.id::text,
              p_seller_org_id, v_open_manifest.from_org_id, v_barcode.product_id, v_barcode.id,
              'AUTO_RECEIVE_ON_SALE', v_open_manifest_item.dispatched_qty, v_open_manifest_item.unit_price,
              'DISPATCH_MANIFEST', v_open_manifest.id,
              (v_sale->>'sold_at_device')::timestamptz, auth.uid(),
              jsonb_build_object('manifest_number', v_open_manifest.manifest_number)
            );

            SELECT COUNT(*) INTO v_pending_cnt
            FROM public.dispatch_manifest_items
            WHERE manifest_id = v_open_manifest.id AND status = 'DISPATCHED';

            UPDATE public.dispatch_manifests
            SET total_received_value = total_received_value + (v_open_manifest_item.dispatched_qty * v_open_manifest_item.unit_price),
                status = CASE WHEN v_pending_cnt = 0 THEN 'RECEIVED'::public.manifest_status ELSE 'PARTIALLY_RECEIVED'::public.manifest_status END,
                received_at = CASE WHEN v_pending_cnt = 0 THEN now() ELSE received_at END
            WHERE id = v_open_manifest.id;

            v_auto_received := true;
            SELECT * INTO v_barcode FROM public.barcode_registry WHERE id = v_barcode.id;
          END IF;
        END IF;

        IF v_barcode.current_holder_org_id <> p_seller_org_id THEN
          RAISE EXCEPTION 'Barcode % was not found in seller inventory.', v_barcode.barcode_string;
        END IF;

        IF NOT (
          v_barcode.status IN ('AT_SHOPKEEPER', 'AT_SUB_DEALER')
          OR (
            v_seller_org.org_type IN ('SHOWROOM_HQ', 'REGIONAL_WAREHOUSE')
            AND v_barcode.status = 'IN_SHOWROOM'
          )
        ) THEN
          RAISE EXCEPTION 'Barcode % is not sellable (status: %).', v_barcode.barcode_string, v_barcode.status;
        END IF;

        IF v_barcode.remaining_quantity < v_qty THEN
          RAISE EXCEPTION 'Insufficient quantity on barcode % (remaining: %, sold: %).',
            v_barcode.barcode_string, v_barcode.remaining_quantity, v_qty;
        END IF;

        SELECT unit_price INTO v_base_price
        FROM public.product_price_tiers
        WHERE product_id = v_barcode.product_id AND tier = v_sale_tier AND is_active = true
        LIMIT 1;
        v_base_price := COALESCE(v_base_price, 0.00);

        v_sold_price := COALESCE((v_item->>'sold_unit_price')::numeric(14,2), v_base_price);
        v_disc_unit := COALESCE((v_item->>'discount_per_unit')::numeric(14,2), 0.00);
        v_line_total := GREATEST(0.00, (v_sold_price - v_disc_unit) * v_qty);

        SELECT dmi.unit_price, dm.from_org_id
        INTO v_settlement_cost, v_counterparty_id
        FROM public.dispatch_manifest_items dmi
        JOIN public.dispatch_manifests dm ON dm.id = dmi.manifest_id
        WHERE dmi.barcode_id = v_barcode.id AND dm.to_org_id = p_seller_org_id
        ORDER BY dmi.created_at DESC
        LIMIT 1;

        IF v_settlement_cost IS NULL AND v_seller_org.org_type = 'SUB_DEALER' THEN
          SELECT sti.sold_unit_price, st.seller_org_id
          INTO v_settlement_cost, v_counterparty_id
          FROM public.sales_transaction_items sti
          JOIN public.sales_transactions st ON st.id = sti.transaction_id
          WHERE sti.barcode_id = v_barcode.id
            AND st.buyer_org_id = p_seller_org_id
            AND st.is_sub_dealer_allocation = true
          ORDER BY sti.created_at DESC
          LIMIT 1;
        END IF;

        IF v_settlement_cost IS NULL THEN
          SELECT unit_price INTO v_inv_valuation
          FROM public.product_price_tiers
          WHERE product_id = v_barcode.product_id AND tier = 'WHOLESALE' AND is_active = true
          LIMIT 1;
          v_inv_valuation := COALESCE(v_inv_valuation, v_sold_price);
          v_settlement_cost := 0.00;
          v_counterparty_id := p_seller_org_id;
        ELSE
          v_inv_valuation := v_settlement_cost;
        END IF;

        IF v_is_sub_alloc AND v_buyer_org_id IS NOT NULL AND v_barcode.tracking_mode = 'BATCH_QUANTITY' AND v_qty < v_barcode.remaining_quantity THEN
          UPDATE public.barcode_registry
          SET remaining_quantity = remaining_quantity - v_qty
          WHERE id = v_barcode.id;

          SELECT COUNT(*) INTO v_split_count
          FROM public.barcode_registry
          WHERE batch_id = v_barcode.batch_id
            AND sku_code = v_barcode.sku_code
            AND unit_or_lot_id LIKE (v_barcode.unit_or_lot_id || 'A%');

          v_split_unit_id := v_barcode.unit_or_lot_id || 'A' || (v_split_count + 1)::text;
          v_split_raw := format('SRA-%s-%s-%s-%s', v_barcode.province_code, v_barcode.batch_id, v_barcode.sku_code, v_split_unit_id);
          v_split_hmac := public.compute_barcode_hmac(v_split_raw);
          v_split_barcode := v_split_raw || '-' || v_split_hmac;
          v_split_qr := jsonb_build_object(
            'v', 1, 'type', 'BATCH_LOT', 'b', v_split_barcode,
            'sku', v_barcode.sku_code, 'batch', v_barcode.batch_id,
            'qty', v_qty, 'allocated_from', v_barcode.barcode_string
          )::text;

          INSERT INTO public.barcode_registry (
            barcode_string, qr_signed_payload, barcode_type, tracking_mode, product_id,
            province_code, batch_id, sku_code, unit_or_lot_id, hmac_checksum,
            initial_quantity, remaining_quantity, status, current_holder_org_id,
            manufactured_at, expires_at, created_by
          ) VALUES (
            v_split_barcode, v_split_qr, 'BATCH_LOT', 'BATCH_QUANTITY', v_barcode.product_id,
            v_barcode.province_code, v_barcode.batch_id, v_barcode.sku_code,
            v_split_unit_id, v_split_hmac, v_qty, v_qty,
            'AT_SUB_DEALER', v_buyer_org_id,
            v_barcode.manufactured_at, v_barcode.expires_at, auth.uid()
          )
          RETURNING id INTO v_target_barcode_id;
        ELSE
          v_target_barcode_id := v_barcode.id;
          UPDATE public.barcode_registry
          SET remaining_quantity = CASE
                WHEN (remaining_quantity - v_qty) = 0 AND v_is_sub_alloc AND v_buyer_org_id IS NOT NULL
                  THEN v_qty
                ELSE remaining_quantity - v_qty
              END,
              status = CASE
                WHEN (remaining_quantity - v_qty) = 0 AND v_is_sub_alloc AND v_buyer_org_id IS NOT NULL
                  THEN 'AT_SUB_DEALER'::public.barcode_status
                WHEN (remaining_quantity - v_qty) = 0
                  THEN 'SOLD'::public.barcode_status
                ELSE status
              END,
              current_holder_org_id = CASE
                WHEN (remaining_quantity - v_qty) = 0 AND v_is_sub_alloc AND v_buyer_org_id IS NOT NULL
                  THEN v_buyer_org_id
                ELSE current_holder_org_id
              END
          WHERE id = v_barcode.id;
        END IF;

        INSERT INTO public.sales_transaction_items (
          transaction_id, barcode_id, product_id, quantity,
          base_tier_price, sold_unit_price, discount_per_unit,
          line_total, showroom_settlement_unit_cost, auto_received_on_sale
        ) VALUES (
          v_tx_id, v_target_barcode_id, v_barcode.product_id, v_qty,
          v_base_price, v_sold_price, v_disc_unit,
          v_line_total, v_settlement_cost, v_auto_received
        );

        v_inv_event := CASE
          WHEN v_is_sub_alloc THEN 'SUB_ALLOCATION'::public.inventory_event_type
          WHEN v_sale_tier = 'WHOLESALE' THEN 'SALE_WHOLESALE'::public.inventory_event_type
          ELSE 'SALE_RETAIL'::public.inventory_event_type
        END;

        INSERT INTO public.inventory_ledger_events (
          idempotency_key, org_id, counterparty_org_id, product_id, barcode_id,
          event_type, quantity_delta, unit_valuation, reference_type, reference_id,
          device_timestamp, performed_by, metadata
        ) VALUES (
          v_idem_key || '-INV-' || v_target_barcode_id::text,
          p_seller_org_id, v_buyer_org_id, v_barcode.product_id, v_target_barcode_id,
          v_inv_event, -v_qty, v_inv_valuation,
          'SALE_TRANSACTION', v_tx_id,
          (v_sale->>'sold_at_device')::timestamptz, auth.uid(),
          jsonb_build_object('sale_tier', v_sale_tier, 'auto_received', v_auto_received)
        );

        IF v_is_sub_alloc AND v_buyer_org_id IS NOT NULL THEN
          INSERT INTO public.inventory_ledger_events (
            idempotency_key, org_id, counterparty_org_id, product_id, barcode_id,
            event_type, quantity_delta, unit_valuation, reference_type, reference_id,
            device_timestamp, performed_by, metadata
          ) VALUES (
            v_idem_key || '-SUBIN-' || v_target_barcode_id::text,
            v_buyer_org_id, p_seller_org_id, v_barcode.product_id, v_target_barcode_id,
            'SUB_RECEIVE_IN', v_qty, v_sold_price,
            'SALE_TRANSACTION', v_tx_id,
            (v_sale->>'sold_at_device')::timestamptz, auth.uid(),
            jsonb_build_object('allocated_from', p_seller_org_id)
          );
        END IF;

        v_tx_subtotal := v_tx_subtotal + v_line_total;
        IF v_counterparty_id <> p_seller_org_id AND v_settlement_cost > 0 THEN
          v_tx_settlement_total := v_tx_settlement_total + (v_qty * v_settlement_cost);
          v_payable_counterparty_id := COALESCE(v_payable_counterparty_id, v_counterparty_id);
        END IF;
      END LOOP;

      UPDATE public.sales_transactions
      SET subtotal_amount = v_tx_subtotal,
          total_amount = GREATEST(0.00, v_tx_subtotal - discount_amount + tax_amount),
          showroom_settlement_total = v_tx_settlement_total
      WHERE id = v_tx_id;

      IF v_payable_counterparty_id IS NOT NULL
         AND v_payable_counterparty_id <> p_seller_org_id
         AND v_tx_settlement_total > 0 THEN
        INSERT INTO public.financial_settlements_ledger (
          idempotency_key, shop_org_id, counterparty_org_id, entry_type,
          realized_sold_value_delta, unsold_inventory_value_delta, payable_debit_delta,
          reference_type, reference_id, description, recorded_by, occurred_at
        ) VALUES (
          v_idem_key || '-FIN-SALE',
          p_seller_org_id, v_payable_counterparty_id,
          CASE WHEN v_is_sub_alloc THEN 'SUB_ALLOCATION_DEBIT'::public.financial_entry_type ELSE 'CONSIGNMENT_SALE_DEBIT'::public.financial_entry_type END,
          v_tx_settlement_total,
          -v_tx_settlement_total,
          CASE WHEN v_seller_org.settlement_mode = 'CREDIT_WHOLESALE' THEN 0.00 ELSE v_tx_settlement_total END,
          'SALE_TRANSACTION', v_tx_id,
          format('POS %s sale realization (%s)', v_sale_tier, COALESCE(v_sale->>'invoice_number', v_tx_id::text)),
          auth.uid(),
          (v_sale->>'sold_at_device')::timestamptz
        );
      END IF;

      IF v_is_sub_alloc AND v_buyer_org_id IS NOT NULL AND v_tx_subtotal > 0 THEN
        INSERT INTO public.financial_settlements_ledger (
          idempotency_key, shop_org_id, counterparty_org_id, entry_type,
          dispatched_value_delta, unsold_inventory_value_delta, payable_debit_delta,
          reference_type, reference_id, description, recorded_by, occurred_at
        ) VALUES (
          v_idem_key || '-FIN-SUB',
          v_buyer_org_id, p_seller_org_id, 'SUB_ALLOCATION_DEBIT',
          v_tx_subtotal, v_tx_subtotal,
          CASE WHEN v_buyer_org.settlement_mode = 'CREDIT_WHOLESALE' THEN v_tx_subtotal ELSE 0.00 END,
          'SALE_TRANSACTION', v_tx_id,
          format('Stock allocated from parent shopkeeper (%s)', v_seller_org.name),
          auth.uid(),
          (v_sale->>'sold_at_device')::timestamptz
        );
      END IF;

      v_processed_count := v_processed_count + 1;
      v_results := v_results || jsonb_build_array(jsonb_build_object(
        'idempotency_key', v_idem_key,
        'status', 'PROCESSED',
        'transaction_id', v_tx_id,
        'total_amount', GREATEST(0.00, v_tx_subtotal - COALESCE((v_sale->>'discount_amount')::numeric(14,2), 0.00) + COALESCE((v_sale->>'tax_amount')::numeric(14,2), 0.00)),
        'showroom_settlement_total', v_tx_settlement_total
      ));
    EXCEPTION WHEN OTHERS THEN
      v_failed_count := v_failed_count + 1;
      v_results := v_results || jsonb_build_array(jsonb_build_object(
        'idempotency_key', v_idem_key,
        'status', 'FAILED',
        'error', SQLERRM
      ));
    END;
  END LOOP;

  RETURN jsonb_build_object(
    'processed_count', v_processed_count,
    'duplicate_count', v_duplicate_count,
    'failed_count', v_failed_count,
    'results', v_results
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 9. RPC Fix (c): record_payment_collection & verify_payment_collection
-- Enforces strict counterparty authorization (Shop A cannot inject payments
-- targeting Shop B) and full idempotent verification.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_payment_collection(
  p_idempotency_key TEXT,
  p_payer_org_id UUID,
  p_receiver_org_id UUID,
  p_amount NUMERIC(14,2),
  p_payment_method public.payment_method,
  p_reference_number TEXT DEFAULT NULL,
  p_bank_name TEXT DEFAULT NULL,
  p_cheque_date DATE DEFAULT NULL,
  p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_role public.user_role;
  v_existing public.payment_collections%ROWTYPE;
  v_payer_org public.organizations%ROWTYPE;
  v_hq_org_id UUID;
  v_expected_receiver_id UUID;
  v_collection_id UUID;
  v_collection_no TEXT;
BEGIN
  IF p_idempotency_key IS NULL OR TRIM(p_idempotency_key) = '' THEN
    RAISE EXCEPTION 'idempotency_key is required.';
  END IF;

  SELECT * INTO v_payer_org
  FROM public.organizations
  WHERE id = p_payer_org_id AND deleted_at IS NULL AND is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payer organization % not found or inactive.', p_payer_org_id;
  END IF;

  IF p_payer_org_id = p_receiver_org_id THEN
    RAISE EXCEPTION 'Payer and receiver organizations cannot be the same.';
  END IF;

  SELECT id INTO v_hq_org_id
  FROM public.organizations
  WHERE org_type = 'SHOWROOM_HQ' AND deleted_at IS NULL
  ORDER BY created_at ASC
  LIMIT 1;

  IF auth.uid() IS NOT NULL THEN
    v_role := public.auth_role();
    IF v_role = 'SUB_DEALER' THEN
      v_expected_receiver_id := COALESCE(v_payer_org.parent_org_id, v_hq_org_id);
      IF p_payer_org_id <> public.auth_org_id() OR p_receiver_org_id <> v_expected_receiver_id THEN
        RAISE EXCEPTION 'Unauthorized: sub-dealers can only remit payments to their parent distributor.'
          USING ERRCODE = '42501';
      END IF;
    ELSIF v_role = 'SHOPKEEPER' THEN
      IF p_payer_org_id = public.auth_org_id() THEN
        v_expected_receiver_id := COALESCE(v_payer_org.parent_org_id, v_hq_org_id);
        IF p_receiver_org_id <> v_expected_receiver_id THEN
          RAISE EXCEPTION 'Unauthorized: shops may only remit payments to their upstream Store HQ / parent hub.'
            USING ERRCODE = '42501';
        END IF;
      ELSIF v_payer_org.org_type = 'SUB_DEALER'
            AND v_payer_org.parent_org_id = public.auth_org_id()
            AND p_receiver_org_id = public.auth_org_id() THEN
        -- Permitted: collecting from linked sub-dealer into own shop
        NULL;
      ELSE
        RAISE EXCEPTION 'Unauthorized: cannot record payment for unrelated organizations.'
          USING ERRCODE = '42501';
      END IF;
    ELSIF v_role = 'PROVINCE_MANAGER' THEN
      IF v_payer_org.province_id <> public.auth_province_id() THEN
        RAISE EXCEPTION 'Unauthorized: payer organization is outside your assigned province.'
          USING ERRCODE = '42501';
      END IF;
    ELSIF v_role NOT IN ('SUPER_ADMIN', 'SHOWROOM_ADMIN') THEN
      RAISE EXCEPTION 'Unauthorized role for recording payment collections.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  SELECT * INTO v_existing
  FROM public.payment_collections
  WHERE idempotency_key = p_idempotency_key;

  IF FOUND THEN
    IF v_existing.payer_org_id <> p_payer_org_id OR v_existing.receiver_org_id <> p_receiver_org_id THEN
      RAISE EXCEPTION 'Conflicting idempotency key.'
        USING ERRCODE = '42501';
    END IF;
    RETURN jsonb_build_object(
      'status', 'DUPLICATE_IGNORED',
      'collection_id', v_existing.id,
      'collection_number', v_existing.collection_number,
      'verification_status', v_existing.status
    );
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Payment amount must be greater than zero.';
  END IF;

  v_collection_no := 'PAY-' || to_char(now(), 'YYYYMMDD') || '-' || UPPER(SUBSTRING(gen_random_uuid()::text FROM 1 FOR 6));

  INSERT INTO public.payment_collections (
    idempotency_key, collection_number, payer_org_id, receiver_org_id,
    amount, payment_method, reference_number, bank_name, cheque_date,
    status, collected_by, collected_at, notes
  ) VALUES (
    p_idempotency_key, v_collection_no, p_payer_org_id, p_receiver_org_id,
    p_amount, p_payment_method, p_reference_number, p_bank_name, p_cheque_date,
    'PENDING_VERIFICATION', auth.uid(), now(), p_notes
  )
  RETURNING id INTO v_collection_id;

  INSERT INTO public.shop_financial_snapshots (
    shop_org_id, counterparty_org_id, pending_verification_amount
  ) VALUES (
    p_payer_org_id, p_receiver_org_id, p_amount
  )
  ON CONFLICT (shop_org_id, counterparty_org_id) DO UPDATE
  SET pending_verification_amount = public.shop_financial_snapshots.pending_verification_amount + EXCLUDED.pending_verification_amount,
      last_updated_at = now();

  RETURN jsonb_build_object(
    'status', 'RECORDED',
    'collection_id', v_collection_id,
    'collection_number', v_collection_no,
    'verification_status', 'PENDING_VERIFICATION'
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.verify_payment_collection(
  p_collection_id UUID,
  p_decision public.payment_verification_status,
  p_rejection_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_role public.user_role;
  v_payment public.payment_collections%ROWTYPE;
BEGIN
  SELECT * INTO v_payment
  FROM public.payment_collections
  WHERE id = p_collection_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment collection % not found.', p_collection_id;
  END IF;

  IF auth.uid() IS NOT NULL THEN
    v_role := public.auth_role();
    IF v_role NOT IN ('SUPER_ADMIN', 'SHOWROOM_ADMIN') THEN
      IF NOT (v_role = 'SHOPKEEPER' AND v_payment.receiver_org_id = public.auth_org_id()) THEN
        RAISE EXCEPTION 'Unauthorized: only HQ accounts admins or receiving shopkeepers can verify collections.'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;

  IF p_decision NOT IN ('VERIFIED', 'REJECTED', 'BOUNCED') THEN
    RAISE EXCEPTION 'Decision must be VERIFIED, REJECTED, or BOUNCED.';
  END IF;

  IF v_payment.status = p_decision THEN
    RETURN jsonb_build_object(
      'status', 'DUPLICATE_IGNORED',
      'collection_id', v_payment.id,
      'collection_number', v_payment.collection_number,
      'verification_status', v_payment.status,
      'amount', v_payment.amount
    );
  END IF;

  IF v_payment.status <> 'PENDING_VERIFICATION' THEN
    RAISE EXCEPTION 'Payment % has already been processed (status: %).', v_payment.collection_number, v_payment.status;
  END IF;

  UPDATE public.payment_collections
  SET status = p_decision,
      verified_by = auth.uid(),
      verified_at = now(),
      rejection_reason = CASE WHEN p_decision <> 'VERIFIED' THEN p_rejection_reason ELSE NULL END
  WHERE id = p_collection_id;

  UPDATE public.shop_financial_snapshots
  SET pending_verification_amount = GREATEST(0.00, pending_verification_amount - v_payment.amount),
      last_updated_at = now()
  WHERE shop_org_id = v_payment.payer_org_id
    AND counterparty_org_id = v_payment.receiver_org_id;

  IF p_decision = 'VERIFIED' THEN
    INSERT INTO public.financial_settlements_ledger (
      idempotency_key, shop_org_id, counterparty_org_id, entry_type,
      payment_method_used, collected_credit_delta, reference_type,
      reference_id, description, recorded_by
    ) VALUES (
      'PAY-VER-' || v_payment.id::text,
      v_payment.payer_org_id,
      v_payment.receiver_org_id,
      'PAYMENT_RECEIVED_CREDIT',
      v_payment.payment_method,
      v_payment.amount,
      'PAYMENT_COLLECTION',
      v_payment.id,
      format('Verified %s payment (%s)', v_payment.payment_method, v_payment.collection_number),
      auth.uid()
    )
    ON CONFLICT (idempotency_key) DO NOTHING;
  END IF;

  RETURN jsonb_build_object(
    'collection_id', v_payment.id,
    'collection_number', v_payment.collection_number,
    'status', p_decision,
    'amount', v_payment.amount
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 10. RPC Fix (d): process_inventory_return
-- Non-'IN_TRANSIT' HQ RECEIVE_IN metadata + self-stocked zero-credit + tenant check.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.process_inventory_return(
  p_idempotency_key TEXT,
  p_barcode TEXT,
  p_return_type TEXT,
  p_quantity INTEGER DEFAULT 1,
  p_is_defective BOOLEAN DEFAULT false,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_role public.user_role;
  v_barcode public.barcode_registry%ROWTYPE;
  v_shop_org public.organizations%ROWTYPE;
  v_hq_org public.organizations%ROWTYPE;
  v_counterparty_id UUID;
  v_unit_cost NUMERIC(14,2);
  v_total_credit NUMERIC(14,2);
  v_clean_code TEXT;
  v_qty INTEGER;
  v_existing public.inventory_ledger_events%ROWTYPE;
BEGIN
  IF auth.uid() IS NOT NULL THEN
    v_role := public.auth_role();
    IF v_role NOT IN ('SUPER_ADMIN', 'SHOWROOM_ADMIN', 'DISPATCH_OFFICER', 'PROVINCE_MANAGER', 'SHOPKEEPER') THEN
      RAISE EXCEPTION 'Unauthorized role for processing returns or damage quarantine.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF p_idempotency_key IS NULL OR TRIM(p_idempotency_key) = '' THEN
    RAISE EXCEPTION 'idempotency_key is required.';
  END IF;

  v_clean_code := UPPER(TRIM(p_barcode));
  v_qty := GREATEST(1, COALESCE(p_quantity, 1));

  SELECT * INTO v_barcode
  FROM public.barcode_registry
  WHERE barcode_string = v_clean_code
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Barcode % not found in your inventory.', v_clean_code;
  END IF;

  IF v_barcode.barcode_type = 'MASTER_CARTON' THEN
    RAISE EXCEPTION 'Process returns using individual unit or lot barcodes rather than Master Carton %.', v_clean_code;
  END IF;

  SELECT * INTO v_shop_org FROM public.organizations WHERE id = v_barcode.current_holder_org_id;
  SELECT * INTO v_hq_org FROM public.organizations WHERE org_type = 'SHOWROOM_HQ' AND deleted_at IS NULL LIMIT 1;

  IF auth.uid() IS NOT NULL AND v_role = 'SHOPKEEPER' THEN
    IF v_barcode.current_holder_org_id <> public.auth_org_id() THEN
      RAISE EXCEPTION 'Barcode % not found in your shop inventory.', v_clean_code
        USING ERRCODE = '42501';
    END IF;
  ELSIF auth.uid() IS NOT NULL AND v_role = 'PROVINCE_MANAGER' THEN
    IF v_shop_org.province_id <> public.auth_province_id() THEN
      RAISE EXCEPTION 'Province Managers may only process returns inside their assigned province.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  SELECT * INTO v_existing
  FROM public.inventory_ledger_events
  WHERE idempotency_key = p_idempotency_key || '-RET';

  IF FOUND THEN
    IF v_existing.org_id <> v_shop_org.id THEN
      RAISE EXCEPTION 'Conflicting idempotency key.' USING ERRCODE = '42501';
    END IF;
    RETURN jsonb_build_object(
      'status', 'DUPLICATE_IGNORED',
      'barcode', p_barcode,
      'ledger_event_id', v_existing.id
    );
  END IF;

  SELECT dmi.unit_price, dm.from_org_id
  INTO v_unit_cost, v_counterparty_id
  FROM public.dispatch_manifest_items dmi
  JOIN public.dispatch_manifests dm ON dm.id = dmi.manifest_id
  WHERE dmi.barcode_id = v_barcode.id AND dm.to_org_id = v_shop_org.id
  ORDER BY dmi.created_at DESC
  LIMIT 1;

  IF v_unit_cost IS NULL AND v_shop_org.org_type = 'SUB_DEALER' THEN
    SELECT sti.sold_unit_price, st.seller_org_id
    INTO v_unit_cost, v_counterparty_id
    FROM public.sales_transaction_items sti
    JOIN public.sales_transactions st ON st.id = sti.transaction_id
    WHERE sti.barcode_id = v_barcode.id
      AND st.buyer_org_id = v_shop_org.id
      AND st.is_sub_dealer_allocation = true
    ORDER BY sti.created_at DESC
    LIMIT 1;
  END IF;

  IF v_unit_cost IS NULL THEN
    SELECT unit_price INTO v_unit_cost
    FROM public.product_price_tiers
    WHERE product_id = v_barcode.product_id AND tier = 'WHOLESALE' AND is_active = true
    LIMIT 1;
    v_counterparty_id := v_shop_org.id;
  END IF;

  v_unit_cost := COALESCE(v_unit_cost, 0.00);
  v_counterparty_id := COALESCE(v_counterparty_id, v_shop_org.id);
  v_total_credit := v_qty * v_unit_cost;

  IF p_return_type = 'RETURN_TO_SHOWROOM' THEN
    IF v_barcode.status NOT IN ('AT_SHOPKEEPER', 'AT_SUB_DEALER', 'RETURNED') THEN
      RAISE EXCEPTION 'Barcode % cannot be returned to showroom from status %.', v_clean_code, v_barcode.status;
    END IF;
    IF v_barcode.remaining_quantity < v_qty THEN
      RAISE EXCEPTION 'Insufficient quantity remaining on % (remaining: %, requested: %).',
        v_clean_code, v_barcode.remaining_quantity, v_qty;
    END IF;
    IF v_hq_org.id IS NULL THEN
      RAISE EXCEPTION 'Central Store HQ not found.';
    END IF;

    INSERT INTO public.inventory_ledger_events (
      idempotency_key, org_id, counterparty_org_id, product_id, barcode_id,
      event_type, quantity_delta, unit_valuation, reference_type, reference_id,
      performed_by, metadata
    ) VALUES (
      p_idempotency_key || '-RET',
      v_shop_org.id, v_hq_org.id, v_barcode.product_id, v_barcode.id,
      'RETURN_TO_SHOWROOM', -v_qty, v_unit_cost, 'RMA_RETURN', v_barcode.id,
      auth.uid(), jsonb_build_object('defective', p_is_defective, 'reason', p_reason)
    );

    INSERT INTO public.inventory_ledger_events (
      idempotency_key, org_id, counterparty_org_id, product_id, barcode_id,
      event_type, quantity_delta, unit_valuation, reference_type, reference_id,
      performed_by, metadata
    ) VALUES (
      p_idempotency_key || '-HQIN',
      v_hq_org.id, v_shop_org.id, v_barcode.product_id, v_barcode.id,
      'RECEIVE_IN', v_qty, v_unit_cost, 'RMA_RETURN', v_barcode.id,
      auth.uid(),
      jsonb_build_object('source', 'RMA_RETURN', 'defective', p_is_defective, 'reason', p_reason)
    );

    IF p_is_defective THEN
      INSERT INTO public.inventory_ledger_events (
        idempotency_key, org_id, counterparty_org_id, product_id, barcode_id,
        event_type, quantity_delta, unit_valuation, reference_type, reference_id,
        performed_by, metadata
      ) VALUES (
        p_idempotency_key || '-HQDMG',
        v_hq_org.id, v_shop_org.id, v_barcode.product_id, v_barcode.id,
        'DAMAGE_QUARANTINE', -v_qty, v_unit_cost, 'RMA_RETURN', v_barcode.id,
        auth.uid(),
        jsonb_build_object('source', 'RMA_RETURN', 'defective', true, 'reason', p_reason)
      );
    END IF;

    IF v_barcode.remaining_quantity = v_qty THEN
      UPDATE public.barcode_registry
      SET status = CASE WHEN p_is_defective THEN 'DAMAGED'::public.barcode_status ELSE 'IN_SHOWROOM'::public.barcode_status END,
          current_holder_org_id = v_hq_org.id,
          current_manifest_id = NULL
      WHERE id = v_barcode.id;
    ELSE
      UPDATE public.barcode_registry
      SET remaining_quantity = remaining_quantity - v_qty
      WHERE id = v_barcode.id;
    END IF;

    IF v_counterparty_id IS NOT NULL AND v_counterparty_id <> v_shop_org.id AND v_total_credit > 0 THEN
      INSERT INTO public.financial_settlements_ledger (
        idempotency_key, shop_org_id, counterparty_org_id, entry_type,
        dispatched_value_delta, unsold_inventory_value_delta, payable_debit_delta,
        reference_type, reference_id, description, recorded_by
      ) VALUES (
        p_idempotency_key || '-FIN',
        v_shop_org.id, v_counterparty_id, 'RETURN_CREDIT_NOTE',
        -v_total_credit, -v_total_credit,
        CASE WHEN v_shop_org.settlement_mode = 'CREDIT_WHOLESALE' THEN -v_total_credit ELSE 0.00 END,
        'RMA_RETURN', v_barcode.id,
        format('RMA return to Central Store (%s × %s)', v_qty, v_clean_code),
        auth.uid()
      );
    END IF;

  ELSIF p_return_type = 'RETURN_FROM_CUSTOMER' THEN
    IF v_barcode.status <> 'SOLD' AND v_barcode.remaining_quantity + v_qty > v_barcode.initial_quantity THEN
      RAISE EXCEPTION 'Cannot return % units: exceeds initial barcode quantity (%).', v_qty, v_barcode.initial_quantity;
    END IF;

    INSERT INTO public.inventory_ledger_events (
      idempotency_key, org_id, counterparty_org_id, product_id, barcode_id,
      event_type, quantity_delta, unit_valuation, reference_type, reference_id,
      performed_by, metadata
    ) VALUES (
      p_idempotency_key || '-RET',
      v_shop_org.id, NULL, v_barcode.product_id, v_barcode.id,
      'RETURN_FROM_CUSTOMER', v_qty, v_unit_cost, 'CUSTOMER_RMA', v_barcode.id,
      auth.uid(), jsonb_build_object('defective', p_is_defective, 'reason', p_reason)
    );

    IF p_is_defective THEN
      INSERT INTO public.inventory_ledger_events (
        idempotency_key, org_id, counterparty_org_id, product_id, barcode_id,
        event_type, quantity_delta, unit_valuation, reference_type, reference_id,
        performed_by, metadata
      ) VALUES (
        p_idempotency_key || '-DMG',
        v_shop_org.id, NULL, v_barcode.product_id, v_barcode.id,
        'DAMAGE_QUARANTINE', -v_qty, v_unit_cost, 'CUSTOMER_RMA', v_barcode.id,
        auth.uid(), jsonb_build_object('reason', p_reason)
      );

      UPDATE public.barcode_registry
      SET status = CASE WHEN remaining_quantity = 0 THEN 'DAMAGED'::public.barcode_status ELSE status END
      WHERE id = v_barcode.id;
    ELSE
      UPDATE public.barcode_registry
      SET status = CASE WHEN v_shop_org.org_type = 'SUB_DEALER' THEN 'AT_SUB_DEALER'::public.barcode_status ELSE 'AT_SHOPKEEPER'::public.barcode_status END,
          remaining_quantity = remaining_quantity + v_qty
      WHERE id = v_barcode.id;
    END IF;

    IF v_counterparty_id IS NOT NULL AND v_counterparty_id <> v_shop_org.id AND v_total_credit > 0 THEN
      INSERT INTO public.financial_settlements_ledger (
        idempotency_key, shop_org_id, counterparty_org_id, entry_type,
        realized_sold_value_delta, unsold_inventory_value_delta, payable_debit_delta,
        reference_type, reference_id, description, recorded_by
      ) VALUES (
        p_idempotency_key || '-FIN',
        v_shop_org.id, v_counterparty_id, 'RETURN_CREDIT_NOTE',
        -v_total_credit,
        CASE WHEN p_is_defective THEN 0.00 ELSE v_total_credit END,
        CASE WHEN v_shop_org.settlement_mode = 'CREDIT_WHOLESALE' THEN 0.00 ELSE -v_total_credit END,
        'CUSTOMER_RMA', v_barcode.id,
        format('Customer return credit note (%s × %s)', v_qty, v_clean_code),
        auth.uid()
      );
    END IF;

  ELSIF p_return_type = 'DAMAGE_QUARANTINE' THEN
    IF v_barcode.status NOT IN ('IN_SHOWROOM', 'AT_SHOPKEEPER', 'AT_SUB_DEALER', 'RETURNED') THEN
      RAISE EXCEPTION 'Barcode % cannot be quarantined from status %.', v_clean_code, v_barcode.status;
    END IF;
    IF v_barcode.remaining_quantity < v_qty THEN
      RAISE EXCEPTION 'Insufficient quantity on % (remaining: %, requested: %).',
        v_clean_code, v_barcode.remaining_quantity, v_qty;
    END IF;

    INSERT INTO public.inventory_ledger_events (
      idempotency_key, org_id, counterparty_org_id, product_id, barcode_id,
      event_type, quantity_delta, unit_valuation, reference_type, reference_id,
      performed_by, metadata
    ) VALUES (
      p_idempotency_key || '-RET',
      v_shop_org.id, NULL, v_barcode.product_id, v_barcode.id,
      'DAMAGE_QUARANTINE', -v_qty, v_unit_cost, 'DAMAGE_QUARANTINE', v_barcode.id,
      auth.uid(), jsonb_build_object('reason', p_reason)
    );

    UPDATE public.barcode_registry
    SET remaining_quantity = remaining_quantity - v_qty,
        status = CASE WHEN (remaining_quantity - v_qty) = 0 THEN 'DAMAGED'::public.barcode_status ELSE status END
    WHERE id = v_barcode.id;
  ELSE
    RAISE EXCEPTION 'Unsupported return_type: %.', p_return_type;
  END IF;

  RETURN jsonb_build_object(
    'status', 'PROCESSED',
    'barcode', v_clean_code,
    'return_type', p_return_type,
    'quantity', v_qty,
    'credit_note_npr', v_total_credit
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 11. Function Execution Grants
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.is_org_managed_tenant(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_product_visible(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.generate_barcode_batch(UUID, UUID, TEXT, TEXT, INTEGER, NUMERIC, BOOLEAN, DATE, DATE, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.process_offline_sales_batch(UUID, JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.record_payment_collection(TEXT, UUID, UUID, NUMERIC, public.payment_method, TEXT, TEXT, DATE, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.verify_payment_collection(UUID, public.payment_verification_status, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.process_inventory_return(TEXT, TEXT, TEXT, INTEGER, BOOLEAN, TEXT) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.is_org_managed_tenant(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_product_visible(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.generate_barcode_batch(UUID, UUID, TEXT, TEXT, INTEGER, NUMERIC, BOOLEAN, DATE, DATE, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.process_offline_sales_batch(UUID, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_payment_collection(TEXT, UUID, UUID, NUMERIC, public.payment_method, TEXT, TEXT, DATE, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.verify_payment_collection(UUID, public.payment_verification_status, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.process_inventory_return(TEXT, TEXT, TEXT, INTEGER, BOOLEAN, TEXT) TO authenticated;
