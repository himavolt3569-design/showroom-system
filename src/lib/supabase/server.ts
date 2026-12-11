import "server-only";
import { cookies, headers } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { supabasePublishableKey, supabaseUrl } from "./env";
import { PERF_HEADER, perfOn, timedFetch } from "./perf";

/**
 * Supabase on the server (Server Components, Server Actions, Route Handlers).
 * Acts as the logged-in user from the request's cookies; RLS applies.
 * Create a new one per request; never share it between requests.
 */
export async function createClient() {
  const cookieStore = await cookies();
  // Speed logging (TEMPORARY, ./perf.ts).
  const perf = perfOn() ? timedFetch((await headers()).get(PERF_HEADER)) : null;

  return createServerClient(supabaseUrl(), supabasePublishableKey(), {
    global: perf ? { fetch: perf } : undefined,
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Server Components can't set cookies. That's fine: src/proxy.ts
          // refreshes the session before the page renders.
        }
      },
    },
  });
}
