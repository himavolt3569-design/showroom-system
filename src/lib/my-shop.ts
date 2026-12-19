import "server-only";
import QRCode from "qrcode";
import { cache } from "react";
import { getShopUser } from "./auth";
import type { Company, SaleDetail } from "./sales";
import { billState, SHOP_METHODS, type BillState, type ShopMethod } from "./shop-bill-rules";
import { createAdminClient } from "./supabase/admin";
import { createClient } from "./supabase/server";

// A shop login's own data (T58). Every read is a myshop_* function called as
// the logged-in person: the database finds the shop from the login, never from
// what the page sends, and returns only the shop's own rows and safe columns.

export type MyShopHome = {
  name: string; owner: string | null; creditOn: boolean; creditDays: number | null; creditLimit: number | null;
  owes: number; late: number; account: number; waiting: number;
};

export type MyBill = {
  id: string; code: string; createdAt: string; total: number; dueOn: string | null; stillOwed: number;
  lateDays: number; items: number; cancelled: boolean; answer: "received" | "problem" | null; answeredAt: string | null;
  state: BillState;
};

export type MyPayment = {
  id: string; kind: "payment" | "given_back"; paidOn: string; amount: number; method: ShopMethod | null;
  reference: string | null; billCode: string | null; cancelled: boolean;
};

export type MyBillDetail = {
  sale: SaleDetail & { shop: NonNullable<SaleDetail["shop"]> };
  stillOwed: number; dueOn: string | null; answer: "received" | "problem" | null; note: string | null; answeredAt: string | null;
};

const n = (v: number | string | null | undefined) => Number(v ?? 0);

/** Which of the four shop switches this login has (Super Admin may switch them per role or per login). */
export const myShopSwitches = cache(async () => {
  await getShopUser();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_permissions");
  if (error) throw new Error(`Couldn't read permissions: ${error.message}`);
  const keys = new Set(data as string[]);
  return { bills: keys.has("myshop.bills"), payments: keys.has("myshop.payments"), priceList: keys.has("myshop.pricelist"), answer: keys.has("myshop.answer") };
});

export const loadMyShopHome = cache(async (): Promise<MyShopHome | null> => {
  await getShopUser();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("myshop_home");
  if (error) throw new Error(`Couldn't read the shop: ${error.message}`);
  const r = data as Record<string, unknown> | null;
  if (!r) return null;
  return {
    name: String(r.name ?? ""), owner: (r.contact_name as string | null) ?? null,
    creditOn: Boolean(r.credit_on), creditDays: (r.credit_days as number | null) ?? null,
    creditLimit: r.credit_limit_paisa === null || r.credit_limit_paisa === undefined ? null : n(r.credit_limit_paisa as number),
    owes: n(r.owes_paisa as number), late: n(r.late_paisa as number), account: n(r.account_paisa as number), waiting: n(r.waiting as number),
  };
});

type BillRow = {
  id: string; code: string; created_at: string; total_paisa: number | string; due_on: string | null; still_owed_paisa: number | string;
  late_days: number; items: number; cancelled_at: string | null; answer: "received" | "problem" | null; answered_at: string | null;
};

export const loadMyBills = cache(async (): Promise<MyBill[]> => {
  await getShopUser();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("myshop_bills");
  if (error) throw new Error(`Couldn't read the bills: ${error.message}`);
  return (data as BillRow[]).map((b) => {
    const total = n(b.total_paisa), stillOwed = n(b.still_owed_paisa), cancelled = b.cancelled_at !== null;
    return {
      id: b.id, code: b.code, createdAt: b.created_at, total, dueOn: b.due_on, stillOwed, lateDays: b.late_days, items: b.items,
      cancelled, answer: b.answer, answeredAt: b.answered_at, state: billState({ total, stillOwed, lateDays: b.late_days, cancelled }),
    };
  });
});

type PaymentRow = {
  id: string; kind: "payment" | "given_back"; paid_on: string; amount_paisa: number | string; method: string | null;
  reference: string | null; bill_code: string | null; cancelled_at: string | null;
};

const isMethod = (m: string | null): m is ShopMethod => (SHOP_METHODS as readonly (string | null)[]).includes(m);

export const loadMyPayments = cache(async (): Promise<MyPayment[]> => {
  await getShopUser();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("myshop_payments");
  if (error) throw new Error(`Couldn't read the payments: ${error.message}`);
  return (data as PaymentRow[]).map((p) => ({
    id: p.id, kind: p.kind, paidOn: p.paid_on, amount: n(p.amount_paisa), method: isMethod(p.method) ? p.method : null,
    reference: p.reference, billCode: p.bill_code, cancelled: p.cancelled_at !== null,
  }));
});

type BillJson = {
  id: string; code: string; created_at: string; subtotal_paisa: number; discount_paisa: number; total_paisa: number;
  vat_charged: boolean; vat_paisa: number; from_account_paisa: number | null; due_on: string | null; delivered_by: string | null;
  customer_name: string | null; customer_address: string | null; customer_pan: string | null;
  cancelled_at: string | null; cancel_reason: string | null; still_owed_paisa: number;
  answer: "received" | "problem" | null; note: string | null; answered_at: string | null;
  items: { product_name: string; size: string | null; unit: string; qty: number; price_paisa: number; mrp_paisa: number | null; line_paisa: number }[];
  payments: { paid_on: string; amount_paisa: number; method: string }[];
};

/**
 * One of the shop's own bills, shaped like the office's sale so the same two
 * papers can draw it, or null (not its bill, or "See bills" is off). The papers
 * leave out what a shop must not see: the seller's and the agent's names.
 */
export async function loadMyBill(id: string): Promise<MyBillDetail | null> {
  const [me, home] = await Promise.all([getShopUser(), loadMyShopHome()]);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("myshop_bill", { p_id: id });
  if (error) throw new Error(`Couldn't read the bill: ${error.message}`);
  const b = data as BillJson | null;
  if (!b) return null;
  const fromAccount = n(b.from_account_paisa);
  // Only payments made with the bill have its id (later ones pay the oldest bills), so these are the paper's "paid now".
  const paidNow = b.payments.flatMap((p) => (isMethod(p.method) ? [{ method: p.method, amount: n(p.amount_paisa) }] : []));
  const sale: MyBillDetail["sale"] = {
    id: b.id, code: b.code, createdAt: b.created_at, placeId: "", placeName: "",
    subtotal: n(b.subtotal_paisa), discount: n(b.discount_paisa), discountPct: null, total: n(b.total_paisa),
    vatCharged: b.vat_charged, vat: n(b.vat_paisa), cashReceived: null, change: 0,
    customerName: b.customer_name, customerPhone: null, note: null, soldBy: null, sellerName: null,
    cancelledAt: b.cancelled_at, cancelledByName: null, cancelReason: b.cancel_reason, payments: [],
    lines: b.items.map((l, i) => ({
      itemId: String(i), variantId: "", productId: "", productName: l.product_name, size: l.size, unit: l.unit as SaleDetail["lines"][number]["unit"],
      variantCode: "", photoUrl: null, qty: l.qty, price: n(l.price_paisa), typedPrice: null, parts: [], line: n(l.line_paisa),
      expiredReason: null, batches: [], mrp: l.mrp_paisa === null ? null : n(l.mrp_paisa), priceFrom: null,
    })),
    shop: {
      id: me.shopId, address: b.customer_address, pan: b.customer_pan, owner: home?.owner ?? null, deliveredBy: b.delivered_by,
      dueOn: b.due_on ?? "", fromAccount, paidNow, bakiThen: n(b.total_paisa) - fromAccount - paidNow.reduce((t, p) => t + p.amount, 0),
      stillOwed: n(b.still_owed_paisa), lateDays: 0, allowedByName: null, agent: null,
    },
  };
  return { sale, stillOwed: n(b.still_owed_paisa), dueOn: b.due_on, answer: b.answer, note: b.note, answeredAt: b.answered_at };
}

/**
 * The company's name, address, phone and PAN for the top of the shop's papers.
 * A shop login may not read company_settings (RLS), so these four columns,
 * which are printed on every paper the shop gets, are read with the secret key
 * after getShopUser() has checked the login. Nothing the page sends is used.
 */
export const loadPaperCompany = cache(async (): Promise<Company> => {
  await getShopUser();
  const { data, error } = await createAdminClient()
    .from("company_settings")
    .select("company_name, company_address, company_phone, company_pan")
    .maybeSingle<{ company_name: string | null; company_address: string | null; company_phone: string | null; company_pan: string | null }>();
  if (error) throw new Error(`Couldn't read company settings: ${error.message}`);
  return { name: data?.company_name ?? null, address: data?.company_address ?? null, phone: data?.company_phone ?? null, pan: data?.company_pan ?? null };
});

export const billQr = (code: string) =>
  QRCode.toString(code, { type: "svg", margin: 0, errorCorrectionLevel: "M", color: { dark: "#000000", light: "#ffffff" } });

/** The shared price list's token while it is switched on and this login may see it; else null. */
export async function loadMyPriceToken(): Promise<string | null> {
  await getShopUser();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("myshop_price_token");
  if (error) throw new Error(`Couldn't read the price list: ${error.message}`);
  return typeof data === "string" && data ? data : null;
}
