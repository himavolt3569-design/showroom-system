import { defineConfig, devices } from "@playwright/test";

// The tests log in with the test-only Super Admin in .env.local
// (E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD; see .env.example).
try {
  process.loadEnvFile(".env.local");
} catch {
  // No .env.local (e.g. on CI): the variables must already be set.
}

const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:3000";

export default defineConfig({
  testDir: "e2e",
  // One at a time: the tests share one login, and Supabase limits how many
  // logins one computer may try in 5 minutes.
  workers: 1,
  fullyParallel: false,
  retries: 0,
  reporter: "list",
  use: {
    baseURL: baseURL,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "laptop", use: { ...devices["Desktop Chrome"] } },
    { name: "phone", use: { ...devices["Pixel 7"] } },
  ],
  // With E2E_BASE_URL set (e.g. a production build on another port), test that
  // server instead of starting the dev server.
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: "pnpm dev",
        url: "http://localhost:3000/login",
        reuseExistingServer: true,
        timeout: 120_000,
      },
});
