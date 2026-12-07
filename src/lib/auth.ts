import "server-only";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { cache } from "react";
import {
  LOGIN_PATH, PASSWORD_PATH, PROFILE_COLUMNS, SWITCHED_OFF_PATH, userFromProfile,
  type CurrentUser, type ProfileRow,
} from "./auth-rules";
import { createClient } from "./supabase/server";

/**
 * The logged-in person and their profile, read once per request. Sends anyone
 * not logged in to the login page, and a switched-off person to be logged out.
 */
const loadUser = cache(async (): Promise<CurrentUser> => {
  // The Supabase client reads the clock (token expiry) as soon as it's created.
  // io() keeps that out of prerendering (Next.js docs: functions/io.md).
  await io();
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims) redirect(LOGIN_PATH);

  // The profile is read on every request, so switching a login off (T5) ends an
  // open session at its next click, without waiting for its token to run out.
  const { data: profile, error } = await supabase
    .from("profiles")
    .select(PROFILE_COLUMNS)
    .eq("id", data.claims.sub)
    .maybeSingle<ProfileRow>();
  if (error) throw new Error(`Couldn't read the profile: ${error.message}`);

  const user = userFromProfile(profile);
  if (!user) redirect(SWITCHED_OFF_PATH);
  return user;
});

/**
 * The logged-in person, checked on the server. src/proxy.ts checks the login
 * first; this is the second check, close to the data, and the only one that
 * knows whether the login is switched off. Call it in every page, Server Action
 * and Route Handler that needs a login. It reads the request, so render its
 * callers inside <Suspense>, and don't await it in a layout above {children}.
 *
 * Someone who still has to choose their own password is sent to do that first.
 */
export async function getCurrentUser(): Promise<CurrentUser> {
  const user = await loadUser();
  if (user.mustChangePassword) redirect(PASSWORD_PATH);
  return user;
}

/** Like getCurrentUser, for the choose-your-password page itself. */
export async function getUserForPasswordChange(): Promise<CurrentUser> {
  return loadUser();
}

/** For Server Actions only Super Admin may run. Anyone else gets an error, never the action. */
export async function requireSuperAdmin(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (user.role !== "super_admin") throw new Error("Only Super Admin can do this.");
  return user;
}
