import { createClient } from "@supabase/supabase-js";
import { clearTestRows } from "./test-rows";
import { expect, test, type Browser, type Page } from "@playwright/test";

// T9 checks: Super Admin adds a product with 2 sizes and quantity prices
// (Harpic: 2 for Rs 280, 3 for Rs 400); the form refuses a discount of 100% or more;
// removing a size on the edit page deletes it; deleting a product moves it to
// Deleted items; staff who may only see products get a read-only page, and
// staff who may edit but not change prices get locked price fields.
// Test rows are named "E2E …" and deleted at the end (remove at T22).

const adminEmail = process.env.E2E_ADMIN_EMAIL ?? "";
const adminPassword = process.env.E2E_ADMIN_PASSWORD ?? "";
const staffEmail = "e2e-staff@pasalpal.test";
const product = "E2E Harpic Toilet Cleaner";
const category = "E2E Product Cleaning";
const brand = "E2E Product Brand";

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


const sizeCard = (page: Page, index: number) => page.locator("form ol > li").nth(index);
/** Opens the folded optional boxes: the product's own, or a size card's. */
const more = (where: Page | ReturnType<typeof sizeCard>) => where.locator("summary").filter({ hasText: "More:" }).first().click();

test.beforeAll(() => clearTestRows(db));
test.afterAll(async () => {
  await clearTestRows(db);
  await setStaffSwitch("products.view", null);
  await setStaffSwitch("products.edit", null);
});

test("Super Admin adds a product with 2 sizes and quantity prices", async ({ page }) => {
  await logInAsAdmin(page);
  await page.goto("/inventory/products");
  await page.getByRole("link", { name: "Add Product" }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Add a product" })).toBeVisible();

  await page.getByLabel("Product name").fill(product);
  const categoryBox = page.getByRole("combobox", { name: "Category", exact: true });
  await categoryBox.fill(category);
  await categoryBox.press("Enter");
  await expect(categoryBox).toHaveValue(category);
  await expect(page.getByLabel("Agent commission (% of MRP) (optional)")).toBeHidden();
  await more(page);
  const brandBox = page.getByRole("combobox", { name: "Brand (optional)" });
  await brandBox.fill(brand);
  await brandBox.press("Enter");
  await expect(brandBox).toHaveValue(brand);
  await page.getByLabel("Agent commission (% of MRP) (optional)").fill("20");

  const first = sizeCard(page, 0);
  await first.getByLabel("Size (optional)", { exact: true }).fill("500ml");
  // The themed dropdown: opens in the top layer, picks with a click.
  await first.getByRole("combobox", { name: "Sold by" }).click();
  // In the top layer, so the bottom tabs and the ＋ button can't cover it.
  expect(await page.getByRole("listbox").evaluate((list) => list.matches(":popover-open"))).toBe(true);
  await page.getByRole("option", { name: "Bottle" }).click();
  await expect(first.getByRole("combobox", { name: "Sold by" })).toHaveText("Bottle");
  await first.getByLabel("MRP (Rs)").fill("160");
  // No discount: the counter sells at MRP.
  await expect(first.getByText("Customer pays Rs 160")).toBeVisible();
  await first.getByLabel("Discount % (off MRP)").fill("6.25");
  await expect(first.getByText("Customer pays Rs 150")).toBeVisible();

  // Wrong first: a discount of 100% or more is refused, and nothing is saved.
  await first.getByLabel("Discount % (off MRP)").fill("120");
  await page.getByRole("button", { name: "Save product" }).click();
  await expect(first.getByText("Type the discount as a %, from 0 to 99.99.")).toBeVisible();
  await first.getByLabel("Discount % (off MRP)").fill("6.25");

  await more(first);
  await first.getByRole("button", { name: "Add a quantity price" }).click();
  await first.getByLabel("Pieces").nth(0).fill("2");
  await first.getByLabel("Price for all (Rs)").nth(0).fill("280");
  await first.getByRole("button", { name: "Add a quantity price" }).click();
  await expect(first.getByLabel("Pieces").nth(1)).toHaveValue("3");
  await first.getByLabel("Price for all (Rs)").nth(1).fill("400");
  await expect(first.getByText("Example: 5 pieces cost Rs 680 (3 + 2).")).toBeVisible();

  await page.getByRole("button", { name: "Add another size" }).click();
  const second = sizeCard(page, 1);
  // Size from the category's sub-categories: add "1L" as a sub-category, then pick it.
  const subBox = page.getByRole("combobox", { name: "Sub-category (optional)" });
  await subBox.fill("1L");
  await subBox.press("Enter");
  await expect(subBox).toHaveValue("1L");
  await subBox.fill(""); // not the product's sub-category, only a size to pick
  await second.getByRole("button", { name: `Pick from ${category} sub-categories (1)` }).click();
  await second.getByRole("button", { name: "1L", exact: true }).click();
  await expect(second.getByLabel("Size (optional)", { exact: true })).toHaveValue("1L");
  // Picking a size also sets how it is sold: "1L" → Litre.
  await expect(second.getByRole("combobox", { name: "Sold by" })).toHaveText("Litre");
  await second.getByLabel("MRP (Rs)").fill("320");
  await second.getByLabel("Discount % (off MRP)").fill("12.5");

  // A photo of his own product from the device: previewed now, saved with the product.
  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 1200;
    canvas.height = 1200;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#0f6b4f";
    context.fillRect(0, 0, 1200, 1200);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await page.getByLabel("Add a photo", { exact: true }).setInputFiles({ name: "bottle.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
  await expect(page.getByText("The photo is saved together with the product.")).toBeVisible();
  await expect(page.getByRole("img", { name: product })).toHaveAttribute("src", /^blob:/);

  await page.getByRole("button", { name: "Save product" }).click();
  await expect(page).toHaveURL(/\/inventory\/products\/[0-9a-f-]{36}\?added=P\d{4}/);
  await expect(page.getByRole("img", { name: product })).toHaveAttribute("src", /\/storage\/v1\/object\/public\/product-photos\/.+\.webp$/);
  await expect(page.getByRole("main").getByRole("status")).toHaveText(/P\d{4} added\./);
  await expect(page.getByRole("heading", { level: 1, name: product })).toBeVisible();

  const { data } = await db
    .from("products")
    .select("code, commission_pct, sub_category_id, photo_path, photo_credit, product_variants(code, size, unit, mrp_paisa, price_paisa, qty_prices, deleted_at)")
    .eq("name", product)
    .is("deleted_at", null)
    .single();
  const sizes = (data!.product_variants as { code: string; size: string; unit: string; mrp_paisa: number; price_paisa: number; qty_prices: unknown }[])
    .sort((a, b) => a.code.localeCompare(b.code));
  expect(Number(data!.commission_pct)).toBe(20);
  expect(data!.sub_category_id).toBeNull();
  expect(data!.photo_path).toMatch(/\.webp$/);
  expect(data!.photo_credit).toBeNull();
  expect(sizes.map((s) => s.code)).toEqual([`${data!.code}-1`, `${data!.code}-2`]);
  expect(sizes[0]).toMatchObject({ size: "500ml", unit: "bottle", mrp_paisa: 16000, price_paisa: 15000, qty_prices: [{ qty: 2, price: 28000 }, { qty: 3, price: 40000 }] });
  expect(sizes[1]).toMatchObject({ size: "1L", unit: "litre", mrp_paisa: 32000, price_paisa: 28000, qty_prices: [] });

  // It shows in the list with its price range, and the category counts it.
  await page.goto("/inventory/products?view=list");
  await page.getByRole("main").getByRole("searchbox").fill("e2e harpic");
  const row = page.getByRole("row").filter({ hasText: product });
  await expect(row).toContainText("Rs 150 – Rs 280");
  await expect(row).toContainText(category);
  await expect(row.locator("img")).toHaveAttribute("src", /product-photos/);
});

test("removing a size on the edit page deletes it; deleting the product moves it to Deleted items", async ({ page }) => {
  await logInAsAdmin(page);
  await page.goto("/inventory/products");
  await page.getByRole("link", { name: product }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: product })).toBeVisible();
  await page.getByRole("link", { name: "Edit", exact: true }).click();

  // Remove the photo: saved at once on a saved product.
  await page.getByRole("button", { name: "Remove photo" }).click();
  await expect(page.getByLabel("Add a photo", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Find photos online" })).toHaveCount(0);

  await sizeCard(page, 1).getByRole("button", { name: /Remove this size/ }).click();
  await page.getByRole("button", { name: "Save product" }).click();
  await expect(page.getByRole("main").getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  const { data: sizes } = await db.from("product_variants").select("size, deleted_at, products!inner(name, deleted_at)").eq("products.name", product).is("products.deleted_at", null);
  expect(sizes!.find((s) => s.size === "1L")?.deleted_at).not.toBeNull();
  expect(sizes!.find((s) => s.size === "500ml")?.deleted_at).toBeNull();

  // A size added on the edit page, saved twice, is there once.
  await page.goto(`${page.url().split("?")[0]}/edit`);
  await page.getByRole("button", { name: "Add another size" }).click();
  await sizeCard(page, 1).getByLabel("Size (optional)", { exact: true }).fill("2L");
  await page.getByRole("button", { name: "Save product" }).click();
  await expect(page.getByRole("main").getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  await page.goto(`${page.url().split("?")[0]}/edit`);
  await expect(sizeCard(page, 1).getByText(/Our code P\d{4}-\d/)).toBeVisible();
  await page.getByRole("button", { name: "Save product" }).click();
  await expect(page.getByRole("main").getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  const { data: twoLitre } = await db.from("product_variants").select("id, products!inner(name, deleted_at)")
    .eq("size", "2L").is("deleted_at", null).eq("products.name", product).is("products.deleted_at", null);
  expect(twoLitre).toHaveLength(1);

  // A category that has products can't be deleted.
  const { data: cat } = await db.from("categories").select("id").eq("name", category).is("deleted_at", null).single<{ id: string }>();
  await page.goto(`/inventory/categories/${cat!.id}`);
  await expect(page.getByText("1 product")).toBeVisible();

  await page.goto("/inventory/products");
  await page.getByRole("link", { name: product }).first().click();
  await page.getByRole("link", { name: "Edit", exact: true }).click();
  await page.getByRole("button", { name: "Delete product" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(page).toHaveURL("/inventory/products");
  await page.goto("/settings/records?tab=deleted");
  await expect(page.getByText(new RegExp(`P\\d{4} · ${product}`)).first()).toBeVisible();
});

test("staff: see-only gets a read-only page; edit without prices gets locked price fields", async ({ browser }) => {
  // A product to look at, made directly (as the secret key may).
  const { data: cat } = await db.rpc("pick_or_add_category", { p_name: "E2E Staff Products" });
  await db.from("products").insert({ name: "E2E Staff Soap", category_id: (cat as { id: string }).id }).select("id").single();
  const { data: soap } = await db.from("products").select("id").eq("name", "E2E Staff Soap").is("deleted_at", null).single<{ id: string }>();
  await db.from("product_variants").insert({ product_id: soap!.id, size: "100g", mrp_paisa: 5000, price_paisa: 4500 });

  await setStaffSwitch("products.view", true);
  await setStaffSwitch("products.edit", false);
  const page = await logInAsStaff(browser);
  await page.goto("/inventory/products");
  await expect(page.getByRole("link", { name: "Add Product" })).toHaveCount(0);
  await page.goto(`/inventory/products/${soap!.id}`);
  await expect(page.getByText("You can see this product.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save product" })).toHaveCount(0);
  await expect(page.getByText("Rs 45")).toBeVisible();

  await setStaffSwitch("products.edit", true);
  await page.goto(`/inventory/products/${soap!.id}/edit`);
  await expect(page.getByText("Prices need \"Change prices\".", { exact: false })).toBeVisible();
  await expect(sizeCard(page, 0).getByLabel("MRP (Rs)")).toBeDisabled();
  await sizeCard(page, 0).getByLabel("Size (optional)", { exact: true }).fill("125g");
  await page.getByRole("button", { name: "Save product" }).click();
  await expect(page.getByRole("main").getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  const { data: size } = await db.from("product_variants").select("size, mrp_paisa").eq("product_id", soap!.id).is("deleted_at", null).single();
  expect(size).toEqual({ size: "125g", mrp_paisa: 5000 });
  await page.context().close();
});

test("stock typed on the product form can be sold at once; saving again doesn't add it twice", async ({ page }) => {
  const name = "E2E Stocked Biscuit";
  const shots = process.env.SHOTS_DIR;
  const onHand = async () => {
    const { data } = await db.from("products").select("product_variants(size, stock_movements(qty), product_batches(batch_no, expires_on))").eq("name", name).is("deleted_at", null).single();
    const sizes = data!.product_variants as unknown as { size: string; stock_movements: { qty: number }[]; product_batches: { batch_no: string; expires_on: string }[] }[];
    return Object.fromEntries(sizes.map((s) => [s.size, { qty: s.stock_movements.reduce((n, m) => n + m.qty, 0), batches: s.product_batches }]));
  };
  await logInAsAdmin(page);
  await page.goto("/inventory/products/new");
  await page.getByLabel("Product name").fill(name);
  const categoryBox = page.getByRole("combobox", { name: "Category", exact: true });
  await categoryBox.fill(category);
  await categoryBox.press("Enter");
  await expect(categoryBox).toHaveValue(category);
  const first = sizeCard(page, 0);
  await first.getByLabel("Size (optional)", { exact: true }).fill("Small");
  await first.getByLabel("MRP (Rs)").fill("25");
  await first.getByLabel("Discount % (off MRP)").fill("20");

  // An expiry date needs a batch number; nothing is saved until it is right.
  await first.getByLabel("Stock now (Piece)").fill("45");
  await more(first);
  await first.getByLabel("Expiry date").fill("2031-06-30");
  await first.locator("summary").click(); // folded again: the mistake opens it by itself
  await expect(first.getByLabel("Expiry date")).toBeHidden();
  await page.getByRole("button", { name: "Save product" }).click();
  await expect(first.getByLabel("Batch number")).toBeVisible();
  await expect(first.getByText("Type the batch number (up to 40 letters).")).toBeVisible();
  await first.getByLabel("Batch number").fill("E2E BISC 1");
  if (shots) {
    await first.getByLabel("Stock now (Piece)").evaluate((el) => el.scrollIntoView({ block: "center" }));
    await page.screenshot({ path: `${shots}/add-stock-laptop.png` });
    await page.setViewportSize({ width: 360, height: 800 });
    await first.getByLabel("Stock now (Piece)").evaluate((el) => el.scrollIntoView({ block: "center" }));
    await page.screenshot({ path: `${shots}/add-stock-phone.png` });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    await page.setViewportSize({ width: 1280, height: 720 });
  }
  await page.getByRole("button", { name: "Save product" }).click();
  await expect(page).toHaveURL(/\/inventory\/products\/[0-9a-f-]{36}\?added=P\d{4}$/);
  const productUrl = page.url().split("?")[0];
  expect(await onHand()).toEqual({ Small: { qty: 45, batches: [{ batch_no: "E2E BISC 1", expires_on: "2031-06-30" }] } });

  // Straight to the counter.
  await page.goto("/pos");
  const tile = page.getByRole("main").getByRole("button", { name: new RegExp(`^${name}`) });
  await expect(tile).toContainText("45 left");
  await tile.click();
  await expect(page.getByRole("complementary", { name: "Current Bill (1)" })).toContainText(name);

  // Editing: a saved size has no stock box, a new one does. Save twice: added once.
  await page.goto(`${productUrl}/edit`);
  await expect(sizeCard(page, 0).getByLabel("Stock now (Piece)")).toHaveCount(0);
  await page.getByRole("button", { name: "Add another size" }).click();
  const second = sizeCard(page, 1);
  await second.getByLabel("Size (optional)", { exact: true }).fill("Big");
  await second.getByLabel("Stock now (Piece)").fill("12");
  await page.getByRole("button", { name: "Save product" }).click();
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
  await page.goto(`${productUrl}/edit`);
  await expect(second.getByLabel("Stock now (Piece)")).toHaveCount(0);
  await more(second);
  await second.getByLabel("Low stock at").fill("5");
  await page.getByRole("button", { name: "Save product" }).click();
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
  expect(await onHand()).toMatchObject({ Small: { qty: 45 }, Big: { qty: 12, batches: [] } });
});

test("without \"Move stock\" the product form has no stock box", async ({ browser }) => {
  await setStaffSwitch("products.edit", true);
  await setStaffSwitch("stock.move", false);
  try {
    const page = await logInAsStaff(browser);
    await page.goto("/inventory/products/new");
    await expect(sizeCard(page, 0).getByLabel("Size (optional)", { exact: true })).toBeVisible();
    await expect(sizeCard(page, 0).getByLabel("Stock now (Piece)")).toHaveCount(0);
    await page.context().close();
  } finally {
    await setStaffSwitch("products.edit", null);
    await setStaffSwitch("stock.move", null);
  }
});
