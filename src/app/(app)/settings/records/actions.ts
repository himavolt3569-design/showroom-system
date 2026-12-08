"use server";

import { revalidatePath } from "next/cache";
import { requireSuperAdmin } from "@/lib/auth";
import { isUuid } from "@/lib/staff";
import { createClient } from "@/lib/supabase/server";

// Deleted items (T7): only Super Admin restores, as himself (RLS checks it, and
// the change log names him).

export type RestoreResult = { ok: true } | { ok: false; reason: "nameTaken" | "failed" };

/** The tables whose deleted rows can be brought back. Grows with each new table. */
const RESTORABLE = new Set(["roles"]);

export async function restoreItem(table: string, id: string): Promise<RestoreResult> {
  await requireSuperAdmin();
  if (!RESTORABLE.has(table) || !isUuid(id)) return { ok: false, reason: "failed" };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from(table)
    .update({ deleted_at: null })
    .eq("id", id)
    .not("deleted_at", "is", null)
    .select("id");
  if (error) {
    // A live role already has this name (names are unique among live roles).
    if (error.code === "23505") return { ok: false, reason: "nameTaken" };
    console.error("restoreItem:", error.code, error.message);
    return { ok: false, reason: "failed" };
  }
  if (!data?.length) return { ok: false, reason: "failed" };
  revalidatePath("/settings", "layout");
  return { ok: true };
}
