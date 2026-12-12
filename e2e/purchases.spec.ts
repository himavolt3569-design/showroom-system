import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { clearTestRows } from "./test-rows";

// T15 checks: suppliers and purchase bills, behind a company switch.
//   - Switched off: no Purchase or Suppliers in the menu, and the pages say so,
//     even for Prem Sir. He switches it on in Settings → General.
//   - A supplier needs only a name; a bad PAN is refused.
//   - A bill with two items (one with a new batch), a discount and 13% VAT:
//     the totals, the stock lines ("Purchase · PB…"), and Prem Sir's "Use as
//     my cost".
//   - What is owed: bill − payment. Cancelling the bill takes its stock back
//     out; cancelling the payment settles it; then the supplier can be deleted.
//   - Staff need "Manage purchases"; with it they see bills, never Prem Sir's cost.
//   - Switched off again, it all hides.
// Test rows are named "E2E …" and deleted at the end (remove at T22). The
// switch is put back as it was.

const adminEmail = process.env.E2E_ADMIN_EMAIL ?? "";
const adminPassword = process.env.E2E_ADMIN_PASSWORD ?? "";
const staffEmail = "e2e-staff@pasalpal.test";
const run = Date.now().toString(36);
const product = "E2E Purchase Oil";
const supplier = `E2E Supplier ${run}`;
const billNo = `E2E-${run}`;
const newBatch = `E2E OIL ${run}`;

test.skip(({ isMobile }) => isMobile, "Run once, on the laptop.");
test.describe.configure({ mode: "serial" });

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

let wasOn = false;
let litre = "";
let fiveLitre = "";
let billCode = "";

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

const setSwitch = (on: boolean) => db.from("company_settings").update({ suppliers_on: on }).eq("id", true);

async function onHand(variantId: string): Promise<number> {
  const { data } = await db.from("stock_on_hand").select("qty").eq("variant_id", variantId);
  return (data ?? []).reduce((sum: number, r: { qty: number }) => sum + Number(r.qty), 0);
}

const menuLink = (page: Page, name: string) => page.getByRole("navigation").getByRole("link", { name, exact: true });

async function pick(page: Page, box: ReturnType<Page["getByRole"]>, option: string | RegExp) {
  await box.click();
  await page.getByRole("option", { name: option }).click();
}

test.beforeAll(async () => {
  const { data: settings } = await db.from("company_settings").select("suppliers_on").single<{ suppliers_on: boolean }>();
  wasOn = Boolean(settings?.suppliers_on);
  await setSwitch(false);
  await clearTestRows(db);
  const { data: cat } = await db.rpc("pick_or_add_category", { p_name: "E2E Purchase Shelf" });
  const { data: made } = await db.from("products").insert({ name: product, category_id: (cat as { id: string }).id }).select("id").single<{ id: string }>();
  const { data: sizes } = await db.from("product_variants").insert([
    { product_id: made!.id, size: "1L", unit: "bottle", sort: 0 },
    { product_id: made!.id, size: "5L", unit: "bottle", sort: 1 },
  ]).select("id, size");
  litre = (sizes as { id: string; size: string }[]).find((s) => s.size === "1L")!.id;
  fiveLitre = (sizes as { id: string; size: string }[]).find((s) => s.size === "5L")!.id;
  // A dated batch: a bill item for 5L must name a batch.
  await db.from("product_batches").insert({ variant_id: fiveLitre, batch_no: "E2E OLD OIL", expires_on: "2030-01-31" });
});

test.afterAll(async () => {
  await clearTestRows(db);
  await setStaffSwitch("purchase.manage", null);
  await setSwitch(wasOn);
});

test("switched off, nothing shows; Prem Sir switches it on in Settings", async ({ page }) => {
  await logInAsAdmin(page);
  const main = page.getByRole("main");
  await expect(menuLink(page, "Dashboard").first()).toBeVisible();
  // Gated links stream in after the page; wait for it to finish before checking they're absent.
  await page.waitForLoadState("networkidle");
  await expect(menuLink(page, "Purchase")).toHaveCount(0);
  await expect(menuLink(page, "Suppliers")).toHaveCount(0);

  await page.goto("/purchase");
  await expect(main.getByText("Suppliers and purchase bills are switched off.").filter({ visible: true })).toBeVisible();
  await expect(main.getByRole("link", { name: "New Purchase Bill" })).toHaveCount(0);
  await main.getByRole("link", { name: "Open Settings" }).click();

  await expect(page).toHaveURL("/settings");
  const toggle = main.getByRole("switch", { name: "Suppliers and purchase bills" });
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await expect(menuLink(page, "Purchase").first()).toBeVisible();
  await expect(menuLink(page, "Suppliers").first()).toBeVisible();
});

test("supplier, bill with VAT and a new batch, payment, cancel, delete", async ({ page }) => {
  await logInAsAdmin(page);
  const main = page.getByRole("main");

  // A supplier: only the name is needed; a PAN is 9 digits.
  await page.goto("/suppliers/new");
  await main.getByLabel("Name").fill(supplier);
  await main.getByLabel("PAN / VAT number").fill("12345");
  await main.getByRole("button", { name: "Add Supplier" }).click();
  await expect(main.getByRole("alert")).toHaveText("A PAN or VAT number is 9 digits.");
  await main.getByLabel("PAN / VAT number").fill("301234567");
  await main.getByRole("button", { name: "Add Supplier" }).click();
  await expect(main.getByRole("heading", { name: supplier, level: 1 })).toBeVisible();
  const supplierUrl = page.url();

  // A bill from the supplier's page: the supplier is already picked.
  await main.getByRole("link", { name: "New Purchase Bill" }).click();
  await expect(main.getByRole("combobox", { name: "Supplier" })).toHaveValue(supplier);
  await main.getByLabel("Supplier's bill number").fill(billNo);

  const first = main.getByRole("listitem", { name: "Item 1" });
  await pick(page, first.getByRole("combobox", { name: "Product and size" }), new RegExp(`^${product} · 1L`));
  await first.getByLabel("Quantity (bottles)").fill("24");
  await first.getByLabel("Cost of one (Rs)").fill("50");
  await expect(first.getByText("Your cost: Not set").filter({ visible: true })).toBeVisible();
  await expect(first.locator("output")).toHaveText("Rs 1,200");

  await main.getByRole("button", { name: "Add another item" }).click();
  const second = main.getByRole("listitem", { name: "Item 2" });
  await pick(page, second.getByRole("combobox", { name: "Product and size" }), new RegExp(`^${product} · 5L`));
  await second.getByLabel("Quantity (bottles)").fill("10");
  await second.getByLabel("Cost of one (Rs)").fill("125.50");

  // 5L has a dated batch, so it needs one.
  await main.getByRole("button", { name: "Save Bill" }).click();
  await expect(main.getByRole("alert")).toHaveText("Check the items marked in red.");
  await expect(second.getByText("Pick a batch or add a new one.").filter({ visible: true })).toBeVisible();
  await pick(page, second.getByRole("combobox", { name: "Batch" }), "New batch…");
  await second.getByLabel("New batch number").fill(newBatch);
  await second.getByLabel("Expiry date").fill("2030-12-31");

  // Rs 1,200 + Rs 1,255 − Rs 55 = Rs 2,400; VAT 13% = Rs 312; total Rs 2,712.
  await main.getByLabel("Discount (Rs)").fill("55");
  await main.getByLabel("Add 13% VAT").check();
  const totals = main.getByRole("definition").filter({ hasText: "Rs 2,712" });
  await expect(totals).toHaveCount(1);
  await expect(main.getByText("Rs 312", { exact: true }).filter({ visible: true })).toBeVisible();

  await main.getByRole("button", { name: "Save Bill" }).click();
  const title = main.getByRole("heading", { level: 1, name: /^Bill PB\d{4}$/ });
  // Saving opens the new bill's page; the dev server can take a while to draw it.
  await expect(title).toBeVisible({ timeout: 15_000 });
  billCode = (await title.textContent())!.replace("Bill ", "");
  await expect(main.getByText("In stock", { exact: true }).filter({ visible: true })).toBeVisible();
  await expect(main.getByText("Rs 2,712", { exact: true }).filter({ visible: true })).toBeVisible();
  expect(await onHand(litre)).toBe(24);
  expect(await onHand(fiveLitre)).toBe(10);

  // Prem Sir copies the bill's cost to his own.
  const litreRow = main.getByRole("row").filter({ hasText: `${product} · 1L` });
  await expect(litreRow).toContainText("Not set");
  await litreRow.getByRole("button", { name: "Use as my cost" }).click();
  await expect(litreRow.getByText("Same", { exact: true }).filter({ visible: true })).toBeVisible();

  // The bills list names what was bought, with pictures.
  await page.goto("/purchase");
  const listRow = main.getByRole("row").filter({ hasText: billCode });
  await expect(listRow).toContainText(`${product} · 1L × 24`);
  await expect(listRow).toContainText("+1 more");
  await expect(listRow.locator('span[aria-hidden="true"]').first()).toBeVisible();
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/purchase-list.png` });

  // The stock lines name the bill.
  await page.goto("/inventory/stock");
  const moves = main.getByRole("region", { name: "Recent Stock Movements" }).getByRole("row").filter({ hasText: product });
  await expect(moves.filter({ hasText: `Purchase · ${billCode}` })).toHaveCount(2);

  // What is owed, then a payment.
  await page.goto(supplierUrl);
  const balance = main.getByRole("region", { name: "Balance" });
  await expect(balance).toContainText("Rs 2,712");
  const payments = main.getByRole("region", { name: "Payments" });
  await payments.getByLabel("Amount (Rs)").fill("1000");
  await payments.getByRole("button", { name: "Save Payment" }).click();
  await expect(payments.getByRole("status")).toHaveText("Payment of Rs 1,000 saved.");
  await expect(balance).toContainText("Rs 1,712");
  await expect(main.getByRole("region", { name: "Bills" }).getByRole("link", { name: billCode })).toBeVisible();

  // Can't delete while money is to settle.
  await main.getByRole("button", { name: "Delete Supplier" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete Supplier" }).click();
  await expect(main.getByText("This supplier still has money to settle. Settle it first.").filter({ visible: true })).toBeVisible();

  // Cancel the bill: its stock goes back out.
  await main.getByRole("region", { name: "Bills" }).getByRole("link", { name: billCode }).click();
  await main.getByRole("button", { name: "Cancel Bill" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Why is it cancelled?").fill("E2E wrong bill");
  await dialog.getByRole("button", { name: "Cancel Bill" }).click();
  await expect(main.getByText("This bill is cancelled. Its items were taken back out of stock.").filter({ visible: true })).toBeVisible();
  await expect(main.getByText("Why: E2E wrong bill").filter({ visible: true })).toBeVisible();
  await expect(main.getByRole("button", { name: "Cancel Bill" })).toHaveCount(0);
  expect(await onHand(litre)).toBe(0);
  expect(await onHand(fiveLitre)).toBe(0);

  // The payment is now ahead; cancel it too, then the supplier can go.
  await page.goto(supplierUrl);
  await expect(balance).toContainText("Paid ahead Rs 1,000");
  await payments.getByRole("button", { name: /^Cancel payment: Rs 1,000/ }).click();
  await dialog.getByLabel("Why is it cancelled?").fill("E2E test payment");
  await dialog.getByRole("button", { name: "Cancel payment" }).click();
  await expect(balance).toContainText("Settled");
  await main.getByRole("button", { name: "Delete Supplier" }).click();
  await dialog.getByRole("button", { name: "Delete Supplier" }).click();
  await expect(page).toHaveURL("/suppliers");
  await expect(main.getByRole("link", { name: supplier })).toHaveCount(0);
});

test("staff need Manage purchases, and never see Prem Sir's cost", async ({ browser }) => {
  await setStaffSwitch("purchase.manage", false);
  const page = await logInAsStaff(browser);
  const main = page.getByRole("main");
  await page.goto("/purchase");
  await expect(main.getByText("You can't manage purchases.", { exact: false }).filter({ visible: true })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await expect(menuLink(page, "Purchase")).toHaveCount(0);

  await setStaffSwitch("purchase.manage", true);
  await page.reload();
  await expect(menuLink(page, "Purchase").first()).toBeVisible();
  await main.getByRole("link", { name: billCode }).click();
  await expect(main.getByRole("heading", { level: 1, name: `Bill ${billCode}` })).toBeVisible();
  await expect(main.getByRole("row").filter({ hasText: `${product} · 1L` })).toContainText("Rs 50");
  await expect(main.getByRole("columnheader", { name: "Your cost" })).toHaveCount(0);
  await expect(main.getByText("Use as my cost").filter({ visible: true })).toHaveCount(0);
  await page.context().close();
});

test("switched off again, it all hides", async ({ page }) => {
  await logInAsAdmin(page);
  const main = page.getByRole("main");
  await page.goto("/settings");
  const toggle = main.getByRole("switch", { name: "Suppliers and purchase bills" });
  // The switch moves at once and saves after: wait for the save before leaving the page.
  await Promise.all([page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/settings")), toggle.click()]);
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await page.goto("/purchase");
  await expect(main.getByText("Suppliers and purchase bills are switched off.").filter({ visible: true })).toBeVisible();
  await expect(main.getByRole("link", { name: billCode })).toHaveCount(0);
  await page.waitForLoadState("networkidle");
  await expect(menuLink(page, "Purchase")).toHaveCount(0);
  await expect(menuLink(page, "Suppliers")).toHaveCount(0);
});
