"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { validName, type NamedOption } from "@/lib/catalog-rules";
import { can } from "@/lib/permissions";
import { fillPhoto } from "@/lib/photo-search";
import { isUuid } from "@/lib/staff";
import { createClient } from "@/lib/supabase/server";

// Categories, sub-categories and brands (T8). Needs "Add and edit products"
// (products.edit). Everything runs as the logged-in person, so RLS checks it
// again and the change log names them. Nothing is really deleted.

export type Problem = "badName" | "nameTaken" | "notAllowed" | "inUse" | "categoryGone" | "failed";
export type PickResult = { ok: true; option: NamedOption; added: boolean } | { ok: false; reason: Problem };
export type ChangeResult = { ok: true } | { ok: false; reason: Problem };

type Table = "categories" | "sub_categories" | "brands";

function done<T extends object>(value: T): T & { ok: true } {
  revalidatePath("/inventory", "layout");
  return { ...value, ok: true };
}

function problem(where: string, error: { code?: string; message: string }): { ok: false; reason: Problem } {
  if (error.code === "23505") return { ok: false, reason: "nameTaken" };
  if (error.code === "42501") return { ok: false, reason: "notAllowed" };
  // category_in_use, sub_category_in_use, brand_in_use: it still has sub-categories or products.
  if (error.message.includes("_in_use")) return { ok: false, reason: "inUse" };
  if (error.message.includes("category_deleted")) return { ok: false, reason: "categoryGone" };
  if (error.message.includes("bad_name")) return { ok: false, reason: "badName" };
  console.error(`${where}:`, error.code, error.message);
  return { ok: false, reason: "failed" };
}

async function pickOrAdd(fn: string, args: Record<string, unknown>, rawName: unknown): Promise<PickResult> {
  const name = validName(rawName);
  if (!name) return { ok: false, reason: "badName" };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(fn, { ...args, p_name: name });
  if (error) return problem(fn, error);
  const row = data as { id: string; name: string; added: boolean };
  // Picking an existing one changes nothing; only an added one needs fresh pages.
  if (!row.added) return { ok: true, option: { id: row.id, name: row.name }, added: false };
  return done({ option: { id: row.id, name: row.name }, added: true });
}

/**
 * Type or pick: the category with this name (any letter case), or a new one.
 * A new one gets a fitting free photo by itself, after the page has answered
 * (the search can take 15 seconds); none if nothing clearly fits.
 */
export async function pickOrAddCategory(name: string): Promise<PickResult> {
  const result = await pickOrAdd("pick_or_add_category", {}, name);
  if (result.ok && result.added) {
    const me = await getCurrentUser();
    const { id, name: saved } = result.option;
    after(async () => {
      await fillPhoto(me.id, id, saved);
    });
  }
  return result;
}

export async function pickOrAddSubCategory(categoryId: string, name: string): Promise<PickResult> {
  if (!isUuid(categoryId)) return { ok: false, reason: "failed" };
  return pickOrAdd("pick_or_add_sub_category", { p_category: categoryId }, name);
}

export async function pickOrAddBrand(name: string): Promise<PickResult> {
  return pickOrAdd("pick_or_add_brand", {}, name);
}

async function update(table: Table, id: string, values: Record<string, unknown>, where: string): Promise<ChangeResult> {
  if (!isUuid(id)) return { ok: false, reason: "failed" };
  if (!(await can("products.edit"))) return { ok: false, reason: "notAllowed" };
  const supabase = await createClient();
  const { data, error } = await supabase.from(table).update(values).eq("id", id).is("deleted_at", null).select("id");
  if (error) return problem(where, error);
  if (!data?.length) return { ok: false, reason: "failed" };
  return done({});
}

async function rename(table: Table, id: string, rawName: unknown): Promise<ChangeResult> {
  const name = validName(rawName);
  if (!name) return { ok: false, reason: "badName" };
  return update(table, id, { name }, `rename ${table}`);
}

// Deleting: the database stamps the real time and who did it, and refuses a
// category that still has sub-categories.
const remove = (table: Table, id: string) => update(table, id, { deleted_at: new Date().toISOString() }, `delete ${table}`);

export async function renameCategory(id: string, name: string) { return rename("categories", id, name); }
export async function renameSubCategory(id: string, name: string) { return rename("sub_categories", id, name); }
export async function renameBrand(id: string, name: string) { return rename("brands", id, name); }

export async function deleteCategory(id: string) { return remove("categories", id); }
export async function deleteSubCategory(id: string) { return remove("sub_categories", id); }
export async function deleteBrand(id: string) { return remove("brands", id); }

/** Show a category as a big photo tile on the Categories page, or only in the list. */
export async function setCategoryTile(id: string, on: boolean): Promise<ChangeResult> {
  return update("categories", id, { is_main: on }, "setCategoryTile");
}
