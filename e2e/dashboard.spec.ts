import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { dayText, todayInNepal } from "../src/lib/expiry";
import { moneyCard } from "../src/lib/format";
import { periodStart } from "../src/lib/receipt-rules";
import { clearTestRows } from "./test-rows";

// T20 checks: the Super Admin dashboard at /.
//   - Prem Sir: today's sales in Total Sales, Total Stock Value (at cost and
//     at selling price), Shops owe us (T38), Total Profit with
//     % on cost, Top Products by Profit (Rs and %), Branch Performance, Top
//     Selling Products, Sales Overview, Inventory Alerts, Expiring Soon,
//     Recent Transactions, Needs Your OK.
//   - A seller with "See own sales" only: their own sales, Bills instead of
//     profit, no stock value, no profit box, no stock boxes.
//   - A login with nothing switched on: a plain "nothing here" note.
//   - It fits a phone.
// The sale is written straight into the tables and cancelled at the end.

const adminEmail = process.env.E2E_ADMIN_EMAIL ?? "";
const adminPassword = process.env.E2E_ADMIN_PASSWORD ?? "";
const staffEmail = "e2e-staff@pasalpal.test";
const run = Date.now().toString(36).toUpperCase();
const product = `E2E Home Soap ${run}`;
const switches = ["sales.create", "sales.view_own", "sales.view_all", "sales.cancel", "stock.view", "stock.move", "expiry.view", "writeoffs.approve", "purchase.manage"];

test.skip(({ isMobile }) => isMobile, "Run once, on the laptop.");
test.describe.configure({ mode: "serial" });

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

let companyId = "";
let sizeId = "";
let staffId = "";
let adminId = "";
const made: string[] = [];

const shots = process.env.SHOTS_DIR;
const shot = (page: Page, name: string) => (shots ? page.screenshot({ path: `${shots}/${name}.png`, fullPage: true }) : Promise.resolve());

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
  const { data } = await db.from("person_permissions").update({ allowed }).eq("profile_id", staffId).eq("permission_key", key).select("profile_id");
  if (!data?.length && allowed !== null) await db.from("person_permissions").insert({ profile_id: staffId, permission_key: key, allowed });
}

/** A cash sale straight into the tables, sold now by `by`. */
async function rawSale(by: string, qty: number, total: number) {
  const { data, error } = await db.from("sales").insert({
    location_id: companyId, subtotal_paisa: total, discount_paisa: 0, total_paisa: total, sold_by: by,
  }).select("id").single<{ id: string }>();
  if (error) throw new Error(error.message);
  made.push(data!.id);
  const { error: iError } = await db.from("sale_items").insert({ sale_id: data!.id, variant_id: sizeId, qty, price_paisa: Math.round(total / qty), line_paisa: total });
  if (iError) throw new Error(iError.message);
  const { error: pError } = await db.from("sale_payments").insert({ sale_id: data!.id, method: "cash", amount_paisa: total });
  if (pError) throw new Error(pError.message);
}

/** What one person (or everyone) sold today, from the bills themselves. */
async function soldToday(by: string | null) {
  let q = db.from("sales").select("total_paisa").is("cancelled_at", null).gte("created_at", periodStart("today", dayText(todayInNepal(new Date())), "bs")!);
  if (by) q = q.eq("sold_by", by);
  const { data } = await q;
  const rows = (data ?? []) as { total_paisa: number }[];
  return { total: rows.reduce((s, r) => s + Number(r.total_paisa), 0), bills: rows.length };
}

/** A number card: the first grid on the page holds them. */
const card = (page: Page, label: string) =>
  page.getByRole("main").locator("div.grid").first().locator(":scope > *").filter({ has: page.getByText(label, { exact: true }) });

test.beforeAll(async () => {
  await clearTestRows(db);
  const { data: places } = await db.from("locations").select("id, kind").is("deleted_at", null);
  companyId = ((places ?? []) as { id: string; kind: string }[]).find((p) => p.kind === "warehouse")!.id;
  const { data: people } = await db.from("profiles").select("id, email").in("email", [staffEmail, adminEmail]);
  const list = (people ?? []) as { id: string; email: string }[];
  staffId = list.find((p) => p.email === staffEmail)!.id;
  adminId = list.find((p) => p.email === adminEmail)!.id;

  const { data: cat } = await db.rpc("pick_or_add_category", { p_name: "E2E Home Shelf" });
  const { data: prod, error } = await db.from("products").insert({ name: product, category_id: (cat as { id: string }).id }).select("id").single<{ id: string }>();
  if (error) throw new Error(error.message);
  const { data: variant, error: vError } = await db.from("product_variants")
    .insert({ product_id: prod!.id, size: "100g", unit: "piece", mrp_paisa: 6000, price_paisa: 5000 }).select("id").single<{ id: string }>();
  if (vError) throw new Error(vError.message);
  sizeId = variant!.id;
  // Cost Rs 30 a piece. Both sales (6 for Rs 300) → Rs 120 profit, 66.7% on cost.
  const { error: cError } = await db.from("product_costs").insert({ variant_id: sizeId, cost_paisa: 3000 });
  if (cError) throw new Error(cError.message);

  await rawSale(adminId, 4, 20000); // Prem Sir: Rs 200
  await rawSale(staffId, 2, 10000); // Staff: Rs 100
});

test.afterAll(async () => {
  for (const id of made) await db.from("sales").update({ cancelled_at: new Date().toISOString(), cancel_reason: "E2E cleanup" }).eq("id", id).is("cancelled_at", null);
  for (const key of switches) await setStaffSwitch(key, null);
  await clearTestRows(db);
});

test("Prem Sir sees the whole business today", async ({ page }) => {
  await logInAsAdmin(page);
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1, name: /^Welcome Back, / })).toBeVisible();
  await expect(main.getByRole("combobox", { name: "Period" })).toContainText("Today");

  const everyone = await soldToday(null);
  await expect(card(page, "Total Sales")).toContainText(moneyCard(everyone.total));
  await expect(card(page, "Total Stock Value")).toContainText("at selling price");
  await expect(card(page, "Shops owe us")).toBeVisible(); // T38: Prem Sir sees shops' money
  await expect(card(page, "Total Profit")).toContainText("on cost");

  const profit = main.getByRole("region", { name: "Top Products by Profit" });
  const row = profit.getByRole("row").filter({ hasText: product });
  await expect(row).toContainText("Rs 120");
  await expect(row).toContainText("66.7%");

  const places = main.getByRole("region", { name: "Branch Performance" });
  await expect(places).toContainText("Company");
  await expect(main.getByRole("region", { name: "Top Selling Products" }).getByRole("link", { name: new RegExp(product) })).toBeVisible();
  await expect(main.getByRole("region", { name: "Sales Overview" })).toBeVisible();
  await expect(main.getByRole("region", { name: "Inventory Alerts" })).toBeVisible();
  await expect(main.getByRole("region", { name: "Expiring Soon" })).toBeVisible();
  await expect(main.getByRole("region", { name: "Recent Sales Transactions" }).getByText(`${product} · 100g × 4`).filter({ visible: true })).toBeVisible();
  await expect(main.getByRole("region", { name: "Needs Your OK" })).toContainText("Write-offs waiting");
  // D1: the category donut, Money to collect (opens the Shops owe report).
  await expect(main.getByRole("region", { name: "Sales by Product Category" })).toBeVisible();
  await expect(main.getByRole("region", { name: "Money to collect" }).getByRole("link", { name: "View All" })).toHaveAttribute("href", "/reports/shops-owe");
  await shot(page, "home-admin");
  if (shots) {
    await page.setViewportSize({ width: 1600, height: 900 });
    await shot(page, "home-wide");
    await page.setViewportSize({ width: 1280, height: 720 });
  }

  // The period picker keeps to the address.
  await page.goto("/?period=week");
  await expect(main.getByRole("combobox", { name: "Period" })).toContainText("This week");

  // Each card opens its page, keeping the period.
  await card(page, "Total Sales").click();
  await expect(page).toHaveURL(/\/sales\?period=week$/);
  await page.goto("/");
  await card(page, "Total Profit").click();
  await expect(page).toHaveURL(/\/sales\?period=today$/);
  await page.goto("/");
  await card(page, "Total Stock Value").click();
  await expect(page).toHaveURL(/\/inventory\/stock$/);
  await page.goto("/");
  await card(page, "Shops owe us").click();
  await expect(page).toHaveURL(/\/branches\?show=owing$/);
});

test("a seller with See own sales sees their own, never cost or profit", async ({ browser }) => {
  for (const key of switches) await setStaffSwitch(key, false);
  await setStaffSwitch("sales.view_own", true);
  const page = await logInAsStaff(browser);
  await page.goto("/");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1, name: /^Welcome Back, / })).toBeVisible();
  await expect(card(page, "Total Sales")).toContainText(moneyCard((await soldToday(staffId)).total));
  await expect(card(page, "Bills")).toBeVisible();
  await expect(card(page, "Total Profit")).toHaveCount(0);
  await expect(card(page, "Total Stock Value")).toHaveCount(0);
  await expect(main.getByRole("region", { name: "Top Products by Profit" })).toHaveCount(0);
  await expect(main.getByRole("region", { name: "Inventory Alerts" })).toHaveCount(0);
  await expect(main.getByRole("region", { name: "Needs Your OK" })).toHaveCount(0);
  await expect(main.getByRole("region", { name: "Money to collect" })).toHaveCount(0); // D1: no shop money for her
  await expect(main.getByRole("region", { name: "Cash with agents" })).toHaveCount(0);
  await expect(main.getByRole("region", { name: "Recent Sales Transactions" }).getByText(`${product} · 100g × 4`)).toHaveCount(0);
  await expect(main.getByRole("region", { name: "Recent Sales Transactions" }).getByText(`${product} · 100g × 2`).filter({ visible: true })).toBeVisible();
  await shot(page, "home-staff");
  await card(page, "Bills").click();
  await expect(page).toHaveURL(/\/sales\/bills$/);
  await page.goto("/");

  // Nothing switched on: a plain note.
  await setStaffSwitch("sales.view_own", false);
  await page.reload();
  await expect(main.getByText("Nothing here yet.", { exact: false })).toBeVisible();
  await page.context().close();
});

test("the dashboard fits a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await logInAsAdmin(page);
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1, name: /^Welcome Back, / })).toBeVisible();
  await expect(card(page, "Total Profit")).toBeVisible();
  const wide = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(wide).toBeLessThanOrEqual(390);
  await shot(page, "home-phone");
});
