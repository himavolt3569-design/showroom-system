import "server-only";
import { makeHandover, type Handover } from "./staff";
import { createAdminClient } from "./supabase/admin";
import { createClient } from "./supabase/server";
import { makeTempPassword } from "./temp-password";

// The login steps Settings → Staff (T5) and a shop's Logins card (T57) share.
// Callers check first that the logged-in person is Super Admin and may touch
// this login; these only do the work.

/** Long enough to mean "until switched back on" (Supabase Auth ban). */
const BAN_FOREVER = "876000h";

type NewLogin = {
  fullName: string;
  email: string;
  phone: string | null;
  /** The profile's kind: an office login or a shop's. */
  profile: { role: "staff"; role_id: string } | { role: "shop"; role_id: string; shop_id: string };
};

/** A new login with a temporary password, and its profile. */
export async function makeLogin(meId: string, login: NewLogin): Promise<{ ok: true; id: string; password: string } | { ok: false; problem: "emailTaken" | "failed" }> {
  const admin = createAdminClient(meId);
  const password = makeTempPassword();
  const { data, error } = await admin.auth.admin.createUser({
    email: login.email,
    password,
    email_confirm: true, // Super Admin made it: no confirmation email
    user_metadata: { full_name: login.fullName },
  });
  if (error) {
    if (error.code === "email_exists") return { ok: false, problem: "emailTaken" };
    console.error("makeLogin: login", error.code, error.message);
    return { ok: false, problem: "failed" };
  }

  const id = data.user.id;
  const { error: profileError } = await admin.from("profiles").insert({
    id,
    full_name: login.fullName,
    email: login.email,
    phone: login.phone,
    ...login.profile,
    must_change_password: true,
    created_by: meId,
  });
  if (profileError) {
    // No profile means the login can't be used; take the half-made login away again.
    console.error("makeLogin: profile", profileError.code, profileError.message);
    await admin.auth.admin.deleteUser(id);
    return { ok: false, problem: profileError.code === "23505" ? "emailTaken" : "failed" };
  }
  return { ok: true, id, password };
}

/**
 * Switches a login off or on. Off: the profile says so (every page checks it,
 * so open sessions end at their next click), Supabase Auth bans the login, and
 * all its sessions are ended. On: the reverse.
 */
export async function switchLogin(meId: string, id: string, turnOn: boolean): Promise<boolean> {
  const supabase = await createClient();
  const { error } = await supabase
    .from("profiles")
    .update(
      turnOn
        ? { is_active: true, switched_off_at: null, switched_off_by: null }
        : { is_active: false, switched_off_at: new Date().toISOString(), switched_off_by: meId },
    )
    .eq("id", id);
  if (error) {
    console.error("switchLogin: profile", error.code, error.message);
    return false;
  }

  const admin = createAdminClient(meId);
  const { error: banError } = await admin.auth.admin.updateUserById(id, { ban_duration: turnOn ? "none" : BAN_FOREVER });
  if (banError) console.error("switchLogin: ban", banError.code, banError.message);
  if (!turnOn) await endSessions(meId, id);
  // The profile is what counts; the ban and ended sessions are extra locks.
  return true;
}

/** Logs a login out everywhere. False when it couldn't. */
export async function endSessions(meId: string, id: string): Promise<boolean> {
  const { error } = await createAdminClient(meId).rpc("end_user_sessions", { p_user: id });
  if (error) console.error("endSessions:", error.message);
  return !error;
}

/**
 * A new temporary password for someone who forgot theirs. The old one stops
 * working, they are logged out everywhere, the lock is cleared, and they must
 * choose their own password at their next login.
 */
export async function resetLogin(meId: string, target: { id: string; fullName: string; email: string }): Promise<Handover | null> {
  const admin = createAdminClient(meId);
  // The flag first: if the password then fails, the worst is being asked to
  // choose a new one at next login. The other way round, a lost flag would keep
  // the slip's password in use for good (audit finding 3, 2026-12-11).
  const { error: flagError } = await admin.from("profiles").update({ must_change_password: true }).eq("id", target.id);
  if (flagError) {
    console.error("resetLogin: flag", flagError.code, flagError.message);
    return null;
  }
  const password = makeTempPassword();
  const { error } = await admin.auth.admin.updateUserById(target.id, { password });
  if (error) {
    console.error("resetLogin: password", error.code, error.message);
    return null;
  }
  // Any step failing means no slip: Super Admin sees "couldn't reset" and tries
  // again, which makes a new password and repeats every step.
  const { error: unlockError } = await admin.rpc("unlock_login", { p_email: target.email, p_unlocked_by: meId });
  if (unlockError) {
    console.error("resetLogin: unlock", unlockError.message);
    return null;
  }
  if (!(await endSessions(meId, target.id))) return null;
  return makeHandover(target.fullName, target.email, password);
}

/** One of a shop's logins (T57), as its shop's page shows it. */
export type ShopLogin = { id: string; fullName: string; email: string; isActive: boolean; mustChangePassword: boolean };

/** A shop's logins, by name. RLS: only Super Admin reads other people's profiles. */
export async function loadShopLogins(shopId: string): Promise<ShopLogin[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("profiles")
    .select("id, full_name, email, is_active, must_change_password")
    .eq("role", "shop")
    .eq("shop_id", shopId)
    .order("full_name")
    .returns<{ id: string; full_name: string; email: string; is_active: boolean; must_change_password: boolean }[]>();
  if (error) throw new Error(`Couldn't read the shop's logins: ${error.message}`);
  return data.map((r) => ({ id: r.id, fullName: r.full_name, email: r.email, isActive: r.is_active, mustChangePassword: r.must_change_password }));
}
