-- ============================================================================
-- Phase 1 / Migration 002: Core Normalized Tables, Indexes & Ledger Triggers
-- Showroom A Enterprise ERP (Multi-Tenant, Offline-First, Ledger-Backed)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Shared Trigger Functions
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.prevent_ledger_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Immutable ledger violation: % on % is strictly prohibited.', TG_OP, TG_TABLE_NAME
    USING ERRCODE = '42501';
END;
$$;

-- ----------------------------------------------------------------------------
-- 1. Geographic Hierarchy: Provinces & Locations (Nepal 7 Provinces)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.provinces (
  id          SMALLINT PRIMARY KEY CHECK (id BETWEEN 1 AND 7),
  code        TEXT NOT NULL UNIQUE,
  name_en     TEXT NOT NULL,
  name_np     TEXT NOT NULL,
  capital_en  TEXT NOT NULL,
  is_active   BOOLEAN NOT NULL DEFAULT true,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_provinces_updated_at
  BEFORE UPDATE ON public.provinces
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.locations (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  province_id         SMALLINT NOT NULL REFERENCES public.provinces(id),
  parent_location_id  UUID REFERENCES public.locations(id),
  location_type       public.location_type NOT NULL,
  code                TEXT NOT NULL UNIQUE,
  name_en             TEXT NOT NULL,
  name_np             TEXT,
  is_active           BOOLEAN NOT NULL DEFAULT true,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_locations_province ON public.locations(province_id, location_type);
CREATE INDEX IF NOT EXISTS idx_locations_parent ON public.locations(parent_location_id);

CREATE TRIGGER trg_locations_updated_at
  BEFORE UPDATE ON public.locations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 2. Organizations: Showroom HQ, Warehouses, Shopkeepers & Sub-Dealers
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.organizations (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code                TEXT NOT NULL UNIQUE,
  name                TEXT NOT NULL,
  org_type            public.org_type NOT NULL,
  parent_org_id       UUID REFERENCES public.organizations(id),
  province_id         SMALLINT NOT NULL REFERENCES public.provinces(id),
  location_id         UUID REFERENCES public.locations(id),
  pan_vat_number      TEXT,
  contact_person      TEXT NOT NULL,
  phone               TEXT NOT NULL,
  alt_phone           TEXT,
  address_detail      TEXT,
  settlement_mode     public.settlement_mode NOT NULL DEFAULT 'CONSIGNMENT',
  default_price_tier  public.price_tier NOT NULL DEFAULT 'WHOLESALE',
  credit_limit        NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (credit_limit >= 0),
  is_active           BOOLEAN NOT NULL DEFAULT true,
  deleted_at          TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_org_no_self_parent CHECK (parent_org_id IS NULL OR parent_org_id <> id)
);

CREATE INDEX IF NOT EXISTS idx_organizations_type_province ON public.organizations(org_type, province_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_organizations_parent ON public.organizations(parent_org_id) WHERE deleted_at IS NULL;

CREATE TRIGGER trg_organizations_updated_at
  BEFORE UPDATE ON public.organizations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 3. Users & Granular RBAC Assignments (Auto-synced to auth.users JWT claims)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.users (
  id                UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name         TEXT NOT NULL,
  email             TEXT UNIQUE,
  phone             TEXT,
  primary_org_id    UUID REFERENCES public.organizations(id),
  offline_pin_hash  TEXT,
  is_active         BOOLEAN NOT NULL DEFAULT true,
  deleted_at        TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_users_primary_org ON public.users(primary_org_id) WHERE deleted_at IS NULL;

CREATE TRIGGER trg_users_updated_at
  BEFORE UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.user_roles (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  role         public.user_role NOT NULL,
  org_id       UUID NOT NULL REFERENCES public.organizations(id),
  province_id  SMALLINT REFERENCES public.provinces(id),
  shop_id      UUID REFERENCES public.organizations(id),
  is_primary   BOOLEAN NOT NULL DEFAULT true,
  assigned_by  UUID REFERENCES public.users(id),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, role, org_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_user_roles_one_primary
  ON public.user_roles(user_id) WHERE is_primary = true;
CREATE INDEX IF NOT EXISTS idx_user_roles_org_role ON public.user_roles(org_id, role);

CREATE TRIGGER trg_user_roles_updated_at
  BEFORE UPDATE ON public.user_roles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.sync_user_jwt_claims()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
DECLARE
  v_user_id UUID;
  v_role RECORD;
BEGIN
  v_user_id := COALESCE(NEW.user_id, OLD.user_id);

  SELECT ur.role, ur.org_id, ur.province_id, ur.shop_id
  INTO v_role
  FROM public.user_roles ur
  WHERE ur.user_id = v_user_id
  ORDER BY ur.is_primary DESC, ur.created_at ASC
  LIMIT 1;

  IF FOUND THEN
    UPDATE auth.users
    SET raw_app_meta_data = COALESCE(raw_app_meta_data, '{}'::jsonb) || jsonb_build_object(
      'role', v_role.role::text,
      'org_id', v_role.org_id::text,
      'province_id', v_role.province_id,
      'shop_id', COALESCE(v_role.shop_id, v_role.org_id)::text
    )
    WHERE id = v_user_id;

    UPDATE public.users
    SET primary_org_id = v_role.org_id
    WHERE id = v_user_id
      AND primary_org_id IS DISTINCT FROM v_role.org_id;
  ELSE
    UPDATE auth.users
    SET raw_app_meta_data = (COALESCE(raw_app_meta_data, '{}'::jsonb) - 'role' - 'org_id' - 'province_id' - 'shop_id')
    WHERE id = v_user_id;
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE TRIGGER trg_sync_user_jwt_claims
  AFTER INSERT OR UPDATE OR DELETE ON public.user_roles
  FOR EACH ROW EXECUTE FUNCTION public.sync_user_jwt_claims();

-- ----------------------------------------------------------------------------
-- 4. Product Catalog & Multi-Tier Pricing
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.products (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sku_code         TEXT NOT NULL UNIQUE,
  name             TEXT NOT NULL,
  category         TEXT NOT NULL,
  brand            TEXT,
  unit_of_measure  TEXT NOT NULL DEFAULT 'PCS',
  tracking_mode    public.tracking_mode NOT NULL DEFAULT 'SERIALIZED',
  tax_rate_pct     NUMERIC(5,2) NOT NULL DEFAULT 13.00 CHECK (tax_rate_pct >= 0),
  reorder_level    INTEGER NOT NULL DEFAULT 10 CHECK (reorder_level >= 0),
  specifications   JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_active        BOOLEAN NOT NULL DEFAULT true,
  deleted_at       TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_products_category_active ON public.products(category, is_active) WHERE deleted_at IS NULL;

CREATE TRIGGER trg_products_updated_at
  BEFORE UPDATE ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.product_price_tiers (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id      UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  tier            public.price_tier NOT NULL,
  unit_price      NUMERIC(14,2) NOT NULL CHECK (unit_price >= 0),
  min_quantity    INTEGER NOT NULL DEFAULT 1 CHECK (min_quantity >= 1),
  currency        TEXT NOT NULL DEFAULT 'NPR',
  effective_from  TIMESTAMPTZ NOT NULL DEFAULT now(),
  effective_to    TIMESTAMPTZ,
  is_active       BOOLEAN NOT NULL DEFAULT true,
  created_by      UUID REFERENCES public.users(id),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_product_active_tier
  ON public.product_price_tiers(product_id, tier) WHERE is_active = true;

CREATE TRIGGER trg_product_price_tiers_updated_at
  BEFORE UPDATE ON public.product_price_tiers
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 5. Cryptographic Barcode & Master Carton Registry
-- Encoding Schema: SRA-[PROVINCE_CODE]-[BATCH_ID]-[SKU_CODE]-[UNIT_OR_LOT_ID]-[HMAC_4CHAR]
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.barcode_registry (
  id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  barcode_string          TEXT NOT NULL UNIQUE,
  qr_signed_payload       TEXT NOT NULL,
  barcode_type            public.barcode_type NOT NULL DEFAULT 'UNIT_SERIAL',
  tracking_mode           public.tracking_mode NOT NULL,
  product_id              UUID REFERENCES public.products(id),
  parent_pack_barcode_id  UUID REFERENCES public.barcode_registry(id),
  province_code           TEXT NOT NULL,
  batch_id                TEXT NOT NULL,
  sku_code                TEXT NOT NULL,
  unit_or_lot_id          TEXT NOT NULL,
  serial_number           TEXT,
  hmac_checksum           CHAR(4) NOT NULL,
  initial_quantity        INTEGER NOT NULL DEFAULT 1 CHECK (initial_quantity > 0),
  remaining_quantity      INTEGER NOT NULL DEFAULT 1 CHECK (remaining_quantity >= 0 AND remaining_quantity <= initial_quantity),
  status                  public.barcode_status NOT NULL DEFAULT 'IN_SHOWROOM',
  current_holder_org_id   UUID NOT NULL REFERENCES public.organizations(id),
  current_manifest_id     UUID,
  manufactured_at         DATE,
  expires_at              DATE,
  created_by              UUID REFERENCES public.users(id),
  created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_barcode_product_required CHECK (barcode_type = 'MASTER_CARTON' OR product_id IS NOT NULL),
  CONSTRAINT chk_barcode_no_self_pack CHECK (parent_pack_barcode_id IS NULL OR parent_pack_barcode_id <> id)
);

CREATE INDEX IF NOT EXISTS idx_barcode_holder_status ON public.barcode_registry(current_holder_org_id, status);
CREATE INDEX IF NOT EXISTS idx_barcode_product_batch ON public.barcode_registry(product_id, batch_id);
CREATE INDEX IF NOT EXISTS idx_barcode_pack_parent ON public.barcode_registry(parent_pack_barcode_id) WHERE parent_pack_barcode_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_barcode_manifest ON public.barcode_registry(current_manifest_id) WHERE current_manifest_id IS NOT NULL;

CREATE TRIGGER trg_barcode_registry_updated_at
  BEFORE UPDATE ON public.barcode_registry
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 6. Dispatch Manifests & Line Items
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.dispatch_manifests (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  manifest_number        TEXT NOT NULL UNIQUE,
  from_org_id            UUID NOT NULL REFERENCES public.organizations(id),
  to_org_id              UUID NOT NULL REFERENCES public.organizations(id),
  target_province_id     SMALLINT NOT NULL REFERENCES public.provinces(id),
  settlement_mode        public.settlement_mode NOT NULL,
  status                 public.manifest_status NOT NULL DEFAULT 'DRAFT',
  transporter_name       TEXT,
  vehicle_number         TEXT,
  driver_name            TEXT,
  driver_phone           TEXT,
  waybill_number         TEXT,
  total_items_count      INTEGER NOT NULL DEFAULT 0 CHECK (total_items_count >= 0),
  total_dispatched_value NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (total_dispatched_value >= 0),
  total_received_value   NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (total_received_value >= 0),
  total_damaged_value    NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (total_damaged_value >= 0),
  dispatched_by          UUID REFERENCES public.users(id),
  dispatched_at          TIMESTAMPTZ,
  received_by            UUID REFERENCES public.users(id),
  received_at            TIMESTAMPTZ,
  notes                  TEXT,
  idempotency_key        TEXT NOT NULL UNIQUE,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_manifest_distinct_orgs CHECK (from_org_id <> to_org_id)
);

CREATE INDEX IF NOT EXISTS idx_manifests_to_org_status ON public.dispatch_manifests(to_org_id, status);
CREATE INDEX IF NOT EXISTS idx_manifests_province_date ON public.dispatch_manifests(target_province_id, created_at DESC);

CREATE TRIGGER trg_dispatch_manifests_updated_at
  BEFORE UPDATE ON public.dispatch_manifests
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.barcode_registry
  ADD CONSTRAINT fk_barcode_current_manifest
  FOREIGN KEY (current_manifest_id) REFERENCES public.dispatch_manifests(id);

CREATE TABLE IF NOT EXISTS public.dispatch_manifest_items (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  manifest_id          UUID NOT NULL REFERENCES public.dispatch_manifests(id) ON DELETE CASCADE,
  barcode_id           UUID NOT NULL REFERENCES public.barcode_registry(id),
  pack_barcode_id      UUID REFERENCES public.barcode_registry(id),
  product_id           UUID NOT NULL REFERENCES public.products(id),
  price_tier_applied   public.price_tier NOT NULL,
  unit_price           NUMERIC(14,2) NOT NULL CHECK (unit_price >= 0),
  dispatched_qty       INTEGER NOT NULL CHECK (dispatched_qty > 0),
  received_qty         INTEGER NOT NULL DEFAULT 0 CHECK (received_qty >= 0),
  damaged_qty          INTEGER NOT NULL DEFAULT 0 CHECK (damaged_qty >= 0),
  short_qty            INTEGER NOT NULL DEFAULT 0 CHECK (short_qty >= 0),
  line_total_value     NUMERIC(14,2) GENERATED ALWAYS AS (dispatched_qty * unit_price) STORED,
  status               public.manifest_item_status NOT NULL DEFAULT 'DISPATCHED',
  dispatched_scan_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  received_scan_at     TIMESTAMPTZ,
  discrepancy_notes    TEXT,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (manifest_id, barcode_id)
);

CREATE INDEX IF NOT EXISTS idx_manifest_items_manifest ON public.dispatch_manifest_items(manifest_id, status);
CREATE INDEX IF NOT EXISTS idx_manifest_items_barcode ON public.dispatch_manifest_items(barcode_id);

CREATE TRIGGER trg_dispatch_manifest_items_updated_at
  BEFORE UPDATE ON public.dispatch_manifest_items
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 7. Immutable Inventory Ledger Events & Real-Time Inventory Snapshots
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.inventory_ledger_events (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key    TEXT NOT NULL UNIQUE,
  org_id             UUID NOT NULL REFERENCES public.organizations(id),
  counterparty_org_id UUID REFERENCES public.organizations(id),
  product_id         UUID NOT NULL REFERENCES public.products(id),
  barcode_id         UUID REFERENCES public.barcode_registry(id),
  event_type         public.inventory_event_type NOT NULL,
  quantity_delta     INTEGER NOT NULL CHECK (quantity_delta <> 0),
  balance_after      INTEGER NOT NULL DEFAULT 0,
  unit_valuation     NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (unit_valuation >= 0),
  reference_type     TEXT NOT NULL,
  reference_id       UUID,
  device_timestamp   TIMESTAMPTZ NOT NULL DEFAULT now(),
  server_timestamp   TIMESTAMPTZ NOT NULL DEFAULT now(),
  performed_by       UUID REFERENCES public.users(id),
  metadata           JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_inv_ledger_org_product ON public.inventory_ledger_events(org_id, product_id, server_timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_inv_ledger_barcode ON public.inventory_ledger_events(barcode_id) WHERE barcode_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_inv_ledger_ref ON public.inventory_ledger_events(reference_type, reference_id);

CREATE TRIGGER trg_inv_ledger_immutable
  BEFORE UPDATE OR DELETE ON public.inventory_ledger_events
  FOR EACH ROW EXECUTE FUNCTION public.prevent_ledger_mutation();

CREATE TABLE IF NOT EXISTS public.shop_inventory_snapshots (
  id                        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id                    UUID NOT NULL REFERENCES public.organizations(id),
  product_id                UUID NOT NULL REFERENCES public.products(id),
  available_qty             INTEGER NOT NULL DEFAULT 0 CHECK (available_qty >= 0),
  in_transit_qty            INTEGER NOT NULL DEFAULT 0 CHECK (in_transit_qty >= 0),
  allocated_sub_dealer_qty  INTEGER NOT NULL DEFAULT 0 CHECK (allocated_sub_dealer_qty >= 0),
  sold_qty                  INTEGER NOT NULL DEFAULT 0 CHECK (sold_qty >= 0),
  damaged_qty               INTEGER NOT NULL DEFAULT 0 CHECK (damaged_qty >= 0),
  returned_qty              INTEGER NOT NULL DEFAULT 0 CHECK (returned_qty >= 0),
  stock_valuation_npr       NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (stock_valuation_npr >= 0),
  last_event_id             UUID REFERENCES public.inventory_ledger_events(id) DEFERRABLE INITIALLY DEFERRED,
  last_updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (org_id, product_id)
);

CREATE INDEX IF NOT EXISTS idx_inv_snap_product ON public.shop_inventory_snapshots(product_id);
CREATE INDEX IF NOT EXISTS idx_inv_snap_org_qty ON public.shop_inventory_snapshots(org_id, available_qty, in_transit_qty);

CREATE OR REPLACE FUNCTION public.apply_inventory_ledger_to_snapshot()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_snap public.shop_inventory_snapshots%ROWTYPE;
  v_new_available INTEGER;
  v_new_in_transit INTEGER;
  v_new_sub_alloc INTEGER;
  v_new_sold INTEGER;
  v_new_damaged INTEGER;
  v_new_returned INTEGER;
  v_new_valuation NUMERIC(14,2);
  v_abs_qty INTEGER := ABS(NEW.quantity_delta);
  v_from_in_transit BOOLEAN := COALESCE((NEW.metadata->>'source') = 'IN_TRANSIT', false);
BEGIN
  -- Ensure snapshot row exists and lock it for atomic update
  INSERT INTO public.shop_inventory_snapshots (org_id, product_id)
  VALUES (NEW.org_id, NEW.product_id)
  ON CONFLICT (org_id, product_id) DO NOTHING;

  SELECT *
  INTO v_snap
  FROM public.shop_inventory_snapshots
  WHERE org_id = NEW.org_id AND product_id = NEW.product_id
  FOR UPDATE;

  v_new_available  := v_snap.available_qty;
  v_new_in_transit := v_snap.in_transit_qty;
  v_new_sub_alloc  := v_snap.allocated_sub_dealer_qty;
  v_new_sold       := v_snap.sold_qty;
  v_new_damaged    := v_snap.damaged_qty;
  v_new_returned   := v_snap.returned_qty;
  v_new_valuation  := v_snap.stock_valuation_npr;

  CASE NEW.event_type
    WHEN 'INITIAL_STOCK' THEN
      IF NEW.quantity_delta <= 0 THEN
        RAISE EXCEPTION 'INITIAL_STOCK requires positive quantity_delta';
      END IF;
      v_new_available := v_new_available + NEW.quantity_delta;
      v_new_valuation := v_new_valuation + (NEW.quantity_delta * NEW.unit_valuation);

    WHEN 'DISPATCH_OUT' THEN
      IF NEW.quantity_delta >= 0 THEN
        RAISE EXCEPTION 'DISPATCH_OUT requires negative quantity_delta';
      END IF;
      v_new_available := v_new_available + NEW.quantity_delta;
      IF v_new_available < 0 THEN
        RAISE EXCEPTION 'Insufficient stock at org % for product % (available: %, requested: %)',
          NEW.org_id, NEW.product_id, v_snap.available_qty, v_abs_qty;
      END IF;
      v_new_valuation := GREATEST(0, v_new_valuation + (NEW.quantity_delta * NEW.unit_valuation));

      -- Reflect incoming transit stock on destination org snapshot
      IF NEW.counterparty_org_id IS NOT NULL THEN
        INSERT INTO public.shop_inventory_snapshots (org_id, product_id, in_transit_qty, last_event_id, last_updated_at)
        VALUES (NEW.counterparty_org_id, NEW.product_id, v_abs_qty, NEW.id, now())
        ON CONFLICT (org_id, product_id) DO UPDATE
        SET in_transit_qty = public.shop_inventory_snapshots.in_transit_qty + EXCLUDED.in_transit_qty,
            last_updated_at = now();
      END IF;

    WHEN 'RECEIVE_IN', 'AUTO_RECEIVE_ON_SALE' THEN
      IF NEW.quantity_delta <= 0 THEN
        RAISE EXCEPTION '% requires positive quantity_delta', NEW.event_type;
      END IF;
      v_new_available  := v_new_available + NEW.quantity_delta;
      v_new_in_transit := GREATEST(0, v_new_in_transit - NEW.quantity_delta);
      v_new_valuation  := v_new_valuation + (NEW.quantity_delta * NEW.unit_valuation);

    WHEN 'SALE_RETAIL', 'SALE_WHOLESALE' THEN
      IF NEW.quantity_delta >= 0 THEN
        RAISE EXCEPTION '% requires negative quantity_delta', NEW.event_type;
      END IF;
      v_new_available := v_new_available + NEW.quantity_delta;
      IF v_new_available < 0 THEN
        RAISE EXCEPTION 'Insufficient stock for sale at org % product % (available: %, requested: %)',
          NEW.org_id, NEW.product_id, v_snap.available_qty, v_abs_qty;
      END IF;
      v_new_sold      := v_new_sold + v_abs_qty;
      v_new_valuation := GREATEST(0, v_new_valuation + (NEW.quantity_delta * NEW.unit_valuation));

    WHEN 'SUB_ALLOCATION' THEN
      IF NEW.quantity_delta >= 0 THEN
        RAISE EXCEPTION 'SUB_ALLOCATION requires negative quantity_delta';
      END IF;
      v_new_available := v_new_available + NEW.quantity_delta;
      IF v_new_available < 0 THEN
        RAISE EXCEPTION 'Insufficient stock for sub-dealer allocation at org % product %',
          NEW.org_id, NEW.product_id;
      END IF;
      v_new_sub_alloc := v_new_sub_alloc + v_abs_qty;
      v_new_valuation := GREATEST(0, v_new_valuation + (NEW.quantity_delta * NEW.unit_valuation));

    WHEN 'SUB_RECEIVE_IN' THEN
      IF NEW.quantity_delta <= 0 THEN
        RAISE EXCEPTION 'SUB_RECEIVE_IN requires positive quantity_delta';
      END IF;
      v_new_available := v_new_available + NEW.quantity_delta;
      v_new_valuation := v_new_valuation + (NEW.quantity_delta * NEW.unit_valuation);

    WHEN 'RETURN_FROM_CUSTOMER' THEN
      IF NEW.quantity_delta <= 0 THEN
        RAISE EXCEPTION 'RETURN_FROM_CUSTOMER requires positive quantity_delta';
      END IF;
      v_new_available := v_new_available + NEW.quantity_delta;
      v_new_sold      := GREATEST(0, v_new_sold - NEW.quantity_delta);
      v_new_returned  := v_new_returned + NEW.quantity_delta;
      v_new_valuation := v_new_valuation + (NEW.quantity_delta * NEW.unit_valuation);

    WHEN 'RETURN_TO_SHOWROOM' THEN
      IF NEW.quantity_delta >= 0 THEN
        RAISE EXCEPTION 'RETURN_TO_SHOWROOM requires negative quantity_delta';
      END IF;
      v_new_available := v_new_available + NEW.quantity_delta;
      IF v_new_available < 0 THEN
        RAISE EXCEPTION 'Insufficient stock for showroom return at org % product %',
          NEW.org_id, NEW.product_id;
      END IF;
      v_new_returned  := v_new_returned + v_abs_qty;
      v_new_valuation := GREATEST(0, v_new_valuation + (NEW.quantity_delta * NEW.unit_valuation));

    WHEN 'DAMAGE_QUARANTINE' THEN
      IF v_from_in_transit THEN
        v_new_in_transit := GREATEST(0, v_new_in_transit - v_abs_qty);
        v_new_damaged    := v_new_damaged + v_abs_qty;
      ELSE
        IF NEW.quantity_delta >= 0 THEN
          RAISE EXCEPTION 'DAMAGE_QUARANTINE from available stock requires negative quantity_delta';
        END IF;
        v_new_available := v_new_available + NEW.quantity_delta;
        IF v_new_available < 0 THEN
          RAISE EXCEPTION 'Insufficient available stock to mark damaged at org % product %',
            NEW.org_id, NEW.product_id;
        END IF;
        v_new_damaged   := v_new_damaged + v_abs_qty;
        v_new_valuation := GREATEST(0, v_new_valuation + (NEW.quantity_delta * NEW.unit_valuation));
      END IF;

    WHEN 'ADJUSTMENT' THEN
      IF v_from_in_transit THEN
        v_new_in_transit := GREATEST(0, v_new_in_transit - v_abs_qty);
      ELSE
        v_new_available := v_new_available + NEW.quantity_delta;
        IF v_new_available < 0 THEN
          RAISE EXCEPTION 'Inventory adjustment would cause negative stock for org % product %',
            NEW.org_id, NEW.product_id;
        END IF;
        v_new_valuation := GREATEST(0, v_new_valuation + (NEW.quantity_delta * NEW.unit_valuation));
      END IF;
  END CASE;

  NEW.balance_after := v_new_available;

  UPDATE public.shop_inventory_snapshots
  SET available_qty            = v_new_available,
      in_transit_qty           = v_new_in_transit,
      allocated_sub_dealer_qty = v_new_sub_alloc,
      sold_qty                 = v_new_sold,
      damaged_qty              = v_new_damaged,
      returned_qty             = v_new_returned,
      stock_valuation_npr      = v_new_valuation,
      last_event_id            = NEW.id,
      last_updated_at          = now()
  WHERE id = v_snap.id;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_inventory_ledger_snapshot
  BEFORE INSERT ON public.inventory_ledger_events
  FOR EACH ROW EXECUTE FUNCTION public.apply_inventory_ledger_to_snapshot();

-- ----------------------------------------------------------------------------
-- 8. Offline-First POS Sales Transactions & Line Items
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.sales_transactions (
  id                        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key           TEXT NOT NULL UNIQUE,
  invoice_number            TEXT NOT NULL UNIQUE,
  seller_org_id             UUID NOT NULL REFERENCES public.organizations(id),
  buyer_org_id              UUID REFERENCES public.organizations(id),
  buyer_name                TEXT,
  buyer_phone               TEXT,
  buyer_pan_vat             TEXT,
  sale_tier                 public.price_tier NOT NULL,
  is_sub_dealer_allocation  BOOLEAN NOT NULL DEFAULT false,
  subtotal_amount           NUMERIC(14,2) NOT NULL CHECK (subtotal_amount >= 0),
  discount_amount           NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (discount_amount >= 0),
  tax_amount                NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (tax_amount >= 0),
  total_amount              NUMERIC(14,2) NOT NULL CHECK (total_amount >= 0),
  showroom_settlement_total NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (showroom_settlement_total >= 0),
  payment_method            public.payment_method NOT NULL DEFAULT 'CASH',
  amount_paid_at_pos        NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (amount_paid_at_pos >= 0),
  sold_by                   UUID REFERENCES public.users(id),
  sold_at_device            TIMESTAMPTZ NOT NULL,
  synced_at_server          TIMESTAMPTZ NOT NULL DEFAULT now(),
  device_id                 TEXT,
  offline_batch_id          TEXT,
  notes                     TEXT,
  created_at                TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at                TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sales_seller_date ON public.sales_transactions(seller_org_id, sold_at_device DESC);
CREATE INDEX IF NOT EXISTS idx_sales_buyer_org ON public.sales_transactions(buyer_org_id) WHERE buyer_org_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_sales_synced ON public.sales_transactions(synced_at_server DESC);

CREATE TRIGGER trg_sales_transactions_updated_at
  BEFORE UPDATE ON public.sales_transactions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.sales_transaction_items (
  id                           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id               UUID NOT NULL REFERENCES public.sales_transactions(id) ON DELETE CASCADE,
  barcode_id                   UUID NOT NULL REFERENCES public.barcode_registry(id),
  product_id                   UUID NOT NULL REFERENCES public.products(id),
  quantity                     INTEGER NOT NULL CHECK (quantity > 0),
  base_tier_price              NUMERIC(14,2) NOT NULL CHECK (base_tier_price >= 0),
  sold_unit_price              NUMERIC(14,2) NOT NULL CHECK (sold_unit_price >= 0),
  discount_per_unit            NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (discount_per_unit >= 0),
  line_total                   NUMERIC(14,2) NOT NULL CHECK (line_total >= 0),
  showroom_settlement_unit_cost NUMERIC(14,2) NOT NULL CHECK (showroom_settlement_unit_cost >= 0),
  auto_received_on_sale        BOOLEAN NOT NULL DEFAULT false,
  created_at                   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sales_items_tx ON public.sales_transaction_items(transaction_id);
CREATE INDEX IF NOT EXISTS idx_sales_items_barcode ON public.sales_transaction_items(barcode_id);

-- ----------------------------------------------------------------------------
-- 9. Two-Step Payment Collections & Immutable Financial Settlement Ledger
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payment_collections (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key       TEXT NOT NULL UNIQUE,
  collection_number     TEXT NOT NULL UNIQUE,
  payer_org_id          UUID NOT NULL REFERENCES public.organizations(id),
  receiver_org_id       UUID NOT NULL REFERENCES public.organizations(id),
  amount                NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  payment_method        public.payment_method NOT NULL,
  reference_number      TEXT,
  bank_name             TEXT,
  cheque_date           DATE,
  proof_attachment_url  TEXT,
  status                public.payment_verification_status NOT NULL DEFAULT 'PENDING_VERIFICATION',
  collected_by          UUID REFERENCES public.users(id),
  collected_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  verified_by           UUID REFERENCES public.users(id),
  verified_at           TIMESTAMPTZ,
  rejection_reason      TEXT,
  notes                 TEXT,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_payment_distinct_orgs CHECK (payer_org_id <> receiver_org_id)
);

CREATE INDEX IF NOT EXISTS idx_payments_payer_status ON public.payment_collections(payer_org_id, status);
CREATE INDEX IF NOT EXISTS idx_payments_receiver_status ON public.payment_collections(receiver_org_id, status);

CREATE TRIGGER trg_payment_collections_updated_at
  BEFORE UPDATE ON public.payment_collections
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.financial_settlements_ledger (
  id                           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key              TEXT NOT NULL UNIQUE,
  shop_org_id                  UUID NOT NULL REFERENCES public.organizations(id),
  counterparty_org_id          UUID NOT NULL REFERENCES public.organizations(id),
  entry_type                   public.financial_entry_type NOT NULL,
  payment_method_used          public.payment_method,
  dispatched_value_delta       NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  realized_sold_value_delta    NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  unsold_inventory_value_delta NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  payable_debit_delta          NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  collected_credit_delta       NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  running_net_receivable       NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  reference_type               TEXT NOT NULL,
  reference_id                 UUID NOT NULL,
  description                  TEXT,
  recorded_by                  UUID REFERENCES public.users(id),
  occurred_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at                   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_fin_ledger_shop_date ON public.financial_settlements_ledger(shop_org_id, counterparty_org_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_fin_ledger_ref ON public.financial_settlements_ledger(reference_type, reference_id);

CREATE TRIGGER trg_fin_ledger_immutable
  BEFORE UPDATE OR DELETE ON public.financial_settlements_ledger
  FOR EACH ROW EXECUTE FUNCTION public.prevent_ledger_mutation();

CREATE TABLE IF NOT EXISTS public.shop_financial_snapshots (
  id                           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_org_id                  UUID NOT NULL REFERENCES public.organizations(id),
  counterparty_org_id          UUID NOT NULL REFERENCES public.organizations(id),
  total_dispatched_value       NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  realized_sold_value          NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  unsold_inventory_value       NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  total_payable_accrued        NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  cash_collected               NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  bank_transfers               NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  verified_collections_total   NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  pending_verification_amount  NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  pending_receivables          NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  last_ledger_entry_id         UUID REFERENCES public.financial_settlements_ledger(id) DEFERRABLE INITIALLY DEFERRED,
  last_updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (shop_org_id, counterparty_org_id)
);

CREATE INDEX IF NOT EXISTS idx_fin_snap_receivables ON public.shop_financial_snapshots(counterparty_org_id, pending_receivables DESC);

CREATE OR REPLACE FUNCTION public.apply_financial_ledger_to_snapshot()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_snap public.shop_financial_snapshots%ROWTYPE;
  v_new_dispatched NUMERIC(14,2);
  v_new_realized   NUMERIC(14,2);
  v_new_unsold     NUMERIC(14,2);
  v_new_payable    NUMERIC(14,2);
  v_new_cash       NUMERIC(14,2);
  v_new_bank       NUMERIC(14,2);
  v_new_verified   NUMERIC(14,2);
  v_new_pending    NUMERIC(14,2);
BEGIN
  INSERT INTO public.shop_financial_snapshots (shop_org_id, counterparty_org_id)
  VALUES (NEW.shop_org_id, NEW.counterparty_org_id)
  ON CONFLICT (shop_org_id, counterparty_org_id) DO NOTHING;

  SELECT *
  INTO v_snap
  FROM public.shop_financial_snapshots
  WHERE shop_org_id = NEW.shop_org_id
    AND counterparty_org_id = NEW.counterparty_org_id
  FOR UPDATE;

  v_new_dispatched := v_snap.total_dispatched_value + NEW.dispatched_value_delta;
  v_new_realized   := v_snap.realized_sold_value + NEW.realized_sold_value_delta;
  v_new_unsold     := GREATEST(0.00, v_snap.unsold_inventory_value + NEW.unsold_inventory_value_delta);
  v_new_payable    := v_snap.total_payable_accrued + NEW.payable_debit_delta;
  v_new_verified   := v_snap.verified_collections_total + NEW.collected_credit_delta;

  v_new_cash := v_snap.cash_collected;
  v_new_bank := v_snap.bank_transfers;

  IF NEW.collected_credit_delta <> 0 THEN
    IF NEW.payment_method_used = 'CASH' THEN
      v_new_cash := v_new_cash + NEW.collected_credit_delta;
    ELSE
      v_new_bank := v_new_bank + NEW.collected_credit_delta;
    END IF;
  END IF;

  v_new_pending := v_new_payable - v_new_verified;
  NEW.running_net_receivable := v_new_pending;

  UPDATE public.shop_financial_snapshots
  SET total_dispatched_value     = v_new_dispatched,
      realized_sold_value        = v_new_realized,
      unsold_inventory_value     = v_new_unsold,
      total_payable_accrued      = v_new_payable,
      cash_collected             = v_new_cash,
      bank_transfers             = v_new_bank,
      verified_collections_total = v_new_verified,
      pending_receivables        = v_new_pending,
      last_ledger_entry_id       = NEW.id,
      last_updated_at            = now()
  WHERE id = v_snap.id;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_financial_ledger_snapshot
  BEFORE INSERT ON public.financial_settlements_ledger
  FOR EACH ROW EXECUTE FUNCTION public.apply_financial_ledger_to_snapshot();
