// Checks for the product form (T9). The database has the same rules
// (supabase/migrations/*_products.sql), so a bad value can't slip past either.
// The form sends text as typed; this turns it into what save_product() takes.

import { tidyName } from "../catalog-rules";
import { checkWarnDays } from "./batch";
import { checkLowStock } from "./stock";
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
  price: string;
  qtyPrices: { qty: string; price: string }[];
  barcode: string;
  /** What one unit cost Prem Sir (T11). Only on his form; nobody else's has it. */
  cost?: string;
  /** Low on stock at or below this many (T13). Empty = 10. */
  lowStock?: string;
};

/** A new, empty size row. */
export const emptySize = (): SizeForm => ({ size: "", unit: "piece", packSize: "1", mrp: "", price: "", qtyPrices: [], barcode: "", lowStock: "10" });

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
  | "badCost" | "badLowStock";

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
    /** Super Admin only (T11): paisa, or null to clear. Left out = keep the saved cost. */
    cost_paisa?: number | null;
    /** Low on stock at or below this many (T13). */
    low_stock_at: number;
  }[];
};

export type ProductCheck =
  | { ok: true; payload: ProductPayload }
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
 * otherwise no cost is sent at all, whatever the form holds.
 */
export function checkProduct(form: ProductForm, { prices, costs = false }: { prices: boolean; costs?: boolean }): ProductCheck {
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

    let cost: number | null = null;
    if (costs) {
      cost = rsToPaisa(s.cost ?? "");
      if (cost !== null && !(cost > 0)) found.push("badCost");
    }

    const lowStock = checkLowStock(s.lowStock ?? "");
    if (lowStock === null) found.push("badLowStock");

    variants.push({
      ...(s.id && UUID.test(s.id) ? { id: s.id } : {}),
      size: size || null,
      unit: unit ?? "piece",
      pack_size: packSize,
      mrp_paisa: mrp,
      price_paisa: price,
      qty_prices: sets,
      barcode: barcode || null,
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
  };
}
