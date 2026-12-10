"use server";

import { revalidatePath } from "next/cache";
import { nameKey } from "@/lib/catalog-rules";
import { can } from "@/lib/permissions";
import { pickPicture } from "@/lib/pictures";
import { findByCode, nepalToday, scanAllowed, type ScanAllowed, type ScanResult } from "@/lib/scan";
import { isSaleCode } from "@/lib/receipt-rules";
import { isOurCode, tidyScan } from "@/lib/scan-rules";
import { isUuid } from "@/lib/staff";
import { createClient } from "@/lib/supabase/server";

// Scanning (T17). Anyone logged in may scan; find_by_code() decides what they
// see. "Add this barcode to a size" needs "Add and edit products" and runs as
// the person, so the change log names them.

export type ScanAnswer =
  | { ok: true; result: ScanResult; allowed: ScanAllowed; /** Nepal's today, AD "2026-12-09". */ today: string }
  | { ok: false; reason: "badCode" | "failed" }
  /** A receipt's QR (T23c): the sale with that bill number, for someone who may read it. */
  | { ok: "sale"; id: string };

/** Looks up what a camera or scanner read (or what was typed). */
export async function scanCode(raw: string): Promise<ScanAnswer> {
  const code = tidyScan(String(raw ?? ""));
  if (!code) return { ok: false, reason: "badCode" };
  try {
    if (isSaleCode(code)) {
      // RLS: only the seller, "Cancel sales" and Super Admin find it; others
      // look it up as an item code, like any other code.
      const supabase = await createClient();
      const { data } = await supabase.from("sales").select("id").eq("code", code).maybeSingle();
      if (data) return { ok: "sale", id: (data as { id: string }).id };
    }
    const [result, allowed, today] = await Promise.all([findByCode(code), scanAllowed(), nepalToday()]);
    return { ok: true, result, allowed, today };
  } catch (e) {
    console.error("scanCode:", e instanceof Error ? e.message : e);
    return { ok: false, reason: "failed" };
  }
}

export type SizeChoice = {
  variantId: string; productName: string; productCode: string; size: string | null; barcode: string | null;
  /** The product's photo, or its category's. */
  photoUrl: string | null;
};

/** Sizes whose product name or code has the typed text, for "Add this barcode to a size". */
export async function findSizes(query: string): Promise<SizeChoice[]> {
  const key = nameKey(String(query ?? ""));
  if (key.length < 2 || !(await can("products.edit"))) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("products")
    .select("name, code, photo_path, categories(photo_path), product_variants(id, size, barcode, sort, deleted_at)")
    .is("deleted_at", null)
    .order("name")
    .limit(300);
  if (error) {
    console.error("findSizes:", error.message);
    return [];
  }
  type Row = {
    name: string; code: string; photo_path: string | null; categories: { photo_path: string | null } | null;
    product_variants: { id: string; size: string | null; barcode: string | null; sort: number; deleted_at: string | null }[] };
  return (data as unknown as Row[])
    .filter((p) => nameKey(p.name).includes(key) || nameKey(p.code).includes(key))
    .flatMap((p) =>
      p.product_variants
        .filter((v) => v.deleted_at === null)
        .sort((a, b) => a.sort - b.sort)
        .map((v) => ({
          variantId: v.id, productName: p.name, productCode: p.code, size: v.size, barcode: v.barcode,
          photoUrl: pickPicture(p.photo_path, p.categories?.photo_path ?? null),
        })),
    )
    .slice(0, 30);
}

export type BarcodeReason = "notAllowed" | "badBarcode" | "ourCode" | "hasBarcode" | "barcodeTaken" | "sizeGone" | "failed";

/** Saves a maker's barcode on a size that has none. */
export async function addMakerBarcode(variantId: string, raw: string): Promise<{ ok: true } | { ok: false; reason: BarcodeReason }> {
  if (!(await can("products.edit"))) return { ok: false, reason: "notAllowed" };
  const code = tidyScan(String(raw ?? ""));
  if (!code) return { ok: false, reason: "badBarcode" };
  if (isOurCode(code)) return { ok: false, reason: "ourCode" };
  if (!isUuid(variantId)) return { ok: false, reason: "failed" };

  const supabase = await createClient();
  const { error } = await supabase.rpc("set_maker_barcode", { p_variant: variantId, p_barcode: code });
  if (error) {
    const known: [string, BarcodeReason][] = [
      ["not_allowed", "notAllowed"], ["bad_barcode", "badBarcode"], ["our_code", "ourCode"], ["has_barcode", "hasBarcode"],
      ["barcode_taken", "barcodeTaken"], ["size_deleted", "sizeGone"],
    ];
    const hit = known.find(([word]) => error.message.includes(word));
    if (!hit) console.error("addMakerBarcode:", error.code, error.message);
    return { ok: false, reason: hit ? hit[1] : error.code === "23505" ? "barcodeTaken" : "failed" };
  }
  revalidatePath("/inventory/products", "layout");
  return { ok: true };
}
