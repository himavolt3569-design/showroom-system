// Unlocks a login after 5 wrong tries (T4). Super Admin gets an Unlock button on
// the staff page in T5; until then, and for a locked Super Admin who can't wait
// 15 minutes, use this.
//
//   pnpm login:unlock --email someone@example.com
//
// Needs NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY from .env.local.

import { createClient } from "@supabase/supabase-js";
import { parseArgs } from "node:util";

function fail(message: string): never {
  console.error(`✗ ${message}`);
  process.exit(1);
}

async function main() {
  const { values } = parseArgs({ options: { email: { type: "string" } } });
  const email = values.email?.trim().toLowerCase();
  if (!email) fail("Usage: pnpm login:unlock --email someone@example.com");

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secretKey = process.env.SUPABASE_SECRET_KEY;
  if (!url || !secretKey) fail("NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY is missing from .env.local.");

  const supabase = createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await supabase.rpc("unlock_login", { p_email: email });
  if (error) fail(`Supabase refused: ${error.message}`);

  console.log(data ? `✓ Unlocked ${email}. The wrong-try count is back to 0.` : `${email} wasn't locked. Nothing to do.`);
}

await main();
