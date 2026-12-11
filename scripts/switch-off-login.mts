// Switches a login off for good (T22). Used on handover day for the test logins
// e2e-admin@pasalpal.test and e2e-staff@pasalpal.test, which live in the real
// database. Profiles are never deleted, so the login is switched off instead.
//
//   pnpm login:off --email e2e-staff@pasalpal.test          (shows what it would do)
//   pnpm login:off --email e2e-staff@pasalpal.test --yes    (does it)
//
// Does what the Staff page's "Switch off" does (profile off, login banned, every
// session ended). The Staff page can't switch off a Super Admin, and the database
// won't let a Super Admin be off, so a Super Admin is first made ordinary staff.
// It refuses if that would leave no Super Admin who can log in: make Prem Sir's
// login first (pnpm admin:create).
// The change log names "System" for this, like every script.
// Needs NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY from .env.local.

import { createClient } from "@supabase/supabase-js";
import { parseArgs } from "node:util";

const BAN_FOREVER = "876000h"; // the same as the Staff page

function fail(message: string): never {
  console.error(`✗ ${message}`);
  process.exit(1);
}

async function main() {
  const { values } = parseArgs({ options: { email: { type: "string" }, yes: { type: "boolean" } } });
  const email = values.email?.trim().toLowerCase();
  if (!email) fail("Usage: pnpm login:off --email someone@example.com [--yes]");

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secretKey = process.env.SUPABASE_SECRET_KEY;
  if (!url || !secretKey) fail("NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY is missing from .env.local.");

  const supabase = createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });

  const { data: target, error: findError } = await supabase
    .from("profiles")
    .select("id, full_name, role, is_active")
    .eq("email", email)
    .maybeSingle();
  if (findError) fail(`Supabase refused: ${findError.message}`);
  if (!target) fail(`No login for ${email}. Nothing to do.`);

  const isSuperAdmin = target.role === "super_admin";
  if (isSuperAdmin) {
    const { count, error: countError } = await supabase
      .from("profiles")
      .select("id", { count: "exact", head: true })
      .eq("role", "super_admin")
      .eq("is_active", true)
      .neq("id", target.id);
    if (countError) fail(`Supabase refused: ${countError.message}`);
    if (!count) fail(`${email} is the only Super Admin. Make Prem Sir's login first (pnpm admin:create). Nothing was changed.`);
  }

  const steps = [
    ...(isSuperAdmin ? ["make it ordinary staff (it is a Super Admin now)"] : []),
    target.is_active ? "switch the profile off" : "the profile is already off",
    "ban the login so it can't sign in",
    "end every session on every device",
  ];
  console.log(`${target.full_name} <${email}>:`);
  for (const step of steps) console.log(`  • ${step}`);
  if (!values.yes) {
    console.log("Nothing changed yet. Run it again with --yes to do it.");
    return;
  }

  if (isSuperAdmin || target.is_active) {
    const { error } = await supabase
      .from("profiles")
      .update({
        role: "staff",
        is_active: false,
        switched_off_at: new Date().toISOString(),
        switched_off_by: null,
      })
      .eq("id", target.id);
    if (error) fail(`Couldn't switch the profile off: ${error.message}. Nothing was changed.`);
  }

  const { error: banError } = await supabase.auth.admin.updateUserById(target.id, { ban_duration: BAN_FOREVER });
  if (banError) fail(`The profile is off, but the ban failed: ${banError.message}. Run it again.`);

  const { error: endError } = await supabase.rpc("end_user_sessions", { p_user: target.id });
  if (endError) fail(`The login is off and banned, but ending its sessions failed: ${endError.message}. Run it again.`);

  console.log(`✓ ${email} is switched off. It shows as off on Settings → Staff.`);
}

await main();
