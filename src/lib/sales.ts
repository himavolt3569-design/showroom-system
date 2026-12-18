import "server-only";
import QRCode from "qrcode";
import { cache } from "react";
import { getCurrentUser } from "./auth";
import { itemPreviewer, loadPictures, loadSizeNames, type ItemPreview } from "./pictures";
import type { QtyPrice, Unit } from "./product-rules";
import { loadPeopleNames } from "./purchases";
import type { ReceiptData, SetPart } from "./receipt-rules";
import type { TrendRow } from "./dashboard-rules";
import { PAY_METHODS, type CounterItem, type PayMethod } from "./sale-rules";
import { SHOP_METHODS, billState, type BillState, type PriceFrom, type ShopMethod } from "./shop-bill-rules";
import { canSeeShopMoney } from "./shops";
import { loadPlaceNames } from "./stock";
import { createAdminClient } from "./supabase/admin";
import { createClient } from "./supabase/server";
import { warnIfCut } from "./supabase/max-rows";

// Sales at the counter (T23). T23a: the company's VAT-on-sales switch; T23b:
// what the counter sells; T23c: the sales list, one sale and its receipt.

/** VAT on sales is switched on for the company (Settings → General). Read once per request. */
export const salesVatOn = cache(async (): Promise<boolean> => {
  await getCurrentUser();
  const supabase = await createClient();
  const { data, error } = await supabase.from("company_settings").select("sales_vat_on").maybeSingle();
  if (error) throw new Error(`Couldn't read company settings: ${error.message}`);
  return Boolean((data as { sales_vat_on: boolean } | null)?.sales_vat_on);
});

// ---------------------------------------------------------------- The counter (T23b)

export type CounterRow = {
  variant_id: string; variant_code: string; barcode: string | null; size: string | null; unit: Unit; sort: number;
  product_id: string; product_code: string; product_name: string; expiry_warn_days: number;
  price_paisa: number | string | null; mrp_paisa: number | string | null; qty_prices: QtyPrice[];
  loose_qty: number | string;
  batches: { id: string; code: string; batch_no: string; expires_on: string | null; qty: number | string; seq: number }[];
};

/**
 * Everything the counter sells at a place, loaded once when it opens: sizes
 * with a price, their codes and their stock there (counter_items(); empty
 * without "Make sales"). Never cost.
 */
export async function loadCounterItems(placeId: string): Promise<CounterItem[]> {
  const supabase = await createClient();
  const [{ data, error }, picture] = await Promise.all([
    supabase.rpc("counter_items", { p_location: placeId }),
    loadPictures(),
  ]);
  if (error) throw new Error(`Couldn't read the counter's items: ${error.message}`);
  warnIfCut("counter_items", data);
  return (data as CounterRow[]).map((r) => counterItemOf(r, picture));
}

/** One row of counter_items() (or shop_bill_items(), T35) as the screen uses it. */
export function counterItemOf(r: CounterRow, picture: (productId: string) => string | null): CounterItem {
  return {
    variantId: r.variant_id,
    variantCode: r.variant_code,
    barcode: r.barcode,
    size: r.size,
    unit: r.unit,
    productId: r.product_id,
    productCode: r.product_code,
    productName: r.product_name,
    photoUrl: picture(r.product_id),
    price: Number(r.price_paisa ?? 0),
    mrp: r.mrp_paisa === null ? null : Number(r.mrp_paisa),
    qtyPrices: r.qty_prices ?? [],
    warnDays: r.expiry_warn_days,
    looseQty: Number(r.loose_qty),
    batches: r.batches.map((b) => ({ id: b.id, code: b.code, batchNo: b.batch_no, expiresOn: b.expires_on, qty: Number(b.qty), seq: b.seq })),
  };
}

// ---------------------------------------------------------------- Receipts and the sales list (T23c)

/** The company's details for the top of a receipt (Settings → General). Read once per request. */
export type Company = { name: string | null; address: string | null; phone: string | null; pan: string | null };

export const loadCompany = cache(async (): Promise<Company> => {
  await getCurrentUser();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("company_settings")
    .select("company_name, company_address, company_phone, company_pan")
    .maybeSingle();
  if (error) throw new Error(`Couldn't read company settings: ${error.message}`);
  const row = data as { company_name: string | null; company_address: string | null; company_phone: string | null; company_pan: string | null } | null;
  return { name: row?.company_name ?? null, address: row?.company_address ?? null, phone: row?.company_phone ?? null, pan: row?.company_pan ?? null };
});

/** One row of the sales list. */
export type SaleRow = {
  id: string;
  code: string;
  createdAt: string;
  placeId: string;
  placeName: string;
  total: number;
  cancelled: boolean;
  seller: string | null;
  customerName: string | null;
  /** How it was paid, in the counter's order. */
  methods: PayMethod[];
  items: ItemPreview[];
  /** Pieces sold (all lines added up). */
  pieces: number;
  /** A shop bill's shop (T33); null at the counter. */
  shopId: string | null;
  /** A shop bill's state and days late (T38); null at the counter or for people who may not see shops' money. */
  state: BillState | null;
  lateDays: number;
  /** The agent who made a shop bill from his bag (T47); null for the office's bills and the counter. */
  agentName: string | null;
  agentId: string | null;
};

/** Most rows the list shows at once; the number cards add up the same rows. */
export const SALES_LIST_MAX = 1000;

type SaleListRow = {
  id: string; code: string; created_at: string; location_id: string; total_paisa: number | string;
  cancelled_at: string | null; sold_by: string | null; customer_name: string | null; shop_id: string | null; agent_id: string | null;
  sale_payments: { method: PayMethod; amount_paisa: number | string }[];
  sale_items: { variant_id: string; qty: number | string; sort: number }[];
};

/**
 * Sales from `from` (ISO; null = all) up to `to` (ISO, not included; T25's
 * one day), newest first, at one place or all, optionally by one person and
 * fewer rows (the dashboard's recent sales), or only the counter's or the
 * shops' bills (`kind`, T38), or one agent's bills or the office's (`agent`:
 * an id or "none", T47).
 * Read as the logged-in person: a seller gets their own sales only, "Cancel
 * sales", "See everyone's sales" and Super Admin get all (RLS).
 */
export async function loadSales(from: string | null, placeId: string | null, opts: { person?: string | null; limit?: number; to?: string | null; kind?: "counter" | "shop" | null; agent?: string | null } = {}): Promise<SaleRow[]> {
  const supabase = await createClient();
  let query = supabase
    .from("sales")
    .select("id, code, created_at, location_id, total_paisa, cancelled_at, sold_by, customer_name, shop_id, agent_id, sale_payments(method, amount_paisa), sale_items(variant_id, qty, sort)")
    .order("created_at", { ascending: false })
    .limit(Math.min(opts.limit ?? SALES_LIST_MAX, SALES_LIST_MAX));
  if (from) query = query.gte("created_at", from);
  if (opts.to) query = query.lt("created_at", opts.to);
  if (placeId) query = query.eq("location_id", placeId);
  if (opts.person) query = query.eq("sold_by", opts.person);
  if (opts.kind === "counter") query = query.is("shop_id", null);
  if (opts.kind === "shop") query = query.not("shop_id", "is", null);
  if (opts.agent === "none") query = query.is("agent_id", null);
  else if (opts.agent) query = query.eq("agent_id", opts.agent);
  const { data, error } = await query;
  if (error) throw new Error(`Couldn't read the sales: ${error.message}`);
  const rows = data as unknown as SaleListRow[];
  // The items come in the same read (sale_items above); only names and pictures are added.
  const [places, people, preview, owed] = await Promise.all([
    loadPlaceNames(),
    loadPeopleNames(rows.flatMap((r) => [r.sold_by, r.agent_id])),
    itemPreviewer(),
    rows.some((r) => r.shop_id) ? loadBillBalances() : null,
  ]);
  return rows.map((r) => {
    const list = preview([...r.sale_items].sort((a, b) => a.sort - b.sort));
    return {
      id: r.id,
      code: r.code,
      createdAt: r.created_at,
      placeId: r.location_id,
      placeName: places.get(r.location_id) ?? "—",
      total: Number(r.total_paisa),
      cancelled: r.cancelled_at !== null,
      seller: r.sold_by ? (people.get(r.sold_by) ?? null) : null,
      customerName: r.customer_name,
      methods: PAY_METHODS.filter((m) => r.sale_payments.some((p) => p.method === m)),
      items: list,
      pieces: list.reduce((sum, i) => sum + i.qty, 0),
      shopId: r.shop_id,
      ...shopState(r, owed),
      agentId: r.agent_id,
      agentName: r.agent_id ? (people.get(r.agent_id) ?? null) : null,
    };
  });
}

type Owed = Map<string, { stillOwed: number; lateDays: number }>;

/** What each live shop bill still owes (shop_bill_balances()); null for people who may not see shops' money. */
async function loadBillBalances(): Promise<Owed | null> {
  if (!(await canSeeShopMoney())) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("shop_bill_balances", { p_shop: null });
  if (error) throw new Error(`Couldn't read what shop bills owe: ${error.message}`);
  return new Map((data as { sale_id: string; still_owed_paisa: number | string; late_days: number }[])
    .map((b) => [b.sale_id, { stillOwed: Number(b.still_owed_paisa), lateDays: b.late_days }]));
}

function shopState(r: SaleListRow, owed: Owed | null): { state: BillState | null; lateDays: number } {
  if (!r.shop_id || !owed) return { state: null, lateDays: 0 };
  const cancelled = r.cancelled_at !== null;
  const b = cancelled ? undefined : owed.get(r.id);
  const lateDays = b?.lateDays ?? 0;
  return { state: billState({ total: Number(r.total_paisa), stillOwed: b?.stillOwed ?? 0, lateDays, cancelled }), lateDays };
}

/** A line of one sale, with the batches it was sold from (from the ledger). */
export type SaleLine = {
  itemId: string;
  variantId: string;
  productId: string;
  productName: string;
  size: string | null;
  unit: Unit;
  variantCode: string;
  photoUrl: string | null;
  qty: number;
  /** The size's price at the time of the sale. */
  price: number;
  typedPrice: number | null;
  parts: SetPart[];
  line: number;
  expiredReason: string | null;
  batches: { batchNo: string | null; expiresOn: string | null; qty: number }[];
  /** Shop bills (T33): the MRP when it was sold, and where the shop's price came from. Null on counter sales. */
  mrp: number | null;
  priceFrom: PriceFrom | null;
};

/** A shop bill's own part (T36). The paper's numbers are as they were when it was made. */
export type SaleShop = {
  id: string; address: string | null; pan: string | null; owner: string | null; deliveredBy: string | null; dueOn: string;
  /** As on the signed paper: payments made with the bill count even if cancelled since. */
  fromAccount: number; paidNow: { method: ShopMethod; amount: number }[]; bakiThen: number;
  /** Today. Null: cancelled, or the person may not see shops' money. */
  stillOwed: number | null; lateDays: number; allowedByName: string | null;
  /** The agent who made it from his bag (T47), with his phone for the papers; null for the office's bills. */
  agent: { name: string; phone: string | null } | null;
};

export type SaleDetail = {
  id: string;
  code: string;
  createdAt: string;
  placeId: string;
  placeName: string;
  subtotal: number;
  discount: number;
  discountPct: number | null;
  total: number;
  vatCharged: boolean;
  vat: number;
  cashReceived: number | null;
  change: number;
  customerName: string | null;
  customerPhone: string | null;
  note: string | null;
  soldBy: string | null;
  sellerName: string | null;
  cancelledAt: string | null;
  cancelledByName: string | null;
  cancelReason: string | null;
  payments: { method: PayMethod; amount: number }[];
  lines: SaleLine[];
  /** Null: a counter sale. */
  shop: SaleShop | null;
};

type SaleFull = {
  id: string; code: string; created_at: string; location_id: string;
  subtotal_paisa: number | string; discount_paisa: number | string; discount_pct: number | string | null; total_paisa: number | string;
  vat_charged: boolean; vat_paisa: number | string; cash_received_paisa: number | string | null; change_paisa: number | string;
  customer_name: string | null; customer_phone: string | null; note: string | null; sold_by: string | null;
  cancelled_at: string | null; cancelled_by: string | null; cancel_reason: string | null;
  shop_id: string | null; due_on: string | null; over_limit_by: string | null; delivered_by: string | null; agent_id: string | null;
  from_account_paisa: number | string | null; customer_address: string | null; customer_pan: string | null;
  sale_payments: { method: PayMethod; amount_paisa: number | string }[];
  sale_items: {
    id: string; variant_id: string; qty: number; price_paisa: number | string; typed_price_paisa: number | string | null;
    sets_used: SetPart[]; line_paisa: number | string; expired_reason: string | null; sort: number;
    mrp_paisa: number | string | null; price_from: PriceFrom | null;
  }[];
};

/**
 * One sale with its lines, payments and batches, or null when it doesn't
 * exist or the logged-in person may not read it (RLS). `by` is its id or its
 * bill number (S0001, from a receipt's QR).
 */
export async function loadSale(by: { id: string } | { code: string }): Promise<SaleDetail | null> {
  const supabase = await createClient();
  const query = supabase.from("sales").select(
    "id, code, created_at, location_id, subtotal_paisa, discount_paisa, discount_pct, total_paisa, vat_charged, vat_paisa, cash_received_paisa, change_paisa, customer_name, customer_phone, note, sold_by, cancelled_at, cancelled_by, cancel_reason, shop_id, due_on, over_limit_by, delivered_by, agent_id, from_account_paisa, customer_address, customer_pan, sale_payments(method, amount_paisa), sale_items(id, variant_id, qty, price_paisa, typed_price_paisa, sets_used, line_paisa, expired_reason, sort, mrp_paisa, price_from)",
  );
  const { data, error } = await ("id" in by ? query.eq("id", by.id) : query.eq("code", by.code)).maybeSingle();
  if (error) throw new Error(`Couldn't read the sale: ${error.message}`);
  if (!data) return null;
  const s = data as unknown as SaleFull;
  const items = [...s.sale_items].sort((a, b) => a.sort - b.sort);

  // Which batches each line was sold from. The sale is readable (above), so
  // its own ledger lines are read with the secret key: sellers may not see
  // the stock ledger, but they may see what they sold.
  const admin = createAdminClient();
  const [ledger, places, people, names, picture, shop] = await Promise.all([
    items.length
      ? admin.from("stock_movements").select("sale_item_id, qty, product_batches(batch_no, expires_on)").in("sale_item_id", items.map((i) => i.id)).lt("qty", 0)
      : Promise.resolve({ data: [], error: null }),
    loadPlaceNames(),
    loadPeopleNames([s.sold_by, s.cancelled_by]),
    loadSizeNames(),
    loadPictures(),
    s.shop_id ? loadSaleShop(s, s.shop_id) : Promise.resolve(null),
  ]);
  if (ledger.error) throw new Error(`Couldn't read the sale's batches: ${ledger.error.message}`);
  const batches = new Map<string, SaleLine["batches"]>();
  for (const m of ledger.data as unknown as { sale_item_id: string; qty: number; product_batches: { batch_no: string; expires_on: string | null } | null }[]) {
    const list = batches.get(m.sale_item_id) ?? [];
    list.push({ batchNo: m.product_batches?.batch_no ?? null, expiresOn: m.product_batches?.expires_on ?? null, qty: -m.qty });
    batches.set(m.sale_item_id, list);
  }

  return {
    id: s.id,
    code: s.code,
    createdAt: s.created_at,
    placeId: s.location_id,
    placeName: places.get(s.location_id) ?? "—",
    subtotal: Number(s.subtotal_paisa),
    discount: Number(s.discount_paisa),
    discountPct: s.discount_pct === null ? null : Number(s.discount_pct),
    total: Number(s.total_paisa),
    vatCharged: s.vat_charged,
    vat: Number(s.vat_paisa),
    cashReceived: s.cash_received_paisa === null ? null : Number(s.cash_received_paisa),
    change: Number(s.change_paisa),
    customerName: s.customer_name,
    customerPhone: s.customer_phone,
    note: s.note,
    soldBy: s.sold_by,
    sellerName: s.sold_by ? (people.get(s.sold_by) ?? null) : null,
    cancelledAt: s.cancelled_at,
    cancelledByName: s.cancelled_by ? (people.get(s.cancelled_by) ?? null) : null,
    cancelReason: s.cancel_reason,
    payments: PAY_METHODS.flatMap((m) => s.sale_payments.filter((p) => p.method === m).map((p) => ({ method: m, amount: Number(p.amount_paisa) }))),
    lines: items.map((i) => {
      const name = names.get(i.variant_id);
      return {
        itemId: i.id,
        variantId: i.variant_id,
        productId: name?.productId ?? "",
        productName: name?.productName ?? "—",
        size: name?.size ?? null,
        unit: name?.unit ?? "piece",
        variantCode: name?.code ?? "",
        photoUrl: name ? picture(name.productId) : null,
        qty: i.qty,
        price: Number(i.price_paisa),
        typedPrice: i.typed_price_paisa === null ? null : Number(i.typed_price_paisa),
        parts: (i.sets_used ?? []).map((p) => ({ qty: Number(p.qty), count: Number(p.count), price: Number(p.price) })),
        line: Number(i.line_paisa),
        expiredReason: i.expired_reason,
        batches: batches.get(i.id) ?? [],
        mrp: i.mrp_paisa === null ? null : Number(i.mrp_paisa),
        priceFrom: i.price_from,
      };
    }),
    shop,
  };
}

/** A shop bill's part of loadSale(). Its own payments and the shop's owner are read with the secret key, as its ledger lines are. */
async function loadSaleShop(s: SaleFull, shopId: string): Promise<SaleShop> {
  const admin = createAdminClient();
  const supabase = await createClient();
  const [paid, owner, people, balance, agent] = await Promise.all([
    admin.from("shop_payments").select("method, amount_paisa").eq("sale_id", s.id).eq("kind", "payment"),
    admin.from("shops").select("contact_name").eq("id", shopId).maybeSingle<{ contact_name: string | null }>(),
    loadPeopleNames([s.over_limit_by]),
    // Empty for a cancelled bill, and for someone who may not see shops' money.
    supabase.rpc("shop_bill_balances", { p_shop: shopId }),
    // The agent's name and phone print on the papers (drawing "Bottom of the Bill").
    s.agent_id
      ? admin.from("profiles").select("full_name, phone").eq("id", s.agent_id).maybeSingle<{ full_name: string; phone: string | null }>()
      : Promise.resolve({ data: null, error: null }),
  ]);
  if (agent.error) throw new Error(`Couldn't read the bill's agent: ${agent.error.message}`);
  if (paid.error) throw new Error(`Couldn't read the bill's payments: ${paid.error.message}`);
  if (owner.error) throw new Error(`Couldn't read the shop: ${owner.error.message}`);
  if (balance.error) throw new Error(`Couldn't read what the bill still owes: ${balance.error.message}`);
  const rows = paid.data as { method: ShopMethod; amount_paisa: number | string }[];
  const paidNow = SHOP_METHODS.flatMap((m) => {
    const sum = rows.filter((p) => p.method === m).reduce((t, p) => t + Number(p.amount_paisa), 0);
    return sum > 0 ? [{ method: m, amount: sum }] : [];
  });
  const fromAccount = Number(s.from_account_paisa ?? 0);
  const mine = (balance.data as { sale_id: string; still_owed_paisa: number | string; late_days: number }[]).find((b) => b.sale_id === s.id);
  return {
    id: shopId,
    address: s.customer_address,
    pan: s.customer_pan,
    owner: owner.data?.contact_name ?? null,
    deliveredBy: s.delivered_by,
    dueOn: s.due_on ?? "",
    fromAccount,
    paidNow,
    bakiThen: Number(s.total_paisa) - fromAccount - paidNow.reduce((t, p) => t + p.amount, 0),
    stillOwed: mine ? Number(mine.still_owed_paisa) : null,
    lateDays: mine?.late_days ?? 0,
    allowedByName: s.over_limit_by ? (people.get(s.over_limit_by) ?? null) : null,
    agent: agent.data ? { name: agent.data.full_name, phone: agent.data.phone } : null,
  };
}

/** The receipt of a sale: the sale, the company's details and a QR holding the bill number. */
export async function receiptOf(sale: SaleDetail, oneSize: string): Promise<ReceiptData> {
  const [company, qrSvg] = await Promise.all([
    loadCompany(),
    QRCode.toString(sale.code, { type: "svg", margin: 0, errorCorrectionLevel: "M", color: { dark: "#000000", light: "#ffffff" } }),
  ]);
  return {
    code: sale.code,
    createdAt: sale.createdAt,
    place: sale.placeName,
    company,
    lines: sale.lines.map((l) => ({ name: `${l.productName} ${l.size ?? oneSize}`, qty: l.qty, parts: l.parts, line: l.line })),
    subtotal: sale.subtotal,
    discount: sale.discount,
    discountPct: sale.discountPct,
    total: sale.total,
    vatCharged: sale.vatCharged,
    vat: sale.vat,
    payments: sale.payments,
    cashReceived: sale.cashReceived,
    change: sale.change,
    seller: sale.sellerName,
    customerName: sale.customerName,
    customerPhone: sale.customerPhone,
    cancelled: sale.cancelledAt !== null,
    qrSvg,
  };
}

// ---------------------------------------------------------------- The sales dashboard (T24)

export type TopItem = {
  variantId: string; productId: string; productName: string; size: string | null; unit: Unit;
  qty: number; amount: number; photoUrl: string | null;
};

export type SalesSummary = {
  total: number;
  bills: number;
  cancelled: number;
  pieces: number;
  /** The lines added up before the bill discount (the top items' shares are of this). */
  linesTotal: number;
  /** Super Admin only (null for everyone else): after discount and VAT, at today's cost. */
  profit: number | null;
  /** Super Admin only: lines left out of the profit because their size has no cost. */
  noCost: number | null;
  /** Money that came in during the period (T38): counter payments and shops' payments, less money given back. */
  received: number;
  /** `received` by way; adds up to it. */
  methods: Partial<Record<ShopMethod, number>>;
  top: TopItem[];
  categories: { id: string | null; name: string | null; amount: number }[];
  /** Each salesperson, only when the summary is for everyone. */
  people: { id: string | null; name: string | null; total: number; bills: number }[] | null;
  places: { id: string; name: string; total: number; bills: number }[];
  trend: TrendRow[];
};

type SummaryJson = {
  total: number | string; bills: number; cancelled: number; pieces: number | string; lines_total: number | string;
  profit: number | string | null; no_cost: number | null; received: number | string;
  methods: Record<string, number | string>;
  top: { variant_id: string; product_id: string; product_name: string; size: string | null; unit: Unit; qty: number | string; amount: number | string }[];
  categories: { id: string | null; name: string | null; amount: number | string }[];
  people: { id: string | null; name: string | null; total: number | string; bills: number }[] | null;
  places: { id: string; name: string; total: number | string; bills: number }[];
  trend: { at: string; total: number | string; profit: number | string | null }[];
};

/**
 * The dashboard's totals from sales_summary(): sales from `from` to `to`
 * (ISO; null = no limit), by one person (null = everyone: needs "See
 * everyone's sales") at one place (null = all). Cancelled sales are left out.
 * The database refuses what the person may not see ("not_allowed").
 */
export async function loadSalesSummary(opts: {
  from: string | null; to?: string | null; person: string | null; place: string | null; bucket?: "hour" | "day";
}): Promise<SalesSummary> {
  const supabase = await createClient();
  const [{ data, error }, picture] = await Promise.all([
    supabase.rpc("sales_summary", {
      p_from: opts.from, p_to: opts.to ?? null, p_person: opts.person, p_location: opts.place, p_bucket: opts.bucket ?? "day",
    }),
    loadPictures(),
  ]);
  if (error) throw new Error(`Couldn't read the sales summary: ${error.message}`);
  const r = data as SummaryJson;
  const num = (v: number | string | null) => (v === null ? null : Number(v));
  return {
    total: Number(r.total),
    bills: r.bills,
    cancelled: r.cancelled,
    pieces: Number(r.pieces),
    linesTotal: Number(r.lines_total),
    profit: num(r.profit),
    noCost: r.no_cost,
    received: Number(r.received),
    methods: Object.fromEntries(Object.entries(r.methods).map(([m, a]) => [m, Number(a)])),
    top: r.top.map((t) => ({
      variantId: t.variant_id, productId: t.product_id, productName: t.product_name, size: t.size, unit: t.unit,
      qty: Number(t.qty), amount: Number(t.amount), photoUrl: picture(t.product_id),
    })),
    categories: r.categories.map((c) => ({ id: c.id, name: c.name, amount: Number(c.amount) })),
    people: r.people?.map((p) => ({ id: p.id, name: p.name, total: Number(p.total), bills: p.bills })) ?? null,
    places: r.places.map((p) => ({ id: p.id, name: p.name, total: Number(p.total), bills: p.bills })),
    trend: r.trend.map((t) => ({ at: t.at, total: Number(t.total), profit: num(t.profit) })),
  };
}
