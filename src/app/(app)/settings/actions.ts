"use server";

import { revalidatePath } from "next/cache";
import { requireSuperAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

// Settings → General (T15). Super Admin only, as himself (RLS checks it again,
// and the change log names him).

/** Switches suppliers and purchase bills on or off for everyone. */
export async function setSuppliersOn(on: boolean): Promise<{ ok: boolean }> {
  await requireSuperAdmin();
  const supabase = await createClient();
  const { data, error } = await supabase.from("company_settings").update({ suppliers_on: on === true }).eq("id", true).select("suppliers_on");
  if (error || !data?.length) {
    console.error("setSuppliersOn:", error?.code, error?.message ?? "no row");
    return { ok: false };
  }
  // The menu (every page) and the supplier pages change.
  revalidatePath("/", "layout");
  return { ok: true };
}
