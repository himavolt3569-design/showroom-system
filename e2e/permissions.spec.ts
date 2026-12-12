import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";

// T6 checks: the database's has_permission rule for every layer, and the
// Permissions page and a person's own switches. Uses the test logins from
// e2e/staff.spec.ts (run that first on a new database: it makes the staff login).

const adminEmail = process.env.E2E_ADMIN_EMAIL ?? "";
const adminPassword = process.env.E2E_ADMIN_PASSWORD ?? "";
const staffEmail = "e2e-staff@pasalpal.test";
const staffName = "E2E Test Staff";

test.skip(({ isMobile }) => isMobile, "Run once, on the laptop.");
test.describe.configure({ mode: "serial" });

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function id(table: "profiles" | "roles", column: string, value: string): Promise<string> {
  const { data, error } = await db.from(table).select("id").eq(column, value).single<{ id: string }>();
  if (error) throw new Error(`No ${table} row with ${column} = ${value}: ${error.message}`);
  return data.id;
}

async function check(user: string, key: string): Promise<boolean> {
  const { data, error } = await db.rpc("has_permission_for", { p_user: user, p_key: key });
  if (error) throw new Error(error.message);
  return data as boolean;
}

async function personSwitch(user: string, key: string, allowed: boolean | null) {
  const { error } = await db.from("person_permissions").upsert({ profile_id: user, permission_key: key, allowed });
  if (error) throw new Error(error.message);
}

async function globalSwitch(key: string, on: boolean) {
  const { error } = await db.from("feature_switches").update({ is_on: on }).eq("permission_key", key);
  if (error) throw new Error(error.message);
}

test("has_permission follows the 3 layers in the database", async () => {
  const staff = await id("profiles", "email", staffEmail);
  const admin = await id("profiles", "email", adminEmail);
  const storekeeper = await id("roles", "name", "Storekeeper");
  await db.from("profiles").update({ role_id: storekeeper }).eq("id", staff);
  await personSwitch(staff, "stock.move", null);
  await personSwitch(staff, "reports.view", null);

  try {
    // Layer 2: the role. Storekeepers move stock but don't see reports.
    expect(await check(staff, "stock.move")).toBe(true);
    expect(await check(staff, "reports.view")).toBe(false);

    // Layer 3: this person only, either way.
    await personSwitch(staff, "stock.move", false);
    await personSwitch(staff, "reports.view", true);
    expect(await check(staff, "stock.move")).toBe(false);
    expect(await check(staff, "reports.view")).toBe(true);

    // Layer 1: off for everyone beats the person's own switch, but not Super Admin.
    await globalSwitch("reports.view", false);
    expect(await check(staff, "reports.view")).toBe(false);
    expect(await check(admin, "reports.view")).toBe(true);

    // Cost and profit: never for staff, even switched on by mistake.
    await personSwitch(staff, "cost.view", true);
    expect(await check(staff, "cost.view")).toBe(false);
    expect(await check(admin, "cost.view")).toBe(true);

    // A misspelt permission is no for everyone.
    expect(await check(admin, "stock.steal")).toBe(false);
  } finally {
    await globalSwitch("reports.view", true);
    await personSwitch(staff, "stock.move", null);
    await personSwitch(staff, "reports.view", null);
    await personSwitch(staff, "cost.view", null);
  }
});

async function logInAsAdmin(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(adminEmail);
  await page.getByLabel("Password", { exact: true }).fill(adminPassword);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await expect(page).toHaveURL("/");
}

test("Super Admin changes a role's switch and one person's switch", async ({ page }) => {
  await logInAsAdmin(page);

  // A role's switch: Storekeeper → "See reports" on, and back off.
  await page.goto("/settings/permissions");
  await page.getByRole("link", { name: /^Storekeeper/ }).click();
  await expect(page.getByRole("heading", { name: "Storekeeper", level: 2 })).toBeVisible();
  const reports = page.getByRole("switch", { name: "See reports" });
  await expect(reports).toHaveAttribute("aria-checked", "false");
  // The switch moves at once and saves after: wait for the save before leaving the page.
  const saved = () => page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/settings/permissions"));
  await Promise.all([saved(), reports.click()]);
  await expect(reports).toHaveAttribute("aria-checked", "true");
  await page.reload();
  await expect(page.getByRole("switch", { name: "See reports" })).toHaveAttribute("aria-checked", "true");
  await Promise.all([saved(), page.getByRole("switch", { name: "See reports" }).click()]);
  await expect(page.getByRole("switch", { name: "See reports" })).toHaveAttribute("aria-checked", "false");
  // Cost can't be switched on for a role.
  await expect(page.getByRole("switch", { name: "See cost prices" })).toBeDisabled();

  // One person: switch "Count stock" off for the test staff only, then back to the role.
  await page.goto("/settings/staff");
  await page.getByRole("row").filter({ hasText: staffEmail }).getByRole("link", { name: `Edit ${staffName}` }).click();
  await expect(page.getByRole("combobox", { name: "Role" })).toHaveText("Storekeeper");
  const count = page.getByRole("switch", { name: "Count stock" });
  await expect(count).toHaveAttribute("aria-checked", "true");
  await count.click();
  await expect(count).toHaveAttribute("aria-checked", "false");
  const row = page.getByRole("listitem").filter({ has: count });
  await expect(row.getByText("Changed for this person")).toBeVisible();
  await row.getByRole("button", { name: "Use role" }).click();
  await expect(row.getByText("From role: Storekeeper")).toBeVisible();
  await expect(count).toHaveAttribute("aria-checked", "true");
});
