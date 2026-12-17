import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { clearTestRows } from "./test-rows";

// T25 checks: alerts in the bell.
//   - A size going low at the company shows one alert (not one per sale), with
//     its picture spot, place and count; it clears once stock is back above
//     its level.
//   - A click opens the Stock page for that place, filtered to low stock, and
//     marks it read; "Mark all read" takes the number off the bell.
//   - Staff without "See stock" / "Move stock" don't see stock alerts.
//   - Settings → General: Super Admin picks when the daily sales summary
//     appears (put back as it was afterwards).
//   - The bill list shows one day's bills (`?day=`), where the summary leads.
// Test rows are named "E2E …" and deleted at the end (remove at T22).
// (With SHOTS_DIR set, laptop and phone screenshots are saved there.)

const adminEmail = process.env.E2E_ADMIN_EMAIL ?? "";
const adminPassword = process.env.E2E_ADMIN_PASSWORD ?? "";
const staffEmail = "e2e-staff@pasalpal.test";
const run = Date.now().toString(36);
const product = `E2E Bell Soap ${run}`;
const shots = process.env.SHOTS_DIR;
const switches = ["stock.view", "stock.move", "expiry.view"];

test.describe.configure({ mode: "serial" });

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

let variantId = "";
let companyId = "";
let summaryBefore: string | null = null;

async function logInAsAdmin(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(adminEmail);
  await page.getByLabel("Password", { exact: true }).fill(adminPassword);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await expect(page).toHaveURL("/");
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

async function setStaffSwitch(key: string, allowed: boolean | null) {
  const { data: me } = await db.from("profiles").select("id").eq("email", staffEmail).single<{ id: string }>();
  const { data } = await db.from("person_permissions").update({ allowed }).eq("profile_id", me!.id).eq("permission_key", key).select("profile_id");
  if (!data?.length && allowed !== null) await db.from("person_permissions").insert({ profile_id: me!.id, permission_key: key, allowed });
}

/** A ledger line at the company, written with the secret key (the alert trigger runs all the same). */
async function move(qty: number) {
  const line = qty > 0 ? { kind: "in", qty } : { kind: "out", qty, reason: "given" };
  const { error } = await db.from("stock_movements").insert({ location_id: companyId, variant_id: variantId, ...line });
  if (error) throw new Error(`Couldn't add a stock line: ${error.message}`);
}

/** The bell on screen (laptop or phone), opened. */
async function openBell(page: Page) {
  await page.reload();
  // Wait for the live bell (a placeholder shows while the page streams in).
  await page.waitForLoadState("networkidle");
  const bell = page.getByRole("button", { name: /^Notifications/ }).filter({ visible: true });
  const panel = page.getByRole("dialog", { name: "Notifications" }).filter({ visible: true });
  await expect(async () => {
    if (!(await panel.isVisible())) await bell.click();
    await expect(panel).toBeVisible({ timeout: 1500 });
  }).toPass();
  return { bell, panel };
}

const ours = (panel: ReturnType<Page["getByRole"]>) => panel.getByRole("link").filter({ hasText: product });

test.beforeAll(async () => {
  await clearTestRows(db);
  const { data: place } = await db.from("locations").select("id").eq("is_default", true).is("deleted_at", null).single<{ id: string }>();
  companyId = place!.id;
  const { data: cat } = await db.rpc("pick_or_add_category", { p_name: "E2E Bell Shelf" });
  const { data: made } = await db.from("products").insert({ name: product, category_id: (cat as { id: string }).id }).select("id").single<{ id: string }>();
  const { data: size } = await db.from("product_variants")
    .insert({ product_id: made!.id, size: "100g", unit: "piece", sort: 0, low_stock_at: 10 })
    .select("id").single<{ id: string }>();
  variantId = size!.id;
  const { data: settings } = await db.from("company_settings").select("sales_alert_at").single<{ sales_alert_at: string | null }>();
  summaryBefore = settings?.sales_alert_at ?? null;
});

test.afterAll(async () => {
  await db.from("company_settings").update({ sales_alert_at: summaryBefore }).eq("id", true);
  for (const key of switches) await setStaffSwitch(key, null);
  await clearTestRows(db);
});

test("a size going low at the company: one alert, not one per sale; it clears when stock is back", async ({ page }) => {
  await logInAsAdmin(page);
  await move(15);
  let { panel } = await openBell(page);
  await expect(ours(panel)).toHaveCount(0);

  await move(-6); // 9 left, low at 10
  ({ panel } = await openBell(page));
  await expect(ours(panel)).toHaveCount(1);
  await expect(ours(panel)).toContainText("Low stock");
  await expect(ours(panel)).toContainText("9 left (low at 10)");

  await move(-2);
  await move(-1); // two more sales: 6 left
  ({ panel } = await openBell(page));
  await expect(ours(panel)).toHaveCount(1);
  await expect(ours(panel)).toContainText("6 left (low at 10)");
  if (shots) await page.screenshot({ path: `${shots}/bell-${test.info().project.name}.png` });

  await move(20);
  ({ panel } = await openBell(page));
  await expect(ours(panel)).toHaveCount(0);
});

test("a click opens the place's low stock and marks it read; Mark all read clears the number", async ({ page }) => {
  await logInAsAdmin(page);
  await move(-20); // 6 left again: a new alert
  let { bell, panel } = await openBell(page);
  const alert = ours(panel);
  await expect(alert).toHaveCount(1);
  await expect(alert.getByText("Not read yet")).toHaveCount(1);
  await alert.click();
  await expect(page).toHaveURL(new RegExp(`/inventory/stock\\?place=${companyId}&show=low`));
  await expect(page.getByRole("main").getByText(product).filter({ visible: true }).first()).toBeVisible();

  ({ bell, panel } = await openBell(page));
  await expect(ours(panel).getByText("Not read yet")).toHaveCount(0);
  const markAll = panel.getByRole("button", { name: "Mark all read" });
  // The save runs in the background: wait for it, or the reload below cancels it.
  if (await markAll.isVisible()) await Promise.all([page.waitForResponse((r) => !!r.request().headers()["next-action"] && (r.request().postData() ?? "").includes("[[")) /* the save sends the keys */, markAll.click()]);
  await expect(panel.getByText("Not read yet")).toHaveCount(0);
  await expect(bell).toHaveAccessibleName("Notifications");
  await page.reload();
  await expect(page.getByRole("button", { name: /^Notifications/ }).filter({ visible: true })).toHaveAccessibleName("Notifications");
});

test("staff without stock permissions don't see stock alerts", async ({ browser }) => {
  test.skip(test.info().project.name === "phone", "Run once, on the laptop.");
  await setStaffSwitch("stock.view", true);
  await setStaffSwitch("stock.move", true);
  const page = await logInAsStaff(browser);
  await page.goto("/");
  let { panel } = await openBell(page);
  await expect(ours(panel)).toHaveCount(1);
  await setStaffSwitch("stock.view", false);
  await setStaffSwitch("stock.move", false);
  await setStaffSwitch("expiry.view", false);
  ({ panel } = await openBell(page));
  await expect(ours(panel)).toHaveCount(0);
  await expect(panel.getByText(/Low stock|Out of stock|Expir/)).toHaveCount(0);
  await page.context().close();
});

test("Settings: Super Admin picks when the daily sales summary appears", async ({ page }) => {
  test.skip(test.info().project.name === "phone", "Run once, on the laptop.");
  await logInAsAdmin(page);
  await page.goto("/settings");
  const card = page.getByRole("region", { name: "Bell alerts" });
  const picker = card.getByRole("combobox", { name: "Daily sales summary appears" });
  await picker.scrollIntoViewIfNeeded();
  await picker.click();
  await page.getByRole("option", { name: "At 8:00 pm" }).click();
  await expect(card.getByText("Saved.")).toBeVisible();
  const { data } = await db.from("company_settings").select("sales_alert_at").single<{ sales_alert_at: string | null }>();
  expect(data?.sales_alert_at).toBe("20:00:00");
  if (shots) {
    await card.evaluate((el) => el.scrollIntoView({ block: "center" }));
    await page.screenshot({ path: `${shots}/settings-summary.png` });
  }
  await page.reload();
  await expect(page.getByRole("region", { name: "Bell alerts" }).getByRole("combobox", { name: "Daily sales summary appears" })).toContainText("At 8:00 pm");
});

test("the bill list shows one day's bills", async ({ page }) => {
  test.skip(test.info().project.name === "phone", "Run once, on the laptop.");
  await logInAsAdmin(page);
  await page.goto("/sales/bills?day=2026-12-09");
  await expect(page.getByRole("heading", { name: "Bills on 23 Mangsir 2083" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Today", exact: true })).not.toHaveAttribute("aria-current", "page");
  await page.goto("/sales/bills?day=2999-01-01");
  await expect(page.getByRole("heading", { name: "Bills", exact: true })).toBeVisible();
});
