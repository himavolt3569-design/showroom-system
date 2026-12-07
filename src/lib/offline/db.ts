import Dexie, { type EntityTable } from "dexie";
import type {
  BarcodeRegistryRow,
  BarcodeStatus,
  OfflineSalePayloadInput,
  OrganizationRow,
  PaymentMethod,
  PriceTier,
  ProductPriceTierRow,
  ProductRow,
  UserRole,
} from "@/types/database";

export type SyncQueueStatus = "PENDING" | "SYNCED" | "FAILED";

export interface PreviousBarcodeCacheState {
  barcode_id: string;
  status: BarcodeStatus;
  remaining_quantity: number;
}

export interface OfflineSyncQueueItem {
  idempotency_key: string;
  seller_org_id: string;
  sold_at_device: string;
  status: SyncQueueStatus;
  attempts: number;
  last_error: string | null;
  synced_at: string | null;
  payload: OfflineSalePayloadInput;
  previous_states?: PreviousBarcodeCacheState[];
}

export interface OfflineReceiptItem {
  barcode: string;
  sku_code: string;
  product_name: string;
  quantity: number;
  unit_price: number;
  discount_per_unit: number;
  line_total: number;
  auto_received_hint: boolean;
}

export interface OfflineReceiptRecord {
  idempotency_key: string;
  invoice_number: string;
  transaction_id?: string | null;
  seller_org_id: string;
  seller_org_name: string;
  sale_tier: PriceTier;
  is_sub_dealer_allocation: boolean;
  buyer_name: string | null;
  buyer_phone: string | null;
  buyer_pan_vat?: string | null;
  notes?: string | null;
  payment_method: PaymentMethod;
  payment_ref?: string | null;
  subtotal_amount: number;
  discount_amount: number;
  tax_amount: number;
  total_amount: number;
  amount_paid_at_pos: number;
  settlement_accrued?: number;
  sold_at_device: string;
  synced: boolean;
  items: OfflineReceiptItem[];
}

export interface OfflineSessionCacheRecord {
  user_id: string;
  full_name: string;
  email: string | null;
  role: UserRole;
  org_id: string;
  org_name: string;
  org_code: string;
  offline_pin_hash: string | null;
  last_hydrated_at: string;
}

export class ShowroomOfflineDB extends Dexie {
  products!: EntityTable<ProductRow, "id">;
  priceTiers!: EntityTable<ProductPriceTierRow, "id">;
  barcodes!: EntityTable<BarcodeRegistryRow, "id">;
  subDealers!: EntityTable<OrganizationRow, "id">;
  syncQueue!: EntityTable<OfflineSyncQueueItem, "idempotency_key">;
  offlineReceipts!: EntityTable<OfflineReceiptRecord, "idempotency_key">;
  sessionCache!: EntityTable<OfflineSessionCacheRecord, "user_id">;

  constructor() {
    super("CentralShowroomOfflineERP");
    this.version(1).stores({
      products: "id, sku_code, category, tracking_mode, is_active",
      priceTiers: "id, product_id, tier, [product_id+tier]",
      barcodes:
        "id, barcode_string, product_id, batch_id, parent_pack_barcode_id, current_holder_org_id, status",
      subDealers: "id, code, parent_org_id, province_id",
      syncQueue: "idempotency_key, seller_org_id, status, sold_at_device",
      offlineReceipts:
        "idempotency_key, invoice_number, seller_org_id, sold_at_device",
      sessionCache: "user_id",
    });
  }
}

export const offlineDB = new ShowroomOfflineDB();
