import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";
import { clearTestRows } from "./test-rows";

// T23a checks: the Showroom as a place, and Stock Transfer.
//   - The Stock page has a place picker; the Showroom starts empty.
//   - A transfer slip sends a batch from the warehouse to the showroom: the
//     warehouse goes down, the showroom up, the same batch, and the slip page
//     and the stock lines name it. More than the pile holds is refused.
//   - "Send back" starts a slip the other way.
//   - At the Showroom (it sells at the counter) stock out doesn't offer "Sold".
//   - The pages fit a phone with no sideways scroll.
// Test rows are named "E2E …" and deleted at the end (remove at T22). Slips
// can't be deleted (like every ledger line); they stay, with "E2E" in the note.

const adminEmail = process.env.E2E_ADMIN_EMAIL ?? "";
const adminPassword = process.env.E2E_ADMIN_PASSWORD ?? "";
const product = "E2E Transfer Soap";
const size = `${product} · 100g`;
const lot = `E2E TR ${Date.now().toString(36).toUpperCase()}`;

test.skip(true, "Paused: there is one place, Company, until shops and showrooms are added (Phase 2).");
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

test.beforeAll(async () => {
  await clearTestRows(db);
  const { data: places } = await db.from("locations").select("id, kind, is_default").is("deleted_at", null);
  const list = (places ?? []) as { id: string; kind: string; is_default: boolean }[];
  showroomId = list.find((p) => p.kind === "showroom")!.id;
  const warehouseId = list.find((p) => p.is_default)!.id;

  const { data: cat } = await db.rpc("pick_or_add_category", { p_name: "E2E Transfer Shelf" });
  const { data: made, error } = await db.from("products").insert({ name: product, category_id: (cat as { id: string }).id }).select("id").single<{ id: string }>();
  if (error) throw new Error(error.message);
  const { data: variant } = await db.from("product_variants").insert({ product_id: made!.id, size: "100g", unit: "piece" }).select("id").single<{ id: string }>();
  const { data: batch } = await db.from("product_batches").insert({ variant_id: variant!.id, batch_no: lot, expires_on: "2031-06-30" }).select("id").single<{ id: string }>();
  const { error: inError } = await db.from("stock_movements").insert({ location_id: warehouseId, variant_id: variant!.id, batch_id: batch!.id, qty: 30, kind: "in" });
  if (inError) throw new Error(inError.message);
});

test.afterAll(async () => {
  await clearTestRows(db);
});

test("send stock to the showroom and back on transfer slips", async ({ page }) => {
  await logInAsAdmin(page);
  const main = page.getByRole("main");

  // The Stock page: the place picker, and the Stock Transfer link.
  await page.goto("/inventory/stock");
  await expect(main.getByText(/^Main warehouse: /)).toBeVisible();
  await expect(main.getByRole("combobox", { name: "Place" })).toContainText("Main warehouse");
  await page.goto(`/inventory/stock?place=${showroomId}`);
  await expect(main.getByText(/^Showroom: /)).toBeVisible();
  const showroomRow = main.getByRole("region", { name: "Stock on hand" }).getByRole("row").filter({ hasText: product });
  await expect(showroomRow).toContainText("0 pieces");
  await main.getByRole("link", { name: "Stock Transfer" }).click();
  await expect(page).toHaveURL("/inventory/transfers");

  // A new slip: warehouse → showroom (the defaults). The only pile is picked by itself.
  await main.getByRole("link", { name: "New transfer" }).click();
  await expect(main.getByRole("combobox", { name: "From", exact: true })).toContainText("Main warehouse");
  await expect(main.getByRole("combobox", { name: "To", exact: true })).toContainText("Showroom");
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
  await expect(page).toHaveURL(/\/inventory\/transfers\/[0-9a-f-]{36}$/);
  const title = main.getByRole("heading", { level: 1 });
  await expect(title).toHaveText(/^Transfer TR\d{4,}$/);
  const code = (await title.textContent())!.replace("Transfer ", "");
  await expect(main.getByText("Main warehouse").first()).toBeVisible();
  const slipRow = main.getByRole("region", { name: "Items" }).getByRole("row").filter({ hasText: size });
  await expect(slipRow).toContainText(lot);
  await expect(slipRow).toContainText("12 pieces");
  await expect(main.getByText(`E2E test slip ${lot}`).filter({ visible: true })).toBeVisible();

  // The list shows it, with what it carries: picture, name, size and quantity.
  await page.goto("/inventory/transfers");
  const listRow = main.getByRole("row").filter({ hasText: code });
  await expect(listRow).toContainText("Showroom");
  await expect(listRow).toContainText(`${size} × 12`);
  await expect(listRow.locator('span[aria-hidden="true"]').first()).toBeVisible();
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/transfers-list.png` });

  // Stock: 18 left at the warehouse, 12 at the showroom, same batch.
  await page.goto("/inventory/stock");
  await expect(main.getByRole("region", { name: "Stock on hand" }).getByRole("row").filter({ hasText: product })).toContainText("18 pieces");
  await page.goto(`/inventory/stock?place=${showroomId}`);
  await expect(showroomRow).toContainText("12 pieces");
  await expect(showroomRow).toContainText(`${lot} · 12`);
  const moves = main.getByRole("region", { name: "Recent Stock Movements" }).getByRole("row").filter({ hasText: product });
  await expect(moves.first()).toContainText(`Transfer · ${code} · From Main warehouse`);
  await expect(moves.first()).toContainText("+12 pieces");

  // The Showroom sells at the counter: stock out has no "Sold".
  const form = main.getByRole("region", { name: "Stock in and out" });
  await form.getByRole("tab", { name: "Stock out" }).click();
  await form.getByRole("combobox", { name: "Why is it going out?" }).click();
  await expect(page.getByRole("option", { name: "Given out (sample, gift, own use)" })).toBeVisible();
  await expect(page.getByRole("option", { name: /^Sold/ })).toHaveCount(0);
  await page.keyboard.press("Escape");

  // Send it back: a new slip the other way.
  await page.goto("/inventory/transfers");
  await main.getByRole("link", { name: code }).click();
  await main.getByRole("link", { name: "Send back to Main warehouse" }).click();
  await expect(main.getByRole("combobox", { name: "From", exact: true })).toContainText("Showroom");
  await expect(main.getByRole("combobox", { name: "To", exact: true })).toContainText("Main warehouse");
  const back = main.getByRole("listitem", { name: "Item 1" });
  await back.getByRole("combobox", { name: "Product and size" }).click();
  await page.getByRole("option", { name: new RegExp(`^${size}`) }).click();
  await back.getByRole("textbox", { name: "Quantity (pieces)" }).fill("12");
  await main.getByRole("textbox", { name: "Note", exact: true }).fill(`E2E test slip back ${lot}`);
  await main.getByRole("button", { name: "Send stock" }).click();
  await expect(page).toHaveURL(/\/inventory\/transfers\/[0-9a-f-]{36}$/);
  await page.goto(`/inventory/stock?place=${showroomId}`);
  await expect(showroomRow).toContainText("0 pieces");
});

test("transfer pages fit a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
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
