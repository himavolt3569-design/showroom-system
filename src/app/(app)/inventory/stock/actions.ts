"use server";

import { revalidatePath } from "next/cache";
import { can } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { checkStockMove, type StockMoveForm, type StockProblem } from "@/lib/validation/stock";

// Stock in and stock out (T13). Needs "Move stock". Runs as the logged-in
// person through move_stock(), so RLS checks it again, the database refuses
// anything below zero, and the change log names them.

export type MoveReason =
  | "notAllowed" | "notEnough" | "batchNeeded" | "batchTaken" | "sizeGone" | "batchGone" | "placeGone" | "useCounter" | "failed";
export type MoveResult =
  | { ok: true }
  | { ok: false; reason?: MoveReason; problems: StockProblem[]; have?: number };

function reasonOf(error: { code?: string; message: string; details?: string }): { reason: MoveReason; have?: number } {
  const m = error.message;
  if (error.code === "42501") return { reason: "notAllowed" };
  if (m.includes("not_enough")) return { reason: "notEnough", have: Number(error.details) };
  if (m.includes("batch_needed")) return { reason: "batchNeeded" };
  if (error.code === "23505") return { reason: "batchTaken" };
  if (m.includes("size_deleted")) return { reason: "sizeGone" };
  if (m.includes("batch_deleted") || m.includes("batch_mismatch")) return { reason: "batchGone" };
  if (m.includes("location_deleted")) return { reason: "placeGone" };
  if (m.includes("use_counter")) return { reason: "useCounter" };
  console.error("moveStock:", error.code, m);
  return { reason: "failed" };
}

/**
 * `needsBatch` and `onHand` come from the page the person saw; the database
 * checks both again (a batch may have been added, or stock taken, meanwhile).
 */
export async function moveStock(form: StockMoveForm, seen: { needsBatch: boolean; onHand?: number; sellingOn?: boolean }): Promise<MoveResult> {
  if (!(await can("stock.move"))) return { ok: false, reason: "notAllowed", problems: [] };
  const check = checkStockMove(form, seen);
  if (!check.ok) return { ok: false, problems: check.problems };

  const supabase = await createClient();
  const { error } = await supabase.rpc("move_stock", { p: check.payload });
  if (error) return { ok: false, problems: [], ...reasonOf(error) };
  revalidatePath("/inventory", "layout");
  return { ok: true };
}
