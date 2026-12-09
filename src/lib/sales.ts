import "server-only";
import { cache } from "react";
import { getCurrentUser } from "./auth";
import { loadPictures } from "./pictures";
import type { QtyPrice, Unit } from "./product-rules";
import type { CounterItem } from "./sale-rules";
import { createClient } from "./supabase/server";

// Sales at the counter (T23). T23a: the company's VAT-on-sales switch; T23b:
// what the counter sells.

/** VAT on sales is switched on for the company (Settings → General). Read once per request. */
export const salesVatOn = cache(async (): Promise<boolean> => {
  await getCurrentUser();
  const supabase = await createClient();
  const { data, error } = await supabase.from("company_settings").select("sales_vat_on").maybeSingle();
  if (error) throw new Error(`Couldn't read company settings: ${error.message}`);
  return Boolean((data as { sales_vat_on: boolean } | null)?.sales_vat_on);
});

// ---------------------------------------------------------------- The counter (T23b)

type CounterRow = {
  variant_id: string; variant_code: string; barcode: string | null; size: string | null; unit: Unit; sort: number;
  product_id: string; product_code: string; product_name: string; expiry_warn_days: number;
  price_paisa: number | string; mrp_paisa: number | string | null; qty_prices: QtyPrice[];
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
  return (data as CounterRow[]).map((r) => ({
    variantId: r.variant_id,
    variantCode: r.variant_code,
    barcode: r.barcode,
    size: r.size,
    unit: r.unit,
    productId: r.product_id,
    productCode: r.product_code,
    productName: r.product_name,
    photoUrl: picture(r.product_id),
    price: Number(r.price_paisa),
    mrp: r.mrp_paisa === null ? null : Number(r.mrp_paisa),
    qtyPrices: r.qty_prices ?? [],
    warnDays: r.expiry_warn_days,
    looseQty: Number(r.loose_qty),
    batches: r.batches.map((b) => ({ id: b.id, code: b.code, batchNo: b.batch_no, expiresOn: b.expires_on, qty: Number(b.qty), seq: b.seq })),
  }));
}
