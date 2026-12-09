import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { clearTestRows } from "./test-rows";

// T16 checks: barcode labels.
//   - A Stock row's link opens the page with that size chosen; the count starts
//     at what is on hand. A batch is added from the list (count 1, no stock).
//   - A bad count is refused; the A4 preview shows the labels and barcodes.
//   - Printing puts only the labels on the page: one A4 sheet, one barcode per
//     label; the 80mm roll prints one label a row. (With SHOTS_DIR set, the
//     printouts are saved there as PDFs, and screenshots of the page.)
//   - The printer switches on Settings → General change the choices; put back
//     as they were.
//   - Staff without "Print barcodes" get no page and no menu link; with it
//     (and without "See stock") they see the items.
// Test rows are named "E2E …" and cleared at the end (remove at T22).

const adminEmail = process.env.E2E_ADMIN_EMAIL ?? "";
const adminPassword = process.env.E2E_ADMIN_PASSWORD ?? "";
const staffEmail = "e2e-staff@pasalpal.test";
const shots = process.env.SHOTS_DIR;
const product = "E2E Label Tea";
const switches = ["barcodes.print", "stock.view", "stock.move"];

test.skip(({ isMobile }) => isMobile, "Run once, on the laptop.");
test.describe.configure({ mode: "serial" });

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

let smallId = "";
let smallCode = "";
let batchCode = "";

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

/** Opens the print view the way the print window does, and returns the labels in it. */
async function printView(page: Page) {
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  const sheet = page.locator("#label-print");
  await expect(sheet).toBeAttached();
  return sheet;
}

test.beforeAll(async () => {
  await clearTestRows(db);
  const { data: cat } = await db.rpc("pick_or_add_category", { p_name: "E2E Label Shelf" });
  const { data: made } = await db.from("products").insert({ name: product, category_id: (cat as { id: string }).id }).select("id").single<{ id: string }>();
  const { data: sizes } = await db.from("product_variants").insert([
    { product_id: made!.id, size: "250g", unit: "packet", sort: 0, mrp_paisa: 16000, price_paisa: 15000 },
    { product_id: made!.id, size: "1kg", unit: "packet", sort: 1, mrp_paisa: 52000, price_paisa: 52000 },
  ]).select("id, size, code");
  const list = sizes as { id: string; size: string; code: string }[];
  const small = list.find((s) => s.size === "250g")!;
  const big = list.find((s) => s.size === "1kg")!;
  smallId = small.id;
  smallCode = small.code;
  const { data: batch } = await db.from("product_batches").insert({ variant_id: big.id, batch_no: "E2E TEA LOT", expires_on: "2030-01-31" })
    .select("code").single<{ code: string }>();
  batchCode = batch!.code;
  const { data: place } = await db.rpc("default_location");
  await db.from("stock_movements").insert({ location_id: place, variant_id: small.id, qty: 3, kind: "in" });
});

test.afterAll(async () => {
  await clearTestRows(db);
  for (const key of switches) await setStaffSwitch(key, null);
});

test("choose items, check counts, preview and print on A4 and an 80mm roll", async ({ page }) => {
  await logInAsAdmin(page);

  // From the Stock page's row: the size is chosen, its count is what is on hand.
  await page.goto("/inventory/stock");
  await page.getByRole("main").getByRole("searchbox", { name: "Search product, size or code…" }).fill(product);
  await page.getByRole("link", { name: `Print labels for ${product} · 250g` }).filter({ visible: true }).first().click();
  await expect(page).toHaveURL(new RegExp(`/inventory/barcodes\\?size=${smallId}`));
  const main = page.getByRole("main");
  const chosen = main.getByRole("region", { name: "Labels to Print" });
  await expect(chosen.getByRole("textbox", { name: `Number of labels for ${product} · 250g (${smallCode})` })).toHaveValue("3");

  // Add the batch from the list: no stock, so 1 label.
  const pick = main.getByRole("region", { name: "Choose Items" });
  await pick.getByRole("searchbox").fill(batchCode);
  await pick.getByRole("button", { name: `Add ${product} · 1kg (${batchCode}) to the labels` }).click();
  const batchCount = chosen.getByRole("textbox", { name: `Number of labels for ${product} · 1kg (${batchCode})` });
  await expect(batchCount).toHaveValue("1");

  // A bad count is refused and Print is off until it's fixed.
  await batchCount.fill("1.5");
  await expect(chosen.getByRole("alert")).toContainText("Type a whole number from 0 to 1000.");
  await expect(chosen.getByRole("button", { name: "Print Labels" })).toBeDisabled();
  await batchCount.fill("2");
  await expect(chosen.getByRole("alert")).toHaveCount(0);
  await expect(chosen.getByRole("button", { name: "Print Labels" })).toBeEnabled();

  // A4 is the first printer; the preview shows the first sheet.
  await expect(chosen.getByRole("combobox", { name: "Printer" })).toContainText("A4 sticker sheet");
  const preview = main.getByRole("region", { name: "Preview" });
  await expect(preview).toContainText("Sheet 1 of 1.");
  await expect(preview.getByRole("img", { name: smallCode })).toHaveCount(3);
  await expect(preview.getByRole("img", { name: batchCode })).toHaveCount(2);
  await expect(preview.getByText("Rs 150", { exact: true }).first()).toBeVisible();
  await expect(preview.getByText("Exp 18 Magh 2086").first()).toBeVisible();
  if (shots) {
    await page.setViewportSize({ width: 1440, height: 1100 });
    await page.screenshot({ path: `${shots}/barcodes-laptop.png`, fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: `${shots}/barcodes-phone.png`, fullPage: true });
    await page.setViewportSize({ width: 1280, height: 720 });
  }

  // Printing: only the labels, one sheet, one barcode per label.
  let sheet = await printView(page);
  await expect(sheet.locator(".label-page")).toHaveCount(1);
  await expect(sheet.locator("svg")).toHaveCount(5);
  if (shots) await page.pdf({ path: `${shots}/labels-a4.pdf`, preferCSSPageSize: true });
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await expect(page.locator("#label-print")).toHaveCount(0);

  // 80mm roll: one label a row.
  await chosen.getByRole("combobox", { name: "Printer" }).click();
  await page.getByRole("option", { name: "80mm roll" }).click();
  await expect(preview).toContainText("First 4 of 5 labels.");
  sheet = await printView(page);
  await expect(sheet.locator(".label-page")).toHaveCount(0);
  await expect(sheet.locator("svg")).toHaveCount(5);
  if (shots) await page.pdf({ path: `${shots}/labels-80mm.pdf`, width: "80mm", height: "200mm" });
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
});

test("printer switches on Settings change the choices", async ({ page }) => {
  const { data: before } = await db.from("company_settings").select("print_a4_on, print_58_on, print_80_on").single();
  await logInAsAdmin(page);
  try {
    await page.goto("/settings");
    const main = page.getByRole("main");
    const r58 = main.getByRole("switch", { name: "58mm roll printer" });
    const a4 = main.getByRole("switch", { name: "A4 printer" });
    if ((await r58.getAttribute("aria-checked")) !== "true") await r58.click();
    await expect(r58).toHaveAttribute("aria-checked", "true");
    if ((await a4.getAttribute("aria-checked")) === "true") await a4.click();
    await expect(a4).toHaveAttribute("aria-checked", "false");
    await page.waitForLoadState("networkidle");
    if (shots) await page.screenshot({ path: `${shots}/settings-printers.png`, fullPage: true });

    await page.goto(`/inventory/barcodes?size=${smallId}`);
    const printer = page.getByRole("main").getByRole("combobox", { name: "Printer" });
    await printer.click();
    await expect(page.getByRole("option")).toHaveText(before?.print_80_on ? ["80mm roll", "58mm roll"] : ["58mm roll"]);
    await page.keyboard.press("Escape");
  } finally {
    await db.from("company_settings").update(before!).eq("id", true);
  }
});

test("staff need Print barcodes; See stock isn't needed", async ({ browser }) => {
  await setStaffSwitch("barcodes.print", false);
  const page = await logInAsStaff(browser);
  await page.goto("/inventory/barcodes");
  await expect(page.getByRole("main")).toContainText("You can't print barcodes.");
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("link", { name: "Barcodes" })).toHaveCount(0);

  await setStaffSwitch("barcodes.print", true);
  await setStaffSwitch("stock.view", false);
  await setStaffSwitch("stock.move", false);
  await page.goto("/inventory/barcodes");
  const pick = page.getByRole("main").getByRole("region", { name: "Choose Items" });
  await pick.getByRole("searchbox").fill(product);
  await expect(pick.getByRole("button", { name: `Add ${product} · 250g (${smallCode}) to the labels` })).toBeVisible();
  await expect(page.getByRole("link", { name: "Barcodes" }).first()).toBeAttached();
});
