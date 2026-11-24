-- ============================================================================
-- CENTRAL SHOWROOM ENTERPRISE ERP - COMPLETE POSTGRESQL SCHEMA (ALL-IN-ONE)
-- Run this directly in the Supabase SQL Editor or apply supabase/migrations/*.sql
-- ============================================================================
-- ============================================================================
-- Phase 1 / Migration 001: Extensions and Domain Enums
-- Showroom A Enterprise ERP (Multi-Tenant, Offline-First, Ledger-Backed)
-- ============================================================================

-- Required PostgreSQL extensions
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ----------------------------------------------------------------------------
-- RBAC & Organization Enums
-- ----------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE user_role AS ENUM (
    'SUPER_ADMIN',
    'SHOWROOM_ADMIN',
    'DISPATCH_OFFICER',
    'PROVINCE_MANAGER',
    'SHOPKEEPER',
    'SUB_DEALER'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE org_type AS ENUM (
    'SHOWROOM_HQ',
    'REGIONAL_WAREHOUSE',
    'SHOPKEEPER',
    'SUB_DEALER'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE location_type AS ENUM (
    'DISTRICT',
    'MUNICIPALITY',
    'HUB'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ----------------------------------------------------------------------------
-- Catalog & Pricing Enums
-- ----------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE tracking_mode AS ENUM (
    'SERIALIZED',
    'BATCH_QUANTITY'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE price_tier AS ENUM (
    'RETAIL',
    'WHOLESALE',
    'SUB_DEALER'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ----------------------------------------------------------------------------
-- Barcode & Dispatch Lifecycle Enums
-- ----------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE barcode_type AS ENUM (
    'UNIT_SERIAL',
    'BATCH_LOT',
    'MASTER_CARTON'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE barcode_status AS ENUM (
    'GENERATED',
    'IN_SHOWROOM',
    'IN_TRANSIT',
    'AT_SHOPKEEPER',
    'AT_SUB_DEALER',
    'SOLD',
    'RETURNED',
    'DAMAGED',
    'DISPUTED_IN_TRANSIT'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE manifest_status AS ENUM (
    'DRAFT',
    'DISPATCHED',
    'IN_TRANSIT',
    'PARTIALLY_RECEIVED',
    'RECEIVED',
    'DISPUTED',
    'CANCELLED'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE manifest_item_status AS ENUM (
    'DISPATCHED',
    'RECEIVED',
    'SHORT_RECEIVED',
    'DAMAGED_IN_TRANSIT',
    'AUTO_RECEIVED_ON_SALE'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ----------------------------------------------------------------------------
-- Immutable Inventory & Financial Ledger Enums
-- ----------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE inventory_event_type AS ENUM (
    'INITIAL_STOCK',
    'DISPATCH_OUT',
    'RECEIVE_IN',
    'AUTO_RECEIVE_ON_SALE',
    'SALE_RETAIL',
    'SALE_WHOLESALE',
    'SUB_ALLOCATION',
    'SUB_RECEIVE_IN',
    'RETURN_FROM_CUSTOMER',
    'RETURN_TO_SHOWROOM',
    'DAMAGE_QUARANTINE',
    'ADJUSTMENT'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE settlement_mode AS ENUM (
    'CONSIGNMENT',
    'CREDIT_WHOLESALE',
    'HYBRID'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE financial_entry_type AS ENUM (
    'DISPATCH_EXPOSURE_DEBIT',
    'DISPATCH_EXPOSURE_RELEASE',
    'CREDIT_WHOLESALE_INVOICE_DEBIT',
    'CONSIGNMENT_SALE_DEBIT',
    'SUB_ALLOCATION_DEBIT',
    'PAYMENT_RECEIVED_CREDIT',
    'RETURN_CREDIT_NOTE',
    'DAMAGE_CLAIM_CREDIT',
    'MANUAL_ADJUSTMENT_DEBIT',
    'MANUAL_ADJUSTMENT_CREDIT'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE payment_method AS ENUM (
    'CASH',
    'BANK_TRANSFER',
    'CHEQUE',
    'CONNECT_IPS',
    'FONEPAY',
    'ESEWA_KHALTI'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE payment_verification_status AS ENUM (
    'PENDING_VERIFICATION',
    'VERIFIED',
    'REJECTED',
    'BOUNCED'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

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

-- ============================================================================
-- Phase 1 / Migration 004: Transactional RPC Functions (SECURITY DEFINER)
-- Showroom A Enterprise ERP (Multi-Tenant, Offline-First, Ledger-Backed)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Helper: Compute Deterministic 4-Char HMAC Checksum for Barcode Schema
-- Schema: SRA-[PROVINCE_CODE]-[BATCH_ID]-[SKU_CODE]-[UNIT_OR_LOT_ID]-[HMAC_4CHAR]
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.compute_barcode_hmac(p_payload TEXT)
RETURNS CHAR(4)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_secret TEXT;
  v_digest BYTEA;
BEGIN
  v_secret := COALESCE(
    NULLIF(current_setting('app.barcode_hmac_secret', true), ''),
    'SRA-NEPAL-ERP-DEFAULT-HMAC-KEY-2083'
  );
  v_digest := hmac(p_payload::bytea, v_secret::bytea, 'sha256');
  RETURN UPPER(SUBSTRING(encode(v_digest, 'hex') FROM 1 FOR 4))::CHAR(4);
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC 1: generate_barcode_batch
-- Mints SERIALIZED or BATCH_QUANTITY barcodes + optional MASTER_CARTON at Showroom A
-- and appends INITIAL_STOCK to inventory_ledger_events.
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
    IF v_role NOT IN ('SUPER_ADMIN', 'SHOWROOM_ADMIN', 'DISPATCH_OFFICER') THEN
      RAISE EXCEPTION 'Unauthorized: only HQ admins or dispatch officers may generate barcodes.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'Quantity must be greater than zero.';
  END IF;

  v_idem_key := COALESCE(NULLIF(TRIM(p_idempotency_key), ''), 'INIT-' || gen_random_uuid()::text);

  SELECT * INTO v_existing_event
  FROM public.inventory_ledger_events
  WHERE idempotency_key = v_idem_key;

  IF FOUND THEN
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

  IF NOT FOUND OR v_org.org_type NOT IN ('SHOWROOM_HQ', 'REGIONAL_WAREHOUSE') THEN
    RAISE EXCEPTION 'Target origin organization must be an active Showroom HQ or Regional Warehouse.';
  END IF;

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
      p_quantity, p_quantity, 'IN_SHOWROOM', p_showroom_org_id,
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
        'IN_SHOWROOM', p_showroom_org_id, p_manufactured_at, p_expires_at, auth.uid()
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
      v_hmac, p_quantity, p_quantity, 'IN_SHOWROOM',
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
    jsonb_build_object('batch_id', v_batch_clean, 'province_code', v_prov_code)
  );

  RETURN jsonb_build_object(
    'status', 'CREATED',
    'batch_id', v_batch_clean,
    'product_id', p_product_id,
    'tracking_mode', v_product.tracking_mode,
    'total_units', p_quantity,
    'master_carton_id', v_carton_id,
    'master_carton_barcode', v_carton_barcode,
    'barcodes', v_generated_barcodes
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC 2: dispatch_shipment
-- Atomically creates dispatch manifest, transitions barcodes/master cartons
-- to IN_TRANSIT, appends DISPATCH_OUT ledger events, and posts financial exposure.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.dispatch_shipment(
  p_idempotency_key TEXT,
  p_from_org_id UUID,
  p_to_org_id UUID,
  p_barcodes JSONB,
  p_transporter_name TEXT DEFAULT NULL,
  p_vehicle_number TEXT DEFAULT NULL,
  p_driver_name TEXT DEFAULT NULL,
  p_driver_phone TEXT DEFAULT NULL,
  p_waybill_number TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_role public.user_role;
  v_existing_manifest public.dispatch_manifests%ROWTYPE;
  v_from_org public.organizations%ROWTYPE;
  v_to_org public.organizations%ROWTYPE;
  v_manifest_id UUID;
  v_manifest_number TEXT;
  v_elem JSONB;
  v_scanned_code TEXT;
  v_requested_qty INTEGER;
  v_scanned_row public.barcode_registry%ROWTYPE;
  v_unit_row public.barcode_registry%ROWTYPE;
  v_child_cursor CURSOR (c_pack_id UUID) FOR
    SELECT * FROM public.barcode_registry
    WHERE parent_pack_barcode_id = c_pack_id
      AND current_holder_org_id = p_from_org_id
      AND status IN ('IN_SHOWROOM', 'GENERATED', 'RETURNED')
    FOR UPDATE;
  v_unit_price NUMERIC(14,2);
  v_tier public.price_tier;
  v_dispatch_qty INTEGER;
  v_target_barcode_id UUID;
  v_split_unit_id TEXT;
  v_split_raw TEXT;
  v_split_hmac CHAR(4);
  v_split_barcode TEXT;
  v_split_qr TEXT;
  v_split_count INTEGER;
  v_total_items INTEGER := 0;
  v_total_value NUMERIC(14,2) := 0.00;
  v_processed_ids UUID[] := ARRAY[]::UUID[];
BEGIN
  IF auth.uid() IS NOT NULL THEN
    v_role := public.auth_role();
    IF v_role NOT IN ('SUPER_ADMIN', 'SHOWROOM_ADMIN', 'DISPATCH_OFFICER') THEN
      RAISE EXCEPTION 'Unauthorized: only Showroom HQ admins or dispatch officers can dispatch shipments.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF p_idempotency_key IS NULL OR TRIM(p_idempotency_key) = '' THEN
    RAISE EXCEPTION 'idempotency_key is required for dispatch_shipment.';
  END IF;

  SELECT * INTO v_existing_manifest
  FROM public.dispatch_manifests
  WHERE idempotency_key = p_idempotency_key;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'status', 'DUPLICATE_IGNORED',
      'manifest_id', v_existing_manifest.id,
      'manifest_number', v_existing_manifest.manifest_number,
      'total_items_count', v_existing_manifest.total_items_count,
      'total_dispatched_value', v_existing_manifest.total_dispatched_value
    );
  END IF;

  IF jsonb_typeof(p_barcodes) <> 'array' OR jsonb_array_length(p_barcodes) = 0 THEN
    RAISE EXCEPTION 'At least one barcode must be provided to dispatch a shipment.';
  END IF;

  SELECT * INTO v_from_org FROM public.organizations WHERE id = p_from_org_id AND deleted_at IS NULL;
  SELECT * INTO v_to_org FROM public.organizations WHERE id = p_to_org_id AND deleted_at IS NULL AND is_active = true;

  IF v_from_org.id IS NULL OR v_to_org.id IS NULL THEN
    RAISE EXCEPTION 'Invalid origin or destination organization.';
  END IF;

  v_manifest_number := 'MNF-' || to_char(now(), 'YYYYMMDD') || '-' || UPPER(SUBSTRING(gen_random_uuid()::text FROM 1 FOR 6));

  INSERT INTO public.dispatch_manifests (
    manifest_number, from_org_id, to_org_id, target_province_id,
    settlement_mode, status, transporter_name, vehicle_number,
    driver_name, driver_phone, waybill_number, dispatched_by,
    dispatched_at, notes, idempotency_key
  ) VALUES (
    v_manifest_number, p_from_org_id, p_to_org_id, v_to_org.province_id,
    v_to_org.settlement_mode, 'IN_TRANSIT', p_transporter_name, p_vehicle_number,
    p_driver_name, p_driver_phone, p_waybill_number, auth.uid(),
    now(), p_notes, p_idempotency_key
  )
  RETURNING id INTO v_manifest_id;

  v_tier := COALESCE(v_to_org.default_price_tier, 'WHOLESALE');

  FOR v_elem IN SELECT * FROM jsonb_array_elements(p_barcodes) LOOP
    v_scanned_code := TRIM(v_elem->>'barcode');
    v_requested_qty := NULLIF((v_elem->>'quantity')::integer, 0);

    SELECT * INTO v_scanned_row
    FROM public.barcode_registry
    WHERE barcode_string = v_scanned_code
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Barcode % does not exist in registry.', v_scanned_code;
    END IF;

    IF v_scanned_row.current_holder_org_id <> p_from_org_id THEN
      RAISE EXCEPTION 'Barcode % is currently held by another organization, not origin %.', v_scanned_code, p_from_org_id;
    END IF;

    IF v_scanned_row.status NOT IN ('IN_SHOWROOM', 'GENERATED', 'RETURNED') THEN
      RAISE EXCEPTION 'Barcode % is not dispatchable (current status: %).', v_scanned_code, v_scanned_row.status;
    END IF;

    IF v_scanned_row.barcode_type = 'MASTER_CARTON' THEN
      UPDATE public.barcode_registry
      SET status = 'IN_TRANSIT',
          current_holder_org_id = p_to_org_id,
          current_manifest_id = v_manifest_id
      WHERE id = v_scanned_row.id;

      FOR v_unit_row IN v_child_cursor(v_scanned_row.id) LOOP
        IF v_unit_row.id = ANY(v_processed_ids) THEN
          CONTINUE;
        END IF;
        v_processed_ids := array_append(v_processed_ids, v_unit_row.id);

        v_dispatch_qty := v_unit_row.remaining_quantity;

        SELECT unit_price INTO v_unit_price
        FROM public.product_price_tiers
        WHERE product_id = v_unit_row.product_id AND tier = v_tier AND is_active = true
        LIMIT 1;

        IF v_unit_price IS NULL THEN
          SELECT unit_price INTO v_unit_price
          FROM public.product_price_tiers
          WHERE product_id = v_unit_row.product_id AND tier = 'WHOLESALE' AND is_active = true
          LIMIT 1;
        END IF;
        v_unit_price := COALESCE(v_unit_price, 0.00);

        UPDATE public.barcode_registry
        SET status = 'IN_TRANSIT',
            current_holder_org_id = p_to_org_id,
            current_manifest_id = v_manifest_id
        WHERE id = v_unit_row.id;

        INSERT INTO public.dispatch_manifest_items (
          manifest_id, barcode_id, pack_barcode_id, product_id,
          price_tier_applied, unit_price, dispatched_qty, status
        ) VALUES (
          v_manifest_id, v_unit_row.id, v_scanned_row.id, v_unit_row.product_id,
          v_tier, v_unit_price, v_dispatch_qty, 'DISPATCHED'
        );

        INSERT INTO public.inventory_ledger_events (
          idempotency_key, org_id, counterparty_org_id, product_id, barcode_id,
          event_type, quantity_delta, unit_valuation, reference_type, reference_id,
          performed_by, metadata
        ) VALUES (
          p_idempotency_key || '-OUT-' || v_unit_row.id::text,
          p_from_org_id, p_to_org_id, v_unit_row.product_id, v_unit_row.id,
          'DISPATCH_OUT', -v_dispatch_qty, v_unit_price,
          'DISPATCH_MANIFEST', v_manifest_id, auth.uid(),
          jsonb_build_object('manifest_number', v_manifest_number, 'pack_barcode_id', v_scanned_row.id)
        );

        v_total_items := v_total_items + v_dispatch_qty;
        v_total_value := v_total_value + (v_dispatch_qty * v_unit_price);
      END LOOP;
    ELSE
      IF v_scanned_row.id = ANY(v_processed_ids) THEN
        CONTINUE;
      END IF;
      v_processed_ids := array_append(v_processed_ids, v_scanned_row.id);

      IF v_scanned_row.tracking_mode = 'SERIALIZED' THEN
        v_dispatch_qty := 1;
        IF v_requested_qty IS NOT NULL AND v_requested_qty <> 1 THEN
          RAISE EXCEPTION 'Serialized barcode % must be dispatched with quantity 1.', v_scanned_code;
        END IF;
      ELSE
        v_dispatch_qty := COALESCE(v_requested_qty, v_scanned_row.remaining_quantity);
        IF v_dispatch_qty <= 0 OR v_dispatch_qty > v_scanned_row.remaining_quantity THEN
          RAISE EXCEPTION 'Requested qty % exceeds remaining qty % for batch barcode %.',
            v_dispatch_qty, v_scanned_row.remaining_quantity, v_scanned_code;
        END IF;
      END IF;

      SELECT unit_price INTO v_unit_price
      FROM public.product_price_tiers
      WHERE product_id = v_scanned_row.product_id AND tier = v_tier AND is_active = true
      LIMIT 1;

      IF v_unit_price IS NULL THEN
        SELECT unit_price INTO v_unit_price
        FROM public.product_price_tiers
        WHERE product_id = v_scanned_row.product_id AND tier = 'WHOLESALE' AND is_active = true
        LIMIT 1;
      END IF;
      v_unit_price := COALESCE(v_unit_price, 0.00);

      -- Handle partial lot dispatch cleanly by splitting out a transit lot barcode
      IF v_scanned_row.tracking_mode = 'BATCH_QUANTITY' AND v_dispatch_qty < v_scanned_row.remaining_quantity THEN
        UPDATE public.barcode_registry
        SET remaining_quantity = remaining_quantity - v_dispatch_qty
        WHERE id = v_scanned_row.id;

        SELECT COUNT(*) INTO v_split_count
        FROM public.barcode_registry
        WHERE batch_id = v_scanned_row.batch_id
          AND sku_code = v_scanned_row.sku_code
          AND unit_or_lot_id LIKE (v_scanned_row.unit_or_lot_id || 'D%');

        v_split_unit_id := v_scanned_row.unit_or_lot_id || 'D' || (v_split_count + 1)::text;
        v_split_raw := format('SRA-%s-%s-%s-%s', v_scanned_row.province_code, v_scanned_row.batch_id, v_scanned_row.sku_code, v_split_unit_id);
        v_split_hmac := public.compute_barcode_hmac(v_split_raw);
        v_split_barcode := v_split_raw || '-' || v_split_hmac;
        v_split_qr := jsonb_build_object(
          'v', 1, 'type', 'BATCH_LOT', 'b', v_split_barcode,
          'sku', v_scanned_row.sku_code, 'batch', v_scanned_row.batch_id,
          'qty', v_dispatch_qty, 'split_from', v_scanned_code
        )::text;

        INSERT INTO public.barcode_registry (
          barcode_string, qr_signed_payload, barcode_type, tracking_mode, product_id,
          province_code, batch_id, sku_code, unit_or_lot_id, hmac_checksum,
          initial_quantity, remaining_quantity, status, current_holder_org_id,
          current_manifest_id, manufactured_at, expires_at, created_by
        ) VALUES (
          v_split_barcode, v_split_qr, 'BATCH_LOT', 'BATCH_QUANTITY', v_scanned_row.product_id,
          v_scanned_row.province_code, v_scanned_row.batch_id, v_scanned_row.sku_code,
          v_split_unit_id, v_split_hmac, v_dispatch_qty, v_dispatch_qty,
          'IN_TRANSIT', p_to_org_id, v_manifest_id,
          v_scanned_row.manufactured_at, v_scanned_row.expires_at, auth.uid()
        )
        RETURNING id INTO v_target_barcode_id;
      ELSE
        v_target_barcode_id := v_scanned_row.id;
        UPDATE public.barcode_registry
        SET status = 'IN_TRANSIT',
            current_holder_org_id = p_to_org_id,
            current_manifest_id = v_manifest_id
        WHERE id = v_target_barcode_id;
      END IF;

      INSERT INTO public.dispatch_manifest_items (
        manifest_id, barcode_id, pack_barcode_id, product_id,
        price_tier_applied, unit_price, dispatched_qty, status
      ) VALUES (
        v_manifest_id, v_target_barcode_id, v_scanned_row.parent_pack_barcode_id,
        v_scanned_row.product_id, v_tier, v_unit_price, v_dispatch_qty, 'DISPATCHED'
      );

      INSERT INTO public.inventory_ledger_events (
        idempotency_key, org_id, counterparty_org_id, product_id, barcode_id,
        event_type, quantity_delta, unit_valuation, reference_type, reference_id,
        performed_by, metadata
      ) VALUES (
        p_idempotency_key || '-OUT-' || v_target_barcode_id::text,
        p_from_org_id, p_to_org_id, v_scanned_row.product_id, v_target_barcode_id,
        'DISPATCH_OUT', -v_dispatch_qty, v_unit_price,
        'DISPATCH_MANIFEST', v_manifest_id, auth.uid(),
        jsonb_build_object('manifest_number', v_manifest_number)
      );

      v_total_items := v_total_items + v_dispatch_qty;
      v_total_value := v_total_value + (v_dispatch_qty * v_unit_price);
    END IF;
  END LOOP;

  IF v_total_items = 0 THEN
    RAISE EXCEPTION 'No dispatchable items resolved from provided barcodes.';
  END IF;

  UPDATE public.dispatch_manifests
  SET total_items_count = v_total_items,
      total_dispatched_value = v_total_value
  WHERE id = v_manifest_id;

  -- Post dispatch exposure to financial ledger
  INSERT INTO public.financial_settlements_ledger (
    idempotency_key, shop_org_id, counterparty_org_id, entry_type,
    dispatched_value_delta, unsold_inventory_value_delta, payable_debit_delta,
    reference_type, reference_id, description, recorded_by
  ) VALUES (
    p_idempotency_key || '-FIN-EXP',
    p_to_org_id, p_from_org_id, 'DISPATCH_EXPOSURE_DEBIT',
    v_total_value, v_total_value, 0.00,
    'DISPATCH_MANIFEST', v_manifest_id,
    format('Dispatched manifest %s (%s units)', v_manifest_number, v_total_items),
    auth.uid()
  );

  -- For CREDIT_WHOLESALE shops, payable liability accrues immediately on dispatch
  IF v_to_org.settlement_mode = 'CREDIT_WHOLESALE' THEN
    INSERT INTO public.financial_settlements_ledger (
      idempotency_key, shop_org_id, counterparty_org_id, entry_type,
      payable_debit_delta, reference_type, reference_id, description, recorded_by
    ) VALUES (
      p_idempotency_key || '-FIN-INV',
      p_to_org_id, p_from_org_id, 'CREDIT_WHOLESALE_INVOICE_DEBIT',
      v_total_value, 'DISPATCH_MANIFEST', v_manifest_id,
      format('Credit wholesale invoice for manifest %s', v_manifest_number),
      auth.uid()
    );
  END IF;

  RETURN jsonb_build_object(
    'status', 'DISPATCHED',
    'manifest_id', v_manifest_id,
    'manifest_number', v_manifest_number,
    'total_items_count', v_total_items,
    'total_dispatched_value', v_total_value,
    'settlement_mode', v_to_org.settlement_mode
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC 3: receive_shipment
-- Handles full, partial, Master Carton, damaged, and short-received items
-- with ledger events and financial discrepancy credits.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.receive_shipment(
  p_idempotency_key TEXT,
  p_manifest_id UUID,
  p_items JSONB,
  p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_role public.user_role;
  v_manifest public.dispatch_manifests%ROWTYPE;
  v_to_org public.organizations%ROWTYPE;
  v_elem JSONB;
  v_scanned_code TEXT;
  v_barcode public.barcode_registry%ROWTYPE;
  v_item public.dispatch_manifest_items%ROWTYPE;
  v_rec_qty INTEGER;
  v_dmg_qty INTEGER;
  v_sht_qty INTEGER;
  v_remaining_pending INTEGER;
  v_new_barcode_status public.barcode_status;
  v_item_status public.manifest_item_status;
  v_total_received_delta NUMERIC(14,2) := 0.00;
  v_total_damaged_delta NUMERIC(14,2) := 0.00;
  v_credit_adjustment NUMERIC(14,2) := 0.00;
  v_pending_count INTEGER;
  v_disputed_count INTEGER;
  v_new_manifest_status public.manifest_status;
  v_notes TEXT;
  v_pack_item RECORD;
BEGIN
  SELECT * INTO v_manifest
  FROM public.dispatch_manifests
  WHERE id = p_manifest_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Manifest % not found.', p_manifest_id;
  END IF;

  IF auth.uid() IS NOT NULL THEN
    v_role := public.auth_role();
    IF v_role IN ('SHOPKEEPER', 'SUB_DEALER') AND v_manifest.to_org_id <> public.auth_org_id() THEN
      RAISE EXCEPTION 'Unauthorized: cannot receive manifest belonging to another shop.'
        USING ERRCODE = '42501';
    ELSIF v_role = 'PROVINCE_MANAGER' AND v_manifest.target_province_id <> public.auth_province_id() THEN
      RAISE EXCEPTION 'Unauthorized: manifest belongs to a different province.'
        USING ERRCODE = '42501';
    ELSIF v_role NOT IN ('SUPER_ADMIN', 'SHOWROOM_ADMIN', 'DISPATCH_OFFICER', 'PROVINCE_MANAGER', 'SHOPKEEPER', 'SUB_DEALER') THEN
      RAISE EXCEPTION 'Unauthorized role for receiving shipments.' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF v_manifest.status IN ('RECEIVED', 'CANCELLED') THEN
    RETURN jsonb_build_object(
      'status', 'ALREADY_CLOSED',
      'manifest_id', v_manifest.id,
      'manifest_status', v_manifest.status
    );
  END IF;

  SELECT * INTO v_to_org FROM public.organizations WHERE id = v_manifest.to_org_id;

  FOR v_elem IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_scanned_code := TRIM(v_elem->>'barcode');
    v_notes := NULLIF(TRIM(v_elem->>'discrepancy_notes'), '');

    SELECT * INTO v_barcode
    FROM public.barcode_registry
    WHERE barcode_string = v_scanned_code
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Scanned barcode % not found.', v_scanned_code;
    END IF;

    -- Expand Master Carton scan into all pending items inside that carton
    IF v_barcode.barcode_type = 'MASTER_CARTON' THEN
      FOR v_pack_item IN
        SELECT dmi.*
        FROM public.dispatch_manifest_items dmi
        WHERE dmi.manifest_id = p_manifest_id
          AND dmi.pack_barcode_id = v_barcode.id
          AND dmi.status = 'DISPATCHED'
        FOR UPDATE
      LOOP
        v_rec_qty := v_pack_item.dispatched_qty - v_pack_item.received_qty - v_pack_item.damaged_qty - v_pack_item.short_qty;
        IF v_rec_qty <= 0 THEN
          CONTINUE;
        END IF;

        v_new_barcode_status := CASE WHEN v_to_org.org_type = 'SUB_DEALER' THEN 'AT_SUB_DEALER'::public.barcode_status ELSE 'AT_SHOPKEEPER'::public.barcode_status END;

        UPDATE public.barcode_registry
        SET status = v_new_barcode_status,
            current_holder_org_id = v_manifest.to_org_id
        WHERE id = v_pack_item.barcode_id;

        UPDATE public.dispatch_manifest_items
        SET received_qty = received_qty + v_rec_qty,
            status = 'RECEIVED',
            received_scan_at = now()
        WHERE id = v_pack_item.id;

        INSERT INTO public.inventory_ledger_events (
          idempotency_key, org_id, counterparty_org_id, product_id, barcode_id,
          event_type, quantity_delta, unit_valuation, reference_type, reference_id,
          performed_by, metadata
        ) VALUES (
          p_idempotency_key || '-REC-' || v_pack_item.barcode_id::text,
          v_manifest.to_org_id, v_manifest.from_org_id, v_pack_item.product_id, v_pack_item.barcode_id,
          'RECEIVE_IN', v_rec_qty, v_pack_item.unit_price,
          'DISPATCH_MANIFEST', p_manifest_id, auth.uid(),
          jsonb_build_object('manifest_number', v_manifest.manifest_number, 'via_pack', v_scanned_code)
        )
        ON CONFLICT (idempotency_key) DO NOTHING;

        v_total_received_delta := v_total_received_delta + (v_rec_qty * v_pack_item.unit_price);
      END LOOP;

      UPDATE public.barcode_registry
      SET status = CASE WHEN v_to_org.org_type = 'SUB_DEALER' THEN 'AT_SUB_DEALER'::public.barcode_status ELSE 'AT_SHOPKEEPER'::public.barcode_status END,
          current_holder_org_id = v_manifest.to_org_id
      WHERE id = v_barcode.id;

      CONTINUE;
    END IF;

    SELECT * INTO v_item
    FROM public.dispatch_manifest_items
    WHERE manifest_id = p_manifest_id AND barcode_id = v_barcode.id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Barcode % is not part of manifest %.', v_scanned_code, v_manifest.manifest_number;
    END IF;

    v_remaining_pending := v_item.dispatched_qty - v_item.received_qty - v_item.damaged_qty - v_item.short_qty;
    IF v_remaining_pending <= 0 THEN
      CONTINUE;
    END IF;

    v_rec_qty := COALESCE((v_elem->>'received_qty')::integer, v_remaining_pending);
    v_dmg_qty := COALESCE((v_elem->>'damaged_qty')::integer, 0);
    v_sht_qty := COALESCE((v_elem->>'short_qty')::integer, 0);

    IF v_rec_qty < 0 OR v_dmg_qty < 0 OR v_sht_qty < 0 OR (v_rec_qty + v_dmg_qty + v_sht_qty) > v_remaining_pending THEN
      RAISE EXCEPTION 'Invalid receive/damage/short quantities for barcode % (pending: %).',
        v_scanned_code, v_remaining_pending;
    END IF;

    IF v_rec_qty > 0 THEN
      v_new_barcode_status := CASE WHEN v_to_org.org_type = 'SUB_DEALER' THEN 'AT_SUB_DEALER'::public.barcode_status ELSE 'AT_SHOPKEEPER'::public.barcode_status END;
      UPDATE public.barcode_registry
      SET status = v_new_barcode_status,
          current_holder_org_id = v_manifest.to_org_id,
          remaining_quantity = CASE WHEN v_item.received_qty = 0 THEN v_rec_qty ELSE remaining_quantity + v_rec_qty END
      WHERE id = v_barcode.id;

      INSERT INTO public.inventory_ledger_events (
        idempotency_key, org_id, counterparty_org_id, product_id, barcode_id,
        event_type, quantity_delta, unit_valuation, reference_type, reference_id,
        performed_by, metadata
      ) VALUES (
        p_idempotency_key || '-REC-' || v_barcode.id::text,
        v_manifest.to_org_id, v_manifest.from_org_id, v_item.product_id, v_barcode.id,
        'RECEIVE_IN', v_rec_qty, v_item.unit_price,
        'DISPATCH_MANIFEST', p_manifest_id, auth.uid(),
        jsonb_build_object('manifest_number', v_manifest.manifest_number)
      )
      ON CONFLICT (idempotency_key) DO NOTHING;

      v_total_received_delta := v_total_received_delta + (v_rec_qty * v_item.unit_price);
    END IF;

    IF v_dmg_qty > 0 THEN
      IF v_rec_qty = 0 AND v_sht_qty = 0 THEN
        UPDATE public.barcode_registry
        SET status = 'DAMAGED',
            current_holder_org_id = v_manifest.to_org_id,
            remaining_quantity = 0
        WHERE id = v_barcode.id;
      END IF;

      INSERT INTO public.inventory_ledger_events (
        idempotency_key, org_id, counterparty_org_id, product_id, barcode_id,
        event_type, quantity_delta, unit_valuation, reference_type, reference_id,
        performed_by, metadata
      ) VALUES (
        p_idempotency_key || '-DMG-' || v_barcode.id::text,
        v_manifest.to_org_id, v_manifest.from_org_id, v_item.product_id, v_barcode.id,
        'DAMAGE_QUARANTINE', -v_dmg_qty, v_item.unit_price,
        'DISPATCH_MANIFEST', p_manifest_id, auth.uid(),
        jsonb_build_object('source', 'IN_TRANSIT', 'notes', v_notes)
      )
      ON CONFLICT (idempotency_key) DO NOTHING;

      v_total_damaged_delta := v_total_damaged_delta + (v_dmg_qty * v_item.unit_price);
      v_credit_adjustment := v_credit_adjustment + (v_dmg_qty * v_item.unit_price);
    END IF;

    IF v_sht_qty > 0 THEN
      IF v_rec_qty = 0 AND v_dmg_qty = 0 THEN
        UPDATE public.barcode_registry
        SET status = 'DISPUTED_IN_TRANSIT',
            remaining_quantity = 0
        WHERE id = v_barcode.id;
      END IF;

      INSERT INTO public.inventory_ledger_events (
        idempotency_key, org_id, counterparty_org_id, product_id, barcode_id,
        event_type, quantity_delta, unit_valuation, reference_type, reference_id,
        performed_by, metadata
      ) VALUES (
        p_idempotency_key || '-SHT-' || v_barcode.id::text,
        v_manifest.to_org_id, v_manifest.from_org_id, v_item.product_id, v_barcode.id,
        'ADJUSTMENT', -v_sht_qty, v_item.unit_price,
        'DISPATCH_MANIFEST', p_manifest_id, auth.uid(),
        jsonb_build_object('source', 'IN_TRANSIT', 'reason', 'SHORT_RECEIVED', 'notes', v_notes)
      )
      ON CONFLICT (idempotency_key) DO NOTHING;

      v_total_damaged_delta := v_total_damaged_delta + (v_sht_qty * v_item.unit_price);
      v_credit_adjustment := v_credit_adjustment + (v_sht_qty * v_item.unit_price);
    END IF;

    v_item_status := CASE
      WHEN (v_item.damaged_qty + v_dmg_qty) > 0 THEN 'DAMAGED_IN_TRANSIT'::public.manifest_item_status
      WHEN (v_item.short_qty + v_sht_qty) > 0 THEN 'SHORT_RECEIVED'::public.manifest_item_status
      ELSE 'RECEIVED'::public.manifest_item_status
    END;

    UPDATE public.dispatch_manifest_items
    SET received_qty = received_qty + v_rec_qty,
        damaged_qty = damaged_qty + v_dmg_qty,
        short_qty = short_qty + v_sht_qty,
        status = v_item_status,
        received_scan_at = now(),
        discrepancy_notes = COALESCE(v_notes, discrepancy_notes)
    WHERE id = v_item.id;
  END LOOP;

  IF v_credit_adjustment > 0 THEN
    INSERT INTO public.financial_settlements_ledger (
      idempotency_key, shop_org_id, counterparty_org_id, entry_type,
      dispatched_value_delta, unsold_inventory_value_delta, payable_debit_delta,
      reference_type, reference_id, description, recorded_by
    ) VALUES (
      p_idempotency_key || '-DMG-CRED',
      v_manifest.to_org_id, v_manifest.from_org_id, 'DAMAGE_CLAIM_CREDIT',
      -v_credit_adjustment, -v_credit_adjustment,
      CASE WHEN v_manifest.settlement_mode = 'CREDIT_WHOLESALE' THEN -v_credit_adjustment ELSE 0.00 END,
      'DISPATCH_MANIFEST', p_manifest_id,
      format('Transit damage/shortage credit on manifest %s', v_manifest.manifest_number),
      auth.uid()
    )
    ON CONFLICT (idempotency_key) DO NOTHING;
  END IF;

  SELECT
    COUNT(*) FILTER (WHERE (dispatched_qty - received_qty - damaged_qty - short_qty) > 0),
    COUNT(*) FILTER (WHERE damaged_qty > 0 OR short_qty > 0)
  INTO v_pending_count, v_disputed_count
  FROM public.dispatch_manifest_items
  WHERE manifest_id = p_manifest_id;

  v_new_manifest_status := CASE
    WHEN v_pending_count > 0 THEN 'PARTIALLY_RECEIVED'::public.manifest_status
    WHEN v_disputed_count > 0 THEN 'DISPUTED'::public.manifest_status
    ELSE 'RECEIVED'::public.manifest_status
  END;

  UPDATE public.dispatch_manifests
  SET status = v_new_manifest_status,
      total_received_value = total_received_value + v_total_received_delta,
      total_damaged_value = total_damaged_value + v_total_damaged_delta,
      received_by = COALESCE(received_by, auth.uid()),
      received_at = CASE WHEN v_pending_count = 0 THEN now() ELSE received_at END,
      notes = COALESCE(p_notes, notes)
  WHERE id = p_manifest_id;

  RETURN jsonb_build_object(
    'status', v_new_manifest_status,
    'manifest_id', p_manifest_id,
    'manifest_number', v_manifest.manifest_number,
    'received_value_added', v_total_received_delta,
    'damaged_short_value', v_total_damaged_delta,
    'pending_items_remaining', v_pending_count
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC 4: process_offline_sales_batch
-- Replays offline IndexedDB sales & sub-dealer allocations in chronological
-- sold_at_device order with idempotency and auto-receive-on-sale protection.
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
  v_hq_org_id UUID;
  v_sale JSONB;
  v_existing_tx_id UUID;
  v_tx_id UUID;
  v_item JSONB;
  v_barcode public.barcode_registry%ROWTYPE;
  v_qty INTEGER;
  v_base_price NUMERIC(14,2);
  v_sold_price NUMERIC(14,2);
  v_disc_unit NUMERIC(14,2);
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

  SELECT id INTO v_hq_org_id
  FROM public.organizations
  WHERE org_type = 'SHOWROOM_HQ' AND deleted_at IS NULL
  ORDER BY created_at ASC
  LIMIT 1;

  v_counterparty_id := COALESCE(v_seller_org.parent_org_id, v_hq_org_id, p_seller_org_id);

  FOR v_sale IN
    SELECT elem
    FROM jsonb_array_elements(p_sales) AS elem
    ORDER BY (elem->>'sold_at_device')::timestamptz ASC
  LOOP
    v_idem_key := v_sale->>'idempotency_key';

    SELECT id INTO v_existing_tx_id
    FROM public.sales_transactions
    WHERE idempotency_key = v_idem_key;

    IF FOUND THEN
      v_duplicate_count := v_duplicate_count + 1;
      v_results := v_results || jsonb_build_array(jsonb_build_object(
        'idempotency_key', v_idem_key,
        'status', 'DUPLICATE_IGNORED',
        'transaction_id', v_existing_tx_id
      ));
      CONTINUE;
    END IF;

    BEGIN
      v_is_sub_alloc := COALESCE((v_sale->>'is_sub_dealer_allocation')::boolean, false);
      v_sale_tier := (v_sale->>'sale_tier')::public.price_tier;
      v_buyer_org_id := NULLIF(v_sale->>'buyer_org_id', '')::UUID;
      v_tx_subtotal := 0.00;
      v_tx_settlement_total := 0.00;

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

        SELECT * INTO v_barcode
        FROM public.barcode_registry
        WHERE barcode_string = TRIM(v_item->>'barcode')
        FOR UPDATE;

        IF NOT FOUND THEN
          RAISE EXCEPTION 'Barcode % not found.', v_item->>'barcode';
        END IF;

        IF v_barcode.barcode_type = 'MASTER_CARTON' THEN
          RAISE EXCEPTION 'Cannot sell Master Carton % directly at POS; scan unit or lot barcodes inside.', v_barcode.barcode_string;
        END IF;

        -- Auto-Receive-on-Sale Guard: handle items sold offline before manifest closed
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
              'DISPATCH_MANIFEST', v_open_manifest.id, auth.uid(),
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
          RAISE EXCEPTION 'Barcode % is not held by seller org %.', v_barcode.barcode_string, p_seller_org_id;
        END IF;

        IF v_barcode.status NOT IN ('AT_SHOPKEEPER', 'AT_SUB_DEALER') THEN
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

        -- Determine settlement unit cost from manifest dispatch OR parent sub-allocation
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
          SELECT unit_price INTO v_settlement_cost
          FROM public.product_price_tiers
          WHERE product_id = v_barcode.product_id AND tier = 'WHOLESALE' AND is_active = true
          LIMIT 1;
          v_settlement_cost := COALESCE(v_settlement_cost, v_sold_price);
          v_counterparty_id := COALESCE(v_seller_org.parent_org_id, v_hq_org_id, p_seller_org_id);
        END IF;

        -- Update barcode remaining quantity and lifecycle status (splitting lot on partial sub-dealer allocation)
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
          v_inv_event, -v_qty, v_settlement_cost,
          'SALE_TRANSACTION', v_tx_id, auth.uid(),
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
            'SALE_TRANSACTION', v_tx_id, auth.uid(),
            jsonb_build_object('allocated_from', p_seller_org_id)
          );
        END IF;

        v_tx_subtotal := v_tx_subtotal + v_line_total;
        v_tx_settlement_total := v_tx_settlement_total + (v_qty * v_settlement_cost);
      END LOOP;

      UPDATE public.sales_transactions
      SET subtotal_amount = v_tx_subtotal,
          total_amount = GREATEST(0.00, v_tx_subtotal - discount_amount + tax_amount),
          showroom_settlement_total = v_tx_settlement_total
      WHERE id = v_tx_id;

      -- Update Showroom Financial Liability Ledger (Realized Sales vs Unsold Exposure)
      IF v_counterparty_id <> p_seller_org_id AND v_tx_settlement_total > 0 THEN
        INSERT INTO public.financial_settlements_ledger (
          idempotency_key, shop_org_id, counterparty_org_id, entry_type,
          realized_sold_value_delta, unsold_inventory_value_delta, payable_debit_delta,
          reference_type, reference_id, description, recorded_by, occurred_at
        ) VALUES (
          v_idem_key || '-FIN-SALE',
          p_seller_org_id, v_counterparty_id,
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

      -- Track Sub-Dealer payable to parent Shopkeeper if allocated to a registered Sub-Dealer org
      IF v_is_sub_alloc AND v_buyer_org_id IS NOT NULL AND v_tx_subtotal > 0 THEN
        SELECT * INTO v_buyer_org FROM public.organizations WHERE id = v_buyer_org_id;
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
-- RPC 5: record_payment_collection & verify_payment_collection
-- Two-step payment collection & Showroom verification workflow.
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
  v_collection_id UUID;
  v_collection_no TEXT;
BEGIN
  SELECT * INTO v_existing
  FROM public.payment_collections
  WHERE idempotency_key = p_idempotency_key;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'status', 'DUPLICATE_IGNORED',
      'collection_id', v_existing.id,
      'collection_number', v_existing.collection_number,
      'verification_status', v_existing.status
    );
  END IF;

  SELECT * INTO v_payer_org FROM public.organizations WHERE id = p_payer_org_id AND deleted_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payer organization % not found.', p_payer_org_id;
  END IF;

  IF auth.uid() IS NOT NULL THEN
    v_role := public.auth_role();
    IF v_role IN ('SHOPKEEPER', 'SUB_DEALER') AND p_payer_org_id <> public.auth_org_id() AND p_receiver_org_id <> public.auth_org_id() THEN
      RAISE EXCEPTION 'Unauthorized: cannot record payment for unrelated organizations.' USING ERRCODE = '42501';
    ELSIF v_role = 'PROVINCE_MANAGER' AND v_payer_org.province_id <> public.auth_province_id() THEN
      RAISE EXCEPTION 'Unauthorized: payer organization is outside your assigned province.' USING ERRCODE = '42501';
    END IF;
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
    );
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
-- Function Execution Grants
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.compute_barcode_hmac(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.generate_barcode_batch(UUID, UUID, TEXT, TEXT, INTEGER, NUMERIC, BOOLEAN, DATE, DATE, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.dispatch_shipment(TEXT, UUID, UUID, JSONB, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.receive_shipment(TEXT, UUID, JSONB, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.process_offline_sales_batch(UUID, JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.record_payment_collection(TEXT, UUID, UUID, NUMERIC, public.payment_method, TEXT, TEXT, DATE, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.verify_payment_collection(UUID, public.payment_verification_status, TEXT) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.compute_barcode_hmac(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.generate_barcode_batch(UUID, UUID, TEXT, TEXT, INTEGER, NUMERIC, BOOLEAN, DATE, DATE, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.dispatch_shipment(TEXT, UUID, UUID, JSONB, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.receive_shipment(TEXT, UUID, JSONB, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.process_offline_sales_batch(UUID, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_payment_collection(TEXT, UUID, UUID, NUMERIC, public.payment_method, TEXT, TEXT, DATE, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.verify_payment_collection(UUID, public.payment_verification_status, TEXT) TO authenticated;

-- ============================================================================
-- Phase 1 / Migration 005: Nepal 7-Province Geographic, Org & Catalog Seed Data
-- Showroom A Enterprise ERP (Multi-Tenant, Offline-First, Ledger-Backed)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. All 7 Provinces of Nepal
-- ----------------------------------------------------------------------------
INSERT INTO public.provinces (id, code, name_en, name_np, capital_en) VALUES
  (1, 'KOS', 'Koshi Province', 'कोशी प्रदेश', 'Biratnagar'),
  (2, 'MAD', 'Madhesh Province', 'मधेश प्रदेश', 'Janakpur'),
  (3, 'BAG', 'Bagmati Province', 'बागमती प्रदेश', 'Hetauda'),
  (4, 'GAN', 'Gandaki Province', 'गण्डकी प्रदेश', 'Pokhara'),
  (5, 'LUM', 'Lumbini Province', 'लुम्बिनी प्रदेश', 'Deukhuri'),
  (6, 'KAR', 'Karnali Province', 'कर्णाली प्रदेश', 'Birendranagar'),
  (7, 'SUD', 'Sudurpashchim Province', 'सुदूरपश्चिम प्रदेश', 'Godawari')
ON CONFLICT (id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 2. Key Districts & Regional Municipalities across all 7 Provinces
-- ----------------------------------------------------------------------------
INSERT INTO public.locations (id, province_id, parent_location_id, location_type, code, name_en, name_np) VALUES
  ('10000000-0000-4000-8000-000000000101', 1, NULL, 'DISTRICT', 'NP-KOS-MOR', 'Morang', 'मोरङ'),
  ('10000000-0000-4000-8000-000000000102', 1, '10000000-0000-4000-8000-000000000101', 'MUNICIPALITY', 'NP-KOS-BRT', 'Biratnagar Metropolitan', 'विराटनगर महानगरपालिका'),
  ('10000000-0000-4000-8000-000000000201', 2, NULL, 'DISTRICT', 'NP-MAD-PAR', 'Parsa', 'पर्सा'),
  ('10000000-0000-4000-8000-000000000202', 2, '10000000-0000-4000-8000-000000000201', 'MUNICIPALITY', 'NP-MAD-BRG', 'Birgunj Metropolitan', 'वीरगन्ज महानगरपालिका'),
  ('10000000-0000-4000-8000-000000000301', 3, NULL, 'DISTRICT', 'NP-BAG-KTM', 'Kathmandu', 'काठमाडौं'),
  ('10000000-0000-4000-8000-000000000302', 3, '10000000-0000-4000-8000-000000000301', 'MUNICIPALITY', 'NP-BAG-KMC', 'Kathmandu Metropolitan', 'काठमाडौं महानगरपालिका'),
  ('10000000-0000-4000-8000-000000000303', 3, NULL, 'DISTRICT', 'NP-BAG-CHT', 'Chitwan', 'चितवन'),
  ('10000000-0000-4000-8000-000000000304', 3, '10000000-0000-4000-8000-000000000303', 'MUNICIPALITY', 'NP-BAG-BHR', 'Bharatpur Metropolitan', 'भरतपुर महानगरपालिका'),
  ('10000000-0000-4000-8000-000000000401', 4, NULL, 'DISTRICT', 'NP-GAN-KAS', 'Kaski', 'कास्की'),
  ('10000000-0000-4000-8000-000000000402', 4, '10000000-0000-4000-8000-000000000401', 'MUNICIPALITY', 'NP-GAN-PKR', 'Pokhara Metropolitan', 'पोखरा महानगरपालिका'),
  ('10000000-0000-4000-8000-000000000501', 5, NULL, 'DISTRICT', 'NP-LUM-RUP', 'Rupandehi', 'रूपन्देही'),
  ('10000000-0000-4000-8000-000000000502', 5, '10000000-0000-4000-8000-000000000501', 'MUNICIPALITY', 'NP-LUM-BTL', 'Butwal Sub-Metropolitan', 'बुटवल उपमहानगरपालिका'),
  ('10000000-0000-4000-8000-000000000601', 6, NULL, 'DISTRICT', 'NP-KAR-SUR', 'Surkhet', 'सुर्खेत'),
  ('10000000-0000-4000-8000-000000000602', 6, '10000000-0000-4000-8000-000000000601', 'MUNICIPALITY', 'NP-KAR-BIR', 'Birendranagar Municipality', 'वीरेन्द्रनगर नगरपालिका'),
  ('10000000-0000-4000-8000-000000000701', 7, NULL, 'DISTRICT', 'NP-SUD-KAI', 'Kailali', 'कैलाली'),
  ('10000000-0000-4000-8000-000000000702', 7, '10000000-0000-4000-8000-000000000701', 'MUNICIPALITY', 'NP-SUD-DHG', 'Dhangadhi Sub-Metropolitan', 'धनगढी उपमहानगरपालिका')
ON CONFLICT (code) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 3. Showroom A HQ, Regional Shopkeepers & Sub-Dealers
-- ----------------------------------------------------------------------------
INSERT INTO public.organizations (
  id, code, name, org_type, parent_org_id, province_id, location_id,
  pan_vat_number, contact_person, phone, address_detail,
  settlement_mode, default_price_tier, credit_limit
) VALUES
  (
    '20000000-0000-4000-8000-000000000001',
    'SRA-HQ-001',
    'Showroom A Central Hub (Bagmati HQ)',
    'SHOWROOM_HQ',
    NULL,
    3,
    '10000000-0000-4000-8000-000000000302',
    '601234567',
    'Central Dispatch Desk',
    '+977-01-5550100',
    'Tripureshwor Trade Center, Kathmandu',
    'CONSIGNMENT',
    'WHOLESALE',
    0.00
  ),
  (
    '20000000-0000-4000-8000-000000000101',
    'SHP-KOS-001',
    'Koshi Valley Distributors',
    'SHOPKEEPER',
    '20000000-0000-4000-8000-000000000001',
    1,
    '10000000-0000-4000-8000-000000000102',
    '602111222',
    'Ramesh Adhikari',
    '+977-9852011223',
    'Main Road, Biratnagar-07',
    'CONSIGNMENT',
    'WHOLESALE',
    1500000.00
  ),
  (
    '20000000-0000-4000-8000-000000000201',
    'SHP-MAD-001',
    'Madhesh Trade Link',
    'SHOPKEEPER',
    '20000000-0000-4000-8000-000000000001',
    2,
    '10000000-0000-4000-8000-000000000202',
    '603222333',
    'Suresh Sah',
    '+977-9855022334',
    'Adarsha Nagar, Birgunj-10',
    'CREDIT_WHOLESALE',
    'WHOLESALE',
    2500000.00
  ),
  (
    '20000000-0000-4000-8000-000000000301',
    'SHP-BAG-001',
    'Narayani Electronics & Supply',
    'SHOPKEEPER',
    '20000000-0000-4000-8000-000000000001',
    3,
    '10000000-0000-4000-8000-000000000304',
    '604333444',
    'Bikash Shrestha',
    '+977-9855033445',
    'Pulchowk, Bharatpur-03',
    'CONSIGNMENT',
    'WHOLESALE',
    1200000.00
  ),
  (
    '20000000-0000-4000-8000-000000000401',
    'SHP-GAN-001',
    'Annapurna Regional Depot',
    'SHOPKEEPER',
    '20000000-0000-4000-8000-000000000001',
    4,
    '10000000-0000-4000-8000-000000000402',
    '605444555',
    'Dipendra Gurung',
    '+977-9856044556',
    'Chipledhunga, Pokhara-04',
    'CONSIGNMENT',
    'WHOLESALE',
    1800000.00
  ),
  (
    '20000000-0000-4000-8000-000000000501',
    'SHP-LUM-001',
    'Lumbini Highway Mart',
    'SHOPKEEPER',
    '20000000-0000-4000-8000-000000000001',
    5,
    '10000000-0000-4000-8000-000000000502',
    '606555666',
    'Prakash Gyawali',
    '+977-9857055667',
    'Traffic Chowk, Butwal-06',
    'HYBRID',
    'WHOLESALE',
    2000000.00
  ),
  (
    '20000000-0000-4000-8000-000000000601',
    'SHP-KAR-001',
    'Karnali Highland Enterprises',
    'SHOPKEEPER',
    '20000000-0000-4000-8000-000000000001',
    6,
    '10000000-0000-4000-8000-000000000602',
    '607666777',
    'Nabin Thapa',
    '+977-9858066778',
    'Birendra Chowk, Birendranagar-06',
    'CONSIGNMENT',
    'WHOLESALE',
    1000000.00
  ),
  (
    '20000000-0000-4000-8000-000000000701',
    'SHP-SUD-001',
    'Seti Mahakali Suppliers',
    'SHOPKEEPER',
    '20000000-0000-4000-8000-000000000001',
    7,
    '10000000-0000-4000-8000-000000000702',
    '608777888',
    'Harish Joshi',
    '+977-9858477889',
    'Chauraha, Dhangadhi-02',
    'CONSIGNMENT',
    'WHOLESALE',
    1100000.00
  ),
  (
    '20000000-0000-4000-8000-000000000602',
    'SUB-KAR-001',
    'Jumla Bazaar Sub-Dealer',
    'SUB_DEALER',
    '20000000-0000-4000-8000-000000000601',
    6,
    '10000000-0000-4000-8000-000000000602',
    '607999111',
    'Kamal Rokaya',
    '+977-9848311220',
    'Khalanga Bazaar, Jumla',
    'CONSIGNMENT',
    'SUB_DEALER',
    400000.00
  )
ON CONFLICT (code) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 4. Sample Products (SERIALIZED & BATCH_QUANTITY) & Multi-Tier Pricing (NPR)
-- ----------------------------------------------------------------------------
INSERT INTO public.products (
  id, sku_code, name, category, brand, unit_of_measure, tracking_mode, tax_rate_pct, reorder_level, specifications
) VALUES
  (
    '30000000-0000-4000-8000-000000000001',
    'INV2KVA',
    'Himalayan SineWave Inverter 2KVA',
    'Power Backup',
    'HimalayanVolt',
    'UNIT',
    'SERIALIZED',
    13.00,
    15,
    '{"capacity":"2000VA","warranty_months":24,"voltage":"24V"}'::jsonb
  ),
  (
    '30000000-0000-4000-8000-000000000002',
    'SOL330W',
    'Everest Mono PERC Solar Panel 330W',
    'Solar Energy',
    'EverestSun',
    'UNIT',
    'SERIALIZED',
    13.00,
    20,
    '{"wattage":"330W","cells":72,"warranty_years":10}'::jsonb
  ),
  (
    '30000000-0000-4000-8000-000000000003',
    'LED12W',
    'Bagmati Bright LED Bulb 12W (Box Pack)',
    'Lighting',
    'BagmatiLumen',
    'PCS',
    'BATCH_QUANTITY',
    13.00,
    100,
    '{"wattage":"12W","color_temp":"6500K","base":"B22"}'::jsonb
  ),
  (
    '30000000-0000-4000-8000-000000000004',
    'CBL25MM',
    'Copper Armoured Cable 2.5mm Coil (90m)',
    'Electrical Wiring',
    'NepalWire',
    'COIL',
    'BATCH_QUANTITY',
    13.00,
    30,
    '{"gauge":"2.5sqmm","length_m":90,"fire_retardant":true}'::jsonb
  )
ON CONFLICT (sku_code) DO NOTHING;

-- Pricing tiers (RETAIL, WHOLESALE, SUB_DEALER)
INSERT INTO public.product_price_tiers (product_id, tier, unit_price, min_quantity)
SELECT p.id, v.tier, v.price, v.min_qty
FROM public.products p
JOIN (
  VALUES
    ('INV2KVA', 'RETAIL'::public.price_tier,     28500.00, 1),
    ('INV2KVA', 'WHOLESALE'::public.price_tier,  24500.00, 1),
    ('INV2KVA', 'SUB_DEALER'::public.price_tier, 25800.00, 1),
    ('SOL330W', 'RETAIL'::public.price_tier,     16500.00, 1),
    ('SOL330W', 'WHOLESALE'::public.price_tier,  13800.00, 1),
    ('SOL330W', 'SUB_DEALER'::public.price_tier, 14600.00, 1),
    ('LED12W',  'RETAIL'::public.price_tier,       260.00, 1),
    ('LED12W',  'WHOLESALE'::public.price_tier,    185.00, 10),
    ('LED12W',  'SUB_DEALER'::public.price_tier,   210.00, 5),
    ('CBL25MM', 'RETAIL'::public.price_tier,      4200.00, 1),
    ('CBL25MM', 'WHOLESALE'::public.price_tier,   3450.00, 1),
    ('CBL25MM', 'SUB_DEALER'::public.price_tier,  3750.00, 1)
) AS v(sku, tier, price, min_qty)
  ON p.sku_code = v.sku
WHERE NOT EXISTS (
  SELECT 1 FROM public.product_price_tiers ppt
  WHERE ppt.product_id = p.id AND ppt.tier = v.tier AND ppt.is_active = true
);

-- ----------------------------------------------------------------------------
-- 5. Initial Showroom A HQ Stock Batch (Idempotent)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  PERFORM public.generate_barcode_batch(
    '30000000-0000-4000-8000-000000000001'::uuid,
    '20000000-0000-4000-8000-000000000001'::uuid,
    'BAG',
    'B2611',
    10,
    24500.00,
    true,
    CURRENT_DATE,
    NULL,
    'SEED-INIT-INV2KVA-B2611'
  );

  PERFORM public.generate_barcode_batch(
    '30000000-0000-4000-8000-000000000003'::uuid,
    '20000000-0000-4000-8000-000000000001'::uuid,
    'BAG',
    'B2611',
    200,
    185.00,
    false,
    CURRENT_DATE,
    NULL,
    'SEED-INIT-LED12W-B2611'
  );
END $$;

-- ============================================================================
-- Migration 006: Single Super Admin & Single Central Showroom HQ Constraints
-- Central Showroom Enterprise ERP
-- ============================================================================

-- Guarantee strictly ONE SUPER_ADMIN role across the entire system
CREATE UNIQUE INDEX IF NOT EXISTS idx_user_roles_single_super_admin
  ON public.user_roles(role)
  WHERE role = 'SUPER_ADMIN';

-- Guarantee strictly ONE active Central Showroom HQ organization
CREATE UNIQUE INDEX IF NOT EXISTS idx_organizations_single_showroom_hq
  ON public.organizations(org_type)
  WHERE org_type = 'SHOWROOM_HQ' AND deleted_at IS NULL;

-- Normalize HQ display name from placeholder "Showroom A" to "Central Showroom HQ"
UPDATE public.organizations
SET name = 'Central Showroom HQ (Bagmati)'
WHERE code = 'SRA-HQ-001'
  AND org_type = 'SHOWROOM_HQ';

-- ============================================================================
-- Migration 007: RMA Returns, Customer Refunds & Damage Quarantine RPC
-- Central Showroom Enterprise ERP
-- ============================================================================

CREATE OR REPLACE FUNCTION public.process_inventory_return(
  p_idempotency_key TEXT,
  p_barcode TEXT,
  p_return_type TEXT, -- 'RETURN_TO_SHOWROOM' | 'RETURN_FROM_CUSTOMER' | 'DAMAGE_QUARANTINE'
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

  SELECT * INTO v_existing
  FROM public.inventory_ledger_events
  WHERE idempotency_key = p_idempotency_key || '-RET';

  IF FOUND THEN
    RETURN jsonb_build_object(
      'status', 'DUPLICATE_IGNORED',
      'barcode', p_barcode,
      'ledger_event_id', v_existing.id
    );
  END IF;

  v_clean_code := UPPER(TRIM(p_barcode));
  v_qty := GREATEST(1, COALESCE(p_quantity, 1));

  SELECT * INTO v_barcode
  FROM public.barcode_registry
  WHERE barcode_string = v_clean_code
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Barcode % not found in registry.', v_clean_code;
  END IF;

  IF v_barcode.barcode_type = 'MASTER_CARTON' THEN
    RAISE EXCEPTION 'Process returns using individual unit or lot barcodes rather than Master Carton %.', v_clean_code;
  END IF;

  SELECT * INTO v_shop_org FROM public.organizations WHERE id = v_barcode.current_holder_org_id;
  SELECT * INTO v_hq_org FROM public.organizations WHERE org_type = 'SHOWROOM_HQ' AND deleted_at IS NULL LIMIT 1;

  IF auth.uid() IS NOT NULL AND v_role = 'SHOPKEEPER' THEN
    IF v_barcode.current_holder_org_id <> public.auth_org_id() THEN
      RAISE EXCEPTION 'Shopkeepers may only process returns for barcodes held by their own shop.'
        USING ERRCODE = '42501';
    END IF;
  ELSIF auth.uid() IS NOT NULL AND v_role = 'PROVINCE_MANAGER' THEN
    IF v_shop_org.province_id <> public.auth_province_id() THEN
      RAISE EXCEPTION 'Province Managers may only process returns inside their assigned province.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  -- Resolve settlement unit cost
  SELECT dmi.unit_price, dm.from_org_id
  INTO v_unit_cost, v_counterparty_id
  FROM public.dispatch_manifest_items dmi
  JOIN public.dispatch_manifests dm ON dm.id = dmi.manifest_id
  WHERE dmi.barcode_id = v_barcode.id
  ORDER BY dmi.created_at DESC
  LIMIT 1;

  IF v_unit_cost IS NULL THEN
    SELECT unit_price INTO v_unit_cost
    FROM public.product_price_tiers
    WHERE product_id = v_barcode.product_id AND tier = 'WHOLESALE' AND is_active = true
    LIMIT 1;
  END IF;

  v_unit_cost := COALESCE(v_unit_cost, 0.00);
  v_counterparty_id := COALESCE(v_counterparty_id, v_shop_org.parent_org_id, v_hq_org.id);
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
      RAISE EXCEPTION 'Central Showroom HQ not found.';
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
      CASE WHEN p_is_defective THEN 'DAMAGE_QUARANTINE'::public.inventory_event_type ELSE 'RECEIVE_IN'::public.inventory_event_type END,
      CASE WHEN p_is_defective THEN -v_qty ELSE v_qty END,
      v_unit_cost, 'RMA_RETURN', v_barcode.id, auth.uid(),
      jsonb_build_object('source', 'IN_TRANSIT', 'defective', p_is_defective, 'reason', p_reason)
    );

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
        format('RMA return to Central Showroom (%s × %s)', v_qty, v_clean_code),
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

REVOKE ALL ON FUNCTION public.process_inventory_return(TEXT, TEXT, TEXT, INTEGER, BOOLEAN, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.process_inventory_return(TEXT, TEXT, TEXT, INTEGER, BOOLEAN, TEXT) TO authenticated;
