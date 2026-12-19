import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { clearTestRows } from "./test-rows";

// T58 checks: the shop's own app.
//   - Home: what it owes (late in red), bills to check, last payments.
//   - Bills: a bill opens with its items and both papers; "I received it" on
//     one, "Something is wrong" with a note on another; each is final.
//   - The office sees "Shop says…" on the bill and the bell alert.
//   - Another shop's bill: not found, and its token can't answer it.
//   - T59: each myshop.* switch off hides its tab and the database refuses it;
//     a cancelled bill can't be answered.
// Each run makes its own two shops, product and login.

const adminEmail = process.env.E2E_ADMIN_EMAIL ?? "";
const adminPassword = process.env.E2E_ADMIN_PASSWORD ?? "";

test.describe.configure({ mode: "serial" });

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const publicClient = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const run = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const shopName = `E2E App shop ${run}`;
const otherName = `E2E Other shop ${run}`;
const product = `E2E App Harpic ${run}`;
const ownerEmail = `e2e-shopapp-${run}@pasalpal.test`;
const ownPassword = `e2e-${crypto.randomUUID()}`;
let shopId = "";
let otherBillId = "";
const bills: { id: string; code: string }[] = [];

async function logIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Login", exact: true }).click();
}

async function shopPage(browser: Browser, isMobile: boolean) {
  const page = await (await browser.newContext(isMobile ? { viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true } : {})).newPage();
  await logIn(page, ownerEmail, ownPassword);
  await expect(page).toHaveURL("/shop");
  return page;
}

async function signedIn(email: string, password: string): Promise<SupabaseClient> {
  const c = publicClient();
  const { error } = await c.auth.signInWithPassword({ email, password });
  if (error) throw new Error(error.message);
  return c;
}

test.beforeAll(async () => {
  if (!adminEmail || !adminPassword) throw new Error("Set E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD in .env.development.local.");
  await clearTestRows(db);
  const shop = (name: string) => db.from("shops")
    .insert({ name, kind: "external", contact_name: "E2E Owner", phone: "9841000058", price_pct: 25, credit_on: true, credit_limit_paisa: 2000000, credit_days: 30 })
    .select("id").single<{ id: string }>();
  const [a, b] = await Promise.all([shop(shopName), shop(otherName)]);
  if (a.error || b.error) throw new Error((a.error ?? b.error)!.message);
  shopId = a.data.id;

  const { data: cat } = await db.rpc("pick_or_add_category", { p_name: "E2E Shop App Shelf" });
  const { data: made } = await db.from("products").insert({ name: product, category_id: (cat as { id: string }).id }).select("id").single<{ id: string }>();
  const { data: size } = await db.from("product_variants")
    .insert({ product_id: made!.id, size: "500ml", unit: "bottle", sort: 0, mrp_paisa: 20000, price_paisa: 20000 }).select("id").single<{ id: string }>();
  const { data: places } = await db.from("locations").select("id, kind").is("deleted_at", null);
  const companyId = ((places ?? []) as { id: string; kind: string }[]).find((p) => p.kind === "warehouse")!.id;
  await db.from("stock_movements").insert({ location_id: companyId, variant_id: size!.id, qty: 20, kind: "in" });

  // Three bills to this shop (one part paid in cash), one to the other shop, made as Prem Sir.
  const admin = await signedIn(adminEmail, adminPassword);
  const save = async (shop: string, qty: number, paid: number) => {
    const { data: money } = await admin.rpc("shop_balances", { p_shop: shop });
    const { data, error } = await admin.rpc("save_shop_bill", {
      p: {
        id: crypto.randomUUID(), shop_id: shop, lines: [{ variant_id: size!.id, qty }],
        payments: paid ? [{ method: "cash", amount_paisa: paid }] : [],
        expected_total_paisa: qty * 15000, expected_account_paisa: Number((money as { account_paisa: number }[])[0]?.account_paisa ?? 0),
      },
    });
    if (error) throw new Error(error.message);
    const id = (data as { id?: string; sale_id?: string }).id ?? (data as { sale_id: string }).sale_id;
    const { data: row } = await db.from("sales").select("id, code").eq("id", id).single<{ id: string; code: string }>();
    return row!;
  };
  bills.push(await save(shopId, 2, 10000), await save(shopId, 1, 0), await save(shopId, 1, 0));
  otherBillId = (await save(b.data.id, 1, 0)).id;
  await admin.auth.signOut();
});

test.afterAll(async () => {
  await clearTestRows(db);
});

// Each screen size runs in its own worker, with its own shop: each adds its own login.
test("Prem Sir adds the shop's login; the shop sets its password", async ({ page, browser }) => {
  await logIn(page, adminEmail, adminPassword);
  await expect(page).toHaveURL("/");
  await page.goto(`/branches/${shopId}`);
  const card = page.locator("section").filter({ has: page.getByRole("heading", { name: "Logins", exact: true }) });
  await card.getByLabel("Name").fill(`E2E Shop owner ${run}`);
  await card.getByLabel("Email").fill(ownerEmail);
  await card.getByRole("button", { name: "Add login" }).click();
  const tempPassword = (await page.locator("code").textContent())?.trim() ?? "";
  await page.getByRole("button", { name: "Done" }).click();

  const shop = await (await browser.newContext()).newPage();
  await logIn(shop, ownerEmail, tempPassword);
  await expect(shop).toHaveURL("/account/password");
  await shop.getByLabel("New password").fill(ownPassword);
  await shop.getByLabel("Type it again").fill(ownPassword);
  await shop.getByRole("button", { name: "Save password" }).click();
  await expect(shop).toHaveURL("/shop");
});

test("Home, Bills, Payments and Price list", async ({ browser, isMobile }) => {
  const shop = await shopPage(browser, isMobile);
  await expect(shop.getByRole("heading", { level: 1, name: shopName })).toBeVisible();
  await expect(shop.getByRole("heading", { name: "You owe" })).toBeVisible();
  await expect(shop.getByText("Rs 500", { exact: true }).first()).toBeVisible(); // 4 × 150 − 100 paid
  await expect(shop.getByRole("heading", { name: "Bills to check" })).toBeVisible();
  await expect(shop.getByRole("link", { name: `Open bill ${bills[0].code}` }).first()).toBeVisible();
  await expect(shop.getByRole("heading", { name: "Last payments" })).toBeVisible();
  // D1: what it bought each month; this month's bar holds its bills.
  await expect(shop.getByRole("region", { name: "Bought each month" }).locator("svg title")).toContainText("Rs");
  if (process.env.SHOTS_DIR) await shop.screenshot({ path: `${process.env.SHOTS_DIR}/shop-home-${test.info().project.name}.png`, fullPage: true });

  await shop.getByRole("link", { name: "Bills", exact: true }).click();
  await expect(shop).toHaveURL("/shop/bills");
  const list = shop.getByRole("region", { name: "Bills" });
  for (const b of bills) await expect(list.getByRole("link", { name: `Open bill ${b.code}` })).toBeVisible();

  await shop.getByRole("link", { name: "Payments", exact: true }).click();
  await expect(shop).toHaveURL("/shop/payments");
  await expect(shop.getByRole("region", { name: "Payments" }).getByText("Rs 100", { exact: true })).toBeVisible();

  await shop.getByRole("link", { name: "Price list", exact: true }).click();
  await expect(shop).toHaveURL(/\/shop\/price-list/);
  await expect(shop.getByText(/isn't shared right now|Price List/).first()).toBeVisible();

  const width = await shop.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(width).toBeLessThanOrEqual(0);
  await shop.context().close();
});

test("I received it, something is wrong, and the office sees it", async ({ page, browser, isMobile }) => {
  test.skip(isMobile, "Run once, on the laptop.");
  const shop = await shopPage(browser, false);

  await shop.goto(`/shop/bills/${bills[0].id}`);
  await expect(shop.getByRole("heading", { name: `Bill ${bills[0].code}` })).toBeVisible();
  await expect(shop.getByRole("group", { name: "Bill", exact: true })).toBeVisible();
  await expect(shop.getByRole("group", { name: "Delivery Slip" })).toBeVisible();
  await shop.getByRole("button", { name: "I received it" }).click();
  await shop.getByRole("button", { name: "Yes, I received everything" }).click();
  await expect(shop.getByText(/You said you received it/)).toBeVisible();
  await expect(shop.getByRole("button", { name: "I received it" })).toHaveCount(0);

  await shop.goto(`/shop/bills/${bills[1].id}`);
  await shop.getByRole("button", { name: "Something is wrong" }).click();
  const dialog = shop.getByRole("dialog", { name: "Something is wrong" });
  await dialog.getByLabel("What is wrong?").fill("2 bottles broken");
  await dialog.getByRole("button", { name: "Send" }).click();
  await expect(shop.getByText(/You said something is wrong/)).toBeVisible();
  await expect(shop.getByText("“2 bottles broken”")).toBeVisible();

  // Another shop's bill: not found on the page, refused by the database.
  await shop.goto(`/shop/bills/${otherBillId}`);
  await expect(shop.getByText(/not found|could not be found|404/i).first()).toBeVisible();
  await shop.context().close();

  const token = await signedIn(ownerEmail, ownPassword);
  expect((await token.rpc("myshop_answer", { p_sale: otherBillId, p_ok: true })).error?.message).toContain("not_found");
  expect((await token.rpc("myshop_answer", { p_sale: bills[0].id, p_ok: false, p_note: "changed my mind" })).error?.message).toContain("already_answered");
  expect((await token.rpc("myshop_bill", { p_id: otherBillId })).data).toBeNull();
  expect((await token.from("shop_bill_answers").select("*")).data ?? []).toEqual([]);
  await token.auth.signOut();

  // The office.
  await logIn(page, adminEmail, adminPassword);
  await expect(page).toHaveURL("/");
  await page.goto(`/sales/${bills[0].id}`);
  await expect(page.getByRole("note").filter({ hasText: "Shop says: received" })).toBeVisible();
  await page.goto(`/sales/${bills[1].id}`);
  await expect(page.getByRole("note").filter({ hasText: "Shop says something is wrong" })).toContainText("“2 bottles broken”");
  await page.locator("header").getByRole("button", { name: /Notifications/ }).click();
  const alert = page.locator("#notifications").getByRole("link").filter({ hasText: `${shopName} · bill ${bills[1].code}` });
  await expect(alert).toContainText("2 bottles broken");
  await alert.click();
  await expect(page).toHaveURL(`/sales/${bills[1].id}`);
});

test("each switch off hides its tab and the database refuses it", async ({ browser, isMobile }) => {
  test.skip(isMobile, "Run once, on the laptop.");
  const token = await signedIn(ownerEmail, ownPassword);
  const me = (await token.auth.getUser()).data.user!.id;
  // Super Admin's switch for this one login (layer 3), as Permissions saves it.
  const turn = async (key: string, allowed: boolean | null) => {
    const { error } = allowed === null
      ? await db.from("person_permissions").delete().eq("profile_id", me).eq("permission_key", key)
      : await db.from("person_permissions").upsert({ profile_id: me, permission_key: key, allowed });
    if (error) throw new Error(error.message);
  };
  const tabs = (shop: Page) => shop.getByRole("navigation").getByRole("link");
  const keys = ["myshop.bills", "myshop.payments", "myshop.pricelist", "myshop.answer"];
  try {
    await turn("myshop.bills", false);
    let shop = await shopPage(browser, false);
    await expect(tabs(shop).filter({ hasText: "Bills" })).toHaveCount(0);
    await expect(tabs(shop).filter({ hasText: "Payments" })).toHaveCount(1);
    await shop.goto("/shop/bills");
    await expect(shop.getByText("This part isn't switched on for you. Ask the office.")).toBeVisible();
    await shop.goto(`/shop/bills/${bills[2].id}`);
    await expect(shop.getByText(/not found|could not be found|404/i).first()).toBeVisible();
    expect((await token.rpc("myshop_bills")).data ?? []).toEqual([]);
    expect((await token.rpc("myshop_bill", { p_id: bills[2].id })).data).toBeNull();
    await shop.context().close();
    await turn("myshop.bills", null);

    await turn("myshop.payments", false);
    await turn("myshop.pricelist", false);
    shop = await shopPage(browser, false);
    await expect(tabs(shop).filter({ hasText: "Payments" })).toHaveCount(0);
    await expect(tabs(shop).filter({ hasText: "Price list" })).toHaveCount(0);
    await expect(tabs(shop).filter({ hasText: "Bills" })).toHaveCount(1);
    await shop.goto("/shop/payments");
    await expect(shop.getByText("This part isn't switched on for you. Ask the office.")).toBeVisible();
    await shop.goto("/shop/price-list");
    await expect(shop.getByText(/isn't switched on for you|isn't shared right now/).first()).toBeVisible();
    expect((await token.rpc("myshop_payments")).data ?? []).toEqual([]);
    expect((await token.rpc("myshop_price_token")).data).toBeNull();
    await shop.context().close();
    await turn("myshop.payments", null);
    await turn("myshop.pricelist", null);

    await turn("myshop.answer", false);
    shop = await shopPage(browser, false);
    await shop.goto(`/shop/bills/${bills[2].id}`);
    await expect(shop.getByRole("heading", { name: `Bill ${bills[2].code}` })).toBeVisible();
    await expect(shop.getByRole("button", { name: "I received it" })).toHaveCount(0);
    await expect(shop.getByText("This part isn't switched on for you. Ask the office.")).toBeVisible();
    expect((await token.rpc("myshop_answer", { p_sale: bills[2].id, p_ok: true })).error?.message).toContain("not_allowed");
    await shop.context().close();
  } finally {
    for (const k of keys) await turn(k, null);
    await token.auth.signOut();
  }
});

test("a cancelled bill can't be answered", async ({ browser, isMobile }) => {
  test.skip(isMobile, "Run once, on the laptop.");
  const { error } = await db.from("sales").update({ cancelled_at: new Date().toISOString(), cancel_reason: "E2E wrong shop" }).eq("id", bills[2].id);
  if (error) throw new Error(error.message);
  const shop = await shopPage(browser, false);
  await shop.goto(`/shop/bills/${bills[2].id}`);
  await expect(shop.getByText("This bill was cancelled.")).toBeVisible();
  await expect(shop.getByRole("button", { name: "I received it" })).toHaveCount(0);
  await expect(shop.getByRole("button", { name: "Something is wrong" })).toHaveCount(0);
  await shop.context().close();

  const token = await signedIn(ownerEmail, ownPassword);
  expect((await token.rpc("myshop_answer", { p_sale: bills[2].id, p_ok: true })).error?.message).toContain("cancelled");
  await token.auth.signOut();
});
