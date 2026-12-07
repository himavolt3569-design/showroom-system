/**
 * Phase 1: End-to-End PostgreSQL Database Types & Transactional RPC Contracts
 * Central Store & Retail Network Enterprise ERP (Multi-Tenant, Offline-First, Ledger-Backed)
 */

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

// ----------------------------------------------------------------------------
// Domain Enums (Aligned with 20261118000001_enums_and_extensions.sql)
// ----------------------------------------------------------------------------
export type UserRole =
  | "SUPER_ADMIN"
  | "SHOWROOM_ADMIN"
  | "DISPATCH_OFFICER"
  | "PROVINCE_MANAGER"
  | "SHOPKEEPER"
  | "SUB_DEALER";

export type OrgType =
  | "SHOWROOM_HQ"
  | "REGIONAL_WAREHOUSE"
  | "SHOPKEEPER"
  | "SUB_DEALER";

export type LocationType = "DISTRICT" | "MUNICIPALITY" | "HUB";

export type TrackingMode = "SERIALIZED" | "BATCH_QUANTITY";

export type PriceTier = "RETAIL" | "WHOLESALE" | "SUB_DEALER";

export type BarcodeType = "UNIT_SERIAL" | "BATCH_LOT" | "MASTER_CARTON";

export type BarcodeStatus =
  | "GENERATED"
  | "IN_SHOWROOM"
  | "IN_TRANSIT"
  | "AT_SHOPKEEPER"
  | "AT_SUB_DEALER"
  | "SOLD"
  | "RETURNED"
  | "DAMAGED"
  | "DISPUTED_IN_TRANSIT";

export type ManifestStatus =
  | "DRAFT"
  | "DISPATCHED"
  | "IN_TRANSIT"
  | "PARTIALLY_RECEIVED"
  | "RECEIVED"
  | "DISPUTED"
  | "CANCELLED";

export type ManifestItemStatus =
  | "DISPATCHED"
  | "RECEIVED"
  | "SHORT_RECEIVED"
  | "DAMAGED_IN_TRANSIT"
  | "AUTO_RECEIVED_ON_SALE";

export type InventoryEventType =
  | "INITIAL_STOCK"
  | "DISPATCH_OUT"
  | "RECEIVE_IN"
  | "AUTO_RECEIVE_ON_SALE"
  | "SALE_RETAIL"
  | "SALE_WHOLESALE"
  | "SUB_ALLOCATION"
  | "SUB_RECEIVE_IN"
  | "RETURN_FROM_CUSTOMER"
  | "RETURN_TO_SHOWROOM"
  | "DAMAGE_QUARANTINE"
  | "ADJUSTMENT";

export type SettlementMode = "CONSIGNMENT" | "CREDIT_WHOLESALE" | "HYBRID";

export type FinancialEntryType =
  | "DISPATCH_EXPOSURE_DEBIT"
  | "DISPATCH_EXPOSURE_RELEASE"
  | "CREDIT_WHOLESALE_INVOICE_DEBIT"
  | "CONSIGNMENT_SALE_DEBIT"
  | "SUB_ALLOCATION_DEBIT"
  | "PAYMENT_RECEIVED_CREDIT"
  | "RETURN_CREDIT_NOTE"
  | "DAMAGE_CLAIM_CREDIT"
  | "MANUAL_ADJUSTMENT_DEBIT"
  | "MANUAL_ADJUSTMENT_CREDIT";

export type PaymentMethod =
  | "CASH"
  | "BANK_TRANSFER"
  | "CHEQUE"
  | "CONNECT_IPS"
  | "FONEPAY"
  | "ESEWA_KHALTI";

export type PaymentVerificationStatus =
  | "PENDING_VERIFICATION"
  | "VERIFIED"
  | "REJECTED"
  | "BOUNCED";

export type ExpenseCategory =
  | "RENT"
  | "SALARY"
  | "UTILITIES"
  | "TRANSPORT_FREIGHT"
  | "PACKAGING_SUPPLIES"
  | "MARKETING"
  | "MAINTENANCE"
  | "OTHER";

export type PaymentGatewayProvider = "ESEWA" | "KHALTI" | "DYNAMIC_QR";

export type PaymentGatewayStatus =
  | "INITIATED"
  | "COMPLETED"
  | "FAILED"
  | "CANCELLED"
  | "REFUNDED";

// ----------------------------------------------------------------------------
// JWT Custom Claims Shape (Mirrored into auth.users.raw_app_meta_data)
// ----------------------------------------------------------------------------
export interface AppJwtClaims {
  role: UserRole;
  org_id: string;
  province_id: number | null;
  shop_id: string;
}

// ----------------------------------------------------------------------------
// Table Row Interfaces
// ----------------------------------------------------------------------------
export type ProvinceRow = {
  id: number;
  code: string;
  name_en: string;
  name_np: string;
  capital_en: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type LocationRow = {
  id: string;
  province_id: number;
  parent_location_id: string | null;
  location_type: LocationType;
  code: string;
  name_en: string;
  name_np: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type OrganizationRow = {
  id: string;
  code: string;
  name: string;
  org_type: OrgType;
  parent_org_id: string | null;
  province_id: number;
  location_id: string | null;
  pan_vat_number: string | null;
  contact_person: string;
  phone: string;
  alt_phone: string | null;
  address_detail: string | null;
  settlement_mode: SettlementMode;
  default_price_tier: PriceTier;
  credit_limit: number;
  idempotency_key?: string | null;
  is_active: boolean;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
};

export type UserRow = {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  primary_org_id: string | null;
  offline_pin_hash: string | null;
  is_active: boolean;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
};

export type UserRoleRow = {
  id: string;
  user_id: string;
  role: UserRole;
  org_id: string;
  province_id: number | null;
  shop_id: string | null;
  is_primary: boolean;
  assigned_by: string | null;
  created_at: string;
  updated_at: string;
};

export type ProductRow = {
  id: string;
  sku_code: string;
  name: string;
  category: string;
  brand: string | null;
  unit_of_measure: string;
  tracking_mode: TrackingMode;
  tax_rate_pct: number;
  reorder_level: number;
  specifications: Json;
  owner_org_id?: string | null;
  idempotency_key?: string | null;
  is_active: boolean;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
};

export type ProductPriceTierRow = {
  id: string;
  product_id: string;
  tier: PriceTier;
  unit_price: number;
  min_quantity: number;
  currency: string;
  effective_from: string;
  effective_to: string | null;
  is_active: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type BarcodeRegistryRow = {
  id: string;
  barcode_string: string;
  qr_signed_payload: string;
  barcode_type: BarcodeType;
  tracking_mode: TrackingMode;
  product_id: string | null;
  parent_pack_barcode_id: string | null;
  province_code: string;
  batch_id: string;
  sku_code: string;
  unit_or_lot_id: string;
  serial_number: string | null;
  hmac_checksum: string;
  initial_quantity: number;
  remaining_quantity: number;
  status: BarcodeStatus;
  current_holder_org_id: string;
  current_manifest_id: string | null;
  manufactured_at: string | null;
  expires_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type DispatchManifestRow = {
  id: string;
  manifest_number: string;
  from_org_id: string;
  to_org_id: string;
  target_province_id: number;
  settlement_mode: SettlementMode;
  status: ManifestStatus;
  transporter_name: string | null;
  vehicle_number: string | null;
  driver_name: string | null;
  driver_phone: string | null;
  waybill_number: string | null;
  total_items_count: number;
  total_dispatched_value: number;
  total_received_value: number;
  total_damaged_value: number;
  dispatched_by: string | null;
  dispatched_at: string | null;
  received_by: string | null;
  received_at: string | null;
  notes: string | null;
  idempotency_key: string;
  created_at: string;
  updated_at: string;
};

export type DispatchManifestItemRow = {
  id: string;
  manifest_id: string;
  barcode_id: string;
  pack_barcode_id: string | null;
  product_id: string;
  price_tier_applied: PriceTier;
  unit_price: number;
  dispatched_qty: number;
  received_qty: number;
  damaged_qty: number;
  short_qty: number;
  line_total_value: number;
  status: ManifestItemStatus;
  dispatched_scan_at: string;
  received_scan_at: string | null;
  discrepancy_notes: string | null;
  created_at: string;
  updated_at: string;
};

export type InventoryLedgerEventRow = {
  id: string;
  idempotency_key: string;
  org_id: string;
  counterparty_org_id: string | null;
  product_id: string;
  barcode_id: string | null;
  event_type: InventoryEventType;
  quantity_delta: number;
  balance_after: number;
  unit_valuation: number;
  reference_type: string;
  reference_id: string | null;
  device_timestamp: string;
  server_timestamp: string;
  performed_by: string | null;
  metadata: Json;
};

export type ShopInventorySnapshotRow = {
  id: string;
  org_id: string;
  product_id: string;
  available_qty: number;
  in_transit_qty: number;
  allocated_sub_dealer_qty: number;
  sold_qty: number;
  damaged_qty: number;
  returned_qty: number;
  stock_valuation_npr: number;
  last_event_id: string | null;
  last_updated_at: string;
};

export type SalesTransactionRow = {
  id: string;
  idempotency_key: string;
  invoice_number: string;
  seller_org_id: string;
  buyer_org_id: string | null;
  buyer_name: string | null;
  buyer_phone: string | null;
  buyer_pan_vat: string | null;
  sale_tier: PriceTier;
  is_sub_dealer_allocation: boolean;
  subtotal_amount: number;
  discount_amount: number;
  tax_amount: number;
  total_amount: number;
  showroom_settlement_total: number;
  payment_method: PaymentMethod;
  amount_paid_at_pos: number;
  sold_by: string | null;
  sold_at_device: string;
  synced_at_server: string;
  device_id: string | null;
  offline_batch_id: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
};

export type SalesTransactionItemRow = {
  id: string;
  transaction_id: string;
  barcode_id: string;
  product_id: string;
  quantity: number;
  base_tier_price: number;
  sold_unit_price: number;
  discount_per_unit: number;
  line_total: number;
  showroom_settlement_unit_cost: number;
  auto_received_on_sale: boolean;
  created_at: string;
};

export type PaymentCollectionRow = {
  id: string;
  idempotency_key: string;
  collection_number: string;
  payer_org_id: string;
  receiver_org_id: string;
  amount: number;
  payment_method: PaymentMethod;
  reference_number: string | null;
  bank_name: string | null;
  cheque_date: string | null;
  proof_attachment_url: string | null;
  status: PaymentVerificationStatus;
  collected_by: string | null;
  collected_at: string;
  verified_by: string | null;
  verified_at: string | null;
  rejection_reason: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
};

export type FinancialSettlementLedgerRow = {
  id: string;
  idempotency_key: string;
  shop_org_id: string;
  counterparty_org_id: string;
  entry_type: FinancialEntryType;
  payment_method_used: PaymentMethod | null;
  dispatched_value_delta: number;
  realized_sold_value_delta: number;
  unsold_inventory_value_delta: number;
  payable_debit_delta: number;
  collected_credit_delta: number;
  running_net_receivable: number;
  reference_type: string;
  reference_id: string;
  description: string | null;
  recorded_by: string | null;
  occurred_at: string;
  created_at: string;
};

export type ShopFinancialSnapshotRow = {
  id: string;
  shop_org_id: string;
  counterparty_org_id: string;
  total_dispatched_value: number;
  realized_sold_value: number;
  unsold_inventory_value: number;
  total_payable_accrued: number;
  cash_collected: number;
  bank_transfers: number;
  verified_collections_total: number;
  pending_verification_amount: number;
  pending_receivables: number;
  last_ledger_entry_id: string | null;
  last_updated_at: string;
};

export type ShopExpenseRow = {
  id: string;
  org_id: string;
  category: ExpenseCategory;
  amount: number;
  payment_method: PaymentMethod;
  description: string;
  reference_number: string | null;
  idempotency_key?: string | null;
  incurred_at: string;
  recorded_by: string | null;
  created_at: string;
};

export type ShopPaymentProfileRow = {
  org_id: string;
  merchant_display_name: string | null;
  esewa_id: string | null;
  khalti_id: string | null;
  fonepay_merchant_id: string | null;
  bank_name: string | null;
  bank_account_name: string | null;
  bank_account_number: string | null;
  bank_branch: string | null;
  qr_note: string | null;
  updated_at: string;
};

export type PaymentGatewayTransactionRow = {
  id: string;
  provider: PaymentGatewayProvider;
  purpose: "POS_SALE" | "SETTLEMENT_COLLECTION";
  org_id: string;
  counterparty_org_id: string | null;
  reference_id: string | null;
  idempotency_key?: string | null;
  transaction_uuid: string;
  gateway_ref_id: string | null;
  amount: number;
  status: PaymentGatewayStatus;
  raw_response: Json;
  initiated_by: string | null;
  created_at: string;
  updated_at: string;
};

// ----------------------------------------------------------------------------
// Transactional RPC Input / Output Contracts
// ----------------------------------------------------------------------------
export interface DispatchBarcodeItemInput {
  barcode: string;
  quantity?: number;
}

export interface ReceiveItemInput {
  barcode: string;
  received_qty?: number;
  damaged_qty?: number;
  short_qty?: number;
  discrepancy_notes?: string;
}

export interface OfflineSaleItemInput {
  barcode: string;
  quantity: number;
  sold_unit_price?: number;
  discount_per_unit?: number;
}

export interface OfflineSalePayloadInput {
  idempotency_key: string;
  invoice_number?: string;
  sale_tier: PriceTier;
  is_sub_dealer_allocation: boolean;
  buyer_org_id?: string | null;
  buyer_name?: string | null;
  buyer_phone?: string | null;
  buyer_pan_vat?: string | null;
  payment_method: PaymentMethod;
  amount_paid_at_pos: number;
  discount_amount?: number;
  tax_amount?: number;
  sold_at_device: string;
  device_id?: string;
  offline_batch_id?: string;
  notes?: string;
  items: OfflineSaleItemInput[];
}

export interface OfflineSalesBatchResult {
  processed_count: number;
  duplicate_count: number;
  failed_count: number;
  results: Array<{
    idempotency_key: string;
    status: "PROCESSED" | "DUPLICATE_IGNORED" | "FAILED";
    transaction_id?: string;
    total_amount?: number;
    showroom_settlement_total?: number;
    error?: string;
  }>;
}

// ----------------------------------------------------------------------------
// Supabase Client Database Type Definition
// ----------------------------------------------------------------------------
type TableDef<Row, Insert = Partial<Row>, Update = Partial<Row>> = {
  Row: Row;
  Insert: Insert;
  Update: Update;
  Relationships: [];
};

export type Database = {
  __InternalSupabase: {
    PostgrestVersion: "12";
  };
  public: {
    Tables: {
      provinces: TableDef<ProvinceRow>;
      locations: TableDef<LocationRow>;
      organizations: TableDef<OrganizationRow>;
      users: TableDef<UserRow>;
      user_roles: TableDef<UserRoleRow>;
      products: TableDef<ProductRow>;
      product_price_tiers: TableDef<ProductPriceTierRow>;
      barcode_registry: TableDef<BarcodeRegistryRow>;
      dispatch_manifests: TableDef<DispatchManifestRow>;
      dispatch_manifest_items: TableDef<DispatchManifestItemRow>;
      inventory_ledger_events: TableDef<InventoryLedgerEventRow>;
      shop_inventory_snapshots: TableDef<ShopInventorySnapshotRow>;
      sales_transactions: TableDef<SalesTransactionRow>;
      sales_transaction_items: TableDef<SalesTransactionItemRow>;
      payment_collections: TableDef<PaymentCollectionRow>;
      financial_settlements_ledger: TableDef<FinancialSettlementLedgerRow>;
      shop_financial_snapshots: TableDef<ShopFinancialSnapshotRow>;
      shop_expenses: TableDef<ShopExpenseRow>;
      shop_payment_profiles: TableDef<ShopPaymentProfileRow>;
      payment_gateway_transactions: TableDef<PaymentGatewayTransactionRow>;
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      compute_barcode_hmac: {
        Args: { p_payload: string };
        Returns: string;
      };
      generate_barcode_batch: {
        Args: {
          p_product_id: string;
          p_showroom_org_id: string;
          p_province_code: string;
          p_batch_id: string;
          p_quantity: number;
          p_unit_valuation?: number | null;
          p_create_master_carton?: boolean;
          p_manufactured_at?: string | null;
          p_expires_at?: string | null;
          p_idempotency_key?: string | null;
        };
        Returns: Json;
      };
      dispatch_shipment: {
        Args: {
          p_idempotency_key: string;
          p_from_org_id: string;
          p_to_org_id: string;
          p_barcodes: Json;
          p_transporter_name?: string | null;
          p_vehicle_number?: string | null;
          p_driver_name?: string | null;
          p_driver_phone?: string | null;
          p_waybill_number?: string | null;
          p_notes?: string | null;
        };
        Returns: Json;
      };
      receive_shipment: {
        Args: {
          p_idempotency_key: string;
          p_manifest_id: string;
          p_items: Json;
          p_notes?: string | null;
        };
        Returns: Json;
      };
      process_offline_sales_batch: {
        Args: {
          p_seller_org_id: string;
          p_sales: Json;
        };
        Returns: Json;
      };
      record_payment_collection: {
        Args: {
          p_idempotency_key: string;
          p_payer_org_id: string;
          p_receiver_org_id: string;
          p_amount: number;
          p_payment_method: PaymentMethod;
          p_reference_number?: string | null;
          p_bank_name?: string | null;
          p_cheque_date?: string | null;
          p_notes?: string | null;
        };
        Returns: Json;
      };
      verify_payment_collection: {
        Args: {
          p_collection_id: string;
          p_decision: PaymentVerificationStatus;
          p_rejection_reason?: string | null;
        };
        Returns: Json;
      };
      process_inventory_return: {
        Args: {
          p_idempotency_key: string;
          p_barcode: string;
          p_return_type: string;
          p_quantity?: number;
          p_is_defective?: boolean;
          p_reason?: string | null;
        };
        Returns: Json;
      };
    };
    Enums: {
      user_role: UserRole;
      org_type: OrgType;
      location_type: LocationType;
      tracking_mode: TrackingMode;
      price_tier: PriceTier;
      barcode_type: BarcodeType;
      barcode_status: BarcodeStatus;
      manifest_status: ManifestStatus;
      manifest_item_status: ManifestItemStatus;
      inventory_event_type: InventoryEventType;
      settlement_mode: SettlementMode;
      financial_entry_type: FinancialEntryType;
      payment_method: PaymentMethod;
      payment_verification_status: PaymentVerificationStatus;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};
