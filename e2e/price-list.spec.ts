import { readFileSync } from "node:fs";
import { inflateRawSync } from "node:zlib";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { clearTestRows } from "./test-rows";

// T19 checks: the price list.
//   - Prem Sir opens Reports → Price list from the side menu. A size with MRP
//     Rs 300 and price Rs 280 shows "Rs 20 (6.7%)" and its deal "2 for Rs 540";
//     a size with an MRP but no selling price, a deleted size and a deleted
//     product are left out. A category narrows the list and the address.
//   - Download Excel: price-list-<BS date>.xlsx; read back, the row has MRP 300
//     and the Nepali-named product ("E2E चिया") is intact.
//   - Download PDF: the hidden sheet's pictures load only when it is pressed;
//     in print, only #price-list-print shows (company line and the row); the
//     app around it is hidden.
//   - The public link: Prem Sir switches it on; someone logged out sees the
//     list (never cached, tab title in the chosen language); a logged-in staff
//     member is not sent away. A new link (the confirm says it is switched on)
//     stops the old one (page and download) at once; switched off, the new one
//     stops too. Logged out, other /p/ addresses and the staff download go to
//     the login page.
//   - Staff with "See products" but not "See and download the price list": no
//     menu item, page not found, download 403. With it: the page, no switches.
//   - Phone: the list with pictures under category headings.
// The link is put back as it was (off) and the staff switches cleared.
// Test rows are named "E2E …" and cleared at the end (remove at T22).
// (With SHOTS_DIR set, laptop and phone screenshots are saved there.)

const adminEmail = process.env.E2E_ADMIN_EMAIL ?? "";
const adminPassword = process.env.E2E_ADMIN_PASSWORD ?? "";
const staffEmail = "e2e-staff@pasalpal.test";
const shots = process.env.SHOTS_DIR;
const TEA = "E2E Price Tea";
const NEPALI = "E2E चिया";
const GONE = "E2E Price Gone";
const SHELF = "E2E Price Shelf";
const SNACKS = "E2E Price Snacks";
const switches = ["products.view", "pricelist.view"];

test.describe.configure({ mode: "serial" });

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

let shelfId = "";
let teaCode = "";
let noPriceCode = "";
let deletedSizeCode = "";
let goneCode = "";
let companyName = "";
let linkWasOn = false;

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

async function link(): Promise<{ token: string; is_on: boolean }> {
  const { data } = await db.from("price_list_link").select("token, is_on").single<{ token: string; is_on: boolean }>();
  return data!;
}

/** The side menu (laptop): Reports opened. */
async function reportsMenu(page: Page) {
  const menu = page.getByRole("navigation", { name: "Main menu" }).filter({ visible: true }).first();
  const reports = menu.getByRole("button", { name: "Reports" });
  if ((await reports.getAttribute("aria-expanded")) !== "true") await reports.click();
  await expect(menu.getByRole("link", { name: "Overview", exact: true })).toBeVisible();
  return menu;
}

/** The files inside a .zip (an .xlsx), by name. Stored or deflated, read from the central directory. */
function unzip(bytes: Buffer): Map<string, string> {
  const files = new Map<string, string>();
  let end = bytes.length - 22;
  while (end >= 0 && bytes.readUInt32LE(end) !== 0x06054b50) end -= 1;
  if (end < 0) throw new Error("Not a zip file.");
  const count = bytes.readUInt16LE(end + 10);
  let at = bytes.readUInt32LE(end + 16);
  for (let i = 0; i < count; i += 1) {
    const method = bytes.readUInt16LE(at + 10);
    const size = bytes.readUInt32LE(at + 20);
    const nameLength = bytes.readUInt16LE(at + 28);
    const extraLength = bytes.readUInt16LE(at + 30);
    const commentLength = bytes.readUInt16LE(at + 32);
    const local = bytes.readUInt32LE(at + 42);
    const name = bytes.toString("utf8", at + 46, at + 46 + nameLength);
    const start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
    const raw = bytes.subarray(start, start + size);
    files.set(name, (method === 8 ? inflateRawSync(raw) : raw).toString("utf8"));
    at += 46 + nameLength + extraLength + commentLength;
  }
  return files;
}

const unescape = (text: string) =>
  text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

/** The first sheet of an .xlsx as rows of cell texts (numbers as written, e.g. "300"). */
function sheetRows(file: string): string[][] {
  const parts = unzip(readFileSync(file));
  const shared = [...(parts.get("xl/sharedStrings.xml") ?? "").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) =>
    unescape([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join("")),
  );
  const sheet = parts.get("xl/worksheets/sheet1.xml") ?? "";
  return [...sheet.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)].map((row) =>
    [...row[1].matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)].map((cell) => {
      const type = /t="(\w+)"/.exec(cell[1])?.[1];
      const body = cell[2] ?? "";
      if (type === "inlineStr") return unescape([...body.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join(""));
      const value = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1] ?? "";
      return type === "s" ? shared[Number(value)] : unescape(value);
    }),
  );
}

test.beforeAll(async () => {
  await clearTestRows(db);
  for (const key of switches) await setStaffSwitch(key, null);
  linkWasOn = (await link()).is_on;
  const { data: company } = await db.from("company_settings").select("company_name").single<{ company_name: string | null }>();
  companyName = company?.company_name ?? "PasalPal";

  const { data: shelf } = await db.rpc("pick_or_add_category", { p_name: SHELF });
  const { data: snacks } = await db.rpc("pick_or_add_category", { p_name: SNACKS });
  shelfId = (shelf as { id: string }).id;
  // The shelf borrows a real category's picture (the row only; the file stays
  // where it is), so the tea row has one in the print sheet.
  const { data: pictured } = await db.from("categories").select("photo_path")
    .not("photo_path", "is", null).is("deleted_at", null).neq("id", shelfId).limit(1).single<{ photo_path: string }>();
  if (!pictured) throw new Error("No category picture to borrow.");
  await db.from("categories").update({ photo_path: pictured.photo_path }).eq("id", shelfId);
  const { data: made } = await db.from("products")
    .insert([
      { name: TEA, category_id: shelfId },
      { name: GONE, category_id: shelfId },
      { name: NEPALI, category_id: (snacks as { id: string }).id },
    ])
    .select("id, name");
  const idOf = (name: string) => (made as { id: string; name: string }[]).find((p) => p.name === name)!.id;
  const { data: sizes } = await db.from("product_variants")
    .insert([
      { product_id: idOf(TEA), size: "500g", unit: "packet", sort: 0, mrp_paisa: 30000, price_paisa: 28000, qty_prices: [{ qty: 2, price: 54000 }] },
      // An MRP but no selling price: the counter can't sell it, so it's not listed.
      { product_id: idOf(TEA), size: "1kg", unit: "packet", sort: 1, mrp_paisa: 52000, price_paisa: null },
      // Priced, but deleted.
      { product_id: idOf(TEA), size: "250g", unit: "packet", sort: 2, mrp_paisa: 16000, price_paisa: 15000, deleted_at: new Date().toISOString() },
      { product_id: idOf(GONE), size: "1L", unit: "bottle", sort: 0, mrp_paisa: 9000, price_paisa: 8500 },
      { product_id: idOf(NEPALI), size: "100g", unit: "packet", sort: 0, mrp_paisa: 5000, price_paisa: 5000 },
    ], { defaultToNull: false })
    .select("code, size, product_id");
  if (!sizes) throw new Error("Couldn't add the test sizes.");
  const list = sizes as { code: string; size: string; product_id: string }[];
  const codeOf = (product: string, size: string) => list.find((s) => s.product_id === idOf(product) && s.size === size)!.code;
  teaCode = codeOf(TEA, "500g");
  noPriceCode = codeOf(TEA, "1kg");
  deletedSizeCode = codeOf(TEA, "250g");
  goneCode = codeOf(GONE, "1L");
  // A deleted product: its priced size is left out too.
  await db.from("products").update({ deleted_at: new Date().toISOString() }).eq("id", idOf(GONE));
});

test.afterAll(async () => {
  // Put the link back as it was (a failed run must not leave it on).
  await db.from("price_list_link").update({ is_on: linkWasOn }).eq("id", true);
  await clearTestRows(db);
  for (const key of switches) await setStaffSwitch(key, null);
});

test.describe("laptop", () => {
  test.skip(({ isMobile }) => isMobile, "Run once, on the laptop.");

  test("the list from the menu: discount, deal, left-out sizes and the category filter", async ({ page }) => {
    await logInAsAdmin(page);
    const menu = await reportsMenu(page);
    await menu.getByRole("link", { name: "Price list", exact: true }).click();
    await expect(page).toHaveURL("/reports/price-list");
    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { name: "Price list", level: 1 })).toBeAttached();

    const tea = main.getByRole("row").filter({ hasText: TEA });
    await expect(tea).toHaveCount(1);
    await expect(tea).toContainText("500g");
    await expect(tea).toContainText(teaCode);
    await expect(tea.getByRole("cell", { name: "Rs 300", exact: true })).toBeVisible();
    await expect(tea.getByRole("cell", { name: "Rs 280", exact: true })).toBeVisible();
    await expect(tea.getByRole("cell", { name: "Rs 20 (6.7%)", exact: true })).toBeVisible();
    await expect(tea.getByRole("cell", { name: "2 for Rs 540", exact: true })).toBeVisible();
    await expect(main.getByRole("row").filter({ hasText: NEPALI })).toHaveCount(1);
    // Left out: MRP without a price, a deleted size, a deleted product.
    for (const code of [noPriceCode, deletedSizeCode, goneCode]) await expect(main.getByText(code)).toHaveCount(0);
    await expect(main.getByText(GONE)).toHaveCount(0);

    // A category narrows the list and the address.
    await main.getByRole("navigation", { name: "Categories" }).getByRole("link", { name: new RegExp(SHELF) }).click();
    await expect(page).toHaveURL(`/reports/price-list?category=${shelfId}`);
    await expect(main.getByRole("row").filter({ hasText: NEPALI })).toHaveCount(0);
    await expect(main.getByRole("row").filter({ hasText: TEA })).toHaveCount(1);
    await expect(main.getByRole("columnheader", { name: `${SHELF} (1)` })).toBeVisible();

    if (shots) {
      await page.goto("/reports/price-list?q=E2E");
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.waitForLoadState("networkidle");
      await page.screenshot({ path: `${shots}/final-price-list-laptop.png`, fullPage: true });
      await page.setViewportSize({ width: 1280, height: 720 });
    }
  });

  test("Download Excel: the file name, the row with MRP 300 and the Nepali name", async ({ page }) => {
    await logInAsAdmin(page);
    await page.goto("/reports/price-list");
    const main = page.getByRole("main");
    await main.getByRole("searchbox").fill("E2E");
    await expect(page).toHaveURL("/reports/price-list?q=E2E");
    await expect(main.getByRole("row").filter({ hasText: NEPALI })).toHaveCount(1);

    const [download] = await Promise.all([
      page.waitForEvent("download"),
      main.getByRole("link", { name: "Download Excel" }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/^price-list-\d{4}-\d{2}-\d{2}\.xlsx$/);
    expect(download.url()).toContain("/reports/price-list/download?q=E2E");
    const rows = sheetRows(await download.path());
    expect(rows[0][0]).toBe(companyName);
    const tea = rows.find((r) => r[1] === TEA);
    expect(tea).toEqual([SHELF, TEA, "500g", teaCode, "300", "280", "20", "6.7", "2 for Rs 540"]);
    expect(rows.find((r) => r[1] === NEPALI)?.slice(0, 6)).toEqual([SNACKS, NEPALI, "100g", expect.any(String), "50", "50"]);
    // Only what the search picks; never the left-out sizes.
    expect(rows.slice(5).every((r) => r.join(" ").toLowerCase().includes("e2e"))).toBe(true);
    expect(rows.flat()).not.toContain(noPriceCode);
    expect(rows.flat()).not.toContain(GONE);
  });

  test("Download PDF: the print sheet alone, with the company line and the row", async ({ page }) => {
    await logInAsAdmin(page);
    await page.goto("/reports/price-list?q=E2E");
    const main = page.getByRole("main");
    await expect(main.getByRole("row").filter({ hasText: TEA })).toHaveCount(1);

    // The hidden sheet's pictures are lazy, so they cost nothing until someone
    // prints (one the list on screen already shows comes from memory).
    const sheet = page.locator("#price-list-print");
    const picture = sheet.locator("tr", { hasText: TEA }).locator("img");
    await expect(picture).toHaveJSProperty("loading", "lazy");

    // The button loads them, then opens the print window.
    await page.evaluate(() => {
      window.print = () => document.body.setAttribute("data-printed", "yes");
    });
    await main.getByRole("button", { name: "Download PDF" }).click();
    await expect(page.locator("body")).toHaveAttribute("data-printed", "yes");
    await expect(picture).toHaveJSProperty("loading", "eager");
    expect(await picture.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);

    await expect(sheet).toBeHidden();
    await page.emulateMedia({ media: "print" });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByText(companyName, { exact: true })).toBeVisible();
    await expect(sheet.getByText("Search: “E2E”")).toBeVisible();
    const row = sheet.getByRole("row").filter({ hasText: TEA });
    await expect(row).toContainText("Rs 300");
    await expect(row).toContainText("Rs 280");
    await expect(row).toContainText("Rs 20 (6.7%)");
    await expect(row).toContainText("2 for Rs 540");
    await expect(sheet.getByText(NEPALI)).toBeVisible();
    await expect(main).toBeHidden();
    for (const nav of await page.getByRole("navigation", { name: "Main menu" }).all()) await expect(nav).toBeHidden();
    if (shots) {
      await page.screenshot({ path: `${shots}/final-price-list-print.png`, fullPage: true });
      await page.pdf({ path: `${shots}/final-price-list.pdf`, preferCSSPageSize: true });
    }
    await page.emulateMedia({ media: "screen" });
    await expect(main).toBeVisible();
  });

  test("the public link: on, open logged out and logged in, a new link, then off", async ({ page, browser }) => {
    await logInAsAdmin(page);
    await page.goto("/reports/price-list");
    const main = page.getByRole("main");

    // Off at first: Share is off too.
    if ((await link()).is_on) {
      await main.getByRole("region", { name: "Public link: On" }).getByRole("button", { name: "Switch off" }).click();
    }
    const off = main.getByRole("region", { name: "Public link: Off" });
    await expect(off).toBeVisible();
    await expect(main.getByRole("button", { name: "Share" })).toBeDisabled();
    await off.getByRole("button", { name: "Switch on" }).click();
    const on = main.getByRole("region", { name: "Public link: On" });
    await expect(on).toBeVisible();
    await expect(main.getByRole("button", { name: "Share" })).toBeEnabled();
    const first = await link();
    expect(first.is_on).toBe(true);
    expect(first.token).toMatch(/^[0-9a-f]{64}$/);
    const oldAddress = `/p/price-list/${first.token}`;

    // Logged out: the list, with no menu.
    const visitor = await (await browser.newContext()).newPage();
    const opened = await visitor.goto(oldAddress);
    expect(opened?.status()).toBe(200);
    expect(opened?.headers()["cache-control"]).toContain("no-store");
    await expect(visitor).toHaveTitle("Price list · PasalPal");
    const list = visitor.getByRole("main");
    await expect(list.getByRole("row").filter({ hasText: TEA })).toContainText("Rs 20 (6.7%)");
    await expect(list.getByRole("row").filter({ hasText: NEPALI })).toHaveCount(1);
    await expect(list.getByText(noPriceCode)).toHaveCount(0);
    await expect(visitor.getByRole("navigation", { name: "Main menu" })).toHaveCount(0);
    await expect(visitor.getByRole("button", { name: "Share" })).toHaveCount(0);
    const file = await visitor.request.get(`${oldAddress}/download?q=E2E`);
    expect(file.status()).toBe(200);
    expect(file.headers()["content-disposition"]).toMatch(/filename="price-list-\d{4}-\d{2}-\d{2}\.xlsx"/);
    // Nepali words with ?lang=ne.
    await visitor.goto(`${oldAddress}?lang=ne`);
    await expect(list.getByRole("row").filter({ hasText: NEPALI })).toHaveCount(1);
    await expect(visitor).toHaveTitle("मूल्य सूची · PasalPal");
    if (shots) {
      await visitor.goto(`${oldAddress}?q=E2E`);
      await visitor.setViewportSize({ width: 1440, height: 1000 });
      await visitor.waitForLoadState("networkidle");
      await visitor.screenshot({ path: `${shots}/final-public-laptop.png`, fullPage: true });
      await visitor.setViewportSize({ width: 390, height: 844 });
      await visitor.screenshot({ path: `${shots}/final-public-phone.png`, fullPage: true });
      await visitor.setViewportSize({ width: 1280, height: 720 });
    }

    // A logged-in staff member is not sent away from it.
    const staff = await logInAsStaff(browser);
    await staff.goto(oldAddress);
    await expect(staff).toHaveURL(oldAddress);
    await expect(staff.getByRole("main").getByRole("row").filter({ hasText: TEA })).toHaveCount(1);

    // A new link: the old one stops at once (page and download); the link stays on.
    await on.getByRole("button", { name: "Make a new link" }).click();
    const dialog = page.getByRole("dialog", { name: "Make a new link?" });
    await expect(dialog).toContainText("The old link will stop working and the new one will be switched on.");
    await dialog.getByRole("button", { name: "Make a new one" }).click();
    await expect(dialog).toBeHidden();
    await expect.poll(async () => (await link()).token).not.toBe(first.token);
    await expect(on).toBeVisible();
    const fresh = await link();
    expect(fresh.is_on).toBe(true);
    const newAddress = `/p/price-list/${fresh.token}`;

    const dead = await visitor.goto(oldAddress);
    expect(dead?.status()).toBe(404);
    expect(dead?.headers()["cache-control"]).toContain("no-store");
    await expect(visitor.getByRole("heading", { name: "This price list link is not available" })).toBeVisible();
    await expect(visitor.getByText(TEA)).toHaveCount(0);
    const deadFile = await visitor.request.get(`${oldAddress}/download`);
    expect(deadFile.status()).toBe(404);
    expect(await deadFile.text()).toBe("This price list link is not available");
    await staff.goto(oldAddress);
    await expect(staff.getByRole("heading", { name: "This price list link is not available" })).toBeVisible();

    expect((await visitor.goto(newAddress))?.status()).toBe(200);
    await expect(visitor.getByRole("main").getByRole("row").filter({ hasText: TEA })).toHaveCount(1);

    // Switched off: the new address stops at once too.
    await on.getByRole("button", { name: "Switch off" }).click();
    await expect(off).toBeVisible();
    expect((await link()).is_on).toBe(false);
    expect((await visitor.goto(newAddress))?.status()).toBe(404);
    await expect(visitor.getByRole("heading", { name: "This price list link is not available" })).toBeVisible();
    expect((await visitor.request.get(`${newAddress}/download`)).status()).toBe(404);

    // A wrong address looks the same.
    expect((await visitor.goto(`/p/price-list/${"0".repeat(64)}`))?.status()).toBe(404);
    expect((await visitor.goto("/p/price-list/not-a-token"))?.status()).toBe(404);
    await expect(visitor.getByRole("heading", { name: "This price list link is not available" })).toBeVisible();
    await visitor.goto("/p/price-list/not-a-token?lang=ne");
    await expect(visitor).toHaveTitle("मूल्य सूची · PasalPal");
    await expect(visitor.getByRole("heading", { name: "यो मूल्य सूचीको लिङ्क उपलब्ध छैन" })).toBeVisible();

    // Any other /p/ address is an app address: logged out, it goes to the login page.
    const other = await visitor.request.get("/p/price-list", { maxRedirects: 0 });
    expect([302, 303, 307]).toContain(other.status());
    expect(other.headers().location).toMatch(/\/login\?next=%2Fp%2Fprice-list$/);

    // Logged out, the staff download goes to the login page.
    const away = await visitor.request.get("/reports/price-list/download", { maxRedirects: 0 });
    expect([302, 303, 307]).toContain(away.status());
    expect(away.headers().location).toMatch(/\/login\?next=%2Freports%2Fprice-list%2Fdownload/);
  });

  test("staff need See and download the price list; only Prem Sir has the link switches", async ({ browser }) => {
    // The link off, whatever ran before (afterAll puts back how it was found).
    const { error } = await db.from("price_list_link").update({ is_on: false }).eq("id", true);
    if (error) throw new Error(`Couldn't switch the link off: ${error.message}`);
    expect((await link()).is_on).toBe(false);
    await setStaffSwitch("products.view", true);
    await setStaffSwitch("pricelist.view", false);
    const page = await logInAsStaff(browser);
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    const menu = await reportsMenu(page);
    await expect(menu.getByRole("link", { name: "Price list" })).toHaveCount(0);
    await page.goto("/reports/price-list");
    await expect(page.getByText("This page could not be found.")).toBeVisible();
    await expect(page.getByText(TEA)).toHaveCount(0);
    const refused = await page.request.get("/reports/price-list/download");
    expect(refused.status()).toBe(403);
    expect(await refused.text()).toBe("You don't have permission to download the price list.");

    await setStaffSwitch("pricelist.view", true);
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    await expect((await reportsMenu(page)).getByRole("link", { name: "Price list" })).toBeVisible();
    await page.goto("/reports/price-list?q=E2E");
    const main = page.getByRole("main");
    await expect(main.getByRole("row").filter({ hasText: TEA })).toHaveCount(1);
    await expect(main.getByRole("status").filter({ hasText: "Prem Sir hasn't switched on the public link yet" })).toBeVisible();
    await expect(main.getByRole("button", { name: "Switch on" })).toHaveCount(0);
    await expect(main.getByRole("button", { name: "Switch off" })).toHaveCount(0);
    await expect(main.getByRole("button", { name: "Make a new link" })).toHaveCount(0);
    await expect(main.getByRole("button", { name: "Share" })).toBeDisabled();
    const allowed = await page.request.get("/reports/price-list/download?q=E2E");
    expect(allowed.status()).toBe(200);
  });
});

test("phone: the list with pictures under category headings", async ({ page, isMobile }) => {
  test.skip(!isMobile, "The phone's list.");
  await logInAsAdmin(page);
  await page.goto("/reports/price-list?q=E2E");
  const main = page.getByRole("main");
  const shelf = main.getByRole("region", { name: SHELF });
  await expect(shelf.getByRole("heading", { name: `${SHELF} (1)` })).toBeVisible();
  const tea = shelf.getByRole("listitem").filter({ hasText: `${TEA} · 500g` });
  await expect(tea).toBeVisible();
  await expect(tea).toContainText("Rs 280");
  await expect(tea).toContainText("MRP Rs 300");
  await expect(tea).toContainText("Discount Rs 20 (6.7%)");
  await expect(tea).toContainText("2 for Rs 540");
  await expect(main.getByRole("region", { name: SNACKS }).getByRole("listitem").filter({ hasText: NEPALI })).toBeVisible();
  // The laptop table is hidden on a phone.
  await expect(main.getByRole("table")).toBeHidden();
  await expect(main.getByText(noPriceCode)).toHaveCount(0);
  if (shots) {
    await page.waitForLoadState("networkidle");
    await page.screenshot({ path: `${shots}/final-price-list-phone.png`, fullPage: true });
  }
});
