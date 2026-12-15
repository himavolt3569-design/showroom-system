import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";
import { clearTestRows } from "./test-rows";

// T28 checks: the Branches list and form. T29's are at the end: one branch's
// page (details, map, papers, Switch off / on and why it is refused).
//   - Prem Sir adds an external shop, on a laptop and a phone: without a phone
//     number it is refused and nothing typed is lost. No stock place is made.
//   - A shop can be changed, with a photo; a used name is refused.
//   - "Use my location" fills the map box; refused, it says so. A tap on the
//     map fills it too, and typed numbers move the pin.
//   - Prem Sir adds an own showroom, which does get a place.
//   - Staff with "Add and edit shops" add external shops only; without it they
//     have no Branches line and the page says so.
//   - The whole story (T30): stock sent to a new showroom is sold at its counter,
//     and the counter opens on the place this device picked last.
// Branches are never deleted and names never freed, so each run has its own
// names and clearTestRows() switches them off.

const adminEmail = process.env.E2E_ADMIN_EMAIL ?? "";
const adminPassword = process.env.E2E_ADMIN_PASSWORD ?? "";
const staffEmail = "e2e-staff@pasalpal.test";

test.describe.configure({ mode: "serial" });

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const run = Date.now().toString(36);
const shop = `E2E Kirana ${run}`;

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

async function placeCount(): Promise<number> {
  const { count, error } = await db.from("locations").select("id", { count: "exact", head: true });
  if (error) throw new Error(error.message);
  return count!;
}

/** A picture made by the page itself, so no file is kept in the repo. */
async function png(page: Page, width = 40, height = 40): Promise<Buffer> {
  const data = await page.evaluate(([w, h]) => {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    canvas.getContext("2d")!.fillRect(0, 0, w, h);
    return canvas.toDataURL("image/png").split(",")[1];
  }, [width, height]);
  return Buffer.from(data, "base64");
}

async function shopId(name: string): Promise<string> {
  const { data, error } = await db.from("shops").select("id").eq("name", name).single<{ id: string }>();
  if (error) throw new Error(error.message);
  return data.id;
}

const box = (page: Page, name: string | RegExp) => page.getByRole("main").getByRole("textbox", { name });
const alert = (page: Page) => page.getByRole("main").getByRole("alert");
const openMore = (page: Page) => page.getByText("More: photo, PAN / VAT, map, note").filter({ visible: true }).click();

test.beforeAll(() => clearTestRows(db));
// The free map server isn't for automated tests; the map works without its pictures.
test.beforeEach(({ context }) => context.route("https://tile.openstreetmap.org/**", (route) => route.abort()));
test.afterAll(async () => {
  await clearTestRows(db);
  await setStaffSwitch("shops.manage", null);
});

test("Prem Sir adds an external shop", async ({ page, isMobile }) => {
  const places = await placeCount();
  await logInAsAdmin(page);
  await page.goto("/branches");
  await page.getByRole("main").getByRole("link", { name: "Add Branch" }).click();
  await expect(page.getByRole("heading", { name: "Add branch" })).toBeVisible();

  // Nothing is picked for him: the type can't be changed later.
  await box(page, "Name").fill(shop);
  await page.getByRole("button", { name: "Add Branch" }).click();
  await expect(alert(page)).toContainText("Pick the type");

  await page.getByRole("radio", { name: /External shop/ }).check({ force: true });
  await box(page, "Owner").fill("Hari Sharma");
  await page.getByRole("button", { name: "Add Branch" }).click();
  await expect(alert(page)).toContainText("Type the shop's phone number.");
  await expect(box(page, "Name")).toHaveValue(shop);
  await expect(box(page, "Owner")).toHaveValue("Hari Sharma");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

  await box(page, "Phone").fill("9841000000");
  await page.getByRole("button", { name: "Add Branch" }).click();
  // Its own page opens (T29).
  await expect(page).toHaveURL(/\/branches\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: shop })).toBeVisible();
  await page.goto("/branches");

  await page.getByRole("main").getByRole("link", { name: /External Shops/ }).click();
  await expect(page).toHaveURL("/branches?show=external");
  await page.getByRole("main").getByRole("searchbox").fill(shop);
  await expect(page.getByRole("link", { name: isMobile ? `Open ${shop}` : shop, exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

  const { data } = await db.from("shops").select("kind, location_id, phone").eq("name", shop).single();
  expect(data).toEqual({ kind: "external", location_id: null, phone: "9841000000" });
  expect(await placeCount()).toBe(places);
});

test("a shop is changed, with a photo, and a used name is refused", async ({ page, isMobile }) => {
  test.skip(isMobile, "Run once, on the laptop.");
  await logInAsAdmin(page);
  const { data } = await db.from("shops").select("id").eq("name", shop).single<{ id: string }>();
  await page.goto(`/branches/${data!.id}/edit`);
  await expect(box(page, "Name")).toHaveValue(shop);
  await expect(page.getByRole("radio")).toHaveCount(0); // the type is fixed

  await openMore(page);
  await page.getByLabel("Add a photo").setInputFiles({ name: "shop.png", mimeType: "image/png", buffer: await png(page) });
  await expect(page.getByText("Change photo").filter({ visible: true })).toBeVisible();
  await box(page, /Map location/).fill("85.3240, 27.7172");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(alert(page)).toContainText("two numbers inside Nepal");

  await box(page, /Map location/).fill("27.7172, 85.3240");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("main").getByText("Saved.")).toBeVisible();
  const saved = await db.from("shops").select("lat, lng, phone, photo_path").eq("id", data!.id).single();
  expect(saved.data).toMatchObject({ lat: 27.7172, lng: 85.324, phone: "9841000000" });
  expect(saved.data!.photo_path).toContain(`${data!.id}/`);

  await box(page, "Name").fill("company");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(alert(page)).toContainText("already used");
});

test("the phone's location", async ({ page, context, isMobile }) => {
  test.skip(isMobile, "Run once, on the laptop.");
  await logInAsAdmin(page);
  await page.goto("/branches/new");
  await openMore(page);
  // No permission given: the browser refuses.
  await box(page, /Map location/).fill("27.7, 85.3");
  await page.getByRole("button", { name: "Use my location" }).click();
  await expect(alert(page)).toContainText("We couldn't get your location.");
  await expect(box(page, /Map location/)).toHaveValue("27.7, 85.3");

  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: 27.7172, longitude: 85.324 });
  await page.getByRole("button", { name: "Use my location" }).click();
  await expect(box(page, /Map location/)).toHaveValue("27.7172, 85.324");
  await expect(alert(page)).toHaveCount(0);
});

test("a tap on the map places the shop", async ({ page }) => {
  await logInAsAdmin(page);
  await page.goto("/branches/new");
  await openMore(page);
  const map = page.getByRole("group", { name: "Map: tap where the shop is" });
  await map.scrollIntoViewIfNeeded();
  await expect(map.getByRole("link", { name: "OpenStreetMap" })).toBeVisible(); // its rule: always named
  const pin = map.locator(".leaflet-marker-icon");
  await expect(pin).toHaveCount(0);

  await map.click();
  await expect(pin).toHaveCount(1);
  await expect(box(page, /Map location/)).toHaveValue(/^2[6-9]\.\d+, 8\d\.\d+$/);
  // Typed numbers move the pin; numbers outside Nepal take it away.
  await box(page, /Map location/).fill("27.7172, 85.3240");
  await expect(pin).toBeInViewport();
  await box(page, /Map location/).fill("85.3240, 27.7172");
  await expect(pin).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

/** What the map shows now: it changes when the map is dragged or zoomed. */
const mapView = (map: Locator) => map.locator(".leaflet-proxy").evaluate((e) => (e as HTMLElement).style.transform + e.parentElement!.style.transform);

test("the map drags and zooms, and a place is found by name", async ({ page, isMobile }) => {
  // The free search isn't for automated tests either: a stand-in answer.
  await page.route("https://photon.komoot.io/**", (route) => route.fulfill({
    json: new URL(route.request().url()).searchParams.get("q") === "nowhere" ? { features: [] } : {
      features: [{ geometry: { coordinates: [85.3130793, 27.7014488] }, properties: { name: "The Kathmandu Mall", locality: "Sundhara", countrycode: "NP" } }],
    },
  }));
  await logInAsAdmin(page);
  await page.goto("/branches/new");
  await openMore(page);
  const map = page.getByRole("group", { name: "Map: tap where the shop is" });
  await map.scrollIntoViewIfNeeded();
  await expect(map.getByRole("link", { name: "OpenStreetMap" })).toBeVisible();
  if (!isMobile) {
    const at = (await map.boundingBox())!;
    const [x, y] = [at.x + at.width / 2, at.y + at.height / 2];
    let before = await mapView(map);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 60, y + 20, { steps: 8 });
    await page.waitForTimeout(300); // held still, so it doesn't glide on
    await page.mouse.up();
    await page.waitForTimeout(600); // a drag over the limit would be back by now
    expect(await mapView(map)).not.toBe(before);
    before = await mapView(map);
    await page.mouse.wheel(0, -300);
    await expect.poll(() => mapView(map)).not.toBe(before);
    await expect(box(page, /Map location/)).toHaveValue(""); // neither places a pin
  }

  const search = page.getByRole("searchbox", { name: "Find a place on the map" });
  await search.fill("nowhere");
  await search.press("Enter"); // searches, doesn't save the branch
  await expect(page.getByText("No place found.")).toBeVisible();
  await expect(page).toHaveURL("/branches/new");
  await expect(alert(page)).toHaveCount(0);
  await search.fill("Kathmandu Mall");
  await page.getByRole("button", { name: "Find", exact: true }).click();
  await page.getByRole("button", { name: /The Kathmandu Mall/ }).click();
  await expect(box(page, /Map location/)).toHaveValue("27.701449, 85.313079");
  await expect(map.locator(".leaflet-marker-icon")).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test("an own showroom gets a stock place, and only Prem Sir adds one", async ({ page, browser, isMobile }) => {
  test.skip(isMobile, "Run once, on the laptop.");
  const showroom = `E2E Showroom ${run}`;
  try {
    await logInAsAdmin(page);
    await page.goto("/branches/new");
    await page.getByRole("radio", { name: /Own showroom/ }).check({ force: true });
    await box(page, "Name").fill(showroom); // its name is all it needs
    await page.getByRole("button", { name: "Add Branch" }).click();
    await expect(page).toHaveURL(/\/branches\/[0-9a-f-]{36}$/);
    const { data: made } = await db.from("shops").select("id, location_id").eq("name", showroom).single<{ id: string; location_id: string }>();
    const { data: place } = await db.from("locations").select("name, kind, selling_on").eq("id", made!.location_id).single();
    expect(place).toEqual({ name: showroom, kind: "showroom", selling_on: true });

    await setStaffSwitch("shops.manage", true);
    const staff = await logInAsStaff(browser);
    await staff.goto("/branches/new");
    await expect(box(staff, "Name")).toBeVisible();
    await expect(staff.getByRole("radio")).toHaveCount(0);
    await expect(staff.getByRole("main").getByText("External shop", { exact: true })).toBeVisible();
    await staff.goto(`/branches/${made!.id}/edit`);
    await expect(staff.getByText("Only Super Admin can change an own showroom.").filter({ visible: true })).toBeVisible();

    await setStaffSwitch("shops.manage", false);
    await staff.goto("/branches");
    await expect(staff.getByText("You can't see branches.").filter({ visible: true })).toBeVisible();
    await staff.waitForLoadState("networkidle");
    await expect(staff.getByRole("navigation").getByRole("link", { name: "Branches", exact: true })).toHaveCount(0);
    await staff.context().close();
  } finally {
    await clearTestRows(db); // the other tests expect one place
  }
});

test("a branch's page shows its details and where it is", async ({ page }) => {
  await logInAsAdmin(page);
  const id = await shopId(shop);
  await db.from("shops").update({ lat: 27.7172, lng: 85.324, address: "Koteshwor, Kathmandu" }).eq("id", id);
  await page.goto(`/branches/${id}`);
  await expect(page.getByRole("heading", { name: shop })).toBeVisible();
  const main = page.getByRole("main");
  await expect(main.getByText("Hari Sharma")).toBeVisible();
  await expect(main.getByRole("heading", { name: "Bills", level: 2 })).toBeVisible(); // T37: what it owes, in place of "come next"
  await expect(main.getByRole("link", { name: "Open in Google Maps" })).toHaveAttribute("href", "https://www.google.com/maps/search/?api=1&query=27.7172,85.324");
  const map = page.getByRole("group", { name: `Map: where ${shop} is` });
  await map.scrollIntoViewIfNeeded();
  await expect(map.locator(".leaflet-marker-icon")).toBeVisible();
  // An external shop's goods aren't the company's: no stock, nothing to send.
  await expect(main.getByRole("link", { name: "Send stock" })).toHaveCount(0);
  await expect(main.getByText("Pieces")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test("a paper is added, removed and restored", async ({ page, isMobile }) => {
  test.skip(isMobile, "Run once, on the laptop.");
  const paper = `PAN card ${run}`;
  await logInAsAdmin(page);
  const id = await shopId(shop);
  await page.goto(`/branches/${id}`);
  await page.getByRole("button", { name: "Add a paper" }).setInputFiles({ name: "pan.png", mimeType: "image/png", buffer: await png(page, 2400, 3000) });
  const naming = page.getByRole("dialog", { name: "Add a paper" });
  await naming.getByRole("button", { name: "Save paper" }).click();
  await expect(naming.getByRole("alert")).toContainText("Type what the paper is");
  await naming.getByRole("textbox", { name: "What is it?" }).fill(`  ${paper} `);
  await naming.getByRole("button", { name: "Save paper" }).click();
  const open = page.getByRole("link", { name: `Open ${paper}` });
  await expect(open).toBeVisible();
  await expect(page.getByText("1 of 10")).toBeVisible();
  // The picture really opens, and is wide enough to read.
  const width = await open.locator("img").evaluate(async (img: HTMLImageElement) => (await img.decode(), img.naturalWidth));
  expect(width).toBe(1600);

  await page.getByRole("button", { name: `Remove ${paper}` }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove", exact: true }).click();
  await expect(open).toHaveCount(0);

  await page.goto("/settings/records?tab=deleted");
  const item = page.getByRole("listitem").filter({ hasText: paper });
  await item.getByRole("button", { name: "Restore" }).click();
  await expect(item).toHaveCount(0);
  await page.goto(`/branches/${id}`);
  await expect(page.getByRole("link", { name: `Open ${paper}` })).toBeVisible();
});

test("a file that isn't a picture is refused", async ({ page, isMobile }) => {
  test.skip(isMobile, "Run once, on the laptop.");
  await logInAsAdmin(page);
  const id = await shopId(shop);
  const papers = async () => (await db.from("shop_documents").select("id", { count: "exact", head: true }).eq("shop_id", id)).count;
  const before = await papers();
  await page.goto(`/branches/${id}`);
  await page.getByRole("button", { name: "Add a paper" }).setInputFiles({ name: "paper.jpg", mimeType: "image/jpeg", buffer: Buffer.from("not a picture") });
  await expect(alert(page)).toContainText("We can't use this file.");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await papers()).toBe(before);
});

test("an external shop is switched off and on", async ({ page, isMobile }) => {
  test.skip(isMobile, "Run once, on the laptop.");
  await logInAsAdmin(page);
  const id = await shopId(shop);
  await db.from("shops").update({ is_active: true }).eq("id", id); // an earlier test's clean-up switched it off
  await page.goto(`/branches/${id}`);
  await page.getByRole("button", { name: "Switch off" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Switch off" }).click();
  await expect(page.getByRole("button", { name: "Switch on" })).toBeVisible();

  await page.goto("/branches");
  await page.getByRole("main").getByRole("searchbox").fill(shop);
  await expect(page.getByRole("row").filter({ hasText: shop }).getByText("Off", { exact: true })).toBeVisible();

  await page.goto(`/branches/${id}`);
  await page.getByRole("button", { name: "Switch on" }).click();
  await expect(page.getByRole("button", { name: "Switch off" })).toBeVisible();
  const { data } = await db.from("shops").select("is_active").eq("id", id).single();
  expect(data).toEqual({ is_active: true });
});

test("a showroom with something left in it can't be switched off, and the page says why", async ({ page, browser, isMobile }) => {
  test.skip(isMobile, "Run once, on the laptop.");
  const showroom = `E2E Stocked ${run}`;
  const must = <T>({ data, error }: { data: T; error: { message: string } | null }): NonNullable<T> => {
    if (error) throw new Error(error.message);
    return data!;
  };
  try {
    await logInAsAdmin(page);
    await page.goto("/branches/new");
    await page.getByRole("radio", { name: /Own showroom/ }).check({ force: true });
    await box(page, "Name").fill(showroom);
    await page.getByRole("button", { name: "Add Branch" }).click();
    await expect(page.getByRole("heading", { name: showroom })).toBeVisible();
    // Both buttons at the top must fit a small phone, in Nepali too (longer words).
    const desktop = page.viewportSize()!;
    await page.setViewportSize({ width: 360, height: 780 });
    await page.getByRole("link", { name: "Send stock" }).evaluate((e) => { e.lastChild!.textContent = "स्टक पठाउनुहोस्"; });
    await page.getByRole("link", { name: "Open counter" }).evaluate((e) => { e.lastChild!.textContent = "काउन्टर खोल्नुहोस्"; });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await page.setViewportSize(desktop);
    await page.reload();
    const shopRow = must(await db.from("shops").select("id, location_id").eq("name", showroom).single<{ id: string; location_id: string }>());
    const here = { location_id: shopRow.location_id };
    const card = (name: string) => page.getByRole("main").getByRole("link", { name: new RegExp(`^${name}`) });
    // Never sent here isn't "out of stock" here.
    await expect(card("Out of Stock")).toContainText("Out of Stock0");

    const category = must(await db.rpc("pick_or_add_category", { p_name: "E2E Branch Shelf" })) as { id: string };
    const product = must(await db.from("products").insert({ name: `E2E Branch Soap ${run}`, category_id: category.id }).select("id").single<{ id: string }>());
    const size = must(await db.from("product_variants").insert({ product_id: product.id, size: "100g", unit: "piece", low_stock_at: 10 }).select("id").single<{ id: string }>());
    const line = { ...here, variant_id: size.id };
    must(await db.from("stock_movements").insert({ ...line, qty: 7, kind: "in" }).select("id"));
    const writeOff = must(await db.from("write_offs").insert({ ...line, qty: 1, reason: "damaged", photo_path: "e2e/none.webp" }).select("id").single<{ id: string }>());
    const count = must(await db.from("stock_counts").insert({ ...here, category_id: category.id }).select("id").single<{ id: string }>());
    const now = () => new Date().toISOString();

    await page.reload();
    await expect(card("Low Stock")).toContainText("Low Stock1");
    await expect(page.getByRole("main").getByText("Pieces7")).toBeVisible();
    await expect(page.getByRole("link", { name: "Open counter" })).toHaveAttribute("href", `/pos?place=${here.location_id}`);

    const refused = async (why: string, fix: string, href: string) => {
      await page.getByRole("button", { name: "Switch off" }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Switch off" }).click();
      await expect(alert(page)).toContainText(why);
      await expect(page.getByRole("main").getByRole("link", { name: fix })).toHaveAttribute("href", href);
    };
    await refused("A stock count here isn't finished.", "See stock counts", "/inventory/counts");
    must(await db.from("stock_counts").update({ status: "cancelled", decided_at: now() }).eq("id", count.id).select("id"));
    await refused("A write-off here is still waiting", "See write-offs", "/inventory/write-offs?show=pending");
    must(await db.from("write_offs").update({ status: "withdrawn", decided_at: now() }).eq("id", writeOff.id).select("id"));
    await refused("Stock is still here: 7 in all.", "See the stock", `/inventory/stock?place=${here.location_id}&show=in`);

    // Staff may look at a showroom, not change it.
    await setStaffSwitch("shops.manage", true);
    const staff = await logInAsStaff(browser);
    await staff.goto(`/branches/${shopRow.id}`);
    await expect(staff.getByRole("heading", { name: showroom })).toBeVisible();
    await expect(staff.getByRole("link", { name: "Edit", exact: true })).toHaveCount(0);
    await expect(staff.getByRole("button", { name: "Switch off" })).toHaveCount(0);
    await expect(staff.getByRole("button", { name: "Add a paper" })).toHaveCount(0);
    await staff.context().close();

    // "Send stock" starts the slip with this showroom filled in.
    await page.getByRole("main").getByRole("link", { name: "Send stock" }).click();
    await expect(page.getByRole("combobox", { name: "To", exact: true })).toContainText(showroom);

    must(await db.from("stock_movements").insert({ ...line, qty: -7, kind: "out", reason: "other", note: "E2E" }).select("id"));
    await page.goto(`/branches/${shopRow.id}`);
    await expect(card("Out of Stock")).toContainText("Out of Stock1");
    await page.getByRole("button", { name: "Switch off" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Switch off" }).click();
    await expect(page.getByRole("button", { name: "Switch on" })).toBeVisible();
    await expect(page.getByRole("main").getByRole("link", { name: /Send stock|Open counter/ })).toHaveCount(0);
    const place = must(await db.from("locations").select("deleted_at").eq("id", here.location_id).single<{ deleted_at: string | null }>());
    expect(place.deleted_at).not.toBeNull();
  } finally {
    await clearTestRows(db); // the other tests expect one place
  }
});

test("stock is sent to a new showroom and sold there, and the counter remembers its place", async ({ page, isMobile }) => {
  test.skip(isMobile, "Run once, on the laptop.");
  const showroom = `E2E Baneshwor ${run}`;
  const soap = `E2E Story Soap ${run}`;
  const main = page.getByRole("main");
  const shot = (name: string) => process.env.SHOTS_DIR ? page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}.png` }) : Promise.resolve();
  const must = <T>({ data, error }: { data: T; error: { message: string } | null }): NonNullable<T> => {
    if (error) throw new Error(error.message);
    return data!;
  };
  try {
    const company = must(await db.from("locations").select("id").eq("is_default", true).single<{ id: string }>());
    const category = must(await db.rpc("pick_or_add_category", { p_name: "E2E Branch Shelf" })) as { id: string };
    const product = must(await db.from("products").insert({ name: soap, category_id: category.id }).select("id").single<{ id: string }>());
    const size = must(await db.from("product_variants").insert({ product_id: product.id, size: "100g", unit: "piece", mrp_paisa: 5000, price_paisa: 5000 }).select("id").single<{ id: string }>());
    must(await db.from("stock_movements").insert({ location_id: company.id, variant_id: size.id, qty: 50, kind: "in" }).select("id"));

    await logInAsAdmin(page);
    await page.goto("/pos");
    await expect(main.getByRole("combobox", { name: "Selling place" })).toHaveCount(0); // one place: nothing to pick
    await page.goto("/branches/new");
    await page.getByRole("radio", { name: /Own showroom/ }).check({ force: true });
    await box(page, "Name").fill(showroom);
    await page.getByRole("button", { name: "Add Branch" }).click();
    await expect(page.getByRole("heading", { name: showroom })).toBeVisible();
    const branchPage = page.url();
    const shopRow = must(await db.from("shops").select("location_id").eq("name", showroom).single<{ location_id: string }>());
    const onHand = async (place: string) => {
      const lines = must(await db.from("stock_movements").select("qty").eq("variant_id", size.id).eq("location_id", place)) as { qty: number }[];
      return lines.reduce((sum, l) => sum + l.qty, 0);
    };
    const send = async (pieces: string) => {
      const item = main.getByRole("listitem", { name: "Item 1" });
      await item.getByRole("combobox", { name: "Product and size" }).click();
      await page.getByRole("option", { name: new RegExp(`^${soap}`) }).click();
      await item.getByRole("textbox", { name: "Quantity (pieces)" }).fill(pieces);
      await main.getByRole("textbox", { name: "Note", exact: true }).fill(`E2E story ${run}`);
      await main.getByRole("button", { name: "Send stock" }).click();
      await expect(page).toHaveURL(/\/inventory\/transfers\/[0-9a-f-]{36}$/, { timeout: 45_000 }); // the save redraws the page first: 14 s on a slow day
    };

    // Send 20 from Company.
    await main.getByRole("link", { name: "Send stock" }).click();
    await expect(main.getByRole("combobox", { name: "From", exact: true })).toContainText("Company");
    await expect(main.getByRole("combobox", { name: "To", exact: true })).toContainText(showroom);
    await send("20");
    expect([await onHand(company.id), await onHand(shopRow.location_id)]).toEqual([30, 20]);

    // Sell 1 at its counter, opened from the branch's page.
    await page.goto(branchPage);
    await main.getByRole("link", { name: "Open counter" }).click();
    const picker = main.getByRole("combobox", { name: "Selling place" });
    await expect(picker).toContainText(showroom);
    const tile = main.getByRole("button", { name: new RegExp(`^${soap}`) });
    await expect(tile).toContainText("20 left");
    await shot("counter-showroom-laptop");
    await tile.click();
    await main.getByRole("complementary", { name: /^Current Bill/ }).getByRole("button", { name: "Pay Now" }).click();
    await page.getByRole("dialog", { name: "Pay Rs 50" }).getByRole("button", { name: "Sell" }).click();
    await expect(main.getByText(/^Saved S\d{4,}/)).toBeVisible();
    expect([await onHand(company.id), await onHand(shopRow.location_id)]).toEqual([30, 19]);

    // This device stays on the showroom, until another place is picked.
    await page.goto("/pos");
    await expect(picker).toContainText(showroom);
    await expect(tile).toContainText("19 left");
    await picker.click();
    await shot("counter-picker-open");
    await page.getByRole("option", { name: "Company", exact: true }).click();
    await expect(page).toHaveURL(`/pos?place=${company.id}`);
    await expect(picker).toContainText("Company");
    await expect(tile).toContainText("30 left");
    await page.goto("/pos");
    await expect(picker).toContainText("Company");
    await picker.click();
    await page.getByRole("option", { name: showroom, exact: true }).click();
    await expect(tile).toContainText("19 left");

    // With something on the bill it asks first. A scanner's Enter keeps the bill.
    await tile.click();
    const bill = main.getByRole("heading", { name: "Current Bill (1)" });
    const leaving = page.getByRole("dialog", { name: "Change the place?" });
    const pickCompany = async () => {
      await picker.click();
      await page.getByRole("option", { name: "Company", exact: true }).click();
      await expect(leaving).toContainText("Changing to Company empties it.");
    };
    await pickCompany();
    await shot("counter-leave-bill");
    await page.keyboard.press("Enter");
    await expect(leaving).toBeHidden();
    await expect(bill).toBeVisible();
    await expect(picker).toContainText(showroom);
    await pickCompany();
    await leaving.getByRole("button", { name: "Empty and change" }).click();
    await expect(picker).toContainText("Company");
    await expect(main.getByRole("heading", { name: "Current Bill (0)" })).toBeVisible();
    await picker.click(); // an empty bill: no question
    await page.getByRole("option", { name: showroom, exact: true }).click();
    await expect(tile).toContainText("19 left");

    // The top row fits a small phone.
    const desktop = page.viewportSize()!;
    await page.setViewportSize({ width: 360, height: 780 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await shot("counter-showroom-phone");
    await page.setViewportSize(desktop);

    // It can't be switched off with 19 left; sent back, it can, and the counter opens on Company.
    const switchOff = async () => {
      await page.goto(branchPage);
      await page.getByRole("button", { name: "Switch off" }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Switch off" }).click();
    };
    await switchOff();
    await expect(alert(page)).toContainText("Stock is still here: 19 in all.");
    await page.goto(`/inventory/transfers/new?from=${shopRow.location_id}`);
    await expect(main.getByRole("combobox", { name: "To", exact: true })).toContainText("Company");
    await send("19");
    expect([await onHand(company.id), await onHand(shopRow.location_id)]).toEqual([49, 0]);
    await switchOff();
    await expect(page.getByRole("button", { name: "Switch on" })).toBeVisible();
    await page.goto("/pos");
    await expect(tile).toContainText("49 left");
    await expect(picker).toHaveCount(0);

    // Its sale still counts, and still names it, with one place left (T31).
    await page.goto("/");
    await expect(main.getByRole("region", { name: "Branch Performance" }).getByRole("row").filter({ hasText: showroom })).toContainText("Rs 50");
    await page.goto("/sales/bills");
    await expect(main.getByRole("row").filter({ hasText: soap })).toContainText(showroom);
  } finally {
    await clearTestRows(db); // the other tests expect one place
  }
});
