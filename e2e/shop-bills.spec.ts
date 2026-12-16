import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { moneyCard } from "../src/lib/format";
import { clearTestRows } from "./test-rows";

// Selling to shops (Phase 2, step A). T34: setting prices and credit.
//   - Prem Sir gives a shop its own 28% and credit of Rs 20,000 for 30 days;
//     the card shows them after a reload. Credit on with an empty limit is
//     refused and keeps what was typed.
//   - A size's price for shops is saved; one above MRP is refused.
//   - Someone with only "Collect cash" (an accountant) opens an external shop
//     from Branches but can't change it: no Add, Edit, papers or Change.
// T35: making a bill for a shop (its own shop, product and stock).
//   - The Success story: 10 Harpic at Rs 150, Rs 500 cash, Rs 1,000 baki;
//     Company has 10 fewer and the shop owes Rs 1,000 (laptop and phone).
//   - Over the limit: stopped with the amount; Prem Sir ticks Allow and it
//     saves; a manager without "Manage shop credit" gets no tick.
//   - A late shop: the red warning, and the bill still saves.
//   - The price changes while the bill is open: refused with the new total,
//     the items stay, and Save again works (Review Focus 3).
//   - The answer to Save is lost: Save again opens the same bill, one in the
//     database (Review Focus 1).
//   - Two bills at once, each inside the limit but not both: one saves, the
//     other is over the limit (Review Focus 2).
//   - Someone with only "Make sales" has no New bill and no access.
// T36: the two papers (window.print is counted, not opened).
//   - Saving prints 2 Bills and 2 Slips once, not COPY; the slip has no price.
//   - A reload doesn't print again.
//   - A reprint says COPY and keeps the old baki after a later payment.
//   - 40 items make a PDF of more than one page (laptop).
// T37: what a shop owes, and its payments (each test has its own shop, per screen size).
//   - A later payment clears the oldest bill first: owes 7,500, pays 5,000, owes 2,500.
//   - More than it owes is refused, and what was typed stays.
//   - A wrong payment is cancelled, and its bills are owed again.
//   - A cancelled bill's money: "We owe this shop", the next bill uses it, the rest is given back.
//   - A switched-off shop has no New bill but takes a payment.
// T38: sold and received are two numbers.
//   - Sales, today: a Rs 1,500 bill with Rs 500 paid adds 1,500 to Total Sales,
//     500 to Received and 1,000 to Shops owe us; a later cheque adds to
//     Received only. Payment Methods adds up to Received.
//   - The bills filter: All / Counter / Shops, with the shop and its state.
//   - The Dashboard's Shops owe us card opens the shops that owe.
// Shops are never deleted and names never freed: each run has its own names,
// and clearTestRows() switches them off.

const adminEmail = process.env.E2E_ADMIN_EMAIL ?? "";
const adminPassword = process.env.E2E_ADMIN_PASSWORD ?? "";
const staffEmail = "e2e-staff@pasalpal.test";

test.describe.configure({ mode: "serial" });

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const run = Date.now().toString(36);
const shopName = `E2E Sharma Kirana ${run}`;
const product = `E2E Harpic ${run}`;
const switches = ["cash.collect", "shops.manage", "prices.edit", "shops.credit", "sales.cancel", "sales.view_all", "shops.sell"];
let shopId = "";
let productId = "";
const billShop = `E2E Bill Shop ${run}`;
const billItem = `E2E Harpic Bill ${run} · 500ml`;
let billShopId = "";
let billSizeId = "";
let companyId = "";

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

test.beforeAll(async () => {
  await clearTestRows(db);
  const { data: shop, error } = await db.from("shops")
    .insert({ kind: "external", name: shopName, contact_name: "Ram Sharma", phone: "9800000000" }).select("id").single<{ id: string }>();
  if (error) throw new Error(`Couldn't add the test shop: ${error.message}`);
  shopId = shop!.id;
  const { data: cat } = await db.rpc("pick_or_add_category", { p_name: "E2E Shop Shelf" });
  const { data: made } = await db.from("products").insert({ name: product, category_id: (cat as { id: string }).id }).select("id").single<{ id: string }>();
  productId = made!.id;
  await db.from("product_variants").insert({ product_id: productId, size: "500ml", unit: "bottle", sort: 0, mrp_paisa: 20000, price_paisa: 20000 });

  // T35's own: a shop at 25% with Rs 20,000 credit for 30 days, and 40 Harpic at Company.
  const { data: bs, error: bsError } = await db.from("shops").insert({
    kind: "external", name: billShop, contact_name: "Hari Sharma", phone: "9800000001",
    price_pct: 25, credit_on: true, credit_limit_paisa: 2000000, credit_days: 30,
  }).select("id").single<{ id: string }>();
  if (bsError) throw new Error(`Couldn't add the bill shop: ${bsError.message}`);
  billShopId = bs!.id;
  const { data: bp } = await db.from("products").insert({ name: `E2E Harpic Bill ${run}`, category_id: (cat as { id: string }).id }).select("id").single<{ id: string }>();
  const { data: size } = await db.from("product_variants")
    .insert({ product_id: bp!.id, size: "500ml", unit: "bottle", sort: 0, mrp_paisa: 20000, price_paisa: 20000 }).select("id").single<{ id: string }>();
  billSizeId = size!.id;
  const { data: places } = await db.from("locations").select("id, kind").is("deleted_at", null);
  companyId = ((places ?? []) as { id: string; kind: string }[]).find((p) => p.kind === "warehouse")!.id;
  const { error: inError } = await db.from("stock_movements").insert({ location_id: companyId, variant_id: billSizeId, qty: 40, kind: "in" });
  if (inError) throw new Error(inError.message);
});

test.afterAll(async () => {
  await clearTestRows(db);
  for (const key of switches) await setStaffSwitch(key, null);
});

test("Prem Sir sets a shop's price and credit", async ({ page, isMobile }) => {
  test.skip(isMobile, "T34's checks run once, on the laptop.");
  await logInAsAdmin(page);
  await page.goto(`/branches/${shopId}`);
  const card = page.locator("section").filter({ has: page.getByRole("heading", { name: "Price and credit", level: 2 }) });
  await expect(card.getByText("The normal price: 25% off MRP, as every other shop")).toBeVisible();
  await expect(card.getByText("Off", { exact: true })).toBeVisible();

  await card.getByRole("button", { name: "Change" }).click();
  const dialog = page.getByRole("dialog", { name: "Price and credit" });
  await dialog.getByRole("radio", { name: /Its own percentage/ }).check();
  await dialog.getByRole("textbox", { name: "% off MRP" }).fill("28");

  // Credit on: the days start at 30, the limit empty. Saving that is refused, and nothing typed is lost.
  await dialog.getByRole("switch", { name: "Credit (baki)" }).click();
  await expect(dialog.getByLabel("Days to pay")).toHaveValue("30");
  await expect(dialog.getByLabel("Limit (Rs)")).toHaveValue("");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByText("Type a limit in rupees, and 1 to 365 days to pay.")).toBeVisible();
  await expect(dialog.getByRole("textbox", { name: "% off MRP" })).toHaveValue("28");
  await expect(dialog.getByRole("switch", { name: "Credit (baki)" })).toHaveAttribute("aria-checked", "true");

  await dialog.getByLabel("Limit (Rs)").fill("20,000");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();

  await page.reload();
  await expect(card.getByText("Its own: 28% off MRP")).toBeVisible();
  await expect(card.getByText("Up to Rs 20,000, 30 days to pay")).toBeVisible();
  const { data: saved } = await db.from("shops").select("price_pct, credit_on, credit_limit_paisa, credit_days").eq("id", shopId).single();
  expect(saved).toEqual({ price_pct: 28, credit_on: true, credit_limit_paisa: 2000000, credit_days: 30 });
});

test("a price for shops on a product", async ({ page, isMobile }) => {
  test.skip(isMobile, "T34's checks run once, on the laptop.");
  await logInAsAdmin(page);
  await page.goto(`/inventory/products/${productId}/edit`);
  const size = page.locator("form ol > li").first();
  await size.locator("summary").filter({ hasText: "More:" }).first().click();
  const box = size.getByLabel("Price for shops (optional)");
  await expect(size.getByText("Empty: 25% off MRP, Rs 150. Every shop pays this price.")).toBeVisible();

  // Above MRP: refused, and the fold stays open on the problem.
  await box.fill("201");
  await page.getByRole("button", { name: "Save product" }).click();
  await expect(size.getByText("The price for shops can't be above the MRP.")).toBeVisible();
  await expect(box).toHaveValue("201");

  await box.fill("155");
  await page.getByRole("button", { name: "Save product" }).click();
  await expect(page.getByRole("main").getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  const { data } = await db.from("product_variants").select("shop_price_paisa").eq("product_id", productId).is("deleted_at", null).single();
  expect(data).toEqual({ shop_price_paisa: 15500 });

  await page.goto(`/inventory/products/${productId}/edit`);
  await size.locator("summary").filter({ hasText: "More:" }).first().click();
  await expect(size.getByLabel("Price for shops (optional)")).toHaveValue("155");
});

test("an accountant opens a shop but can't change it", async ({ browser, isMobile }) => {
  test.skip(isMobile, "T34's checks run once, on the laptop.");
  for (const key of switches) await setStaffSwitch(key, key === "cash.collect");
  const page = await logInAsStaff(browser);

  // Branches is in the menu, with external shops only and no Add.
  await page.goto("/branches");
  await expect(page.getByRole("heading", { level: 1, name: "Branches" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Add Branch" })).toHaveCount(0);
  await page.getByRole("main").getByRole("link", { name: shopName }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: shopName })).toBeVisible();

  const card = page.locator("section").filter({ has: page.getByRole("heading", { name: "Price and credit", level: 2 }) });
  await expect(card.getByText("Its own: 28% off MRP")).toBeVisible();
  await expect(card.getByRole("button", { name: "Change" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Edit" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Documents" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Switch off" })).toHaveCount(0);

  // The edit page is closed to them too.
  await page.goto(`/branches/${shopId}/edit`);
  await expect(page.getByText("You can't see branches.", { exact: false })).toBeVisible();
  await expect(page.getByLabel("Name", { exact: true })).toHaveCount(0);
  await page.context().close();
});

// ---------------------------------------------------------------- T35: making a bill

const stockLeft = async () => {
  const { data } = await db.from("stock_movements").select("qty").eq("location_id", companyId).eq("variant_id", billSizeId);
  return ((data ?? []) as { qty: number }[]).reduce((sum, r) => sum + r.qty, 0);
};
const liveBills = async () => {
  const { count } = await db.from("sales").select("id", { count: "exact", head: true }).eq("shop_id", billShopId).is("cancelled_at", null);
  return count ?? 0;
};
/** What the shop owes, read as Prem Sir would (shop_balances() needs a login). */
let adminApi: SupabaseClient | null = null;
async function owes(): Promise<number> {
  if (!adminApi) {
    adminApi = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } });
    await adminApi.auth.signInWithPassword({ email: adminEmail, password: adminPassword });
  }
  const { data, error } = await adminApi.rpc("shop_balances", { p_shop: billShopId });
  if (error) throw new Error(error.message);
  return Number((data as { owes_paisa: number }[])[0].owes_paisa);
}
const setShop = (row: Record<string, unknown>) => db.from("shops").update(row).eq("id", billShopId);

/** Opens the new bill for the test shop and puts `qty` of the test Harpic on it. */
async function startBill(page: Page, qty: number) {
  await page.goto(`/sales/shop/new?shop=${billShopId}`);
  await expect(page.getByRole("heading", { level: 1, name: "New bill for a shop" })).toBeVisible();
  await page.getByRole("searchbox", { name: "Items" }).fill(`E2E Harpic Bill ${run}`);
  await page.getByRole("list", { name: "Items found" }).getByRole("button", { name: new RegExp(`E2E Harpic Bill ${run}`) }).click();
  const box = page.getByRole("textbox", { name: `Pieces of ${billItem}` });
  await box.fill(String(qty));
  await box.press("Enter");
  await expect(box).toHaveValue(String(qty));
}
const saveButton = (page: Page) => page.getByRole("button", { name: "Save and print" });

test("the office sells 10 to a shop, part cash, part baki", async ({ page }) => {
  await logInAsAdmin(page);
  await page.goto(`/branches/${billShopId}`);
  await page.getByRole("link", { name: "New bill" }).click();
  await expect(page).toHaveURL(new RegExp(`/sales/shop/new\\?shop=${billShopId}`));
  await startBill(page, 10);

  const bill = page.getByRole("region", { name: "Bill (1 items, 10 pieces)" });
  await expect(page.getByText("25% off MRP").filter({ visible: true }).first()).toBeVisible();
  await bill.getByRole("textbox", { name: "Amount (Rs)" }).fill("500");
  await expect(bill.getByText("Rs 1,500", { exact: true })).toBeVisible();
  await expect(bill.getByText(/^Baki \(pay by/)).toBeVisible();
  await expect(bill.getByText("Rs 1,000", { exact: true }).first()).toBeVisible();
  await page.getByRole("textbox", { name: "Goods taken by (optional)" }).fill("Ram Thapa, driver");

  const before = await stockLeft();
  await saveButton(page).click();
  await expect(page).toHaveURL(/\/sales\/S\d{4,}(\?print=1)?$/, { timeout: 45_000 });
  expect(await stockLeft()).toBe(before - 10);
  expect(await owes()).toBe(100000);
  const code = page.url().match(/S\d+/)![0];
  const { data: sale } = await db.from("sales").select("total_paisa, delivered_by, customer_name").eq("code", code).single();
  expect(sale).toEqual({ total_paisa: 150000, delivered_by: "Ram Thapa, driver", customer_name: billShop });
});

test("over the limit", async ({ page, browser, isMobile }) => {
  test.skip(isMobile, "Run once, on the laptop.");
  const owed = await owes();
  await setShop({ credit_limit_paisa: owed + 50000 }); // Rs 500 of room
  await logInAsAdmin(page);
  await startBill(page, 10); // Rs 1,500 of baki: Rs 1,000 over
  await expect(page.getByText(/^Rs 1,000 over the limit\..*or allow it\.$/)).toBeVisible();
  await expect(saveButton(page)).toBeDisabled();
  await page.getByRole("checkbox", { name: /Allow over the limit/ }).check();
  await saveButton(page).click();
  await expect(page).toHaveURL(/\/sales\/S\d{4,}(\?print=1)?$/, { timeout: 45_000 });
  const { data } = await db.from("sales").select("over_limit_by").eq("code", page.url().match(/S\d+/)![0]).single<{ over_limit_by: string | null }>();
  expect(data?.over_limit_by).not.toBeNull();

  // A manager: may sell to shops, may not allow it.
  for (const key of switches) await setStaffSwitch(key, key === "shops.sell");
  const staff = await logInAsStaff(browser);
  await startBill(staff, 1);
  await expect(staff.getByText(/over the limit\..*Take at least Rs [\d,]+ now\.$/)).toBeVisible();
  await expect(staff.getByRole("checkbox", { name: /Allow over the limit/ })).toHaveCount(0);
  await expect(saveButton(staff)).toBeDisabled();
  await staff.context().close();
  await setShop({ credit_limit_paisa: 2000000 });
});

test("a late shop", async ({ page, isMobile }) => {
  test.skip(isMobile, "Run once, on the laptop.");
  await setShop({ credit_limit_paisa: 2000000 });
  // An old bill, 15 days past its "pay by" date.
  const { data: me } = await db.from("profiles").select("id").eq("email", adminEmail).single<{ id: string }>();
  const due = new Date(Date.now() - 15 * 86400_000).toISOString().slice(0, 10);
  const { data: old, error } = await db.from("sales").insert({
    location_id: companyId, subtotal_paisa: 30000, discount_paisa: 0, total_paisa: 30000, vat_charged: false, vat_paisa: 0, change_paisa: 0,
    customer_name: billShop, sold_by: me!.id, shop_id: billShopId, credit_days: 30, due_on: due, from_account_paisa: 0,
  }).select("code").single<{ code: string }>();
  if (error) throw new Error(error.message);

  await logInAsAdmin(page);
  await startBill(page, 1);
  await expect(page.getByRole("note").filter({ hasText: `bill ${old!.code}` })).toContainText("You can still make this bill.");
  const bills = await liveBills();
  await saveButton(page).click();
  await expect(page).toHaveURL(/\/sales\/S\d{4,}(\?print=1)?$/, { timeout: 45_000 });
  expect(await liveBills()).toBe(bills + 1);
});

test("the price changes while the bill is open", async ({ page, isMobile }) => {
  test.skip(isMobile, "Run once, on the laptop.");
  await setShop({ price_pct: 25, credit_limit_paisa: 2000000 });
  await logInAsAdmin(page);
  await startBill(page, 1);
  const bill = page.getByRole("region", { name: "Bill (1 items, 1 pieces)" });
  await expect(bill.getByText("Rs 150", { exact: true }).first()).toBeVisible();

  await setShop({ price_pct: 28 });
  await saveButton(page).click();
  await expect(page.getByText("Prices changed while the bill was open. The new total is Rs 144.")).toBeVisible({ timeout: 45_000 });
  await expect(page.getByRole("textbox", { name: `Pieces of ${billItem}` })).toHaveValue("1");
  await expect(page.getByText("28% off MRP").filter({ visible: true }).first()).toBeVisible();
  await saveButton(page).click();
  await expect(page).toHaveURL(/\/sales\/S\d{4,}(\?print=1)?$/, { timeout: 45_000 });
  const { data } = await db.from("sales").select("total_paisa").eq("code", page.url().match(/S\d+/)![0]).single();
  expect(data).toEqual({ total_paisa: 14400 });
  await setShop({ price_pct: 25 });
});

test("saved twice", async ({ page, isMobile }) => {
  test.skip(isMobile, "Run once, on the laptop.");
  await logInAsAdmin(page);
  await startBill(page, 1);
  const bills = await liveBills();

  // The save reaches the server, but its answer never comes back.
  await page.route("**/sales/shop/new**", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    await route.fetch();
    await route.abort();
  });
  await saveButton(page).click();
  await expect(page.getByText(/^Couldn't save\. Check the internet and press Save again/)).toBeVisible({ timeout: 45_000 });
  expect(await liveBills()).toBe(bills + 1);

  await page.unrouteAll({ behavior: "wait" });
  await saveButton(page).click();
  await expect(page).toHaveURL(/\/sales\/S\d{4,}(\?print=1)?$/, { timeout: 45_000 });
  expect(await liveBills()).toBe(bills + 1);
});

test("a lost answer, then another shop: Save makes that shop's bill", async ({ page, isMobile }) => {
  test.skip(isMobile, "Run once, on the laptop.");
  // The other test shop, on credit so no payment is needed.
  await db.from("shops").update({ credit_on: true, credit_limit_paisa: 2000000, credit_days: 30 }).eq("id", shopId);
  await logInAsAdmin(page);
  await startBill(page, 1);
  const bills = await liveBills();
  await page.route("**/sales/shop/new**", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    await route.fetch();
    await route.abort();
  });
  await saveButton(page).click();
  await expect(page.getByText(/^Couldn't save\. Check the internet and press Save again/)).toBeVisible({ timeout: 45_000 });
  expect(await liveBills()).toBe(bills + 1);
  await page.unrouteAll({ behavior: "wait" });

  // Before the fix the bill kept the first shop's id: "You aren't allowed…".
  await page.getByRole("combobox", { name: "Shop" }).click();
  await page.getByRole("option", { name: shopName }).click();
  await expect(page).toHaveURL(new RegExp(`shop=${shopId}`));
  await expect(page.getByRole("region", { name: /^Bill \(1 items/ })).toBeVisible();
  await saveButton(page).click();
  await expect(page).toHaveURL(/\/sales\/S\d{4,}(\?print=1)?$/, { timeout: 45_000 });
  const { data } = await db.from("sales").select("shop_id").eq("code", page.url().match(/S\d+/)![0]).single<{ shop_id: string }>();
  expect(data?.shop_id).toBe(shopId);
  expect(await liveBills()).toBe(bills + 1);
  await db.from("shops").update({ credit_on: false }).eq("id", shopId);
});

test("two bills at once", async ({ isMobile }) => {
  test.skip(isMobile, "Run once, on the laptop.");
  const login = async () => {
    const c = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } });
    const { error } = await c.auth.signInWithPassword({ email: adminEmail, password: adminPassword });
    if (error) throw new Error(error.message);
    return c;
  };
  const [a, b] = await Promise.all([login(), login()]);
  await setShop({ price_pct: 25 });
  const owed = await owes();
  await setShop({ credit_limit_paisa: owed + 15000 + 7500 }); // room for one Rs 150 bill, not two
  const { data: money } = await a.rpc("shop_balances", { p_shop: billShopId });
  const account = Number((money as { account_paisa: number }[])[0].account_paisa);
  const bill = (c: typeof a) => c.rpc("save_shop_bill", {
    p: {
      id: crypto.randomUUID(), shop_id: billShopId, lines: [{ variant_id: billSizeId, qty: 1 }], payments: [],
      expected_total_paisa: 15000, expected_account_paisa: account,
    },
  });
  const results = await Promise.all([bill(a), bill(b)]);
  expect(results.filter((r) => !r.error)).toHaveLength(1);
  expect(results.find((r) => r.error)?.error?.message).toContain("over_limit");
  await setShop({ credit_limit_paisa: 2000000 });
});

test("a salesman can't make a shop bill", async ({ browser, isMobile }) => {
  test.skip(isMobile, "Run once, on the laptop.");
  for (const key of switches) await setStaffSwitch(key, key === "cash.collect" ? true : key === "shops.sell" ? false : null);
  await setStaffSwitch("sales.create", true);
  const staff = await logInAsStaff(browser);
  // "Collect cash" opens the shop's page (read-only); without "Sell to shops" there is no New bill.
  await staff.goto(`/branches/${billShopId}`);
  await expect(staff.getByRole("heading", { level: 1, name: billShop })).toBeVisible();
  await staff.waitForLoadState("networkidle");
  await expect(staff.getByRole("link", { name: "New bill" })).toHaveCount(0);
  await staff.goto(`/sales/shop/new?shop=${billShopId}`);
  await expect(staff.getByText("You can't make bills for shops.", { exact: false })).toBeVisible();
  await staff.context().close();
  await setStaffSwitch("sales.create", null);
});

test("a seller who sees only their own sales doesn't get others' shop bills", async ({ browser, isMobile }) => {
  test.skip(isMobile, "Run once, on the laptop.");
  const { data: other } = await db.from("sales").select("code").eq("shop_id", billShopId).is("cancelled_at", null)
    .order("created_at", { ascending: false }).limit(1).single<{ code: string }>();
  for (const key of switches) await setStaffSwitch(key, key === "shops.sell");
  await setStaffSwitch("sales.create", true);
  await setStaffSwitch("sales.view_own", true);
  const staff = await logInAsStaff(browser);
  // Prem Sir's bill is readable to "Sell to shops" (its own page opens), but it isn't in "your own" list.
  await staff.goto(`/sales/${other!.code}`);
  await expect(staff.getByRole("heading", { level: 1, name: `Sale ${other!.code}` })).toBeVisible();
  await staff.goto("/sales/bills?period=all");
  await expect(staff.getByRole("heading", { level: 1, name: "Sales" })).toBeVisible();
  await staff.waitForLoadState("networkidle");
  await expect(staff.getByRole("main").getByText(other!.code, { exact: true })).toHaveCount(0);
  await staff.context().close();
  for (const key of [...switches, "sales.create", "sales.view_own"]) await setStaffSwitch(key, null);
});

// ---------------------------------------------------------------- T36: the two papers

/** Counts window.print() instead of opening the print window. Runs again on each load. */
async function stubPrint(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __prints: number; print: () => void };
    w.__prints = 0;
    w.print = () => void w.__prints++;
  });
}
const prints = (page: Page) => page.evaluate(() => (window as unknown as { __prints: number }).__prints);
const papers = (page: Page) => page.locator("#shop-print [data-paper]");
let paperCode = "";

test("both papers", async ({ page }) => {
  await setShop({ price_pct: 25, credit_limit_paisa: 2000000 });
  await stubPrint(page);
  await logInAsAdmin(page);
  await startBill(page, 10);
  await page.getByRole("region", { name: "Bill (1 items, 10 pieces)" }).getByRole("textbox", { name: "Amount (Rs)" }).fill("500");
  await page.getByRole("textbox", { name: "Goods taken by (optional)" }).fill("Ram Thapa, driver");
  await saveButton(page).click();

  // Saving prints once, 2 Bills and 2 Slips, not COPY; then `print` leaves the address.
  await expect(page).toHaveURL(/\/sales\/S\d{4,}$/, { timeout: 45_000 });
  paperCode = page.url().match(/S\d+/)![0];
  await expect.poll(() => prints(page)).toBe(1);
  expect(await papers(page).evaluateAll((list) => list.map((p) => p.getAttribute("data-paper")))).toEqual(["bill", "bill", "slip", "slip"]);
  const bill = (await papers(page).first().textContent()) ?? "";
  const slip = (await papers(page).last().textContent()) ?? "";
  for (const text of [bill, slip]) {
    expect(text).not.toContain("COPY");
    expect(text).toContain(billShop);
    expect(text).toContain("Ram Thapa, driver");
  }
  expect(bill).toContain(`No. ${paperCode}`);
  expect(bill).toMatch(/MRP.*Shop's price/);
  expect(bill).toContain("200.00"); // MRP
  expect(bill).toContain("1,500.00"); // total
  expect(bill).toMatch(/Paid now500\.00/);
  expect(bill).toMatch(/Baki \(still to pay\)1,000\.00/);
  expect(bill).toContain("Pay by");
  expect(slip).toContain(`For bill ${paperCode}`);
  expect(slip).toMatch(/Total pieces10/);
  for (const word of ["Rs", "MRP", "150.00", "1,500", "Baki", "Paid"]) expect(slip).not.toContain(word);

  // The page: the shop as a link, MRP beside the price, what it still owes.
  await expect(page.getByRole("main").getByRole("link", { name: billShop })).toHaveAttribute("href", `/branches/${billShopId}`);
  await expect(page.getByText("MRP Rs 200").filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByText("Baki on the bill")).toBeVisible();
  await expect(page.getByText("Still owed today")).toBeVisible();
});

test("a reload doesn't print again", async ({ page }) => {
  await stubPrint(page);
  await logInAsAdmin(page);
  await page.goto(`/sales/${paperCode}`);
  await expect(page.getByRole("heading", { name: "Papers", level: 2 })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.reload();
  await page.waitForLoadState("networkidle");
  expect(await prints(page)).toBe(0);
});

test("a reprint says COPY and keeps the old baki after a later payment", async ({ page }) => {
  await owes(); // logs adminApi in
  const today = new Date(Date.now() + (5 * 60 + 45) * 60_000).toISOString().slice(0, 10);
  const { error } = await adminApi!.rpc("save_shop_payment", {
    p: { id: crypto.randomUUID(), shop_id: billShopId, paid_on: today, amount_paisa: 30000, method: "cash" },
  });
  if (error) throw new Error(error.message);

  await stubPrint(page);
  await logInAsAdmin(page);
  await page.goto(`/sales/${paperCode}`);
  await page.getByRole("button", { name: "Print bill" }).click();
  await expect.poll(() => prints(page)).toBe(1);
  await expect(papers(page)).toHaveCount(1);
  const bill = (await papers(page).first().textContent()) ?? "";
  expect(bill).toContain("COPY");
  expect(bill).toMatch(/Baki \(still to pay\)1,000\.00/);

  await page.getByRole("button", { name: "Print delivery slip" }).click();
  await expect.poll(() => prints(page)).toBe(2);
  await expect(papers(page)).toHaveAttribute("data-paper", "slip");
  await expect(papers(page)).toContainText("COPY");
});

test("40 items print over several pages", async ({ page, isMobile }) => {
  test.skip(isMobile, "The PDF is made once, on the laptop.");
  // 40 sizes, one of each at Company, billed through the database (the screen is T35's).
  const { data: cat } = await db.rpc("pick_or_add_category", { p_name: "E2E Shop Shelf" });
  const { data: made } = await db.from("products").insert({ name: `E2E Long ${run}`, category_id: (cat as { id: string }).id }).select("id").single<{ id: string }>();
  const { data: sizes } = await db.from("product_variants")
    .insert(Array.from({ length: 40 }, (_, i) => ({ product_id: made!.id, size: `${i + 1} pack`, unit: "piece", sort: i, mrp_paisa: 20000, price_paisa: 20000 })))
    .select("id");
  const ids = (sizes as { id: string }[]).map((s) => s.id);
  await db.from("stock_movements").insert(ids.map((id) => ({ location_id: companyId, variant_id: id, qty: 1, kind: "in" })));
  await owes();
  const { data: money } = await adminApi!.rpc("shop_balances", { p_shop: billShopId });
  const account = Number((money as { account_paisa: number }[])[0].account_paisa);
  const total = 40 * 15000;
  const { data: saved, error } = await adminApi!.rpc("save_shop_bill", {
    p: {
      id: crypto.randomUUID(), shop_id: billShopId, lines: ids.map((id) => ({ variant_id: id, qty: 1 })),
      payments: [{ method: "cash", amount_paisa: total - Math.min(account, total) }],
      expected_total_paisa: total, expected_account_paisa: account,
    },
  });
  if (error) throw new Error(error.message);

  await logInAsAdmin(page);
  await page.goto(`/sales/${(saved as { code: string }).code}`);
  await expect(papers(page)).toHaveCount(1);
  // The signature box and each row can't be cut in two; the column names repeat.
  expect(await page.locator("#shop-print [data-sign]").evaluate((el) => getComputedStyle(el).breakInside)).toBe("avoid");
  expect(await page.locator("#shop-print tbody tr").first().evaluate((el) => getComputedStyle(el).breakInside)).toBe("avoid");
  await expect(page.locator("#shop-print thead")).toHaveCount(1);
  const pdf = await page.pdf({ format: "A4" });
  const pages = pdf.toString("latin1").match(/\/Type\s*\/Page\b/g) ?? [];
  expect(pages.length).toBeGreaterThan(1);
  if (process.env.E2E_PDF_DIR) (await import("node:fs")).writeFileSync(`${process.env.E2E_PDF_DIR}/long-bill.pdf`, pdf);
});

// ---------------------------------------------------------------- T37: what a shop owes

const nepalToday = () => new Date(Date.now() + (5 * 60 + 45) * 60_000).toISOString().slice(0, 10);
const daysFromToday = (n: number) => new Date(Date.now() + (5 * 60 + 45) * 60_000 + n * 86400_000).toISOString().slice(0, 10);

/** An external shop of this test's own, with credit of Rs 20,000 for 30 days. */
async function moneyShop(label: string, project: string): Promise<{ id: string; name: string }> {
  const name = `E2E Money ${label} ${run} ${project}`;
  const { data, error } = await db.from("shops").insert({
    kind: "external", name, contact_name: "Hari Sharma", phone: "9800000002", price_pct: 25, credit_on: true, credit_limit_paisa: 2000000, credit_days: 30,
  }).select("id").single<{ id: string }>();
  if (error) throw new Error(`Couldn't add the shop: ${error.message}`);
  return { id: data!.id, name };
}

/** A bill straight into the database (the bill screen is T35's), owed in full, due on `dueOn`. */
async function addBill(shop: { id: string; name: string }, paisa: number, dueOn: string): Promise<{ id: string; code: string }> {
  const { data: me } = await db.from("profiles").select("id").eq("email", adminEmail).single<{ id: string }>();
  const { data, error } = await db.from("sales").insert({
    location_id: companyId, subtotal_paisa: paisa, discount_paisa: 0, total_paisa: paisa, vat_charged: false, vat_paisa: 0, change_paisa: 0,
    customer_name: shop.name, sold_by: me!.id, shop_id: shop.id, credit_days: 30, due_on: dueOn, from_account_paisa: 0,
  }).select("id, code").single<{ id: string; code: string }>();
  if (error) throw new Error(error.message);
  return data!;
}

async function shopOwes(shopId: string): Promise<{ owes: number; account: number }> {
  await owes(); // logs adminApi in
  const { data, error } = await adminApi!.rpc("shop_balances", { p_shop: shopId });
  if (error) throw new Error(error.message);
  const row = (data as { owes_paisa: number; account_paisa: number }[])[0];
  return { owes: Number(row.owes_paisa), account: Number(row.account_paisa) };
}

const cards = (page: Page) => page.getByRole("region", { name: "What it owes" });
const paymentsBox = (page: Page) => page.locator("section").filter({ has: page.getByRole("heading", { name: "Payments", level: 2 }) });

let paidShop: { id: string; name: string } | null = null;

test("a later payment clears the oldest bill first", async ({ page }, info) => {
  paidShop = await moneyShop("Paid", info.project.name);
  const old = await addBill(paidShop, 300000, daysFromToday(-15));
  const next = await addBill(paidShop, 450000, daysFromToday(30));

  await logInAsAdmin(page);
  await page.goto("/branches?show=owing");
  await page.getByRole("searchbox", { name: "Search name, owner or phone…" }).fill(paidShop.name);
  const row = info.project.name === "phone"
    ? page.getByRole("link", { name: new RegExp(paidShop.name) })
    : page.getByRole("row").filter({ hasText: paidShop.name });
  await expect(row).toContainText("Rs 7,500");
  await expect(row).toContainText("Rs 3,000 late");

  await page.goto(`/branches/${paidShop.id}`);
  await expect(cards(page)).toContainText(/Owes\s*Rs 7,500/);
  await expect(cards(page)).toContainText(/Late\s*Rs 3,000\s*1 bill, 15 days late/);
  await expect(cards(page)).toContainText(/Credit left\s*Rs 12,500/);

  await page.getByRole("button", { name: "Take payment" }).click();
  const dialog = page.getByRole("dialog", { name: "Take payment" });
  await expect(dialog).toContainText("owes Rs 7,500");
  await dialog.getByLabel("Amount (Rs)").fill("5,000");
  await dialog.getByRole("combobox", { name: "How" }).click();
  await page.getByRole("option", { name: "Cheque" }).click();
  await dialog.getByLabel("Cheque number (optional)").fill("004512");
  await expect(dialog).toContainText(`${old.code} · 15 days late`);
  await expect(dialog).toContainText("Rs 3,000 · paid in full");
  await expect(dialog).toContainText(`${next.code}`);
  await expect(dialog).toContainText("Rs 2,000 · Rs 2,500 left");
  await expect(dialog).toContainText(/Still owes after this\s*Rs 2,500/);
  await dialog.getByRole("button", { name: "Save payment" }).click();
  await expect(dialog).toBeHidden();

  await expect(cards(page)).toContainText(/Owes\s*Rs 2,500/);
  await expect(cards(page)).toContainText(/Late\s*Rs 0\s*Nothing late/);
  await expect(paymentsBox(page)).toContainText("Rs 5,000");
  await expect(paymentsBox(page)).toContainText("Cheque 004512");
  expect((await shopOwes(paidShop.id)).owes).toBe(250000);
});

test("more than it owes is refused", async ({ page }) => {
  test.skip(!paidShop, "Needs the shop of the test before.");
  await logInAsAdmin(page);
  await page.goto(`/branches/${paidShop!.id}`);
  await page.getByRole("button", { name: "Take payment" }).click();
  const dialog = page.getByRole("dialog", { name: "Take payment" });
  await dialog.getByLabel("Amount (Rs)").fill("3,000");
  await dialog.getByRole("button", { name: "Save payment" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("That is more than the shop owes. It owes Rs 2,500.");
  await expect(dialog.getByLabel("Amount (Rs)")).toHaveValue("3,000");
  expect((await shopOwes(paidShop!.id)).owes).toBe(250000);
});

test("a wrong payment is cancelled and owed again", async ({ page }) => {
  test.skip(!paidShop, "Needs the shop of the test before.");
  await logInAsAdmin(page);
  await page.goto(`/branches/${paidShop!.id}`);
  await paymentsBox(page).getByRole("button", { name: /^Cancel: Rs 5,000/ }).click();
  const dialog = page.getByRole("dialog", { name: "Cancel the payment of Rs 5,000?" });
  await dialog.getByLabel("Why?").fill("The cheque bounced");
  await dialog.getByRole("button", { name: "Cancel payment" }).click();
  await expect(dialog).toBeHidden();
  await expect(cards(page)).toContainText(/Owes\s*Rs 7,500/);
  await expect(cards(page)).toContainText(/Late\s*Rs 3,000/);
  await expect(paymentsBox(page)).toContainText("Cancelled: The cheque bounced");
  expect((await shopOwes(paidShop!.id)).owes).toBe(750000);
});

test("a cancelled bill's money", async ({ page }, info) => {
  const shop = await moneyShop("Account", info.project.name);
  const bill = await addBill(shop, 200000, daysFromToday(30));
  const { error } = await db.from("shop_payments").insert({ shop_id: shop.id, kind: "payment", sale_id: bill.id, paid_on: nepalToday(), amount_paisa: 200000, method: "cash" });
  if (error) throw new Error(error.message);
  await db.from("sales").update({ cancelled_at: new Date().toISOString(), cancel_reason: "The shop got 10, not 12" }).eq("id", bill.id);

  await logInAsAdmin(page);
  await page.goto(`/branches/${shop.id}`);
  await expect(cards(page)).toContainText(/We owe this shop\s*Rs 2,000/);
  await expect(paymentsBox(page)).toContainText(`With ${bill.code}, now on the shop's account`);

  // The next bill uses it by itself.
  const next = await addBill(shop, 150000, daysFromToday(30));
  await page.reload();
  await expect(cards(page)).toContainText(/We owe this shop\s*Rs 500/);
  await expect(page.getByRole("link", { name: new RegExp(next.code) }).first()).toBeVisible();

  // The rest is given back.
  await page.getByRole("button", { name: "Give money back" }).click();
  const dialog = page.getByRole("dialog", { name: "Give money back" });
  await expect(dialog).toContainText("We owe");
  await dialog.getByLabel("Amount (Rs)").fill("500");
  await dialog.getByRole("button", { name: "Give it back" }).click();
  await expect(dialog).toBeHidden();
  await expect(cards(page)).toContainText(/Owes\s*Rs 0/);
  await expect(page.getByRole("button", { name: "Give money back" })).toHaveCount(0);
  await expect(paymentsBox(page)).toContainText("Rs 500 given back");
  expect(await shopOwes(shop.id)).toEqual({ owes: 0, account: 0 });
});

test("a switched-off shop has no New bill but takes a payment", async ({ page }, info) => {
  const shop = await moneyShop("Off", info.project.name);
  const bill = await addBill(shop, 100000, daysFromToday(30));
  await db.from("shops").update({ is_active: false }).eq("id", shop.id);
  try {
    await logInAsAdmin(page);
    await page.goto(`/branches/${shop.id}`);
    await expect(page.getByRole("heading", { level: 1, name: shop.name })).toBeVisible();
    await expect(page.getByRole("link", { name: "New bill" })).toHaveCount(0);
    await page.getByRole("button", { name: "Take payment" }).click();
    const dialog = page.getByRole("dialog", { name: "Take payment" });
    await dialog.getByLabel("Amount (Rs)").fill("1,000");
    await dialog.getByRole("button", { name: "Save payment" }).click();
    await expect(dialog).toBeHidden();
    await expect(cards(page)).toContainText(/Owes\s*Rs 0/);
    await expect(page.getByRole("link", { name: new RegExp(bill.code) }).first()).toBeVisible();
    expect((await shopOwes(shop.id)).owes).toBe(0);
  } finally {
    // clearTestRows() only cancels the bills of shops that are on.
    await db.from("shops").update({ is_active: true }).eq("id", shop.id);
  }
});

// ---------------------------------------------------------------- T38: sold and received

/** A number card on the page: the first grid holds them. */
const numberCard = (page: Page, label: string) =>
  page.getByRole("main").locator("div.grid").first().locator(":scope > *").filter({ has: page.getByText(label, { exact: true }) });
/** "Rs 1,84,500" (the card's first amount) → paisa. */
async function cardPaisa(page: Page, label: string): Promise<number> {
  const match = /Rs\s*(-?[\d,]+(?:\.\d+)?)/.exec(await numberCard(page, label).innerText());
  if (!match) throw new Error(`No amount on the ${label} card`);
  return Math.round(Number(match[1].replaceAll(",", "")) * 100);
}
const salesNumbers = async (page: Page) => ({
  sold: await cardPaisa(page, "Total Sales"), received: await cardPaisa(page, "Received"), owed: await cardPaisa(page, "Shops owe us"),
});
const methodsBox = (page: Page) => page.getByRole("main").getByRole("region", { name: "Payment Methods" });

let soldShop: { id: string; name: string } | null = null;
let soldBill: { id: string; code: string } | null = null;

test("sold and received differ by the baki", async ({ page }, info) => {
  soldShop = await moneyShop("Sold", info.project.name);
  await logInAsAdmin(page);
  await page.goto("/sales?period=today");
  const before = await salesNumbers(page);

  soldBill = await addBill(soldShop, 150000, daysFromToday(30));
  const { error } = await db.from("shop_payments").insert({ shop_id: soldShop.id, kind: "payment", sale_id: soldBill.id, paid_on: nepalToday(), amount_paisa: 50000, method: "cash" });
  if (error) throw new Error(error.message);
  await page.reload();
  expect(await salesNumbers(page)).toEqual({ sold: before.sold + 150000, received: before.received + 50000, owed: before.owed + 100000 });
  // Its note is the change from yesterday, or "Money that came in" when yesterday had none.
  await expect(numberCard(page, "Received")).toContainText(/Money that came in|vs yesterday/);

  // A later cheque is received today, not sold.
  const { error: payError } = await db.from("shop_payments").insert({ shop_id: soldShop.id, kind: "payment", paid_on: nepalToday(), amount_paisa: 60000, method: "cheque", reference: "004513" });
  if (payError) throw new Error(payError.message);
  await page.reload();
  const after = await salesNumbers(page);
  expect(after).toEqual({ sold: before.sold + 150000, received: before.received + 110000, owed: before.owed + 40000 });
  await expect(methodsBox(page).getByRole("listitem").filter({ hasText: "Cheque" })).toBeVisible();
  await expect(methodsBox(page).locator("p").last()).toHaveText(`Received${moneyCard(after.received)}`);
});

test("the bills filter", async ({ page }) => {
  test.skip(!soldShop || !soldBill, "Needs the bill of the test before.");
  await logInAsAdmin(page);
  const row = () => page.getByRole("main").locator("tr, li").filter({ hasText: soldBill!.code }).filter({ visible: true });
  await page.goto("/sales/bills");
  await expect(row()).toContainText(soldShop!.name);
  await expect(row()).toContainText("Part paid");

  const filter = page.getByRole("navigation", { name: "Bills from" });
  await filter.getByRole("link", { name: "Shops" }).click();
  await expect(page).toHaveURL(/\/sales\/bills\?kind=shop$/);
  await expect(filter.getByRole("link", { name: "Shops" })).toHaveAttribute("aria-current", "page");
  await expect(row()).toContainText("Part paid");

  await filter.getByRole("link", { name: "Counter" }).click();
  await expect(page).toHaveURL(/\/sales\/bills\?kind=counter$/);
  await expect(row()).toHaveCount(0);

  await filter.getByRole("link", { name: "All" }).click();
  await expect(page).toHaveURL(/\/sales\/bills$/);
  await expect(row()).toHaveCount(1);
});

test("the dashboard card opens the shops that owe", async ({ page }) => {
  test.skip(!soldShop, "Needs the shop of the test before.");
  await logInAsAdmin(page);
  await expect(numberCard(page, "Shops owe us")).toBeVisible();
  await expect(numberCard(page, "Total Customers")).toHaveCount(0);
  await numberCard(page, "Shops owe us").click();
  await expect(page).toHaveURL(/\/branches\?show=owing$/);
  await page.getByRole("searchbox", { name: "Search name, owner or phone…" }).fill(soldShop!.name);
  await expect(page.getByRole("main").getByText(soldShop!.name).filter({ visible: true }).first()).toBeVisible();
});
