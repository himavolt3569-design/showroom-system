import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { clearTestRows } from "./test-rows";

// T57 checks: shop logins.
//   - Prem Sir adds a login on an external shop's page: temporary password and QR.
//   - The shop logs in, chooses its password and lands on /shop; every office
//     page sends it back there.
//   - With its own token it reads no office table, only its own profile.
//   - Shop switched off → logged out; login switched off from the card → logged out.
// Each run makes its own shop and login (a shop login is fixed to its shop for
// good); clearTestRows() switches test shops off, which stops their logins.

const adminEmail = process.env.E2E_ADMIN_EMAIL ?? "";
const adminPassword = process.env.E2E_ADMIN_PASSWORD ?? "";

test.describe.configure({ mode: "serial" });

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const run = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const shopName = `E2E Login shop ${run}`;
const ownerName = `E2E Shop owner ${run}`;
const ownerEmail = `e2e-shop-${run}@pasalpal.test`;
const ownPassword = `e2e-${crypto.randomUUID()}`;
let shopId = "";

async function logIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Login", exact: true }).click();
}

async function newPage(browser: Browser) {
  return (await browser.newContext()).newPage();
}

test.beforeAll(async () => {
  await clearTestRows(db);
  const { data, error } = await db.from("shops")
    .insert({ name: shopName, kind: "external", contact_name: "E2E Owner", phone: "9841000057" })
    .select("id").single<{ id: string }>();
  if (error) throw new Error(error.message);
  shopId = data.id;
});

test.afterAll(async () => {
  await clearTestRows(db);
});

test("Prem Sir adds a shop login; the shop lands on /shop and never sees the office", async ({ page, browser }) => {
  if (!adminEmail || !adminPassword) throw new Error("Set E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD in .env.development.local.");
  await logIn(page, adminEmail, adminPassword);
  await expect(page).toHaveURL("/");

  await page.goto(`/branches/${shopId}`);
  const card = page.locator("section").filter({ has: page.getByRole("heading", { name: "Logins", exact: true }) });
  await expect(card.getByText("No logins yet.")).toBeVisible();
  await card.getByLabel("Name").fill(ownerName);
  await card.getByLabel("Email").fill(ownerEmail);
  await card.getByRole("button", { name: "Add login" }).click();
  await expect(page.getByRole("heading", { name: `Login for ${ownerName} is ready` })).toBeVisible();
  await expect(page.getByRole("img", { name: "Or scan to log in" })).toBeVisible();
  const tempPassword = (await page.locator("code").textContent())?.trim() ?? "";
  expect(tempPassword).toMatch(/^[a-z]+-[a-z]+-\d{4}$/);
  await page.getByRole("button", { name: "Done" }).click();
  await expect(card.getByText(ownerEmail)).toBeVisible({ timeout: 3000 });

  // Not on the Staff list.
  await page.goto("/settings/staff");
  await expect(page.getByRole("heading", { name: "Staff List" })).toBeVisible();
  await expect(page.getByText(ownerEmail)).toHaveCount(0);

  // The shop, on its own phone: first its own password, then its own app.
  const shop = await newPage(browser);
  await logIn(shop, ownerEmail, tempPassword);
  await expect(shop).toHaveURL("/account/password");
  await shop.getByLabel("New password").fill(ownPassword);
  await shop.getByLabel("Type it again").fill(ownPassword);
  await shop.getByRole("button", { name: "Save password" }).click();
  await expect(shop).toHaveURL("/shop");
  await expect(shop.getByRole("heading", { level: 1, name: shopName })).toBeVisible();

  for (const office of ["/", "/inventory/products", "/branches", `/branches/${shopId}`, "/sales", "/settings/staff", "/agent-money"]) {
    await shop.goto(office);
    await expect(shop).toHaveURL("/shop");
  }
});

test("with its own token the shop reads no office table", async () => {
  const shop = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: signedIn, error } = await shop.auth.signInWithPassword({ email: ownerEmail, password: ownPassword });
  if (error) throw new Error(error.message);
  for (const table of ["shops", "sales", "sale_items", "products", "stock_on_hand", "locations", "shop_payments", "company_settings", "roles", "agent_handovers"]) {
    const { data } = await shop.from(table).select("*").limit(5);
    expect(data ?? [], table).toEqual([]);
  }
  const { data: profiles } = await shop.from("profiles").select("id");
  expect(profiles).toEqual([{ id: signedIn.user.id }]);
  const { data: mine } = await shop.rpc("my_shop");
  expect(mine).toBe(shopId);
  await shop.auth.signOut();
});

test("shop switched off, or its login switched off: the shop is logged out", async ({ page, browser }) => {
  const shop = await newPage(browser);
  await logIn(shop, ownerEmail, ownPassword);
  await expect(shop).toHaveURL("/shop");

  // The shop switched off: out at the next click, and no way back in.
  await db.from("shops").update({ is_active: false }).eq("id", shopId);
  await shop.goto("/shop");
  await expect(shop).toHaveURL("/login?reason=off");
  await logIn(shop, ownerEmail, ownPassword);
  await expect(shop).toHaveURL("/login?reason=off");

  // Back on: in again.
  await db.from("shops").update({ is_active: true }).eq("id", shopId);
  await logIn(shop, ownerEmail, ownPassword);
  await expect(shop).toHaveURL("/shop");

  // Prem Sir switches the login off on the shop's card.
  await logIn(page, adminEmail, adminPassword);
  await expect(page).toHaveURL("/");
  await page.goto(`/branches/${shopId}`);
  const card = page.locator("section").filter({ has: page.getByRole("heading", { name: "Logins", exact: true }) });
  await card.getByRole("button", { name: "Switch login off" }).click();
  await card.getByRole("button", { name: "Switch off" }).click();
  await expect(card.getByText("Switched off")).toBeVisible();

  await shop.goto("/shop");
  await expect(shop).toHaveURL("/login?reason=off");
});
