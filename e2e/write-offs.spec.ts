import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { clearTestRows } from "./test-rows";

// T14 checks: write-offs.
//   - A storekeeper asks for one with a reason and a photo; it waits and the
//     stock doesn't move.
//   - It shows in Prem Sir's bell; he opens it and approves: only then does the
//     stock go out (a "Write-off · WO…" line), and he sees the loss at his cost
//     on the page and in the loss list.
//   - Prem Sir refuses one with a reason; the stock stays.
//   - The one who asked withdraws one while it waits.
//   - The Expiry page's "Write off" button on an expired batch fills the form;
//     Prem Sir's own write-off goes through at once.
//   - Without "Ask for adjustments and write-offs" the page is closed.
// Test rows are named "E2E …" and deleted at the end (remove at T22).
// (With SHOTS_DIR set, laptop and phone screenshots are saved there.)

const adminEmail = process.env.E2E_ADMIN_EMAIL ?? "";
const adminPassword = process.env.E2E_ADMIN_PASSWORD ?? "";
const staffEmail = "e2e-staff@pasalpal.test";
const run = Date.now().toString(36);
const product = `E2E WriteOff Soap ${run}`;
const lot = `E2EX${run}`.toUpperCase();
const shots = process.env.SHOTS_DIR;
const switches = ["stock.view", "stock.adjust", "writeoffs.approve"];

test.describe.configure({ mode: "serial" });

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

let looseSize = "";
let datedSize = "";
let warehouseId = "";
let firstId = "";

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

/** What a pile holds at the Main warehouse, from the ledger. */
async function onHand(variantId: string, batchId: string | null = null): Promise<number> {
  let query = db.from("stock_movements").select("qty").eq("location_id", warehouseId).eq("variant_id", variantId);
  query = batchId ? query.eq("batch_id", batchId) : query.is("batch_id", null);
  const { data } = await query;
  return (data ?? []).reduce((sum: number, r: { qty: number }) => sum + r.qty, 0);
}

/** A real picture, drawn in the page (the form makes it small before sending). */
async function photo(page: Page) {
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 600;
    canvas.height = 400;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#7a5c3a";
    context.fillRect(0, 0, 600, 400);
    context.fillStyle = "#f3ecdf";
    context.fillRect(120, 80, 360, 240);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  return { name: "broken.png", mimeType: "image/png", buffer: Buffer.from(base64, "base64") };
}

async function pick(page: Page, box: ReturnType<Page["getByRole"]>, option: string | RegExp) {
  await box.click();
  await page.getByRole("option", { name: option }).click();
}

/** Fills and sends the New write-off form at the Main warehouse. */
async function ask(page: Page, { item, qty, reason, note = "" }: { item: RegExp; qty: number; reason: string; note?: string }) {
  await page.goto("/inventory/write-offs/new");
  const main = page.getByRole("main");
  await expect(main.getByRole("combobox", { name: "Place" })).toHaveCount(0); // one place: nothing to choose
  await pick(page, main.getByRole("combobox", { name: "Item" }), item);
  await main.getByRole("textbox", { name: /^How many/ }).fill(String(qty));
  await pick(page, main.getByRole("combobox", { name: "Reason" }), reason);
  if (note) await main.getByRole("textbox", { name: "Note", exact: true }).fill(note);
  await main.getByLabel(/Take or choose a photo/).setInputFiles(await photo(page));
  await expect(main.getByText("Change photo", { exact: true })).toBeVisible();
}

test.beforeAll(async () => {
  await clearTestRows(db);
  for (const key of switches) await setStaffSwitch(key, null);
  const { data: place } = await db.from("locations").select("id").eq("is_default", true).is("deleted_at", null).single<{ id: string }>();
  warehouseId = place!.id;
  const { data: cat } = await db.rpc("pick_or_add_category", { p_name: "E2E WriteOff Shelf" });
  const { data: made } = await db.from("products").insert({ name: product, category_id: (cat as { id: string }).id }).select("id").single<{ id: string }>();
  const { data: sizes } = await db.from("product_variants")
    .insert([
      { product_id: made!.id, size: "100g", unit: "piece", sort: 0, low_stock_at: 2 },
      { product_id: made!.id, size: "1kg", unit: "piece", sort: 1, low_stock_at: 0 },
    ])
    .select("id, size");
  looseSize = sizes!.find((s) => s.size === "100g")!.id;
  datedSize = sizes!.find((s) => s.size === "1kg")!.id;
  // An expired batch: yesterday (the Expiry page lists it as expired).
  const yesterday = new Date(Date.now() - 36 * 3600_000).toISOString().slice(0, 10);
  const { data: batch, error } = await db.from("product_batches").insert({ variant_id: datedSize, batch_no: lot, expires_on: yesterday }).select("id").single<{ id: string }>();
  if (error) throw new Error(`Couldn't add the test batch: ${error.message}`);
  for (const line of [
    { variant_id: looseSize, qty: 20 },
    { variant_id: datedSize, batch_id: batch!.id, qty: 6 },
  ]) {
    const { error: moveError } = await db.from("stock_movements").insert({ location_id: warehouseId, kind: "in", ...line });
    if (moveError) throw new Error(`Couldn't add test stock: ${moveError.message}`);
  }
  // Prem Sir's cost for the loss: Rs 50 a piece.
  await db.from("product_costs").insert({ variant_id: looseSize, cost_paisa: 5000 });
});

test.afterAll(async () => {
  for (const key of switches) await setStaffSwitch(key, null);
  await clearTestRows(db);
});

test("a storekeeper asks for a write-off with a reason and a photo; it waits and the stock stays", async ({ browser }) => {
  await setStaffSwitch("stock.view", true);
  await setStaffSwitch("stock.adjust", true);
  await setStaffSwitch("writeoffs.approve", false);
  const page = await logInAsStaff(browser);
  await page.goto("/inventory/write-offs");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "Write-offs", exact: true })).toBeVisible();

  // Nothing chosen: the form says what is missing.
  await page.goto("/inventory/write-offs/new");
  await main.getByRole("button", { name: "Ask for approval" }).click();
  await expect(main.getByRole("alert")).toContainText("Choose the item.");
  await expect(main.getByRole("alert")).toContainText("Add a photo of the goods.");

  await ask(page, { item: new RegExp(`^${product} · 100g · no batch`), qty: 4, reason: "Damaged", note: "Box  crushed" });
  // Never wider than the screen (a long item name once stretched the form on a phone).
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  if (shots) await page.screenshot({ path: `${shots}/write-off-form-${test.info().project.name}.png`, fullPage: true });
  await main.getByRole("button", { name: "Ask for approval" }).click();

  await expect(page).toHaveURL(/\/inventory\/write-offs\/[0-9a-f-]{36}$/);
  firstId = page.url().split("/").pop()!;
  await expect(main.getByRole("note")).toContainText("Waiting for approval. The stock hasn't moved yet.");
  await expect(main).toContainText("Box crushed");
  await expect(main.getByRole("img", { name: new RegExp(`^Photo of ${product}`) })).toBeVisible();
  await expect(main.getByRole("heading", { name: "Withdraw" })).toBeVisible();
  await expect(main.getByRole("button", { name: "Approve" })).toHaveCount(0);
  expect(await onHand(looseSize)).toBe(20);
  if (shots) await page.screenshot({ path: `${shots}/write-off-waiting-${test.info().project.name}.png`, fullPage: true });

  // Asking for more than is left (20 − 4 waiting) is refused.
  await ask(page, { item: new RegExp(`^${product} · 100g`), qty: 17, reason: "Lost / stolen" });
  await main.getByRole("button", { name: "Ask for approval" }).click();
  await expect(main.getByRole("alert")).toContainText("That's more than can be written off.");
  await page.context().close();
});

test("Prem Sir gets it in the bell, approves it: only then the stock goes; he sees the loss at cost", async ({ page }) => {
  await logInAsAdmin(page);
  await page.waitForLoadState("networkidle");
  const bell = page.getByRole("button", { name: /^Notifications/ }).filter({ visible: true });
  const panel = page.getByRole("dialog", { name: "Notifications" }).filter({ visible: true });
  await expect(async () => {
    if (!(await panel.isVisible())) await bell.click();
    await expect(panel).toBeVisible({ timeout: 1500 });
  }).toPass();
  const alert = panel.getByRole("link").filter({ hasText: product }).filter({ hasText: "Write-off to approve" });
  await expect(alert).toHaveCount(1);
  await expect(alert).toContainText("Write-off to approve");
  await expect(alert).toContainText("Damaged · Company");
  if (shots) await page.screenshot({ path: `${shots}/write-off-bell-${test.info().project.name}.png` });
  await alert.click();
  await expect(page).toHaveURL(`/inventory/write-offs/${firstId}`);

  const main = page.getByRole("main");
  await main.getByRole("button", { name: "Approve" }).click();
  await expect(main.getByRole("note")).toContainText("Approved: the stock has gone out.");
  await expect(main).toContainText("Loss at your cost: Rs 200");
  await expect.poll(() => onHand(looseSize)).toBe(16);

  // The stock line names it.
  const { data: line } = await db.from("stock_movements").select("kind, qty, write_off_id").eq("write_off_id", firstId).single<{ kind: string; qty: number }>();
  expect(line).toMatchObject({ kind: "write_off", qty: -4 });
  await page.goto("/inventory/stock");
  await expect(main.getByText(/^Write-off · WO\d{4}$/).filter({ visible: true }).first()).toBeVisible();

  // The list: approved, with its loss; the loss list for Prem Sir.
  await page.goto("/inventory/write-offs");
  const lossList = main.getByRole("region", { name: "Loss list" });
  await expect(lossList).toContainText("Rs 200");
  await expect(main.getByRole("region", { name: "All write-offs" })).toContainText(product);
  if (shots) await page.screenshot({ path: `${shots}/write-offs-list-${test.info().project.name}.png`, fullPage: true });
});

test("Prem Sir refuses one with a reason; the one who asked withdraws another", async ({ page, browser }) => {
  const staff = await logInAsStaff(browser);
  const staffMain = staff.getByRole("main");
  for (const qty of [2, 1]) {
    await ask(staff, { item: new RegExp(`^${product} · 100g`), qty, reason: "Other", note: `E2E test ${qty}` });
    await staffMain.getByRole("button", { name: "Ask for approval" }).click();
    await expect(staff).toHaveURL(/\/inventory\/write-offs\/[0-9a-f-]{36}$/);
  }
  // Withdraw the second one.
  staff.once("dialog", (d) => d.accept());
  await staffMain.getByRole("button", { name: "Withdraw" }).click();
  await expect(staffMain.getByRole("note")).toContainText("Withdrawn: the stock stayed.");
  await staff.context().close();

  // Prem Sir refuses the first.
  await logInAsAdmin(page);
  await page.goto("/inventory/write-offs?show=pending");
  const main = page.getByRole("main");
  await expect(main.getByRole("region", { name: "Waiting for approval" })).toContainText(product);
  const { data: waiting } = await db.from("write_offs").select("id").eq("note", "E2E test 2").eq("status", "pending").single<{ id: string }>();
  await page.goto(`/inventory/write-offs/${waiting!.id}`);
  await expect(main).toContainText("E2E test 2");
  await main.getByRole("button", { name: "Refuse" }).click();
  const dialog = page.getByRole("dialog", { name: "Refuse this write-off?" });
  await dialog.getByRole("textbox", { name: "Why" }).fill("Count it again");
  await dialog.getByRole("button", { name: "Refuse" }).click();
  await expect(main.getByRole("note")).toContainText("Refused: the stock stayed.");
  await expect(main.getByRole("note")).toContainText("Why: Count it again");
  expect(await onHand(looseSize)).toBe(16);
});

test("the Expiry page's Write off button fills the form; Prem Sir's own goes through at once", async ({ page }) => {
  await logInAsAdmin(page);
  await page.goto("/inventory/expiry?show=expired");
  const main = page.getByRole("main");
  await main.getByRole("link", { name: new RegExp(`^Write off ${product} · 1kg · ${lot}`) }).click();
  await expect(page).toHaveURL(/\/inventory\/write-offs\/new\?batch=/);
  await expect(main.getByRole("combobox", { name: "Item" })).toContainText(lot);
  await expect(main.getByRole("combobox", { name: "Reason" })).toContainText("Expired");
  await main.getByRole("textbox", { name: /^How many/ }).fill("6");
  await main.getByLabel(/Take or choose a photo/).setInputFiles(await photo(page));
  await expect(main.getByText("Change photo", { exact: true })).toBeVisible();
  await main.getByRole("button", { name: "Write off now" }).click();
  await expect(page).toHaveURL(/\/inventory\/write-offs\/[0-9a-f-]{36}$/);
  await expect(main.getByRole("note")).toContainText("Approved: the stock has gone out.");
  await expect(main.getByRole("note")).toContainText("Approved by");
  const { data: batch } = await db.from("product_batches").select("id").eq("batch_no", lot).single<{ id: string }>();
  await expect.poll(() => onHand(datedSize, batch!.id)).toBe(0);
  await page.goto("/inventory/expiry?show=expired");
  await expect(main.getByRole("link", { name: new RegExp(`^Write off ${product}`) })).toHaveCount(0);
});

test("without Ask for write-offs the page is closed and the menu hides it", async ({ browser }) => {
  await setStaffSwitch("stock.adjust", false);
  await setStaffSwitch("writeoffs.approve", false);
  const page = await logInAsStaff(browser);
  await page.goto("/inventory/write-offs");
  await expect(page.getByRole("main")).toContainText("You can't see write-offs.");
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("link", { name: "Write-offs", exact: true })).toHaveCount(0);
  await page.context().close();
});
