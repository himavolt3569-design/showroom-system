import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";

// T4 checks: every page needs a login; log in → home → log out; the lock after
// 5 wrong tries. Uses the test-only Super Admin from .env.development.local.

const email = process.env.E2E_ADMIN_EMAIL ?? "";
const password = process.env.E2E_ADMIN_PASSWORD ?? "";

test.beforeAll(() => {
  if (!email || !password) throw new Error("Set E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD in .env.development.local (see .env.example).");
});

async function logIn(page: Page, withPassword = password) {
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(withPassword);
  await page.getByRole("button", { name: "Login", exact: true }).click();
}

test("a logged-out visitor lands on the login page, which has no sign-up", async ({ page }) => {
  await page.goto("/inventory/products");
  await expect(page).toHaveURL("/login?next=%2Finventory%2Fproducts");
  await expect(page.getByRole("heading", { name: "Log in to PasalPal" })).toBeAttached();
  await expect(page.getByText(/sign ?up|create account/i)).toHaveCount(0);
});

test("log in → home → log out", async ({ page, isMobile }) => {
  await page.goto("/");
  await expect(page).toHaveURL("/login");

  await logIn(page);
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("heading", { level: 1, name: /^Welcome Back, / })).toBeVisible();

  if (isMobile) {
    await page.getByRole("button", { name: "More" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Log out" }).click();
  } else {
    await page.getByRole("button", { name: "Your account: E2E Test Admin" }).click();
    await page.getByRole("button", { name: "Log out" }).click();
  }
  await expect(page).toHaveURL("/login");

  // The session is really gone: home sends us back to the login page.
  await page.goto("/");
  await expect(page).toHaveURL("/login");
});

test.describe("lockout", () => {
  // Laptop only: it spends 5 of the 30 logins Supabase allows per 5 minutes.
  test.skip(({ isMobile }) => isMobile, "Run once, on the laptop.");

  test.afterEach(async () => {
    // Unlock the test login again, whatever happened.
    const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { error } = await admin.rpc("unlock_login", { p_email: email });
    if (error) throw new Error(`Couldn't unlock ${email}: ${error.message}`);
  });

  test("5 wrong passwords lock the login; the 6th try fails even with the right password", async ({ page }) => {
    await page.goto("/login");
    // Inside <main>: Next.js has its own hidden role="alert" for page changes.
    const problem = page.getByRole("main").getByRole("alert");

    for (const left of [4, 3, 2]) {
      await logIn(page, "wrong-password");
      await expect(problem).toHaveText(`Wrong email or password. ${left} more tries before this login locks.`);
    }
    await logIn(page, "wrong-password");
    await expect(problem).toHaveText("Wrong email or password. 1 more try before this login locks.");

    await logIn(page, "wrong-password");
    await expect(problem).toContainText("This login is locked after 5 wrong tries.");

    // The right password is refused while locked. (A Super Admin's lock clears after 15 minutes.)
    await logIn(page);
    await expect(problem).toHaveText(/This login is locked after 5 wrong tries\. Try again in 1[45] min\./);
    await expect(page).toHaveURL("/login");
  });
});
