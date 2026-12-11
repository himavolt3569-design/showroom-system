import "server-only";
import type { Cal } from "./dates";
import { cache } from "react";
import { getCurrentUser } from "./auth";
import { nepalToday } from "./batches";
import { can } from "./permissions";
import { loadItemPreviews, loadPictures, type ItemPreview } from "./pictures";
import type { Unit } from "./product-rules";
import { monthRange } from "./purchase-rules";
import { createAdminClient } from "./supabase/admin";
import { createClient } from "./supabase/server";
import type { PayMethod } from "./validation/purchase";

// Suppliers, purchase bills and payments (T15). They are a company setting
// (Settings → General): with it off, the database shows and takes nothing
// about suppliers, not even from Prem Sir (may_purchase() in
// supabase/migrations/*_purchases.sql). "Manage purchases" opens them.

export const SUPPLIER_PHOTO_BUCKET = "supplier-photos";

/** Suppliers and purchase bills are switched on (Settings → General). Read once per request. */
export const purchasesOn = cache(async (): Promise<boolean> => {
  await getCurrentUser();
  const supabase = await createClient();
  const { data, error } = await supabase.from("company_settings").select("suppliers_on").maybeSingle();
  if (error) throw new Error(`Couldn't read company settings: ${error.message}`);
  return Boolean((data as { suppliers_on: boolean } | null)?.suppliers_on);
});

/** Switched on, and the person has "Manage purchases" (Super Admin always has it). */
export async function canPurchase(): Promise<boolean> {
  const [on, allowed] = await Promise.all([purchasesOn(), can("purchase.manage")]);
  return on && allowed;
}

// ---------------------------------------------------------------- Suppliers

export type Supplier = {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
  panVat: string | null;
  contactName: string | null;
  photoUrl: string | null;
  /** In paisa. Balance = billed − paid; minus = paid in advance. */
  billed: number;
  paid: number;
  balance: number;
  deleted: boolean;
};

type SupplierRow = {
  id: string; name: string; phone: string | null; address: string | null; pan_vat: string | null;
  contact_name: string | null; photo_path: string | null; deleted_at: string | null;
};
type BalanceRow = { supplier_id: string; billed_paisa: number | string; paid_paisa: number | string; balance_paisa: number | string };

const SUPPLIER_COLUMNS = "id, name, phone, address, pan_vat, contact_name, photo_path, deleted_at";

/** Short-lived links to supplier photos (a private bucket: a person's photo). */
async function signedPhotos(paths: string[]): Promise<Map<string, string>> {
  const urls = new Map<string, string>();
  if (!paths.length) return urls;
  const { data } = await createAdminClient().storage.from(SUPPLIER_PHOTO_BUCKET).createSignedUrls(paths, 60 * 60);
  for (const item of data ?? []) if (item.path && item.signedUrl) urls.set(item.path, item.signedUrl);
  return urls;
}

async function withBalances(rows: SupplierRow[]): Promise<Supplier[]> {
  if (!rows.length) return [];
  const supabase = await createClient();
  const { data, error } = await supabase.from("supplier_balances").select("*").in("supplier_id", rows.map((r) => r.id));
  if (error) throw new Error(`Couldn't read supplier balances: ${error.message}`);
  const balances = new Map((data as BalanceRow[]).map((b) => [b.supplier_id, b]));
  const photos = await signedPhotos(rows.map((r) => r.photo_path).filter((p): p is string => Boolean(p)));
  return rows.map((r) => {
    const b = balances.get(r.id);
    return {
      id: r.id, name: r.name, phone: r.phone, address: r.address, panVat: r.pan_vat, contactName: r.contact_name,
      photoUrl: r.photo_path ? (photos.get(r.photo_path) ?? null) : null,
      billed: Number(b?.billed_paisa ?? 0), paid: Number(b?.paid_paisa ?? 0), balance: Number(b?.balance_paisa ?? 0),
      deleted: r.deleted_at !== null,
    };
  });
}

/** Live suppliers, A to Z, with what is owed to each. Empty when switched off or not allowed. */
export async function loadSuppliers(): Promise<Supplier[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("suppliers").select(SUPPLIER_COLUMNS).is("deleted_at", null).order("name");
  if (error) throw new Error(`Couldn't read suppliers: ${error.message}`);
  return withBalances(data as SupplierRow[]);
}

/** One supplier, deleted or not (old bills still name them). */
export async function loadSupplier(id: string): Promise<Supplier | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("suppliers").select(SUPPLIER_COLUMNS).eq("id", id).maybeSingle();
  if (error) throw new Error(`Couldn't read the supplier: ${error.message}`);
  if (!data) return null;
  return (await withBalances([data as SupplierRow]))[0];
}

/** Uploads a supplier photo (already made small in the browser) and returns its path. */
export async function uploadSupplierPhoto(supplierId: string, photo: File): Promise<string> {
  const ext = photo.type === "image/png" ? "png" : photo.type === "image/jpeg" ? "jpg" : "webp";
  // A new name each time: old photos are kept, never overwritten (nothing is deleted).
  const path = `${supplierId}/${Date.now()}.${ext}`;
  const { error } = await createAdminClient()
    .storage.from(SUPPLIER_PHOTO_BUCKET)
    .upload(path, photo, { contentType: photo.type, upsert: false });
  if (error) throw new Error(`Photo upload failed: ${error.message}`);
  return path;
}

// ---------------------------------------------------------------- Bills

export type Bill = {
  id: string;
  code: string;
  supplierId: string;
  supplierName: string;
  billNo: string;
  /** AD, "YYYY-MM-DD". */
  billDate: string;
  subtotal: number;
  discount: number;
  withVat: boolean;
  vat: number;
  total: number;
  note: string | null;
  itemCount: number;
  /** What the bill brought in, in its own order (name, size, picture); filled by loadBills(). */
  items: ItemPreview[];
  createdAt: string;
  createdBy: string | null;
  cancelledAt: string | null;
  cancelledBy: string | null;
  cancelReason: string | null;
};

type BillRow = {
  id: string; code: string; supplier_id: string; bill_no: string; bill_date: string;
  subtotal_paisa: number | string; discount_paisa: number | string; with_vat: boolean; vat_paisa: number | string; total_paisa: number | string;
  note: string | null; created_at: string; created_by: string | null;
  cancelled_at: string | null; cancelled_by: string | null; cancel_reason: string | null;
  suppliers: { name: string } | null;
  purchase_bill_items: { count: number }[];
};

const BILL_COLUMNS =
  "id, code, supplier_id, bill_no, bill_date, subtotal_paisa, discount_paisa, with_vat, vat_paisa, total_paisa, note, created_at, created_by, cancelled_at, cancelled_by, cancel_reason, suppliers(name), purchase_bill_items(count)";

const toBill = (r: BillRow): Bill => ({
  id: r.id, code: r.code, supplierId: r.supplier_id, supplierName: r.suppliers?.name ?? "—", billNo: r.bill_no, billDate: r.bill_date,
  subtotal: Number(r.subtotal_paisa), discount: Number(r.discount_paisa), withVat: r.with_vat, vat: Number(r.vat_paisa),
  total: Number(r.total_paisa), note: r.note, itemCount: r.purchase_bill_items?.[0]?.count ?? 0, items: [],
  createdAt: r.created_at, createdBy: r.created_by, cancelledAt: r.cancelled_at, cancelledBy: r.cancelled_by, cancelReason: r.cancel_reason,
});

/** Newest bill date first. */
export async function loadBills({ supplierId, limit = 200 }: { supplierId?: string; limit?: number } = {}): Promise<Bill[]> {
  const supabase = await createClient();
  let query = supabase.from("purchase_bills").select(BILL_COLUMNS).order("bill_date", { ascending: false }).order("created_at", { ascending: false }).limit(limit);
  if (supplierId) query = query.eq("supplier_id", supplierId);
  const { data, error } = await query;
  if (error) throw new Error(`Couldn't read purchase bills: ${error.message}`);
  const bills = (data as unknown as BillRow[]).map(toBill);
  const items = await loadItemPreviews({ table: "purchase_bill_items", parent: "bill_id" }, bills.map((b) => b.id));
  return bills.map((b) => ({ ...b, items: items.get(b.id) ?? [] }));
}

export type BillLine = {
  itemId: string;
  variantId: string;
  variantCode: string;
  size: string | null;
  unit: Unit;
  productId: string;
  productCode: string;
  productName: string;
  /** The product's photo, or its category's. */
  photoUrl: string | null;
  batchNo: string | null;
  batchCode: string | null;
  expiresOn: string | null;
  qty: number;
  unitCost: number;
  line: number;
};

type LineRow = {
  item_id: string; variant_id: string; variant_code: string; size: string | null; unit: Unit;
  product_id: string; product_code: string; product_name: string;
  batch_no: string | null; batch_code: string | null; expires_on: string | null;
  qty: number; unit_cost_paisa: number | string; line_paisa: number | string;
};

export async function loadBill(id: string): Promise<{ bill: Bill; lines: BillLine[] } | null> {
  const supabase = await createClient();
  const [bill, lines, picture] = await Promise.all([
    supabase.from("purchase_bills").select(BILL_COLUMNS).eq("id", id).maybeSingle(),
    supabase.rpc("purchase_bill_lines", { p_bill: id }),
    loadPictures(),
  ]);
  if (bill.error) throw new Error(`Couldn't read the bill: ${bill.error.message}`);
  if (lines.error) throw new Error(`Couldn't read the bill's items: ${lines.error.message}`);
  if (!bill.data) return null;
  return {
    bill: toBill(bill.data as unknown as BillRow),
    lines: (lines.data as LineRow[]).map((r) => ({
      itemId: r.item_id, variantId: r.variant_id, variantCode: r.variant_code, size: r.size, unit: r.unit,
      productId: r.product_id, productCode: r.product_code, productName: r.product_name, photoUrl: picture(r.product_id),
      batchNo: r.batch_no, batchCode: r.batch_code, expiresOn: r.expires_on,
      qty: r.qty, unitCost: Number(r.unit_cost_paisa), line: Number(r.line_paisa),
    })),
  };
}

/** Names of the people who entered or cancelled things (staff can't all read the staff list). Call only after checking access. */
export async function loadPeopleNames(ids: readonly (string | null)[]): Promise<Map<string, string>> {
  const wanted = [...new Set(ids.filter((i): i is string => Boolean(i)))];
  if (!wanted.length) return new Map();
  const { data, error } = await createAdminClient().from("profiles").select("id, full_name").in("id", wanted);
  if (error) throw new Error(`Couldn't read names: ${error.message}`);
  return new Map((data as { id: string; full_name: string }[]).map((p) => [p.id, p.full_name]));
}

// ---------------------------------------------------------------- Payments

export type Payment = {
  id: string;
  supplierId: string;
  paidOn: string;
  amount: number;
  method: PayMethod;
  reference: string | null;
  note: string | null;
  createdBy: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
};

type PaymentRow = {
  id: string; supplier_id: string; paid_on: string; amount_paisa: number | string; method: PayMethod;
  reference: string | null; note: string | null; created_by: string | null; cancelled_at: string | null; cancel_reason: string | null;
};

export async function loadPayments(supplierId?: string): Promise<Payment[]> {
  const supabase = await createClient();
  let query = supabase
    .from("supplier_payments")
    .select("id, supplier_id, paid_on, amount_paisa, method, reference, note, created_by, cancelled_at, cancel_reason")
    .order("paid_on", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(200);
  if (supplierId) query = query.eq("supplier_id", supplierId);
  const { data, error } = await query;
  if (error) throw new Error(`Couldn't read payments: ${error.message}`);
  return (data as PaymentRow[]).map((r) => ({
    id: r.id, supplierId: r.supplier_id, paidOn: r.paid_on, amount: Number(r.amount_paisa), method: r.method,
    reference: r.reference, note: r.note, createdBy: r.created_by, cancelledAt: r.cancelled_at, cancelReason: r.cancel_reason,
  }));
}

// ---------------------------------------------------------------- The bill form

/** A size the bill form can pick (plain values, for the browser). */
export type PurchaseSize = {
  variantId: string;
  variantCode: string;
  size: string | null;
  unit: Unit;
  productName: string;
  productCode: string;
  photoUrl: string | null;
  /** It has batches with an expiry date, so it must name one. */
  datedBatches: boolean;
};

export type PurchaseBatch = { batchId: string; variantId: string; batchNo: string; batchCode: string; expiresOn: string | null };

export async function loadPurchaseChoices(): Promise<{ sizes: PurchaseSize[]; batches: PurchaseBatch[] }> {
  const supabase = await createClient();
  const [sizes, batches, picture] = await Promise.all([supabase.rpc("purchase_sizes"), supabase.rpc("purchase_batches"), loadPictures()]);
  if (sizes.error) throw new Error(`Couldn't read sizes: ${sizes.error.message}`);
  if (batches.error) throw new Error(`Couldn't read batches: ${batches.error.message}`);
  return {
    sizes: (sizes.data as {
      variant_id: string; variant_code: string; size: string | null; unit: Unit; product_code: string; product_name: string;
      photo_path: string | null; dated_batches: boolean;
    }[]).map((r) => ({
      variantId: r.variant_id, variantCode: r.variant_code, size: r.size, unit: r.unit, productName: r.product_name,
      productCode: r.product_code, photoUrl: picture(r.product_code), datedBatches: r.dated_batches,
    })),
    batches: (batches.data as { batch_id: string; variant_id: string; batch_no: string; batch_code: string; expires_on: string | null }[]).map((r) => ({
      batchId: r.batch_id, variantId: r.variant_id, batchNo: r.batch_no, batchCode: r.batch_code, expiresOn: r.expires_on,
    })),
  };
}

/** The place bills put stock into (Main warehouse), for the form's note. Read with the secret key: "Manage purchases" alone can't read places. */
export async function loadBillPlaceName(): Promise<string | null> {
  const { data, error } = await createAdminClient().from("locations").select("name").eq("is_default", true).is("deleted_at", null).maybeSingle();
  if (error) throw new Error(`Couldn't read the warehouse: ${error.message}`);
  return (data as { name: string } | null)?.name ?? null;
}

// ---------------------------------------------------------------- Number cards

export type PurchaseSummary = {
  suppliers: Supplier[];
  /** What is owed, in paisa: suppliers with a plus balance only. */
  toPay: number;
  toPayCount: number;
  boughtThisMonth: number;
  billsThisMonth: number;
  paidThisMonth: number;
  today: string;
};

/**
 * What is owed to suppliers in all, in paisa (the Dashboard's "Owed to
 * suppliers"): one read of the balances, instead of every supplier, their
 * photos and this month's bills and payments (speed work, 2026-12-11).
 * A deleted supplier always has 0: it can't be deleted while it owes or is owed.
 */
export async function loadOwedToSuppliers(): Promise<number> {
  await getCurrentUser();
  const supabase = await createClient();
  const { data, error } = await supabase.from("supplier_balances").select("balance_paisa").gt("balance_paisa", 0);
  if (error) throw new Error(`Couldn't read supplier balances: ${error.message}`);
  return (data as { balance_paisa: number | string }[]).reduce((sum, b) => sum + Number(b.balance_paisa), 0);
}

export async function loadPurchaseSummary(cal: Cal): Promise<PurchaseSummary> {
  const today = await nepalToday();
  const { from, to } = monthRange(today, cal);
  const supabase = await createClient();
  const [suppliers, bills, payments] = await Promise.all([
    loadSuppliers(),
    supabase.from("purchase_bills").select("total_paisa").is("cancelled_at", null).gte("bill_date", from).lte("bill_date", to),
    supabase.from("supplier_payments").select("amount_paisa").is("cancelled_at", null).gte("paid_on", from).lte("paid_on", to),
  ]);
  if (bills.error) throw new Error(`Couldn't read bills: ${bills.error.message}`);
  if (payments.error) throw new Error(`Couldn't read payments: ${payments.error.message}`);
  const owing = suppliers.filter((s) => s.balance > 0);
  return {
    suppliers,
    toPay: owing.reduce((sum, s) => sum + s.balance, 0),
    toPayCount: owing.length,
    boughtThisMonth: (bills.data as { total_paisa: number | string }[]).reduce((sum, b) => sum + Number(b.total_paisa), 0),
    billsThisMonth: bills.data.length,
    paidThisMonth: (payments.data as { amount_paisa: number | string }[]).reduce((sum, p) => sum + Number(p.amount_paisa), 0),
    today,
  };
}
