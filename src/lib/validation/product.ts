// Checks for the product form (T9). The database has the same rules
// (supabase/migrations/*_products.sql), so a bad value can't slip past either.
// The form sends text as typed; this turns it into what save_product() takes.

import { tidyName } from "../catalog-rules";
import { checkBatch, checkWarnDays } from "./batch";
import { checkLowStock, type StockPayload } from "./stock";
import { MAX_MOVE_QTY } from "../stock-rules";
import { isUnit, MAX_SET_QTY, MAX_SETS, PACK_UNITS, rsToPaisa, type QtyPrice, type Unit } from "../product-rules";

export const PRODUCT_NAME_MAX = 100;
export const SIZE_MAX = 40;
export const DESCRIPTION_MAX = 1000;
export const MAX_SIZES = 30;

/** One size as the form holds it: text, exactly as typed. */
export type SizeForm = {
  id?: string;
  size: string;
  unit: string;
  packSize: string;
  mrp: string;
  /** The selling price, worked out from MRP and the discount on the form (developer, 2026-12-15). */
  price: string;
  /** The discount as typed. Left out = not touched: the saved price stands. */
  discount?: string;
  qtyPrices: { qty: string; price: string }[];
  barcode: string;
  /** The rupee price every external shop pays (T34). Left out = not touched. */
  shopPrice?: string;
  /** What one unit cost Prem Sir (T11). Only on his form; nobody else's has it. */
  cost?: string;
  /** Low on stock at or below this many (T13). Empty = 10. */
  lowStock?: string;
  /** What is in stock now: only for a size that isn't saved yet. Empty = none. */
  stockQty?: string;
  stockBatch?: string;
  stockExpiry?: string;
};

/** A new, empty size row. */
export const emptySize = (): SizeForm => ({ size: "", unit: "piece", packSize: "1", mrp: "", price: "", qtyPrices: [], barcode: "", lowStock: "10", shopPrice: "" });

export type ProductForm = {
  id?: string;
  name: string;
  categoryId: string;
  subCategoryId: string;
  brandId: string;
  description: string;
  commissionPct: string;
  /** Days before expiry that batches show as "Expiring soon" (T12). Empty = 30. */
  expiryWarnDays: string;
  sizes: SizeForm[];
};

export type ProductProblem = "badName" | "noCategory" | "badDescription" | "badCommission" | "badWarnDays" | "noSizes" | "tooManySizes";
export type SizeProblem =
  | "badSize" | "sameSize" | "badUnit" | "badPackSize" | "badMrp" | "badPrice" | "priceNeedsMrp" | "priceAboveMrp"
  | "badBarcode" | "sameBarcode" | "badQtyPrice" | "setNeedsPrice" | "setAboveMrp" | "setDearer" | "sameSetQty"
  | "badCost" | "badLowStock" | "badStockQty" | "badBatchNo" | "badExpiry" | "badShopPrice" | "shopPriceAboveMrp";

/** What save_product() takes (supabase/migrations/*_products.sql). */
export type ProductPayload = {
  id?: string;
  name: string;
  category_id: string;
  sub_category_id: string | null;
  brand_id: string | null;
  description: string | null;
  commission_pct: number | null;
  expiry_warn_days: number;
  variants: {
    id?: string;
    size: string | null;
    unit: Unit;
    pack_size: number;
    mrp_paisa: number | null;
    price_paisa: number | null;
    qty_prices: QtyPrice[];
    barcode: string | null;
    /** What every external shop pays (T34), or null for MRP minus a percentage. Left out = keep the saved one. */
    shop_price_paisa?: number | null;
    /** Super Admin only (T11): paisa, or null to clear. Left out = keep the saved cost. */
    cost_paisa?: number | null;
    /** Low on stock at or below this many (T13). */
    low_stock_at: number;
  }[];
};

/** Stock to add for one new size, as move_stock() takes it (without the size's id). */
export type FirstStock = Pick<StockPayload, "qty" | "new_batch">;

export type ProductCheck =
  /** `stock`: per size in form order, null = none. Only when asked for. */
  | { ok: true; payload: ProductPayload; stock?: (FirstStock | null)[] }
  | { ok: false; problems: ProductProblem[]; sizeProblems: SizeProblem[][] };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BARCODE = /^[0-9A-Za-z-]{4,40}$/;
const WHOLE = /^\d+$/;
const PERCENT = /^\d{1,3}(\.\d{1,2})?$/;

const uuidOrNull = (value: string) => (UUID.test(value.trim()) ? value.trim() : null);

/**
 * Checks the whole form. With `prices` false (the person can't change prices),
 * MRP, selling price, set prices and commission are not checked, and are sent
 * empty; the database keeps the ones already saved. With `costs` true (Super
 * Admin only, decided on the server) each size's cost is checked and sent;
 * otherwise no cost is sent at all, whatever the form holds. With `stock` true
 * (the person may move stock), each new size's first stock is checked too.
 */
export function checkProduct(form: ProductForm, { prices, costs = false, stock = false }: { prices: boolean; costs?: boolean; stock?: boolean }): ProductCheck {
  const problems: ProductProblem[] = [];
  const name = tidyName(form.name ?? "");
  if (!name || name.length > PRODUCT_NAME_MAX) problems.push("badName");
  const categoryId = uuidOrNull(form.categoryId ?? "");
  if (!categoryId) problems.push("noCategory");
  const description = (form.description ?? "").trim();
  if (description.length > DESCRIPTION_MAX) problems.push("badDescription");

  let commission: number | null = null;
  const commissionText = (form.commissionPct ?? "").trim();
  if (prices && commissionText) {
    commission = PERCENT.test(commissionText) ? Number(commissionText) : NaN;
    if (!(commission >= 0 && commission <= 100)) problems.push("badCommission");
  }

  const warnDays = checkWarnDays(form.expiryWarnDays ?? "");
  if (warnDays === null) problems.push("badWarnDays");

  const sizes = form.sizes ?? [];
  if (!sizes.length) problems.push("noSizes");
  if (sizes.length > MAX_SIZES) problems.push("tooManySizes");

  const sizeKeys = sizes.map((s) => tidyName(s.size ?? "").toLowerCase());
  const barcodes = sizes.map((s) => (s.barcode ?? "").trim());

  const variants: ProductPayload["variants"] = [];
  const firstStock: (FirstStock | null)[] = [];
  const sizeProblems = sizes.map((s, index) => {
    const found: SizeProblem[] = [];
    const size = tidyName(s.size ?? "");
    if (size.length > SIZE_MAX) found.push("badSize");
    if (sizeKeys.indexOf(sizeKeys[index]) !== index) found.push("sameSize");

    const unit = isUnit(s.unit) ? s.unit : null;
    if (!unit) found.push("badUnit");
    let packSize = 1;
    if (unit === "dozen") packSize = 12;
    else if (unit && PACK_UNITS.includes(unit)) {
      const text = (s.packSize ?? "").trim();
      packSize = WHOLE.test(text) ? Number(text) : NaN;
      if (!(packSize >= 1 && packSize <= 10000)) found.push("badPackSize");
    }

    const barcode = barcodes[index];
    if (barcode && !BARCODE.test(barcode)) found.push("badBarcode");
    if (barcode && barcodes.indexOf(barcode) !== index) found.push("sameBarcode");

    let mrp: number | null = null;
    let price: number | null = null;
    const sets: QtyPrice[] = [];
    if (prices) {
      mrp = rsToPaisa(s.mrp ?? "");
      price = rsToPaisa(s.price ?? "");
      if (mrp !== null && !(mrp > 0)) found.push("badMrp");
      if (price !== null && !(price > 0)) found.push("badPrice");
      if (price !== null && mrp === null) found.push("priceNeedsMrp");
      if (mrp && price && price > mrp) found.push("priceAboveMrp");

      const rows = (s.qtyPrices ?? []).filter((q) => (q.qty ?? "").trim() || (q.price ?? "").trim());
      const qtys = new Set<number>();
      for (const row of rows) {
        const qtyText = (row.qty ?? "").trim();
        const qty = WHOLE.test(qtyText) ? Number(qtyText) : NaN;
        const setPrice = rsToPaisa(row.price ?? "");
        if (!(qty >= 2 && qty <= MAX_SET_QTY) || !(setPrice !== null && setPrice > 0)) {
          found.push("badQtyPrice");
          continue;
        }
        if (qtys.has(qty)) found.push("sameSetQty");
        qtys.add(qty);
        if (!price) found.push("setNeedsPrice");
        else if (setPrice > qty * price) found.push("setDearer");
        if (mrp && setPrice > qty * mrp) found.push("setAboveMrp");
        sets.push({ qty, price: setPrice });
      }
      if (rows.length > MAX_SETS) found.push("badQtyPrice");
      sets.sort((a, b) => a.qty - b.qty);
    }

    let shopPrice: number | null = null;
    const sendsShopPrice = prices && s.shopPrice !== undefined;
    if (sendsShopPrice) {
      shopPrice = rsToPaisa(s.shopPrice ?? "");
      if (shopPrice !== null && !(shopPrice > 0)) found.push("badShopPrice");
      else if (shopPrice && mrp && shopPrice > mrp) found.push("shopPriceAboveMrp");
    }

    let cost: number | null = null;
    if (costs) {
      cost = rsToPaisa(s.cost ?? "");
      if (cost !== null && !(cost > 0)) found.push("badCost");
    }

    const lowStock = checkLowStock(s.lowStock ?? "");
    if (lowStock === null) found.push("badLowStock");

    const first = stock && !s.id ? checkFirstStock(s) : { stock: null, problems: [] };
    found.push(...first.problems);
    firstStock.push(first.stock);

    variants.push({
      ...(s.id && UUID.test(s.id) ? { id: s.id } : {}),
      size: size || null,
      unit: unit ?? "piece",
      pack_size: packSize,
      mrp_paisa: mrp,
      price_paisa: price,
      qty_prices: sets,
      barcode: barcode || null,
      ...(sendsShopPrice ? { shop_price_paisa: shopPrice } : {}),
      ...(costs ? { cost_paisa: cost } : {}),
      low_stock_at: lowStock ?? 0,
    });
    return [...new Set(found)];
  });

  if (problems.length || sizeProblems.some((p) => p.length)) return { ok: false, problems, sizeProblems };
  return {
    ok: true,
    payload: {
      ...(form.id && UUID.test(form.id) ? { id: form.id } : {}),
      name,
      category_id: categoryId!,
      sub_category_id: uuidOrNull(form.subCategoryId ?? ""),
      brand_id: uuidOrNull(form.brandId ?? ""),
      description: description || null,
      commission_pct: commission,
      expiry_warn_days: warnDays!,
      variants,
    },
    ...(stock ? { stock: firstStock } : {}),
  };
}

/** A new size's stock as typed. A batch number is needed only with an expiry date, as on the Stock page. */
function checkFirstStock(s: SizeForm): { stock: FirstStock | null; problems: SizeProblem[] } {
  const qtyText = (s.stockQty ?? "").trim();
  const hasBatch = Boolean((s.stockBatch ?? "").trim() || (s.stockExpiry ?? "").trim());
  if (/^0*$/.test(qtyText) && !hasBatch) return { stock: null, problems: [] };

  const problems: SizeProblem[] = [];
  const qty = WHOLE.test(qtyText) ? Number(qtyText) : NaN;
  if (!(qty >= 1 && qty <= MAX_MOVE_QTY)) problems.push("badStockQty");
  if (!hasBatch) return { stock: problems.length ? null : { qty }, problems };

  // The size has no id yet, so any valid one stands in for it.
  const batch = checkBatch({ variantId: "00000000-0000-4000-8000-000000000000", batchNo: s.stockBatch ?? "", expiresOn: s.stockExpiry ?? "", warrantyMonths: "" });
  if (!batch.ok) problems.push(...batch.problems.filter((p) => p === "badBatchNo" || p === "badExpiry"));
  if (problems.length || !batch.ok) return { stock: null, problems };
  const { batch_no, expires_on, warranty_months } = batch.payload;
  return { stock: { qty, new_batch: { batch_no, expires_on, warranty_months } }, problems };
}
