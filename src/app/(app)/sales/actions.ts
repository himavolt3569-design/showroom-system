"use server";

import { revalidatePath } from "next/cache";
import { can } from "@/lib/permissions";
import { isUuid } from "@/lib/staff";
import { createClient } from "@/lib/supabase/server";

// Cancelling a sale (T23c): the whole sale, with "Cancel sales" and a reason.
// Runs as the logged-in person through cancel_sale(), which puts every piece
// back into stock where it came from, so the change log names them.

export type CancelSaleFail = "notAllowed" | "badReason" | "already" | "gone" | "failed";

export async function cancelSale(id: string, reason: string): Promise<{ ok: true } | { ok: false; reason: CancelSaleFail }> {
  if (!(await can("sales.cancel"))) return { ok: false, reason: "notAllowed" };
  const why = String(reason ?? "").trim();
  if (!why || why.length > 300) return { ok: false, reason: "badReason" };
  if (!isUuid(id)) return { ok: false, reason: "failed" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_sale", { p_id: id, p_reason: why });
  if (error) {
    const m = error.message;
    if (m.includes("not_allowed") || error.code === "42501") return { ok: false, reason: "notAllowed" };
    if (m.includes("bad_reason")) return { ok: false, reason: "badReason" };
    if (m.includes("already_cancelled")) return { ok: false, reason: "already" };
    if (m.includes("size_deleted") || m.includes("location_deleted") || m.includes("batch_deleted")) return { ok: false, reason: "gone" };
    console.error("cancelSale:", error.code, m);
    return { ok: false, reason: "failed" };
  }
  revalidatePath("/sales", "layout");
  revalidatePath("/pos");
  revalidatePath("/inventory", "layout");
  return { ok: true };
}
