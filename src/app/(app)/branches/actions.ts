"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { endSessions, loadShopLogins } from "@/lib/logins";
import { can } from "@/lib/permissions";
import { mayEditShop, uploadShopFile } from "@/lib/shops";
import { isUuid } from "@/lib/staff";
import { createClient } from "@/lib/supabase/server";
import { checkDocName, checkShop, MAX_PAPER_BYTES, type ShopProblem } from "@/lib/validation/shop";
import { isAcceptablePhoto } from "@/lib/validation/staff";

// Branches (T28). The action checks "Add and edit shops" first (Server Actions
// can be called directly), then saves as the logged-in person: save_shop()
// checks again, refuses a showroom to anyone but Super Admin, and the change
// log names them.

/** Labels in branches.problems. */
export type ShopFormProblem = ShopProblem | "badPhoto" | "photoFailed" | "nameTaken" | "notAllowed" | "shopGone" | "failed";
export type ShopFormState = { status: "idle" } | { status: "invalid"; problems: ShopFormProblem[] } | { status: "saved" };

function failOf(error: { code?: string; message: string }): ShopFormProblem {
  if (error.code === "42501") return "notAllowed";
  if (error.message.includes("name_taken")) return "nameTaken";
  if (error.message.includes("shop_gone")) return "shopGone";
  console.error("saveShop:", error.code, error.message);
  return "failed";
}

/** Uploads the photo and saves its path. The branch is saved either way. */
async function savePhoto(id: string, photo: File): Promise<boolean> {
  try {
    const path = await uploadShopFile(id, photo);
    const supabase = await createClient();
    const { error } = await supabase.from("shops").update({ photo_path: path }).eq("id", id).select("id").single();
    if (error) throw new Error(error.message);
    return true;
  } catch (problem) {
    console.error("branch photo:", problem instanceof Error ? problem.message : problem);
    return false;
  }
}

/** Adds a branch, or changes the one whose `id` the form carries. */
export async function saveShop(_previous: ShopFormState, formData: FormData): Promise<ShopFormState> {
  const read = (name: string) => String(formData.get(name) ?? "");
  const file = formData.get("photo");
  const photo = file instanceof File && file.size > 0 ? file : null;
  const id = read("id");

  if (!(await can("shops.manage"))) return { status: "invalid", problems: ["notAllowed"] };
  if (id && !isUuid(id)) return { status: "invalid", problems: ["shopGone"] };
  const check = checkShop({
    kind: read("kind"), name: read("name"), contactName: read("contactName"), phone: read("phone"),
    address: read("address"), panVat: read("panVat"), spot: read("spot"), note: read("note"),
  });
  const problems: ShopFormProblem[] = check.ok ? [] : [...check.problems];
  if (photo && !isAcceptablePhoto(photo)) problems.push("badPhoto");
  if (!check.ok || problems.length) return { status: "invalid", problems };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_shop", { p: { ...check.payload, id: id || null } });
  if (error) return { status: "invalid", problems: [failOf(error)] };
  const photoSaved = !photo || (await savePhoto(data as string, photo));
  // A showroom's name is also its stock place's, and every picker shows that.
  revalidatePath("/", "layout");

  if (id) return photoSaved ? { status: "saved" } : { status: "invalid", problems: ["photoFailed"] };
  redirect(photoSaved ? `/branches/${data}` : `/branches/${data}/edit?photo=failed`);
}

// ---------------------------------------------------------------- One branch's page (T29)

/** Why it couldn't be done (labels in branches.fails). */
export type ShopFail =
  | "notAllowed" | "shopGone" | "hasStock" | "writeOffWaiting" | "countOpen" | "badPhoto" | "badDocName" | "tooManyPapers" | "paperGone" | "failed";
export type ShopResult = { ok: true } | { ok: false; reason: ShopFail; detail?: string };

function pageFail(error: { code?: string; message: string; details?: string | null }, where: string): ShopResult {
  const m = error.message;
  if (error.code === "42501") return { ok: false, reason: "notAllowed" };
  if (m.includes("shop_gone")) return { ok: false, reason: "shopGone" };
  if (m.includes("has_stock")) return { ok: false, reason: "hasStock", detail: error.details ?? undefined };
  if (m.includes("write_off_waiting")) return { ok: false, reason: "writeOffWaiting" };
  if (m.includes("count_open")) return { ok: false, reason: "countOpen" };
  if (m.includes("too_many_documents")) return { ok: false, reason: "tooManyPapers" };
  console.error(`${where}:`, error.code, m);
  return { ok: false, reason: "failed" };
}

/** Adds one paper: a picture ("photo", already made smaller) and its "name". */
export async function addShopDocument(shopId: string, formData: FormData): Promise<ShopResult> {
  const name = checkDocName(String(formData.get("name") ?? ""));
  const photo = formData.get("photo");
  // Asked before the upload, which uses the secret key.
  if (!isUuid(shopId) || !(await mayEditShop(shopId))) return { ok: false, reason: "notAllowed" };
  if (!(photo instanceof File) || !isAcceptablePhoto(photo, MAX_PAPER_BYTES)) return { ok: false, reason: "badPhoto" };
  if (!name) return { ok: false, reason: "badDocName" };

  let path: string;
  try {
    path = await uploadShopFile(shopId, photo);
  } catch (problem) {
    console.error("branch paper:", problem instanceof Error ? problem.message : problem);
    return { ok: false, reason: "failed" };
  }
  const supabase = await createClient();
  const { error } = await supabase.from("shop_documents").insert({ shop_id: shopId, name, path });
  if (error) return pageFail(error, "addShopDocument");
  revalidatePath(`/branches/${shopId}`);
  return { ok: true };
}

/** Moves a paper to Deleted items; the file stays, so it can be restored. */
export async function removeShopDocument(id: string): Promise<ShopResult> {
  if (!isUuid(id) || !(await can("shops.manage"))) return { ok: false, reason: "notAllowed" };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("shop_documents").update({ deleted_at: new Date().toISOString() }).eq("id", id).is("deleted_at", null).select("shop_id");
  if (error) return pageFail(error, "removeShopDocument");
  // Removed by someone else meanwhile, or a showroom's paper (RLS changes nothing for staff).
  if (!data.length) return { ok: false, reason: "paperGone" };
  revalidatePath(`/branches/${data[0].shop_id}`);
  revalidatePath("/settings/records");
  return { ok: true };
}

/** Switches a branch off or on: set_shop_active() lets only Super Admin, and says why it can't. */
export async function switchShop(id: string, on: boolean): Promise<ShopResult> {
  if (!isUuid(id) || !(await can("shops.manage"))) return { ok: false, reason: "notAllowed" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_shop_active", { p_id: id, p_on: on });
  if (error) return pageFail(error, "switchShop");
  // Its logins stop at their next click anyway (my_shop() is null); this also ends their sessions (T57).
  if (!on) {
    const me = await getCurrentUser();
    for (const login of await loadShopLogins(id)) await endSessions(me.id, login.id);
  }
  // A showroom's place goes with it, and every picker shows that.
  revalidatePath("/", "layout");
  return { ok: true };
}
