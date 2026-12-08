import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page } from "@playwright/test";

// T8 checks: the type-or-pick box adds a new name and picks an existing one
// whatever the letter case; a category with sub-categories can't be deleted;
// view-only staff can't change anything, and staff without products don't see
// the menu item; a photo can be uploaded from the device; the number cards
// filter the page. (The online photo search depends on Openverse, which is
// slow and sometimes down, so it is checked by hand, not here.) Test rows are named "E2E …" and deleted again at the end, so
// they wait in Deleted items (remove at T22 with the test logins).

const adminEmail = process.env.E2E_ADMIN_EMAIL ?? "";
const adminPassword = process.env.E2E_ADMIN_PASSWORD ?? "";
const staffEmail = "e2e-staff@pasalpal.test";
const brand = "E2E Harpic";
const category = "E2E Cleaning";
const sub = "E2E Toilet cleaner";

test.skip(({ isMobile }) => isMobile, "Run once, on the laptop.");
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

/** Logs the test staff member in with a one-time link (like the QR), skipping "choose a password". */
async function logInAsStaff(browser: Browser): Promise<Page> {
  await db.from("profiles").update({ must_change_password: false, is_active: true }).eq("email", staffEmail);
  const { data, error } = await db.auth.admin.generateLink({ type: "magiclink", email: staffEmail });
  if (error) throw new Error(`Couldn't make a login link: ${error.message}`);
  const page = await (await browser.newContext()).newPage();
  await page.goto(`/auth/confirm?token_hash=${data.properties.hashed_token}`);
  await expect(page).not.toHaveURL(/\/login/);
  return page;
}

/** Soft-deletes leftovers of an earlier run, so each run starts with new names. */
async function clearTestRows() {
  const now = new Date().toISOString();
  // Products first: categories and brands that have live products can't be deleted (T9).
  await db.from("products").update({ deleted_at: now }).ilike("name", "E2E %").is("deleted_at", null);
  await db.from("sub_categories").update({ deleted_at: now }).ilike("name", "E2E %").is("deleted_at", null);
  await db.from("categories").update({ deleted_at: now }).ilike("name", "E2E %").is("deleted_at", null);
  await db.from("brands").update({ deleted_at: now }).ilike("name", "E2E %").is("deleted_at", null);
}

async function staffId(): Promise<string> {
  const { data } = await db.from("profiles").select("id").eq("email", staffEmail).single<{ id: string }>();
  return data!.id;
}

async function setStaffSwitch(key: string, allowed: boolean | null) {
  const id = await staffId();
  const { data } = await db.from("person_permissions").update({ allowed }).eq("profile_id", id).eq("permission_key", key).select("profile_id");
  if (!data?.length && allowed !== null) await db.from("person_permissions").insert({ profile_id: id, permission_key: key, allowed });
}

test.beforeAll(clearTestRows);
test.afterAll(async () => {
  await clearTestRows();
  await setStaffSwitch("products.view", null);
  await setStaffSwitch("products.edit", null);
});

test("typing a new brand adds it; typing it again in other letters picks it", async ({ page }) => {
  await logInAsAdmin(page);
  await page.goto("/inventory/categories/brands");
  const box = page.getByRole("combobox", { name: "Find or add a brand" });

  await box.fill(`  ${brand} `);
  await expect(page.getByRole("option", { name: `Add “${brand}”` })).toBeVisible();
  await box.press("Enter");
  await expect(page.getByRole("main").getByRole("status")).toHaveText(`${brand} added.`);
  await expect(page.getByRole("listitem").filter({ hasText: brand })).toBeVisible();

  await box.fill("e2e HARPIC");
  await expect(page.getByRole("option", { name: brand })).toBeVisible();
  await expect(page.getByRole("option", { name: /^Add/ })).toHaveCount(0);
  await box.press("Enter");
  await expect(page.getByRole("main").getByRole("status")).toHaveText(`${brand} is already in the list.`);

  const { data } = await db.from("brands").select("id").ilike("name", brand).is("deleted_at", null);
  expect(data).toHaveLength(1);
});

test("Add Category opens an existing one, adds a new one, and sub-categories work the same", async ({ page }) => {
  await logInAsAdmin(page);
  await page.goto("/inventory/categories");
  await page.getByRole("button", { name: "Add Category" }).first().click();
  await page.getByRole("dialog").getByRole("combobox", { name: "Category name" }).fill(category);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: category })).toBeVisible();
  const url = page.url();

  // Same name, other letters: opens the same category.
  await page.goto("/inventory/categories");
  await page.getByRole("button", { name: "Add Category" }).first().click();
  await page.getByRole("dialog").getByRole("combobox", { name: "Category name" }).fill(category.toUpperCase());
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(url);

  const subBox = page.getByRole("combobox", { name: "Find or add a sub-category" });
  await subBox.fill(sub);
  await subBox.press("Enter");
  await expect(page.getByRole("main").getByRole("status")).toHaveText(`${sub} added.`);
  await subBox.fill(sub.toLowerCase());
  await subBox.press("Enter");
  await expect(page.getByRole("main").getByRole("status")).toHaveText(`${sub} is already in the list.`);

  // A photo from the device: made small in the browser, saved, shown.
  const png = await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 1600;
    canvas.height = 1000;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#ff7a00";
    context.fillRect(0, 0, 1600, 1000);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await page.getByLabel("Upload from device", { exact: true }).setInputFiles({ name: "shelf.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
  const photo = page.getByRole("img", { name: category });
  // The automatic online photo (a .jpg) may already be there when the search
  // answer is cached, so wait for the uploaded one (.webp) to replace it.
  await expect(photo).toHaveAttribute("src", /\/storage\/v1\/object\/public\/category-photos\/.+\.webp$/);
  const { data: saved } = await db.from("categories").select("photo_path, photo_credit").ilike("name", category).is("deleted_at", null).single<{ photo_path: string; photo_credit: unknown }>();
  expect(saved?.photo_path).toMatch(/\.webp$/);
  expect(saved?.photo_credit).toBeNull();

  // With a sub-category, the category can't be deleted.
  await page.reload();
  await expect(page.getByText("Delete its sub-categories and products first.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Delete category" })).toHaveCount(0);

  await page.getByRole("button", { name: `Delete ${sub}` }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: sub })).toHaveCount(0);
  await page.reload();
  await page.getByRole("button", { name: "Delete category" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(page).toHaveURL("/inventory/categories");
  await expect(page.getByRole("link", { name: category, exact: false })).toHaveCount(0);

  // Both wait in Deleted items.
  await page.goto("/settings/records?tab=deleted");
  await expect(page.getByText(category, { exact: true }).first()).toBeVisible();
  await expect(page.getByText(`${category} › ${sub}`).first()).toBeVisible();
});

test("the number cards sit on top and filter the page", async ({ page }) => {
  await logInAsAdmin(page);
  await page.goto("/inventory/categories");
  const categoriesCard = page.getByRole("link", { name: /Total Categories/ });
  await categoriesCard.click();
  await expect(page).toHaveURL("/inventory/categories?show=all");
  await expect(page.getByRole("link", { name: /Total Categories/ })).toHaveAttribute("aria-current", "true");
  await expect(page.getByRole("searchbox", { name: "Search categories…" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Product List" })).toHaveCount(0);

  await page.getByRole("link", { name: /Total Products/ }).click();
  await expect(page).toHaveURL("/inventory/categories?show=products");
  await expect(page.getByRole("heading", { name: "Product List" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "All Categories" })).toHaveCount(0);

  // Tapping the active card again goes back to the main view.
  await page.getByRole("link", { name: /Total Products/ }).click();
  await expect(page).toHaveURL("/inventory/categories");
  await expect(page.getByRole("heading", { name: "All Categories" })).toBeVisible();
});

test("view-only staff can look but not change; without products the menu item is hidden", async ({ browser }) => {
  // The test staff member is a Storekeeper: "See products" on, "Add and edit products" off.
  await setStaffSwitch("products.view", null);
  await setStaffSwitch("products.edit", null);
  const staff = await logInAsStaff(browser);

  await staff.goto("/inventory/categories");
  await expect(staff.getByRole("heading", { level: 1, name: "Product Categories" })).toBeVisible();
  await expect(staff.getByRole("button", { name: "Add Category" })).toHaveCount(0);
  await staff.goto("/inventory/categories/brands");
  await expect(staff.getByText(/Changing them needs/)).toBeVisible();
  await expect(staff.getByRole("combobox")).toHaveCount(0);
  await expect(staff.getByRole("navigation", { name: "Main menu" }).first().getByRole("link", { name: "Categories" })).toBeVisible();

  // Switched off for this person: no menu item, and the page says so.
  await setStaffSwitch("products.view", false);
  await staff.goto("/inventory/categories");
  await expect(staff.getByText(/You can't see products/)).toBeVisible();
  await expect(staff.getByRole("navigation", { name: "Main menu" }).first().getByRole("link", { name: "Categories" })).toHaveCount(0);
  await expect(staff.getByRole("navigation", { name: "Main menu" }).first().getByRole("link", { name: "Stock", exact: true })).toBeVisible();
});
