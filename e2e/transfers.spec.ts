import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";
import { clearTestRows } from "./test-rows";

// T23a checks, with a showroom of their own since T30: Stock Transfer.
//   - Stock Transfer is in the menu while there are two places, not with one.
//   - The Stock page has a place picker; the showroom starts empty.
//   - A transfer slip sends a batch from Company to the showroom: Company goes
//     down, the showroom up, the same batch, and the slip page and the stock
//     lines name it. More than the pile holds is refused.
//   - "Send back" starts a slip the other way.
//   - At the showroom (it sells at the counter) stock out doesn't offer "Sold".
//   - The pages fit a phone with no sideways scroll.
// Test rows are named "E2E …" and deleted at the end (remove at T22). Slips
// can't be deleted (like every ledger line); they stay, with "E2E" in the note.
// The showroom is switched off at the end: the other tests expect one place.

const adminEmail = process.env.E2E_ADMIN_EMAIL ?? "";
const adminPassword = process.env.E2E_ADMIN_PASSWORD ?? "";
const product = "E2E Transfer Soap";
const size = `${product} · 100g`;
const run = Date.now().toString(36).toUpperCase();
const lot = `E2E TR ${run}`;
const showroom = `E2E Prem Sir Baneshwor Height Showroom ${run}`; // long, for the phone checks

test.skip(({ isMobile }) => isMobile, "Run once, on the laptop.");
test.describe.configure({ mode: "serial" });

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

let showroomId = "";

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

/** Only Prem Sir may add a showroom, so this goes through his login. Returns its stock place. */
async function addShowroom(name: string): Promise<string> {
  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const login = await admin.auth.signInWithPassword({ email: adminEmail, password: adminPassword });
  if (login.error) throw new Error(login.error.message);
  const { data: id, error } = await admin.rpc("save_shop", { p: { kind: "showroom", name } });
  if (error) throw new Error(error.message);
  const { data } = await db.from("shops").select("location_id").eq("id", id).single<{ location_id: string }>();
  return data!.location_id;
}

test.beforeAll(async () => {
  await clearTestRows(db);
  const { data: company } = await db.from("locations").select("id").eq("is_default", true).single<{ id: string }>();
  showroomId = await addShowroom(showroom);

  const { data: cat } = await db.rpc("pick_or_add_category", { p_name: "E2E Transfer Shelf" });
  const { data: made, error } = await db.from("products").insert({ name: product, category_id: (cat as { id: string }).id }).select("id").single<{ id: string }>();
  if (error) throw new Error(error.message);
  const { data: variant } = await db.from("product_variants").insert({ product_id: made!.id, size: "100g", unit: "piece" }).select("id").single<{ id: string }>();
  const { data: batch } = await db.from("product_batches").insert({ variant_id: variant!.id, batch_no: lot, expires_on: "2031-06-30" }).select("id").single<{ id: string }>();
  const { error: inError } = await db.from("stock_movements").insert({ location_id: company!.id, variant_id: variant!.id, batch_id: batch!.id, qty: 30, kind: "in" });
  if (inError) throw new Error(inError.message);
});

test.afterAll(async () => {
  await clearTestRows(db);
});

test("send stock to the showroom and back on transfer slips", async ({ page }) => {
  await logInAsAdmin(page);
  const main = page.getByRole("main");

  // In the menu, and the page opens from it.
  await page.goto("/inventory/products");
  await page.getByRole("navigation").getByRole("link", { name: "Stock Transfer", exact: true }).click();
  await expect(page).toHaveURL("/inventory/transfers");

  // The Stock page: the place picker, and the Stock Transfer link.
  await page.goto("/inventory/stock");
  await expect(main.getByText(/^Company: /)).toBeVisible();
  await expect(main.getByRole("combobox", { name: "Place" })).toContainText("Company");
  await page.goto(`/inventory/stock?place=${showroomId}`);
  await expect(main.getByText(`${showroom}: `)).toBeVisible();
  const showroomRow = main.getByRole("region", { name: "Stock on hand" }).getByRole("row").filter({ hasText: product });
  await expect(showroomRow).toContainText("0 pieces");
  await main.getByRole("link", { name: "Stock Transfer" }).click();
  await expect(page).toHaveURL("/inventory/transfers");

  // A new slip: Company → showroom (the defaults). The only pile is picked by itself.
  await main.getByRole("link", { name: "New transfer" }).click();
  await expect(main.getByRole("combobox", { name: "From", exact: true })).toContainText("Company");
  await expect(main.getByRole("combobox", { name: "To", exact: true })).toContainText(showroom);
  const item = main.getByRole("listitem", { name: "Item 1" });
  await item.getByRole("combobox", { name: "Product and size" }).click();
  await page.getByRole("option", { name: new RegExp(`^${size}`) }).click();
  await expect(item.getByRole("combobox", { name: "Take from" })).toContainText(`${lot}`);
  await expect(item.getByRole("combobox", { name: "Take from" })).toContainText("30 pieces on hand");

  // More than the pile holds is refused.
  await item.getByRole("textbox", { name: "Quantity (pieces)" }).fill("31");
  await main.getByRole("button", { name: "Send stock" }).click();
  await expect(main.getByRole("alert")).toHaveText("Check the items marked in red.");
  await expect(item).toContainText("Not that many here.");

  await item.getByRole("textbox", { name: "Quantity (pieces)" }).fill("12");
  await main.getByRole("textbox", { name: "Note", exact: true }).fill(`E2E test slip ${lot}`);
  await main.getByRole("button", { name: "Send stock" }).click();

  // The slip.
  await expect(page).toHaveURL(/\/inventory\/transfers\/[0-9a-f-]{36}$/, { timeout: 45_000 }); // the save redraws the page first: 14 s on a slow day
  const title = main.getByRole("heading", { level: 1 });
  await expect(title).toHaveText(/^Transfer TR\d{4,}$/);
  const code = (await title.textContent())!.replace("Transfer ", "");
  await expect(main.getByText("Company").first()).toBeVisible();
  const slipRow = main.getByRole("region", { name: "Items" }).getByRole("row").filter({ hasText: size });
  await expect(slipRow).toContainText(lot);
  await expect(slipRow).toContainText("12 pieces");
  await expect(main.getByText(`E2E test slip ${lot}`).filter({ visible: true })).toBeVisible();

  // The list shows it, with what it carries: picture, name, size and quantity.
  await page.goto("/inventory/transfers");
  const listRow = main.getByRole("row").filter({ hasText: code });
  await expect(listRow).toContainText(showroom);
  await expect(listRow).toContainText(`${size} × 12`);
  await expect(listRow.locator('span[aria-hidden="true"]').first()).toBeVisible();
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/transfers-list.png` });

  // Stock: 18 left at Company, 12 at the showroom, same batch.
  await page.goto("/inventory/stock");
  await expect(main.getByRole("region", { name: "Stock on hand" }).getByRole("row").filter({ hasText: product })).toContainText("18 pieces");
  await page.goto(`/inventory/stock?place=${showroomId}`);
  await expect(showroomRow).toContainText("12 pieces");
  await expect(showroomRow).toContainText(`${lot} · 12`);
  const moves = main.getByRole("region", { name: "Recent Stock Movements" }).getByRole("row").filter({ hasText: product });
  await expect(moves.first()).toContainText(`Transfer · ${code} · From Company`);
  await expect(moves.first()).toContainText("+12 pieces");

  // The showroom sells at the counter: stock out has no "Sold".
  const form = main.getByRole("region", { name: "Stock in and out" });
  await form.getByRole("tab", { name: "Stock out" }).click();
  await form.getByRole("combobox", { name: "Why is it going out?" }).click();
  await expect(page.getByRole("option", { name: "Given out (sample, gift, own use)" })).toBeVisible();
  await expect(page.getByRole("option", { name: /^Sold/ })).toHaveCount(0);
  await page.keyboard.press("Escape");

  // Send it back: a new slip the other way.
  await page.goto("/inventory/transfers");
  await main.getByRole("link", { name: code }).click();
  await main.getByRole("link", { name: "Send back to Company" }).click();
  await expect(main.getByRole("combobox", { name: "From", exact: true })).toContainText(showroom);
  await expect(main.getByRole("combobox", { name: "To", exact: true })).toContainText("Company");
  const back = main.getByRole("listitem", { name: "Item 1" });
  await back.getByRole("combobox", { name: "Product and size" }).click();
  await page.getByRole("option", { name: new RegExp(`^${size}`) }).click();
  await back.getByRole("textbox", { name: "Quantity (pieces)" }).fill("12");
  await main.getByRole("textbox", { name: "Note", exact: true }).fill(`E2E test slip back ${lot}`);
  await main.getByRole("button", { name: "Send stock" }).click();
  await expect(page).toHaveURL(/\/inventory\/transfers\/[0-9a-f-]{36}$/, { timeout: 45_000 });
  await page.goto(`/inventory/stock?place=${showroomId}`);
  await expect(showroomRow).toContainText("0 pieces");
});

test("transfer pages fit a phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await logInAsAdmin(page);
  for (const path of ["/inventory/transfers", "/inventory/transfers/new", `/inventory/stock?place=${showroomId}`]) {
    await page.goto(path);
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
    await fitsThePhone(page);
  }
  await page.goto("/inventory/transfers");
  await page.getByRole("main").getByRole("link", { name: /^TR\d{4,}/ }).first().click();
  await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toHaveText(/^Transfer TR/);
  await fitsThePhone(page);
});

test("with one place, Stock Transfer leaves the menu", async ({ page }) => {
  await clearTestRows(db);
  await page.setViewportSize({ width: 1280, height: 800 });
  await logInAsAdmin(page);
  await page.goto("/inventory/products");
  const menu = page.getByRole("navigation");
  await expect(menu.getByRole("link", { name: "Stock", exact: true })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await expect(menu.getByRole("link", { name: "Stock Transfer", exact: true })).toHaveCount(0);
});
