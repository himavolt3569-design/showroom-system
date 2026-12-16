import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { clearTestRows } from "./test-rows";

// T12 checks: batches with expiry and warranty, and the Expiry Alerts page.
//   - A batch expiring in 20 days appears under Expiring soon; one that expired
//     yesterday shows as Expired (todo.md T12).
//   - The product's warning days decide "soon": at 10 days, the 20-day batch is OK.
//   - A deleted batch goes to Deleted items and leaves the alerts.
//   - Staff with only "See expiry alerts" see the page (product names, no links);
//     staff without it get the no-access message and no menu link.
// Test rows are named "E2E …" and deleted at the end (remove at T22).

const adminEmail = process.env.E2E_ADMIN_EMAIL ?? "";
const adminPassword = process.env.E2E_ADMIN_PASSWORD ?? "";
const staffEmail = "e2e-staff@pasalpal.test";
const product = "E2E Batch Juice";
const switches = ["expiry.view", "products.view", "products.edit", "stock.move"];

test.skip(({ isMobile }) => isMobile, "Run once, on the laptop.");
test.describe.configure({ mode: "serial" });

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

let productId = "";
// Deleted batches stay in Deleted items, so this run's old batch gets its own name.
const oldBatch = `E2E LOT OLD ${Date.now().toString(36)}`;

/** Nepal's date `days` from today, as YYYY-MM-DD. */
function nepalDay(days: number): string {
  const nepal = new Date(Date.now() + (5 * 60 + 45) * 60_000 + days * 86_400_000);
  return nepal.toISOString().slice(0, 10);
}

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
  const { data: cat } = await db.rpc("pick_or_add_category", { p_name: "E2E Batch Drinks" });
  const { data: made } = await db.from("products").insert({ name: product, category_id: (cat as { id: string }).id }).select("id").single<{ id: string }>();
  productId = made!.id;
  await db.from("product_variants").insert([
    { product_id: productId, size: "250ml", unit: "bottle", sort: 0 },
    { product_id: productId, size: "1L", unit: "bottle", sort: 1 },
  ]);
});

test.afterAll(async () => {
  await clearTestRows(db);
  for (const key of switches) await setStaffSwitch(key, null);
});

test("batches on the product page, and Expired / Expiring soon on Expiry Alerts", async ({ page }) => {
  await logInAsAdmin(page);
  await page.goto(`/inventory/products/${productId}/edit`);
  const card = page.getByRole("region", { name: "Batches" });
  await expect(card.getByText("No batches yet.")).toBeVisible();
  await expect(page.getByLabel("Warn before expiry (days)")).toHaveValue("30");

  // A batch expiring in 20 days, with a warranty.
  await card.getByRole("combobox", { name: "Size" }).click();
  await page.getByRole("option", { name: /^250ml/ }).click();
  await card.getByLabel("Batch number").fill("E2E LOT 20");
  await card.getByLabel("Expiry date").fill(nepalDay(20));
  await expect(card.getByText(/^In BS: /)).toBeVisible();
  await card.getByLabel("Warranty (months)").fill("6");
  await card.getByRole("button", { name: "Add batch" }).click();
  await expect(card.getByRole("status")).toHaveText("Batch added.");
  const soon = card.getByRole("listitem").filter({ hasText: "E2E LOT 20" });
  await expect(soon.getByText("20 days left")).toBeVisible();
  await expect(soon).toContainText("Warranty 6 months");
  await expect(soon).toContainText(/-B1/);

  // The same number on the same size is refused.
  await card.getByRole("combobox", { name: "Size" }).click();
  await page.getByRole("option", { name: /^250ml/ }).click();
  await card.getByLabel("Batch number").fill("e2e lot 20");
  await card.getByRole("button", { name: "Add batch" }).click();
  await expect(card.getByRole("alert")).toHaveText("This size already has a batch with this number.");

  // One that expired yesterday.
  await card.getByRole("combobox", { name: "Size" }).click();
  await page.getByRole("option", { name: /^1L/ }).click();
  await card.getByLabel("Batch number").fill(oldBatch);
  await card.getByLabel("Expiry date").fill(nepalDay(-1));
  await card.getByRole("button", { name: "Add batch" }).click();
  await expect(card.getByRole("listitem").filter({ hasText: oldBatch }).getByText("Expired yesterday")).toBeVisible();

  // Expiry Alerts: both show, the expired one first.
  await page.goto("/inventory/expiry");
  const main = page.getByRole("main");
  const table = main.getByRole("table");
  const rows = table.getByRole("row").filter({ hasText: product });
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText(oldBatch);
  await expect(rows.first()).toContainText("Expired yesterday");
  await expect(rows.nth(1)).toContainText("20 days left");

  // The Expired card filters to expired batches only.
  await main.getByRole("link", { name: /^Expired/ }).click();
  await expect(page).toHaveURL(/show=expired/);
  await expect(main.getByRole("heading", { name: "Expired batches" })).toBeVisible();
  await expect(table.getByRole("row").filter({ hasText: oldBatch })).toHaveCount(1);
  await expect(table.getByRole("row").filter({ hasText: "E2E LOT 20" })).toHaveCount(0);

  // With 10 warning days, the 20-day batch is no longer "soon".
  await page.goto(`/inventory/products/${productId}/edit`);
  await page.locator("summary").filter({ hasText: "More: brand" }).click();
  await page.getByLabel("Warn before expiry (days)").fill("10");
  await page.getByRole("button", { name: "Save product" }).click();
  await expect(page.getByRole("main").getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  await page.goto("/inventory/expiry");
  await expect(table.getByRole("row").filter({ hasText: "E2E LOT 20" })).toHaveCount(0);
  await main.getByRole("link", { name: /^Batches with Expiry/ }).click();
  await expect(table.getByRole("row").filter({ hasText: "E2E LOT 20" })).toContainText("20 days left");

  // Deleting a batch moves it to Deleted items and off the alerts.
  await page.goto(`/inventory/products/${productId}`);
  await card.getByRole("button", { name: `Delete batch ${oldBatch}` }).click();
  await page.getByRole("dialog", { name: "Delete this batch?" }).getByRole("button", { name: "Delete" }).click();
  await expect(card.getByRole("status")).toHaveText("Batch moved to Deleted items.");
  await expect(card.getByRole("listitem").filter({ hasText: oldBatch })).toHaveCount(0);
  await page.goto("/inventory/expiry");
  await expect(table.getByRole("row").filter({ hasText: oldBatch })).toHaveCount(0);
  await page.goto("/settings/records?tab=deleted");
  await expect(page.getByRole("main").getByText(`${product} › 1L · ${oldBatch}`)).toBeVisible();
});

test("staff: only 'See expiry alerts' opens the page; batches need 'Move stock' or 'Add and edit products'", async ({ browser }) => {
  for (const key of switches) await setStaffSwitch(key, false);

  let page = await logInAsStaff(browser);
  await page.goto("/inventory/expiry");
  await expect(page.getByRole("main").getByText("You aren't allowed to see expiry alerts. Ask Super Admin.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Expiry Alerts" })).toHaveCount(0);
  await page.context().close();

  // Only "See expiry alerts": the list, with names but no product links.
  await setStaffSwitch("expiry.view", true);
  page = await logInAsStaff(browser);
  await page.goto("/inventory/expiry?show=all");
  const row = page.getByRole("main").getByRole("table").getByRole("row").filter({ hasText: "E2E LOT 20" });
  await expect(row).toContainText(product);
  await expect(row.getByRole("link")).toHaveCount(0);
  await page.context().close();

  // "See products" + "Move stock" (a storekeeper): the read-only product page, with the batch form.
  await setStaffSwitch("products.view", true);
  await setStaffSwitch("stock.move", true);
  page = await logInAsStaff(browser);
  await page.goto(`/inventory/products/${productId}`);
  await expect(page.getByRole("button", { name: "Save product" })).toHaveCount(0);
  const card = page.getByRole("region", { name: "Batches" });
  await card.getByRole("combobox", { name: "Size" }).click();
  await page.getByRole("option", { name: /^1L/ }).click();
  await card.getByLabel("Batch number").fill("E2E LOT STORE");
  await card.getByRole("button", { name: "Add batch" }).click();
  await expect(card.getByRole("status")).toHaveText("Batch added.");
  await page.context().close();

  // "See products" alone: batches are shown, the form isn't.
  await setStaffSwitch("stock.move", false);
  page = await logInAsStaff(browser);
  await page.goto(`/inventory/products/${productId}`);
  const readOnly = page.getByRole("region", { name: "Batches" });
  await expect(readOnly.getByText("E2E LOT STORE")).toBeVisible();
  await expect(readOnly.getByRole("button", { name: "Add batch" })).toHaveCount(0);
  await page.context().close();
});
