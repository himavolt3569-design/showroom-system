import "server-only";
import { getCurrentUser } from "./auth";
import { can } from "./permissions";
import { loadPictures } from "./pictures";
import type { Unit } from "./product-rules";
import { createAdminClient } from "./supabase/admin";
import { createClient } from "./supabase/server";
import { availableQty, type WriteOffReason, type WriteOffStatus } from "./write-off-rules";

// Write-offs (T14). Asked for with "Ask for adjustments and write-offs"
// (stock.adjust), approved by Super Admin or someone given "Approve
// write-offs" (writeoffs.approve). The database decides who reads what
// (write_off_list(), write_off_piles()); photos are in a private bucket and
// shown through short-lived links.

export const WRITE_OFF_PHOTO_BUCKET = "write-off-photos";

/** May the logged-in person ask for write-offs? */
export const canAskWriteOffs = () => can("stock.adjust");
/** May they approve or refuse them (never their own)? Super Admin always may. */
export const canApproveWriteOffs = () => can("writeoffs.approve");

export type WriteOff = {
  id: string;
  code: string;
  status: WriteOffStatus;
  reason: WriteOffReason;
  note: string | null;
  qty: number;
  photoPath: string;
  placeId: string;
  placeName: string;
  variantId: string;
  variantCode: string;
  size: string | null;
  unit: Unit;
  productId: string;
  productCode: string;
  productName: string;
  /** The product's picture (pictures.ts), not the write-off's photo. */
  pictureUrl: string | null;
  batchId: string | null;
  batchNo: string | null;
  batchCode: string | null;
  expiresOn: string | null;
  requestedBy: string | null;
  requestedByName: string | null;
  requestedAt: string;
  decidedBy: string | null;
  decidedByName: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
};

type WriteOffRow = {
  id: string; code: string; status: WriteOffStatus; reason: WriteOffReason; note: string | null; qty: number; photo_path: string;
  location_id: string; location_name: string; variant_id: string; variant_code: string; size: string | null; unit: Unit;
  product_id: string; product_code: string; product_name: string;
  batch_id: string | null; batch_no: string | null; batch_code: string | null; expires_on: string | null;
  requested_by: string | null; requested_by_name: string | null; requested_at: string;
  decided_by: string | null; decided_by_name: string | null; decided_at: string | null; decision_note: string | null;
};

async function readList(limit: number, id?: string): Promise<WriteOff[]> {
  await getCurrentUser();
  const supabase = await createClient();
  const [{ data, error }, picture] = await Promise.all([
    supabase.rpc("write_off_list", { p_limit: limit, ...(id ? { p_id: id } : {}) }),
    loadPictures(),
  ]);
  if (error) throw new Error(`Couldn't read write-offs: ${error.message}`);
  return (data as WriteOffRow[]).map((r) => ({
    id: r.id, code: r.code, status: r.status, reason: r.reason, note: r.note, qty: r.qty, photoPath: r.photo_path,
    placeId: r.location_id, placeName: r.location_name,
    variantId: r.variant_id, variantCode: r.variant_code, size: r.size, unit: r.unit,
    productId: r.product_id, productCode: r.product_code, productName: r.product_name, pictureUrl: picture(r.product_id),
    batchId: r.batch_id, batchNo: r.batch_no, batchCode: r.batch_code, expiresOn: r.expires_on ? r.expires_on.slice(0, 10) : null,
    requestedBy: r.requested_by, requestedByName: r.requested_by_name, requestedAt: r.requested_at,
    decidedBy: r.decided_by, decidedByName: r.decided_by_name, decidedAt: r.decided_at, decisionNote: r.decision_note,
  }));
}

/** Write-offs the person may read, waiting ones first, then newest. */
export const loadWriteOffs = (limit = 500) => readList(limit);

/** How many write-offs wait for a decision (the Dashboard's "Needs Your OK"): a count, not the rows. */
export async function countPendingWriteOffs(): Promise<number> {
  await getCurrentUser();
  const supabase = await createClient();
  const { count, error } = await supabase.from("write_offs").select("id", { count: "exact", head: true }).eq("status", "pending");
  if (error) throw new Error(`Couldn't count write-offs: ${error.message}`);
  return count ?? 0;
}

/** One write-off and a short-lived link to its photo, or null if it isn't there (or not theirs to read). */
export async function loadWriteOff(id: string): Promise<{ writeOff: WriteOff; photoUrl: string | null } | null> {
  const [writeOff] = await readList(1, id);
  if (!writeOff) return null;
  const { data } = await createAdminClient().storage.from(WRITE_OFF_PHOTO_BUCKET).createSignedUrl(writeOff.photoPath, 60 * 60);
  return { writeOff, photoUrl: data?.signedUrl ?? null };
}

/** A pile at a place that can be written off: stock there now, and what already waits on it. */
export type WriteOffPile = {
  placeId: string;
  variantId: string;
  variantCode: string;
  size: string | null;
  unit: Unit;
  productId: string;
  productCode: string;
  productName: string;
  photoUrl: string | null;
  batchId: string | null;
  batchNo: string | null;
  batchCode: string | null;
  expiresOn: string | null;
  qty: number;
  waiting: number;
  /** qty − waiting, never below 0. */
  available: number;
};

type PileRow = {
  variant_id: string; variant_code: string; size: string | null; unit: Unit;
  product_id: string; product_code: string; product_name: string;
  batch_id: string | null; batch_no: string | null; batch_code: string | null; expires_on: string | null;
  qty: number | string; waiting: number | string;
};

/** Every pile with stock at these places. Empty without "Ask for write-offs". */
export async function loadWriteOffPiles(placeIds: readonly string[]): Promise<WriteOffPile[]> {
  await getCurrentUser();
  const supabase = await createClient();
  const picture = await loadPictures();
  const lists = await Promise.all(
    placeIds.map(async (placeId) => {
      const { data, error } = await supabase.rpc("write_off_piles", { p_location: placeId });
      if (error) throw new Error(`Couldn't read stock to write off: ${error.message}`);
      return (data as PileRow[]).map((r): WriteOffPile => {
        const qty = Number(r.qty);
        const waiting = Number(r.waiting);
        return {
          placeId, variantId: r.variant_id, variantCode: r.variant_code, size: r.size, unit: r.unit,
          productId: r.product_id, productCode: r.product_code, productName: r.product_name, photoUrl: picture(r.product_id),
          batchId: r.batch_id, batchNo: r.batch_no, batchCode: r.batch_code, expiresOn: r.expires_on ? r.expires_on.slice(0, 10) : null,
          qty, waiting, available: availableQty({ qty, waiting }),
        };
      });
    }),
  );
  return lists.flat();
}

/** Uploads a write-off photo (made small in the browser) and returns its path. */
export async function uploadWriteOffPhoto(photo: File): Promise<string> {
  const ext = photo.type === "image/png" ? "png" : photo.type === "image/jpeg" ? "jpg" : "webp";
  const me = await getCurrentUser();
  const path = `${me.id}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
  const { error } = await createAdminClient()
    .storage.from(WRITE_OFF_PHOTO_BUCKET)
    .upload(path, photo, { contentType: photo.type, upsert: false });
  if (error) throw new Error(`Photo upload failed: ${error.message}`);
  return path;
}

/** Takes back a photo whose write-off was never saved (it belongs to no record). */
export async function removeUnusedWriteOffPhoto(path: string): Promise<void> {
  const { error } = await createAdminClient().storage.from(WRITE_OFF_PHOTO_BUCKET).remove([path]);
  if (error) console.error("removeUnusedWriteOffPhoto:", error.message);
}
