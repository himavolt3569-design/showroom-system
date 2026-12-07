import "server-only";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { LOGIN_PATH, userFromClaims, type CurrentUser } from "./auth-rules";
import { createClient } from "./supabase/server";

/**
 * The logged-in person, checked on the server. Sends anyone not logged in to the
 * login page. src/proxy.ts does this first; this is the second check, close to
 * the data. Call it in every page, Server Action and Route Handler that needs a
 * login. It reads the request, so render its callers inside <Suspense>, and
 * don't await it in a layout above {children} (the page would wait for it).
 */
export async function getCurrentUser(): Promise<CurrentUser> {
  // The Supabase client reads the clock (token expiry) as soon as it's created.
  // io() keeps that out of prerendering (Next.js docs: functions/io.md).
  await io();
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims) redirect(LOGIN_PATH);
  return userFromClaims(data.claims);
}
