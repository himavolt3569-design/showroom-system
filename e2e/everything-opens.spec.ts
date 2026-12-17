import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { clearTestRows } from "./test-rows";
import { expect, test, type Browser, type Page } from "@playwright/test";

// "Everything opens" (T40–T44), on the test database.
// T40: a product opens read-only for everyone; the form and Delete live on
// /inventory/products/<id>/edit, behind an Edit link only editors see.
// T41: the product page shows its stock in every place and its latest moves;
// the Stock page narrows to one product with ?product=<id>.

const adminEmail = process.env.E2E_ADMIN_EMAIL ?? "";
const adminPassword = process.env.E2E_ADMIN_PASSWORD ?? "";
const staffEmail = "e2e-staff@pasalpal.test";
const suffix = Date.now().toString(36);
const product = `E2E Opens Soap ${suffix}`;

test.describe.configure({ mode: "serial" });

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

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

let productId = "";

test.beforeAll(async () => {
  await clearTestRows(db);
  const { data: cat } = await db.rpc("pick_or_add_category", { p_name: `E2E Opens ${suffix}` });
  const { data: made, error } = await db.from("products").insert({ name: product, category_id: (cat as { id: string }).id }).select("id").single<{ id: string }>();
  if (error) throw new Error(error.message);
  productId = made!.id;
  const { data: size } = await db.from("product_variants").insert({ product_id: productId, size: "100g", mrp_paisa: 5000, price_paisa: 4500 }).select("id").single<{ id: string }>();
  await db.from("product_costs").insert({ variant_id: size!.id, cost_paisa: 3200 });
});
test.afterAll(async () => {
  await clearTestRows(db);
  await setStaffSwitch("products.view", null);
  await setStaffSwitch("products.edit", null);
  await setStaffSwitch("stock.view", null);
  await setStaffSwitch("stock.move", null);
});

test("a product opens read-only for Prem Sir, with Edit", async ({ page }) => {
  await logInAsAdmin(page);
  await page.goto(`/inventory/products/${productId}`);
  await expect(page.getByRole("heading", { level: 1, name: product })).toBeVisible();
  await expect(page.getByLabel("Product name")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Save product" })).toHaveCount(0);
  const edit = page.getByRole("link", { name: "Edit", exact: true });
  await expect(edit).toBeVisible();
  await expect(edit).toHaveAttribute("href", `/inventory/products/${productId}/edit`);
  // His cost, read-only, in the sizes card; no "you can only see this" line for an editor.
  await expect(page.getByRole("region", { name: "Sizes" }).getByText("Rs 32")).toBeVisible();
  await expect(page.getByText("You can see this product.")).toHaveCount(0);
});

test("Edit opens the form; Save returns to the product", async ({ page }) => {
  await logInAsAdmin(page);
  await page.goto(`/inventory/products/${productId}`);
  await page.getByRole("link", { name: "Edit", exact: true }).click();
  await expect(page).toHaveURL(`/inventory/products/${productId}/edit`);
  await expect(page.getByRole("link", { name: "Back to the product" })).toHaveAttribute("href", `/inventory/products/${productId}`);
  await expect(page.getByRole("link", { name: "Cancel" })).toHaveAttribute("href", `/inventory/products/${productId}`);

  await page.locator("summary").filter({ hasText: "More:" }).first().click();
  await page.getByLabel("Description (optional)").fill(`E2E desc ${suffix}`);
  await page.getByRole("button", { name: "Save product" }).click();
  await expect(page).toHaveURL(new RegExp(`/inventory/products/${productId}(\\?|$)`));
  await expect(page.getByRole("main").getByRole("status")).toHaveText("Saved.");
  await expect(page.getByRole("paragraph").filter({ hasText: `E2E desc ${suffix}` })).toBeVisible();
  await expect(page.getByRole("button", { name: "Save product" })).toHaveCount(0);
});

test("no Edit for people who can only view", async ({ browser }) => {
  await setStaffSwitch("products.view", true);
  await setStaffSwitch("products.edit", false);
  const page = await logInAsStaff(browser);
  await page.goto(`/inventory/products/${productId}`);
  await expect(page.getByRole("heading", { level: 1, name: product })).toBeVisible();
  await expect(page.getByText("You can see this product.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Edit", exact: true })).toHaveCount(0);
  // No cost for staff, not even in the HTML.
  expect(await page.content()).not.toContain("Rs 32");

  await page.goto(`/inventory/products/${productId}/edit`);
  await expect(page.getByText("You can see this product.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save product" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Delete product" })).toHaveCount(0);
  await expect(page.getByLabel("Product name")).toHaveCount(0);
  await page.context().close();
});

test("Delete is on the edit page only", async ({ page }) => {
  await logInAsAdmin(page);
  await page.goto(`/inventory/products/${productId}`);
  await expect(page.getByRole("heading", { level: 1, name: product })).toBeVisible();
  await expect(page.getByRole("button", { name: "Delete product" })).toHaveCount(0);
  await page.goto(`/inventory/products/${productId}/edit`);
  await expect(page.getByRole("button", { name: "Delete product" })).toBeVisible();
});

// ---------------------------------------------------------------- T41

/** The test admin's own client: transfers go through transfer_stock, as on the page. */
async function adminDb(): Promise<SupabaseClient> {
  const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await client.auth.signInWithPassword({ email: adminEmail, password: adminPassword });
  if (error) throw new Error(`Couldn't log in the test admin: ${error.message}`);
  return client;
}

const showroom = `E2E Opens Showroom ${suffix}`;
const stocked = `E2E Opens Stocked ${suffix}`;
let stockedId = "";
let showroomPlace = "";
let transferId = "";

test.describe("T41: stock in every place", () => {
  test.beforeAll(async () => {
    const { data: company } = await db.from("locations").select("id").eq("is_default", true).single<{ id: string }>();
    const { data: cat } = await db.rpc("pick_or_add_category", { p_name: `E2E Opens ${suffix}` });
    const { data: made, error } = await db.from("products").insert({ name: stocked, category_id: (cat as { id: string }).id }).select("id").single<{ id: string }>();
    if (error) throw new Error(error.message);
    stockedId = made!.id;
    const { data: size } = await db.from("product_variants").insert({ product_id: stockedId, size: "1kg", mrp_paisa: 9000, price_paisa: 9000 }).select("id").single<{ id: string }>();
    const { error: inError } = await db.from("stock_movements").insert({ location_id: company!.id, variant_id: size!.id, qty: 7, kind: "in" });
    if (inError) throw new Error(inError.message);
    const admin = await adminDb();
    const { error: shopError } = await admin.rpc("save_shop", { p: { kind: "showroom", name: showroom } });
    if (shopError) throw new Error(shopError.message);
    const { data: shop } = await db.from("shops").select("location_id").eq("name", showroom).single<{ location_id: string }>();
    showroomPlace = shop!.location_id;
    const { data: slip, error: sendError } = await admin.rpc("transfer_stock", {
      p: { from_location_id: company!.id, to_location_id: showroomPlace, note: `E2E ${suffix}`, items: [{ variant_id: size!.id, batch_id: null, qty: 3 }] },
    });
    if (sendError) throw new Error(sendError.message);
    transferId = (slip as { id: string }).id;
  });

  test("stock in every place adds up and opens Stock for one product", async ({ page }) => {
    await logInAsAdmin(page);
    await page.goto(`/inventory/products/${stockedId}`);
    const places = page.getByRole("region", { name: "Stock in every place" });
    await expect(places.getByText("Total 7")).toBeVisible();
    await expect(places.getByRole("link", { name: /^Company\b.*4/ })).toBeVisible();
    const here = places.getByRole("link", { name: new RegExp(`${showroom}.*3`) });
    await expect(here).toBeVisible();
    await here.click();
    await expect(page).toHaveURL(new RegExp(`place=${showroomPlace}.*product=${stockedId}`));
    const main = page.getByRole("main");
    await expect(main.getByText(`Only: ${stocked}`)).toBeVisible();
    // Only this product's rows, here and in the moves.
    await expect(main.getByRole("link", { name: new RegExp(`^${product}`) })).toHaveCount(0);
    await expect(main.getByRole("link", { name: new RegExp(`^${stocked}`) }).first()).toBeVisible();
    await main.getByRole("link", { name: "Show every product" }).click();
    await expect(page).toHaveURL(new RegExp(`place=${showroomPlace}`));
    await expect(page).not.toHaveURL(/product=/);
    await expect(main.getByText(`Only: ${stocked}`)).toHaveCount(0);
  });

  test("latest moves open their slip", async ({ page }) => {
    await logInAsAdmin(page);
    await page.goto(`/inventory/products/${stockedId}`);
    const moves = page.getByRole("region", { name: "Latest stock moves" });
    await expect(moves.getByRole("link", { name: /See all/ })).toHaveAttribute("href", `/inventory/stock?product=${stockedId}`);
    await moves.getByRole("link", { name: /TR\d+/ }).first().click();
    await expect(page).toHaveURL(`/inventory/transfers/${transferId}`);
  });

  test("no stock parts without See stock", async ({ browser }) => {
    await setStaffSwitch("products.view", true);
    await setStaffSwitch("stock.view", false);
    await setStaffSwitch("stock.move", false);
    const page = await logInAsStaff(browser);
    await page.goto(`/inventory/products/${stockedId}`);
    await expect(page.getByRole("heading", { level: 1, name: stocked })).toBeVisible();
    await expect(page.getByRole("region", { name: "Stock in every place" })).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Latest stock moves" })).toHaveCount(0);
    const html = await page.content();
    expect(html).not.toContain("Total 7");
    expect(html).not.toContain(showroom);
    await page.context().close();
  });

  test("a product with nothing in shows 0s and \"No stock moves yet\"", async ({ page }) => {
    await logInAsAdmin(page);
    await page.goto(`/inventory/products/${productId}`);
    const places = page.getByRole("region", { name: "Stock in every place" });
    await expect(places.getByText("Total 0")).toBeVisible();
    await expect(places.getByRole("link", { name: /^Company\b.*0/ })).toBeVisible();
    await expect(page.getByRole("region", { name: "Latest stock moves" }).getByText("No stock moves yet")).toBeVisible();
  });

  test("?product=not-a-uuid on Stock shows every product", async ({ page }) => {
    await logInAsAdmin(page);
    await page.goto("/inventory/stock?product=not-a-uuid");
    await expect(page.getByRole("heading", { level: 1, name: "Stock" })).toBeVisible();
    await expect(page.getByText(/^Only:/)).toHaveCount(0);
    await page.goto("/inventory/stock?product=00000000-0000-4000-8000-000000000000");
    await expect(page.getByRole("heading", { level: 1, name: "Stock" })).toBeVisible();
    await expect(page.getByText(/^Only:/)).toHaveCount(0);
  });
});

// ---------------------------------------------------------------- T42

// T42: cards that filter their list (Write-offs and Counts' Approved and
// Refused, a shop's Owes, Late and Bought this month) and cards that open
// another page (Sales' Total and Bills, Products' Stock value, a branch's
// Items and Pieces). Rows go straight into the database with the secret key.

const visible = (page: Page, code: string) => page.getByRole("main").getByRole("link", { name: new RegExp(`\\b${code}\\b`) }).filter({ visible: true });

test.describe("T42: cards that filter and cards that open", () => {
  let companyId = "";
  let sizeId = "";
  let categoryId = "";
  let adminId = "";

  test.beforeAll(async () => {
    const { data: company } = await db.from("locations").select("id").eq("is_default", true).single<{ id: string }>();
    companyId = company!.id;
    const { data: size } = await db.from("product_variants").select("id").eq("product_id", productId).single<{ id: string }>();
    sizeId = size!.id;
    const { data: cat } = await db.rpc("pick_or_add_category", { p_name: `E2E Opens ${suffix}` });
    categoryId = (cat as { id: string }).id;
    const { data: me } = await db.from("profiles").select("id").eq("email", adminEmail).single<{ id: string }>();
    adminId = me!.id;
  });

  async function writeOff(refuse: boolean): Promise<string> {
    const { data, error } = await db.from("write_offs").insert({
      location_id: companyId, variant_id: sizeId, qty: 1, reason: "damaged", photo_path: "e2e/none.webp", requested_by: adminId,
    }).select("id, code").single<{ id: string; code: string }>();
    if (error) throw new Error(error.message);
    if (refuse) {
      const { error: no } = await db.from("write_offs").update({ status: "refused", decided_by: adminId, decided_at: new Date().toISOString(), decision_note: "E2E no" }).eq("id", data!.id);
      if (no) throw new Error(no.message);
    }
    return data!.code;
  }

  test("Refused filters write-offs and Back keeps it", async ({ page }) => {
    const waiting = await writeOff(false);
    const refused = await writeOff(true);
    await logInAsAdmin(page);
    await page.goto("/inventory/write-offs");
    await expect(visible(page, waiting)).toHaveCount(1);
    await expect(visible(page, refused)).toHaveCount(1);

    const card = page.getByRole("link", { name: /^Refused/ });
    await card.click();
    await expect(page).toHaveURL(/\/inventory\/write-offs\?show=refused$/);
    await expect(page.getByRole("link", { name: /^Refused/ })).toHaveAttribute("aria-current", "true");
    await expect(visible(page, refused)).toHaveCount(1);
    await expect(visible(page, waiting)).toHaveCount(0);

    await visible(page, refused).click();
    await expect(page).toHaveURL(/\/inventory\/write-offs\/[0-9a-f-]{36}$/);
    await page.goBack();
    await expect(page).toHaveURL(/\?show=refused$/);
    await expect(visible(page, refused)).toHaveCount(1);
    await expect(visible(page, waiting)).toHaveCount(0);

    await page.getByRole("link", { name: /^Refused/ }).click();
    await expect(page).toHaveURL(/\/inventory\/write-offs$/);
    await expect(visible(page, waiting)).toHaveCount(1);
    await expect(visible(page, refused)).toHaveCount(1);
  });

  test("?show=nonsense on Write-offs shows all", async ({ page }) => {
    await logInAsAdmin(page);
    await page.goto("/inventory/write-offs?show=nonsense");
    await expect(page.getByRole("heading", { level: 2, name: "All write-offs" })).toBeVisible();
    await expect(page.getByRole("main").locator("[aria-current]")).toHaveCount(0);
  });

  test("Approved filters counts and Back keeps it", async ({ page }) => {
    const now = new Date().toISOString();
    const count = async (status: "approved" | "refused") => {
      const { data, error } = await db.from("stock_counts").insert({
        location_id: companyId, category_id: categoryId, status, started_by: adminId, sent_by: adminId, sent_at: now,
        decided_by: adminId, decided_at: now, decision_note: status === "refused" ? "E2E no" : null,
      }).select("code").single<{ code: string }>();
      if (error) throw new Error(error.message);
      return data!.code;
    };
    const approved = await count("approved");
    const refused = await count("refused");
    await logInAsAdmin(page);
    await page.goto("/inventory/counts");
    await page.getByRole("link", { name: /^Approved/ }).click();
    await expect(page).toHaveURL(/\/inventory\/counts\?show=approved$/);
    await expect(page.getByRole("link", { name: /^Approved/ })).toHaveAttribute("aria-current", "true");
    await expect(visible(page, approved)).toHaveCount(1);
    await expect(visible(page, refused)).toHaveCount(0);

    await visible(page, approved).click();
    await expect(page).toHaveURL(/\/inventory\/counts\/[0-9a-f-]{36}$/);
    await page.goBack();
    await expect(page).toHaveURL(/\?show=approved$/);
    await expect(visible(page, approved)).toHaveCount(1);
    await expect(visible(page, refused)).toHaveCount(0);

    // Prem Sir has no Refused card (his fourth card is the money), but the address still works.
    await page.goto("/inventory/counts?show=refused");
    await expect(visible(page, refused)).toHaveCount(1);
    await expect(visible(page, approved)).toHaveCount(0);
  });

  test("a shop's Late card shows only late bills", async ({ page }) => {
    const name = `E2E Opens Shop ${suffix}`;
    const { data: shop, error } = await db.from("shops").insert({
      kind: "external", name, contact_name: "Hari Sharma", phone: "9800000003", price_pct: 25, credit_on: true, credit_limit_paisa: 2000000, credit_days: 30,
    }).select("id").single<{ id: string }>();
    if (error) throw new Error(error.message);
    const day = (n: number) => new Date(Date.now() + (5 * 60 + 45) * 60_000 + n * 86400_000).toISOString().slice(0, 10);
    const bill = async (paisa: number, dueOn: string) => {
      const { data, error: billError } = await db.from("sales").insert({
        location_id: companyId, subtotal_paisa: paisa, discount_paisa: 0, total_paisa: paisa, vat_charged: false, vat_paisa: 0, change_paisa: 0,
        customer_name: name, sold_by: adminId, shop_id: shop!.id, credit_days: 30, due_on: dueOn, from_account_paisa: 0,
      }).select("code").single<{ code: string }>();
      if (billError) throw new Error(billError.message);
      return data!.code;
    };
    const late = await bill(30000, day(-15));
    const notYet = await bill(20000, day(20));

    await logInAsAdmin(page);
    await page.goto(`/branches/${shop!.id}`);
    const cards = page.getByRole("region", { name: "What it owes" });
    await expect(visible(page, late)).toHaveCount(1);
    await expect(visible(page, notYet)).toHaveCount(1);

    await cards.getByRole("link", { name: /^Late/ }).click();
    await expect(page).toHaveURL(new RegExp(`/branches/${shop!.id}\\?bills=late$`));
    await expect(cards.getByRole("link", { name: /^Late/ })).toHaveAttribute("aria-current", "true");
    await expect(visible(page, late)).toHaveCount(1);
    await expect(visible(page, notYet)).toHaveCount(0);

    await cards.getByRole("link", { name: /^Owes/ }).click();
    await expect(page).toHaveURL(/\?bills=owing$/);
    await expect(visible(page, late)).toHaveCount(1);
    await expect(visible(page, notYet)).toHaveCount(1);

    await cards.getByRole("link", { name: /^Owes/ }).click();
    await expect(page).toHaveURL(new RegExp(`/branches/${shop!.id}$`));
    await page.goto(`/branches/${shop!.id}?bills=nonsense`);
    await expect(visible(page, late)).toHaveCount(1);
    await expect(visible(page, notYet)).toHaveCount(1);
  });

  test("Sales Total opens Bills with the same period and place", async ({ page }) => {
    await logInAsAdmin(page);
    await page.goto(`/sales?period=year&place=${companyId}`);
    const main = page.getByRole("main");
    const total = main.getByRole("link", { name: /^Total Sales/ });
    const value = (await total.textContent())!.match(/Rs [\d,.]+[KLC]?/)![0];
    await total.click();
    await expect(page).toHaveURL(new RegExp(`/sales/bills\\?period=year&place=${companyId}$`));
    await expect(main.getByText(/^Total sales/).locator("..")).toContainText(value);
    await page.goBack();
    await main.getByRole("link", { name: /^Bills/ }).first().click();
    await expect(page).toHaveURL(new RegExp(`/sales/bills\\?period=year&place=${companyId}$`));
  });

  test("Products Stock value opens Stock", async ({ page }) => {
    await logInAsAdmin(page);
    await page.goto("/inventory/products");
    await page.getByRole("main").getByRole("link", { name: /^Total Stock Value/ }).click();
    await expect(page).toHaveURL(/\/inventory\/stock$/);
  });

  test("a branch's Items card opens its Stock", async ({ page }) => {
    const { data: shop } = await db.from("shops").select("id").eq("name", showroom).single<{ id: string }>();
    await logInAsAdmin(page);
    await page.goto(`/branches/${shop!.id}`);
    const main = page.getByRole("main");
    await expect(main.getByRole("link", { name: /^Pieces/ })).toHaveAttribute("href", `/inventory/stock?place=${showroomPlace}&show=in`);
    await main.getByRole("link", { name: /^Items/ }).click();
    await expect(page).toHaveURL(new RegExp(`/inventory/stock\\?place=${showroomPlace}&show=in$`));
    await expect(main.getByRole("link", { name: new RegExp(`^${stocked}`) }).first()).toBeVisible();
  });
});

// ---------------------------------------------------------------- T43

// T43: the search boxes on Products, Stock, Suppliers and Branches keep their
// text in ?q=, so Back from a row returns to the same searched list.

test.describe("T43: Back keeps the search", () => {
  const supplier = `E2E Opens Supplier ${suffix}`;
  const otherSupplier = `E2E Opens Vendor ${suffix}`;
  const kirana = `E2E Opens Kirana ${suffix}`;
  let companyId = "";
  let suppliersWereOn = false;

  test.beforeAll(async () => {
    const { data: company } = await db.from("locations").select("id").eq("is_default", true).single<{ id: string }>();
    companyId = company!.id;
    // Suppliers shows only when switched on (Settings → General); put back as it was after.
    const { data: settings } = await db.from("company_settings").select("suppliers_on").single<{ suppliers_on: boolean }>();
    suppliersWereOn = Boolean(settings?.suppliers_on);
    await db.from("company_settings").update({ suppliers_on: true }).eq("id", true);
    const { error } = await db.from("suppliers").insert([{ name: supplier }, { name: otherSupplier }]);
    if (error) throw new Error(error.message);
    const { error: shopError } = await db.from("shops").insert({
      kind: "external", name: kirana, contact_name: "Sita Sharma", phone: "9800000004", price_pct: 25, credit_on: false,
    });
    if (shopError) throw new Error(shopError.message);
  });
  test.afterAll(async () => {
    await db.from("company_settings").update({ suppliers_on: suppliersWereOn }).eq("id", true);
  });

  /** Types `word` in the list's search box, opens `row`, presses Back: the box and the list are as they were. */
  async function searchOpenBack(page: Page, path: string, word: string, row: string, hidden: string) {
    // The searched list: the innermost section holding the box (Products also has a Stock alerts card).
    const list = page.getByRole("main").locator("section:has(input[type=search])").last();
    const box = list.getByRole("searchbox").filter({ visible: true });
    const rows = (name: string) => list.getByRole("link", { name: new RegExp(`\\b${name}\\b`) }).filter({ visible: true });
    await page.goto(path);
    await box.fill(word);
    await expect.poll(() => new URL(page.url()).searchParams.get("q")).toBe(word);
    await expect(rows(hidden)).toHaveCount(0);
    const before = page.url();
    await rows(row).first().click();
    await expect(page).not.toHaveURL(before);
    await page.goBack();
    await expect(page).toHaveURL(before);
    await expect(box).toHaveValue(word);
    await expect(rows(row).first()).toBeVisible();
    await expect(rows(hidden)).toHaveCount(0);
  }

  test("search survives Back on Products, Stock, Suppliers and Branches", async ({ page }) => {
    await logInAsAdmin(page);
    await searchOpenBack(page, "/inventory/products", `Stocked ${suffix}`, stocked, product);
    await searchOpenBack(page, `/inventory/stock?place=${companyId}`, `Stocked ${suffix}`, stocked, product);
    // The place stays in the address beside the search.
    expect(new URL(page.url()).searchParams.get("place")).toBe(companyId);
    await searchOpenBack(page, "/suppliers", `Supplier ${suffix}`, supplier, otherSupplier);
    await searchOpenBack(page, "/branches", `Kirana ${suffix}`, kirana, showroom);
  });

  test("a search in the address fills the box", async ({ page }) => {
    await logInAsAdmin(page);
    await page.goto(`/suppliers?q=${encodeURIComponent(`Vendor ${suffix}`)}`);
    await expect(page.getByRole("main").getByRole("searchbox").filter({ visible: true }).first()).toHaveValue(`Vendor ${suffix}`);
    await expect(visible(page, otherSupplier).first()).toBeVisible();
    await expect(visible(page, supplier)).toHaveCount(0);
    // Clearing the box takes q out of the address.
    await page.getByRole("main").getByRole("searchbox").filter({ visible: true }).first().fill("");
    await expect.poll(() => new URL(page.url()).searchParams.has("q")).toBe(false);
  });
});
