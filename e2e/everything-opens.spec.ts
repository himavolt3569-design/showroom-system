import { createClient } from "@supabase/supabase-js";
import { clearTestRows } from "./test-rows";
import { expect, test, type Browser, type Page } from "@playwright/test";

// "Everything opens" (T40–T44), on the test database.
// T40: a product opens read-only for everyone; the form and Delete live on
// /inventory/products/<id>/edit, behind an Edit link only editors see.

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
