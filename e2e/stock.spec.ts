import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { clearTestRows } from "./test-rows";

// T13 checks: the warehouse stock ledger.
//   - Stock in and out from the Stock page; on hand is the sum, and the row's
//     state follows it (Out of stock → In stock → Low stock).
//   - Stock out more than is on hand is refused; "Other" needs a note.
//   - A size with dated batches needs a batch on stock in; a new batch can be
//     added with the stock.
//   - The Products page shows the stock, the alert and the movements.
//   - A product with stock can't be deleted.
//   - Staff with only "See stock" read the page but get no form; staff without
//     it get the no-access message and no menu link.
// Test rows are named "E2E …" and deleted at the end (remove at T22).

const adminEmail = process.env.E2E_ADMIN_EMAIL ?? "";
const adminPassword = process.env.E2E_ADMIN_PASSWORD ?? "";
const staffEmail = "e2e-staff@pasalpal.test";
const product = "E2E Stock Soap";
const small = `${product} · 100g`;
const pack = `${product} · Family pack`;
const switches = ["stock.view", "stock.move", "products.view", "products.edit"];

test.skip(({ isMobile }) => isMobile, "Run once, on the laptop.");
test.describe.configure({ mode: "serial" });

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

let productId = "";
const newBatch = `E2E SOAP ${Date.now().toString(36)}`;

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
  const { data: cat } = await db.rpc("pick_or_add_category", { p_name: "E2E Stock Shelf" });
  const { data: made } = await db.from("products").insert({ name: product, category_id: (cat as { id: string }).id }).select("id").single<{ id: string }>();
  productId = made!.id;
  const { data: sizes } = await db.from("product_variants").insert([
    { product_id: productId, size: "100g", unit: "piece", sort: 0 },
    { product_id: productId, size: "Family pack", unit: "packet", sort: 1 },
  ]).select("id, size");
  const packId = (sizes as { id: string; size: string }[]).find((s) => s.size === "Family pack")!.id;
  // A dated batch: stock in for this size must name a batch.
  await db.from("product_batches").insert({ variant_id: packId, batch_no: "E2E OLD LOT", expires_on: "2030-01-31" });
});

test.afterAll(async () => {
  await clearTestRows(db);
  for (const key of switches) await setStaffSwitch(key, null);
});

test("stock in and out on the Stock page, never below zero, shown on Products", async ({ page }) => {
  await logInAsAdmin(page);
  await page.goto("/inventory/stock");
  const main = page.getByRole("main");
  const form = main.getByRole("region", { name: "Stock in and out" });
  const list = main.getByRole("region", { name: "Stock on hand" });
  const row = (name: string) => list.getByRole("row").filter({ hasText: product }).filter({ hasText: name });

  await expect(main.getByRole("heading", { name: "Stock", exact: true })).toBeVisible();
  await expect(main.getByText(/^Company: /)).toBeVisible();
  await expect(row("100g")).toContainText("0 pieces");
  await expect(row("100g")).toContainText("Out of stock");

  // Stock in 24 from the row's button.
  await list.getByRole("button", { name: `Stock in for ${small}` }).click();
  await expect(form.getByRole("combobox", { name: "Product and size" })).toContainText(small);
  await form.getByLabel("Quantity (pieces)").fill("24");
  await form.getByRole("button", { name: "Add to stock" }).click();
  await expect(form.getByRole("status")).toHaveText(`24 pieces of ${small} added to stock.`);
  await expect(row("100g")).toContainText("24 pieces");
  await expect(row("100g")).toContainText("In stock");

  // Stock out: more than on hand is refused.
  await list.getByRole("button", { name: `Stock out for ${small}` }).click();
  await expect(form.getByRole("tab", { name: "Stock out" })).toHaveAttribute("aria-selected", "true");
  await expect(form.getByRole("combobox", { name: "Take from" })).toContainText("No batch · 24 pieces on hand");
  await form.getByLabel("Quantity (pieces)").fill("30");
  await form.getByRole("combobox", { name: "Why is it going out?" }).click();
  await page.getByRole("option", { name: "Other (write a note)" }).click();
  await form.getByRole("button", { name: "Take out of stock" }).click();
  await expect(form.getByRole("alert")).toHaveText("Write a note for Other. Not that many on hand.");

  // 20 given out leaves 4: low (the level is 10). "Sent to showroom" is a
  // transfer since T23, and "Sold" is left to the counter.
  await form.getByLabel("Quantity (pieces)").fill("20");
  await form.getByRole("combobox", { name: "Why is it going out?" }).click();
  await expect(page.getByRole("option", { name: "Sent to showroom" })).toHaveCount(0);
  await expect(page.getByRole("option", { name: /^Sold/ })).toHaveCount(0);
  await page.getByRole("option", { name: "Other (write a note)" }).click();
  await form.getByRole("textbox", { name: /^Note/ }).fill("E2E given out");
  await form.getByRole("button", { name: "Take out of stock" }).click();
  await expect(form.getByRole("status")).toHaveText(`20 pieces of ${small} taken out of stock.`);
  await expect(row("100g")).toContainText("4 pieces");
  await expect(row("100g")).toContainText("Low stock");

  // The Low Stock card shows it.
  await main.getByRole("link", { name: /^Low Stock/ }).click();
  await expect(page).toHaveURL(/show=low/);
  await expect(main.getByRole("heading", { name: "Low on stock" })).toBeVisible();
  const lowList = main.getByRole("region", { name: "Low on stock" }).getByRole("row").filter({ hasText: product });
  await expect(lowList.filter({ hasText: "100g" })).toHaveCount(1);
  await expect(lowList.filter({ hasText: "Family pack" })).toHaveCount(0);
  await page.goto("/inventory/stock");

  // A size with a dated batch needs a batch; a new one can come with the stock.
  await list.getByRole("button", { name: `Stock in for ${pack}` }).click();
  await form.getByLabel("Quantity (packets)").fill("6");
  await form.getByRole("button", { name: "Add to stock" }).click();
  await expect(form.getByRole("alert")).toHaveText("This size has batches with an expiry date: pick one or add a new one.");
  await form.getByRole("combobox", { name: "Batch" }).click();
  await page.getByRole("option", { name: "New batch…" }).click();
  await form.getByLabel("New batch number").fill(newBatch);
  await form.getByLabel("Expiry date").fill("2031-03-31");
  await form.getByRole("button", { name: "Add to stock" }).click();
  await expect(form.getByRole("status")).toHaveText(`6 packets of ${pack} added to stock.`);
  await expect(row("Family pack")).toContainText(`${newBatch} · 6`);

  // Every line is listed, newest first.
  const moves = main.getByRole("region", { name: "Recent Stock Movements" }).getByRole("row").filter({ hasText: product });
  await expect(moves.first()).toContainText("+6 packets");
  await expect(moves.nth(1)).toContainText("Stock out · Other");
  await expect(moves.nth(1)).toContainText("−20 pieces");
  await expect(moves.nth(2)).toContainText("+24 pieces");

  // Products: the card shows all its stock; the alert names the low size.
  await page.goto("/inventory/products");
  await expect(main.getByRole("listitem").filter({ hasText: product }).getByText("Stock: 10")).toBeVisible();
  // The Stock Alerts box on Products shows only 4 lines, out-of-stock first, so other products can
  // crowd this one out. The uncapped "Low on stock" list is the check.
  await page.goto("/inventory/stock?show=low");
  const lowNow = main.getByRole("region", { name: "Low on stock" }).getByRole("row").filter({ hasText: product }).filter({ hasText: "100g" });
  await expect(lowNow).toContainText("4 pieces");
  await page.goto("/inventory/products");
  await expect(main.getByRole("region", { name: "Recent Stock Movements" }).getByRole("row").filter({ hasText: product }).first()).toContainText("+6 packets");

  // A product with stock can't be deleted.
  await page.goto(`/inventory/products/${productId}/edit`);
  await page.getByRole("button", { name: "Delete product" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(main.getByText("It still has stock. Take all its stock out first.")).toBeVisible();
});

test("staff: See stock reads without the form; without it, no access", async ({ browser }) => {
  await setStaffSwitch("stock.view", true);
  await setStaffSwitch("stock.move", false);
  await setStaffSwitch("products.view", false);
  await setStaffSwitch("products.edit", false);
  const page = await logInAsStaff(browser);
  await page.goto("/inventory/stock");
  const main = page.getByRole("main");
  await expect(main.getByRole("region", { name: "Stock on hand" }).getByRole("row").filter({ hasText: "100g" }).filter({ hasText: product })).toContainText("4 pieces");
  await expect(main.getByRole("region", { name: "Stock in and out" })).toHaveCount(0);
  await expect(main.getByRole("button", { name: `Stock in for ${small}` })).toHaveCount(0);
  // Without "See products", names aren't links. (Exact: "Print labels for …" links are there with "Print barcodes", T16.)
  await expect(main.getByRole("link", { name: product, exact: true })).toHaveCount(0);

  await setStaffSwitch("stock.view", false);
  await page.reload();
  await expect(main.getByText("You can't see stock.", { exact: false })).toBeVisible();
  await expect(page.getByRole("navigation").getByRole("link", { name: "Stock", exact: true })).toHaveCount(0);
  await page.context().close();
});
