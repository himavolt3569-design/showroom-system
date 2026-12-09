"use server";

import { revalidatePath } from "next/cache";
import { can } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { checkTransfer, pileKey, type TransferForm, type TransferItemProblem, type TransferProblem } from "@/lib/validation/transfer";

// Send stock to another place (T23). Needs "Move stock". Runs as the logged-in
// person through transfer_stock(), which checks the permission and the piles
// again and writes the slip and its ledger lines in one go.

export type TransferFail = "notAllowed" | "notEnough" | "samePlace" | "placeGone" | "sizeGone" | "batchGone" | "failed";
export type TransferResult =
  | { ok: true; id: string; code: string }
  | { ok: false; reason?: TransferFail; problems: TransferProblem[]; itemProblems: TransferItemProblem[][] };

function reasonOf(error: { code?: string; message: string }): TransferFail {
  const m = error.message;
  if (error.code === "42501") return "notAllowed";
  if (m.includes("not_enough")) return "notEnough";
  if (m.includes("same_place")) return "samePlace";
  if (m.includes("location_deleted")) return "placeGone";
  if (m.includes("size_deleted")) return "sizeGone";
  if (m.includes("batch_deleted") || m.includes("batch_mismatch")) return "batchGone";
  console.error("saveTransfer:", error.code, m);
  return "failed";
}

/**
 * `seen`: what each pile at the "from" place held on the page the person saw
 * ([size id, batch id or null, qty]); the database checks again.
 */
export async function saveTransfer(form: TransferForm, seen: [string, string | null, number][]): Promise<TransferResult> {
  if (!(await can("stock.move"))) return { ok: false, reason: "notAllowed", problems: [], itemProblems: [] };
  const have = new Map(seen.map(([variantId, batchId, qty]) => [pileKey(variantId, batchId), qty]));
  const check = checkTransfer(form, have);
  if (!check.ok) return { ok: false, problems: check.problems, itemProblems: check.itemProblems ?? [] };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("transfer_stock", { p: check.payload });
  if (error) return { ok: false, reason: reasonOf(error), problems: [], itemProblems: [] };
  revalidatePath("/inventory", "layout");
  const saved = data as { id: string; code: string };
  return { ok: true, id: saved.id, code: saved.code };
}
