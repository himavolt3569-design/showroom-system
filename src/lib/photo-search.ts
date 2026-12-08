import "server-only";
import { autoPhoto, FREE_LICENSES, photoQueries, rankPhotos, type OnlinePhoto } from "./photo-rules";
import { createAdminClient } from "./supabase/admin";
import { supabaseUrl } from "./supabase/env";

// Free photos for categories (T8) and products (developer's request): searched on Openverse
// (openverse.org, run by WordPress), only CC0 and public-domain photos, so
// they can be used in the app without credit or payment. No key is needed
// (1,000 searches a day). Openverse is slow (often 10–15 seconds) and
// sometimes answers 504, so every call has a time limit, StockSnap and
// everything else are searched at the same time, a failed search is tried once
// more, and good answers are remembered for a day. A chosen photo is copied
// into our own storage, so the app never depends on Openverse afterwards.

const API = "https://api.openverse.org/v1/images/";
// Openverse asks apps to say who they are. A generic name: no personal details.
const HEADERS = { "User-Agent": "PasalPal/1.0 (shop category photos)", Accept: "application/json" };
const TIMEOUT_MS = 20_000;
export const PHOTO_MAX_BYTES = 1_048_576;

/** What a photo belongs to: its table and its public bucket. */
export type PhotoOwner = "categories" | "products";
const BUCKETS: Record<PhotoOwner, string> = { categories: "category-photos", products: "product-photos" };
export const isPhotoOwner = (value: unknown): value is PhotoOwner => value === "categories" || value === "products";
const PHOTO_TYPES = new Map([["image/jpeg", "jpg"], ["image/png", "png"], ["image/webp", "webp"]]);

type ApiPhoto = {
  id: string; title?: string; creator?: string; license: string; source: string;
  foreign_landing_url?: string; width?: number; height?: number; tags?: { name: string }[];
};

function toPhoto(r: ApiPhoto): OnlinePhoto {
  return {
    id: r.id,
    thumb: `${API}${r.id}/thumb/`,
    title: r.title ?? "",
    // Some creators arrive URL-escaped ("Krzysztof%20Puszczy%u0144ski").
    creator: safeUnescape(r.creator ?? ""),
    license: r.license,
    source: r.source,
    url: r.foreign_landing_url ?? "",
    width: r.width ?? 0,
    height: r.height ?? 0,
    tags: (r.tags ?? []).map((t) => t.name),
  };
}

function safeUnescape(value: string): string {
  try {
    return decodeURIComponent(value.replace(/%u([0-9a-f]{4})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16))));
  } catch {
    return value;
  }
}

/** Good answers, remembered for a day (per server instance). */
const remembered = new Map<string, { at: number; photos: OnlinePhoto[] }>();
const DAY_MS = 24 * 3_600_000;

async function searchOnce(query: string, source?: "stocksnap"): Promise<OnlinePhoto[]> {
  const key = `${source ?? "all"}:${query}`;
  const hit = remembered.get(key);
  if (hit && Date.now() - hit.at < DAY_MS) return hit.photos;

  const params = new URLSearchParams({ q: query, license: FREE_LICENSES.join(","), mature: "false", page_size: "20" });
  if (source) params.set("source", source);
  else params.set("category", "photograph");
  const response = await fetch(`${API}?${params}`, { headers: HEADERS, signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  if (!response.ok) throw new Error(`Openverse ${response.status}`);
  const body = (await response.json()) as { results?: ApiPhoto[] };
  const photos = (body.results ?? []).map(toPhoto);
  remembered.set(key, { at: Date.now(), photos });
  if (remembered.size > 500) remembered.delete(remembered.keys().next().value!);
  return photos;
}

/**
 * Free photos for a search, best first. StockSnap (clean stock photos) and all
 * other sources are searched at once; throws only if both fail.
 */
export async function searchPhotos(query: string, retry = false): Promise<OnlinePhoto[]> {
  const attempt = async () => {
    const [stock, all] = await Promise.allSettled([searchOnce(query, "stocksnap"), searchOnce(query)]);
    if (stock.status === "rejected" && all.status === "rejected") throw stock.reason;
    return rankPhotos([...(stock.status === "fulfilled" ? stock.value : []), ...(all.status === "fulfilled" ? all.value : [])], query);
  };
  try {
    return await attempt();
  } catch (error) {
    if (!retry) throw error;
    return attempt();
  }
}

/** The photo a category gets by itself, or none if nothing clearly fits its name. */
export async function findPhotoFor(name: string): Promise<OnlinePhoto | undefined> {
  for (const query of photoQueries(name)) {
    try {
      const found = autoPhoto(await searchPhotos(query, true), query);
      if (found) return found;
    } catch (error) {
      console.error("findPhotoFor:", query, error instanceof Error ? error.message : error);
    }
  }
  return undefined;
}

/**
 * One photo's details, checked to be free to use. Usually already known from
 * the search that showed it; otherwise asked again (tried twice: Openverse
 * sometimes doesn't answer).
 */
async function photoDetails(id: string): Promise<OnlinePhoto | null> {
  for (const { photos } of remembered.values()) {
    const known = photos.find((p) => p.id === id);
    if (known) return isFree(known) ? known : null;
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetch(`${API}${id}/`, { headers: HEADERS, signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
      if (response.status === 404) return null;
      if (response.ok) {
        const photo = toPhoto((await response.json()) as ApiPhoto);
        return isFree(photo) ? photo : null;
      }
    } catch (error) {
      console.error("photoDetails:", error instanceof Error ? error.message : error);
    }
  }
  return null;
}

function isFree(photo: OnlinePhoto): boolean {
  return (FREE_LICENSES as readonly string[]).includes(photo.license);
}

/** The small copy of a photo (600px wide). */
async function download(url: string): Promise<{ bytes: ArrayBuffer; type: string } | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetch(url, { headers: { "User-Agent": HEADERS["User-Agent"] }, signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
      const type = (response.headers.get("content-type") ?? "").split(";")[0].trim();
      if (response.ok && PHOTO_TYPES.has(type)) {
        const bytes = await response.arrayBuffer();
        return bytes.byteLength > 0 && bytes.byteLength <= PHOTO_MAX_BYTES ? { bytes, type } : null;
      }
    } catch (error) {
      console.error("download:", error instanceof Error ? error.message : error);
    }
  }
  return null;
}

export type PhotoCredit = { title: string; creator: string; license: string; source: string; url: string };

/**
 * Saves a photo for a category or product: the file goes into its bucket under
 * a new name (old files are kept), the row gets its path and credit.
 * `onlyIfEmpty`: don't replace a photo someone chose in the meantime (the
 * automatic search).
 */
export async function savePhoto(
  owner: PhotoOwner,
  actorId: string,
  id: string,
  file: { bytes: ArrayBuffer | Blob; type: string },
  credit: PhotoCredit | null,
  onlyIfEmpty = false,
): Promise<boolean> {
  const ext = PHOTO_TYPES.get(file.type);
  if (!ext) return false;
  const admin = createAdminClient(actorId);
  const path = `${id}/${Date.now()}.${ext}`;
  const upload = await admin.storage.from(BUCKETS[owner]).upload(path, file.bytes, { contentType: file.type, upsert: false });
  if (upload.error) {
    console.error("savePhoto: upload", upload.error.message);
    return false;
  }
  let update = admin.from(owner).update({ photo_path: path, photo_credit: credit }).eq("id", id).is("deleted_at", null);
  if (onlyIfEmpty) update = update.is("photo_path", null);
  const { data, error } = await update.select("id");
  if (error) console.error("savePhoto: row", error.message);
  return !error && Boolean(data?.length);
}

/** Copies a chosen online photo into our storage for a category or product. */
export async function saveOnlinePhoto(owner: PhotoOwner, actorId: string, id: string, photoId: string, onlyIfEmpty = false): Promise<boolean> {
  const photo = await photoDetails(photoId);
  if (!photo) return false;
  return saveFound(owner, actorId, id, photo, onlyIfEmpty);
}

async function saveFound(owner: PhotoOwner, actorId: string, id: string, photo: OnlinePhoto, onlyIfEmpty: boolean): Promise<boolean> {
  const file = await download(photo.thumb);
  if (!file) return false;
  const credit = { title: photo.title, creator: photo.creator, license: photo.license, source: photo.source, url: photo.url };
  return savePhoto(owner, actorId, id, file, credit, onlyIfEmpty);
}

/** Finds and saves a photo for a category that has none (runs after the page has answered). */
export async function fillPhoto(actorId: string, categoryId: string, name: string): Promise<boolean> {
  try {
    const photo = await findPhotoFor(name);
    return photo ? await saveFound("categories", actorId, categoryId, photo, true) : false;
  } catch (error) {
    console.error("fillPhoto:", name, error instanceof Error ? error.message : error);
    return false;
  }
}

/** The public link to a saved photo. */
export function photoUrl(path: string | null, owner: PhotoOwner = "categories"): string | null {
  if (!path) return null;
  return `${supabaseUrl()}/storage/v1/object/public/${BUCKETS[owner]}/${path.split("/").map(encodeURIComponent).join("/")}`;
}
