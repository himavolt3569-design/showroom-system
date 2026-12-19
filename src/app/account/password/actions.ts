"use server";

import { redirect } from "next/navigation";
import { SHOP_PATH } from "@/lib/auth-rules";
import { getUserForPasswordChange } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { MIN_PASSWORD_LENGTH } from "@/lib/temp-password";

export type PasswordState = { status: "idle" | "tooShort" | "mismatch" | "same" | "weak" | "failed" };

/** Saves the password the person chose, and lets them into the app. */
export async function choosePassword(_previous: PasswordState, formData: FormData): Promise<PasswordState> {
  const me = await getUserForPasswordChange();
  const password = String(formData.get("password") ?? "");
  const repeat = String(formData.get("repeat") ?? "");
  if (password.length < MIN_PASSWORD_LENGTH) return { status: "tooShort" };
  if (password !== repeat) return { status: "mismatch" };

  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    if (error.code === "same_password") return { status: "same" };
    if (error.code === "weak_password") return { status: "weak" };
    console.error("choosePassword:", error.code, error.message);
    return { status: "failed" };
  }

  // Only the server may clear the first-login flag.
  const { error: flagError } = await createAdminClient(me.id)
    .from("profiles")
    .update({ must_change_password: false })
    .eq("id", me.id);
  if (flagError) {
    console.error("choosePassword: flag", flagError.message);
    return { status: "failed" };
  }
  // A shop login goes straight to its own app (T57), not through the office's home.
  redirect(me.role === "shop" ? SHOP_PATH : "/");
}
