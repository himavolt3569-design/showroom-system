import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";
import { clearTestRows } from "./test-rows";

// T23b checks: the counter (POS & Billing).
//   - A USB scanner types a code and presses Enter: the item goes on the bill;
//     the same code again adds 1 to its line.
//   - 5 Harpic with set prices 1/2/3 = Rs 150/280/400 costs Rs 680; the line
//     shows the expiry of the batch sold first, with "Expiring soon".
//   - Cash Rs 1,000 → change Rs 320; Sell saves S…, the stock drops
//     by 5, first-expiring first, and the stock lines name the sale.
//   - An expired batch label asks Prem Sir for a reason; an unknown code says so.
//   - A discount typed as a percent (10% of Rs 100 = Rs 10), mixed payment and
//     an optional customer.
//   - The counter fits a phone: a bottom bar with the total and Pay Now.
// Test rows are named "E2E …" and deleted at the end (remove at T22). Sales
// can't be deleted (like every ledger line); they stay, with "E2E" in the customer.

const adminEmail = process.env.E2E_ADMIN_EMAIL ?? "";
const adminPassword = process.env.E2E_ADMIN_PASSWORD ?? "";
const product = "E2E Counter Harpic";
const size = `${product} · 500ml`;
const soap = "E2E Counter Soap";
const run = Date.now().toString(36).toUpperCase();
const soapBarcode = `E2E-${run}`;

test.skip(({ isMobile }) => isMobile, "Run once, on the laptop.");
test.describe.configure({ mode: "serial" });

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

let companyId = "";
let sizeId = "";
let sizeCode = "";
let soonBatch = "";
let lateBatch = "";
let expiredCode = "";

const day = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

async function logInAsAdmin(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(adminEmail);
  await page.getByLabel("Password", { exact: true }).fill(adminPassword);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await expect(page).toHaveURL("/");
}

async function fitsThePhone(page: Page) {
  const wide = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(wide).toBeLessThanOrEqual(page.viewportSize()!.width);
}

const pile = async (batchId: string | null, variantId = sizeId) => {
  let query = db.from("stock_movements").select("qty").eq("location_id", companyId).eq("variant_id", variantId);
  query = batchId ? query.eq("batch_id", batchId) : query.is("batch_id", null);
  const { data } = await query;
  return (data ?? []).reduce((sum: number, r: { qty: number }) => sum + r.qty, 0);
};

const shot = (page: Page, name: string) =>
  process.env.SHOTS_DIR ? page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}.png`, fullPage: false }) : Promise.resolve();

test.beforeAll(async () => {
  await clearTestRows(db);
  const { data: places } = await db.from("locations").select("id, kind").is("deleted_at", null);
  companyId = ((places ?? []) as { id: string; kind: string }[]).find((p) => p.kind === "warehouse")!.id;

  const { data: cat } = await db.rpc("pick_or_add_category", { p_name: "E2E Counter Shelf" });
  const categoryId = (cat as { id: string }).id;
  const { data: made, error } = await db.from("products").insert({ name: product, category_id: categoryId }).select("id").single<{ id: string }>();
  if (error) throw new Error(error.message);
  const { data: variant, error: vError } = await db.from("product_variants").insert({
    product_id: made!.id, size: "500ml", unit: "bottle", mrp_paisa: 16000, price_paisa: 15000,
    qty_prices: [{ qty: 2, price: 28000 }, { qty: 3, price: 40000 }],
  }).select("id, code").single<{ id: string; code: string }>();
  if (vError) throw new Error(vError.message);
  sizeId = variant!.id;
  sizeCode = variant!.code;
  const batch = async (no: string, expires: string) => {
    const { data, error: bError } = await db.from("product_batches").insert({ variant_id: sizeId, batch_no: no, expires_on: expires }).select("id, code").single<{ id: string; code: string }>();
    if (bError) throw new Error(bError.message);
    return data!;
  };
  soonBatch = (await batch(`E2E SOON ${run}`, day(10))).id;
  lateBatch = (await batch(`E2E LATE ${run}`, "2031-06-30")).id;
  const expired = await batch(`E2E OLD ${run}`, "2026-01-01");
  expiredCode = expired.code;
  const { error: inError } = await db.from("stock_movements").insert([
    { location_id: companyId, variant_id: sizeId, batch_id: soonBatch, qty: 3, kind: "in" },
    { location_id: companyId, variant_id: sizeId, batch_id: lateBatch, qty: 10, kind: "in" },
    { location_id: companyId, variant_id: sizeId, batch_id: expired.id, qty: 2, kind: "in" },
  ]);
  if (inError) throw new Error(inError.message);

  const { data: soapMade } = await db.from("products").insert({ name: soap, category_id: categoryId }).select("id").single<{ id: string }>();
  const { data: soapSize, error: sError } = await db.from("product_variants").insert({
    product_id: soapMade!.id, unit: "piece", mrp_paisa: 5000, price_paisa: 5000, barcode: soapBarcode,
  }).select("id").single<{ id: string }>();
  if (sError) throw new Error(sError.message);
  await db.from("stock_movements").insert({ location_id: companyId, variant_id: soapSize!.id, qty: 5, kind: "in" });
});

test.afterAll(async () => {
  await clearTestRows(db);
});

test("scan, quantity prices, cash change, Sell", async ({ page }) => {
  await logInAsAdmin(page);
  await page.goto("/pos");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1, name: "POS & Billing" })).toBeVisible();
  // The tile counts good stock only: 13, not the 2 expired.
  await expect(main.getByRole("button", { name: new RegExp(`^${product}`) })).toContainText("13 left");
  const search = main.getByRole("searchbox", { name: "Search product or scan barcode" });
  await expect(search).toBeFocused();

  // A USB scanner: types the size code and presses Enter, twice.
  await search.fill(sizeCode);
  await search.press("Enter");
  await expect(main.getByRole("status")).toHaveText(`Added ${size}.`);
  const bill = main.getByRole("complementary", { name: /^Current Bill/ });
  await expect(bill.getByRole("heading", { name: "Current Bill (1)" })).toBeVisible();
  // Typing while no box has the focus goes to the search box too.
  await main.getByRole("heading", { level: 1 }).click();
  await page.keyboard.type(sizeCode);
  await page.keyboard.press("Enter");
  await expect(bill.getByRole("heading", { name: "Current Bill (2)" })).toBeVisible();
  await expect(bill.getByRole("textbox", { name: `Quantity of ${size}` })).toHaveValue("2");

  // 5 pieces: 3 for Rs 400 + 2 for Rs 280 = Rs 680.
  const more = bill.getByRole("button", { name: `One more ${size}` });
  await more.click();
  await more.click();
  await more.click();
  await expect(bill.getByRole("textbox", { name: `Quantity of ${size}` })).toHaveValue("5");
  const line = bill.getByRole("listitem").filter({ hasText: size });
  await expect(line).toContainText("Rs 680");
  await expect(line).toContainText("3 for Rs 400, 2 for Rs 280");
  // The batch sold first expires in 10 days: its date and "Expiring soon".
  await expect(line).toContainText(/Exp \d+ \S+ \d{4}/);
  await expect(line).toContainText("10 days left");
  await expect(bill.getByText("Total", { exact: true }).locator("..")).toContainText("Rs 680");

  // An unknown code; an expired batch label asks for a reason (Prem Sir may).
  await search.fill("E2E-NOPE-123");
  await search.press("Enter");
  await expect(main.getByRole("alert")).toHaveText("Nothing sold here has the code E2E-NOPE-123.");
  await search.fill(expiredCode);
  await search.press("Enter");
  const expired = page.getByRole("dialog", { name: "Sell expired stock?" });
  await expect(expired).toBeVisible();
  await expired.getByRole("button", { name: "Back" }).click();
  await expect(bill.getByRole("heading", { name: "Current Bill (5)" })).toBeVisible();
  await shot(page, "counter-laptop");

  // Pay Now: cash Rs 1,000 → change Rs 320.
  await bill.getByRole("button", { name: "Pay Now" }).click();
  const pay = page.getByRole("dialog", { name: "Pay Rs 680" });
  await expect(pay.getByRole("radio", { name: "Cash" })).toBeChecked();
  await pay.getByRole("textbox", { name: "Cash received (Rs)" }).fill("500");
  await expect(pay.getByText("Still short")).toBeVisible();
  await expect(pay.getByRole("button", { name: "Sell" })).toBeDisabled();
  await pay.getByRole("button", { name: "Rs 1,000" }).click();
  await expect(pay.getByText("Change to give back").locator("..")).toContainText("Rs 320");
  await shot(page, "counter-pay");
  await pay.getByRole("button", { name: "Sell" }).click();
  const saved = main.getByRole("status");
  await expect(saved).toHaveText(/^Saved S\d{4,}\. Give back Rs 320\.$/, { timeout: 15_000 });
  const code = (await saved.textContent())!.match(/S\d{4,}/)![0];
  await expect(bill.getByRole("heading", { name: "Current Bill (0)" })).toBeVisible();

  // Stock dropped by 5, first-expiring first; the expired batch is untouched.
  expect(await pile(soonBatch)).toBe(0);
  expect(await pile(lateBatch)).toBe(8);
  const { data: sale } = await db.from("sales").select("total_paisa, change_paisa, cash_received_paisa, location_id").eq("code", code).single();
  expect(sale).toMatchObject({ total_paisa: 68000, change_paisa: 32000, cash_received_paisa: 100000, location_id: companyId });

  // The stock lines name the sale.
  await page.goto(`/inventory/stock?place=${companyId}`);
  const moves = main.getByRole("region", { name: "Recent Stock Movements" }).getByRole("row").filter({ hasText: product });
  await expect(moves.filter({ hasText: `Sale · ${code}` })).toHaveCount(2);
});

test("tap a tile, maker's barcode, % discount, mixed payment and a customer", async ({ page }) => {
  await logInAsAdmin(page);
  await page.goto("/pos");
  const main = page.getByRole("main");
  const search = main.getByRole("searchbox", { name: "Search product or scan barcode" });
  // The maker's barcode, typed in lower case as some scanners send it.
  await search.fill(soapBarcode.toLowerCase());
  await search.press("Enter");
  // A tap on the tile adds one more.
  await main.getByRole("button", { name: new RegExp(`^${soap}`) }).click();
  const bill = main.getByRole("complementary", { name: /^Current Bill/ });
  await expect(bill.getByRole("textbox", { name: `Quantity of ${soap}` })).toHaveValue("2");

  // 10% off the bill (Prem Sir has "Give discounts"): Rs 100 → Rs 90.
  await bill.getByRole("radio", { name: "%" }).click();
  await bill.getByRole("textbox", { name: "Discount on the bill (% of the subtotal)" }).fill("10");
  await expect(bill.getByText("= Rs 10")).toBeVisible();
  await expect(bill.getByText("Total", { exact: true }).locator("..")).toContainText("Rs 90");
  await bill.getByRole("textbox", { name: "Discount on the bill (% of the subtotal)" }).fill("120");
  await expect(bill.getByText("Type a percent from 0 to 100.")).toBeVisible();
  await expect(bill.getByRole("button", { name: "Pay Now" })).toBeDisabled();
  await bill.getByRole("textbox", { name: "Discount on the bill (% of the subtotal)" }).fill("10");

  await bill.getByRole("button", { name: "Pay Now" }).click();
  const pay = page.getByRole("dialog", { name: "Pay Rs 90" });
  await pay.getByText("Mixed", { exact: true }).click();
  await pay.getByRole("textbox", { name: "Cash (Rs)" }).fill("40");
  await expect(pay.getByText("Left to pay").locator("..")).toContainText("Rs 50");
  await pay.getByRole("textbox", { name: "eSewa (Rs)" }).fill("50");
  await pay.getByRole("textbox", { name: "Cash received (Rs)" }).fill("50");
  await expect(pay.getByText("Change to give back").locator("..")).toContainText("Rs 10");
  await pay.getByRole("textbox", { name: "Phone" }).fill("abc");
  await expect(pay.getByText("Type a phone number, e.g. 9841000000.")).toBeVisible();
  await pay.getByRole("textbox", { name: "Name" }).fill(`E2E Customer ${run}`);
  await pay.getByRole("textbox", { name: "Phone" }).fill("9841000000");
  await pay.getByRole("button", { name: "Sell" }).click();
  await expect(main.getByRole("status")).toHaveText(/^Saved S\d{4,}\. Give back Rs 10\.$/, { timeout: 15_000 });

  const { data: sale } = await db.from("sales").select("id, subtotal_paisa, discount_paisa, total_paisa, change_paisa, customer_phone")
    .eq("customer_name", `E2E Customer ${run}`).single<{ id: string }>();
  expect(sale).toMatchObject({ subtotal_paisa: 10000, discount_paisa: 1000, total_paisa: 9000, change_paisa: 1000, customer_phone: "9841000000" });
  const { data: pays } = await db.from("sale_payments").select("method, amount_paisa").eq("sale_id", sale!.id).order("method");
  expect(pays).toEqual([{ method: "cash", amount_paisa: 4000 }, { method: "esewa", amount_paisa: 5000 }]);
});

test("stock added on the Stock page can be sold at once", async ({ page }) => {
  await logInAsAdmin(page);
  await page.goto("/inventory/stock");
  const main = page.getByRole("main");
  await expect(main.getByRole("combobox", { name: "Place" })).toHaveCount(0);
  await main.getByRole("button", { name: new RegExp(`^Stock in for ${soap}`) }).filter({ visible: true }).click();
  const form = main.getByRole("region", { name: "Stock in and out" });
  await form.getByLabel("Quantity (pieces)").fill("45");
  await form.getByRole("button", { name: "Add to stock" }).click();
  await expect(form.getByRole("status")).toContainText("added to stock.");

  // 5 at the start, 2 sold above, 45 added: no transfer needed.
  await page.goto("/pos");
  const tile = main.getByRole("button", { name: new RegExp(`^${soap}`) });
  await expect(tile).toContainText("48 left");
  await tile.click();
  await expect(main.getByRole("complementary", { name: "Current Bill (1)" })).toContainText(soap);
});

test("the counter fits a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await logInAsAdmin(page);
  await page.goto("/pos");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1, name: "POS & Billing" })).toBeVisible();
  await fitsThePhone(page);
  await main.getByRole("button", { name: new RegExp(`^${product}`) }).click();
  await main.getByRole("button", { name: new RegExp(`^${product}`) }).click();
  // The bottom bar: the total and Pay Now; the bill opens as a sheet.
  await expect(main.getByRole("button", { name: /Current Bill \(2\)\s*Rs 280/ })).toBeVisible();
  await main.getByRole("button", { name: /Current Bill \(2\)/ }).click();
  const sheet = main.getByRole("region", { name: "Current Bill (2)" });
  await expect(sheet.getByRole("textbox", { name: `Quantity of ${size}` })).toHaveValue("2");
  await fitsThePhone(page);
  await shot(page, "counter-phone");
  await main.getByRole("button", { name: "Pay Now" }).last().click();
  await expect(page.getByRole("dialog", { name: "Pay Rs 280" })).toBeVisible();
  await fitsThePhone(page);
  await shot(page, "counter-phone-pay");
});
