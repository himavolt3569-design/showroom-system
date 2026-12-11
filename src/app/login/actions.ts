"use server";

import { redirect } from "next/navigation";
import { safeNext, userFromProfile, PROFILE_COLUMNS, type ProfileRow } from "@/lib/auth-rules";
import { setDisplayCookies } from "@/lib/i18n-server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { TURNSTILE_FIELD } from "./turnstile-config";

/** What the login form shows after a try. The form turns it into words in the chosen language. */
export type LoginState =
  | { status: "idle"; email?: string }
  | { status: "missing"; email: string }
  | { status: "wrong"; email: string; triesLeft: number }
  | { status: "locked"; email: string; minutesLeft: number | null }
  | { status: "off"; email: string }
  | { status: "captcha"; email: string }
  | { status: "failed"; email: string };

type LockStatus = { locked: boolean; minutes_left: number | null };
type Failure = LockStatus & { tries_left: number };

/**
 * Email + password login with the 5-wrong-tries lock (T4). The lock is counted in
 * our own table (supabase/migrations/*_auth_lockout.sql), with the secret key.
 */
export async function login(_previous: LoginState, formData: FormData): Promise<LoginState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  if (!email || !password) return { status: "missing", email };

  const admin = createAdminClient();
  const lockStatus = async () => {
    const { data, error } = await admin.rpc("login_lock_status", { p_email: email }).single();
    if (error) throw new Error(`login_lock_status failed: ${error.message}`);
    return data as LockStatus;
  };

  try {
    // A locked login is refused before the password is even checked.
    const before = await lockStatus();
    if (before.locked) return { status: "locked", email, minutesLeft: before.minutes_left };

    const supabase = await createClient();
    // The Turnstile check's token (turnstile.tsx). Supabase checks it while its
    // CAPTCHA protection is on, and ignores it while that is off.
    const captchaToken = String(formData.get(TURNSTILE_FIELD) ?? "") || undefined;
    const { data: signedIn, error: authError } = await supabase.auth.signInWithPassword({
      email,
      password,
      options: { captchaToken },
    });

    if (authError) {
      // A switched-off login (T5) is banned in Supabase Auth. Supabase says so
      // only after the password was right, so this reveals nothing to a guesser.
      if (authError.code === "user_banned") return { status: "off", email };
      // No passed "are you a person" check: not a wrong try either.
      if (authError.code === "captcha_failed") return { status: "captcha", email };
      // Only a wrong email or password counts as a wrong try; a network or
      // rate-limit problem doesn't.
      if (authError.code !== "invalid_credentials") {
        console.error("login: sign-in failed", authError.code ?? authError.status, authError.message);
        return { status: "failed", email };
      }
      const { data, error } = await admin.rpc("login_failed", { p_email: email }).single();
      if (error) throw new Error(`login_failed failed: ${error.message}`);
      const failure = data as Failure;
      return failure.locked
        ? { status: "locked", email, minutesLeft: failure.minutes_left }
        : { status: "wrong", email, triesLeft: failure.tries_left };
    }

    // Right password. If a wrong try sent at the same moment locked the login,
    // the lock wins: log straight out again.
    const { data: allowed, error } = await admin.rpc("login_succeeded", { p_email: email });
    if (error || allowed !== true) {
      await supabase.auth.signOut({ scope: "local" });
      if (error) throw new Error(`login_succeeded failed: ${error.message}`);
      const after = await lockStatus();
      return { status: "locked", email, minutesLeft: after.minutes_left };
    }

    // The profile has the last word: no profile, or switched off, means no login.
    const { data: profile, error: profileError } = await admin
      .from("profiles")
      .select(PROFILE_COLUMNS)
      .eq("id", signedIn.user.id)
      .maybeSingle<ProfileRow>();
    if (profileError) throw new Error(`profile check failed: ${profileError.message}`);
    const user = userFromProfile(profile);
    if (!user) {
      await supabase.auth.signOut({ scope: "local" });
      return { status: "off", email };
    }

    // Their language and calendar (T21) go into the cookies now, so the very
    // first page is drawn in them.
    await setDisplayCookies({ lang: user.lang, cal: user.cal });
  } catch (problem) {
    console.error("login:", problem instanceof Error ? problem.message : problem);
    return { status: "failed", email };
  }

  redirect(safeNext(formData.get("next")));
}
