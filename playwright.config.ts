import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { defineConfig, devices } from "@playwright/test";

// The tests write to the database, so they only ever use the TEST one, from
// .env.e2e.local (see .env.example). Its values replace any already set in the
// shell, a missing file stops the run, and the tests start their own server on
// their own port: they can never reach the real database in .env.local.
Object.assign(process.env, parseEnv(readFileSync(".env.e2e.local", "utf8")), {
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: "", // no Cloudflare check: a test browser can't pass it
});

const baseURL = "http://localhost:3100";

export default defineConfig({
  testDir: "e2e",
  // One at a time: the tests share one login, and Supabase limits how many
  // logins one computer may try in 5 minutes.
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 15_000 }, // the test database is far away (Sydney)
  reporter: "list",
  use: {
    baseURL,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "laptop", use: { ...devices["Desktop Chrome"] } },
    { name: "phone", use: { ...devices["Pixel 7"] } },
  ],
  // A production build: like the live site, and it runs beside your own `pnpm dev`
  // (Next allows one dev server per folder).
  webServer: { command: "pnpm build && pnpm start -p 3100", url: `${baseURL}/login`, reuseExistingServer: false, timeout: 300_000 },
});
