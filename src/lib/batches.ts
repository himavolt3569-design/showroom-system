import "server-only";
import { io } from "next/cache";
import { dayText, todayInNepal } from "./expiry";
import { loadPictures } from "./pictures";
import { createClient } from "./supabase/server";
import { warnIfCut } from "./supabase/max-rows";

// Reading batches (T12). Runs as the logged-in person, so RLS decides: "See
// products", "Add and edit products", "See expiry alerts" or "See stock" read
// batches. Only live rows; deleted ones are in Deleted items.

/** A batch as the pages use it: plain values, so it can go to the browser. */
export type Batch = {
  id: string;
  code: string;
  variantId: string;
  batchNo: string;
  /** "YYYY-MM-DD" (AD), or null when it doesn't expire. */
  expiresOn: string | null;
  warrantyMonths: number | null;
};

type BatchRow = { id: string; code: string; variant_id: string; batch_no: string; expires_on: string | null; warranty_months: number | null };

const toBatch = (b: BatchRow): Batch => ({
  id: b.id, code: b.code, variantId: b.variant_id, batchNo: b.batch_no, expiresOn: b.expires_on, warrantyMonths: b.warranty_months,
});

/** The live batches of these sizes, soonest expiry first (no date last), then oldest first. */
export async function loadBatches(variantIds: readonly string[]): Promise<Batch[]> {
  if (!variantIds.length) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("product_batches")
    .select("id, code, variant_id, batch_no, expires_on, warranty_months")
    .in("variant_id", [...variantIds])
    .is("deleted_at", null)
    .order("expires_on", { ascending: true, nullsFirst: false })
    .order("ordinal");
  if (error) throw new Error(`Couldn't read batches: ${error.message}`);
  return (data as BatchRow[]).map(toBatch);
}

/** One row of the Expiry Alerts page. */
export type ExpiryRow = Batch & {
  expiresOn: string;
  variantCode: string;
  size: string | null;
  productId: string;
  productCode: string;
  productName: string;
  photoUrl: string | null;
  warnDays: number;
};

type ExpiryDbRow = BatchRow & {
  expires_on: string; variant_code: string; size: string | null; product_id: string; product_code: string;
  product_name: string; photo_path: string | null; warn_days: number;
};

/**
 * Every live batch with an expiry date, earliest first. The database function
 * returns nothing without "See expiry alerts" (Super Admin has it).
 */
export async function loadExpiryList(): Promise<ExpiryRow[]> {
  const supabase = await createClient();
  const [{ data, error }, picture] = await Promise.all([supabase.rpc("expiry_batches"), loadPictures()]);
  if (error) throw new Error(`Couldn't read expiry dates: ${error.message}`);
  warnIfCut("expiry_batches", data);
  return (data as ExpiryDbRow[]).map((r) => ({
    ...toBatch(r),
    expiresOn: r.expires_on,
    variantCode: r.variant_code,
    size: r.size,
    productId: r.product_id,
    productCode: r.product_code,
    productName: r.product_name,
    photoUrl: picture(r.product_id),
    warnDays: r.warn_days,
  }));
}

/** Today's date in Nepal, "YYYY-MM-DD", read once on the server and passed down (so the browser can't disagree). */
export async function nepalToday(): Promise<string> {
  await io();
  return dayText(todayInNepal(new Date()));
}
