"use server";

import { revalidatePath } from "next/cache";
import { getShopUser } from "@/lib/auth";
import { isUuid } from "@/lib/staff";
import { createClient } from "@/lib/supabase/server";

export type AnswerFail = "notAllowed" | "notFound" | "cancelled" | "badNote" | "already" | "failed";

const REASONS: Record<string, AnswerFail> = {
  not_allowed: "notAllowed", not_found: "notFound", cancelled: "cancelled", bad_note: "badNote", already_answered: "already",
};

/**
 * "I received it" (ok) or "Something is wrong" (with a note) on one of the
 * shop's own bills, once. myshop_answer() checks the shop, the switch, the
 * bill and the note itself, as the logged-in person.
 */
export async function answerBill(id: string, ok: boolean, note: string | null): Promise<{ ok: true } | { ok: false; reason: AnswerFail }> {
  await getShopUser();
  if (!isUuid(id)) return { ok: false, reason: "notFound" };
  const text = ok ? null : (note ?? "").trim();
  if (!ok && (!text || text.length > 300)) return { ok: false, reason: "badNote" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("myshop_answer", { p_sale: id, p_ok: ok, p_note: text });
  if (error) {
    const reason = Object.entries(REASONS).find(([key]) => error.message.includes(key))?.[1];
    if (!reason) console.error("answerBill:", error.message);
    return { ok: false, reason: reason ?? "failed" };
  }
  revalidatePath("/shop", "layout");
  return { ok: true };
}
