import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { clearTestRows } from "./test-rows";

// T17 checks: scanning. A USB scanner types the code and presses Enter, so
// these tests do the same in the code box (the camera is for a real phone).
//   - Top bar Scan → a batch label: name, size, price with MRP crossed out,
//     batch, expiry badge with the BS date, stock on hand; "Stock out" opens
//     the Stock page's form on that size and batch, and the sheet closes.
//   - /scan: a size code typed in lower case with spaces, a product code (every
//     size), a maker's barcode, our code that matches nothing, a deleted item,
//     and "Add this barcode to a size" for an unknown maker's barcode.
//   - Staff without stock permission see price and expiry, no stock and no
//     Stock in/out.
// Test rows are named "E2E …" and cleared at the end (remove at T22).

const adminEmail = process.env.E2E_ADMIN_EMAIL ?? "";
const adminPassword = process.env.E2E_ADMIN_PASSWORD ?? "";
const staffEmail = "e2e-staff@pasalpal.test";
const shots = process.env.SHOTS_DIR;
const product = "E2E Scan Soap";
const gone = "E2E Scan Gone";
const switches = ["stock.view", "stock.move", "products.view", "products.edit", "barcodes.print"];
// Per run, so earlier runs' (deleted) sizes never share them.
const run = Date.now().toString(36).toUpperCase();
const makerCode = `E2E-${run}-1`;
const unknownCode = `E2E-${run}-2`;

test.skip(({ isMobile }) => isMobile, "Run once, on the laptop.");
test.describe.configure({ mode: "serial" });

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

let smallId = "";
let smallCode = "";
let productCode = "";
let batchId = "";
let batchCode = "";
let goneCode = "";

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

/** AD date `days` from today, "2026-12-19". */
function dayFromNow(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

/** Types a code into the scanner's box and presses Enter, as a USB scanner does. */
async function scan(scope: Page | ReturnType<Page["getByRole"]>, code: string) {
  const box = scope.getByRole("textbox", { name: "Barcode or code" });
  await box.fill(code);
  await box.press("Enter");
}

test.beforeAll(async () => {
  await clearTestRows(db);
  const { data: cat } = await db.rpc("pick_or_add_category", { p_name: "E2E Scan Shelf" });
  const catId = (cat as { id: string }).id;
  const { data: made } = await db.from("products").insert({ name: product, category_id: catId }).select("id, code").single<{ id: string; code: string }>();
  productCode = made!.code;
  const { data: sizes, error: sizesError } = await db.from("product_variants").insert([
    { product_id: made!.id, size: "100g", unit: "piece", sort: 0, mrp_paisa: 6000, price_paisa: 5000, barcode: makerCode },
    { product_id: made!.id, size: "1kg", unit: "piece", sort: 1, mrp_paisa: 40000, price_paisa: 40000 },
  ]).select("id, size, code");
  if (!sizes) throw new Error(`Couldn't add test sizes: ${sizesError?.message}`);
  const small = (sizes as { id: string; size: string; code: string }[]).find((s) => s.size === "100g")!;
  smallId = small.id;
  smallCode = small.code;
  const { data: batch } = await db.from("product_batches").insert({ variant_id: small.id, batch_no: "E2E SOAP LOT", expires_on: dayFromNow(10) })
    .select("id, code").single<{ id: string; code: string }>();
  batchId = batch!.id;
  batchCode = batch!.code;
  const { data: place } = await db.rpc("default_location");
  await db.from("stock_movements").insert({ location_id: place, variant_id: small.id, batch_id: batch!.id, qty: 6, kind: "in" });

  // A deleted product: its code says so.
  const { data: old } = await db.from("products").insert({ name: gone, category_id: catId }).select("id, code").single<{ id: string; code: string }>();
  goneCode = old!.code;
  await db.from("products").update({ deleted_at: new Date().toISOString() }).eq("id", old!.id);
});

test.afterAll(async () => {
  await clearTestRows(db);
  for (const key of switches) await setStaffSwitch(key, null);
});

test("top bar Scan: a batch label shows price, batch, expiry and stock; Stock out opens the form", async ({ page }) => {
  await logInAsAdmin(page);
  await page.goto("/inventory/products");
  await page.getByRole("button", { name: "Scan an item" }).click();
  const sheet = page.getByRole("dialog", { name: "Scan an item" });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole("textbox", { name: "Barcode or code" })).toBeFocused();

  await scan(sheet, batchCode);
  const card = sheet.getByRole("article", { name: product });
  await expect(card).toBeVisible();
  await expect(card).toContainText(`Batch label · ${batchCode}`);
  await expect(card).toContainText(`100g · ${smallCode}`);
  await expect(card).toContainText("Rs 50");
  await expect(card.getByText("Rs 60")).toHaveClass(/line-through/);
  await expect(card).toContainText("Batch E2E SOAP LOT");
  await expect(card).toContainText(/(9|10|11) days left/);
  await expect(card).toContainText(/Expires \d+ \S+ 20\d\d \(\d+ \S+ 20\d\d\)/);
  await expect(card).toContainText("In stock at Main warehouse: 6 pieces");
  await expect(card.getByRole("link", { name: "Open product" })).toBeVisible();
  await expect(card.getByRole("link", { name: "Print labels" })).toHaveAttribute("href", `/inventory/barcodes?code=${batchCode}`);
  if (shots) await page.screenshot({ path: `${shots}/scan-sheet-laptop.png` });

  await card.getByRole("link", { name: "Stock out" }).click();
  await expect(page).toHaveURL(new RegExp(`/inventory/stock\\?move=out&size=${smallId}&batch=${batchId}`));
  await expect(sheet).toBeHidden();
  const form = page.getByRole("main").getByRole("region", { name: "Stock in and out" });
  await expect(form.getByRole("tab", { name: "Stock out", selected: true })).toBeVisible();
  await expect(form).toContainText(`${product} · 100g (${smallCode})`);
  await expect(form).toContainText("E2E SOAP LOT");
});

test("/scan page: size, product, maker's barcode, unknown codes, deleted, add a barcode", async ({ page }) => {
  await logInAsAdmin(page);
  await page.goto("/scan");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "Scan", level: 1 })).toBeVisible();

  // A size code, as a scanner that sends lower case and spaces.
  await scan(main, `  ${smallCode.toLowerCase()} `);
  const card = main.getByRole("article", { name: product });
  await expect(card).toContainText(`Size label · ${smallCode}`);
  await expect(card).toContainText("In stock at Main warehouse: 6 pieces");
  await expect(card).toContainText(/(9|10|11) days left/);

  // The product code shows every size.
  await scan(main, productCode);
  await expect(card).toContainText(`Product code · ${productCode}`);
  await expect(card.getByRole("region", { name: "Sizes" }).getByRole("listitem")).toHaveCount(2);
  await expect(card).toContainText("Rs 400");

  // The maker's barcode finds its size.
  await scan(main, makerCode.toLowerCase());
  await expect(card).toContainText(`Maker's barcode · ${makerCode}`);

  // One of our codes that matches nothing: no "add" form.
  await scan(main, "P99999-9");
  await expect(main.getByRole("status").filter({ hasText: "Nothing has the code P99999-9." })).toBeVisible();
  await expect(main).toContainText("This looks like one of our labels");
  await expect(main.getByRole("heading", { name: "Add this barcode to a size" })).toHaveCount(0);

  // A deleted product.
  await scan(main, goneCode);
  await expect(main.getByRole("status").filter({ hasText: `${gone}: this item was deleted.` })).toBeVisible();

  // An unknown maker's barcode: add it to the 1kg size, then it is found.
  await scan(main, unknownCode);
  await expect(main.getByRole("heading", { name: "Add this barcode to a size" })).toBeVisible();
  await main.getByRole("textbox", { name: "Product name or code" }).fill(product);
  await expect(main).toContainText(`${product} · 100g · Has barcode ${makerCode}`);
  await main.getByRole("button", { name: `Add to ${product} · 1kg` }).click();
  await expect(card).toContainText(`Maker's barcode · ${unknownCode}`);
  await expect(card).toContainText("1kg");
  await expect(main.getByRole("region", { name: "Scanned just now" })).toBeVisible();
  if (shots) {
    await page.setViewportSize({ width: 1440, height: 1100 });
    await page.screenshot({ path: `${shots}/scan-page-laptop.png`, fullPage: true });
  }

  // On a phone: the header's Scan button, and nothing wider than the screen.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/scan");
  await expect(page.getByRole("link", { name: "Scan an item" })).toBeVisible();
  await scan(page.getByRole("main"), batchCode);
  await expect(page.getByRole("main").getByRole("article", { name: product })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  if (shots) await page.screenshot({ path: `${shots}/scan-page-phone.png`, fullPage: true });
});

test("staff without stock permission see price and expiry, no stock", async ({ browser }) => {
  await setStaffSwitch("stock.view", false);
  await setStaffSwitch("stock.move", false);
  await setStaffSwitch("products.edit", false);
  await setStaffSwitch("barcodes.print", false);
  const page = await logInAsStaff(browser);
  await page.goto("/scan");
  const main = page.getByRole("main");
  await scan(main, batchCode);
  const card = main.getByRole("article", { name: product });
  await expect(card).toContainText("Rs 50");
  await expect(card).toContainText(/(9|10|11) days left/);
  await expect(card).not.toContainText("In stock");
  await expect(card.getByRole("link", { name: "Stock out" })).toHaveCount(0);
  await expect(card.getByRole("link", { name: "Print labels" })).toHaveCount(0);

  // No "Add and edit products": an unknown barcode offers nothing to add.
  await scan(main, unknownCode + "X");
  await expect(main.getByRole("status").filter({ hasText: "Nothing has the code" })).toBeVisible();
  await expect(main.getByRole("heading", { name: "Add this barcode to a size" })).toHaveCount(0);
  await page.context().close();
});
