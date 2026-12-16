import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { dayText, todayInNepal } from "../src/lib/expiry";
import { moneyCard } from "../src/lib/format";
import { periodStart } from "../src/lib/receipt-rules";
import { clearTestRows } from "./test-rows";

// T24 checks: the Sales Dashboard at /sales (the bills moved to /sales/bills).
//   - Prem Sir sees everyone's sales: the cards add up the bills, cancelled
//     sales are left out (and counted), Top Selling Products, Sales by Person
//     (a bar opens that person), Payment Methods, Recent Sales with item
//     names, and the Profit card.
//   - A staff login with "See own sales" sees only their own sales: no
//     salesperson picker, no profit (Average Bill instead), Sales by Place;
//     ?person= of someone else is ignored.
//   - Without it, /sales sends a seller to their bills.
//   - It fits a phone.
// Sales are written straight into the tables (no stock moves) and cancelled
// at the end, so they drop out of the live totals; sales can't be deleted.

const adminEmail = process.env.E2E_ADMIN_EMAIL ?? "";
const adminPassword = process.env.E2E_ADMIN_PASSWORD ?? "";
const staffEmail = "e2e-staff@pasalpal.test";
const run = Date.now().toString(36).toUpperCase();
const product = `E2E Dash Soap ${run}`;
const switches = ["sales.create", "sales.view_own", "sales.view_all", "sales.cancel"];

test.skip(({ isMobile }) => isMobile, "Run once, on the laptop.");
test.describe.configure({ mode: "serial" });

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

let companyId = "";
let sizeId = "";
let staffId = "";
let adminId = "";
let staffName = "";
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

/** A sale straight into the tables, sold now by `by`. */
async function rawSale(by: string, qty: number, payments: Record<string, number>, cancelled = false) {
  const total = Object.values(payments).reduce((a, b) => a + b, 0);
  const { data, error } = await db.from("sales").insert({
    location_id: companyId, subtotal_paisa: total, discount_paisa: 0, total_paisa: total, sold_by: by,
    customer_name: "E2E Dashboard customer",
  }).select("id").single<{ id: string }>();
  if (error) throw new Error(error.message);
  made.push(data!.id);
  const { error: iError } = await db.from("sale_items").insert({ sale_id: data!.id, variant_id: sizeId, qty, price_paisa: Math.round(total / qty), line_paisa: total });
  if (iError) throw new Error(iError.message);
  const { error: pError } = await db.from("sale_payments").insert(Object.entries(payments).map(([method, amount]) => ({ sale_id: data!.id, method, amount_paisa: amount })));
  if (pError) throw new Error(pError.message);
  if (cancelled) await db.from("sales").update({ cancelled_at: new Date().toISOString(), cancel_reason: "E2E cancelled" }).eq("id", data!.id);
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
// A card is a div, or a link (<a>) when it opens a list (T42: Total Sales and Bills open Bills).
const card = (page: Page, label: string) =>
  page.getByRole("main").locator("div.grid").first().locator(":scope > div, :scope > a").filter({ has: page.getByText(label, { exact: true }) });

test.beforeAll(async () => {
  await clearTestRows(db);
  const { data: places } = await db.from("locations").select("id, kind").is("deleted_at", null);
  companyId = ((places ?? []) as { id: string; kind: string }[]).find((p) => p.kind === "warehouse")!.id;
  const { data: people } = await db.from("profiles").select("id, email, full_name").in("email", [staffEmail, adminEmail]);
  const list = (people ?? []) as { id: string; email: string; full_name: string }[];
  staffId = list.find((p) => p.email === staffEmail)!.id;
  staffName = list.find((p) => p.email === staffEmail)!.full_name;
  adminId = list.find((p) => p.email === adminEmail)!.id;

  const { data: cat } = await db.rpc("pick_or_add_category", { p_name: "E2E Dash Shelf" });
  const { data: prod, error } = await db.from("products").insert({ name: product, category_id: (cat as { id: string }).id }).select("id").single<{ id: string }>();
  if (error) throw new Error(error.message);
  const { data: variant, error: vError } = await db.from("product_variants")
    .insert({ product_id: prod!.id, size: "100g", unit: "piece", mrp_paisa: 6000, price_paisa: 5000 }).select("id").single<{ id: string }>();
  if (vError) throw new Error(vError.message);
  sizeId = variant!.id;

  // Staff: Rs 150 cash + Rs 100 eSewa; a cancelled Rs 999. Admin: Rs 200 Khalti.
  await rawSale(staffId, 3, { cash: 15000 });
  await rawSale(staffId, 2, { esewa: 10000 });
  await rawSale(staffId, 20, { cash: 99900 }, true);
  await rawSale(adminId, 4, { khalti: 20000 });
});

test.afterAll(async () => {
  // Sales are final: cancel ours so they leave the live totals.
  for (const id of made) await db.from("sales").update({ cancelled_at: new Date().toISOString(), cancel_reason: "E2E cleanup" }).eq("id", id).is("cancelled_at", null);
  for (const key of switches) await setStaffSwitch(key, null);
  await clearTestRows(db);
});

test("Prem Sir sees everyone's sales, side by side", async ({ page }) => {
  await logInAsAdmin(page);
  await page.goto("/sales?period=today");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1, name: "Sales Dashboard" })).toBeVisible();

  const everyone = await soldToday(null);
  await expect(card(page, "Total Sales")).toContainText(moneyCard(everyone.total));
  await expect(main.getByRole("link", { name: /^Shops owe us/ })).toBeVisible(); // T38: in the Bills card's place (a link)
  await expect(card(page, "Profit")).toBeVisible();
  await expect(main.getByText(/cancelled, left out of the totals/)).toBeVisible();

  const top = main.getByRole("region", { name: "Top Selling Products" });
  await expect(top.getByRole("link", { name: `${product} · 100g` })).toBeVisible();
  const recent = main.getByRole("region", { name: "Recent Sales Transactions" });
  await expect(recent.getByText(`${product} · 100g × 4`).filter({ visible: true })).toBeVisible();
  await expect(main.getByRole("region", { name: "Payment Methods" })).toContainText("eSewa");
  await expect(main.getByRole("region", { name: "Sales by Person" })).toBeVisible();
  await shot(page, "dashboard-admin");
  if (shots) {
    // The mockup's own width.
    await page.setViewportSize({ width: 1600, height: 900 });
    await shot(page, "dashboard-wide");
    await page.setViewportSize({ width: 1280, height: 720 });
  }

  // A bar opens that person.
  await main.getByRole("region", { name: "Sales by Person" }).getByRole("link", { name: `Open ${staffName}'s sales` }).click();
  await expect(page).toHaveURL(new RegExp(`person=${staffId}`));
  await expect(main.getByText(`Sales by ${staffName}.`)).toBeVisible();
  const own = await soldToday(staffId);
  expect(own).toEqual({ total: 25000, bills: 2 });
  await expect(card(page, "Total Sales")).toContainText(moneyCard(own.total));
  await expect(card(page, "Received")).toContainText(moneyCard(25000)); // T38: in place of Items Sold
  await expect(main.getByRole("region", { name: "Sales by Place" })).toBeVisible();
  const pay = main.getByRole("region", { name: "Payment Methods" });
  await expect(pay.getByRole("listitem").filter({ hasText: "Cash" })).toContainText("Rs 150");
  await expect(pay.getByRole("listitem").filter({ hasText: "eSewa" })).toContainText("Rs 100");
  await expect(pay.getByRole("listitem").filter({ hasText: "Khalti" })).toContainText("Rs 0");

  // View All opens this person's bills.
  await main.getByRole("region", { name: "Recent Sales Transactions" }).getByRole("link", { name: "View All" }).click();
  await expect(page).toHaveURL(new RegExp(`/sales/bills\\?person=${staffId}$`)); // "today" is the bill list's own default
  await expect(main.getByRole("heading", { level: 1, name: "Sales" })).toBeVisible();
  await expect(main.getByRole("row").filter({ hasText: `${product} · 100g × 3` })).toHaveCount(1);
  await expect(main.getByRole("row").filter({ hasText: `${product} · 100g × 4` })).toHaveCount(0);
});

test("a seller with See own sales sees only their own", async ({ browser }) => {
  await setStaffSwitch("sales.create", true);
  await setStaffSwitch("sales.view_own", true);
  await setStaffSwitch("sales.view_all", false);
  await setStaffSwitch("sales.cancel", false);
  const page = await logInAsStaff(browser);
  // Someone else's id in the address is ignored.
  await page.goto(`/sales?period=today&person=${adminId}`);
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1, name: "Sales Dashboard" })).toBeVisible();
  await expect(main.getByText("Your own sales", { exact: false })).toBeVisible();
  await expect(card(page, "Total Sales")).toContainText(moneyCard(25000));
  await expect(card(page, "Average Bill")).toContainText(moneyCard(12500));
  await expect(card(page, "Profit")).toHaveCount(0);
  await expect(main.getByRole("combobox", { name: "Salesperson" })).toHaveCount(0);
  await expect(main.getByRole("region", { name: "Sales by Place" })).toBeVisible();
  await expect(main.getByRole("region", { name: "Recent Sales Transactions" }).getByText(`${product} · 100g × 4`)).toHaveCount(0);
  await expect(main.getByRole("region", { name: "Recent Sales Transactions" }).getByText(`${product} · 100g × 3`).filter({ visible: true })).toBeVisible();
  await shot(page, "dashboard-staff");

  // Switched off: the seller still has their bills.
  await setStaffSwitch("sales.view_own", false);
  await page.goto("/sales");
  await expect(page).toHaveURL(/\/sales\/bills$/);
  await page.context().close();
});

test("the dashboard fits a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await logInAsAdmin(page);
  await page.goto("/sales?period=today");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1, name: "Sales Dashboard" })).toBeVisible();
  // Phones get a list of recent sales instead of the table.
  await expect(main.getByRole("region", { name: "Recent Sales Transactions" }).getByRole("table")).toBeHidden();
  await expect(main.getByRole("region", { name: "Recent Sales Transactions" }).getByRole("link").filter({ hasText: `${product} · 100g × 4` })).toBeVisible();
  const wide = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(wide).toBeLessThanOrEqual(390);
  await shot(page, "dashboard-phone");
});
