import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { clearTestRows } from "./test-rows";

// T18 checks: scan-to-count stock.
//   - A storekeeper starts a count of one category at the Main warehouse,
//     scans (USB-style: the maker's barcode in lower case, then typing with no
//     box focused), types a number, picks a batch; the screen never shows the
//     books' number. The review does (counted, books, difference) and lists
//     what wasn't counted; sending leaves the stock as it was.
//   - Prem Sir gets it in the bell, sees the difference at his cost, approves:
//     only then is the stock corrected ("Count · SC…" lines).
//   - Taken back and sent again; refused with a reason: the stock stays.
//   - Prem Sir's own count goes through at once ("Everything matched").
//   - On a phone: the count screen fits, and the count is cancelled.
// Test rows are named "E2E …"; counts can't be deleted (cancelled or refused
// by clearTestRows() if a run fails). (With SHOTS_DIR set, screenshots are saved.)

const adminEmail = process.env.E2E_ADMIN_EMAIL ?? "";
const adminPassword = process.env.E2E_ADMIN_PASSWORD ?? "";
const staffEmail = "e2e-staff@pasalpal.test";
const run = Date.now().toString(36).toUpperCase();
const shelf = "E2E Count Shelf";
const soap = `E2E Count Soap ${run}`;
const gel = `E2E Count Gel ${run}`;
const barcode = `E2EC${run}`;
const shots = process.env.SHOTS_DIR;
const switches = ["stock.view", "stock.count", "writeoffs.approve"];

test.describe.configure({ mode: "serial" });

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

let warehouseId = "";
let smallSize = "";
let bigSize = "";
let bigCode = "";
let firstBatch = "";
let secondBatch = "";
let secondCode = "";
let gelSize = "";
let firstCount = "";
let firstCode = "";

const day = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

async function logInAsAdmin(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(adminEmail);
  await page.getByLabel("Password", { exact: true }).fill(adminPassword);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await expect(page).toHaveURL("/");
}

async function logInAsStaff(browser: Browser, phone = false): Promise<Page> {
  await db.from("profiles").update({ must_change_password: false, is_active: true }).eq("email", staffEmail);
  const { data, error } = await db.auth.admin.generateLink({ type: "magiclink", email: staffEmail });
  if (error) throw new Error(`Couldn't make a login link: ${error.message}`);
  const context = await browser.newContext(phone ? { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true } : {});
  const page = await context.newPage();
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

async function fitsThePhone(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
}

/** Starts a count of the test shelf at the Main warehouse; returns its id and code. */
async function startCount(page: Page): Promise<{ id: string; code: string }> {
  await page.goto("/inventory/counts/new");
  const main = page.getByRole("main");
  await expect(main.getByRole("combobox", { name: "Place" })).toHaveCount(0); // one place: nothing to choose
  await main.getByRole("combobox", { name: "Category" }).click();
  await page.getByRole("option", { name: shelf, exact: true }).click();
  await main.getByRole("button", { name: "Start counting" }).click();
  await expect(page).toHaveURL(/\/inventory\/counts\/[0-9a-f-]{36}$/);
  const heading = main.getByRole("heading", { level: 1 });
  await expect(heading).toHaveText(/^Count SC\d{4,}$/);
  return { id: page.url().split("/").pop()!, code: (await heading.textContent())!.replace("Count ", "") };
}

const scanBox = (page: Page) => page.getByRole("main").getByRole("searchbox", { name: "Scan or type a code or a name" });

async function scan(page: Page, code: string) {
  await scanBox(page).fill(code);
  await scanBox(page).press("Enter");
}

async function typeCount(page: Page, name: string, qty: number) {
  const box = page.getByRole("main").getByRole("textbox", { name: `How many of ${name}` });
  await box.fill(String(qty));
  await box.press("Enter");
  await expect(box).toHaveValue(String(qty));
}

async function allSaved(page: Page) {
  // Changes save one at a time: 8 queued ones can take over 15 s when the test database is slow.
  await expect(page.getByRole("main").getByText("All saved", { exact: true })).toBeVisible({ timeout: 60_000 });
}

async function openBell(page: Page) {
  await page.waitForLoadState("networkidle");
  const bell = page.getByRole("button", { name: /^Notifications/ }).filter({ visible: true });
  const panel = page.getByRole("dialog", { name: "Notifications" }).filter({ visible: true });
  await expect(async () => {
    if (!(await panel.isVisible())) await bell.click();
    await expect(panel).toBeVisible({ timeout: 1500 });
  }).toPass();
  return panel;
}

test.beforeAll(async () => {
  await clearTestRows(db);
  for (const key of switches) await setStaffSwitch(key, null);
  const { data: place } = await db.from("locations").select("id").eq("is_default", true).is("deleted_at", null).single<{ id: string }>();
  warehouseId = place!.id;
  const { data: cat } = await db.rpc("pick_or_add_category", { p_name: shelf });
  const categoryId = (cat as { id: string }).id;

  const { data: soapMade, error } = await db.from("products").insert({ name: soap, category_id: categoryId }).select("id").single<{ id: string }>();
  if (error) throw new Error(error.message);
  const { data: sizes, error: sizeError } = await db.from("product_variants")
    .insert([
      { product_id: soapMade!.id, size: "100g", unit: "piece", sort: 0, barcode },
      { product_id: soapMade!.id, size: "1kg", unit: "piece", sort: 1 },
    ])
    .select("id, size, code");
  if (sizeError) throw new Error(sizeError.message);
  smallSize = sizes!.find((s) => s.size === "100g")!.id;
  const big = sizes!.find((s) => s.size === "1kg")!;
  bigSize = big.id;
  bigCode = big.code;
  const batch = async (no: string, expires: string) => {
    const { data, error: bError } = await db.from("product_batches").insert({ variant_id: bigSize, batch_no: no, expires_on: expires }).select("id, code").single<{ id: string; code: string }>();
    if (bError) throw new Error(bError.message);
    return data!;
  };
  firstBatch = (await batch(`L1${run}`, day(30))).id;
  const second = await batch(`L2${run}`, day(90));
  secondBatch = second.id;
  secondCode = second.code;

  const { data: gelMade } = await db.from("products").insert({ name: gel, category_id: categoryId }).select("id").single<{ id: string }>();
  const { data: gelVariant } = await db.from("product_variants").insert({ product_id: gelMade!.id, size: "200ml", unit: "bottle" }).select("id").single<{ id: string }>();
  gelSize = gelVariant!.id;

  const { error: inError } = await db.from("stock_movements").insert([
    { location_id: warehouseId, variant_id: smallSize, qty: 10, kind: "in" },
    { location_id: warehouseId, variant_id: bigSize, batch_id: firstBatch, qty: 5, kind: "in" },
    { location_id: warehouseId, variant_id: bigSize, batch_id: secondBatch, qty: 3, kind: "in" },
    { location_id: warehouseId, variant_id: gelSize, qty: 4, kind: "in" },
  ]);
  if (inError) throw new Error(`Couldn't add test stock: ${inError.message}`);
  // Prem Sir's cost: Rs 50 a 100g soap, Rs 300 a 1kg.
  await db.from("product_costs").insert([{ variant_id: smallSize, cost_paisa: 5000 }, { variant_id: bigSize, cost_paisa: 30000 }]);
});

test.afterAll(async () => {
  for (const key of switches) await setStaffSwitch(key, null);
  await clearTestRows(db);
});

test.describe("on the laptop", () => {
  test.skip(({ isMobile }) => isMobile, "Run once, on the laptop.");

  test("a storekeeper counts blind, reviews against the books and sends it; the stock stays", async ({ browser }) => {
    await setStaffSwitch("stock.view", true);
    await setStaffSwitch("stock.count", true);
    await setStaffSwitch("writeoffs.approve", false);
    const page = await logInAsStaff(browser);
    await page.goto("/inventory/counts");
    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { name: "Stock counts", exact: true })).toBeVisible();
    ({ id: firstCount, code: firstCode } = await startCount(page));
    await expect(scanBox(page)).toBeFocused();

    // The maker's barcode in lower case, as some scanners send it.
    await scan(page, barcode.toLowerCase());
    await expect(main.getByRole("status")).toHaveText(`${soap} · 100g: 1 counted`);
    // A USB scanner typing while no box has the focus goes to the scan box.
    await main.getByRole("heading", { level: 1 }).click();
    await page.keyboard.type(barcode);
    await page.keyboard.press("Enter");
    await expect(main.getByRole("textbox", { name: `How many of ${soap} · 100g` })).toHaveValue("2");
    // A typed number replaces it.
    await typeCount(page, `${soap} · 100g`, 12);

    // The 1kg has two batches: its size code asks which one.
    await scan(page, bigCode);
    const which = page.getByRole("dialog", { name: "Which batch?" });
    await expect(which).toBeVisible();
    await which.getByRole("button", { name: new RegExp(`^Batch L1${run}`) }).click();
    await expect(main.getByRole("status")).toHaveText(`${soap} · 1kg: 1 counted`);
    await typeCount(page, `${soap} · 1kg`, 4);
    // The batch label's own code counts that batch.
    await scan(page, secondCode);
    await scan(page, secondCode);
    await scan(page, secondCode);
    await allSaved(page);
    await expect(main).toContainText("3 items · 19 pieces");
    // Blind: the books' number is nowhere on this screen.
    await expect(main.getByText("Books", { exact: true })).toHaveCount(0);
    // Unknown codes say so.
    await scan(page, "NOPE123");
    await expect(main.getByRole("alert")).toHaveText("NOPE123 isn't an item in this count.");
    if (shots) await page.screenshot({ path: `${shots}/count-scan-laptop.png`, fullPage: true });

    const { data: lines } = await db.from("stock_count_lines").select("variant_id, batch_id, counted_qty, system_qty").eq("count_id", firstCount).is("removed_at", null);
    expect(lines).toHaveLength(3);
    expect(lines!.find((l) => l.variant_id === smallSize)).toMatchObject({ counted_qty: 12, system_qty: 10 });
    expect(lines!.find((l) => l.batch_id === firstBatch)).toMatchObject({ counted_qty: 4, system_qty: 5 });
    expect(lines!.find((l) => l.batch_id === secondBatch)).toMatchObject({ counted_qty: 3, system_qty: 3 });

    // The review: counted vs the books, and what wasn't counted.
    await main.getByRole("link", { name: "Review" }).click();
    await expect(page).toHaveURL(`/inventory/counts/${firstCount}/review`);
    await expect(main.getByRole("heading", { level: 1 })).toHaveText(`Review count ${firstCode}`);
    const table = main.getByRole("table");
    await expect(table.getByRole("columnheader", { name: "Books" })).toBeVisible();
    await expect(table.getByRole("columnheader", { name: "At cost" })).toHaveCount(0);
    await expect(table.getByRole("row").filter({ hasText: `${soap} · 100g` })).toContainText("+2");
    await expect(table.getByRole("row").filter({ hasText: `L1${run}` })).toContainText("−1");
    await expect(table.getByRole("row").nth(1)).toContainText("100g"); // differences first, the biggest first
    const missing = main.getByRole("region", { name: "Not counted" });
    await expect(missing).toContainText(`${gel} · 200ml`);
    await expect(missing).toContainText("4 bottles");
    if (shots) await page.screenshot({ path: `${shots}/count-review-laptop.png`, fullPage: true });

    await main.getByRole("button", { name: "Send for approval" }).click();
    await expect(page).toHaveURL(`/inventory/counts/${firstCount}`);
    await expect(main.getByRole("note")).toContainText("Waiting for approval. The stock hasn't changed yet.");
    await expect(main.getByRole("button", { name: "Approve" })).toHaveCount(0);
    await expect(main.getByRole("button", { name: "Take back to fix" })).toBeVisible();
    expect(await onHand(smallSize)).toBe(10);
    expect(await onHand(bigSize, firstBatch)).toBe(5);
    await page.context().close();
  });

  test("Prem Sir gets it in the bell, sees it at cost and approves: the stock is corrected", async ({ page }) => {
    await logInAsAdmin(page);
    const panel = await openBell(page);
    const alert = panel.getByRole("link").filter({ hasText: `Stock count ${firstCode}` });
    await expect(alert).toHaveCount(1);
    await expect(alert).toContainText("Count to approve");
    await expect(alert).toContainText(`Company · ${shelf} · 2 items differ`);
    if (shots) await page.screenshot({ path: `${shots}/count-bell-laptop.png` });
    await alert.click();
    await expect(page).toHaveURL(`/inventory/counts/${firstCount}`);

    const main = page.getByRole("main");
    const table = main.getByRole("table");
    // +2 × Rs 50 − 1 × Rs 300 = −Rs 200.
    await expect(table.getByRole("row").filter({ hasText: `${soap} · 100g` })).toContainText("+Rs 100");
    await expect(table.getByRole("row").filter({ hasText: `L1${run}` })).toContainText("−Rs 300");
    await expect(main.getByText("Difference at cost")).toBeVisible();
    await expect(main).toContainText("−Rs 200");
    if (shots) await page.screenshot({ path: `${shots}/count-approve-laptop.png`, fullPage: true });
    await main.getByRole("button", { name: "Approve" }).click();
    await expect(main.getByRole("note")).toContainText("Approved: the stock was corrected.");
    await expect.poll(() => onHand(smallSize)).toBe(12);
    expect(await onHand(bigSize, firstBatch)).toBe(4);
    expect(await onHand(bigSize, secondBatch)).toBe(3);
    await expect(table.getByText("Corrected", { exact: true })).toHaveCount(2);

    // The stock page names the count on its lines.
    await page.goto(`/inventory/stock?place=${warehouseId}`);
    await expect(page.getByRole("main").getByText(`Count · ${firstCode}`).first()).toBeVisible();
    // The list shows it with pictures and names, and the result.
    await page.goto("/inventory/counts");
    const row = page.getByRole("main").getByRole("row").filter({ hasText: firstCode });
    await expect(row).toContainText(`${soap} · `);
    await expect(row).toContainText("2 differ · +2 / −1");
    await expect(row).toContainText("Approved");
    if (shots) await page.screenshot({ path: `${shots}/counts-list-laptop.png`, fullPage: true });
  });

  test("taken back and sent again, then refused with a reason: the stock stays", async ({ page, browser }) => {
    const staff = await logInAsStaff(browser);
    const { id } = await startCount(staff);
    await scan(staff, barcode);
    await typeCount(staff, `${soap} · 100g`, 11);
    await allSaved(staff);
    await staff.goto(`/inventory/counts/${id}/review`);
    await staff.getByRole("main").getByRole("button", { name: "Send for approval" }).click();
    await expect(staff.getByRole("main").getByRole("note")).toContainText("Waiting for approval.");
    // Spotted a mistake: take it back, it is open again with its lines.
    await staff.getByRole("main").getByRole("button", { name: "Take back to fix" }).click();
    await expect(scanBox(staff)).toBeVisible();
    await expect(staff.getByRole("main").getByRole("textbox", { name: `How many of ${soap} · 100g` })).toHaveValue("11");
    await staff.goto(`/inventory/counts/${id}/review`);
    await staff.getByRole("main").getByRole("button", { name: "Send for approval" }).click();
    await expect(staff.getByRole("main").getByRole("note")).toContainText("Waiting for approval.");
    await staff.context().close();

    await logInAsAdmin(page);
    await page.goto(`/inventory/counts/${id}`);
    const main = page.getByRole("main");
    await main.getByRole("button", { name: "Refuse" }).click();
    const dialog = page.getByRole("dialog", { name: "Refuse this count?" });
    await dialog.getByRole("textbox").fill("Count the back shelf too");
    await dialog.getByRole("button", { name: "Refuse" }).click();
    await expect(main.getByRole("note")).toContainText("Refused: the stock stayed as it was.");
    await expect(main.getByRole("note")).toContainText("Why: Count the back shelf too");
    expect(await onHand(smallSize)).toBe(12);
  });

  test("Prem Sir's own count goes through at once; everything matched", async ({ page }) => {
    await logInAsAdmin(page);
    const { id } = await startCount(page);
    await scan(page, gel.slice(0, 18)); // a name typed: the only match is counted
    await expect(page.getByRole("main").getByRole("status")).toHaveText(`${gel} · 200ml: 1 counted`);
    await typeCount(page, `${gel} · 200ml`, 4);
    await allSaved(page);
    await page.goto(`/inventory/counts/${id}/review`);
    const main = page.getByRole("main");
    await main.getByRole("button", { name: "Post count now" }).click();
    await expect(page).toHaveURL(`/inventory/counts/${id}`);
    await expect(main.getByRole("note")).toContainText("Everything matched the books: nothing to correct.");
    const { count } = await db.from("stock_movements").select("id", { count: "exact", head: true }).eq("kind", "adjust").eq("variant_id", gelSize);
    expect(count).toBe(0);
  });
});

test("on a phone the count screen fits; the count is cancelled", async ({ browser, isMobile }) => {
  test.skip(!isMobile, "Run once, on the phone.");
  await setStaffSwitch("stock.view", true);
  await setStaffSwitch("stock.count", true);
  const page = await logInAsStaff(browser, true);
  const { id } = await startCount(page);
  await scan(page, barcode);
  await scan(page, bigCode);
  await page.getByRole("dialog", { name: "Which batch?" }).getByRole("button", { name: new RegExp(`^Batch L2${run}`) }).click();
  await allSaved(page);
  await fitsThePhone(page);
  if (shots) await page.screenshot({ path: `${shots}/count-scan-phone.png`, fullPage: true });
  await page.goto(`/inventory/counts/${id}/review`);
  await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toHaveText(/^Review count SC/);
  await fitsThePhone(page);
  if (shots) await page.screenshot({ path: `${shots}/count-review-phone.png`, fullPage: true });
  page.once("dialog", (d) => d.accept());
  await page.getByRole("main").getByRole("button", { name: "Cancel count" }).click();
  await expect(page).toHaveURL(`/inventory/counts/${id}`);
  await expect(page.getByRole("main").getByRole("note")).toContainText("Cancelled: the stock stayed as it was.");
  await page.goto("/inventory/counts");
  await expect(page.getByRole("main").getByRole("heading", { name: "All counts" })).toBeVisible();
  await fitsThePhone(page);
  if (shots) await page.screenshot({ path: `${shots}/counts-list-phone.png`, fullPage: true });
  await page.context().close();
});
