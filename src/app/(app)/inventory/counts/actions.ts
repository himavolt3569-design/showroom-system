"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { COUNT_NOTE_MAX, COUNT_QTY_MAX, checkCountDecision, type ScreenLine } from "@/lib/count-rules";
import { canApproveCounts, canCount, loadCountLines } from "@/lib/counts";
import { isUuid } from "@/lib/staff";
import { createClient } from "@/lib/supabase/server";

// Stock counts (T18). Every action checks the permission first (Server Actions
// can be called directly), then writes as the logged-in person through the
// database functions, which check everything again and log it. Scans don't
// refresh the page (that would re-draw it on every beep): the count screen
// keeps its own lines and asks for the latest now and then.

export type CountFail =
  | "notAllowed" | "notOpen" | "notWaiting" | "notFound" | "sizeGone" | "otherCategory" | "batchGone" | "batchNeeded"
  | "inOtherCount" | "badQty" | "noLines" | "ownCount" | "needNote" | "notYours" | "notEnough" | "placeGone" | "categoryGone"
  | "failed";

type Fail = { ok: false; reason: CountFail; detail?: string };

function failOf(error: { code?: string; message: string; details?: string | null }, where: string): Fail {
  const m = error.message;
  const is = (name: string) => m.includes(name);
  if (error.code === "42501" || is("not_allowed")) return { ok: false, reason: "notAllowed" };
  if (is("not_open")) return { ok: false, reason: "notOpen" };
  if (is("not_waiting") || is("already_decided")) return { ok: false, reason: "notWaiting" };
  if (is("not_found")) return { ok: false, reason: "notFound" };
  if (is("size_deleted")) return { ok: false, reason: "sizeGone" };
  if (is("other_category")) return { ok: false, reason: "otherCategory" };
  if (is("batch_mismatch") || is("batch_deleted")) return { ok: false, reason: "batchGone" };
  if (is("batch_needed")) return { ok: false, reason: "batchNeeded" };
  if (is("in_other_count")) return { ok: false, reason: "inOtherCount", detail: error.details ?? undefined };
  if (is("bad_qty")) return { ok: false, reason: "badQty" };
  if (is("no_lines")) return { ok: false, reason: "noLines" };
  if (is("own_count")) return { ok: false, reason: "ownCount" };
  if (is("need_note") || is("bad_note")) return { ok: false, reason: "needNote" };
  if (is("not_yours")) return { ok: false, reason: "notYours" };
  if (is("not_enough")) return { ok: false, reason: "notEnough" };
  if (is("location_deleted")) return { ok: false, reason: "placeGone" };
  if (is("category_deleted")) return { ok: false, reason: "categoryGone" };
  console.error(`${where}:`, error.code, m);
  return { ok: false, reason: "failed" };
}

function refresh() {
  revalidatePath("/inventory", "layout");
}

/** Starts a count at a place (and optionally one category). */
export async function startCount(input: { placeId: string; categoryId: string; note: string }): Promise<{ ok: true; id: string } | Fail> {
  if (!(await canCount())) return { ok: false, reason: "notAllowed" };
  if (!isUuid(input.placeId)) return { ok: false, reason: "placeGone" };
  if (input.categoryId && !isUuid(input.categoryId)) return { ok: false, reason: "categoryGone" };
  const note = input.note.trim().replace(/\s+/g, " ");
  if (note.length > COUNT_NOTE_MAX) return { ok: false, reason: "needNote" };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("start_count", {
    p: { location_id: input.placeId, category_id: input.categoryId || null, note: note || null },
  });
  if (error) return failOf(error, "startCount");
  refresh();
  return { ok: true, id: (data as { id: string }).id };
}

/**
 * Counts a pile: `add` (a scan adds 1, or more) or `set` (a typed number).
 * Returns the line as the database has it now (others may have counted too).
 */
export async function countLine(
  countId: string,
  change: { variantId: string; batchId: string | null } & ({ add: number } | { set: number }),
): Promise<{ ok: true; line: ScreenLine } | Fail> {
  if (!(await canCount())) return { ok: false, reason: "notAllowed" };
  if (!isUuid(countId)) return { ok: false, reason: "notFound" };
  if (!isUuid(change.variantId) || (change.batchId !== null && !isUuid(change.batchId))) return { ok: false, reason: "sizeGone" };
  const n = "add" in change ? change.add : change.set;
  if (!Number.isSafeInteger(n) || n < ("add" in change ? 1 : 0) || n > COUNT_QTY_MAX) return { ok: false, reason: "badQty" };

  const me = await getCurrentUser();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("count_line", {
    p: { count_id: countId, variant_id: change.variantId, batch_id: change.batchId, ...("add" in change ? { add: n } : { set: n }) },
  });
  if (error) return failOf(error, "countLine");
  const saved = data as { line_id: string; counted_qty: number };
  return {
    ok: true,
    line: {
      id: saved.line_id, variantId: change.variantId, batchId: change.batchId, counted: saved.counted_qty,
      countedByName: me.name, countedAt: new Date().toISOString(),
    },
  };
}

/** The count's lines as the scan screen shows them: what was counted, never the books' number. */
export async function readCountLines(countId: string): Promise<ScreenLine[] | null> {
  if (!(await canCount()) || !isUuid(countId)) return null;
  try {
    return (await loadCountLines(countId)).map((l) => ({
      id: l.id, variantId: l.variantId, batchId: l.batchId, counted: l.counted, countedByName: l.countedByName, countedAt: l.countedAt,
    }));
  } catch (problem) {
    console.error("readCountLines:", problem instanceof Error ? problem.message : problem);
    return null;
  }
}

/** Takes a wrong line off an open count (it is kept, marked removed). */
export async function removeCountLine(lineId: string): Promise<{ ok: true } | Fail> {
  if (!(await canCount())) return { ok: false, reason: "notAllowed" };
  if (!isUuid(lineId)) return { ok: false, reason: "notFound" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("remove_count_line", { p_line: lineId });
  if (error) return failOf(error, "removeCountLine");
  return { ok: true };
}

/** Sends a count for approval (Prem Sir's, and one with no differences, go through at once). */
export async function sendCount(id: string): Promise<{ ok: true; status: string } | Fail> {
  if (!(await canCount())) return { ok: false, reason: "notAllowed" };
  if (!isUuid(id)) return { ok: false, reason: "notFound" };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("send_count", { p_id: id });
  if (error) return failOf(error, "sendCount");
  refresh();
  return { ok: true, status: (data as { status: string }).status };
}

/** Approves (the stock is corrected now) or refuses (with a note) a waiting count. */
export async function decideCount(id: string, approve: boolean, noteText = ""): Promise<{ ok: true } | Fail> {
  if (!(await canApproveCounts())) return { ok: false, reason: "notAllowed" };
  if (!isUuid(id)) return { ok: false, reason: "notFound" };
  const decision = checkCountDecision(approve, noteText);
  if (!decision.ok) return { ok: false, reason: "needNote" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("decide_count", { p_id: id, p_approve: approve, p_note: decision.note });
  if (error) return failOf(error, "decideCount");
  refresh();
  return { ok: true };
}

/** The person who sent it takes it back to fix it. */
export async function takeBackCount(id: string): Promise<{ ok: true } | Fail> {
  if (!(await canCount())) return { ok: false, reason: "notAllowed" };
  if (!isUuid(id)) return { ok: false, reason: "notFound" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("take_back_count", { p_id: id });
  if (error) return failOf(error, "takeBackCount");
  refresh();
  return { ok: true };
}

/** Cancels an open count: the person who started it, or Prem Sir. Nothing moves. */
export async function cancelCount(id: string): Promise<{ ok: true } | Fail> {
  if (!(await canCount())) return { ok: false, reason: "notAllowed" };
  if (!isUuid(id)) return { ok: false, reason: "notFound" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_count", { p_id: id });
  if (error) return failOf(error, "cancelCount");
  refresh();
  return { ok: true };
}
