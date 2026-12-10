"use server";

import { revalidatePath } from "next/cache";
import { isUuid } from "@/lib/staff";
import { createClient } from "@/lib/supabase/server";
import { isAcceptablePhoto } from "@/lib/validation/staff";
import { checkDecision, checkWriteOff, type WriteOffForm, type WriteOffProblem } from "@/lib/write-off-rules";
import {
  canApproveWriteOffs, canAskWriteOffs, loadWriteOffPiles, removeUnusedWriteOffPhoto, uploadWriteOffPhoto,
} from "@/lib/write-offs";

// Write-offs (T14). Every action checks the permission first (Server Actions
// can be called directly), then writes as the logged-in person through the
// database functions, which check everything again and log it.

export type AskFail = "notAllowed" | "notEnough" | "sizeGone" | "placeGone" | "photoFailed" | "failed";
export type AskResult =
  | { ok: true; id: string; status: string }
  | { ok: false; problems: (WriteOffProblem | "badPhoto")[]; reason?: AskFail; have?: number };

function refresh() {
  revalidatePath("/inventory", "layout");
}

const text = (formData: FormData, name: string) => String(formData.get(name) ?? "");

/** Asks for a write-off: the photo is saved first, then the write-off (Prem Sir's go through at once). */
export async function askWriteOff(formData: FormData): Promise<AskResult> {
  if (!(await canAskWriteOffs())) return { ok: false, problems: [], reason: "notAllowed" };

  const form: WriteOffForm = {
    locationId: text(formData, "locationId"),
    variantId: text(formData, "variantId"),
    pile: text(formData, "pile"),
    qty: text(formData, "qty"),
    reason: text(formData, "reason"),
    note: text(formData, "note"),
  };
  const file = formData.get("photo");
  const photo = file instanceof File && file.size > 0 ? file : null;

  // What the pile can give now (the database checks again, with the size locked).
  const piles = isUuid(form.locationId) ? await loadWriteOffPiles([form.locationId]) : [];
  const pile = piles.find((p) => p.variantId === form.variantId && (p.batchId ?? "none") === form.pile);
  const check = checkWriteOff(form, { available: pile?.available ?? 0, hasPhoto: Boolean(photo) });
  const problems: (WriteOffProblem | "badPhoto")[] = check.ok ? [] : [...check.problems];
  if (photo && !isAcceptablePhoto(photo)) problems.push("badPhoto");
  if (!check.ok || problems.length) return { ok: false, problems, have: pile?.available ?? 0 };

  let path: string;
  try {
    path = await uploadWriteOffPhoto(photo!);
  } catch (problem) {
    console.error("askWriteOff photo:", problem instanceof Error ? problem.message : problem);
    return { ok: false, problems: [], reason: "photoFailed" };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("request_write_off", { p: { ...check.payload, photo_path: path } });
  if (error) {
    await removeUnusedWriteOffPhoto(path);
    const m = error.message;
    if (error.code === "42501" || m.includes("not_allowed")) return { ok: false, problems: [], reason: "notAllowed" };
    if (m.includes("not_enough")) return { ok: false, problems: [], reason: "notEnough", have: Number(error.details) };
    if (m.includes("size_deleted") || m.includes("batch_mismatch")) return { ok: false, problems: [], reason: "sizeGone" };
    if (m.includes("location_deleted")) return { ok: false, problems: [], reason: "placeGone" };
    if (m.includes("need_note")) return { ok: false, problems: ["needNote"] };
    if (m.includes("bad_qty")) return { ok: false, problems: ["badQty"] };
    if (m.includes("no_photo")) return { ok: false, problems: [], reason: "photoFailed" };
    console.error("askWriteOff:", error.code, m);
    return { ok: false, problems: [], reason: "failed" };
  }
  refresh();
  const saved = data as { id: string; status: string };
  return { ok: true, id: saved.id, status: saved.status };
}

export type DecideFail = "notAllowed" | "notEnough" | "alreadyDecided" | "ownRequest" | "needNote" | "notYours" | "sizeGone" | "failed";

function decideFail(error: { code?: string; message: string }, where: string): DecideFail {
  const m = error.message;
  if (error.code === "42501" || m.includes("not_allowed")) return "notAllowed";
  if (m.includes("not_enough")) return "notEnough";
  if (m.includes("already_decided")) return "alreadyDecided";
  if (m.includes("own_request")) return "ownRequest";
  if (m.includes("need_note")) return "needNote";
  if (m.includes("not_yours")) return "notYours";
  if (m.includes("size_deleted") || m.includes("location_deleted")) return "sizeGone";
  console.error(`${where}:`, error.code, m);
  return "failed";
}

/** Approves (the stock goes out now) or refuses (with a note) a waiting write-off. */
export async function decideWriteOff(id: string, approve: boolean, noteText = ""): Promise<{ ok: true } | { ok: false; reason: DecideFail }> {
  if (!(await canApproveWriteOffs())) return { ok: false, reason: "notAllowed" };
  if (!isUuid(id)) return { ok: false, reason: "failed" };
  const decision = checkDecision(approve, noteText);
  if (!decision.ok) return { ok: false, reason: "needNote" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("decide_write_off", { p_id: id, p_approve: approve, p_note: decision.note });
  if (error) return { ok: false, reason: decideFail(error, "decideWriteOff") };
  refresh();
  return { ok: true };
}

/** The person who asked takes it back while it waits. */
export async function withdrawWriteOff(id: string): Promise<{ ok: true } | { ok: false; reason: DecideFail }> {
  if (!isUuid(id)) return { ok: false, reason: "failed" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("withdraw_write_off", { p_id: id });
  if (error) return { ok: false, reason: decideFail(error, "withdrawWriteOff") };
  refresh();
  return { ok: true };
}
