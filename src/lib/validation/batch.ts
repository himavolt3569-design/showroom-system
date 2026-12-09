// Checks for the batch form (T12). The database has the same rules
// (supabase/migrations/*_batches.sql). The form sends text as typed; this turns
// it into what the product_batches table takes.

import { DEFAULT_WARN_DAYS, MAX_WARN_DAYS, dayText, parseDay } from "../expiry";

export const BATCH_NO_MAX = 40;
export const MAX_WARRANTY_MONTHS = 240;

export type BatchForm = { variantId: string; batchNo: string; expiresOn: string; warrantyMonths: string };

export type BatchProblem = "noSize" | "badBatchNo" | "badExpiry" | "badWarranty";

export type BatchPayload = {
  variant_id: string;
  batch_no: string;
  /** "YYYY-MM-DD", or null when the batch doesn't expire. */
  expires_on: string | null;
  warranty_months: number | null;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WHOLE = /^\d+$/;

export function checkBatch(form: BatchForm): { ok: true; payload: BatchPayload } | { ok: false; problems: BatchProblem[] } {
  const problems: BatchProblem[] = [];
  const variantId = (form.variantId ?? "").trim();
  if (!UUID.test(variantId)) problems.push("noSize");

  const batchNo = (form.batchNo ?? "").trim().replace(/\s+/g, " ");
  if (!batchNo || batchNo.length > BATCH_NO_MAX) problems.push("badBatchNo");

  const expiryText = (form.expiresOn ?? "").trim();
  const expiresOn = expiryText ? parseDay(expiryText) : null;
  if (expiryText && !expiresOn) problems.push("badExpiry");

  const warrantyText = (form.warrantyMonths ?? "").trim();
  const warranty = warrantyText ? (WHOLE.test(warrantyText) ? Number(warrantyText) : NaN) : null;
  if (warranty !== null && !(warranty >= 1 && warranty <= MAX_WARRANTY_MONTHS)) problems.push("badWarranty");

  if (problems.length) return { ok: false, problems };
  return {
    ok: true,
    payload: { variant_id: variantId, batch_no: batchNo, expires_on: expiresOn ? dayText(expiresOn) : null, warranty_months: warranty },
  };
}

/** A product's warning days as typed: empty → the default (30); 1–365 whole days; anything else → null. */
export function checkWarnDays(text: string): number | null {
  const value = (text ?? "").trim();
  if (!value) return DEFAULT_WARN_DAYS;
  if (!WHOLE.test(value)) return null;
  const days = Number(value);
  return days >= 1 && days <= MAX_WARN_DAYS ? days : null;
}
