# T21: Full Nepali and the BS/AD setting — design

Written 2026-12-11. The developer's answers in this session are marked **(asked)**; everything else is **our call** and can be changed.

## Why

Prem Sir's business runs in Nepali and on the Bikram Sambat (BS) calendar, but some of his people think in AD. The spec's hard requirements are "Nepali + English" and "BS + AD dates". T21 makes both a per-person choice that follows the person to any phone, before handover (T22).

## Goals

1. **Each person chooses BS or AD** in the top-bar menu, next to the English/नेपाली switch, and the choice is **saved on their profile** along with their language, so it follows them to any phone. **BS by default.** (asked)
2. **For an AD person, every date on screen reads in AD**, and so do the **months**: their "This month" is the AD month (1–31 December), the month chart is the AD month's days, and the "All" chart groups by AD month. **The fiscal year stays Shrawan–Asar for everyone.** (asked)
3. **Bill date, payment date and the change-log From/To get a BS date picker for BS people**: three dropdowns, Year | Month | Day, with the AD date written under it. **Expiry boxes stay AD for everyone**, because that's what's printed on the packet, with the other calendar written under it. AD people keep the phone's normal calendar everywhere. (asked)
4. **Every screen reads correctly in नेपाली**: no English left on screens, apart from codes, "MRP", and **names people type or can rename** (products, brands, categories, suppliers, places, roles, including the starting roles "Manager"… and the place "Showroom"). **Our call (from the review):** those are Prem Sir's data, shown as written; he can rename them in Nepali. No Nepali-name columns.
5. **A screen list for checking the Nepali** (`docs/nepali-check.md`): every screen and how to reach it. The developer, or someone who reads Nepali, clicks through in नेपाली before T22 and reports fixes. (asked)

## Non-goals

- **Nepali digits.** English 0–9 in both languages (DESIGN-SYSTEM section 6; it's on Prem Sir's question list).
- A calendar-grid date picker (the developer picked dropdowns).
- Changing what the database stores: dates stay AD (`date`, `timestamptz`). Only what is shown and typed changes.
- Changing "This week" (Sunday to Saturday in both) or "Today".

## Anti-goals (a failure even if it works)

- **A date shows in the wrong calendar** for the person's choice, or **a filter covers the wrong days** (an AD person's "This month" must be 1 Dec – today; a BS person's must be 1 Mangsir – today).
- **The number for "This month" disagrees with its own list**: the card, the chart, the "compared with last month" figure and the bills list it opens must all use the same month.
- **A BS picker that saves the wrong AD day**, or lets someone pick 32 Mangsir.
- Slowing pages down: the choice must come from the profile **already read on every request**, not a new database call.

## Constraints

- Next.js 16.5: read `node_modules/next/dist/docs/` before writing code (AGENTS.md).
- **The T9 table pattern applies to the profile change**: new columns, a column grant so a person can change **only their own** two choices, and the change is logged by the existing `audit_row` trigger on `profiles` (check that it is there). Migrations are pushed only with the developer's OK.
- Copy the client's layouts; the BS/AD switch sits **inside the existing language menu**, not as a new button.
- Every label in both `en.json` and `ne.json` (the i18n test checks keys and blanks match).

## Approaches considered

**How the choice reaches every date** (our call):
- **A. One "date style" value passed like `lang` (picked).** A small type, `Dates = { lang, cal }`, made once per page from the profile, passed wherever `lang` is passed today. Every date helper takes it. Plain, testable, one pattern for server and browser parts. Cost: many small edits (about 45 files), all mechanical.
- B. A React context for the browser parts. Fewer prop edits, but server components can't read a context, so pages would use one way and components another. Rejected.
- C. Keep the cookie as the store and copy it from the profile at login. No migration, but a change on one phone wouldn't reach another until the next login. Rejected; the developer asked for the profile.

**The BS picker's look** (asked): **three dropdowns** (picked) over a calendar pop-up (about twice the work, fiddlier on small phones).

## The design

### Saving the choice
- Migration: `profiles.lang text not null default 'en' check (lang in ('en','ne'))` and `profiles.calendar text not null default 'bs' check (calendar in ('bs','ad'))`. **No new column grant or policy** (our call, from the review): Postgres can't limit a row policy to some columns, and `authenticated` can already update `is_active` and others, so a "your own row" policy would let staff switch themselves on. Instead a small **`security definer` function `set_my_display(lang, calendar)`** updates only the caller's own row and only these two columns (active logins only, values checked). Nobody, Super Admin included, sets another person's choice. Logged by the existing `profiles_audit` trigger (checked: it exists), and named in `records.fields` in both languages.
- **Our call:** everyone starts at English + BS (today's defaults). Someone who had picked नेपाली in the old cookie picks it once more; there are only a few logins so far.
- `PROFILE_COLUMNS` / `CurrentUser` gain `lang` and `calendar`. `getLang()` returns the profile's language for a logged-in person and the cookie's for pages without a login (login page, choose-password page, public price list keeps `?lang=`). A new `getDates()` returns `{ lang, cal }` the same way (BS when there's no login).
- The switch: the language menu gets a second group, **"Dates: BS | AD"**, under the two languages, same look (check mark on the chosen one). A server action saves the profile and also writes the `lang` cookie, so the login page remembers the last language.

### Showing dates
- **One home for date text**, in `src/lib/nepali-date.ts` (or a new `src/lib/dates.ts` beside it), all tested:
  - `formatDay(ad, dates)`: "25 Mangsir 2083" or "11 Dec 2026" (Nepali month names in नेपाली for both calendars, as `formatAd` already has).
  - `formatWhen(iso, dates)`: the same plus ", 14:30" in Nepal time.
  - `formatExpiry(ad, dates)`: the person's calendar first, the other in brackets: "21 Mangsir 2083 (7 Dec 2026)" or "7 Dec 2026 (21 Mangsir 2083)".
  - `monthLabel(ad, dates)`: "Mangsir 2083" or "Dec 2026" (supplier cards' "this month").
  - **Our call on the hints under date boxes:** the "In BS: {date}" hint stays under **expiry** boxes **for BS people only** (an AD person typing an AD date doesn't need it). Bill and payment boxes become pickers for BS people, which show the AD date under them instead; for AD people they're plain AD boxes with no hint.
- Every caller listed by `grep formatWhen|formatExpiry|formatBs|formatAd` (about 40 files) switches to these and receives `dates` instead of (or beside) `lang`.
- **Printed and public things stay as they are** (our call): the **receipt** keeps its BS date and fiscal year (a Nepali bill; customers get the same receipt whoever sells), **barcode labels** keep "Exp" in BS, and the **public price list** keeps "BS (AD)". So the same item never prints two ways.

### Months for AD people
- `periodStart(period, todayAd, cal)`: "month" starts on the 1st of the BS month or the AD month; "year" is always the fiscal year (Shrawan 1).
- `previousRange(..., cal)`: last month in the same calendar.
- `trendPoints(..., cal, names)`: "month" = the days of the BS or AD month; "year" = 12 BS months Shrawan first (both); "all" = BS months or AD months (AD month short names added to messages), fiscal years when past two years (both).
- `bsMonthRange()` in `purchase-rules` becomes a month range in the person's calendar. It feeds the "this month" cards on **Suppliers/Purchase, Write-offs and Stock counts**: all follow the person (from the review).
- Pages that pass these the period (Dashboard, Sales dashboard, Bills, Suppliers, Write-offs, Stock counts) pass `cal` and must pass the **same** `cal` to the page their card opens (the link carries `period`, the opened page reads the same person's `cal`, so they match).
- The "This year" label stays "This year" but means the fiscal year in both (as now). **Our call:** rename the label to "This fiscal year" / "यो आर्थिक वर्ष" only if it fits the chip; otherwise leave it.

### The BS date picker
- A browser component `BsDateInput` (in `src/components/`): three `<select>`s, Year (2075 to next year), Month (Baisakh…Chaitra in the chosen language), Day (1 to that month's length, re-clamped when month or year changes). It holds and sends an **AD** `YYYY-MM-DD` in a hidden input with the same `name` (or calls `onChange` with the AD string for controlled forms), so server actions don't change. Under it: "= 11 Dec 2026". Same height and look as other boxes (16px text, themed like the existing selects). `min`/`max` (e.g. bill date not in the future) respected by limiting the year list and clamping.
- A small wrapper `DateInput` picks `BsDateInput` for BS people and today's `<input type="date">` for AD people. Used for **bill date** (purchase), **payment date** (supplier payment panel), **change-log From/To** (records filter, a GET form: the hidden input keeps `from`/`to` as AD so links stay the same).
- Expiry boxes (stock, batches card, purchase rows) unchanged: AD native input, BS hint for BS people.

### Nepali gaps
- `sales.receipt.copyMark` "COPY" → "प्रतिलिपि". "MRP" stays (used on packets in Nepal).
- Browser-tab titles of the login and choose-password pages follow the cookie language (`generateMetadata`).
- Error text that can reach a person (`requireSuperAdmin`'s, the price-list link action's) goes through messages; developer-only errors (missing env, health check, "Nothing to encode") stay English.
- A test that fails on new English-only Nepali labels (allow-list: blanks-only labels, "MRP"), and the T7 note "BS date picker comes with T21" ticked.

### Checking it
- Unit tests first for every date helper in both calendars, `periodStart` / `previousRange` / `trendPoints` with `ad`, and the picker's day-clamping and AD conversion (the picker's maths as a plain function).
- PGlite checks for the migration: a person can change their own `lang`/`calendar`, not someone else's, not other columns; bad values refused; the change is logged.
- e2e: switch to AD in the menu → a stock line, the Sales "This month" chart and a bill date read AD; switch back to BS → the bill date box is three dropdowns and saves the right AD day; switch to नेपाली → spot-check screens for English. Laptop and phone screenshots for the developer.
- `docs/nepali-check.md`: every screen, how to reach it, a tick box per screen.

## Left to the builder
- Exact file split (`dates.ts` vs `nepali-date.ts`), names of helpers and props.
- Whether `Dates` replaces `lang` props entirely in a component or sits beside them.
- The order of the 40 caller edits (one area per step is fine).
