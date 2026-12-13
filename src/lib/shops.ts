import "server-only";
import { can } from "./permissions";
import { createAdminClient } from "./supabase/admin";
import { warnIfCut } from "./supabase/max-rows";
import { createClient } from "./supabase/server";
import { sortShops, type ShopKind, type Spot } from "./validation/shop";

// Branches (T28): own showrooms and external shops, one list
// (supabase/migrations/*_shops.sql). "Add and edit shops" opens them; RLS gives
// anyone else no rows.

const SHOP_BUCKET = "shop-files";

export type Shop = {
  id: string;
  kind: ShopKind;
  name: string;
  /** The owner of an external shop, the manager of a showroom. */
  contactName: string | null;
  phone: string | null;
  address: string | null;
  panVat: string | null;
  spot: Spot | null;
  note: string | null;
  photoUrl: string | null;
  active: boolean;
  /** Its stock place: always for a showroom, never for an external shop. */
  locationId: string | null;
};

type ShopRow = {
  id: string; kind: ShopKind; name: string; contact_name: string | null; phone: string | null; address: string | null;
  pan_vat: string | null; lat: number | string | null; lng: number | string | null; note: string | null;
  photo_path: string | null; is_active: boolean; location_id: string | null;
};

const SHOP_COLUMNS = "id, kind, name, contact_name, phone, address, pan_vat, lat, lng, note, photo_path, is_active, location_id";

/** "Add and edit shops". An own showroom is still only Super Admin's to change. */
export const canSeeShops = (): Promise<boolean> => can("shops.manage");

/** The rows with short-lived links to their photos (a private bucket). */
async function withPhotos(rows: ShopRow[]): Promise<Shop[]> {
  const paths = rows.map((r) => r.photo_path).filter((p): p is string => Boolean(p));
  const { data } = paths.length
    ? await createAdminClient().storage.from(SHOP_BUCKET).createSignedUrls(paths, 60 * 60)
    : { data: [] };
  const urls = new Map((data ?? []).map((item) => [item.path, item.signedUrl]));
  return rows.map((r) => ({
    id: r.id, kind: r.kind, name: r.name, contactName: r.contact_name, phone: r.phone, address: r.address, panVat: r.pan_vat,
    spot: r.lat !== null && r.lng !== null ? { lat: Number(r.lat), lng: Number(r.lng) } : null,
    note: r.note, photoUrl: urls.get(r.photo_path) || null, active: r.is_active, locationId: r.location_id,
  }));
}

/** Every branch: on first, then A to Z. */
export async function loadShops(): Promise<Shop[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("shops").select(SHOP_COLUMNS);
  if (error) throw new Error(`Couldn't read branches: ${error.message}`);
  warnIfCut("loadShops", data);
  return sortShops(await withPhotos(data as ShopRow[]));
}

export async function loadShop(id: string): Promise<Shop | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("shops").select(SHOP_COLUMNS).eq("id", id).maybeSingle();
  if (error) throw new Error(`Couldn't read the branch: ${error.message}`);
  return data ? (await withPhotos([data as ShopRow]))[0] : null;
}

/** Uploads a picture (already made small in the browser) into the shop's own folder and returns its path. */
export async function uploadShopFile(shopId: string, file: File): Promise<string> {
  const ext = file.type === "image/png" ? "png" : file.type === "image/jpeg" ? "jpg" : "webp";
  // A new name each time: old files are kept, never overwritten (nothing is deleted).
  const path = `${shopId}/${Date.now()}.${ext}`;
  const { error } = await createAdminClient().storage.from(SHOP_BUCKET).upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw new Error(`Upload failed: ${error.message}`);
  return path;
}
