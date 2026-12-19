"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { isUuid } from "@/lib/staff";
import { createClient } from "@/lib/supabase/server";

// Hand-overs (T52, T53). Every rule is the database's (save_handover,
// withdraw_handover, confirm_handover): who may start or confirm which,
// "nobody confirms their own", never more than the company owes him.

export type HandoverProblem = "bad_amount" | "already_waiting" | "over_owed" | "not_waiting" | "not_allowed" | "bad_note" | "failed";
export type HandoverResult = { ok: true } | { ok: false; problem: HandoverProblem };

const KNOWN: HandoverProblem[] = ["bad_amount", "already_waiting", "over_owed", "not_waiting", "bad_note"];
const NOTE_MAX = 300;

function fail(where: string, error: { code?: string; message: string }): HandoverResult {
  const known = KNOWN.find((k) => error.message.includes(k));
  if (known) return { ok: false, problem: known };
  if (error.code === "42501" || error.message.includes("not_agent")) return { ok: false, problem: "not_allowed" };
  console.error(`${where}:`, error.code, error.message);
  return { ok: false, problem: "failed" };
}

const done = (): HandoverResult => {
  revalidatePath("/", "layout"); // Home, Agent money, the bell
  return { ok: true };
};

const amountOk = (paisa: unknown): paisa is number => Number.isSafeInteger(paisa) && (paisa as number) > 0 && (paisa as number) <= 100_000_000_000;
const noteOf = (note: unknown) => (typeof note === "string" ? note.trim().slice(0, NOTE_MAX + 1) : "");

/** Starts a hand-over: the agent's to the office, or the office paying an agent (`agentId`). The same `id` twice makes one. */
export async function startHandover(p: { id: string; direction: "to_office" | "to_agent"; agentId?: string; amountPaisa: number; note?: string }): Promise<HandoverResult> {
  await getCurrentUser();
  if (!p || !isUuid(p.id) || (p.direction !== "to_office" && p.direction !== "to_agent")) return { ok: false, problem: "not_allowed" };
  if (p.direction === "to_agent" && !(typeof p.agentId === "string" && isUuid(p.agentId))) return { ok: false, problem: "not_allowed" };
  if (!amountOk(p.amountPaisa)) return { ok: false, problem: "bad_amount" };
  const note = noteOf(p.note);
  if (note.length > NOTE_MAX) return { ok: false, problem: "bad_note" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_handover", {
    p: { id: p.id, direction: p.direction, agent_id: p.direction === "to_agent" ? p.agentId : null, amount_paisa: String(p.amountPaisa), note: note || null },
  });
  return error ? fail("startHandover", error) : done();
}

/** Takes back a waiting hand-over its starter made. */
export async function withdrawHandover(id: string): Promise<HandoverResult> {
  await getCurrentUser();
  if (!isUuid(id)) return { ok: false, problem: "not_allowed" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("withdraw_handover", { p_id: id });
  return error ? fail("withdrawHandover", error) : done();
}

/** The other side confirms with what was counted (0 allowed: nothing arrived). Final. */
export async function confirmHandover(id: string, countedPaisa: number, note?: string): Promise<HandoverResult> {
  await getCurrentUser();
  if (!isUuid(id)) return { ok: false, problem: "not_allowed" };
  if (!Number.isSafeInteger(countedPaisa) || countedPaisa < 0 || countedPaisa > 100_000_000_000) return { ok: false, problem: "bad_amount" };
  const clean = noteOf(note);
  if (clean.length > NOTE_MAX) return { ok: false, problem: "bad_note" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("confirm_handover", { p_id: id, p_counted: countedPaisa, p_note: clean || null });
  return error ? fail("confirmHandover", error) : done();
}
