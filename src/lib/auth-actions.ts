"use server";

import { redirect } from "next/navigation";
import { LOGIN_PATH } from "./auth-rules";
import { createClient } from "./supabase/server";

/** Logs out on this device only. Switching a login off everywhere comes in T5. */
export async function logout() {
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: "local" });
  redirect(LOGIN_PATH);
}
