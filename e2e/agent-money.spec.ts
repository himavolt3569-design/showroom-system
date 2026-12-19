import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { clearTestRows } from "./test-rows";

// Step C, agent money (T51–T54). Each run (and screen size) makes its own
// test agent, "E2E Money <run>", so his cash and commission start at 0 and
// every number below is exact. Hand-overs are records: they stay, named by
// that agent. clearTestRows() empties and switches off his bag at the end.
//   T51: Prem Sir sets his %; his bill's page shows the commission, the papers never.

const adminEmail = process.env.E2E_ADMIN_EMAIL ?? "";
const adminPassword = process.env.E2E_ADMIN_PASSWORD ?? "";

test.describe.configure({ mode: "serial" });

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const run = Date.now().toString(36);
let tag = "";
let agentId = "";
let agentEmail = "";
let agentName = "";
let shopId = "";
let shopName = "";
let harpic = "";
let companyId = "";
let billCode = "";

async function logInAsAdmin(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(adminEmail);
  await page.getByLabel("Password", { exact: true }).fill(adminPassword);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await expect(page).toHaveURL("/");
}

async function logInAs(browser: Browser, email: string): Promise<Page> {
  const { data, error } = await db.auth.admin.generateLink({ type: "magiclink", email });
  if (error) throw new Error(`Couldn't make a login link: ${error.message}`);
  const page = await (await browser.newContext()).newPage();
  await page.goto(`/auth/confirm?token_hash=${data.properties.hashed_token}`);
  await expect(page).not.toHaveURL(/\/login/);
  return page;
}

/** A new login with a role, as Settings → Staff makes one. */
async function makePerson(name: string, email: string, roleName: string): Promise<string> {
  const { data: role } = await db.from("roles").select("id").eq("name", roleName).single<{ id: string }>();
  const { data, error } = await db.auth.admin.createUser({ email, password: `E2e-${run}-money!`, email_confirm: true });
  if (error) throw new Error(`Couldn't make ${email}: ${error.message}`);
  const { error: profileError } = await db.from("profiles").insert({
    id: data.user.id, full_name: name, email, phone: "9841000050", role: "staff", role_id: role!.id, must_change_password: false,
  });
  if (profileError) throw new Error(profileError.message);
  return data.user.id;
}

test.beforeAll(async () => {
  tag = `${run}${test.info().project.name === "phone" ? "p" : "l"}`;
  agentName = `E2E Money ${tag}`;
  agentEmail = `e2e-money-${tag}@pasalpal.test`;
  agentId = await makePerson(agentName, agentEmail, "Agent");
  const { data: places } = await db.from("locations").select("id, kind").is("deleted_at", null);
  companyId = ((places ?? []) as { id: string; kind: string }[]).find((p) => p.kind === "warehouse")!.id;
  const { data: bag, error: bagError } = await db.from("locations").insert({ name: `${agentName}'s bag`, kind: "bag", agent_id: agentId }).select("id").single<{ id: string }>();
  if (bagError) throw new Error(bagError.message);

  // His 25% shop with Rs 20,000 credit, and 20 Harpic (MRP Rs 200) in his bag.
  shopName = `E2E Money Sharma ${tag}`;
  const { data: shop, error: shopError } = await db.from("shops").insert({
    kind: "external", name: shopName, contact_name: "E2E Owner", phone: "9841000051", price_pct: 25, credit_on: true, credit_limit_paisa: 2000000, credit_days: 30, agent_id: agentId,
  }).select("id").single<{ id: string }>();
  if (shopError) throw new Error(shopError.message);
  shopId = shop!.id;
  harpic = `E2E Money Harpic ${tag}`;
  const { data: cat } = await db.rpc("pick_or_add_category", { p_name: "E2E Agent Shelf" });
  const { data: made } = await db.from("products").insert({ name: harpic, category_id: (cat as { id: string }).id }).select("id").single<{ id: string }>();
  const { data: size } = await db.from("product_variants")
    .insert({ product_id: made!.id, size: "500ml", unit: "bottle", sort: 0, mrp_paisa: 20000, price_paisa: 20000 }).select("id").single<{ id: string }>();
  const { error } = await db.from("stock_movements").insert({ location_id: bag!.id, variant_id: size!.id, qty: 20, kind: "in", note: "E2E agent money" });
  if (error) throw new Error(error.message);
});

test.afterAll(async () => {
  await clearTestRows(db);
});

test("Prem Sir sets the agent's % and the bill shows his commission (T51)", async ({ page, browser }) => {
  await logInAsAdmin(page);
  await page.goto(`/settings/staff/${agentId}`);
  const pct = page.getByRole("textbox", { name: "Agent's commission %" });
  await expect(pct).toHaveValue("");
  await pct.fill("25");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
  await expect(page.getByText(/Company \(cost and profit\)\s*Rs 100/)).toBeVisible();
  const { data: profile } = await db.from("profiles").select("commission_pct").eq("id", agentId).single<{ commission_pct: number }>();
  expect(Number(profile!.commission_pct)).toBe(25);

  // He bills 10 Harpic (Rs 1,500 at 25% off MRP) and takes Rs 750: half paid.
  const agent = await logInAs(browser, agentEmail);
  await agent.goto(`/sales/shop/new?shop=${shopId}`);
  await agent.getByRole("searchbox", { name: "Items from my bag" }).fill(harpic);
  await agent.getByRole("list", { name: "Items found" }).getByRole("button", { name: new RegExp(harpic) }).click();
  const box = agent.getByRole("textbox", { name: `Pieces of ${harpic} · 500ml` });
  await box.fill("10");
  await box.press("Enter");
  await agent.getByRole("region", { name: /^Bill/ }).getByRole("textbox", { name: "Amount (Rs)" }).fill("750");
  await agent.getByRole("button", { name: "Save and print" }).click();
  await expect(agent).toHaveURL(/\/sales\/S\d{4,}(\?print=1)?$/, { timeout: 45_000 });
  billCode = agent.url().match(/S\d+/)![0];

  const mine = agent.getByRole("region", { name: "Your commission" });
  await expect(mine).toContainText("Rs 500");
  await expect(mine).toContainText("Earned Rs 250: Rs 750 of Rs 1,500 is paid.");
  await expect(mine).toContainText(`${harpic} · 500ml × 10`);
  const papers = agent.locator("[data-paper]");
  await expect(papers.first()).toBeAttached();
  for (const paper of await papers.all()) await expect(paper).not.toContainText(/commission/i);
  await agent.context().close();

  // The office (Prem Sir) sees it with his name; an office bill has no card.
  await page.goto(`/sales/${billCode}`);
  await expect(page.getByRole("region", { name: `${agentName}'s commission` })).toContainText("Rs 500");
  const { data: admin } = await db.from("profiles").select("id").eq("email", adminEmail).single<{ id: string }>();
  const { data: office, error } = await db.from("sales").insert({
    location_id: companyId, subtotal_paisa: 10000, discount_paisa: 0, total_paisa: 10000, vat_charged: false, vat_paisa: 0, change_paisa: 0,
    customer_name: shopName, sold_by: admin!.id, shop_id: shopId, credit_days: 30, due_on: new Date().toISOString().slice(0, 10), from_account_paisa: 0,
  }).select("code").single<{ code: string }>();
  if (error) throw new Error(error.message);
  await page.goto(`/sales/${office!.code}`);
  await expect(page.getByRole("heading", { level: 1, name: `Sale ${office!.code}` })).toBeVisible();
  await expect(page.getByRole("main")).not.toContainText(/commission/i);
});

test("the agent hands over his cash and can withdraw it (T52)", async ({ browser }) => {
  // After T51's bill: Rs 750 cash taken, Rs 250 commission earned, so Rs 500 with him.
  const agent = await logInAs(browser, agentEmail);
  await agent.goto("/");
  const card = agent.getByRole("region", { name: "Cash with you" });
  await expect(card).toContainText("Rs 500");
  await expect(card).toContainText(/Commission\s*Rs 250/);

  await card.getByRole("button", { name: "Hand over" }).click();
  const sheet = agent.getByRole("dialog", { name: "Hand over cash" });
  await expect(sheet.getByRole("textbox", { name: /How much are you giving/ })).toHaveValue("500");
  await sheet.getByRole("button", { name: "Send Rs 500" }).click();
  await expect(card.getByText("Rs 500 waiting")).toBeVisible();
  await expect(card.getByRole("button", { name: "Hand over" })).toHaveCount(0);
  await expect(card).toContainText("Rs 500"); // waiting changes nothing

  await card.getByRole("button", { name: "Withdraw" }).click();
  await expect(card.getByText("Rs 500 waiting")).toHaveCount(0);

  // Again, for the office to confirm (T53); the My money page lists both.
  await card.getByRole("button", { name: "Hand over" }).click();
  await agent.getByRole("dialog", { name: "Hand over cash" }).getByRole("button", { name: "Send Rs 500" }).click();
  await expect(card.getByText("Rs 500 waiting")).toBeVisible();
  const { data: rows } = await db.from("agent_handovers").select("status").eq("agent_id", agentId).order("created_at");
  expect((rows ?? []).map((r) => r.status)).toEqual(["withdrawn", "waiting"]);

  await card.getByRole("link", { name: "Cash with you" }).click();
  await expect(agent).toHaveURL(`/agent-money/${agentId}`);
  const list = agent.getByRole("region", { name: "What happened" });
  await expect(list).toContainText(`Cash taken, ${billCode}`);
  await expect(list).toContainText(`Commission, ${billCode}`);
  await expect(list).toContainText("Waiting");
  await expect(list).toContainText("Withdrawn");
  await agent.context().close();
});

test("another agent can't open his money page (T52)", async ({ browser }) => {
  const otherEmail = `e2e-money-other-${tag}@pasalpal.test`;
  const otherId = await makePerson(`E2E Money Other ${tag}`, otherEmail, "Agent");
  await db.from("locations").insert({ name: `E2E Money Other ${tag}'s bag`, kind: "bag", agent_id: otherId });
  const other = await logInAs(browser, otherEmail);
  await other.goto(`/agent-money/${agentId}`);
  await expect(other.getByText(/could not be found|not found/i).first()).toBeVisible();
  expect(await other.content()).not.toContain(agentName);
  await other.context().close();
});

test("the office confirms a short hand-over and pays an agent it owes (T53)", async ({ page, browser }) => {
  // T52 left Rs 500 waiting from him. A Manager counts Rs 50 less.
  const managerEmail = `e2e-money-manager-${tag}@pasalpal.test`;
  await makePerson(`E2E Money Manager ${tag}`, managerEmail, "Manager");
  const manager = await logInAs(browser, managerEmail);
  await manager.goto("/agent-money");
  await expect(manager.getByRole("heading", { level: 1, name: "Agent money" })).toBeVisible();
  const waiting = manager.getByRole("region", { name: "Waiting to confirm" });
  const row = waiting.getByRole("listitem").filter({ hasText: agentName });
  await expect(row).toContainText("sent Rs 500");
  await row.getByRole("button", { name: "Confirm" }).click();
  const sheet = manager.getByRole("dialog", { name: `Confirm ${agentName}'s hand-over` });
  await sheet.getByRole("textbox", { name: "Counted (Rs)" }).fill("450");
  await expect(sheet.getByRole("alert")).toContainText("Rs 50 less than he sent.");
  await sheet.getByRole("button", { name: "Confirm Rs 450" }).click();
  await expect(sheet).toBeHidden();
  const { data: done } = await db.from("agent_handovers").select("status, counted_paisa, should_paisa").eq("agent_id", agentId).eq("status", "confirmed").single();
  expect(done).toEqual({ status: "confirmed", counted_paisa: 45000, should_paisa: 50000 });
  await manager.goto(`/agent-money/${agentId}`);
  await expect(manager.getByRole("region", { name: "Cash with you" })).toContainText("Rs 50");

  // The shop pays the other Rs 750 by eSewa at the office: he earns Rs 250 more,
  // so the company owes him Rs 200. Paying more is refused; Rs 200 waits for him.
  const { data: sale } = await db.from("sales").select("id").eq("code", billCode).single<{ id: string }>();
  const { error } = await db.from("shop_payments").insert({
    shop_id: shopId, kind: "payment", sale_id: sale!.id, paid_on: new Date().toISOString().slice(0, 10), amount_paisa: 75000, method: "esewa",
  });
  if (error) throw new Error(error.message);
  await manager.goto("/agent-money");
  const pay = manager.getByRole("button", { name: `Pay ${agentName}` }).filter({ visible: true });
  await pay.click();
  const paySheet = manager.getByRole("dialog", { name: `Pay ${agentName}` });
  await expect(paySheet.getByRole("textbox", { name: /How much are you paying/ })).toHaveValue("200");
  await paySheet.getByRole("textbox", { name: /How much are you paying/ }).fill("250");
  await paySheet.getByRole("button", { name: "Pay Rs 250" }).click();
  await expect(paySheet.getByRole("alert")).toContainText("more than the company owes (Rs 200)");
  await paySheet.getByRole("textbox", { name: /How much are you paying/ }).fill("200");
  await paySheet.getByRole("button", { name: "Pay Rs 200" }).click();
  await expect(manager.getByRole("region", { name: "Waiting to confirm" })).toContainText(`Paid to ${agentName}: Rs 200`);
  await manager.context().close();

  // He confirms it on his phone: nothing owed either way.
  const agent = await logInAs(browser, agentEmail);
  await agent.goto("/");
  const card = agent.getByRole("region", { name: "The company owes you" });
  await card.getByRole("button", { name: "I got Rs 200: Confirm" }).click();
  await agent.getByRole("dialog", { name: "Did you get the money?" }).getByRole("button", { name: "Confirm Rs 200" }).click();
  await expect(agent.getByRole("region", { name: "Cash with you" })).toContainText("Rs 0");
  await agent.context().close();

  // A Storekeeper has no menu item and no access.
  const keeperEmail = `e2e-money-keeper-${tag}@pasalpal.test`;
  await makePerson(`E2E Money Keeper ${tag}`, keeperEmail, "Storekeeper");
  const keeper = await logInAs(browser, keeperEmail);
  await expect(keeper.getByRole("link", { name: "Agent money" })).toHaveCount(0);
  await keeper.goto("/agent-money");
  await expect(keeper.getByText("You can't see agent money.")).toBeVisible();
  // (His bag's low-stock alert may name him in the bell, as in step B: only the page is checked.)
  await expect(keeper.getByRole("main")).not.toContainText(agentName);
  await keeper.context().close();
  void page;
});

test("the days setting, the bell and the profit note (T54)", async ({ page }) => {
  await logInAsAdmin(page);
  await page.goto("/settings");
  const days = page.getByRole("textbox", { name: "Agent holding cash: warn after" });
  await days.fill("3");
  await page.getByRole("region", { name: "Bell alerts" }).getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("region", { name: "Bell alerts" }).getByText("Saved.")).toBeVisible();

  // T53's Rs 450 counted of Rs 500 sent rings the bell for Prem Sir ("See agent money").
  await page.goto("/");
  await page.getByRole("button", { name: /^Notifications/ }).filter({ visible: true }).click();
  const panel = page.getByRole("dialog", { name: "Notifications" }).filter({ visible: true });
  const alert = panel.getByRole("link", { name: new RegExp(`${agentName}'s hand-over doesn't match`) });
  await expect(alert).toContainText("Sent Rs 500, counted Rs 450 (Rs 50 short).");
  await expect(alert).toHaveAttribute("href", "/agent-money");
  await page.keyboard.press("Escape");

  // This month's profit says how much agent commission was taken off (his Rs 500 at least).
  await expect(page.getByText(/Agent commission Rs [\d,.]+/).filter({ visible: true }).first()).toBeVisible();

  // D1: Cash with agents on the Dashboard, opening Agent money.
  const cashBox = page.getByRole("region", { name: "Cash with agents" });
  await expect(cashBox.getByRole("link", { name: "View All" })).toHaveAttribute("href", "/agent-money");
  if (process.env.SHOTS_DIR) await cashBox.screenshot({ path: `${process.env.SHOTS_DIR}/cash-with-agents.png` });
});
