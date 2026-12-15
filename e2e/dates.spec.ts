import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type BrowserContextOptions, type Locator, type Page } from "@playwright/test";
import { daysBetween, formatAd, todayInNepal } from "../src/lib/expiry";
import { adToBs, bsToAd, MONTH_NAMES, type CalendarDate } from "../src/lib/nepali-date";

// T21 checks: English/नेपाली and BS/AD, picked in the top-bar menu.
//   - AD: stock times read "11 Dec 2026, 14:30"; BS: "25 Mangsir 2083, 14:30".
//   - AD: the month chart has one point per day of the AD month, and the
//     Dashboard "This month" card opens the Sales Dashboard and the Bills list
//     with the same total and bill count (Review Focus 5).
//   - BS: the bill date is three dropdowns; a pick shows the right AD day.
//   - A change on one device shows on another's next page (Review Focus 3).
//   - नेपाली: no English words left on Dashboard, Stock and Sales.
//   - On a phone: the menu switch works and the picker fits.
// One login per device, shared by the tests; nothing is saved. The person is
// put back to English + BS through the menu at the end.

const email = process.env.E2E_ADMIN_EMAIL ?? "";
const password = process.env.E2E_ADMIN_PASSWORD ?? "";

test.describe.configure({ mode: "serial" });

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

// No \b: the text of a table row runs together ("By10 Dec 2026, 19:04glass…").
const AD_WHEN = /\d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4}, \d\d:\d\d/;
const BS_WHEN = new RegExp(`\\d{1,2} (${MONTH_NAMES.en.join("|")}) \\d{4}, \\d\\d:\\d\\d`);

let page: Page;
let options: BrowserContextOptions;
let suppliersWereOn = true;

async function logIn(on: Page) {
  await on.goto("/login");
  await on.getByLabel("Email", { exact: true }).fill(email);
  await on.getByLabel("Password", { exact: true }).fill(password);
  await on.getByRole("button", { name: "Login", exact: true }).click();
  await expect(on).toHaveURL("/");
}

async function newPage(browser: Browser): Promise<Page> {
  return (await browser.newContext(options)).newPage();
}

/** Picks a language or a calendar in the top-bar menu (the phone's own button below md). */
async function choose(on: Page, field: "lang" | "cal", value: string) {
  const id = (on.viewportSize()?.width ?? 1280) < 768 ? "language-phone" : "language";
  const choice = on.locator(`#${id} button[name='${field}'][value='${value}']`);
  if ((await choice.getAttribute("aria-pressed")) === "true") return;
  await on.locator(`header button[popovertarget='${id}']`).click();
  await expect(on.locator(`#${id}`)).toBeVisible();
  await choice.click();
  await expect(choice).toHaveAttribute("aria-pressed", "true");
  await expect(on.locator(`#${id}`)).toBeHidden();
}

/** A number card's value, found by its label. */
const cardValue = (main: Locator, label: string) =>
  main.locator("span", { hasText: new RegExp(`^${label}$`) }).first().locator("xpath=following-sibling::span[1]");

/** Chooses one option of a themed dropdown. */
async function pick(on: Page, box: Locator, option: string) {
  await box.click();
  await on.getByRole("option", { name: option, exact: true }).click();
}

test.beforeAll(async ({ browser }, testInfo) => {
  if (!email || !password) throw new Error("Set E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD in .env.development.local (see .env.example).");
  const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, baseURL } = testInfo.project.use;
  options = { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, baseURL };
  // The bill date needs Purchase switched on.
  const { data } = await db.from("company_settings").select("suppliers_on").single<{ suppliers_on: boolean }>();
  suppliersWereOn = Boolean(data?.suppliers_on);
  if (!suppliersWereOn) await db.from("company_settings").update({ suppliers_on: true }).eq("id", true);

  page = await newPage(browser);
  await logIn(page);
  await choose(page, "lang", "en");
  await choose(page, "cal", "bs");
});

test.afterAll(async () => {
  // Never leave the live database changed: whatever happens, Purchase goes back,
  // and the login goes back to English + BS (through the menu, else directly).
  try {
    if (page) {
      try {
        await page.goto("/inventory/stock");
        await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
        await choose(page, "lang", "en");
        await choose(page, "cal", "bs");
      } catch {
        await db.from("profiles").update({ lang: "en", calendar: "bs" }).eq("email", email.toLowerCase());
      }
    }
  } finally {
    try {
      if (!suppliersWereOn) await db.from("company_settings").update({ suppliers_on: false }).eq("id", true);
    } finally {
      await page?.context().close();
    }
  }
});

test.describe("laptop", () => {
  test.skip(({ isMobile }) => isMobile, "Run once, on the laptop.");

  test("stock times follow the calendar picked in the menu", async () => {
    await page.goto("/inventory/stock");
    const main = page.getByRole("main");
    await choose(page, "cal", "ad");
    await expect(main).toContainText(AD_WHEN);
    await expect(main).not.toContainText(BS_WHEN);

    await choose(page, "cal", "bs");
    await expect(main).toContainText(BS_WHEN);
    await expect(main).not.toContainText(AD_WHEN);
  });

  test("AD: the month chart is the AD month; the This month card opens the same bills", async () => {
    await page.goto("/inventory/stock");
    await choose(page, "cal", "ad");
    const main = page.getByRole("main");
    const today = todayInNepal(new Date());
    const days = new Date(Date.UTC(today.year, today.month, 0)).getUTCDate();

    // One point per day of the AD month, drawn up to today.
    await page.goto("/sales?period=month");
    const chart = main.locator("svg[role='img']").first();
    await expect(chart).toBeVisible();
    const axis = chart.locator("text[y='228']");
    await expect(axis.first()).toHaveText("1");
    await expect(axis.last()).toHaveText(String(days));
    const drawn = (await chart.locator("title").textContent())!.split("; ");
    expect(drawn).toHaveLength(today.day);
    expect(drawn[0]).toMatch(/^1: /);

    // Dashboard "This month" → Sales Dashboard → Bills list: the same total and count.
    await page.goto("/?period=month");
    const homeTotal = (await cardValue(main, "Total Sales").textContent())!;
    await main.getByRole("link", { name: /^Total Sales/ }).click();
    await expect(page).toHaveURL(/\/sales$/);
    await expect(cardValue(main, "Total Sales")).toHaveText(homeTotal);

    await main.getByRole("link", { name: "Bills", exact: true }).click();
    await expect(page).toHaveURL(/\/sales\/bills\?period=month$/);
    await expect(cardValue(main, "Total sales")).toHaveText(homeTotal);
    // T38: for Prem Sir neither the Dashboard nor Sales shows a bill count any more; the total ties the month.
    await expect(cardValue(main, "Bills")).toHaveText(/^\d[\d,]*$/);
  });

  test("BS: the bill date is three dropdowns, and a pick shows its AD day", async () => {
    await page.goto("/inventory/stock");
    await choose(page, "cal", "bs");
    await page.goto("/purchase/new");
    const main = page.getByRole("main");
    const year = main.getByRole("combobox", { name: /Year/ });
    const month = main.getByRole("combobox", { name: "Month" });
    const day = main.getByRole("combobox", { name: "Day" });
    await expect(year).toBeVisible();
    await expect(month).toBeVisible();
    await expect(day).toBeVisible();

    // 40 days ago: a different BS month, never after today.
    const today = todayInNepal(new Date());
    const ago = new Date(Date.UTC(today.year, today.month - 1, today.day - 40));
    const target: CalendarDate = adToBs({ year: ago.getUTCFullYear(), month: ago.getUTCMonth() + 1, day: ago.getUTCDate() });
    await pick(page, year, String(target.year));
    await pick(page, month, MONTH_NAMES.en[target.month - 1]);
    await pick(page, day, String(target.day));

    const ad = bsToAd(target);
    expect(daysBetween(ad, today)).toBe(40);
    await expect(main.getByText(/^= \d/)).toHaveText(`= ${formatAd(ad, "en")}`);
    await expect(month).toHaveText(MONTH_NAMES.en[target.month - 1]);
  });

  test("a change on one device shows on the other's next page", async ({ browser }) => {
    await page.goto("/inventory/stock");
    await choose(page, "cal", "bs");
    const other = await newPage(browser);
    try {
      await logIn(other);
      await other.goto("/inventory/stock");
      await expect(other.getByRole("main")).toContainText(BS_WHEN);

      await choose(page, "cal", "ad");
      await expect(page.getByRole("main")).toContainText(AD_WHEN);

      // The other device still has the BS cookie; its next page turns AD.
      await other.goto("/inventory/stock");
      await expect(other.getByRole("main")).toContainText(AD_WHEN);
      await expect(other.locator("header button[popovertarget='language']")).toBeVisible();
      await expect(other.locator("#language button[name='cal'][value='ad']")).toHaveAttribute("aria-pressed", "true");
    } finally {
      await other.context().close();
      await choose(page, "cal", "bs");
    }
  });

  test("नेपाली: Dashboard, Stock and Sales have no English words left", async () => {
    await page.goto("/inventory/stock");
    await choose(page, "lang", "ne");
    const main = page.getByRole("main");
    try {
      for (const path of ["/", "/inventory/stock", "/sales"]) {
        await page.goto(path);
        await expect(main.getByRole("heading", { level: 1 })).toHaveText(/\p{Script=Devanagari}/u);
        // Product names are shown as typed: other tests leave "E2E Stock Soap…" rows behind.
        const words = (await main.innerText()).match(/(?<!E2E )\b(Stock|Sales|Today|Save|Cancel)\b/g);
        expect(words, path).toBeNull();
      }
    } finally {
      await choose(page, "lang", "en");
    }
  });
});

test.describe("phone", () => {
  test.skip(({ isMobile }) => !isMobile, "Run on the phone.");

  test("the menu switch works and the picker fits", async () => {
    await page.goto("/inventory/stock");
    const main = page.getByRole("main");
    await choose(page, "cal", "ad");
    await expect(main).toContainText(AD_WHEN);
    await choose(page, "cal", "bs");
    await expect(main).toContainText(BS_WHEN);

    await page.goto("/purchase/new");
    const width = page.viewportSize()!.width;
    const boxes = [main.getByRole("combobox", { name: /Year/ }), main.getByRole("combobox", { name: "Month" }), main.getByRole("combobox", { name: "Day" })];
    for (const box of boxes) {
      await expect(box).toBeVisible();
      const { x, width: w, height } = (await box.boundingBox())!;
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x + w).toBeLessThanOrEqual(width);
      expect(height).toBeGreaterThanOrEqual(44);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);

    // A pick on the phone: the 1st of this BS month.
    const todayBs = adToBs(todayInNepal(new Date()));
    await pick(page, boxes[2], "1");
    await expect(main.getByText(/^= \d/)).toHaveText(`= ${formatAd(bsToAd({ ...todayBs, day: 1 }), "en")}`);
  });
});
