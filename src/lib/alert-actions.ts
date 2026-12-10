"use server";

import type { Alert } from "./alert-rules";
import { loadMyAlerts } from "./alerts";
import { createClient } from "./supabase/server";

// The bell (T25) asks for fresh alerts when it opens, and marks them read.

/** The logged-in person's alerts, now. */
export async function refreshAlerts(): Promise<Alert[]> {
  return loadMyAlerts();
}

/** Marks alerts read for the logged-in person only (the database fills in who). */
export async function markAlertsRead(keys: string[]): Promise<{ ok: boolean }> {
  if (!Array.isArray(keys) || keys.length === 0 || keys.length > 1000) return { ok: false };
  if (!keys.every((k) => typeof k === "string" && k.length >= 1 && k.length <= 200)) return { ok: false };
  const supabase = await createClient();
  const { error } = await supabase.rpc("mark_alerts_read", { p_keys: keys });
  if (error) {
    console.error("markAlertsRead:", error.code, error.message);
    return { ok: false };
  }
  return { ok: true };
}
