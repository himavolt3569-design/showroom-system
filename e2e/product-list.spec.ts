import { createClient } from "@supabase/supabase-js";
import { clearTestRows } from "./test-rows";
import { expect, test, type Page } from "@playwright/test";

// T10 checks: the Products page shows product photo cards; the category list,
// sub-category chips, brand filter and "No Price Yet" card narrow it through
// the address; search finds a product by name, code or brand; the List view
// shows the table. Test rows are named "E2E …" and deleted at the end
// (remove at T22). With SHOTS_DIR set, it also saves screenshots there.

const adminEmail = process.env.E2E_ADMIN_EMAIL ?? "";
const adminPassword = process.env.E2E_ADMIN_PASSWORD ?? "";
const shots = process.env.SHOTS_DIR;

test.skip(({ isMobile }) => isMobile, "Run once, on the laptop.");
test.describe.configure({ mode: "serial" });

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const DRINKS = "E2E List Drinks";
const CLEANING = "E2E List Cleaning";
const HALF_LITRE = "E2E 500 ml";
const BRAND = "E2E List Brand";


async function one<T>(query: PromiseLike<{ data: T | null; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await query;
  if (error || !data) throw new Error(`Seeding failed: ${error?.message}`);
  return data;
}

/** Copies a few category photos into the product-photos bucket (same paths every run). */
async function seedPhotos(): Promise<string[]> {
  const { data } = await db.from("categories").select("photo_path").not("photo_path", "is", null).is("deleted_at", null).limit(3);
  const paths: string[] = [];
  for (const [index, row] of (data ?? []).entries()) {
    const file = await db.storage.from("category-photos").download(row.photo_path as string);
    if (!file.data) continue;
    const path = `e2e-t10/${index + 1}.webp`;
    const { error } = await db.storage.from("product-photos").upload(path, file.data, { upsert: true, contentType: "image/webp" });
    if (!error) paths.push(path);
  }
  return paths;
}

type Seeded = { codes: Record<string, string>; drinksId: string };

async function seed(): Promise<Seeded> {
  const photos = await seedPhotos();
  const drinks = await one(db.from("categories").insert({ name: DRINKS }).select("id").single<{ id: string }>());
  const cleaning = await one(db.from("categories").insert({ name: CLEANING }).select("id").single<{ id: string }>());
  const half = await one(db.from("sub_categories").insert({ name: HALF_LITRE, category_id: drinks.id }).select("id").single<{ id: string }>());
  const brand = await one(db.from("brands").insert({ name: BRAND }).select("id").single<{ id: string }>());

  // name, category, sub-category, brand, [size, mrp Rs, price Rs] per size (price null = no price yet)
  const rows: [string, string, string | null, string | null, [string | null, number | null, number | null][]][] = [
    ["E2E Cola", drinks.id, half.id, brand.id, [["500 ml", 60, 55], ["1 litre", 110, 100]]],
    ["E2E Lemon Soda", drinks.id, null, brand.id, [["500 ml", 50, 50]]],
    ["E2E Mango Juice", drinks.id, null, null, [["1 litre", 180, 160]]],
    ["E2E Toilet Cleaner", cleaning.id, null, null, [["500 ml", 150, 150]]],
    ["E2E Floor Cleaner", cleaning.id, null, null, [[null, null, null]]],
  ];
  const codes: Record<string, string> = {};
  for (const [index, [name, category, sub, brandId, sizes]] of rows.entries()) {
    const product = await one(
      db.from("products")
        .insert({ name, category_id: category, sub_category_id: sub, brand_id: brandId, photo_path: photos[index] ?? null })
        .select("id, code")
        .single<{ id: string; code: string }>(),
    );
    codes[name] = product.code;
    await one(
      db.from("product_variants").insert(
        sizes.map(([size, mrp, price], n) => ({
          product_id: product.id, ordinal: n + 1, code: `${product.code}-${n + 1}`, size, sort: n,
          mrp_paisa: mrp === null ? null : mrp * 100, price_paisa: price === null ? null : price * 100,
        })),
      ).select("id"),
    );
  }
  return { codes, drinksId: drinks.id };
}

let seeded: Seeded;

test.beforeAll(async () => {
  await clearTestRows(db);
  seeded = await seed();
});
test.afterAll(() => clearTestRows(db));

async function logInAsAdmin(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(adminEmail);
  await page.getByLabel("Password", { exact: true }).fill(adminPassword);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await expect(page).toHaveURL("/");
}

const grid = (page: Page) => page.getByRole("main").getByRole("list", { name: "Inventory Management" });
const card = (page: Page, name: string) => grid(page).getByRole("listitem").filter({ hasText: name });

test("the Products page lists, filters and searches products", async ({ page }) => {
  await logInAsAdmin(page);
  await page.goto("/inventory/products");
  const main = page.getByRole("main");

  // Photo cards with price, sizes and the "No price yet" badge.
  await expect(card(page, "E2E Cola")).toContainText("Rs 55 – Rs 100");
  // Cards show stock, as in the mockup (T13); the List view still has code and sizes.
  await expect(card(page, "E2E Cola")).toContainText("Out of stock");
  await expect(card(page, "E2E Floor Cleaner")).toContainText("No price yet");

  // The category list narrows it, and is in the address.
  const categories = main.getByRole("navigation", { name: "Categories" });
  await categories.getByRole("link", { name: new RegExp(CLEANING) }).click();
  await expect(page).toHaveURL(/category=/);
  await expect(grid(page).getByRole("listitem")).toHaveCount(2);
  await expect(card(page, "E2E Toilet Cleaner")).toBeVisible();

  // Sub-category chips of the chosen category.
  await categories.getByRole("link", { name: new RegExp(DRINKS) }).click();
  await expect(grid(page).getByRole("listitem")).toHaveCount(3);
  await main.getByRole("navigation", { name: `Sub-categories of ${DRINKS}` }).getByRole("link", { name: new RegExp(HALF_LITRE) }).click();
  await expect(page).toHaveURL(/sub=/);
  await expect(grid(page).getByRole("listitem")).toHaveCount(1);
  await expect(card(page, "E2E Cola")).toBeVisible();

  // A shared link opens the same list; the brand filter keeps the category.
  await page.goto(`/inventory/products?category=${seeded.drinksId}`);
  await main.getByRole("combobox", { name: "Brand" }).click();
  await page.getByRole("option", { name: new RegExp(BRAND) }).click();
  await expect(page).toHaveURL(new RegExp(`category=${seeded.drinksId}&brand=`));
  await expect(grid(page).getByRole("listitem")).toHaveCount(2);

  // Search by name, code or brand.
  await page.goto("/inventory/products");
  const search = main.getByRole("searchbox", { name: "Search by name, code or brand…" });
  await search.fill(seeded.codes["E2E Mango Juice"]);
  await expect(grid(page).getByRole("listitem")).toHaveCount(1);
  await expect(card(page, "E2E Mango Juice")).toBeVisible();
  await search.fill(BRAND);
  await expect(grid(page).getByRole("listitem")).toHaveCount(2);
  await search.fill("e2e toilet");
  await expect(card(page, "E2E Toilet Cleaner")).toBeVisible();

  // The List view is the table, searched from the same box.
  await main.getByRole("group", { name: "Show as" }).getByRole("link", { name: "List" }).click();
  await expect(page).toHaveURL(/view=list/);
  const table = main.getByRole("table").filter({ has: page.getByRole("columnheader", { name: "Price" }) });
  await expect(table).toBeVisible();
  await search.fill("E2E Lemon");
  await expect(table.getByRole("link", { name: "E2E Lemon Soda", exact: true })).toBeVisible();
  await expect(table.getByRole("link", { name: "E2E Cola", exact: true })).toHaveCount(0);

  // The "No Price Yet" card shows only products without a price.
  await page.goto("/inventory/products");
  await main.getByRole("link", { name: /No Price Yet/ }).click();
  await expect(page).toHaveURL(/price=none/);
  await expect(card(page, "E2E Floor Cleaner")).toBeVisible();
  await expect(card(page, "E2E Cola")).toHaveCount(0);

  // Parts that need stock or sales say when they come.
  await expect(main.getByRole("heading", { name: "Stock Alerts" })).toBeVisible();
  await expect(main.getByText("Comes with Sales")).toBeVisible();
});

test("screenshots for the developer", async ({ page }) => {
  test.skip(!shots, "Only with SHOTS_DIR.");
  await logInAsAdmin(page);
  for (const [name, width, height] of [["laptop", 1440, 1000], ["tablet", 820, 1180], ["phone", 390, 844]] as const) {
    await page.setViewportSize({ width, height });
    await page.goto("/inventory/products");
    await expect(card(page, "E2E Cola")).toBeVisible();
    await page.waitForLoadState("networkidle");
    await page.screenshot({ path: `${shots}/products-${name}.png`, fullPage: true });
    await page.goto(`/inventory/products?category=${seeded.drinksId}&view=list`);
    await expect(page.getByRole("main").getByRole("link", { name: "E2E Cola" }).first()).toBeVisible();
    await page.screenshot({ path: `${shots}/products-${name}-list.png`, fullPage: true });
  }
});
