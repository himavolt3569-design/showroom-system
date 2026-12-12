import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page } from "@playwright/test";

// T5 checks: Super Admin adds a staff member (or resets them), the staff member
// logs in with the temporary password and must choose their own, can't open the
// Staff page, and is thrown out at their next click when switched off. Also the
// QR login link. Uses one fixed test-only staff login, made on the first run.

const adminEmail = process.env.E2E_ADMIN_EMAIL ?? "";
const adminPassword = process.env.E2E_ADMIN_PASSWORD ?? "";
const staffEmail = "e2e-staff@pasalpal.test";
const staffName = "E2E Test Staff";

// Laptop only: it spends about 5 of the 30 logins Supabase allows per 5 minutes.
test.skip(({ isMobile }) => isMobile, "Run once, on the laptop.");
test.describe.configure({ mode: "serial" });

const admin = () =>
  createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

async function logIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Login", exact: true }).click();
}

async function newPage(browser: Browser) {
  return (await browser.newContext()).newPage();
}

/** Opens the test staff member's edit page, adding them first if they don't exist yet. Returns a temporary password. */
async function freshTempPassword(page: Page): Promise<string> {
  await page.goto("/settings/staff");
  await expect(page.getByRole("heading", { name: "Staff List" })).toBeVisible();
  const row = page.getByRole("row").filter({ hasText: staffEmail });

  if ((await row.count()) === 0) {
    await page.getByRole("link", { name: "Add Staff" }).first().click();
    await page.getByLabel("Full name").fill(staffName);
    await page.getByLabel("Email").fill(staffEmail);
    await page.getByLabel(/^Phone/).fill("9841234567");
    await page.getByRole("combobox", { name: "Role" }).click();
    await page.getByRole("option", { name: "Storekeeper" }).click();
    await page.getByRole("button", { name: "Add staff member" }).click();
    await expect(page.getByRole("heading", { name: `${staffName} can log in now` })).toBeVisible();
  } else {
    await row.getByRole("link", { name: `Edit ${staffName}` }).click();
    // Make sure the login is on before resetting it.
    const switchOn = page.getByRole("button", { name: "Switch login on" });
    if (await switchOn.isVisible()) {
      await switchOn.click();
      await page.getByRole("dialog").getByRole("button", { name: "Switch login on" }).click();
      await expect(page.getByRole("button", { name: "Switch login off" })).toBeVisible();
    }
    await page.getByRole("button", { name: "Reset password" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Reset password" }).click();
    await expect(page.getByRole("heading", { name: `New temporary password for ${staffName}` })).toBeVisible();
  }

  await expect(page.getByRole("img", { name: "Or scan to log in" })).toBeVisible();
  const password = (await page.locator("code").textContent())?.trim() ?? "";
  expect(password).toMatch(/^[a-z]+-[a-z]+-\d{4}$/);
  return password;
}

test("add or reset staff → first login asks for a new password → switch off ends the session", async ({ page, browser }) => {
  if (!adminEmail || !adminPassword) throw new Error("Set E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD in .env.development.local.");

  await logIn(page, adminEmail, adminPassword);
  await expect(page).toHaveURL("/");
  const tempPassword = await freshTempPassword(page);

  // The staff member, on their own device.
  const staff = await newPage(browser);
  await logIn(staff, staffEmail, tempPassword);
  await expect(staff).toHaveURL("/account/password");
  // Any app page sends them back here until they choose a password.
  await staff.goto("/inventory/products");
  await expect(staff).toHaveURL("/account/password");

  const ownPassword = `e2e-${crypto.randomUUID()}`;
  await staff.getByLabel("New password").fill(ownPassword);
  await staff.getByLabel("Type it again").fill(ownPassword);
  await staff.getByRole("button", { name: "Save password" }).click();
  await expect(staff).toHaveURL("/");
  await expect(staff.getByRole("heading", { level: 1, name: /^Welcome Back, / })).toBeVisible();

  // Staff can't open the Staff page.
  await staff.goto("/settings/staff");
  await expect(staff.getByText("Only Super Admin can open this page.")).toBeVisible();
  await expect(staff.getByRole("heading", { name: "Staff List" })).toHaveCount(0);

  // Super Admin switches the login off.
  await page.goto("/settings/staff");
  await page.getByRole("row").filter({ hasText: staffEmail }).getByRole("link", { name: `Edit ${staffName}` }).click();
  await page.getByRole("button", { name: "Switch login off" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Switch login off" }).click();
  await expect(page.getByRole("button", { name: "Switch login on" })).toBeVisible();

  // The staff member's open session ends at their next click.
  await staff.goto("/inventory/products");
  await expect(staff).toHaveURL("/login?reason=off");
  await expect(staff.getByRole("main").getByRole("alert")).toHaveText(/This login is switched off/);
  // And they can't log back in, even with the right password.
  await logIn(staff, staffEmail, ownPassword);
  await expect(staff.getByRole("main").getByRole("alert")).toHaveText(/This login is switched off/);
  await expect(staff).toHaveURL(/\/login/);

  // Switch it back on for the next run.
  await page.getByRole("button", { name: "Switch login on" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Switch login on" }).click();
  await expect(page.getByRole("button", { name: "Switch login off" })).toBeVisible();
});

test("the login QR link logs a staff member in once, then asks for their password", async ({ browser }) => {
  const { data, error } = await admin().auth.admin.generateLink({ type: "magiclink", email: staffEmail });
  if (error) throw new Error(`Couldn't make a login link: ${error.message}`);
  const link = `/auth/confirm?token_hash=${data.properties.hashed_token}`;

  const phone = await newPage(browser);
  await phone.goto(link);
  await expect(phone).toHaveURL("/account/password");
  await expect(phone.getByRole("heading", { name: "Choose your password" })).toBeVisible();

  // The same link doesn't work twice.
  const other = await newPage(browser);
  await other.goto(link);
  await expect(other).toHaveURL("/login?reason=qr");
  await expect(other.getByRole("main").getByRole("alert")).toHaveText(/QR code has expired or was already used/);
});

test("edit details with a photo, and unlock a locked staff login", async ({ page }) => {
  // Lock the test staff login the way 5 wrong passwords would.
  const db = admin();
  for (let i = 0; i < 5; i++) await db.rpc("login_failed", { p_email: staffEmail });

  await logIn(page, adminEmail, adminPassword);
  await expect(page).toHaveURL("/");
  await page.goto("/settings/staff");
  const row = page.getByRole("row").filter({ hasText: staffEmail });
  await expect(row.getByText("Locked")).toBeVisible();
  await row.getByRole("link", { name: `Edit ${staffName}` }).click();

  // A new phone number and a photo (a plain 600×400 PNG; the page makes it a small square WebP).
  const phone = `98${String(Date.now()).slice(-8)}`;
  await page.getByLabel(/^Phone/).fill(phone);
  const png = await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 600;
    canvas.height = 400;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#0f6b4f";
    context.fillRect(0, 0, 600, 400);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await page.getByLabel(/^(Add|Change) photo$/).setInputFiles({ name: "face.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
  await expect(page.getByText("Change photo")).toBeVisible();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();

  // Unlock.
  await page.getByRole("button", { name: "Unlock login" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Unlocked." })).toBeVisible();

  await page.goto("/settings/staff");
  const updated = page.getByRole("row").filter({ hasText: staffEmail });
  await expect(updated.getByText(phone)).toBeVisible();
  await expect(updated.getByText("Locked")).toHaveCount(0);
  await expect(updated.locator("img")).toHaveAttribute("src", /staff-photos/);
});
