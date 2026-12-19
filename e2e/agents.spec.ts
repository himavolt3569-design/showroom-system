import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page } from "@playwright/test";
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

test.describe("the office makes agents (T46)", () => {
// Laptop only (T46's plan).
test.skip(({ isMobile }) => isMobile, "Run once, on the laptop.");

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
});

// ---------------------------------------------------------------- T47: the agent's bill and payments
//   - The agent sells from his bag: only his shops, "In my bag", the goods
//     leave the bag (Company unchanged), the bill and both papers say
//     "Agent: <name>", and there is no "Goods taken by" box.
//   - An item not in his bag can't be added.
//   - Over the limit he is stopped, with no "Allow over the limit" tick.
//   - A later payment says "Taken by <name>"; he has no Cancel or Give money back.
//   - A shop that isn't his: no access and none of its numbers.
//   - The office: Bills shows the agent and filters by ?agent=.
// Laptop and phone: each run has its own shop and items, named after the project.

test.describe("the agent's bill and payments (T47)", () => {
  let tag = "";
  let mineId = "";
  let mineName = "";
  let officeId = "";
  let officeName = "";
  let officeCode = "";
  let harpicId = "";
  let harpic = "";
  let dettol = "";
  let bag = "";
  let agentCode = "";

  const piecesAt = async (place: string, variant: string) => {
    const { data } = await db.from("stock_on_hand").select("qty").eq("location_id", place).eq("variant_id", variant);
    return ((data ?? []) as { qty: number }[]).reduce((sum, r) => sum + Number(r.qty), 0);
  };

  /** An "E2E" product with one 500ml size at MRP Rs 200; returns the size's id. */
  async function addItem(name: string): Promise<string> {
    const { data: cat } = await db.rpc("pick_or_add_category", { p_name: "E2E Agent Shelf" });
    const { data: made, error } = await db.from("products").insert({ name, category_id: (cat as { id: string }).id }).select("id").single<{ id: string }>();
    if (error) throw new Error(error.message);
    const { data: size } = await db.from("product_variants")
      .insert({ product_id: made!.id, size: "500ml", unit: "bottle", sort: 0, mrp_paisa: 20000, price_paisa: 20000 }).select("id").single<{ id: string }>();
    return size!.id;
  }

  async function logInAsAgent(browser: Browser): Promise<Page> {
    await db.from("profiles").update({ must_change_password: false, is_active: true }).eq("id", agentId);
    const { data, error } = await db.auth.admin.generateLink({ type: "magiclink", email: agentEmail });
    if (error) throw new Error(`Couldn't make a login link: ${error.message}`);
    const page = await (await browser.newContext()).newPage();
    await page.goto(`/auth/confirm?token_hash=${data.properties.hashed_token}`);
    await expect(page).not.toHaveURL(/\/login/);
    return page;
  }

  const setPerm = async (key: string, allowed: boolean | null) => {
    await db.from("person_permissions").delete().eq("profile_id", agentId).eq("permission_key", key);
    if (allowed !== null) await db.from("person_permissions").insert({ profile_id: agentId, permission_key: key, allowed });
  };

  test.beforeAll(async () => {
    tag = `${run} ${test.info().project.name}`;
    agentCode = "";
    agentId = await ensureAgent();
    const { data: places } = await db.from("locations").select("id, kind").is("deleted_at", null);
    companyId = ((places ?? []) as { id: string; kind: string }[]).find((p) => p.kind === "warehouse")!.id;
    // His bag, as set_agent() makes it (the switch itself is T46's test).
    // One bag per person, ever: a switched-off one is switched back on.
    const { data: old } = await db.from("locations").update({ deleted_at: null }).eq("agent_id", agentId).select("id").maybeSingle<{ id: string }>();
    bag = old?.id ?? "";
    if (!bag) {
      const { data, error } = await db.from("locations").insert({ name: bagName, kind: "bag", agent_id: agentId }).select("id").single<{ id: string }>();
      if (error) throw new Error(`Couldn't make the test bag: ${error.message}`);
      bag = data!.id;
    }
    // A 25% shop of his with Rs 20,000 credit for 30 days, and one the office serves.
    mineName = `E2E Agent Sharma ${tag}`;
    officeName = `E2E Agent Office ${tag}`;
    const shop = (name: string, agent: string | null) => db.from("shops").insert({
      kind: "external", name, contact_name: "E2E Owner", phone: "9841000047", price_pct: 25, credit_on: true, credit_limit_paisa: 2000000, credit_days: 30, agent_id: agent,
    }).select("id").single<{ id: string }>();
    const [mine, office] = await Promise.all([shop(mineName, agentId), shop(officeName, null)]);
    if (mine.error || office.error) throw new Error((mine.error ?? office.error)!.message);
    mineId = mine.data!.id;
    officeId = office.data!.id;
    // 20 Harpic in his bag (and 5 at Company); Dettol only at Company.
    harpic = `E2E Agent Harpic ${tag}`;
    dettol = `E2E Agent Dettol ${tag}`;
    harpicId = await addItem(harpic);
    const dettolId = await addItem(dettol);
    const { error } = await db.from("stock_movements").insert([
      { location_id: bag, variant_id: harpicId, qty: 20, kind: "in", note: "E2E agents" },
      { location_id: companyId, variant_id: harpicId, qty: 5, kind: "in", note: "E2E agents" },
      { location_id: companyId, variant_id: dettolId, qty: 5, kind: "in", note: "E2E agents" },
    ]);
    if (error) throw new Error(error.message);
    // An office bill on the office's shop, owed in full: the agent must see none of it.
    const { data: admin } = await db.from("profiles").select("id").eq("email", adminEmail).single<{ id: string }>();
    const { data: bill, error: billError } = await db.from("sales").insert({
      location_id: companyId, subtotal_paisa: 777700, discount_paisa: 0, total_paisa: 777700, vat_charged: false, vat_paisa: 0, change_paisa: 0,
      customer_name: officeName, sold_by: admin!.id, shop_id: officeId, credit_days: 30, due_on: new Date().toISOString().slice(0, 10), from_account_paisa: 0,
    }).select("code").single<{ code: string }>();
    if (billError) throw new Error(billError.message);
    officeCode = bill!.code;
  });

  test.afterAll(async () => {
    await setPerm("sales.cancel", null);
  });

  /** The agent's new bill for his shop, with `qty` Harpic on it. */
  async function startBill(page: Page, qty: number) {
    await page.goto(`/sales/shop/new?shop=${mineId}`);
    await expect(page.getByRole("heading", { level: 1, name: "New bill for a shop" })).toBeVisible();
    await page.getByRole("searchbox", { name: "Items from my bag" }).fill(harpic);
    await page.getByRole("list", { name: "Items found" }).getByRole("button", { name: new RegExp(harpic) }).click();
    const box = page.getByRole("textbox", { name: `Pieces of ${harpic} · 500ml` });
    await box.fill(String(qty));
    await box.press("Enter");
    await expect(box).toHaveValue(String(qty));
  }

  test("the agent sells from his bag", async ({ browser }) => {
    const page = await logInAsAgent(browser);
    await page.goto("/sales/shop/new");
    const shops = page.getByRole("combobox", { name: "Shop (only my shops)" });
    await shops.click();
    await expect(page.getByRole("option", { name: mineName })).toBeVisible();
    await expect(page.getByRole("option", { name: officeName })).toHaveCount(0);
    await page.keyboard.press("Escape");

    await page.goto(`/sales/shop/new?shop=${mineId}`);
    await page.getByRole("searchbox", { name: "Items from my bag" }).fill(harpic);
    await expect(page.getByRole("list", { name: "Items found" }).getByRole("button", { name: new RegExp(harpic) })).toContainText("In my bag: 20");
    await startBill(page, 10);
    await expect(page.getByText("In my bag: 20 → 10 after this bill").filter({ visible: true })).toBeVisible();
    const bill = page.getByRole("region", { name: "Bill (1 items, 10 pieces)" });
    await bill.getByRole("textbox", { name: "Amount (Rs)" }).fill("500");
    await expect(bill.getByText("Rs 1,500", { exact: true })).toBeVisible();
    await expect(bill).toContainText(/Agent on this bill\s*E2E Agent/);
    await expect(page.getByRole("textbox", { name: /Goods taken by/ })).toHaveCount(0);

    const company = await piecesAt(companyId, harpicId);
    await page.getByRole("button", { name: "Save and print" }).click();
    await expect(page).toHaveURL(/\/sales\/S\d{4,}(\?print=1)?$/, { timeout: 45_000 });
    agentCode = page.url().match(/S\d+/)![0];
    expect(await piecesAt(bag, harpicId)).toBe(10);
    expect(await piecesAt(companyId, harpicId)).toBe(company);
    const { data: sale } = await db.from("sales").select("agent_id, location_id, delivered_by").eq("code", agentCode).single();
    expect(sale).toEqual({ agent_id: agentId, location_id: bag, delivered_by: null });

    // The bill's page and both papers name him; no "Goods taken by".
    await expect(page.getByRole("main")).toContainText(/Agent\s*E2E Agent/);
    const papers = page.locator("[data-paper]");
    await expect(papers.first()).toContainText("Agent: E2E Agent · 9841000046");
    await expect(papers.nth(1)).toContainText("Agent: E2E Agent · 9841000046");
    await expect(papers.first()).toContainText("For the company (agent)");
    await expect(page.getByRole("main")).not.toContainText("Goods taken by");
    await page.context().close();
  });

  test("an item not in his bag can't be added", async ({ browser }) => {
    const page = await logInAsAgent(browser);
    await page.goto(`/sales/shop/new?shop=${mineId}`);
    const search = page.getByRole("searchbox", { name: "Items from my bag" });
    await search.fill(dettol);
    const found = page.getByRole("list", { name: "Items found" }).getByRole("button", { name: new RegExp(dettol) });
    await expect(found).toBeDisabled();
    await expect(found).toContainText("Not in your bag");
    await search.press("Enter");
    await expect(page.getByText(`${dettol} · 500ml isn't in your bag: it can't be added. Ask the office to load it.`)).toBeVisible();
    await page.context().close();
  });

  test("over the limit he is stopped with no Allow tick", async ({ browser }) => {
    test.skip(!agentCode, "Needs the bill of the first test.");
    // The first bill left Rs 1,000 owed; a limit of Rs 1,500 leaves Rs 500 of room.
    await db.from("shops").update({ credit_limit_paisa: 150000 }).eq("id", mineId);
    const page = await logInAsAgent(browser);
    await startBill(page, 10); // Rs 1,500 of baki: Rs 1,000 over
    await expect(page.getByText(/^This bill would take .* Rs 1,000 over its limit of Rs [\d,]+\. Take at least Rs 1,000 now, or ask the office to raise the limit\.$/)).toBeVisible();
    await expect(page.getByRole("checkbox", { name: /Allow over the limit/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Save and print" })).toBeDisabled();
    await page.context().close();
    await db.from("shops").update({ credit_limit_paisa: 2000000 }).eq("id", mineId);
  });

  test("he takes a later payment; no Cancel or Give money back for him", async ({ browser }) => {
    test.skip(!agentCode, "Needs the bill of the first test.");
    // Even with "Cancel sales" switched on, an agent never cancels (the database refuses too).
    await setPerm("sales.cancel", true);
    const page = await logInAsAgent(browser);
    await page.goto(`/branches/${mineId}`);
    await page.getByRole("button", { name: "Take payment" }).click();
    const dialog = page.getByRole("dialog", { name: "Take payment" });
    await dialog.getByLabel("Amount (Rs)").fill("300");
    await dialog.getByRole("button", { name: "Save payment" }).click();
    await expect(dialog).toBeHidden();
    const payments = page.locator("section").filter({ has: page.getByRole("heading", { name: "Payments", level: 2 }) });
    await expect(payments).toContainText("Taken by E2E Agent");
    await expect(payments.getByRole("button", { name: /^Cancel/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Give money back" })).toHaveCount(0);

    await page.goto(`/sales/${agentCode}`);
    await expect(page.getByRole("heading", { level: 1, name: new RegExp(agentCode) })).toBeVisible();
    await expect(page.getByRole("button", { name: /Cancel/ })).toHaveCount(0);
    await page.context().close();
  });

  test("a shop that isn't his shows no access and none of its numbers", async ({ browser }) => {
    const page = await logInAsAgent(browser);
    for (const address of [`/branches/${officeId}`, `/sales/${officeCode}`]) {
      await page.goto(address);
      await expect(page.getByText("This page could not be found.")).toBeVisible();
      const html = await page.content();
      expect(html).not.toContain(officeName);
      expect(html).not.toContain("7,777");
    }
    await page.goto(`/sales/shop/new?shop=${officeId}`);
    await expect(page.getByRole("combobox", { name: "Shop (only my shops)" })).toContainText("Pick a shop");
    expect(await page.content()).not.toContain(officeName);
    await page.context().close();
  });

  test("the office: Bills shows the agent and filters by ?agent=", async ({ page, isMobile }) => {
    test.skip(isMobile, "Run once, on the laptop.");
    test.skip(!agentCode, "Needs the bill of the first test.");
    await logInAsAdmin(page);
    await page.goto("/sales/bills?kind=shop");
    const mine = page.getByRole("row").filter({ hasText: agentCode });
    await expect(mine).toContainText("E2E Agent");
    await page.goto(`/sales/bills?kind=shop&agent=${agentId}`);
    await expect(page.getByRole("combobox", { name: "Agent" })).toContainText("E2E Agent");
    await expect(page.getByRole("row").filter({ hasText: agentCode })).toBeVisible();
    await expect(page.getByRole("row").filter({ hasText: officeCode })).toHaveCount(0);
    await page.goto("/sales/bills?kind=shop&agent=none");
    await expect(page.getByRole("row").filter({ hasText: officeCode })).toBeVisible();
    await expect(page.getByRole("row").filter({ hasText: agentCode })).toHaveCount(0);
  });
});

// ---------------------------------------------------------------- T48: the agent's Home and menu
//   - An agent lands on his Home: My bag (his items and how many), My shops
//     (what each owes, the late one in red), Today (bills, sold, cash taken,
//     from the database).
//   - Each row opens its page: a shop, a bill, New bill, a bag item.
//   - His menu: Home, Shops, Bills, Price list, Scan, nothing else.
//   - Typed office addresses (/inventory/stock, /pos) show no access.
//   - Someone who isn't an agent still gets the Dashboard.
// Laptop and phone: each run has its own shop and item.

test.describe("the agent's Home and menu (T48)", () => {
  let tag = "";
  let shopId48 = "";
  let shop48 = "";
  let item48 = "";
  let productId48 = "";
  let todayCode = "";
  let bag = "";

  const nepalDay = (d: Date) => new Date(d.getTime() + 345 * 60_000).toISOString().slice(0, 10);
  const rs = (paisa: number) => `Rs ${(paisa / 100).toLocaleString("en-IN")}`;

  async function logInAsAgent(browser: Browser): Promise<Page> {
    await db.from("profiles").update({ must_change_password: false, is_active: true }).eq("id", agentId);
    const { data, error } = await db.auth.admin.generateLink({ type: "magiclink", email: agentEmail });
    if (error) throw new Error(`Couldn't make a login link: ${error.message}`);
    const page = await (await browser.newContext()).newPage();
    await page.goto(`/auth/confirm?token_hash=${data.properties.hashed_token}`);
    await expect(page).not.toHaveURL(/\/login/);
    return page;
  }

  test.beforeAll(async () => {
    tag = `${run} ${test.info().project.name}`;
    agentId = await ensureAgent();
    const { data: old } = await db.from("locations").update({ deleted_at: null }).eq("agent_id", agentId).select("id").maybeSingle<{ id: string }>();
    bag = old?.id ?? "";
    if (!bag) {
      const { data, error } = await db.from("locations").insert({ name: bagName, kind: "bag", agent_id: agentId }).select("id").single<{ id: string }>();
      if (error) throw new Error(`Couldn't make the test bag: ${error.message}`);
      bag = data!.id;
    }
    // 7 of an item in his bag.
    item48 = `E2E Home Lizol ${tag}`;
    const { data: cat } = await db.rpc("pick_or_add_category", { p_name: "E2E Agent Shelf" });
    const { data: made, error: productError } = await db.from("products").insert({ name: item48, category_id: (cat as { id: string }).id }).select("id").single<{ id: string }>();
    if (productError) throw new Error(productError.message);
    productId48 = made!.id;
    const { data: size } = await db.from("product_variants")
      .insert({ product_id: productId48, size: "1L", unit: "bottle", sort: 0, mrp_paisa: 30000, price_paisa: 30000 }).select("id").single<{ id: string }>();
    const { error: stockError } = await db.from("stock_movements").insert({ location_id: bag, variant_id: size!.id, qty: 7, kind: "in", note: "E2E agents" });
    if (stockError) throw new Error(stockError.message);

    // His shop: an old bill of Rs 2,000, 15 days late, and today's of Rs 1,500 with Rs 500 taken.
    shop48 = `E2E Home Gita ${tag}`;
    const { data: shop, error: shopError } = await db.from("shops").insert({
      kind: "external", name: shop48, contact_name: "E2E Owner", phone: "9841000048", price_pct: 25, credit_on: true, credit_limit_paisa: 2000000, credit_days: 30, agent_id: agentId,
    }).select("id").single<{ id: string }>();
    if (shopError) throw new Error(shopError.message);
    shopId48 = shop!.id;
    const bill = (total: number, createdAt: Date, dueOn: Date) => ({
      location_id: bag, subtotal_paisa: total, discount_paisa: 0, total_paisa: total, vat_charged: false, vat_paisa: 0, change_paisa: 0,
      customer_name: shop48, sold_by: agentId, agent_id: agentId, shop_id: shopId48, credit_days: 30,
      due_on: nepalDay(dueOn), from_account_paisa: 0, created_at: createdAt.toISOString(),
    });
    const day = 86_400_000;
    const now = new Date();
    const { error: oldError } = await db.from("sales").insert(bill(200000, new Date(now.getTime() - 45 * day), new Date(now.getTime() - 15 * day)));
    if (oldError) throw new Error(oldError.message);
    const { data: today, error: todayError } = await db.from("sales").insert(bill(150000, now, new Date(now.getTime() + 30 * day))).select("id, code").single<{ id: string; code: string }>();
    if (todayError) throw new Error(todayError.message);
    todayCode = today!.code;
    const { error: payError } = await db.from("shop_payments").insert({
      shop_id: shopId48, kind: "payment", sale_id: today!.id, paid_on: nepalDay(now), amount_paisa: 50000, method: "cash", created_by: agentId,
    });
    if (payError) throw new Error(payError.message);
  });

  test("an agent lands on his Home", async ({ browser }) => {
    const page = await logInAsAgent(browser);
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: "Namaste, E2E" })).toBeVisible();

    // My bag: his item and how many (opening "See all" if it is further down).
    const myBag = page.getByRole("region", { name: "My bag" });
    const row = myBag.getByRole("link", { name: new RegExp(item48) });
    if (!(await row.isVisible())) await myBag.getByText("See all in my bag").click();
    await expect(row).toContainText("7");

    // My shops: what it owes, the late part in red.
    const myShops = page.getByRole("region", { name: "My shops" });
    const shopRow = myShops.getByRole("link", { name: new RegExp(shop48) });
    await expect(shopRow).toContainText("Rs 3,000");
    const late = shopRow.getByText("Rs 2,000 is 15 days late");
    await expect(late).toBeVisible();
    await expect(late).toHaveClass(/text-danger/);

    // Today: the same numbers as the database.
    const today = nepalDay(new Date());
    const from = `${today}T00:00:00+05:45`;
    const { data: bills } = await db.from("sales").select("total_paisa").eq("agent_id", agentId).is("cancelled_at", null).gte("created_at", from);
    const { data: pays } = await db.from("shop_payments").select("amount_paisa").eq("created_by", agentId).eq("kind", "payment").is("cancelled_at", null).eq("paid_on", today);
    const sold = ((bills ?? []) as { total_paisa: number }[]).reduce((s, b) => s + Number(b.total_paisa), 0);
    const cash = ((pays ?? []) as { amount_paisa: number }[]).reduce((s, p) => s + Number(p.amount_paisa), 0);
    const todayBox = page.getByRole("region", { name: "Today" });
    await expect(todayBox.getByRole("link", { name: /^Bills/ })).toContainText(String(bills!.length));
    await expect(todayBox.getByRole("link", { name: /^Sold/ })).toContainText(rs(sold));
    await expect(todayBox.getByRole("link", { name: /^Cash taken/ })).toContainText(rs(cash));
    await expect(todayBox.getByRole("link", { name: new RegExp(todayCode) })).toContainText("Part paid");

    // D1: the last 7 days as bars (today's bar is what he sold today) and his shops' late part.
    await expect(page.getByRole("region", { name: "My last 7 days" }).locator("svg title")).toContainText(rs(sold));
    await expect(myShops.getByRole("figure")).toContainText("Late");
    if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/agent-home-${test.info().project.name}.png`, fullPage: true });

    // Nothing of the office's Dashboard.
    await expect(page.getByText("Total Stock Value")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.context().close();
  });

  test("each row opens its page", async ({ browser }) => {
    const page = await logInAsAgent(browser);
    await page.goto("/");
    await page.getByRole("region", { name: "My shops" }).getByRole("link", { name: new RegExp(shop48) }).click();
    await expect(page).toHaveURL(`/branches/${shopId48}`);
    await page.goto("/");
    await page.getByRole("region", { name: "Today" }).getByRole("link", { name: new RegExp(todayCode) }).click();
    await expect(page).toHaveURL(new RegExp(`/sales/${todayCode}$`));
    await page.goto("/");
    await page.getByRole("link", { name: "New bill", exact: true }).click();
    await expect(page).toHaveURL("/sales/shop/new");
    // Its Back link goes Home for an agent.
    await page.getByRole("link", { name: /Home/ }).filter({ visible: true }).first().click();
    await expect(page).toHaveURL("/");
    await expect(page.getByRole("heading", { level: 1, name: "Namaste, E2E" })).toBeVisible();
    const myBag = page.getByRole("region", { name: "My bag" });
    const row = myBag.getByRole("link", { name: new RegExp(item48) });
    if (!(await row.isVisible())) await myBag.getByText("See all in my bag").click();
    await row.click();
    await expect(page).toHaveURL(`/inventory/products/${productId48}`);
    await page.context().close();
  });

  test("his menu has Home, Shops, Bills, Price list, Scan only", async ({ browser, isMobile }) => {
    const page = await logInAsAgent(browser);
    await page.goto("/");
    const names = async (nav: ReturnType<Page["getByRole"]>) => (await nav.getByRole("link").allInnerTexts()).map((t) => t.trim());
    if (isMobile) {
      const tabs = page.getByRole("navigation", { name: "Main menu" }).filter({ visible: true });
      expect(await names(tabs)).toEqual(["Home", "Shops", "Bills", "Price list"]);
      await tabs.getByRole("button", { name: "More" }).click();
      const drawer = page.getByRole("dialog", { name: "Main menu" });
      expect(await names(drawer.getByRole("navigation", { name: "Main menu" }))).toEqual(["Home", "Shops", "Bills", "Price list", "Scan"]);
    } else {
      expect(await names(page.getByRole("complementary").getByRole("navigation", { name: "Main menu" }))).toEqual(["Home", "Shops", "Bills", "Price list", "Scan"]);
    }
    // Bills opens his bills.
    await page.goto("/sales/bills");
    await expect(page.getByRole("main")).toContainText(todayCode);
    await page.context().close();
  });

  test("typing /inventory/stock or /pos shows no access", async ({ browser }) => {
    const page = await logInAsAgent(browser);
    await page.goto("/inventory/stock");
    await expect(page.getByText("You can't see stock.", { exact: false })).toBeVisible();
    await page.goto("/pos");
    await expect(page.getByText("You can't sell at the counter.", { exact: false })).toBeVisible();
    await page.context().close();
  });

  test("someone who isn't an agent still sees the Dashboard", async ({ page, isMobile }) => {
    test.skip(isMobile, "Run once, on the laptop.");
    await logInAsAdmin(page);
    await expect(page.getByRole("heading", { level: 1, name: /^Welcome Back/ })).toBeVisible();
    await expect(page.getByRole("complementary").getByRole("link", { name: "Dashboard" })).toBeVisible();
    await expect(page.getByRole("region", { name: "My bag" })).toHaveCount(0);
  });
});
