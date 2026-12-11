import "server-only";
import { cache } from "react";
import { getCurrentUser } from "./auth";
import { sortLabelItems, type PrinterSwitches } from "./label-rules";
import { loadPictures } from "./pictures";
import type { Unit } from "./product-rules";
import { createClient } from "./supabase/server";
import { warnIfCut } from "./supabase/max-rows";

// Barcode labels (T16). label_items() returns nothing without "Print
// barcodes", so a storekeeper can print labels without "See stock". Prices are
// selling price and MRP, never cost.

/** Something a label can be printed for: a batch (batch code) or a size (size code). Plain values for the browser. */
export type LabelItem = {
  code: string;
  variantId: string;
  batchId: string | null;
  productId: string;
  productCode: string;
  productName: string;
  /** The product's photo, or its category's. */
  photoUrl: string | null;
  size: string | null;
  unit: Unit;
  /** Paisa, or null. */
  mrp: number | null;
  price: number | null;
  batchNo: string | null;
  /** AD "2027-06-30", or null. */
  expiresOn: string | null;
  /** At the warehouse: the label count starts here. */
  onHand: number;
};

type ItemRow = {
  variant_id: string; batch_id: string | null; code: string; product_id: string; product_code: string; product_name: string;
  size: string | null; unit: Unit; mrp_paisa: number | string | null; price_paisa: number | string | null;
  batch_no: string | null; expires_on: string | null; on_hand: number | string;
};

const paisa = (v: number | string | null) => (v === null ? null : Number(v));

/** Every live size and batch that can be labelled: by product name, then code. */
export async function loadLabelItems(): Promise<LabelItem[]> {
  const supabase = await createClient();
  const [{ data, error }, picture] = await Promise.all([supabase.rpc("label_items"), loadPictures()]);
  if (error) throw new Error(`Couldn't read what can be labelled: ${error.message}`);
  warnIfCut("label_items", data);
  return sortLabelItems(
    (data as ItemRow[]).map((r) => ({
      code: r.code, variantId: r.variant_id, batchId: r.batch_id, productId: r.product_id, productCode: r.product_code,
      productName: r.product_name, photoUrl: picture(r.product_id), size: r.size, unit: r.unit, mrp: paisa(r.mrp_paisa), price: paisa(r.price_paisa),
      batchNo: r.batch_no, expiresOn: r.expires_on, onHand: Number(r.on_hand),
    })),
  );
}

/** Which printers are switched on (Settings → General). Read once per request. */
export const loadPrinterSwitches = cache(async (): Promise<PrinterSwitches> => {
  await getCurrentUser();
  const supabase = await createClient();
  const { data, error } = await supabase.from("company_settings").select("print_a4_on, print_58_on, print_80_on").maybeSingle();
  if (error) throw new Error(`Couldn't read company settings: ${error.message}`);
  const row = data as { print_a4_on: boolean; print_58_on: boolean; print_80_on: boolean } | null;
  return { a4: Boolean(row?.print_a4_on), r58: Boolean(row?.print_58_on), r80: Boolean(row?.print_80_on) };
});
