import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { clearTestRows } from "./test-rows";

// Selling to shops (Phase 2, step A). T34: setting prices and credit.
//   - Prem Sir gives a shop its own 28% and credit of Rs 20,000 for 30 days;
//     the card shows them after a reload. Credit on with an empty limit is
//     refused and keeps what was typed.
//   - A size's price for shops is saved; one above MRP is refused.
//   - Someone with only "Collect cash" (an accountant) opens an external shop
//     from Branches but can't change it: no Add, Edit, papers or Change.
// Shops are never deleted and names never freed: each run has its own names,
// and clearTestRows() switches them off.

const adminEmail = process.env.E2E_ADMIN_EMAIL ?? "";
const adminPassword = process.env.E2E_ADMIN_PASSWORD ?? "";
const staffEmail = "e2e-staff@pasalpal.test";

test.describe.configure({ mode: "serial" });

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const run = Date.now().toString(36);
const shopName = `E2E Sharma Kirana ${run}`;
const product = `E2E Harpic ${run}`;
const switches = ["cash.collect", "shops.manage", "prices.edit", "shops.credit", "sales.cancel", "sales.view_all", "shops.sell"];
let shopId = "";
let productId = "";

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

test.beforeAll(async () => {
  await clearTestRows(db);
  const { data: shop, error } = await db.from("shops")
    .insert({ kind: "external", name: shopName, contact_name: "Ram Sharma", phone: "9800000000" }).select("id").single<{ id: string }>();
  if (error) throw new Error(`Couldn't add the test shop: ${error.message}`);
  shopId = shop!.id;
  const { data: cat } = await db.rpc("pick_or_add_category", { p_name: "E2E Shop Shelf" });
  const { data: made } = await db.from("products").insert({ name: product, category_id: (cat as { id: string }).id }).select("id").single<{ id: string }>();
  productId = made!.id;
  await db.from("product_variants").insert({ product_id: productId, size: "500ml", unit: "bottle", sort: 0, mrp_paisa: 20000, price_paisa: 20000 });
});

test.afterAll(async () => {
  await clearTestRows(db);
  for (const key of switches) await setStaffSwitch(key, null);
});

test("Prem Sir sets a shop's price and credit", async ({ page }) => {
  await logInAsAdmin(page);
  await page.goto(`/branches/${shopId}`);
  const card = page.locator("section").filter({ has: page.getByRole("heading", { name: "Price and credit", level: 2 }) });
  await expect(card.getByText("The normal price: 25% off MRP, as every other shop")).toBeVisible();
  await expect(card.getByText("Off", { exact: true })).toBeVisible();

  await card.getByRole("button", { name: "Change" }).click();
  const dialog = page.getByRole("dialog", { name: "Price and credit" });
  await dialog.getByRole("radio", { name: /Its own percentage/ }).check();
  await dialog.getByRole("textbox", { name: "% off MRP" }).fill("28");

  // Credit on: the days start at 30, the limit empty. Saving that is refused, and nothing typed is lost.
  await dialog.getByRole("switch", { name: "Credit (baki)" }).click();
  await expect(dialog.getByLabel("Days to pay")).toHaveValue("30");
  await expect(dialog.getByLabel("Limit (Rs)")).toHaveValue("");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByText("Type a limit in rupees, and 1 to 365 days to pay.")).toBeVisible();
  await expect(dialog.getByRole("textbox", { name: "% off MRP" })).toHaveValue("28");
  await expect(dialog.getByRole("switch", { name: "Credit (baki)" })).toHaveAttribute("aria-checked", "true");

  await dialog.getByLabel("Limit (Rs)").fill("20,000");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();

  await page.reload();
  await expect(card.getByText("Its own: 28% off MRP")).toBeVisible();
  await expect(card.getByText("Up to Rs 20,000, 30 days to pay")).toBeVisible();
  const { data: saved } = await db.from("shops").select("price_pct, credit_on, credit_limit_paisa, credit_days").eq("id", shopId).single();
  expect(saved).toEqual({ price_pct: 28, credit_on: true, credit_limit_paisa: 2000000, credit_days: 30 });
});

test("a price for shops on a product", async ({ page }) => {
  await logInAsAdmin(page);
  await page.goto(`/inventory/products/${productId}`);
  const size = page.locator("form ol > li").first();
  await size.locator("summary").filter({ hasText: "More:" }).first().click();
  const box = size.getByLabel("Price for shops (optional)");
  await expect(size.getByText("Empty: 25% off MRP, Rs 150. Every shop pays this price.")).toBeVisible();

  // Above MRP: refused, and the fold stays open on the problem.
  await box.fill("201");
  await page.getByRole("button", { name: "Save product" }).click();
  await expect(size.getByText("The price for shops can't be above the MRP.")).toBeVisible();
  await expect(box).toHaveValue("201");

  await box.fill("155");
  await page.getByRole("button", { name: "Save product" }).click();
  await expect(page.getByRole("main").getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  const { data } = await db.from("product_variants").select("shop_price_paisa").eq("product_id", productId).is("deleted_at", null).single();
  expect(data).toEqual({ shop_price_paisa: 15500 });

  await page.reload();
  await size.locator("summary").filter({ hasText: "More:" }).first().click();
  await expect(size.getByLabel("Price for shops (optional)")).toHaveValue("155");
});

test("an accountant opens a shop but can't change it", async ({ browser }) => {
  for (const key of switches) await setStaffSwitch(key, key === "cash.collect");
  const page = await logInAsStaff(browser);

  // Branches is in the menu, with external shops only and no Add.
  await page.goto("/branches");
  await expect(page.getByRole("heading", { level: 1, name: "Branches" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Add Branch" })).toHaveCount(0);
  await page.getByRole("main").getByRole("link", { name: shopName }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: shopName })).toBeVisible();

  const card = page.locator("section").filter({ has: page.getByRole("heading", { name: "Price and credit", level: 2 }) });
  await expect(card.getByText("Its own: 28% off MRP")).toBeVisible();
  await expect(card.getByRole("button", { name: "Change" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Edit" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Documents" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Switch off" })).toHaveCount(0);

  // The edit page is closed to them too.
  await page.goto(`/branches/${shopId}/edit`);
  await expect(page.getByText("You can't see branches.", { exact: false })).toBeVisible();
  await expect(page.getByLabel("Name", { exact: true })).toHaveCount(0);
  await page.context().close();
});
