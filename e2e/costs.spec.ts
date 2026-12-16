import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { clearTestRows } from "./test-rows";

// T11 checks: only Prem Sir (Super Admin) sees and sets cost prices. He types a
// cost and sees "profit on cost" beside the selling price (bought Rs 50, sold
// Rs 70 → Rs 20, 40%); it is saved in product_costs. A staff login with every
// product, price and change-log switch on gets no cost field, and nothing from
// product_costs or its log lines, even straight through the API.
// Test rows are named "E2E …" and deleted at the end (remove at T22).

const adminEmail = process.env.E2E_ADMIN_EMAIL ?? "";
const adminPassword = process.env.E2E_ADMIN_PASSWORD ?? "";
const staffEmail = "e2e-staff@pasalpal.test";
const product = "E2E Cost Phenyl";
const switches = ["products.view", "products.edit", "prices.edit", "records.view"];

test.skip(({ isMobile }) => isMobile, "Run once, on the laptop.");
test.describe.configure({ mode: "serial" });

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const db = createClient(url, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });

let productId = "";
let sizeId = "";

async function logInAsAdmin(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(adminEmail);
  await page.getByLabel("Password", { exact: true }).fill(adminPassword);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await expect(page).toHaveURL("/");
}

async function staffLink(): Promise<string> {
  await db.from("profiles").update({ must_change_password: false, is_active: true }).eq("email", staffEmail);
  const { data, error } = await db.auth.admin.generateLink({ type: "magiclink", email: staffEmail });
  if (error) throw new Error(`Couldn't make a login link: ${error.message}`);
  return data.properties.hashed_token;
}

async function logInAsStaff(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto(`/auth/confirm?token_hash=${await staffLink()}`);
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
  const { data: cat } = await db.rpc("pick_or_add_category", { p_name: "E2E Cost Cleaners" });
  const { data: made } = await db.from("products").insert({ name: product, category_id: (cat as { id: string }).id }).select("id").single<{ id: string }>();
  productId = made!.id;
  const { data: size } = await db.from("product_variants")
    .insert({ product_id: productId, size: "1L", unit: "bottle", mrp_paisa: 8000, price_paisa: 7000 })
    .select("id").single<{ id: string }>();
  sizeId = size!.id;
});

test.afterAll(async () => {
  await clearTestRows(db);
  for (const key of switches) await setStaffSwitch(key, null);
});

test("Prem Sir sets a cost and sees the profit on cost", async ({ page }) => {
  await logInAsAdmin(page);
  await page.goto(`/inventory/products/${productId}/edit`);
  const card = page.locator("form ol > li").first();
  const cost = card.getByLabel("Cost (Rs)");
  await expect(cost).toHaveValue("");
  await expect(card.getByText("Only you see this")).toBeVisible();

  // Bought Rs 50, sold Rs 70 → Rs 20, 40% (spec section "Profit").
  await cost.fill("50");
  await expect(card.getByText("Profit Rs 20 (40% on cost)")).toBeVisible();
  // Above the selling price it's a loss, in red.
  await cost.fill("80");
  await expect(card.getByText("Loss Rs 10 (-12.5% on cost)")).toBeVisible();
  // Zero is refused.
  await cost.fill("0");
  await page.getByRole("button", { name: "Save product" }).click();
  await expect(card.getByText("Type the cost in rupees, e.g. 50 or 50.50.", { exact: false })).toBeVisible();

  await cost.fill("50");
  await page.getByRole("button", { name: "Save product" }).click();
  await expect(page.getByRole("main").getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  const { data } = await db.from("product_costs").select("cost_paisa").eq("variant_id", sizeId).single();
  expect(data).toEqual({ cost_paisa: 5000 });

  await page.goto(`/inventory/products/${productId}/edit`);
  await expect(page.locator("form ol > li").first().getByLabel("Cost (Rs)")).toHaveValue("50");
  await expect(page.getByText("Profit Rs 20 (40% on cost)")).toBeVisible();

  // The change log names it, for him.
  await page.goto("/settings/records");
  const line = page.getByRole("main").getByRole("listitem").filter({ hasText: "Cost price" }).filter({ hasText: `${product} › 1L` }).first();
  await expect(line).toBeVisible();
  await expect(line).toContainText("Rs 50");
});

test("staff with every product, price and log switch get no cost, not even through the API", async ({ browser }) => {
  for (const key of switches) await setStaffSwitch(key, true);

  // In the app: no cost field, no profit.
  const page = await logInAsStaff(browser);
  await page.goto(`/inventory/products/${productId}/edit`);
  await expect(page.getByRole("button", { name: "Save product" })).toBeVisible();
  await expect(page.getByLabel("Cost (Rs)")).toHaveCount(0);
  await expect(page.getByText(/on cost\)/)).toHaveCount(0);
  // Saving as staff leaves his cost alone.
  await page.getByRole("button", { name: "Save product" }).click();
  await expect(page.getByRole("main").getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  await page.context().close();
  const { data: kept } = await db.from("product_costs").select("cost_paisa").eq("variant_id", sizeId).single();
  expect(kept).toEqual({ cost_paisa: 5000 });

  // Straight through the API, as the staff login, with the public key.
  const staff = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error: loginError } = await staff.auth.verifyOtp({ token_hash: await staffLink(), type: "email" });
  expect(loginError).toBeNull();

  const read = await staff.from("product_costs").select("*");
  expect(read.error).toBeNull();
  expect(read.data).toEqual([]);

  const add = await staff.from("product_costs").insert({ variant_id: sizeId, cost_paisa: 1 });
  expect(add.error).not.toBeNull();
  const change = await staff.from("product_costs").update({ cost_paisa: 1 }).eq("variant_id", sizeId).select();
  expect(change.data ?? []).toEqual([]);
  const remove = await staff.from("product_costs").delete().eq("variant_id", sizeId);
  expect(remove.error).not.toBeNull();

  // save_product with a cost in it: the product saves, the cost is ignored.
  const save = await staff.rpc("save_product", {
    p: { id: productId, name: product, category_id: (await db.from("products").select("category_id").eq("id", productId).single()).data!.category_id,
         variants: [{ id: sizeId, size: "1L", unit: "bottle", pack_size: 1, mrp_paisa: 8000, price_paisa: 7000, qty_prices: [], cost_paisa: 1 }] },
  });
  expect(save.error).toBeNull();

  // The change log: he can see the shared part, never the cost lines.
  const log = await staff.from("audit_log").select("id").eq("table_name", "product_costs");
  expect(log.error).toBeNull();
  expect(log.data).toEqual([]);
  const shared = await staff.from("audit_log").select("id").limit(1);
  expect(shared.data?.length).toBe(1);
  await staff.auth.signOut();

  const { data: still } = await db.from("product_costs").select("cost_paisa").eq("variant_id", sizeId).single();
  expect(still).toEqual({ cost_paisa: 5000 });
});
