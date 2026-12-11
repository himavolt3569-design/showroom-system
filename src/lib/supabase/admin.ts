import "server-only";
import { createClient } from "@supabase/supabase-js";
import { supabaseUrl } from "./env";
import { perfOn, timedFetch } from "./perf";

/**
 * Supabase with the secret key. It skips RLS, so use it only on the server, for
 * work no user may do directly (health check, login lockout, creating staff).
 *
 * `actorId`: the logged-in person this work is done for. The change log (T7)
 * records them as the one who made the change; without it the entry says "System".
 */
export function createAdminClient(actorId?: string) {
  const secretKey = process.env.SUPABASE_SECRET_KEY;
  if (!secretKey) throw new Error("SUPABASE_SECRET_KEY is missing. Add it to .env.local (see .env.example).");

  return createClient(supabaseUrl(), secretKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      ...(actorId ? { headers: { "x-pasalpal-actor": actorId } } : {}),
      // Speed logging (TEMPORARY, ./perf.ts): no request tag here, so lines show "----".
      ...(perfOn() ? { fetch: timedFetch(null) } : {}),
    },
  });
}
