import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page } from "@playwright/test";

// Reports (2026-12-19-reports-design.md):
//   - Prem Sir sees every report card, opens each report, and its CSV
//     downloads with the same title and tables.
//   - A staff login with only "See own sales" sees only the Sales report:
//     no profit, no "By salesperson", and every other report and CSV refused.
//   - A staff login with nothing switched on sees no report card and gets 403
//     from every CSV, even typed by hand.

const adminEmail = process.env.E2E_ADMIN_EMAIL ?? "";
const adminPassword = process.env.E2E_ADMIN_PASSWORD ?? "";
const staffEmail = "e2e-staff@pasalpal.test";
const switches = [
  "sales.view_own", "sales.view_all", "sales.cancel", "shops.sell", "shops.credit", "cash.collect",
  "cash.view_agents", "expiry.view", "pricelist.view", "purchase.manage", "stock.view", "stock.move",
];
const reports = [
  { path: "sales", title: "Sales report", table: "By day" },
  { path: "profit", title: "Profit by product", table: "By product (the 50 that made the most profit)" },
  { path: "stock-value", title: "Stock value", table: "By size" },
  { path: "shops-owe", title: "Shops owe", table: "By shop" },
  { path: "suppliers", title: "Supplier dues", table: "By supplier" },
];

test.skip(({ isMobile }) => isMobile, "Run once, on the laptop.");
test.describe.configure({ mode: "serial" });

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
let staffId = "";
const shots = process.env.SHOTS_DIR;
const shot = (page: Page, name: string) => (shots ? page.screenshot({ path: `${shots}/${name}.png`, fullPage: true }) : Promise.resolve());
let wasOn = false;

async function setStaffSwitch(key: string, allowed: boolean | null) {
  const { data } = await db.from("person_permissions").update({ allowed }).eq("profile_id", staffId).eq("permission_key", key).select("profile_id");
  if (!data?.length && allowed !== null) await db.from("person_permissions").insert({ profile_id: staffId, permission_key: key, allowed });
}

async function logInAsStaff(browser: Browser): Promise<Page> {
  await db.from("profiles").update({ must_change_password: false, is_active: true }).eq("email", staffEmail);
  const { data, error } = await db.auth.admin.generateLink({ type: "magiclink", email: staffEmail });
  if (error) throw new Error(`Couldn't make a login link: ${error.message}`);
  const page = await (await browser.newContext()).newPage();
  await page.goto(`/auth/confirm?token_hash=${data.properties.hashed_token}`);
  await expect(page).not.toHaveURL(/\/login/);
  return page;
}

test.beforeAll(async () => {
  const { data } = await db.from("profiles").select("id").eq("email", staffEmail).single<{ id: string }>();
  staffId = data!.id;
  const { data: settings } = await db.from("company_settings").select("suppliers_on").single<{ suppliers_on: boolean }>();
  wasOn = Boolean(settings?.suppliers_on);
  await db.from("company_settings").update({ suppliers_on: true }).eq("id", true);
});

test.afterAll(async () => {
  for (const key of switches) await setStaffSwitch(key, null);
  await db.from("company_settings").update({ suppliers_on: wasOn }).eq("id", true);
});

test("Prem Sir opens every report, and its CSV matches", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(adminEmail);
  await page.getByLabel("Password", { exact: true }).fill(adminPassword);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await expect(page).toHaveURL("/");

  await page.goto("/reports");
  const main = page.getByRole("main");
  await expect(main.getByText("Coming soon")).toHaveCount(0);
  for (const r of reports) await expect(main.locator(`a[href="/reports/${r.path}"]`)).toBeVisible();
  await shot(page, "reports-overview");

  for (const r of reports) {
    await page.goto(`/reports/${r.path}?from=2026-01-01&to=2026-12-31`);
    await expect(main.getByRole("heading", { name: r.title, level: 1 })).toBeVisible();
    await expect(main.getByRole("heading", { name: r.table, level: 2 })).toBeVisible();
    await shot(page, `report-${r.path}`);
    const csv = await page.request.get(`/reports/${r.path}/csv?from=2026-01-01&to=2026-12-31`);
    expect(csv.status()).toBe(200);
    expect(csv.headers()["content-type"]).toContain("text/csv");
    const text = await csv.text();
    expect(text.startsWith(`﻿${r.title}\r\n`)).toBe(true);
    expect(text).toContain(`\r\n${r.table}\r\n`);
  }

  // Profit is Prem Sir's: the sales report shows it to him.
  await page.goto("/reports/sales");
  await expect(main.getByText("Profit", { exact: true }).first()).toBeVisible();
  await expect(main.getByRole("heading", { name: "By salesperson" })).toBeVisible();
});

test("staff with only 'See own sales' get only their own sales report", async ({ browser }) => {
  for (const key of switches) await setStaffSwitch(key, false);
  await setStaffSwitch("sales.view_own", true);
  const page = await logInAsStaff(browser);
  const main = page.getByRole("main");

  await page.goto("/reports");
  await expect(main.locator('a[href="/reports/sales"]')).toBeVisible();
  for (const r of reports.slice(1)) await expect(main.locator(`a[href="/reports/${r.path}"]`)).toHaveCount(0);

  await page.goto("/reports/sales");
  await expect(main.getByRole("heading", { name: "Sales report", level: 1 })).toBeVisible();
  await expect(main.getByRole("heading", { name: "By salesperson" })).toHaveCount(0);
  await expect(main.getByText("Profit", { exact: true })).toHaveCount(0);
  expect((await page.request.get("/reports/sales/csv")).status()).toBe(200);

  for (const r of reports.slice(1)) {
    expect((await page.request.get(`/reports/${r.path}/csv`)).status()).toBe(403);
    await page.goto(`/reports/${r.path}`);
    await expect(main.getByRole("heading", { name: r.title, level: 1 })).toHaveCount(0);
  }
});

test("staff with nothing switched on get no report at all", async ({ browser }) => {
  for (const key of switches) await setStaffSwitch(key, false);
  const page = await logInAsStaff(browser);
  await page.goto("/reports");
  for (const r of reports) await expect(page.getByRole("main").locator(`a[href="/reports/${r.path}"]`)).toHaveCount(0);
  for (const r of reports) expect((await page.request.get(`/reports/${r.path}/csv`)).status()).toBe(403);
});
