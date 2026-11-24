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
