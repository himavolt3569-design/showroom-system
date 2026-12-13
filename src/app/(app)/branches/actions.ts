"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { canSeeShops, uploadShopFile } from "@/lib/shops";
import { isUuid } from "@/lib/staff";
import { createClient } from "@/lib/supabase/server";
import { checkShop, type ShopProblem } from "@/lib/validation/shop";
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

  if (!(await canSeeShops())) return { status: "invalid", problems: ["notAllowed"] };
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
  // T29 opens the new branch's own page here.
  redirect(photoSaved ? "/branches" : `/branches/${data}/edit?photo=failed`);
}
