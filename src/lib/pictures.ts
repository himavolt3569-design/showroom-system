import "server-only";
import { cache } from "react";
import { getCurrentUser } from "./auth";
import { photoUrl } from "./photo-search";
import { createAdminClient } from "./supabase/admin";

// The picture shown beside a product wherever it is listed (developer,
// 2026-12-09: "if there is product and category, show the image"): the
// product's own photo, or else its category's photo, or else none. Photos are
// public files of the catalog (never cost or stock), so they are read with the
// secret key for anyone logged in, once per request.

/** By product id or product code (P0001). */
export type PictureOf = (productIdOrCode: string) => string | null;

/** The product's own photo, else its category's (null when neither has one). */
export function pickPicture(own: string | null, category: string | null): string | null {
  return photoUrl(own, "products") ?? photoUrl(category, "categories");
}

/** productId → picture, for every product (deleted ones too, for old lines). */
export const loadPictures = cache(async (): Promise<PictureOf> => {
  await getCurrentUser();
  const admin = createAdminClient();
  const { data, error } = await admin.from("products").select("id, code, photo_path, categories(photo_path)");
  if (error) throw new Error(`Couldn't read product photos: ${error.message}`);
  const map = new Map<string, string | null>();
  for (const p of data as unknown as { id: string; code: string; photo_path: string | null; categories: { photo_path: string | null } | null }[]) {
    const picture = pickPicture(p.photo_path, p.categories?.photo_path ?? null);
    map.set(p.id, picture);
    map.set(p.code, picture);
  }
  return (key) => map.get(key) ?? null;
});
