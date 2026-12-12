import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";
import { clearTestRows } from "./test-rows";

// T23c checks: the receipt, the sales list and cancelling a sale.
//   - Sell prints the receipt at once (the print window opens by itself): the
//     bill number, "Discount (10%)", the total, cash received, change and a
//     QR holding the bill number. Print again from the sale's page says COPY.
//   - The sales list shows the sale with its item's name and picture; the
//     counter has a Sales button.
//   - The sale's page shows the batch each piece came from.
//   - Scanning the receipt's QR (typing its bill number) opens the sale.
//   - Cancel needs a reason; the stock goes back to the same batches at once,
//     the sale stays in the list marked Cancelled, the stock lines say
//     "Sale cancelled".
//   - The list and the sale's page fit a phone.
// (With SHOTS_DIR set, screenshots and the receipt as a PDF are saved there.)
// Test rows are named "E2E …" and deleted at the end; sales stay (final).

const adminEmail = process.env.E2E_ADMIN_EMAIL ?? "";
const adminPassword = process.env.E2E_ADMIN_PASSWORD ?? "";
const product = "E2E Sales Harpic";
const size = `${product} · 500ml`;
const run = Date.now().toString(36).toUpperCase();

test.skip(({ isMobile }) => isMobile, "Run once, on the laptop.");
test.describe.configure({ mode: "serial" });

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

let showroomId = "";
let sizeId = "";
let sizeCode = "";
let soonBatch = "";
let lateBatch = "";
let saleCode = "";
let saleId = "";

const day = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const shots = process.env.SHOTS_DIR;
const shot = (page: Page, name: string) => (shots ? page.screenshot({ path: `${shots}/${name}.png` }) : Promise.resolve());

async function logInAsAdmin(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(adminEmail);
  await page.getByLabel("Password", { exact: true }).fill(adminPassword);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await expect(page).toHaveURL("/");
}

/** Counts print windows instead of opening them (the page calls window.print()). */
async function countPrints(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { prints: number; print: () => void };
    w.prints = 0;
    w.print = () => {
      w.prints += 1;
    };
  });
}
const prints = (page: Page) => page.evaluate(() => (window as unknown as { prints: number }).prints);

async function fitsThePhone(page: Page) {
  const wide = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(wide).toBeLessThanOrEqual(page.viewportSize()!.width);
}

const pile = async (batchId: string) => {
  const { data } = await db.from("stock_movements").select("qty").eq("location_id", showroomId).eq("variant_id", sizeId).eq("batch_id", batchId);
  return (data ?? []).reduce((sum: number, r: { qty: number }) => sum + r.qty, 0);
};

test.beforeAll(async () => {
  await clearTestRows(db);
  const { data: places } = await db.from("locations").select("id, kind").is("deleted_at", null);
  showroomId = ((places ?? []) as { id: string; kind: string }[]).find((p) => p.kind === "showroom")!.id;

  const { data: cat } = await db.rpc("pick_or_add_category", { p_name: "E2E Sales Shelf" });
  const { data: made, error } = await db.from("products").insert({ name: product, category_id: (cat as { id: string }).id }).select("id").single<{ id: string }>();
  if (error) throw new Error(error.message);
  const { data: variant, error: vError } = await db.from("product_variants").insert({
    product_id: made!.id, size: "500ml", unit: "bottle", mrp_paisa: 16000, price_paisa: 15000,
    qty_prices: [{ qty: 2, price: 28000 }, { qty: 3, price: 40000 }],
  }).select("id, code").single<{ id: string; code: string }>();
  if (vError) throw new Error(vError.message);
  sizeId = variant!.id;
  sizeCode = variant!.code;
  const batch = async (no: string, expires: string) => {
    const { data, error: bError } = await db.from("product_batches").insert({ variant_id: sizeId, batch_no: no, expires_on: expires }).select("id").single<{ id: string }>();
    if (bError) throw new Error(bError.message);
    return data!.id;
  };
  soonBatch = await batch(`E2E SOON ${run}`, day(40));
  lateBatch = await batch(`E2E LATE ${run}`, "2031-06-30");
  const { error: inError } = await db.from("stock_movements").insert([
    { location_id: showroomId, variant_id: sizeId, batch_id: soonBatch, qty: 3, kind: "in" },
    { location_id: showroomId, variant_id: sizeId, batch_id: lateBatch, qty: 10, kind: "in" },
  ]);
  if (inError) throw new Error(inError.message);
});

test.afterAll(async () => {
  await clearTestRows(db);
});

test("Sell prints the receipt at once", async ({ page }) => {
  await logInAsAdmin(page);
  await page.goto("/pos");
  const main = page.getByRole("main");
  await expect(main.getByRole("link", { name: "Sales" })).toBeVisible();
  await countPrints(page);

  const search = main.getByRole("searchbox", { name: "Search product or scan barcode" });
  await search.fill(sizeCode);
  await search.press("Enter");
  const bill = main.getByRole("complementary", { name: /^Current Bill/ });
  const more = bill.getByRole("button", { name: `One more ${size}` });
  for (let i = 0; i < 4; i++) await more.click();
  await expect(bill.getByRole("textbox", { name: `Quantity of ${size}` })).toHaveValue("5");
  // 5 = Rs 680; 10% off = Rs 68 → Rs 612.
  await bill.getByRole("radio", { name: "%" }).click();
  await bill.getByRole("textbox", { name: "Discount on the bill (% of the subtotal)" }).fill("10");
  await expect(bill.getByText("Total", { exact: true }).locator("..")).toContainText("Rs 612");

  await bill.getByRole("button", { name: "Pay Now" }).click();
  const pay = page.getByRole("dialog", { name: "Pay Rs 612" });
  await pay.getByRole("button", { name: "Rs 1,000" }).click();
  await pay.getByRole("textbox", { name: "Name" }).fill(`E2E Receipt ${run}`);
  await pay.getByRole("button", { name: "Sell" }).click();
  const saved = main.getByRole("status");
  await expect(saved).toHaveText(/^Saved S\d{4,}\. Give back Rs 388\.$/, { timeout: 15_000 });
  saleCode = (await saved.textContent())!.match(/S\d{4,}/)![0];

  // The print window opened by itself, with the receipt as the printout.
  await expect.poll(() => prints(page)).toBe(1);
  const receipt = page.locator("#receipt-print");
  await expect(receipt).toHaveCount(1);
  for (const words of [`Bill No: ${saleCode}`, "Discount (10%)", "Rs. 612", "Cash received", "1,000", "388", "Thank you!", `E2E Receipt ${run}`, /FY: \d{4}\/\d{2}/]) {
    await expect(receipt).toContainText(words);
  }
  await expect(receipt).toContainText("5 x");
  await expect(receipt).toContainText("3 for 400 + 2 for 280");
  await expect(receipt).not.toContainText("COPY");
  // (Hidden on screen, so not by role.) The QR is an SVG labelled with the bill number.
  await expect(receipt.locator(`[role="img"][aria-label$="${saleCode}"] svg`)).toHaveCount(1);
  if (shots) {
    await page.emulateMedia({ media: "print" });
    await page.pdf({ path: `${shots}/receipt-80mm.pdf`, width: "80mm", height: "220mm", printBackground: true, preferCSSPageSize: false });
    await page.emulateMedia({ media: "screen" });
  }

  // Print it once more from the counter (a paper jam), then open the sale.
  await main.getByRole("button", { name: "Print receipt" }).click();
  await expect.poll(() => prints(page)).toBe(2);
  await shot(page, "counter-after-sell");
  await main.getByRole("link", { name: `Open ${saleCode}` }).click();
  await expect(page).toHaveURL(/\/sales\/[0-9a-f-]{36}$/);
  saleId = page.url().split("/").pop()!;

  const { data: sale } = await db.from("sales").select("discount_paisa, discount_pct, total_paisa, change_paisa").eq("id", saleId).single();
  expect(sale).toMatchObject({ discount_paisa: 6800, discount_pct: 10, total_paisa: 61200, change_paisa: 38800 });
});

test("the sale's page: batches, totals, Print again says COPY", async ({ page }) => {
  await logInAsAdmin(page);
  await page.goto(`/sales/${saleId}`);
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1, name: `Sale ${saleCode}` })).toBeVisible();
  await expect(main.getByText("Paid", { exact: true })).toBeVisible();
  const items = main.getByRole("region", { name: "Items" });
  const row = items.getByRole("row").filter({ hasText: size });
  // First-expiring first: 3 from the soon batch, 2 from the late one.
  await expect(row).toContainText(`E2E SOON ${run}`);
  await expect(row).toContainText(`E2E LATE ${run}`);
  await expect(row).toContainText("5 bottles");
  await expect(items).toContainText("Discount (10%)");
  await expect(main.getByRole("region", { name: "Payment" })).toContainText("Rs 388");

  await countPrints(page);
  const receiptCard = main.getByRole("region", { name: "Receipt" });
  await expect(receiptCard).toContainText("COPY");
  await receiptCard.getByRole("button", { name: "Print again" }).click();
  await expect.poll(() => prints(page)).toBe(1);
  await expect(page.locator("#receipt-print")).toContainText("COPY");
  await shot(page, "sale-laptop");
});

test("the sales list; scanning the receipt's QR opens the sale", async ({ page }) => {
  await logInAsAdmin(page);
  await page.goto("/sales/bills");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1, name: "Sales" })).toBeVisible();
  await expect(main.getByRole("link", { name: "Today" })).toHaveAttribute("aria-current", "page");
  const row = main.getByRole("row").filter({ hasText: saleCode });
  await expect(row).toContainText(`${size} × 5`);
  await expect(row).toContainText("Rs 612");
  await expect(row).toContainText("Cash");
  await expect(row).toContainText("Paid");
  await shot(page, "sales-laptop");
  await main.getByRole("link", { name: "This month" }).click();
  await expect(page).toHaveURL(/period=month/);
  await expect(main.getByRole("row").filter({ hasText: saleCode })).toHaveCount(1);

  // The receipt's QR holds the bill number: the top bar's Scan opens the sale.
  await page.getByRole("button", { name: "Scan an item" }).click();
  const sheet = page.getByRole("dialog", { name: "Scan an item" });
  const box = sheet.getByRole("textbox", { name: "Barcode or code" });
  await box.fill(saleCode.toLowerCase());
  await box.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/sales/${saleId}$`));
  await expect(sheet).toBeHidden();
  // And by the bill number in the address.
  await page.goto(`/sales/${saleCode}`);
  await expect(main.getByRole("heading", { level: 1, name: `Sale ${saleCode}` })).toBeVisible();
});

test("cancel: a reason, stock back to the same batches, marked Cancelled", async ({ page }) => {
  expect(await pile(soonBatch)).toBe(0);
  expect(await pile(lateBatch)).toBe(8);
  await logInAsAdmin(page);
  await page.goto(`/sales/${saleId}`);
  const main = page.getByRole("main");
  await main.getByRole("button", { name: "Cancel sale" }).click();
  const dialog = page.getByRole("dialog", { name: "Cancel this sale" });
  await expect(dialog.getByRole("button", { name: "Cancel sale" })).toBeDisabled();
  await dialog.getByRole("textbox", { name: "Why is it cancelled?" }).fill("E2E customer returned it");
  await dialog.getByRole("button", { name: "Cancel sale" }).click();
  await expect(main.getByText(/This sale was cancelled\. Its items went back into stock at Showroom\./)).toBeVisible({ timeout: 15_000 });
  await expect(main.getByText("Reason: E2E customer returned it")).toBeVisible();
  await expect(main.getByRole("button", { name: "Cancel sale" })).toHaveCount(0);
  expect(await pile(soonBatch)).toBe(3);
  expect(await pile(lateBatch)).toBe(10);

  await page.goto("/sales/bills");
  const row = main.getByRole("row").filter({ hasText: saleCode });
  await expect(row).toContainText("Cancelled");
  await page.goto(`/inventory/stock?place=${showroomId}`);
  const moves = main.getByRole("region", { name: "Recent Stock Movements" }).getByRole("row").filter({ hasText: product });
  await expect(moves.filter({ hasText: `Sale cancelled · ${saleCode}` })).toHaveCount(2);
});

test("company details on Settings → General go on the receipt", async ({ page }) => {
  // Live settings: keep what is there and put it back afterwards.
  const { data: before } = await db.from("company_settings").select("company_name, company_address, company_phone, company_pan").single();
  try {
    await logInAsAdmin(page);
    await page.goto("/settings");
    const card = page.getByRole("main").getByRole("region", { name: "Company details" });
    await card.getByRole("textbox", { name: "Company name" }).fill("E2E Prem Udhyog");
    await card.getByRole("textbox", { name: "Address" }).fill("E2E Butwal, Rupandehi");
    await card.getByRole("textbox", { name: "Phone" }).fill("071-540000");
    await card.getByRole("textbox", { name: "PAN / VAT number" }).fill("12345");
    await expect(card.getByText("A PAN is 9 digits.")).toBeVisible();
    await expect(card.getByRole("button", { name: "Save details" })).toBeDisabled();
    await card.getByRole("textbox", { name: "PAN / VAT number" }).fill("123456789");
    await card.getByRole("button", { name: "Save details" }).click();
    await expect(card.getByText("Saved.")).toBeVisible();
    await shot(page, "settings-company");

    await page.goto(`/sales/${saleId}`);
    const receipt = page.getByRole("main").getByRole("region", { name: "Receipt" });
    for (const words of ["E2E Prem Udhyog", "E2E Butwal, Rupandehi", "Tel: 071-540000", "PAN: 123456789"]) await expect(receipt).toContainText(words);
  } finally {
    await db.from("company_settings").update(before!).eq("id", true);
  }
});

test("the sales pages fit a small phone and a small laptop", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await logInAsAdmin(page);
  await page.goto("/sales/bills?period=month");
  const main = page.getByRole("main");
  await expect(main.getByRole("link", { name: new RegExp(saleCode) })).toBeVisible();
  await fitsThePhone(page);
  await shot(page, "sales-phone");
  await page.goto(`/sales/${saleId}`);
  await expect(main.getByRole("heading", { level: 1, name: `Sale ${saleCode}` })).toBeVisible();
  await fitsThePhone(page);
  await shot(page, "sale-phone");
  await page.setViewportSize({ width: 1024, height: 768 });
  await fitsThePhone(page);
});
