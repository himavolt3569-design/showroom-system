# T21 Full Nepali and the BS/AD setting — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each person picks English/नेपाली and BS/AD in the top-bar menu, saved on their profile; every screen date, "This month" and chart month follows that choice; BS people type bill, payment and change-log dates in a BS picker; no English left on screens in नेपाली.

**Architecture:** Two profile columns written only through `set_my_display()`. The app keeps reading the choice from **cookies** (`lang`, `cal`), which are a fast copy of the profile: written on every switch and at password login, and repaired by a small browser part in the shell when the profile (streamed in, already read every request) disagrees. One type `Dates = { lang, cal }` goes wherever `lang` goes today, and all date text, month ranges and chart months come from `src/lib/dates.ts`.

**Tech Stack:** Next.js 16.5 App Router with `cacheComponents` (read `node_modules/next/dist/docs/` on cookies in Server Actions and `router.refresh()` first), Supabase Postgres, vitest, the PGlite harness (`supabase/checks/pglite-run.mjs`, how to run is at its top), Playwright.

**Spec:** [docs/superpowers/specs/2026-12-11-nepali-and-dates-design.md](../specs/2026-12-11-nepali-and-dates-design.md)

**One change from the spec (builder's call, for the "don't slow pages" anti-goal):** the spec says `getLang()` reads the profile for a logged-in person. The shell deliberately renders before the profile arrives (`app-shell.tsx`: the user is streamed, not awaited), so reading the profile there would make every page wait on Supabase. Cookies stay the fast path; the profile stays the record; the shell repairs a stale cookie (Task 4).

## Global Constraints

- Values: `lang` ∈ `en | ne` (default `en`), `calendar` ∈ `bs | ad` (default `bs`). Cookie names `lang` (existing `LANG_COOKIE`) and `cal`; one year, `path=/`, `sameSite=lax`.
- Dates are stored as AD (`date`, `timestamptz`); only showing and typing change. Nepal time is UTC+5:45 (`nepalDate()`).
- English digits 0–9 in both languages. Nepali month names in नेपाली for both calendars (`MONTH_NAMES.ne`, `AD_MONTHS.ne`).
- AD people: "This month" = 1st of the AD month; month chart = the AD month's days; "All" chart = AD months (fiscal years past 24 months). **"This year" is the fiscal year (Shrawan 1) for everyone.** "Today" and "This week" (Sunday first) unchanged.
- **Printed and public things stay BS whoever is looking:** receipt, barcode labels, public price list (pass `{ lang, cal: "bs" }` or keep `formatBs`).
- Expiry date boxes stay native AD for everyone; the "In BS" hint under them shows **only for BS people**.
- Names people type or can rename (products, categories, places, roles, suppliers) are shown as stored.
- Every new label in both `src/messages/en.json` and `ne.json` with the same `{blanks}`.
- Developer rules: **no commit, push or migration push without the developer's OK in chat.** Migration: PGlite checks pass → `pnpm supabase db push --dry-run` → ask → push. Never leave `pnpm dev` running. One commit at the end after the developer clicks through.

## Review Focus

1. **Month edges in both calendars:** today is the 1st or last day of a BS month that falls mid-AD-month (and the reverse), and Chaitra → Baisakh / Dec → Jan year turns. "This month", "last month" for the comparison, and the month chart's length must agree. Test: Task 3 cases on 2026-12-16 (1 Poush 2083), 2026-12-31, 2027-01-01, 2027-04-14 (1 Baisakh 2084).
2. **The BS picker on day 31/32 then a shorter month or year:** switching from 32 Asar to Shrawan must clamp, never save a non-existent date or the wrong AD day. Test: Task 2 `clampBs` + Task 6 e2e picks a date and checks the saved AD day.
3. **A stale cookie on a second phone:** changed to AD on the laptop, the phone (still logged in) must turn AD on its next page without logging out. Test: Task 4 unit test of `needsSync()` + Task 7 e2e with two browser contexts.
4. **A switched-off person or a forged value** calling `set_my_display`: refused; another person's row and other columns never change. Test: Task 1 PGlite.
5. **The card → list link** for an AD person: the Dashboard "This month" sales card opens the Bills list with the same days and total. Test: Task 7 e2e compares the card's bill count with the list's.

---

### Task 1: Profile columns and `set_my_display()` (SQL first)

**Files:**
- Create: `supabase/migrations/<date -u +%Y%m%d%H%M%S>_display.sql`
- Modify: `supabase/checks/pglite-run.mjs` (new section `// ---- T21 display: lang, calendar, set_my_display()` after T20; update the header comment's task list)
- Modify: `src/messages/en.json`, `ne.json`: `records.fields.lang` "Language" / "भाषा", `records.fields.calendar` "Dates" / "मिति"

**Interfaces:**
- Produces (SQL): `profiles.lang text not null default 'en' check (lang in ('en','ne'))`, `profiles.calendar text not null default 'bs' check (calendar in ('bs','ad'))`. **No new grants or policies on `profiles`.** `public.set_my_display(p_lang text default null, p_calendar text default null) returns void`, `security definer`, `set search_path = ''`: updates `lang = coalesce(p_lang, lang), calendar = coalesce(p_calendar, calendar)` where `id = auth.uid() and is_active`; raises `'Not logged in'` when no row matched. `revoke execute … from public`, `grant execute … to authenticated`. The existing `profiles_audit` trigger logs it.

- [ ] **Step 1: Write the PGlite checks** (harness style, one transaction each, rolled back):
  - new profile has `lang = 'en'`, `calendar = 'bs'`.
  - staff calls `set_my_display('ne', null)` → own `lang = 'ne'`, `calendar` unchanged; `set_my_display(null, 'ad')` → `calendar = 'ad'`.
  - `set_my_display('hi', null)` and `(null, 'xx')` raise (check constraint).
  - a switched-off staff (`is_active = false`) raises; anon raises (no execute grant).
  - staff calling it never changes another profile's row (compare the Super Admin's row before/after).
  - staff still cannot `update profiles set is_active = false where id = <own id>` or `set lang = 'ne'` directly (0 rows or permission error, as today).
  - an `audit_log` row for `profiles` names the person and has old/new `calendar`.
- [ ] **Step 2: Run the harness; the new checks fail** (function missing). Run as its header says. Expected: the T21 checks FAIL, 744 earlier ones pass.
- [ ] **Step 3: Write the migration.**
- [ ] **Step 4: Run the harness.** Expected: all pass (744 + new).
- [ ] **Step 5: `pnpm supabase db push --dry-run`**, show the developer, **ask before pushing**. Push only on their OK.

### Task 2: Date text and BS picker maths (`src/lib/dates.ts`)

**Files:**
- Create: `src/lib/dates.ts`, `src/lib/dates.test.ts`
- Modify: `src/lib/nepali-date.ts` (export `bsMonthLength(year, month): number`, `BS_FIRST_YEAR`, `BS_LAST_YEAR`; move `formatWhen` out to `dates.ts`, keep `formatBs`), `src/lib/expiry.ts` (`formatExpiry` takes `Dates`; `formatAd` stays), `src/lib/expiry.test.ts`, `src/lib/nepali-date.test.ts`

**Interfaces:**
- Produces:
  - `type Cal = "bs" | "ad"`; `const CALS: readonly Cal[]`; `isCal(v: unknown): v is Cal`; `const DEFAULT_CAL: Cal = "bs"`; `const CAL_COOKIE = "cal"`.
  - `type Dates = { lang: Lang; cal: Cal }`.
  - `formatDay(ad: CalendarDate, d: Dates): string` — "25 Mangsir 2083" / "11 Dec 2026" / "25 मंसिर 2083" / "11 डिसेम्बर 2026".
  - `formatWhen(iso: string, d: Dates): string` — `formatDay(nepal day) + ", HH:MM"` Nepal time.
  - `formatExpiry(ad, d)` (in `expiry.ts`) — BS: "21 Mangsir 2083 (7 Dec 2026)"; AD: "7 Dec 2026 (21 Mangsir 2083)".
  - `monthLabel(ad: CalendarDate, d: Dates): string` — "Mangsir 2083" / "Dec 2026".
  - `monthStart(ad: CalendarDate, cal: Cal): CalendarDate` (AD date of the 1st of the month `ad` is in), `addMonths(firstAd: CalendarDate, n: number, cal: Cal): CalendarDate` (AD date of the 1st, n months later/earlier).
  - Picker maths: `bsYears(minAd: CalendarDate | null, maxAd: CalendarDate | null): number[]` (from `max(2075, min's BS year)` to `min(BS_LAST_YEAR, max's BS year ?? today's BS year + 1)`), `clampBs(bs: CalendarDate, minAd?, maxAd?): CalendarDate` (day ≤ `bsMonthLength`, then within min/max).

- [ ] **Step 1: Write failing tests** in `dates.test.ts`:
  - `formatDay({2026,12,11}, {en,bs})` = "25 Mangsir 2083"; `{en,ad}` = "11 Dec 2026"; `{ne,ad}` = "11 डिसेम्बर 2026"; `{ne,bs}` = "25 मंसिर 2083". (Check 2026-12-11 = 25 Mangsir 2083 with the converter, not by hand; fix the expected value if the converter says otherwise.)
  - `formatWhen("2026-12-11T08:45:00Z", {en,ad})` = "11 Dec 2026, 14:30".
  - `monthStart({2026,12,11},"bs")` = AD of 1 Mangsir 2083; `monthStart(…,"ad")` = {2026,12,1}.
  - `addMonths({2026,12,1}, 1, "ad")` = {2027,1,1}; `addMonths(<1 Chaitra 2083>, 1, "bs")` = AD of 1 Baisakh 2084; `addMonths(…, -1, …)` across a year.
  - `clampBs({2083,4,32})` → day 31 or the month's length; with `maxAd` = today → never after today.
  - `bsYears(null, today)` ends at today's BS year; starts at 2075.
  - `formatExpiry` both orders (update `expiry.test.ts`).
- [ ] **Step 2: `pnpm test src/lib/dates.test.ts src/lib/expiry.test.ts`** — FAIL (module missing).
- [ ] **Step 3: Implement.** Moving `formatWhen` and changing `formatExpiry` breaks callers on purpose; Task 5 fixes them. Until then, leave the old `formatWhen(iso, lang)` exported from `nepali-date.ts` as a deprecated shim so the build stays green, and delete it in Task 5.
- [ ] **Step 4: Tests pass.** `pnpm test` (whole suite) green.

### Task 3: Periods, comparisons and chart months in the person's calendar

**Files:**
- Modify: `src/lib/receipt-rules.ts` (`periodStart`), `src/lib/dashboard-rules.ts` (`previousRange`, `trendPoints`, `TrendNames`), `src/lib/purchase-rules.ts` (`bsMonthRange` → `monthRange`), their tests; `src/messages/*.json` (`sales.monthsShortAd`: "Jan"… / "जनवरी"…)
- Callers (same task, so tsc stays green): `src/app/(app)/page.tsx`, `src/app/(app)/sales/page.tsx`, `src/app/(app)/sales/bills/page.tsx`, `src/app/(app)/inventory/write-offs/page.tsx`, `src/app/(app)/inventory/counts/page.tsx`, `src/lib/purchases.ts`, `e2e/dashboard.spec.ts` / `e2e/sales-dashboard.spec.ts` (they import `periodStart`: pass `"bs"`). Pages get `cal` from `getDates()` (Task 4); until Task 4 lands, pass `DEFAULT_CAL`.

**Interfaces:**
- Consumes: `monthStart`, `addMonths`, `Cal` (Task 2).
- Produces: `periodStart(period: Period, todayAd: string, cal: Cal): string | null`; `previousRange(period, todayAd, nowIso, cal)`; `trendPoints(period, rows, todayAd, nowIso, cal, names: TrendNames)` with `TrendNames = { weekdays; months /* BS, Baisakh first */; adMonths /* Jan first */ }`; `monthRange(todayAd: string, cal: Cal): { from: string; to: string }` (same shape as `bsMonthRange`). "year" uses the fiscal year whatever `cal` is.

- [ ] **Step 1: Write failing tests** (keep every existing BS test, add `"bs"` to its call):
  - `periodStart("month", "2026-12-11", "ad")` = "2026-12-01T00:00:00+05:45"; `"bs"` = 1 Mangsir 2083's AD day; `periodStart("year", …, "ad")` = `periodStart("year", …, "bs")`.
  - `previousRange("month", "2027-01-05", now, "ad")` from "2026-12-01…", never past "2027-01-01T00:00+05:45".
  - `trendPoints("month", rows, "2027-02-10", now, "ad", names)` has 28 points labelled "1"…"28"; `"bs"` has the BS month's length.
  - `trendPoints("all", rows from 2026-11 to 2027-01, …, "ad", names)` labels "Nov 2026", "Dec 2026", "Jan 2027".
  - `monthRange("2026-12-31", "ad")` = { from "2026-12-01", to "2027-01-01" } (same from/to convention as `bsMonthRange` today; check its test).
  - Review Focus 1 dates: 2026-12-16, 2026-12-31, 2027-01-01, 2027-04-14 in both calendars.
- [ ] **Step 2: Run** `pnpm test src/lib/dashboard-rules.test.ts src/lib/receipt-rules.test.ts src/lib/purchase-rules.test.ts` — FAIL.
- [ ] **Step 3: Implement**, then update callers (pass `cal`; pass `{ ..., adMonths: salesText.monthsShortAd }`).
- [ ] **Step 4:** `pnpm test`, `pnpm exec tsc --noEmit` — green.

### Task 4: The switch, the cookies and keeping them in step with the profile

**Files:**
- Modify: `src/lib/auth-rules.ts` (`ProfileRow`, `PROFILE_COLUMNS`, `CurrentUser`, `userFromProfile`), `src/lib/auth-rules.test.ts`
- Modify: `src/lib/i18n-server.ts` (add `getDates(): Promise<Dates>`: cookies `lang` + `cal`, defaults `en`/`bs`), `src/lib/i18n-actions.ts` (replace `setLanguage` with `setDisplay`; add `syncDisplay`)
- Create: `src/lib/display-rules.ts` + test (`needsSync`), `src/components/shell/display-sync.tsx`
- Modify: `src/components/shell/language-switch.tsx`, `top-bar.tsx`, `phone-nav.tsx`, `app-shell.tsx`, `src/app/login/actions.ts`
- Modify: messages `shell.dates` "Dates" / "मिति", `shell.calBs` "BS (Bikram Sambat)" / "वि.सं. (बिक्रम सम्बत्)", `shell.calAd` "AD (English date)" / "ई.सं. (अंग्रेजी मिति)"

**Interfaces:**
- Consumes: `set_my_display` (Task 1); `Cal`, `isCal`, `CAL_COOKIE`, `Dates` (Task 2).
- Produces:
  - `CurrentUser` gains `lang: Lang; cal: Cal` (from `profiles.lang`, `profiles.calendar`; bad values fall back to defaults).
  - `getDates(): Promise<Dates>`; `getLang()` unchanged (cookie).
  - `setDisplay(formData: FormData): Promise<void>` (Server Action; form fields `lang` and/or `cal`): if logged in, `rpc("set_my_display", { p_lang, p_calendar })` with the user's own client (not the admin client); then sets the cookie(s). Invalid values ignored.
  - `syncDisplay(): Promise<void>`: reads the logged-in profile, writes both cookies from it.
  - `needsSync(profile: Dates, cookie: Dates): boolean`.
  - `DisplaySync({ profile: Promise<Dates>, cookie: Dates })` (browser): once the profile resolves, if `needsSync` → `await syncDisplay()` then `router.refresh()`. Renders nothing.
  - `LanguageSwitch` gets `cal: Cal` and `text: { language; dates; calBs; calAd }`; one popover, two groups (languages, then "Dates" with BS/AD), same button style and check mark; each button submits `setDisplay` with its field.
- Login: after `login_succeeded`, read the profile's `lang, calendar` and set both cookies (so the first page is right).

- [ ] **Step 1: Failing tests:** `userFromProfile` maps `lang`/`calendar` and falls back on bad values; `needsSync` true when either differs, false when both match.
- [ ] **Step 2:** `pnpm test src/lib/auth-rules.test.ts src/lib/display-rules.test.ts` — FAIL.
- [ ] **Step 3: Implement**; the shell passes `cal` from `getDates()` to the switch and streams `getCurrentUser()` → `{ lang, cal }` into `DisplaySync` (inside the existing `Suspense`, never awaited above `{children}`). Pages switch from `getLang()` to `getDates()` in Task 5.
- [ ] **Step 4:** `pnpm test`, `tsc`, `pnpm lint` green. Start `pnpm dev`, switch to AD and नेपाली in the menu, see the check marks move and the change log show "Dates: bs → ad" with your name. **Stop the dev server.**

### Task 5: Every screen date follows the person

**Files (all callers of `formatWhen`, `formatExpiry`, `formatBs`, `formatAd`, `bsMonthLabel`, `dayLabel`, `nepalTime` in `src/app/(app)` and `src/components`, about 40; list them with `grep -rln -E 'formatWhen|formatExpiry|formatBs|formatAd|bsMonthLabel|dayLabel' src`):**
- Pages: replace `const lang = await getLang()` with `const dates = await getDates()` (keep `dates.lang` for `messagesFor`) and pass `dates` to components that show dates. Components take `dates: Dates` beside or instead of `lang`.
- Rules: screen dates → `formatWhen(iso, dates)` / `formatDay(ad, dates)` / `formatExpiry(ad, dates)`; batch dates in lists ("LOR1 · 23 Dec 2026") → `formatDay(day, dates)`; supplier `bsMonthLabel` → `monthLabel`; `dayLabel` → `formatExpiry(day, dates)`; Bills `?day=` title → `formatDay`; the bell (`notifications.tsx`) and its daily summary date → `formatDay`/`formatWhen` (the shell passes `dates`); staff page's switched-off date → `formatDay`; sales dashboard's `formatWhen(...).replace(/ \d{4}, \d\d:\d\d$/, "")` → a day-month text from `formatDay` without the year (add `formatDayShort(ad, d)` to `dates.ts` with a test: "25 Mangsir" / "11 Dec").
- **Stay BS:** `src/components/receipt.tsx` (`formatWhen(createdAt, { lang, cal: "bs" })`), `label-sheet.tsx` and `label-workspace.tsx` "Exp", `price-list-rules.ts` / `price-list-view.tsx`.
- Expiry-box hints ("In BS: …" under `type="date"` expiry inputs in `stock-workspace.tsx`, `batches-card.tsx`, `bill-form.tsx` row expiry): shown only when `dates.cal === "bs"`; their AD-on-packet date text after a save uses `formatExpiry`.
- Delete the deprecated `formatWhen(iso, lang)` shim from Task 2.

- [ ] **Step 1:** Delete the shim; `pnpm exec tsc --noEmit` lists every caller to fix.
- [ ] **Step 2:** Fix callers area by area (inventory, purchase/suppliers, sales/pos, settings, shell/components), running `tsc` after each area.
- [ ] **Step 3:** `grep -rn -E 'formatBs\(' src/app src/components` shows only the receipt/labels/price list/design page. `pnpm test`, `tsc`, `pnpm lint` green.

### Task 6: The BS date picker

**Files:**
- Create: `src/components/bs-date-input.tsx`, `src/components/date-input.tsx`
- Modify: `src/app/(app)/purchase/new/bill-form.tsx` (bill date), `src/app/(app)/suppliers/[id]/payment-panel.tsx` (paid on), `src/app/(app)/settings/records/page.tsx` (From/To in the GET form)
- Modify: messages `dates.year` "Year" / "वर्ष", `dates.month` "Month" / "महिना", `dates.day` "Day" / "गते", `dates.any` "Any" / "जुनसुकै", `dates.isAd` "= {date}" (same in both)

**Interfaces:**
- Consumes: `bsYears`, `clampBs`, `bsMonthLength`, `adToBs`, `bsToAd`, `formatAd`, `Dates` (Task 2).
- Produces:
  - `BsDateInput({ id, name?, value, onChange?, min?, max?, allowEmpty?, lang, text })`: `value`/`min`/`max` are AD `"YYYY-MM-DD"` or `""`. Three `<select>`s (aria-labels Year/Month/Day; month names in `lang`), styled like the app's other selects at 16px, one row, same height as inputs. Changing any part clamps with `clampBs` and calls `onChange(adText)`; with `name`, a hidden `<input name={name} value={adText}>` carries it for plain forms. With `allowEmpty`, each select has a first "Any" option and `""` means no date. Under it, `fill(text.isAd, { date: formatAd(ad, lang) })` when a date is set.
  - `DateInput({ dates, ...sameProps })`: `dates.cal === "bs"` → `BsDateInput`; else today's `<input type="date">` with the same `id`/`name`/`value`/`min`/`max`/`onChange`.
- The records form keeps `from`/`to` as AD in the address, so existing links and `records.spec.ts` still work.

- [ ] **Step 1:** Check `clampBs`/`bsYears` tests from Task 2 cover the picker's rules (add any missing: changing the year from a 32-day month).
- [ ] **Step 2: Implement** both components and wire the three places; bill and payment keep their `max={today}`.
- [ ] **Step 3:** `pnpm test`, `tsc`, `pnpm lint` green.

### Task 7: Nepali gaps, the screen list and the end-to-end check

**Files:**
- Modify: `src/messages/ne.json` (`sales.receipt.copyMark` → "प्रतिलिपि"), `src/lib/i18n.test.ts` (new test: every Nepali label has a Devanagari letter, except labels that are only `{blanks}` and punctuation, and an allow-list `["barcodes.mrp", "scan.mrp", "priceList.colMrp", "priceList.mrpIs"]`)
- Modify: `src/app/login/page.tsx`, `src/app/account/password/page.tsx` (`generateMetadata` from the cookie language; new `login.tabTitle`, `password.tabTitle` in both files)
- Modify: `src/lib/auth.ts` (`requireSuperAdmin` error) and `src/app/(app)/reports/price-list/actions.ts` only if their message reaches the screen: check how each is shown; if it is, return a message key instead of English
- Create: `docs/nepali-check.md` (every screen: menu path, what to look at, a `- [ ]` box; include the bell, the scan card, the receipt and the BS picker)
- Create: `e2e/dates.spec.ts`
- Modify: `tasks/todo.md` (T21 box, T7 "BS date picker" note), `docs/HANDOFF.md` (fresh handoff for T22)

- [ ] **Step 1:** Write the i18n test; run `pnpm test src/lib/i18n.test.ts` — FAIL on "COPY" only (if anything else fails, translate it).
- [ ] **Step 2:** Fix the labels and tab titles; tests pass.
- [ ] **Step 3: Write `e2e/dates.spec.ts`** (log in as `E2E_ADMIN_EMAIL`, put the person back to English + BS in `afterAll` through the menu):
  - menu → Dates → AD: a stock line on `/inventory/stock` matches `/\d{1,2} (Jan|Feb|…|Dec) \d{4}, \d\d:\d\d/`; menu → BS: matches a BS month name.
  - AD: `/sales?period=month` chart has as many points as days in this AD month; the Dashboard "This month" sales card's bill count equals the Bills list it opens (Review Focus 5).
  - BS: `/purchase/new` bill date shows three selects; pick a BS date → the "= {AD}" line shows the converted AD day (check with `bsToAd` in the test).
  - Two contexts, same login: switch to AD in one; the other's next page turns AD (Review Focus 3).
  - नेपाली: Dashboard, Stock, Sales show no `/\b(Stock|Sales|Today|Save|Cancel)\b/` in `main`.
  - phone viewport: the menu switch works and the picker fits.
- [ ] **Step 4:** Run `pnpm test:e2e e2e/dates.spec.ts` (Playwright starts its own server), then re-run `records`, `purchases`, `sales-dashboard`, `dashboard`, `alerts`, `stock`, `login`. All pass. `pnpm build` with no dev server running.
- [ ] **Step 5:** Laptop and phone screenshots (AD, BS picker, नेपाली) for the developer; they click through; **ask before committing.** Then one commit, and the handoff for T22.
