"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { validName } from "@/lib/catalog-rules";
import { can } from "@/lib/permissions";
import type { OnlinePhoto } from "@/lib/photo-rules";
import { fillPhoto, PHOTO_MAX_BYTES, saveOnlinePhoto, savePhoto, searchPhotos } from "@/lib/photo-search";
import { isUuid } from "@/lib/staff";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// Category photos (T8, developer's request). Needs "Add and edit products".
// Files are saved by the server with the secret key, in the logged-in person's
// name (the change log names them).

export type PhotoProblem = "notAllowed" | "badName" | "searchFailed" | "badPhoto" | "failed";
export type SearchResult = { ok: true; photos: OnlinePhoto[] } | { ok: false; reason: PhotoProblem };
export type PhotoResult = { ok: true } | { ok: false; reason: PhotoProblem };

async function editor(): Promise<string | null> {
  const me = await getCurrentUser();
  return (await can("products.edit")) ? me.id : null;
}

function done(): PhotoResult {
  revalidatePath("/inventory", "layout");
  return { ok: true };
}

/** Free photos for the words typed in the photo picker. */
export async function searchCategoryPhotos(query: string): Promise<SearchResult> {
  if (!(await editor())) return { ok: false, reason: "notAllowed" };
  const words = validName(query);
  if (!words) return { ok: false, reason: "badName" };
  try {
    return { ok: true, photos: (await searchPhotos(words.toLowerCase(), true)).slice(0, 18) };
  } catch (error) {
    console.error("searchCategoryPhotos:", error instanceof Error ? error.message : error);
    return { ok: false, reason: "searchFailed" };
  }
}

/** Uses a photo picked from the online results. */
export async function chooseOnlinePhoto(categoryId: string, photoId: string): Promise<PhotoResult> {
  const actor = await editor();
  if (!actor) return { ok: false, reason: "notAllowed" };
  if (!isUuid(categoryId) || !isUuid(photoId)) return { ok: false, reason: "failed" };
  return (await saveOnlinePhoto(actor, categoryId, photoId)) ? done() : { ok: false, reason: "failed" };
}

/** A photo from the device, already made small in the browser. */
export async function uploadCategoryPhoto(categoryId: string, formData: FormData): Promise<PhotoResult> {
  const actor = await editor();
  if (!actor) return { ok: false, reason: "notAllowed" };
  const file = formData.get("photo");
  if (!isUuid(categoryId) || !(file instanceof File)) return { ok: false, reason: "failed" };
  if (!["image/webp", "image/jpeg", "image/png"].includes(file.type) || file.size === 0 || file.size > PHOTO_MAX_BYTES) {
    return { ok: false, reason: "badPhoto" };
  }
  return (await savePhoto(actor, categoryId, { bytes: file, type: file.type }, null)) ? done() : { ok: false, reason: "failed" };
}

/** Back to the plain tile. The old file stays in storage (nothing is deleted). */
export async function removeCategoryPhoto(categoryId: string): Promise<PhotoResult> {
  const actor = await editor();
  if (!actor || !isUuid(categoryId)) return { ok: false, reason: "notAllowed" };
  const { error } = await createAdminClient(actor)
    .from("categories")
    .update({ photo_path: null, photo_credit: null })
    .eq("id", categoryId)
    .is("deleted_at", null);
  if (error) {
    console.error("removeCategoryPhoto:", error.message);
    return { ok: false, reason: "failed" };
  }
  return done();
}

const FILL_AT_ONCE = 10;

/** Looks for photos for up to 10 categories that have none, in the background. */
export async function fillMissingPhotos(): Promise<{ ok: true; count: number } | { ok: false; reason: PhotoProblem }> {
  const actor = await editor();
  if (!actor) return { ok: false, reason: "notAllowed" };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("categories")
    .select("id, name")
    .is("deleted_at", null)
    .is("photo_path", null)
    .order("name")
    .limit(FILL_AT_ONCE);
  if (error) return { ok: false, reason: "failed" };
  const missing = data as { id: string; name: string }[];
  after(async () => {
    // One at a time, to stay gentle with Openverse.
    for (const c of missing) await fillPhoto(actor, c.id, c.name);
  });
  return { ok: true, count: missing.length };
}
