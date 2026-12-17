import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";
import { clearTestRows } from "./test-rows";

// T46 checks: the office makes agents and gives them shops.
//   - Prem Sir switches an E2E staff member to agent: a bag appears in the
//     Stock page's places and a new transfer's To list, never at the counter.
//   - Switching off is refused while the bag holds goods, or while the agent
//     still has shops.
//   - A shop gets an agent on its page; Branches shows the agent's name and
//     ?agent= lists only that agent's shops.
//   - A showroom has no Agent picker.
// Uses its own fixed test-only login, so the shared staff login never becomes
// an agent (an agent sees much less). clearTestRows() empties and switches off
// test bags and takes test shops' agents away.

const adminEmail = process.env.E2E_ADMIN_EMAIL ?? "";
const adminPassword = process.env.E2E_ADMIN_PASSWORD ?? "";
const agentEmail = "e2e-agent@pasalpal.test";
const agentName = "E2E Agent";
const bagName = `${agentName}'s bag`;

// Laptop only (T46's plan); the phone runs come with the agent's own screens (T47, T48).
test.skip(({ isMobile }) => isMobile, "Run once, on the laptop.");
test.describe.configure({ mode: "serial" });

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const run = Date.now().toString(36);
const shopName = `E2E Agent shop ${run}`;
const otherShop = `E2E Office shop ${run}`;
const showroom = `E2E Agent showroom ${run}`;
let agentId = "";
let companyId = "";
let shopId = "";

/** The test agent's login, made on the first run (as Settings → Staff would), with the Agent role. */
async function ensureAgent(): Promise<string> {
  const { data: role } = await db.from("roles").select("id").eq("name", "Agent").single<{ id: string }>();
  const { data: found } = await db.from("profiles").select("id").eq("email", agentEmail).maybeSingle<{ id: string }>();
  if (found) {
    await db.from("profiles").update({ role_id: role!.id, is_active: true, must_change_password: false }).eq("id", found.id);
    return found.id;
  }
  const { data, error } = await db.auth.admin.createUser({ email: agentEmail, password: `E2e-${run}-agent!`, email_confirm: true });
  if (error) throw new Error(`Couldn't make the test agent: ${error.message}`);
  const { error: profileError } = await db.from("profiles").insert({
    id: data.user.id, full_name: agentName, email: agentEmail, phone: "9841000046", role: "staff", role_id: role!.id, must_change_password: false,
  });
  if (profileError) throw new Error(`Couldn't make the test agent's profile: ${profileError.message}`);
  return data.user.id;
}

async function bagId(): Promise<string | null> {
  const { data } = await db.from("locations").select("id").eq("agent_id", agentId).is("deleted_at", null).maybeSingle<{ id: string }>();
  return data?.id ?? null;
}

async function addShop(name: string, kind: "external" | "showroom" = "external"): Promise<string> {
  let locationId: string | null = null;
  if (kind === "showroom") {
    const { data, error } = await db.from("locations").insert({ name, kind: "showroom" }).select("id").single<{ id: string }>();
    if (error) throw new Error(error.message);
    locationId = data.id;
  }
  const { data, error } = await db.from("shops")
    .insert({ name, kind, contact_name: "E2E Owner", phone: "9841000047", location_id: locationId })
    .select("id").single<{ id: string }>();
  if (error) throw new Error(error.message);
  return data.id;
}

async function logInAsAdmin(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(adminEmail);
  await page.getByLabel("Password", { exact: true }).fill(adminPassword);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await expect(page).toHaveURL("/");
}

test.beforeAll(async () => {
  await clearTestRows(db);
  agentId = await ensureAgent();
  const { data: places } = await db.from("locations").select("id, kind").is("deleted_at", null);
  companyId = ((places ?? []) as { id: string; kind: string }[]).find((p) => p.kind === "warehouse")!.id;
  shopId = await addShop(shopName);
  await addShop(otherShop);
});

test.afterAll(async () => {
  await clearTestRows(db);
});

test("Prem Sir makes an E2E staff an agent and a bag appears", async ({ page }) => {
  await logInAsAdmin(page);
  await page.goto(`/settings/staff/${agentId}`);
  const agent = page.getByRole("switch", { name: "Agent", exact: true });
  await expect(agent).toHaveAttribute("aria-checked", "false");
  await agent.click();
  await expect(agent).toHaveAttribute("aria-checked", "true");
  await expect(page.getByRole("link", { name: new RegExp(bagName) })).toBeVisible();
  const bag = await bagId();
  expect(bag).not.toBeNull();

  // A place like any other: on the Stock page and in a new transfer's To list.
  await page.goto(`/inventory/stock?place=${bag}`);
  await expect(page.getByRole("main").getByRole("combobox", { name: "Place" })).toContainText(bagName);
  await page.goto(`/inventory/transfers/new?to=${bag}`);
  await expect(page.getByRole("main").getByRole("combobox", { name: "To", exact: true })).toContainText(bagName);

  // Never a counter: asked for, the counter opens on Company.
  await page.goto(`/pos?place=${bag}`);
  await expect(page.getByRole("main")).not.toContainText(bagName);
});

test("switching off is refused while the bag holds goods", async ({ page }) => {
  const bag = (await bagId())!;
  const { data: pile } = await db.from("stock_on_hand").select("variant_id, batch_id").eq("location_id", companyId).gt("qty", 0)
    .limit(1).single<{ variant_id: string; batch_id: string | null }>();
  expect(pile, "the test database needs some stock at Company").not.toBeNull();
  const { error } = await db.from("stock_movements").insert({
    location_id: bag, variant_id: pile!.variant_id, batch_id: pile!.batch_id, qty: 1, kind: "in", note: "E2E agents",
  });
  expect(error).toBeNull();

  await logInAsAdmin(page);
  await page.goto(`/settings/staff/${agentId}`);
  const agent = page.getByRole("switch", { name: "Agent", exact: true });
  await agent.click();
  await expect(page.getByText("Can't switch off: the bag still holds goods.")).toBeVisible();
  await expect(agent).toHaveAttribute("aria-checked", "true");
  expect(await bagId()).toBe(bag);

  // Emptied, it may go (and comes back on for the next tests).
  await db.from("stock_movements").insert({
    location_id: bag, variant_id: pile!.variant_id, batch_id: pile!.batch_id, qty: -1, kind: "out", reason: "other", note: "E2E agents",
  });
  await page.reload();
  await agent.click();
  await expect(agent).toHaveAttribute("aria-checked", "false");
  // The switch flips at once; the bag's link goes when the database has said yes.
  await expect(page.getByRole("link", { name: new RegExp(bagName) })).toHaveCount(0);
  expect(await bagId()).toBeNull();
  await agent.click();
  await expect(page.getByRole("link", { name: new RegExp(bagName) })).toBeVisible();
  await expect(agent).toHaveAttribute("aria-checked", "true");
});

test("a shop gets an agent; Branches shows and filters by it", async ({ page }) => {
  await logInAsAdmin(page);
  await page.goto(`/branches/${shopId}`);
  const picker = page.getByRole("combobox", { name: "Agent", exact: true });
  await expect(picker).toContainText("No agent (the office serves it)");
  await picker.click();
  await page.getByRole("option", { name: agentName }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
  await expect(picker).toContainText(agentName);
  const { data: saved } = await db.from("shops").select("agent_id").eq("id", shopId).single<{ agent_id: string | null }>();
  expect(saved?.agent_id).toBe(agentId);

  await page.goto("/branches");
  const row = page.getByRole("row").filter({ hasText: shopName });
  await expect(row).toContainText(`Agent: ${agentName}`);
  await page.goto(`/branches?agent=${agentId}`);
  const list = page.getByRole("main");
  await expect(list.getByRole("link", { name: shopName })).toBeVisible();
  await expect(list.getByRole("link", { name: otherShop })).toHaveCount(0);
  await page.goto("/branches?agent=none");
  await expect(list.getByRole("link", { name: otherShop })).toBeVisible();
  await expect(list.getByRole("link", { name: shopName })).toHaveCount(0);

  // An agent with shops can't be switched off.
  await page.goto(`/settings/staff/${agentId}`);
  await expect(page.getByRole("link", { name: /1 shop/ })).toBeVisible();
  await page.getByRole("switch", { name: "Agent", exact: true }).click();
  await expect(page.getByText("Can't switch off: they still have shops.")).toBeVisible();
});

test("a showroom has no Agent picker", async ({ page }) => {
  const id = await addShop(showroom, "showroom");
  await logInAsAdmin(page);
  await page.goto(`/branches/${id}`);
  await expect(page.getByRole("heading", { name: showroom })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Agent", exact: true })).toHaveCount(0);
});
