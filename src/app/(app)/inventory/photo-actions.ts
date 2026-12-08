"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { validName } from "@/lib/catalog-rules";
import { can } from "@/lib/permissions";
import type { OnlinePhoto } from "@/lib/photo-rules";
import { fillPhoto, isPhotoOwner, PHOTO_MAX_BYTES, saveOnlinePhoto, savePhoto, searchPhotos, type PhotoOwner } from "@/lib/photo-search";
import { isUuid } from "@/lib/staff";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// Photos for categories (T8) and products (developer's request, 2026-12-08).
// Needs "Add and edit products". Files are saved by the server with the secret
// key, in the logged-in person's name (the change log names them).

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

const target = (owner: unknown, id: string): owner is PhotoOwner => isPhotoOwner(owner) && isUuid(id);

/** Free photos for the words typed in the photo picker. */
export async function searchOnlinePhotos(query: string): Promise<SearchResult> {
  if (!(await editor())) return { ok: false, reason: "notAllowed" };
  const words = validName(query);
  if (!words) return { ok: false, reason: "badName" };
  try {
    return { ok: true, photos: (await searchPhotos(words.toLowerCase(), true)).slice(0, 18) };
  } catch (error) {
    console.error("searchOnlinePhotos:", error instanceof Error ? error.message : error);
    return { ok: false, reason: "searchFailed" };
  }
}

/** Uses a photo picked from the online results. */
export async function chooseOnlinePhoto(owner: PhotoOwner, id: string, photoId: string): Promise<PhotoResult> {
  const actor = await editor();
  if (!actor) return { ok: false, reason: "notAllowed" };
  if (!target(owner, id) || !isUuid(photoId)) return { ok: false, reason: "failed" };
  return (await saveOnlinePhoto(owner, actor, id, photoId)) ? done() : { ok: false, reason: "failed" };
}

/** A photo from the device, already made small in the browser. */
export async function uploadPhoto(owner: PhotoOwner, id: string, formData: FormData): Promise<PhotoResult> {
  const actor = await editor();
  if (!actor) return { ok: false, reason: "notAllowed" };
  const file = formData.get("photo");
  if (!target(owner, id) || !(file instanceof File)) return { ok: false, reason: "failed" };
  if (!["image/webp", "image/jpeg", "image/png"].includes(file.type) || file.size === 0 || file.size > PHOTO_MAX_BYTES) {
    return { ok: false, reason: "badPhoto" };
  }
  return (await savePhoto(owner, actor, id, { bytes: file, type: file.type }, null)) ? done() : { ok: false, reason: "failed" };
}

/** Back to no photo. The old file stays in storage (nothing is deleted). */
export async function removePhoto(owner: PhotoOwner, id: string): Promise<PhotoResult> {
  const actor = await editor();
  if (!actor) return { ok: false, reason: "notAllowed" };
  if (!target(owner, id)) return { ok: false, reason: "failed" };
  const { error } = await createAdminClient(actor)
    .from(owner)
    .update({ photo_path: null, photo_credit: null })
    .eq("id", id)
    .is("deleted_at", null);
  if (error) {
    console.error("removePhoto:", error.message);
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
