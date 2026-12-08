import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";

// T7 checks: the change log can't be changed, editing a staff member's phone
// shows old → new with who did it, and a deleted role can be restored. Uses the
// test logins from e2e/staff.spec.ts (run that first on a new database).
// The role "E2E Test Role" is reused on every run and left in Deleted items.

const adminEmail = process.env.E2E_ADMIN_EMAIL ?? "";
const adminPassword = process.env.E2E_ADMIN_PASSWORD ?? "";
const staffEmail = "e2e-staff@pasalpal.test";
const staffName = "E2E Test Staff";
const testRole = "E2E Test Role";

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

test("nobody can change or empty the change log", async () => {
  const { data, error } = await db.from("audit_log").select("id").order("id", { ascending: false }).limit(1).single<{ id: number }>();
  expect(error).toBeNull();

  // Not even with the secret key.
  const update = await db.from("audit_log").update({ action: "update" }).eq("id", data!.id);
  expect(update.error).not.toBeNull();
  const remove = await db.from("audit_log").delete().eq("id", data!.id);
  expect(remove.error).not.toBeNull();

  // And a logged-out visitor reads nothing.
  const anon = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const read = await anon.from("audit_log").select("id").limit(1);
  expect(read.data ?? []).toHaveLength(0);
});

test("editing a staff member's phone shows old → new and who did it", async ({ page }) => {
  const { data: before } = await db.from("profiles").select("phone").eq("email", staffEmail).single<{ phone: string | null }>();
  const phone = `98${String(Date.now()).slice(-8)}`;

  await logInAsAdmin(page);
  await page.goto("/settings/staff");
  await page.getByRole("row").filter({ hasText: staffEmail }).getByRole("link", { name: `Edit ${staffName}` }).click();
  await page.getByLabel(/^Phone/).fill(phone);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();

  await page.goto("/settings/records");
  const entry = page.getByRole("listitem").filter({ hasText: `Staff: ${staffName}` }).filter({ hasText: phone }).first();
  await expect(entry).toBeVisible();
  await expect(entry.getByText("E2E Test Admin")).toBeVisible();
  await expect(entry.getByText(phone)).toBeVisible();
  if (before?.phone) await expect(entry.getByText(before.phone)).toBeVisible();
});

test("a deleted role moves to Deleted items and Restore brings it back", async ({ page }) => {
  // Start with the test role live and nobody in it.
  const { data: found } = await db.from("roles").select("id, deleted_at").eq("name", testRole).maybeSingle<{ id: string; deleted_at: string | null }>();
  let roleId = found?.id;
  if (!roleId) {
    const { data, error } = await db.from("roles").insert({ name: testRole, sort: 900 }).select("id").single<{ id: string }>();
    if (error) throw new Error(error.message);
    roleId = data.id;
  } else if (found?.deleted_at) {
    await db.from("roles").update({ deleted_at: null }).eq("id", roleId);
  }

  await logInAsAdmin(page);
  await page.goto(`/settings/permissions?view=${roleId}`);
  await expect(page.getByRole("heading", { name: testRole, level: 2 })).toBeVisible();
  await page.getByRole("button", { name: "Delete role" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete role" }).click();
  await expect(page).toHaveURL(/view=everyone/);
  await expect(page.getByRole("link", { name: new RegExp(`^${testRole}`) })).toHaveCount(0);

  // Deleted items: filter by the admin, then restore.
  await page.goto("/settings/records?tab=deleted");
  const item = page.getByRole("listitem").filter({ hasText: testRole });
  await expect(item.getByText("Deleted by E2E Test Admin")).toBeVisible();
  await item.getByRole("button", { name: "Restore" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: testRole })).toHaveCount(0);

  await page.goto("/settings/permissions");
  await expect(page.getByRole("link", { name: new RegExp(`^${testRole}`) })).toBeVisible();

  // The log has both.
  await page.goto("/settings/records");
  await expect(page.getByRole("listitem").filter({ hasText: `deleted · Role: ${testRole}` }).first()).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: `restored · Role: ${testRole}` }).first()).toBeVisible();

  // Leave it in Deleted items, out of Prem Sir's role list.
  await db.from("roles").update({ deleted_at: new Date().toISOString() }).eq("id", roleId);
});
