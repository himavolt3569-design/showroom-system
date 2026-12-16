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
