import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { clearTestRows } from "./test-rows";

// T28 checks: the Branches list and form.
//   - Prem Sir adds an external shop, on a laptop and a phone: without a phone
//     number it is refused and nothing typed is lost. No stock place is made.
//   - A shop can be changed, with a photo; a used name is refused.
//   - "Use my location" fills the map box; refused, it says so. A tap on the
//     map fills it too, and typed numbers move the pin.
//   - Prem Sir adds an own showroom, which does get a place.
//   - Staff with "Add and edit shops" add external shops only; without it they
//     have no Branches line and the page says so.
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
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await box(page, "Phone").fill("9841000000");
  await page.getByRole("button", { name: "Add Branch" }).click();
  await expect(page).toHaveURL("/branches");

  await page.getByRole("main").getByRole("link", { name: /External Shops/ }).click();
  await expect(page).toHaveURL("/branches?show=external");
  await page.getByRole("main").getByRole("searchbox").fill(shop);
  await expect(page.getByRole("link", { name: isMobile ? `Open ${shop}` : shop, exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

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
  // A photo made by the page itself, so no file is kept in the repo.
  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 40;
    canvas.getContext("2d")!.fillRect(0, 0, 40, 40);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await page.getByLabel("Add a photo").setInputFiles({ name: "shop.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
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
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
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
    await expect(page).toHaveURL("/branches");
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
