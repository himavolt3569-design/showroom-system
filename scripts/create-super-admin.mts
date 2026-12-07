// Creates a Super Admin login (T4). There is no sign-up page, so this is how the
// first login is made.
//
//   pnpm admin:create --email prem@example.com --name "Prem Sir"
//
// It asks for the password twice without showing it. For automated tests only,
// the NEW_PASSWORD environment variable can give it instead.
// Needs NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY from .env.local.

import { createClient } from "@supabase/supabase-js";
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";

const MIN_PASSWORD = 10;

function fail(message: string): never {
  console.error(`✗ ${message}`);
  process.exit(1);
}

/** Asks a question in the terminal and hides what is typed. */
async function askHidden(question: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  process.stdout.write(question);
  // Stop readline from echoing the typed letters.
  (rl as unknown as { _writeToOutput: (text: string) => void })._writeToOutput = () => {};
  const answer = await new Promise<string>((resolve) => rl.question("", resolve));
  rl.close();
  process.stdout.write("\n");
  return answer;
}

async function main() {
  const { values } = parseArgs({ options: { email: { type: "string" }, name: { type: "string" } } });
  const email = values.email?.trim().toLowerCase();
  const name = values.name?.trim();
  if (!email || !email.includes("@") || !name) {
    fail('Usage: pnpm admin:create --email prem@example.com --name "Prem Sir"');
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secretKey = process.env.SUPABASE_SECRET_KEY;
  if (!url || !secretKey) fail("NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY is missing from .env.local.");

  let password = process.env.NEW_PASSWORD ?? "";
  if (!password) {
    password = await askHidden(`Password for ${email} (at least ${MIN_PASSWORD} characters): `);
    const again = await askHidden("Type it again: ");
    if (password !== again) fail("The two passwords are different. Nothing was created.");
  }
  if (password.length < MIN_PASSWORD) fail(`The password needs at least ${MIN_PASSWORD} characters.`);

  const supabase = createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await supabase.auth.admin.createUser({
    email,
    password,
    email_confirm: true, // no confirmation email: the Super Admin made it
    user_metadata: { full_name: name },
  });

  if (error) {
    if (error.code === "email_exists") fail(`A login for ${email} already exists. Nothing was changed.`);
    fail(`Supabase refused: ${error.message}`);
  }
  // The role lives in public.profiles (T5). No profile means the login can't be
  // used, so if this fails the half-made login is taken away again.
  const { error: profileError } = await supabase
    .from("profiles")
    .insert({ id: data.user.id, full_name: name, email, role: "super_admin" });
  if (profileError) {
    await supabase.auth.admin.deleteUser(data.user.id);
    fail(`Couldn't make the profile: ${profileError.message}. Nothing was created.`);
  }

  console.log(`✓ Super Admin created: ${name} <${email}> (id ${data.user.id}). Log in at /login.`);
}

await main();
