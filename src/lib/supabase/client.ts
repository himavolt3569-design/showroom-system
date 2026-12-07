import { createBrowserClient } from "@supabase/ssr";
import { supabasePublishableKey, supabaseUrl } from "./env";

/** Supabase in the browser (Client Components). Acts as the logged-in user; RLS applies. */
export function createClient() {
  return createBrowserClient(supabaseUrl(), supabasePublishableKey());
}
