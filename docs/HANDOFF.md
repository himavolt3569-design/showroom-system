# Handoff: PasalPal (Showroom System rebuild)

- **Written:** 2026-12-13, in Phase 2 part 1, **after T30, before T31**. The long version, with the session notes of T12–T21, is in git at `e30d859`.
- **State right now:**
  - **Phase 1 (T1–T25) is built and live** on https://showroomsystem.vercel.app. No Phase 1 building is left; what remains is the developer's and Prem Sir's (section 6, part A).
  - **Phase 2 (agents and shops): part 1, shops and showrooms, is being built** on the branch `phase-2-shops`. Done: T26 (drawings, approved), T27 (the database, on the **test** database only, `932474b`), T28 (the Branches list and form, `fc54656`), T29 (a page for each branch, `62b7b24`) and T30 (sending stock, and a counter with two places, `5eb20b1`). Left: T31, check everything and go live, in [todo-phase-2.md](../tasks/todo-phase-2.md). `/branches` works on this branch; the live site still says "Coming soon". The later parts still need a design and have open money questions.
  - **The real system is empty and ready for Prem Sir:** his login (Super Admin) is the only one, and there are no products, sales or stock. His first product will be P0001 and his first bill S0001. It has **one stock, "Company"**: what is added can be sold at the counter at once.
  - **Two databases.** The live site uses the **real** one. `pnpm dev` and `pnpm test:e2e` use the **test** one. **Never put test data in the real one:** sales and stock lines can't be deleted.
  - **Checks (2026-12-13, after T30):** lint and `tsc` clean, **547 unit tests**, 27 migrations (**the real database has 26**, without `…_shops.sql`). T30 changed no SQL; the **854 PGlite checks** passed after T27. E2e after T30: Branches, Stock Transfer, Counter, Stock, Dashboard and Sales pass. The whole e2e set was last run in one go on 2026-12-12; **T31 runs it again**.
  - **Next step: T31, check everything and go live** (section 6, "Start here"). The Phase 1 handover (section 6, part A) goes on beside it; it is the developer's.
  - **Before you start:** run `git branch --show-current` and `git status`. You should be on **`phase-2-shops`** with nothing uncommitted. The branch is on GitHub too (pushed after T30). `main` has none of T27–T30.
- **For:** the next session, human or AI, starting with no memory of this one. Read this first. **For T31, then look at** the [drawings](https://claude.ai/artifact/HL8RzfcjgL9BBFC4oj4156) and read the [design](superpowers/specs/2026-12-12-shops-and-showrooms-design.md) and the [plan](superpowers/plans/2026-12-12-shops-and-showrooms.md). The rest, when you need it:
  1. [tasks/todo.md](../tasks/todo.md): the **Phase 1** tasks, with the build order at its top (Phase 2 is in [todo-phase-2.md](../tasks/todo-phase-2.md)). The "T19 built", "T18 built" and "T14 built" notes say how the price list, counts and write-offs work. For T22, **section 6 here is the up-to-date list**.
  2. [tasks/plan.md](../tasks/plan.md): why it's built that way.
  3. [docs/SPEC-draft.md](SPEC-draft.md): the business rules (the dashboard: stock value, low stock, expiring soon, profit for Prem Sir only).
  4. [docs/client-questions-2026-12-08.md](client-questions-2026-12-08.md): 16 questions to Prem Sir, 15 still open (use each "if unsure" answer until he replies). Question 3 is answered (2026-12-12): **one company stock**, see section 2; **16 asks for the receipt's company details** (the price list can use them too).
  5. **Look:** every screen copies the [mockups canvas](https://claude.ai/artifact/Koubg8e8NmMQWxavVC8teR) (read it with the artifact tools `list_files` / `read_file`; the Dashboard is `project/Main.dc.html`) and the client's AURA designs in `docs/designs/`. [docs/DESIGN-SYSTEM.md](DESIGN-SYSTEM.md) for tokens; **number cards are soft colours** (section 2 "Number cards").
  6. [AGENTS.md](../AGENTS.md): **read `node_modules/next/dist/docs/` before writing Next.js code** (Next 16.5 differs from older versions).
  7. **How T19 was built** (a pattern you may reuse for big tasks): a written design and plan in `docs/superpowers/specs/` and `docs/superpowers/plans/`, then one helper per task with a reviewer after each, on a **local branch** the developer agreed to, squashed into one commit on main at their OK.
- **Working folder:** `/home/praashon/Projects/showroom-system`
- **Older, longer handoffs** are in git: discovery `61f256e`, design and planning `6b7cd54`, T1–T3 `1406786`, T4 `93abd0a`, T8 `115d3f8` (full T5–T8 notes), T9 `8d16a10` (full T9 notes), T10 `ff2e331`, T11 `4c6852a`, T12 `fd0bd92` (full T11 and T12 session notes), T13 `f82e8b3`, T15 `4c94292` (full T15 build brief), T16 `99b3757` (full T16 build brief), T17 `9d31cdd` (T17 build brief), after T17 `e978087` (the T23 questions as they were asked), after T23a `1a21cc0` (the full T23b build brief), after T23b `c6a6ae3` (the full T23c build brief), after T23c `55a308f` (the full T24 build brief), after T24 `ba2dfbb` (the full T25 build brief), after T25 `ac57714` (the full T14 build brief), after T14 `2e34444` (the full T18 build brief and questions), after T18 `e1d7675` (the full T19 build brief and questions), after T19 `bd13c8f` (the full T20 build brief and questions), everything up to 2026-12-12 `e30d859`.

---

## 1. The goal

**Right now:** build Phase 2 part 1, **shops and showrooms**: a Branches page with every own showroom and external shop, where Prem Sir can send stock to an own showroom and sell it there. **It works when** he adds a showroom, sends it 20 Harpic and sells one at its counter: Company has 20 fewer, the showroom has 19, and his total stock value is right. An external shop can be added too, and changes no stock number.

**How far it is:** all of it is built and tested on the test database: branches of both kinds (T28), a page for each (T29), and sending stock to a showroom and selling it at its own counter (T30). Still to come: the last check, the guides and going live (T31).

**The whole project:**

Build, **from scratch**, **PasalPal**: a stock, sales and money system for **Prem Sir**, a manufacturer in Nepal. Every item and every rupee is tracked along this path:

> **the company's one stock** → sold at the company's own counter (now), or → **agent** → **own showroom** or **external shop (pasal)** → **customer** (Phase 2)

- **Who uses it:**
  - **Prem Sir** (Super Admin) sees everything, including company cost and profit. Only he sees those.
  - **Office staff and agents** get only what he switches on, in 3 layers: a switch for everyone, a role template, and a per-person switch.
  - **Each shop** sees only its own data.
- **Success:** he stops using paper, and can see stock, money owed, each shop's profit and his own profit without being there.
- **Hard requirements:** mobile-first, Nepali + English, BS + AD dates, lakh/crore amounts, offline for agents and shops (later phases), **nothing is ever really deleted, every change is recorded**, no public sign-up.
- **Look:** copy the **layout of the client's AURA designs exactly** (`docs/designs/`). Change only the **colours** (PasalPal tokens), the **font** (Poppins) and the **logo**. The approved result is the [PasalPal screen mockups](https://claude.ai/artifact/Koubg8e8NmMQWxavVC8teR).
- **3 phases:** (1) office and warehouse core, (2) agents and shops, (3) offline shop counter (POS).
- **Build order** (client's request, 2026-12-08, developer's OK; confirmed again 2026-12-09): T7 → … → T13, T15, T16, T17 (done) → **T23** (showroom counter, internet only, in three parts: **T23a, T23b and T23c done**) → **T24 (staff "My sales" dashboard, done)** → **T25 (alerts in the bell, done)** → **T14 (write-offs, done)** → **T18 (stock counts, done)** → **T19 (price list, done)** → **T20 (dashboard, done)** → **T21 (Nepali + BS/AD dates, done)** → **T22 (built and live; the handover is left)**.
- **Added 2026-12-09 (client wants "a big supermarket" counter):** written into todo.md T17 (any phone camera incl. iPhone, continuous scanning), T23 (expiry on each line, expired refused, change to give back, receipt prints on Sell, all logged) and new T25 (low stock, expiry and daily sales alerts). Client questions 14–15 ask what "the showroom sees the shop's sales" means and about Chrome's kiosk printing.
- **Added 2026-12-09 (developer):** wherever a product or category is listed, **show its picture** (done, `9023b93`; see section 2 "Pictures"). Keep doing this on every new screen.
- **Added 2026-12-09 (developer, on the Stock Transfer and Purchase lists): "No clear item name as well as image… which product's stock is transferred, there's no idea."** Every list of slips, bills or **sales** shows in each row the items' pictures and "name · size × qty" ("+2 more"), never just "2 items" (done in `423c499`; the T23c sales list does it too).
- **Added 2026-12-10 (client, via the developer): he didn't like the orange number cards, "make it natural".** The developer chose **soft, light cards** from three options (`0d20aa9`; see section 2 "Number cards"). Never bring back solid orange cards. Also: the Add product form's button says **"Save product"** (the list's "Add Product" stays).
- **Added 2026-12-12 (client, via the developer): one company stock.** "There won't be anything like showroom and main warehouse": he creates a product, it stays with the company, and the company provides it to shops and showrooms. He has none to send to yet.
- **Added 2026-12-13 (developer): a free, clean map** on the branch form, to tap where the shop is (done in T28). On T29: show it on the branch's page too, **let it drag and zoom**, and **a search box to find the exact place** (all done).
- **Added 2026-12-12 (client, via the developer): forms must be simple.** He understood half of the Add Product page and got bored by the boxes. Show only what most people fill in and fold the rest. No online photo search on products.

## 2. Where things started (and where they stand now)

**Started:** Prem Sir ran everything on paper. An older version of this system exists only on the `legacy-v0` branch (kept as a backup); this rebuild started from an empty Next.js app on 2026-12-07 after discovery, a written spec and an approved set of screen mockups.

**Phase 1: done, committed and pushed to `main`:**

| Task | Commit | What it gave |
|---|---|---|
| T1 | `4c5f81a` | Next.js 16.5 app (TypeScript, Tailwind 4 with only brand colours, ESLint, Vitest, pnpm), Poppins, `formatRs` / `formatRsShort` (lakh/crore), BS ↔ AD dates, fiscal year, token page `/design` |
| T2 | `edbd625` | Supabase project **`pasalpal`** (ref `bawsymtddblwmifetace`, Mumbai), public sign-up **off**, `/api/health` |
| T3 | `edbd625` | App shell from the Dashboard mockup: green side menu, top bar, phone bottom tabs + slide-out menu, English/नेपाली switch, "Coming soon" pages |
| T4 | `a3d925c` | `/login`, every page needs a login, lockout after 5 wrong tries, `pnpm admin:create`, `pnpm login:unlock` |
| T5 | `342471f` | Office staff (`/settings/staff`): add/edit with photo, temporary password + one-time QR login, switch off/on, unlock, reset password |
| T6 | `37d171c` | Permissions (`/settings/permissions`): 22 keys, roles Manager/Storekeeper/Accountant/Salesman/Agent + his own, per-person switches; `has_permission()` in SQL and `can()` in code |
| T7 | `2136c4c` | Change log + Deleted items (`/settings/records`): append-only `audit_log`, soft delete with `deleted_at`/`deleted_by`, Restore |
| T8 | `115d3f8` | Categories, sub-categories, brands (`/inventory/categories`): type-or-pick box, big photo tiles, category photos (free online or upload), number cards as filters |
| T9 | `7f77006` | Products and sizes: add/edit/delete, MRP and selling price, quantity prices, product photos, themed dropdowns |
| T10 | `e310e3b` | Products page as the Inventory mockup: photo grid, category list, filters in the address, List view |
| T11 | `4c6852a` | Cost price per size and profit on cost, Prem Sir only |
| T12 | `faef268` | Batches (batch number, expiry, warranty, own code), warning days per product, Batches card on the product page, Expiry Alerts page |
| T13 | `0081847` | Places (Main warehouse), the stock ledger (insert only), Stock page with Stock in / Stock out, "Low stock at" per size, stock on the Products and Categories pages, delete rules for anything with stock |
| T15 | `cee1944` | Settings → General with the suppliers switch, Suppliers (balance owed, payments), Purchase bills (items, new batches, discount, optional 13% VAT) that post stock, cancel instead of edit, Prem Sir's "Use as my cost" |
| T17 | `d44e0ca` | Scanning: **Scan** button in the top bar (a sheet over any page) and a `/scan` page for phones; camera (built-in `BarcodeDetector` or the `barcode-detector` package, reader file in `public/zxing/`) and USB scanner; `find_by_code()` (batch → size → maker's barcode → product); scan card with price, batch, expiry, stock by permission and Stock in/out, Print labels, Open product; "Add this barcode to a size" |
| T23a | `146d58a` | **Showroom** as a second place (sells at the counter), **Stock Transfer** (`/inventory/transfers`: slips `TR0001…`, list, new, slip page with "Send back"), place picker on the Stock page, Settings → General **Sales** (VAT on sales) and **Places** (each place: sells at the counter, charges VAT) switches, stock-out reason **"Sold"**, counter permissions in Phase 1 + **"Sell expired stock"** |
| Pictures | `9023b93` | A picture beside every listed product (its own photo, else its category's): dropdowns, movements, bill items, label lists, scan's size picker |
| Lists | `423c499` | Stock Transfer and Purchase rows show the items: overlapping pictures, "name · size × qty", "+N more" (`src/components/item-preview.tsx`, `loadItemPreviews()` in `pictures.ts`) |
| T23b | `423c499` | **The counter** `/pos` ("POS & Billing", Phase 1, needs "Make sales"): tablet-POS layout, scan (USB/camera/tile), quantity prices, FEFO batches, expiry on lines, expired with reason, Rs **or %** discount and typed price (with "Give discounts"), Pay box (cash/eSewa/Khalti/bank/mixed, change, quick cash, optional customer), phone bottom bar; `save_sale()`; scan card **Sell**; stock lines "Sale · S0001" |
| T23c | `0e9cf1c` | **Receipt** prints by itself after Sell (80mm → 58mm → A4; COPY on reprints; QR = bill number), **Sales** `/sales` (menu + counter button; Today/This week/This month/All, place, cards, rows with items), **one sale** `/sales/[id]` or `/sales/S0001` (batches, payment, receipt preview, Print again, **Cancel** with a reason → stock back), company details on Settings → General, `discount_pct`, scanning a receipt opens the sale |
| Cards | `0d20aa9` | Number cards in soft green / blue / sand / sage (client disliked orange); "Save product" on the product form |
| **T24** | `1bf3af8` | **Sales Dashboard** at `/sales` (copies `SalesDashboard.dc.html`; bills moved to `/sales/bills`): permissions "See own sales" / "See everyone's sales", `sales_summary()`, cards with ↑/↓ vs the period before, line chart, category donut, top 5, Sales by Person / Place, recent sales, Payment Methods; Prem Sir's profit card; "This year" (fiscal) period |
| **T25** | `20a8388` | **Alerts in the bell**: low / out of stock per place, expiring / expired batches with stock, daily sales summary (Prem Sir picks when: next morning or a time); read/unread per person, Mark all read; a click opens the page behind it; Settings → General **Bell alerts**; the bill list takes `?day=` |
| **T14** | `1c9abe5` | **Write-offs** (`/inventory/write-offs`, menu Inventory → Write-offs): reason (Damaged / Expired / Lost / Other) + a photo (private bucket `write-off-photos`), waits for Super Admin or "Approve write-offs" (never one's own), only then one ledger line kind `write_off`; Prem Sir's own approved at once; Withdraw by the one who asked; Refuse needs a note; bell kind `writeoff`; Prem Sir's loss column, card and **loss list** at today's cost; Expiry page "Write off" button on expired batches with stock |
| **T18** | `20280b3` | **Stock counts** (`/inventory/counts`, menu Inventory → Stock count, "Count stock" button on the Stock page): one place, optionally one category; a **blind** count screen (USB box, camera, typed names, "Which batch?", typed numbers, +1, remove; saves in the background, several counters at once); **Review** (counted vs books vs difference, "Not counted"); Send → waits for Prem Sir or "Approve write-offs and counts" (never your own); approving posts one `adjust` line per differing pile ("Count · SC0001"); Prem Sir's own and all-match counts close at once; Take back, Refuse with a reason, Cancel; bell kind `count`; Prem Sir's Rs value at today's cost |
| **T19** | `96a77b1` | **Price list** (Reports → Price list; **Reports is now a sub-menu**: Overview + Price list): priced sizes with pictures, MRP, price, discount Rs and %, quantity deals, grouped by category; filters in the address; **PDF** through the print window (A4 `#price-list-print`), **Excel** `.xlsx` (`write-excel-file`, file `price-list-<BS date>.xlsx`); **Share** = one **public link** `/p/price-list/<token>` (no login, always today's prices, `?lang=ne`), only Prem Sir switches it on/off or makes a new one; a dead link answers 404 "not available". Never cost, stock, supplier or commission |
| **T20** | `a420d52` | **Super Admin dashboard** at `/` (copies `Main.dc.html`): number cards open their pages (Sales, Stock, Customers, Bills); Total Sales / Stock Value (cost + selling) / Customers ("Coming in Phase 2") / Profit (% on cost); Top Products by Profit, Branch Performance, Top Selling Products, Sales Overview, Inventory Alerts, Expiring Soon, Recent Transactions, Needs Your OK. Staff see only what their permissions allow, never cost or profit. `profit_by_product()` (Super Admin only) |
| **T21** | `bae2134` | **Nepali + BS/AD per person:** the language menu (Nepal flag) has **Language** (English / नेपाली) and **Dates** (BS / AD), saved on the profile (`set_my_display()`, own row only, logged as "Dates: BS → AD"). Pages read the cookies `lang`/`cal` (fast; no database wait); the shell's `DisplaySync` repairs a stale cookie from the profile with one refresh (another phone, QR login). Every screen date, **"This month" and chart months follow the person** (AD person: 1–31 Dec; fiscal year stays Shrawan–Asar for all). **Receipt, barcode labels and the public price list stay BS.** **BS picker** (Year / Month / Day, themed dropdowns, "= 11 Dec 2026" under it) for bill date, payment date and change-log From/To; expiry boxes stay AD. "COPY" → "प्रतिलिपि"; tab titles in both languages; a test fails on English left in `ne.json`. |
| T16 | `6a9bc2b` | Barcode labels (`/inventory/barcodes`): own Code 128 encoder (SVG), A4 sheets of 65 and 58mm/80mm rolls through the browser's print window, printer switches on Settings → General, codes that can never change or be re-used, "Print labels" links on Stock rows, product batches and purchase bills |

**T22 (2026-12-11 and 12), all pushed and live:**

| What | Commit | Result |
|---|---|---|
| Mumbai region, guide, `login:off` | `e46251c` | `vercel.json` runs the server in `bom1`, next to Supabase (it was in Washington) |
| Audit 1: 1,000-row limit | `46cf59c` | Supabase "Max rows" is 10,000; `warnIfCut()` logs an error when a whole-table read reaches it |
| Audit 2: login lock bypass | `c818515` | Cloudflare Turnstile on the login page, CAPTCHA on in Supabase. A real login works in Chrome |
| Audit 3: Reset password | `b8e1771` | No slip unless every step worked |
| Audit 4: Dashboard counts | `67c12f7` | `countPendingWriteOffs()`, `countWaitingCounts()` instead of up to 1,000 rows |
| Audit 5: Records page | `55786dc` | Bills, slips and sales are read only for the rows shown |
| Audit 6: places read twice | `243cb84` | One read per page load |
| Dashboard speed-up | `0127ddc` | 22 → 18 database calls, 0.32 s → 0.24 s on the server (warm, middle value) |
| Timing logs added, then removed | `93d258f`, `0a188a6` | All measurements are in [speed-measurements.md](speed-measurements.md) |
| Prem Sir's login; guide in Nepali; Nepali wording checked | `c7c39f1`, `0fcec41` | The developer went through the app in Nepali: nothing to fix |
| Scan card shows stock per place | `91f55d2` | Replaced by "One company stock" below; with several places (Phase 2) it names each again |
| Separate test database; real one emptied | `7555be1` | The e2e tests can't reach the real database |
| `pnpm dev` uses the test database | `e30d859` | Through `.env.development.local`, which Next reads first in dev |
| Sale page fits small phones; top bar fits 1024px | `851f9f8` | The receipt card pushed the sale page 22px too wide on a 360px phone; the search box pushed every page 14px too wide at 1024px. Checked from 320 to 1920px, English and Nepali |
| Test Super Admin's password reset | no commit | The login had stopped accepting the password in `.env.development.local` (cause not found), so it was set back to that value (developer's yes). Read it there: `E2E_ADMIN_PASSWORD` |
| One company stock | `9037de1` | Added stock can be sold at once. Live, on both databases |
| Stock on the product form | `511065e` | "Stock now" on each **new** size (Add Product, or a size added while editing): quantity, optional batch number and expiry. Needs "Move stock". `saveProduct()` calls `move_stock()` per size after `save_product()`, so no migration; if that part fails the product stays and the page says so (`?stock=failed`) |
| Simpler Add Product page (client: "too many boxes, boring") | `511065e` | 18 boxes down to 8: name, category, size, sold by, cost, MRP, selling price, stock now. The rest is folded under two **More** lines (`More` in `product-form.tsx`), which open by themselves when a folded box has a mistake. The photo is one big box to tap, at the top; the online photo search is gone from products (categories keep it). The edit page is the same form |

**Phase 2 so far (2026-12-13), on the branch `phase-2-shops`:**

| What | State |
|---|---|
| T26, drawings | Approved 2026-12-13: [the drawings](https://claude.ai/artifact/HL8RzfcjgL9BBFC4oj4156) (private to the developer; read the pictures with the artifact tools). T30 followed them too |
| T27, the database | `932474b`. Migration `20261213062010_shops.sql`, on the **test** database only (details under "Branches (T27)" below). Records shows branches by name |
| T28, the list and the form | `fc54656`, 2026-12-13. `/branches`, `/branches/new`, `/branches/<id>/edit` (details under "Branches pages (T28)" below) |
| T29, one branch's page | `62b7b24`, 2026-12-13. `/branches/<id>` (details under "A branch's page (T29)" below) |
| T30, sending stock and a counter with two places | `5eb20b1`, 2026-12-13 (details under "The counter with two places (T30)" below) |
| T31: check everything, go live | Not started |
| Parts 2–6 (selling to external shops, shop money, shop logins, agents, returns and offline) | Only the spec's rules. No design, no tasks |

**Agreed with the developer for part 1:**
- **One shop list** (`shops`) for both kinds. An own showroom also gets a stock place (`locations`); an external shop never does, so its goods can't be counted as the company's.
- Sending stock to an **own showroom** is in this part. External shops can't receive goods until bills exist (part 2).
- Only Prem Sir adds own showrooms or switches a branch off. "Add and edit shops" lets others add external shops.
- A branch is switched off, never deleted; a showroom only when it is empty.
- Documents are photos of papers, added on the branch's own page after it is saved (the developer was told; no objection so far).
- Not in this part: bills, credit, shop logins, agents, the Nepal map, tying a salesperson to one showroom.

**The live setup:**

- **Real database:** Supabase project `pasalpal` (ref `bawsymtddblwmifetace`, Mumbai), keys in `.env.local`. Emptied on 2026-12-12 at the developer's clear yes. Backup from just before the one-stock change: `~/Backups/pasalpal-real-2026-12-12T0925-before-one-stock`. A copy of the old data (tables as JSON, photos; no passwords) is in `~/Backups/pasalpal-real-2026-12-12`: for looking things up, not a one-click undo.
- **Its settings now:** suppliers off, VAT on sales off, A4 and 80mm printers on, 58mm off, company details empty, one place, "Company", which sells at the counter, price list link off.
- **Test database:** the developer's personal Supabase project (ref `zvhmoioenkcdthoyfzwg`, Sydney), keys in `.env.development.local`. No Cloudflare check there.
- **Supabase "Max rows" is 10,000 (changed 2026-12-11).** It was the default 1,000, and the catalog already had 909 sizes, so the counter, Stock page, price list and name/picture lookups were about to drop rows without an error. Raised on the live project by pushing a throwaway config that declared only `api.max_rows` (`supabase config push --workdir <dir with only that> --remote=<ref>`). **Never run a plain `supabase config push`:** `supabase/config.jsonc` differs from the live project in 14 login and database settings (site URL, MFA, email confirmations and others). `src/lib/supabase/max-rows.ts` keeps the number (a test checks it matches `config.jsonc`) and logs an error when a whole-table read comes back at the limit.
- **Login check (Cloudflare Turnstile), on since 2026-12-11.** Our 5-tries lock is counted only in our login form, but anyone can send passwords straight to Supabase with the public key. So Supabase's CAPTCHA protection refuses every password login without a passed check. Code: `src/app/login/turnstile.tsx`; the public site key is in `turnstile-config.ts`; the secret key is in Supabase → Authentication → Attack Protection. **To switch it off: Supabase first, then empty the site key**, or every login fails. Allowed addresses are set in the Cloudflare widget (`showroomsystem.vercel.app`, `localhost`; add `pasalpal.com` when it is bought). QR login and session refresh don't need it. The Claude app's built-in browser can't pass it: use normal Chrome.

**What later work builds on:**

- **Branches in the database (T27):** all in `20261213062010_shops.sql`.
  - **`shops`**: `kind` (`showroom` / `external`), `name` (≤ 60, never used twice, also when off), `contact_name` (owner or manager), `phone`, `address`, `pan_vat` (9 digits), `lat` / `lng` (inside Nepal, both or neither), `note` (≤ 300), `photo_path`, `is_active`, `location_id` (always for a showroom, never for an external shop). An external shop must have an owner and a phone.
  - **`save_shop(p)`** adds (no `id`) or changes a branch and returns its id. **It saves every box, so send them all:** one left out is emptied. Errors: `not_allowed`, `name_taken` (also "Company"), `bad_shop`, `kind_fixed`, `shop_gone`.
  - **`set_shop_active(id, on)`**, Super Admin only. A showroom is refused with `count_open`, `write_off_waiting` or `has_stock` (detail = pieces). Off sets `deleted_at` on its place, so every page drops it; on brings the same place back.
  - **Who:** "Add and edit shops" reads all branches and edits external ones; a showroom needs Super Admin too (`may_edit_shop(id)`). People write only `shops.photo_path` and `shop_documents` directly.
  - **`shop_documents`**: `shop_id`, `name` (≤ 60), `path`; at most 10 live ones (`too_many_documents`); removing is setting `deleted_at`.
  - **Files:** private bucket `shop-files`, 1 MB, webp / jpeg / png, uploaded with the secret key. The path must be `<shop id>/<number>.webp` (or jpg, png): another shop's folder is refused. Show them with signed links.
- **Branches pages (T28):**
  - `src/lib/shops.ts`: `canSeeShops()`, `mayEditShop(id)`, `loadShops()`, `loadShop(id)`, `loadShopDocuments(id)`, `uploadShopFile(shopId, file)`. `src/lib/validation/shop.ts`: `checkShop`, `checkDocName`, `parseSpot`, `mapsUrl`, `sortShops`, `MAX_PAPERS` (10), `MAX_PAPER_BYTES`.
  - The form keeps what was typed when something is wrong: it stops the browser's submit and calls the action itself, because React empties a form after its action.
  - **The map:** `src/components/spot-map.tsx`, `SpotMap` (package `leaflet`). On the form, tap to place the pin; without `onPick` (a branch's page) it only shows it. It drags and zooms, also with the mouse wheel (the developer asked). Leaflet loads only when the map is on screen. The pictures come from **OpenStreetMap's own free server**: no key, business use allowed, but no promise, and they may block heavy use. Its name must stay visible. **If it gets slow or blocked:** CARTO has a cleaner style, free for a business up to 1M requests a month with a key asked for by e-mail; change `TILES` and `CREDIT` (checked 2026-12-13).
  - **The place search** above the form's map: `src/components/place-search.tsx` and `src/lib/place-search.ts`. It asks **Photon** (`photon.komoot.io`: free, no key, "be fair", no promise), only on Find or Enter, never while typing, and keeps only places in Nepal. It knows what OpenStreetMap knows: malls, streets and areas, but not every small shop; then search the street and tap the exact spot. OpenStreetMap's own search (Nominatim) has stricter rules and refused our test call.
  - Tests must not load the map or the search: `branches.spec.ts` blocks one and answers for the other.
  - **Shared now:** the fold is `src/components/more.tsx`; the photo box `product-photo.tsx` no longer draws its own white card, and tells the form while a photo is being made small (`onBusy`).
- **A branch's page (T29):** `src/app/(app)/branches/[id]/`
  - `page.tsx`: the details, the map, papers; an external shop says "Bills and credit come next."; a showroom also has its stock (items, pieces, low, out), its last 5 slips, **Send stock** (`/inventory/transfers/new?to=<place>`, which the form already reads) and **Open counter** (`/pos?place=<place>`). Each button shows only to people who may use it, and only while the showroom is on and sells.
  - `documents.tsx`: papers. Tap, name it, save. Made 1600px wide (1200 if still too big), at most 1,000,000 bytes, because Next stops a form at 1 MB. Removed ones go to Deleted items and can be restored.
  - `switch-shop.tsx`: Switch off (asks first) and on, Super Admin only. A refusal says why and links to the stock, write-offs or counts.
  - Staff with "Add and edit shops" can look at a showroom, but have no Edit, papers or Switch off there.
  - **"Out of stock" at a showroom counts only sizes that ever came in there** (`loadSeenAt()` in `src/lib/stock.ts`), also on the Stock page and the Dashboard with that showroom picked. Company is as before.
  - `shrinkPhoto(file, maxWidth = 800)` now makes a **JPEG** where the browser can't make WebP (Safari). Before, it made a PNG, which would often be too big. Not tried on a real iPhone.
- **The counter with two places (T30):**
  - **Which place it opens on:** `counterPlace(places, asked, remembered)` in `src/lib/counter-place.ts`: `?place=` in the address, else the cookie `counter_place` (this device, one year, only sent to `/pos`), else the first (Company). A place that is off or doesn't sell is skipped.
  - **Only a picked place is remembered** (one that is in the address). Falling back to Company doesn't overwrite the cookie, so a showroom that stops selling for a day gets its laptop back. Every picker link carries `?place=`, Company's too.
  - **Its top row** (only with two or more selling places): `PlacePicker` with `big`, drawn through `Select`'s new `face`; the page title stays for screen readers. Long names wrap, never cut off: two showrooms could start the same.
  - **Picking another place starts a new, empty bill.** With items on the bill it asks first (developer, 2026-12-13): `ask` in `PlacePicker`'s `big`. "Keep the bill" has the focus, so a USB scanner's Enter never empties it. Leaving by the menu doesn't ask.
  - **Stock Transfer in the menu:** the key `places.many`, not a real permission; `menuPermissions()` in `app-shell.tsx` adds it when there are two or more live places and the person sees or moves stock. It costs one small read of the places on every page.
- **Products (T9):** `products` (code **P0001…**, name, category, optional sub-category and brand, description, `commission_pct` = default agent commission % of MRP, `photo_path`, `photo_credit`, `expiry_warn_days`) and `product_variants` = **sizes** (code **P0001-1…**, `size` text or null for "one size", `unit` such as bottle/carton, `pack_size`, `mrp_paisa`, `price_paisa`, `qty_prices` jsonb, maker's `barcode`, `sort`). **Money is whole paisa** (Rs 150 = 15000).
  - Selling price ≤ MRP; set prices 2–1000 pieces, ≤ MRP × qty; size names unique per product; barcodes unique among live sizes; a dozen is 12.
  - **`save_product(p jsonb)`** saves a product and all its sizes in one go, as the logged-in person; sizes left off the form go to Deleted items. **Latest version is in `20261209064741_stock.sql`** (copy that one if you change it again). First stock of a new size is added after it by `saveProduct()` with `move_stock()`, not inside it.
  - **Prices need "Change prices" (`prices.edit`)**, checked in the database (`may_set_prices()`). No role has it by default, so only Prem Sir sets prices.
  - **Price by quantity:** `bestPrice(qty, unitPrice, sets, mrp)` in `src/lib/product-rules.ts` gives the customer the cheapest mix (Harpic: 1 = Rs 150, 2 = Rs 280, 3 = Rs 400 → 5 pieces = Rs 680). The counter uses it.
- **Products page (T10, T13):** `/inventory/products` copies `project/Inventory.dc.html`. Its stock cards are filled from the ledger (T13); **Top Selling** still says "Comes with Sales". Filters live in the address (`src/lib/product-filters.ts`).
- **Cost (T11):** table `product_costs` (one row per size, `cost_paisa`), **Super Admin only** in RLS, grants and log lines. `src/lib/costs.ts`: `canSeeCosts()`, `loadCosts(ids)`, `loadAllCosts()` (whole-stock totals). `src/lib/profit.ts`: `profitOnCost()`, `overallProfit()` (for reports). **Stock value at cost is Prem Sir-only too.**
- **Batches (T12):** table `product_batches`: `variant_id`, `batch_no` (required, unique per size among live batches, any case), `expires_on` (optional), `warranty_months` (optional), our own `code` made by the database (**`P0001-1-B1`**, for T16 labels and T17 scanning).
  - Read with `products.view`, `products.edit`, `expiry.view` or `stock.view`; add/change/delete with **`products.edit` or `stock.move`**.
  - `batch_check()` refuses a batch on a deleted size or product (`size_deleted`).
  - `expiry_batches()` (security definer, `expiry.view` only) feeds the Expiry page.
  - **Rules (`src/lib/expiry.ts`):** usable **through** the expiry date; today is **Nepal's date** (`nepalToday()` in `src/lib/batches.ts`, read on the server and passed down); Expired / Expiring soon (within `expiry_warn_days`, default 30) / OK. `formatExpiry()` → "21 Mangsir 2083 (7 Dec 2026)".
  - Quantities are in the stock ledger (T13), per batch.
- **Stock (T13):**
  - **`locations`**: places that hold stock. **"Company"** (`is_default`, kind `warehouse`) is the only live one; the old "Showroom" (kind `showroom`) is soft-deleted. **A new place comes only from `save_shop()`** (Add branch → Own showroom). Kind `shop` is not used. **Since T23a anyone logged in reads them and Super Admin switches `selling_on`/`vat_on`**. Places are not in Deleted items.
  - **`stock_movements`**: the ledger. `location_id`, `variant_id`, `batch_id` (optional, must belong to the size), `qty` **signed** (+ in, − out), `kind` (`in`, `out`; `transfer`, `sale`, `return`, `adjust`, `write_off` allowed by the table but **RLS lets people insert only `in` and `out`**: post them through security-definer functions as T15 (`purchase`) and T23a (`transfer`) do), `reason` (`given`, `sold`, `other`; old lines may have `showroom`; required on `out`, `other` needs a note), `note` ≤ 300, `created_at` (clock time) and `created_by` (`audit_actor()`) set by the trigger.
    - **Insert only:** no update/delete grants, and `stock_ledger_is_final()` refuses update, delete and truncate **even for the owner**. A mistake is fixed with a new line.
    - `stock_movement_check()` (before insert): locks the size row (`for no key update`) so lines for one size go one at a time; refuses a deleted size/product (`size_deleted`), a deleted place (`location_deleted`), a batch of another size (`batch_mismatch`), stock into a deleted batch (`batch_deleted`), stock in **without a batch when the size has a dated batch** (`batch_needed`), and **any out that would take a pile below zero** (`not_enough`, detail = what is on hand). A pile = place + size + batch ("no batch" is its own pile).
  - **`move_stock(p jsonb)`** (as the caller): `{location_id?, variant_id, kind: "in"|"out", qty: positive whole, batch_id?, new_batch?: {batch_no, expires_on?, warranty_months?}, reason?, note?}`; can add a new batch and its stock in one go. T15's purchase bills post their stock through the same table.
  - Reading (security definer, empty without `stock.view`/`stock.move`, so product names show without "See products"): **`stock_sizes()`** (every live size with on hand, `low_stock_at`, price, `dated_batches`), **`stock_piles()`** (every live batch with its qty, 0 if empty, plus non-empty "no batch" piles), **`stock_movement_list(limit)`**; view **`stock_on_hand`** (security invoker); **`default_location()`**.
  - **`product_variants.low_stock_at`** (default 10, 0–10,00,000): at or below = Low, 0 = Out. Saved by `save_product()` (**latest version is in `…_stock.sql`**); not a price, anyone with "Add and edit products" sets it.
  - **Delete rules:** `stock_delete_check()` refuses deleting a size (`size_has_stock`, also from `save_product()`), a product (`product_has_stock`) or a batch (`batch_has_stock`) that still has stock anywhere.
  - **Code:** `src/lib/stock-rules.ts` (sums, `stockState`, `stockValue`, `stockAlertOrder`; tested), `src/lib/validation/stock.ts` (`checkStockMove`, `checkLowStock`; tested), `src/lib/stock.ts` (server: `loadStockSizes`, `loadStockPiles`, `loadMovements`, **`loadStockSummary()`** for the number cards, `canSeeStock()`).
  - **Stock value:** at selling price for staff; **at cost for Prem Sir** (from `loadAllCosts`); sizes with stock but no price/cost are left out and counted in the card's note.

- **Suppliers and purchases (T15):** built as described in todo.md T15. **The pattern to copy for new bills (Phase 2 part 2):** `purchase_bills` + `purchase_bill_items` are final (`purchase_is_final()`: only a one-time cancel, even for the owner), `save_purchase_bill(p jsonb)` (security definer, checks permission, writes bill + items + ledger lines in one go), `cancel_purchase_bill(id, reason)` (adds opposite ledger lines, refused with `not_enough` if the stock is gone), code `PB0001…` from a sequence.
- **Scanning (T17):**
  - `find_by_code(code, place)` (anyone logged in; never cost; `on_hand` and batch `qty` only with `stock.view`/`stock.move`; `next_expiry` = earliest expiry still on the shelf; deleted → `match: "deleted"`). It takes a place.
  - `src/components/scanner/`: `ScanPanel` (lookup screen), `CameraView` inside it (camera loop, same code ignored 1.5 s while in view, beep), `camera-reader.ts` (`getDetector`, `openCamera`, `cameraProblem`, `scanFeedback`). The counter and stock counts use `CameraView` too.
  - `src/lib/scan-rules.ts`: `tidyScan`, `isOurCode`, `acceptScan`, `cardExpiry`.
  - The scan card's buttons: **Stock in / Stock out**, and **Sell** for people with "Make sales".
  - The Stock page starts its form from `?move=in|out&size=<id>&batch=<id>`.
- **One company stock (2026-12-12), instead of Main warehouse + Showroom.** The client: products belong to the company, which sends goods to shops and showrooms; he has none yet. Migration `20261212100000_one_company_stock.sql`: the default place is now **"Company"** (sells at the counter), the Showroom's stock moved there on a slip, the Showroom is soft-deleted (old bills keep its name; cancelling one puts the stock into Company). With one place the app shows no place pickers, no Places switches and no Stock Transfer in the menu. **These come back by themselves when an own showroom is added**, Stock Transfer in the menu too (since T30). Design: [one-company-stock](superpowers/specs/2026-12-12-one-company-stock-design.md). Where older notes below say "Main warehouse" or "Showroom", read "Company".
- **Places and transfers (T23a):**
  - **`locations`** now has **`selling_on`** (it sells at the counter; on for Company) and **`vat_on`** (default on). **Anyone logged in reads places** (RLS `is_active_user()`); **only Super Admin updates** the two switches (column grants). Live ids: read them, don't hard-code (Company is `is_default`).
  - **`company_settings.sales_vat_on`** (default off): VAT only where **company switch AND place `vat_on`** are both on. `salesVatOn()` in `src/lib/sales.ts` reads it.
  - **Transfer slips:** `stock_transfers` (code `TR0001…`, from, to, note, created_by) + `stock_transfer_items` (size, batch, qty, sort); **final like the ledger** (`stock_ledger_is_final()`, even for the owner); a mistake goes back on a new slip. Written only by **`transfer_stock(p jsonb)`** (security definer, needs `stock.move`, checks piles with all rows of one pile added up **before** using a number, then writes − at "from" and + at "to", same batch, kind `transfer` with `stock_movements.transfer_item_id`). Read with **`stock_transfer_list(limit, id?)`** and **`stock_transfer_lines(id)`** (`stock.view` or `stock.move`).
  - **Ledger changes:** reason **`sold`** added; **`stock_movement_check()` latest version is in `…_showroom.sql`**: refuses `reason = 'showroom'` for new lines (**`use_transfer`**) and `sold` at a place with `selling_on` (**`use_counter`**). Kinds `sale`, `return`, `adjust`, `write_off` are still allowed by the table but RLS lets people insert only `in`/`out`: they are written by functions such as `save_sale()` and `transfer_stock()`.
  - **Reading by place:** `stock_sizes(p_location, p_all)` (no place = Company; `p_all` = every place added up, used by the Products and Categories pages), `stock_piles(p_location)`, `stock_movement_list(p_limit, p_location)` (now with `transfer_id`, `transfer_code`, `other_place`). App: `loadPlaces()`, `loadStockSizes(place | "all")`, `loadStockPiles(place)`, `loadMovements(limit, place)`, `loadStockSummary(place = "all")` in `src/lib/stock.ts`; transfers in `src/lib/transfers.ts`.
  - **Permissions:** `sales.create` (Manager, Salesman), `sales.cancel` (Manager), `discounts.give` (nobody), **`sales.expired` "Sell expired stock"** (nobody, sort 185) are **Phase 1** in SQL and `src/lib/permission-rules.ts`.
- **Sales (T23b):**
  - **Tables** (`20261209165253_sales.sql`): `sales` (code **`S0001…`** from `sale_code_seq`, never restarts; `location_id`, `subtotal_paisa`, `discount_paisa`, `total_paisa` = subtotal − discount, `vat_charged`, `vat_paisa` (the VAT **inside** the total), `cash_received_paisa` (null = cash paid exactly or no cash), `change_paisa`, `customer_name`, `customer_phone`, `note`, `sold_by`, `created_at`, `cancelled_at`, `cancelled_by`, `cancel_reason`), `sale_items` (one line per size: `variant_id`, `qty` 1–10,000, `price_paisa` = the size's price at the time, `typed_price_paisa`, `sets_used` jsonb `[{qty, count, price}]`, `line_paisa`, `expired_reason`, `sort`), `sale_payments` (`method` cash/esewa/khalti/bank, `amount_paisa`, one row per method). **Which batches a line sold are in the ledger**: `stock_movements` kind **`sale`** with **`sale_item_id`** (one line per pile, minus at the place; `stock_movements_sale_check`).
  - **Final:** `sale_is_final()` allows **only one change: setting `cancelled_at`/`cancelled_by`/`cancel_reason` once** (`already_cancelled` after); items and payments never change; no truncate. All three tables are logged (`audit_row('all')`).
  - **RLS:** a seller reads **their own** sales (`sold_by = auth.uid()`); **"Cancel sales" and Super Admin read all**; items and payments follow their sale. No insert/update grants: written only by functions.
  - **`best_price(qty, unit, sets, mrp)`** (SQL) = `bestPrice()` (TS), tested on the same cases.
  - **`counter_items(place)`** (security definer, needs `sales.create`): every live size with a price, its codes, prices, `qty_prices`, `expiry_warn_days`, `loose_qty` (no-batch stock there) and `batches` jsonb (`id, code, batch_no, expires_on, qty, seq`) with stock at that place. Never cost.
  - **`save_sale(p)`** (security definer): `sales.create`; place live and `selling_on` (`selling_off`); ≤100 lines, one per size (`same_size_twice`); works out each line's price (`best_price()`, or a typed price with `discounts.give`, never above MRP: `no_price_change`, `over_mrp`); picks piles: **scanned batches first, then first-expiring first, undated batches by number, no-batch stock last; expired skipped** unless the line has `expired_reason` and the person has `sales.expired` (`expired`, `no_expired`, `not_enough` with the usable count in `detail`); one Rs discount (`no_discount`, `bad_discount`); **refuses if its total differs from `expected_total_paisa` (`price_changed`, detail = its total)**; payments one per method adding up to the total (`bad_payments`, `not_paid`); cash received ≥ cash part (`cash_short`); VAT inside only when `company_settings.sales_vat_on` **and** the place's `vat_on`: `round(total × 13/113)`; customer name ≤ 80, phone `^\+?[0-9][0-9 -]{4,18}[0-9]$` with ≥ 6 digits (`bad_customer`). Returns `{id, code, total_paisa, change_paisa}`.
  - **`stock_movement_list()`** also returns `sale_id`, `sale_code` (latest version: `…_stock_counts.sql`).
  - **App:** `src/lib/sale-rules.ts` (tested, 37 tests: `vatInside`, `lineTotal`, `billTotals`, `checkPayments`, `pickBatches` = the SQL's order, `usableQty`, `codeTwins`, `matchCode`, `addScan`, `setLineQty`, `checkCustomer`, `quickCash`, **`discountFromPct`**); `loadCounterItems()` in `src/lib/sales.ts`; `src/app/(app)/pos/` (`page.tsx`, `counter.tsx`, `actions.ts` with `sell()` and `refreshCounter()`). The **% discount** is worked out in the browser (`discountFromPct`, of the subtotal, in hundredths of a percent so it matches SQL exactly) and since T23c the sale also keeps **`discount_pct`** (`save_sale()` checks `round(subtotal × pct / 100)` = the Rs discount, else `bad_discount`).
  - **After Sell** the counter shows "Saved S0001. Give back Rs 320.", a clean bill, and (T23c) prints the receipt at once, with "Print receipt" and "Open S0001" buttons until the next item is added.
- **Receipts, the sales list and cancel (T23c):**
  - **Migration `20261210053201_sales_receipt.sql`:** `company_settings.company_name` (≤80), `company_address` (≤160), `company_phone` (≤60), `company_pan` (9 digits), Super Admin updates (column grants + the old RLS), everyone reads; `sales.discount_pct numeric(5,2)` (null = typed in Rs); **latest `save_sale()`** (takes `discount_pct`); **`cancel_sale(id, reason)`** (security definer: `sales.cancel`, reason 1–300 tidied, locks the sale, `already_cancelled`, `not_found`; sets the three columns, then inserts the opposite of the sale's own `sale` lines grouped by place/size/batch/item (kind `sale`, **+qty**, same `sale_item_id`); never refused for stock; a deleted size/place/batch makes it fail with `size_deleted` etc.).
  - **`src/lib/receipt-rules.ts`** (tested): `ReceiptData`, `amount()` (figures without "Rs"), `pctLabel()`, `lineText()` ("2 x 120", or "5 x" with "(3 for 400 + 2 for 280)"), `fiscalYearAt()`, `nepalTime()`, **`receiptPrinters()`** (80, 58, A4; 80 if none on), **`PERIODS` + `periodStart(period, todayAd)`** (today / week from **Sunday** / **BS month** / all, as ISO at midnight Nepal time: **reuse for T24**), `isSaleCode()`.
  - **`src/lib/sales.ts`** (server): `loadCompany()`, **`loadSales(from, placeId)`** (RLS: own or all; ≤ `SALES_LIST_MAX` 1,000 rows; place names, seller names, item previews, pieces, methods), **`loadSale({id} | {code})`** (lines with names, units, pictures, set parts, typed price, expired reason, **batches from the ledger read with the secret key after RLS let the person read the sale**), `receiptOf(sale, oneSize)` (adds company and the QR SVG from the `qrcode` package).
  - **`src/components/receipt.tsx`:** `Receipt` (mm-sized, black only, Poppins; `copy` / cancelled marks) and `ReceiptPrint` (portal `#receipt-print` + `@page`; `printNow` counter: each bump waits for images then `window.print()`). `globals.css` hides everything else in print for `#receipt-print` as for `#label-print`.
  - **Pages** (the list moved to `/sales/bills` in T24): `sale-ui.tsx` (`SaleTable`, `SaleStatus`), `/sales/[id]` (`page.tsx`, `print-again.tsx`, `cancel-sale.tsx`), `sales/actions.ts` (`cancelSale`). The counter has a **Sales** button (`/sales/bills`). **The list shows a seller only their own sales** (RLS); "Cancel sales", "See everyone's sales" and Super Admin see all.
  - **Scanning:** `scanCode()` returns `{ ok: "sale", id }` for an `S0001` the person may read; `ScanPanel` closes its dialog and opens `/sales/<id>`.
  - **Settings → General:** a **Company details** card (`settings/company-details.tsx`, action `setCompanyDetails`), read-only for staff. **Empty on the live database** (Prem Sir types them; client question 16). The side menu's "Need help?" phone is **not** the company phone (it is the developer's help line; left as it was).
  - Stock lines: a cancel reads **"Sale cancelled · S0001"** (`kindText()`, qty > 0 on a `sale` line).
- **The Sales Dashboard (T24), for later reports:**
  - **Migration `20261210062506_sales_dashboard.sql`:** permissions **`sales.view_own`** (sort 164; Manager + Salesman) and **`sales.view_all`** (166; Manager), Phase 1; the sales read policy now also lets **"See everyone's sales"** read every bill; **`sales_summary(p_from, p_to, p_person, p_location, p_bucket)`** (security definer, stable): `p_person` null needs view_all (or Super Admin), = me needs view_own, someone else needs view_all; cancelled sales left out (counted in `cancelled`); returns `total, bills, cancelled, pieces, lines_total, profit, no_cost, methods {cash: …}, top (5 sizes by Rs, with names), categories, people (only for everyone), places, trend [{at, total, profit}]` grouped by **Nepal's clock (+5:45, no `time zone` names)** by `hour` or `day`. **Profit and no_cost are null unless Super Admin**: each line's share of the bill after discount and VAT, less **today's** `product_costs` (sales don't keep a cost; lines with no cost are left out and counted).
  - **`src/lib/dashboard-rules.ts`** (tested): `previousRange()` (the period before, up to the same point, never into this period), `changePct`, `shareOf`, `trendPoints()` (today by hour, week Sun–Sat, BS month days, fiscal year Shrawan–Asar by BS month, all by BS month or fiscal year), `donutSlices`, `methodShares`, `axisRs` ("5K", "2.5L"), `niceTop`. **`PERIODS` now has `year`** and `periodStart("year")` = Shrawan 1 (`receipt-rules.ts`); `MONTH_NAMES` is exported from `nepali-date.ts`.
  - **`loadSalesSummary()`** in `src/lib/sales.ts`; **`loadSales(from, place, { person, limit })`**.
  - **Pages:** `/sales` = `sales/page.tsx` + `sales/dashboard-ui.tsx` (`Panel`, `SalesChart`, `CategoryDonut`, `TopProducts`, `SalesBars`, `RecentSales`, `PaymentMethods`); the bill list is **`/sales/bills`** (`?period=&place=&person=`, back link to the dashboard). The counter's Sales button and the sale page's back link go to `/sales/bills`. Menu "Sales" shows for any of create / cancel / view_own / view_all. **`PlacePicker` takes `icon="place" | "period" | "person"`** (a name: server pages can't send components).
  - **The Products page's "Top Selling" card still says "Comes with Sales"**; `sales_summary()` could fill it now (not asked yet).
- **Alerts in the bell (T25), for Phase 2 alerts:**
  - **Migration `20261210073123_alerts.sql`:**
    - **`stock_alerts`** (place, size, `state` low/out, `since`; primary key place + size): kept by triggers, nobody writes it (RLS on, no grants). `refresh_stock_alert(place, size)` works one out again (out = on hand ≤ 0, low = ≤ `low_stock_at`, else the row goes; `since` = `clock_timestamp()` **only when the state changes**). Triggers: after insert on `stock_movements` (every ledger line, whatever wrote it) and after update of `product_variants.low_stock_at`. **Only sizes that have had a ledger line at a place** get alerts there (a size never stocked at the Showroom is not "out" there). Backfilled at push time.
    - **`alert_reads`** (profile, `alert_key`, `read_at`): own rows only; insert only (no update/delete). `mark_alerts_read(keys[])` (≤ 1,000; already-read ones skipped). **Not in the change log** (nor `stock_alerts`): both come from logged rows.
    - **`company_settings.sales_alert_at`** (`time`, null = next morning): Super Admin only (column grant + the old RLS), logged.
    - **`alerts_for(user, moment)`** (security definer, **not callable by the app**; the PGlite checks call it with a chosen moment) and **`my_alerts()`** (= `alerts_for(auth.uid(), now())`). Rows: `key, kind (low|out|soon|expired|sales), since, is_read`, place, size/product names, `on_hand`, `low_stock_at`, batch, `expires_on`, `day`, `bills`, `total_paisa`, `pieces`. **Never cost or profit.** Newest `since` first.
    - **Keys:** `stock:<low|out>:<place>:<size>:<since µs>` (a new key each time it goes low again, so it is unread again), `expiry:<soon|expired>:<batch>`, `sales:<place>:<day>` (a place's day, "See everyone's sales" or Super Admin), `mysales:<place>:<day>` (a seller's own day with only "See own sales").
    - **Who:** stock with `stock.view` or `stock.move`; expiry with `expiry.view` (one alert per batch, stock added up over **every place**; soon from `expires_on − expiry_warn_days`, expired from the day after, both 00:00 Nepal); sales as above. A switched-off login sees nothing.
    - **Sales summary:** non-cancelled bills per place per Nepal day, last **30 days**, only days with a bill; appears at `day + sales_alert_at` (or the next midnight) and counts sales **up to the moment asked** (so after the chosen time later sales are added).
  - **App:** `src/lib/alert-rules.ts` (tested: `toAlert`, `badgeText` "9+", `unreadCount`, `unreadKeys`, `alertHref`, `BELL_MAX` 30, `SUMMARY_TIMES` every half hour 12:00–23:30, `summaryTime`, `clockText`), `src/lib/alerts.ts` (`loadMyAlerts()`: **never throws after the login check**, logs and returns `[]`, so the bell can't break a page; pictures only when needed; `loadSummaryTime()`), `src/lib/alert-actions.ts` (`refreshAlerts`, `markAlertsRead`), **`src/components/shell/notifications.tsx`** (the bell; `AppShell` passes `loadMyAlerts()` un-awaited to `TopBar` and `PhoneNav`; a placeholder bell shows while it streams).
  - **Links:** low/out → `/inventory/stock?place=<id>&show=low|out`; expiry → `/inventory/expiry?show=soon|expired`; sales → **`/sales/bills?day=YYYY-MM-DD&place=<id>`** (the bill list's new `day`; not after today; period tabs leave it, the place picker keeps it; `loadSales(from, place, { to })`).
  - **Phase 2 alerts** (delivery, invoice, money owed, mismatch, shop) add a CTE to `alerts_for()` and a kind to `ALERT_KINDS`; the app drops kinds it doesn't know.
- **Write-offs (T14):**
  - **Migration `20261210081751_write_offs.sql`:** `write_offs` (see todo.md T14 "T14 built"), final through `write_off_is_final()` (only status/decided_by/decided_at/decision_note, once, from pending); RLS read = `may_see_write_offs()` (`stock.adjust` or `writeoffs.approve`) or your own; no write grants. `request_write_off(p)` checks `storage.objects` for the photo (**the PGlite harness now stubs `storage.objects`**). Pending ones **hold** their qty: a new request may take only on hand − waiting (`write_off_piles()` returns `waiting`). `post_write_off(id)` (not callable by the app) adds the ledger line; a unique index allows one line per write-off.
  - **Bell:** `alerts_for()` / `my_alerts()` were re-made with three more columns (`ref_id`, `ref_code`, `detail`); T18 has the latest version. `AlertRow` has them optional; `alertHref()` takes `refId`.
  - **App:** `src/lib/write-off-rules.ts` (`checkWriteOff`, `checkDecision`, `availableQty`, `lossOf`, `lossOne`, `writeOffOrder`, `nepalDayOf`), `src/lib/write-offs.ts` (`loadWriteOffs`, `loadWriteOff` with a 1-hour signed photo link, `loadWriteOffPiles(placeIds)`, `uploadWriteOffPhoto`, `removeUnusedWriteOffPhoto` when the request then fails), pages under `src/app/(app)/inventory/write-offs/` (`actions.ts`: `askWriteOff(FormData)`, `decideWriteOff`, `withdrawWriteOff`). The form shrinks the photo in the browser (`shrinkPhoto`, 800px WebP) and **keeps Send disabled while it does**; the file input has `capture="environment"`.
  - **Loss:** worked out in the app from `product_costs` (Prem Sir only), at **today's** cost like the Sales Dashboard's profit; nothing in the database carries cost.
- **Stock counts (T18):**
  - **Migration `20261210090149_stock_counts.sql`:** `stock_counts` + `stock_count_lines` (see todo.md "T18 built"); final through `stock_count_is_final()` and `stock_count_line_check()`; RLS read = `may_see_counts()` (`stock.count` or `writeoffs.approve`) or a count you started; no write grants. `stock_movements.count_line_id` (kind `adjust` only, one line per count line). `post_count(id)` is not callable by the app. **`count_items(count)` returns no quantities** (the count screen is blind); `readCountLines()` sends the browser only what was counted.
  - **Bell:** `alerts_for()` / `my_alerts()` re-made with a `counts` CTE (kind `count`, key `count:<id>`, `pieces` = lines that differ, `detail` = category name); copy **this** version for the next alert kind.
  - **App:** `src/lib/count-rules.ts` (`matchCountCode`, `sizeMatch`, `batchChoices`, `searchCountItems`, `parseCount`, `screenLines`/`savedLine` (the optimistic queue), `countTotals`, `countValue`, `reviewOrder`, `checkCountDecision`), `src/lib/counts.ts` (`loadCounts`, `loadCount`, `loadCountLines`, `loadCountMissing`, `loadCountItems`), pages under `src/app/(app)/inventory/counts/` (`actions.ts`: `startCount`, `countLine` (no `revalidatePath`, so a scan doesn't redraw the page), `readCountLines`, `removeCountLine`, `sendCount`, `decideCount`, `takeBackCount`, `cancelCount`).
- **Number cards (2026-12-10):** `NumberCard` takes **`tone="green" | "blue" | "sand" | "sage"`** (tokens `card-{tone}`, `-box`, `-ink` in `globals.css` section 5.4); the old `dark` prop is gone. Order on every page: green, blue, sand, sage (replacing green, charcoal, burnt orange, tangerine). Active filter card: a ring in its own ink colour plus a tick.
- **Pictures (2026-12-09):** **`loadPictures()`** in `src/lib/pictures.ts` (cached per request, secret-key read of products + categories) returns a lookup **by product id or product code**: own photo, else category photo, else null (`pickPicture()`). Every product loader uses it. **`Select` options take `photo`** (a small square in the list and the box). `Photo` from `inventory/products/product-table.tsx` (`contain` for packshots) is the picture component.
- **Codes and labels (T16):**
  - **Our codes:** products `P0001` (a sequence), sizes `P0001-1` (`product_variants.code`), batches `P0001-1-B1` (`product_batches.code`); all unique. Since T16 they **can't be changed and these rows can't be really deleted, even by the owner** (`code_is_final()`; batches were already guarded by `batch_check()`), so a printed code always finds the same item. The **maker's barcode** is `product_variants.barcode` (`^[0-9A-Za-z-]{4,40}$`, unique among live sizes): Scanning finds it too.
  - **A label carries:** product name, size, selling price (MRP crossed out when higher), the Code 128 barcode with the code under it, and a batch's expiry in BS ("Exp 18 Magh 2086"). A batch's label has the **batch code**; a size with no batches (or stock with no batch) has the **size code**.
  - **Code 128 set B** (`src/lib/code128.ts`): any printable ASCII, so USB scanners type it back exactly. Some scanners send lower case or extra spaces: trim and compare upper-case.
  - **`label_items()`** (security definer, needs only `barcodes.print`): every live batch + sizes with no batches or loose stock, with prices (never cost) and on hand at Company.
  - **Printer switches:** `company_settings.print_a4_on` (default on), `print_80_on` (on), `print_58_on` (off); Super Admin changes them on Settings → General; they only hide choices. Receipts read the same switches (`loadPrinterSwitches()`, `printersOn()`).
  - **Printing pattern** (receipts and the price list use it too): on `beforeprint` the page puts the printout in `<body>` as `#label-print` (React portal + `flushSync`), with an `@page` rule; `globals.css` hides everything else in print; removed on `afterprint`.

**Tests:** unit tests `pnpm test` (547), SQL checks in `supabase/checks/pglite-run.mjs` (854; add each new migration's checks there), e2e `pnpm test:e2e` (24 spec files, about 20 minutes, on the test database). `clearTestRows()` removes anything named "E2E …" there.

**Vercel:** https://showroomsystem.vercel.app, project `showroomsystem`, Pro plan, server in Mumbai (`bom1`), Fluid compute on. **Decided 2026-12-11:** hand over on this address and account; pasalpal.com is not bought yet (steps are at the end of the guide).

**Waiting on the developer / client:**
- **Prem Sir's real login:** made on 2026-12-12 with `pnpm admin:create`; its email was corrected on Settings → Staff (the password stays the same). An AI must never handle his password. The app has no Reset password for a Super Admin.
- **[client-questions-2026-12-08.md](client-questions-2026-12-08.md)** to Prem Sir. Use each "if unsure" answer until he replies.
- **Nepali labels** in `src/messages/ne.json` were written by an AI and checked on every screen by the developer on 2026-12-12 ([nepali-check.md](nepali-check.md)). Names people type (products, places, roles like "Manager", the place "Showroom") stay as written; Prem Sir can rename them in Nepali.
- **Logo files:** SVG, a reversed version (for green) and a black-only version. The current logo is cut from a PNG.
- **C1b** (Phase 2): does an agent keep his commission from the cash he collects? Default: yes.
- **Nepali digits** in Nepali mode: default English digits.
- **Other Supabase projects** in the organisation (`HimaVolt-project`, `quivo_test`): **ask before touching either.**
- The mockups canvas is shared publicly; only the developer can change that.

**Environment:**
- **Tools:** Node 26.14, pnpm 12.25.1, Supabase CLI 3.5.0 (`pnpm supabase`, logged in and linked to `pasalpal`). Vercel CLI 68.9.0 (logged in and linked to `showroomsystem`; `vercel logs --since 1h --json` reads the live logs). Docker is **not** running.
- **Main packages:** Next 16.5.0, React 19.3.1, Tailwind 4.3.5, @supabase/ssr 0.12.7, @supabase/supabase-js 2.120.0, Vitest 5.1.2, @playwright/test 1.65.2, lucide-react 1.88.0, nepali-date-converter 3.4.2, qrcode 1.5.4, leaflet 1.9.4 (the map, since T28).
- **`.env.local`** (real) and **`.env.development.local`** (test): never commit, never print. Both hold `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` and `SUPABASE_SECRET_KEY`; the test one also `SUPABASE_DB_URL`, `E2E_ADMIN_EMAIL`, `E2E_ADMIN_PASSWORD` and an empty `NEXT_PUBLIC_TURNSTILE_SITE_KEY`. See `.env.example`. `.env.local` has Windows line endings: read it with Node (`util.parseEnv`), not `source`.
- **Test logins** (test database only): `e2e-admin@pasalpal.test` (Super Admin) and `e2e-staff@pasalpal.test` (Storekeeper).
- **Commands:**

  | Command | What |
  |---|---|
  | `pnpm dev` | Dev server on port 3000 (or `pasalpal-dev` in `.claude/launch.json`), on the **test** database: Next reads `.env.development.local` before `.env.local` in dev only. Without that file it would use the real one. `pnpm build && pnpm start` and the `admin:` / `login:` scripts use the **real** one |
  | `pnpm lint`, `pnpm test`, `pnpm build` | Checks. **Use `pnpm build` for type errors** (route types are generated by it). |
  | `pnpm test:e2e` | All Playwright tests (~20 min), on the **test** database, on a production build with its own server on port 3100, beside your own `pnpm dev`. One file: add `batches.spec --project=laptop`. |
  | `SHOTS_DIR=<folder> pnpm test:e2e e2e/product-list.spec.ts --project=laptop` | Also saves laptop/tablet/phone screenshots of the Products page into `<folder>` |
  | `pnpm supabase migration new <name>` | New migration file |
  | `pnpm supabase db push --remote="$SUPABASE_DB_URL" --dry-run`, then `--yes` | Push migrations to the **test** database, before the tests. The address is in `.env.development.local`: read it with Node, check it holds `zvhmoioenkcdthoyfzwg`, never print it |
  | `pnpm supabase db push --remote --dry-run`, then `--yes` | The same for the **real** database. **`--remote` with nothing after it is the real one.** For T27's migration not before T31, after a backup. Both need the developer's OK after the dry run. (With no `--remote` at all the CLI looks for a local database and fails.) |
  | `pnpm admin:create`, `pnpm login:unlock`, `pnpm login:off --email … [--yes]` | Make a Super Admin; unlock a login; switch a login off for good (shows what it would do without `--yes`) |

## 3. Files involved

**Docs:**

| File | What it is |
|---|---|
| `docs/HANDOFF.md` | This file |
| `tasks/todo.md` | Phase 1 tasks T1–T25 with checks and the build order |
| `tasks/todo-phase-2.md` | Phase 2: its parts in order, and part 1's tasks T26–T31 |
| `docs/superpowers/specs/2026-12-12-shops-and-showrooms-design.md`, `docs/superpowers/plans/2026-12-12-shops-and-showrooms.md` | Part 1: the approved design, and the steps of each task |
| `tasks/plan.md` | Architecture decisions and risks |
| `docs/SPEC-draft.md` | The spec, v1.1 |
| `docs/DESIGN-SYSTEM.md` | Tokens, type, components |
| `docs/designs/` | The client's AURA images, the logo sheet, `REVIEW.md` |
| `docs/client-answers-*.md`, `docs/client-questions-2026-12-08.md` | Client answers; 16 open questions with "if unsure" defaults (14–15 added 2026-12-09, 16 on 2026-12-10) |
| `docs/guide-for-prem-sir.md`, `…-ne.md` | Prem Sir's guide in simple English and in Nepali (**bold** = the exact words on screen; change both together); handover-day and domain steps for the developer at the end of the English one |
| `docs/speed-measurements.md` | Every speed measurement, what the Vercel logs showed, and before/after |
| `docs/nepali-check.md` | The Nepali click-through list for the developer (Phase 1; Branches isn't in it) |

**Phase 2 starts from these** (what exists, and what doesn't):

| Already there | Where |
|---|---|
| The agreed rules: people, money split, credit, returns, confirmations | [SPEC-draft.md](SPEC-draft.md) sections 2–4 and 7 |
| Prem Sir's own words on agents and shops | `docs/client-answers-2026-12-04.md`, `docs/client-answers-2026-12-07.md` |
| Drawings | [Branches drawings](https://claude.ai/artifact/HL8RzfcjgL9BBFC4oj4156) for part 1 (approved 2026-12-13). The canvas's `project/DashboardBranches.dc.html` is a dashboard (map, ranking) and not in part 1. Nothing for agents, deliveries, shop money or the shop's own login |
| Branches in the database (T27) | `…_shops.sql`; section 2 "Branches (T27)" |
| Places that hold stock | `locations` in `…_stock.sql`, `…_showroom.sql`. `save_shop()` adds one for a showroom, from the Add branch form |
| Moving stock between places on a slip, with "Send back" | `transfer_stock()`, `src/app/(app)/inventory/transfers/*`, `src/lib/transfers.ts`; in the menu when there are two places. It moves stock only: **no price, bill, signature or "I received it"** |
| Role "Agent"; the keys `shops.manage` (in use since T27, off for agents) and `cash.collect` (still marked Phase 2) | `…_permissions.sql`, `src/lib/permission-rules.ts` |
| Branches list, form and pages (T28, T29) | `src/app/(app)/branches/*`, `src/lib/shops.ts`, `src/lib/validation/shop.ts`, `e2e/branches.spec.ts`; test branches are switched off by `clearTestShops()` in `e2e/test-rows.ts` |
| Suppliers pages: list, form, one page each, private photos. The branch pages copy them | `src/app/(app)/suppliers/*`, `src/lib/purchases.ts`, `src/lib/validation/purchase.ts` |
| Menu item Accounting (`/accounting`), showing "Coming soon" | `src/components/shell/nav.ts` |
| Default agent commission, % of MRP, per product | `products.commission_pct` |
| Patterns to copy: final bills with one cancel; part payments and balance owed | `save_sale()`, `cancel_sale()`; suppliers in `…_purchases.sql` |

**Not there at all:** phone + PIN login, agents' areas and routes, loading and returning goods, bill + delivery slip, shop credit (baki), cash hand-over, commission per agent, returns, mismatch alerts, offline.

**Database** (`supabase/migrations/`: 27 files. The test database has all of them, the real one all but `…_shops.sql`):

| File | What |
|---|---|
| `…_health_check.sql`, `…_auth_lockout.sql` | T2 health check, T4 lockout |
| `…_profiles.sql`, `…_permissions.sql` | T5 staff profiles (`is_super_admin()`), T6 permissions (`has_permission()`; keys include `stock.view`, `stock.move`, `stock.adjust`, `stock.count`, **`purchase.manage`** (Manager and Accountant have it by default)); `feature_switches` (switch for everyone; **Super Admin is never switched off by it**) |
| `20261208050612_audit.sql` | T7 `audit_log` (with `super_admin_only`), `audit_row()` trigger (first argument `'all'` or `'super_admin'`), `stamp_deleted()`, `deleted_items` view |
| `…_catalog.sql`, `…_category_photos.sql` | T8 categories, sub-categories, brands, `pick_or_add_*()`, `category-photos` bucket |
| `20261208063746_products.sql` | T9 products, sizes, `may_set_prices()`, delete rules. **The pattern to copy for new tables.** |
| `20261208071209_product_photos.sql` | T9 product photo columns, `product-photos` bucket |
| `20261208133052_costs.sql` | T11 `product_costs` (Super Admin only) |
| `20261209052242_batches.sql` | T12 `product_batches`, `batch_check()`, `products.expiry_warn_days`, `expiry_batches()` |
| `20261209064741_stock.sql` | T13 `locations`, `stock_movements`, `stock_on_hand`, `move_stock()`, `stock_sizes()`, `stock_piles()`, `stock_delete_check()`, `product_variants.low_stock_at`, **latest `save_product()`** |
| `20261209082021_purchases.sql` | T15 `company_settings` (`suppliers_on`), `may_purchase()`, `suppliers`, `purchase_bills`, `purchase_bill_items`, `supplier_payments`, `supplier_balances`, ledger kind `purchase` + `purchase_item_id`, `save_purchase_bill()`, `cancel_purchase_bill()`, `save_supplier_payment()`, `cancel_supplier_payment()` |
| `20261209134434_scanning.sql` | T17 `find_by_code(code, place)` (security definer, anyone logged in: batch → size → maker's barcode (UPC-A ↔ EAN-13 twins) → product; prices, batches, expiry, `next_expiry`; `on_hand`/batch `qty` only with `stock.view`/`stock.move`; never cost; deleted rows → `match: "deleted"`), `set_maker_barcode(size, barcode)` (needs `products.edit`, only a size with no barcode, refuses our own codes) |
| `20261209105319_barcodes.sql` | T16 `company_settings.print_a4_on/print_58_on/print_80_on` (A4 and 80mm on), `code_is_final()` (codes of products, sizes, batches can't change and those rows can't be really deleted, even by the owner), `label_items()` (needs `barcodes.print` only) |
| **`20261209155238_showroom.sql`** | T23a: counter permissions to Phase 1 + `sales.expired`; `company_settings.sales_vat_on`; `locations.selling_on/vat_on`, place **Showroom**, places readable by everyone, switches Super Admin only; `stock_transfers`, `stock_transfer_items`, `stock_movements.transfer_item_id`, reason `sold`; **latest `stock_movement_check()`** (`use_transfer`, `use_counter`); `transfer_stock()`; **latest `stock_sizes(place, all)`**; `stock_transfer_list()`, `stock_transfer_lines()` |
| **`20261209165253_sales.sql`** | T23b: `best_price()`, `sales` / `sale_items` / `sale_payments` (final, `sale_is_final()`, RLS own sales or Cancel sales / Super Admin), ledger `sale_item_id` + `stock_movements_sale_check`, `counter_items(place)`, `save_sale(p)`, `stock_movement_list()` with `sale_id`, `sale_code` |
| **`20261210053201_sales_receipt.sql`** | T23c: company details on `company_settings`, `sales.discount_pct`, `cancel_sale(id, reason)` (latest in `20261212100000`), **latest `save_sale()`** |
| **`20261210062506_sales_dashboard.sql`** | T24: `sales.view_own`, `sales.view_all`, **latest sales read policy**, `sales_summary()` |
| **`20261210073123_alerts.sql`** | T25: `company_settings.sales_alert_at`, `stock_alerts` + `refresh_stock_alert()` and its two triggers, `alert_reads`, `mark_alerts_read()`, `alerts_for()`, `my_alerts()` |
| **`20261210081751_write_offs.sql`** | T14: `write-off-photos` bucket, `write_offs` (+ `write_off_is_final()`, `may_see_write_offs()`), `stock_movements.write_off_id`, `post_write_off()`, `request_write_off()`, `decide_write_off()`, `withdraw_write_off()`, `write_off_piles()`, `write_off_list()`, `stock_movement_list()` with `write_off_id`, `write_off_code`, `alerts_for()` / `my_alerts()` (kind `writeoff`; columns `ref_id`, `ref_code`, `detail`) |
| **`20261210090149_stock_counts.sql`** | T18: `stock_count_code_seq`, `stock_counts` (+ `stock_count_is_final()`), `stock_count_lines` (+ `stock_count_line_check()`, generated `difference`), `may_see_counts()`, `stock_movements.count_line_id`, `start_count`, `count_line`, `remove_count_line`, `post_count`, `send_count`, `decide_count`, `take_back_count`, `cancel_count`, `stock_count_list`, `stock_count_lines`, `stock_count_missing`, `count_items`; **latest `stock_movement_list()`** (count id and code) and **latest `alerts_for()` / `my_alerts()`** (kind `count`) |
| **`20261210102544_price_list.sql`** | T19: `price_list_link` (one row: `token`, `is_on`; no grants, RLS on, logged Super-Admin-only), internal `price_list_rows(boolean)`, `price_list_items()` (`pricelist.view`), `public_price_list(token)` + `public_price_company(token)` (anon, live token only), `price_link()` (token hidden from staff while off), `set_price_link(on, new_token)` (Super Admin; a new token also switches it on) |
| **`20261211090000_dashboard.sql`** | T20: `profit_by_product(from, to, place, limit)` → jsonb `{sales, cost, profit, no_cost, top[]}`; **Super Admin only** (`not_allowed` for everyone else, anon has no execute); worked out like `sales_summary()` (line share after discount and VAT, today's cost, cancelled and no-cost lines left out). `bad_limit` outside 1–50 |
| **`20261211093000_display.sql`** | T21: `profiles.lang` (`en`/`ne`, default `en`) and `profiles.calendar` (`bs`/`ad`, default `bs`); `set_my_display(p_lang, p_calendar)` is **security definer**, changes only the caller's own active row (null = keep), `authenticated` only. The change log records both columns. |
| **`20261212100000_one_company_stock.sql`** | One stock: "Main warehouse" → **Company** (sells), the Showroom's stock moved on a slip and the Showroom retired; **latest `cancel_sale()`** (a bill from a retired place goes back into Company). The PGlite file puts the two places back for the older checks |
| **`20261213062010_shops.sql`** | T27, **test database only until T31**: shops and their papers, `save_shop(p)`, `set_shop_active(id, on)`, **latest `deleted_items` view**, "Add and edit shops" in use (off for the Agent role) |
| `supabase/checks/pglite-run.mjs` | Not a migration: the PGlite harness that runs every migration and the SQL checks (**854**; it stubs `storage.objects` since T14). How to run it is at its top. **Add each task's checks here.** |

**App code:**

| File | What it does |
|---|---|
| `src/app/globals.css` | All design tokens |
| `src/components/shell/*` | Side menu, top bar, phone nav, language switch; **`nav.ts`** is the menu data (with `permissions` to hide links; "Stock" needs `stock.view`/`stock.move`; "Purchase" and "Suppliers" need `purchase.manage` and are hidden when the suppliers switch is off; **"Barcodes" needs `barcodes.print` (T16)**); `gate.tsx` hides links; `popover.ts` places the shell's menus |
| `src/components/coming-soon.tsx` | Page header, `PageSkeleton`, "Coming soon" |
| `src/components/number-card.tsx` | The number cards, `tone` green / blue / sand / sage (soft colours since 2026-12-10); with `href` a card is a filter |
| `src/components/expiry-badge.tsx` | Expired / Expiring soon / days-left badge |
| `src/components/type-or-pick.tsx` | Type-or-pick box (find or add a category/brand/…) |
| **`src/components/select.tsx`** | The themed dropdown. Use it for every new dropdown, never a bare `<select>`. Options may carry a `photo` (product picture). |
| **`src/components/floating.ts`** | `openBeside()`: puts any dropdown list in the top layer |
| `src/components/photo-picker.tsx` | Photo card for **categories** (online search, upload, remove); exports `shrinkPhoto()`, which products, branches and write-offs use too |
| **`src/components/more.tsx`** | `More`: the folded part of a form (products, branches); opens by itself when a box inside has a mistake |
| **`src/components/spot-map.tsx`** | `SpotMap`: the small Leaflet map, to place a branch on or to look at (section 2 "Branches pages (T28)") |
| **`src/components/place-search.tsx`**, **`src/lib/place-search.ts`** (+ `.test.ts`) | T29: the search box above the form's map, and Photon's answer as a short list |
| **`src/app/(app)/branches/*`** | T28: `page.tsx` (number cards that filter `?show=showroom\|external`), `shop-list.tsx` (search, table, phone rows), `shop-form.tsx` (add and edit), `shop-ui.tsx` (`KindLabel`, `ShopStatus`, `ShopClosed`), `actions.ts` (`saveShop`), `new/`, `[id]/edit/`. T29: `[id]/page.tsx`, `[id]/documents.tsx`, `[id]/switch-shop.tsx`; in `actions.ts`: `addShopDocument`, `removeShopDocument`, `switchShop` |
| **`src/lib/shops.ts`**, **`src/lib/validation/shop.ts`** (+ `.test.ts`) | Loaders and upload (server); the form's checks, map numbers, order of the list |
| `src/components/switch-list.tsx` | On/off switch rows |
| `src/app/(app)/[...slug]/page.tsx` | "Coming soon" for every menu page not built yet |
| **`src/app/(app)/inventory/stock/*`** | T13 Stock page: `page.tsx` (number cards that filter `?show=low|out|in`, the workspace, Recent Stock Movements), `stock-workspace.tsx` (Stock in / Stock out form and the stock list; each row's in/out buttons fill the form), `stock-ui.tsx` (`qtyText`, `StockBadge`, `MovementTable`, `stockValueNote`; also used by the Products page), `actions.ts` (`moveStock`) |
| `src/app/(app)/inventory/categories/*` | Categories page, one category, brands, `actions.ts`, `catalog-ui.tsx` (`ConfirmDialog`, `Note`, tiles, lists) |
| **`src/app/(app)/inventory/products/*`** | `page.tsx` (Inventory-mockup page with its stock cards, chart and movements), `product-browser.tsx`, `product-table.tsx` (List view; exports `Photo`, `Status`, `priceText`, `searchProducts`), `new/`, `[id]/` (`page.tsx`, `delete-product.tsx`, **`batches-card.tsx`**), `actions.ts` (`saveProduct`, `deleteProduct`), **`batch-actions.ts`** (`saveBatch`, `deleteBatch`), **`product-form.tsx`** (the add and edit form), **`product-photo.tsx`** (the tap-to-add photo box, also on the branch form), `product-ui.tsx` |
| `src/app/(app)/inventory/expiry/page.tsx` | T12 Expiry Alerts page: number cards that filter (`?show=expired|soon|all`), a table, phone list cards. With the Stock page, **the model for a page with no mockup.** |
| `src/app/(app)/inventory/photo-actions.ts` | Photo search, choose, upload, remove |
| **`src/app/(app)/settings/page.tsx`, `company-switches.tsx`, `actions.ts`** | Settings → General: company switches in groups (Purchase: suppliers; **Printers**: A4, 80mm, 58mm), Super Admin changes them (`setSuppliersOn`, `setPrinterOn`), staff see them read-only |
| **`src/app/(app)/inventory/barcodes/*`** | T16 Barcodes page: `page.tsx` (access, printers, items chosen from `?code=`, `?size=`, `?bill=`), `label-workspace.tsx` (cards, pick list, counts, printer `Select`, preview, print portal), `label-sheet.tsx` (`BarcodeSvg`, `A4Sheets`, `RollLabels`, `pageStyle`). |
| `src/app/(app)/settings/settings-ui.ts` | `printerRows()`: the printer rows, shared by the switches (client) and the read-only view (server) |
| **`src/app/(app)/purchase/*`, `src/app/(app)/suppliers/*`** | T15 pages: bills list, `new/bill-form.tsx` (item rows, live totals), `[id]` (cancel, "Use as my cost"); suppliers list, form, `[id]` (payments, delete). Shared bits: `suppliers/supplier-ui.tsx` (`rs`, `dayLabel`, `BalanceText`, `PurchaseCards`, `BackLink`…), `purchase/bill-ui.tsx`, `purchase/reason-dialog.tsx` |
| **`src/app/(app)/inventory/transfers/*`** | T23a Stock Transfer, in the menu when there are two or more places (T30): `page.tsx` (list), `transfer-ui.tsx` (`TransferTable`, `Route` "A → B"), `new/page.tsx` + `new/transfer-form.tsx` (from, to, item boxes with size → pile → qty; copies the purchase bill form; `?from=&to=&size=` start it), `[id]/page.tsx` (slip, expiry badges, "Send back"), `actions.ts` (`saveTransfer`) |
| **`src/components/place-picker.tsx`** | T23a: the place dropdown (like the mockups' "Main Store" box); takes each place's address, made on the server. `big` is the counter's large one (T30) |
| **`src/lib/counter-place.ts`** (+ `.test.ts`) | T30: which place the counter opens on, and the cookie's name |
| **`src/lib/transfers.ts`, `src/lib/sales.ts`, `src/lib/pictures.ts`** | T23a slip loaders (`loadTransfers()` also fills each slip's `items`); `salesVatOn()`, **`loadCounterItems(place)`** T23c's `loadCompany()`, `loadSales()`, `loadSale()`, `receiptOf()`; pictures for every product list, plus **`loadItemPreviews()`** (a list's items with names and pictures; the item rows are read as the person, so RLS decides) |
| **`src/app/(app)/pos/*`** | T23b counter: `page.tsx` (access, selling places, `?place=`, `?code=` from the scan card's Sell), `counter.tsx` (grid, search box that USB scanners type into, `CameraView`, `BillPanel`, `BillLineRow`, `PayDialog`, `ExpiredDialog`, phone bottom bar), `actions.ts` (`sell()`, `refreshCounter()`, error names → `pos.errors`) |
| **`src/lib/sale-rules.ts`** (+ `.test.ts`) | The counter's rules, the same as `save_sale()` (see section 2 "Sales"); `parsePct()` since T23c |
| **`src/lib/receipt-rules.ts`** (+ `.test.ts`), **`src/components/receipt.tsx`** | T23c receipt data, line text, periods, printer order; the printed receipt and its print portal (section 2 "Receipts") |
| **`src/app/(app)/sales/*`** | T24 dashboard (`page.tsx`, `dashboard-ui.tsx`); T23c bill list (now `bills/page.tsx`), one sale (`[id]`: Print again, Cancel), `actions.ts` (`cancelSale`) |
| **`src/app/(app)/reports/*`, `src/app/p/*`, `src/components/price-list/*`** | T19: Reports Overview (`reports/page.tsx`), the price list page + Prem Sir's link controls + actions + Excel route (`reports/price-list/`); the public page, its Excel route and the 404 "not available" page (`p/price-list/`); the shared view and A4 print sheet |
| **`src/lib/price-list*.ts`** | T19: `price-list-rules.ts` (discount, deals, filters, grouping, Excel rows, file name; tested), `price-list.ts` (loaders; the public one works without a login), `price-list-xlsx.ts` (the `.xlsx` download) |
| **`src/app/(app)/page.tsx`, `src/app/(app)/dashboard-ui.tsx`, `src/lib/dashboard.ts`** | T20: the dashboard at `/` (copies `project/Main.dc.html`). `page.tsx` decides what each person sees and loads it in parallel; `dashboard-ui.tsx` has `BoxRow` (mockup widths when a row is full, even split otherwise), `ProfitTable`, `PlacesTable`, `TopTiles`, `StockAlerts`, `ExpiringList`, `WaitingBox`; it reuses `Panel`, `SalesChart`, `RecentSales`, `PaymentMethods` from `sales/dashboard-ui.tsx`. `dashboard.ts`: `loadProductProfit()` (null unless `canSeeCosts()`). `pctOnCost()` in `src/lib/profit.ts`. Messages: `dashboard.*` in both files (`page.welcome` / `welcomeText` removed). Test: `e2e/dashboard.spec.ts` |
| **`src/lib/supabase/proxy.ts`, `src/lib/auth-rules.ts`** | T19: `isOpenPath()` lets `/p/price-list/` through logged in or not; the proxy checks a public token and rewrites a dead one to the 404 page |
| **`src/lib/dashboard-rules.ts`** (+ `.test.ts`) | T24 periods before, chart points, shares, axis labels |
| **`src/components/shell/notifications.tsx`** | T25 the bell (laptop top bar and phone header): number, list, Mark all read, refresh on open / tab back / every 5 min |
| **`src/lib/alert-rules.ts`** (+ `.test.ts`), **`alerts.ts`**, **`alert-actions.ts`** | T25 rules, loader, server actions (section 2 "Alerts in the bell") |
| **`src/app/(app)/inventory/write-offs/*`** | T14: `page.tsx` (cards, list, Prem Sir's loss list), `write-off-ui.tsx` (`WriteOffStatus`, `WriteOffTable`, `itemLine`, `batchLine`), `new/page.tsx` + `new/write-off-form.tsx` (place → pile → qty, reason, note, photo; `?batch=&reason=` / `?place=&size=` start it), `[id]/page.tsx` + `[id]/decide.tsx` (`Decide`, `Withdraw`), `actions.ts` (`askWriteOff(FormData)`, `decideWriteOff`, `withdrawWriteOff`) |
| **`src/lib/write-off-rules.ts`** (+ `.test.ts`), **`src/lib/write-offs.ts`** | T14 rules (form check, decision check, loss at cost, Nepal day) and loaders (list, one with a signed photo link, piles per place, photo upload/remove) |
| **`src/app/(app)/inventory/counts/*`** | T18: `page.tsx` (cards, list), `count-ui.tsx` (`CountStatusBadge`, `CountTable`, `ReviewTable`, `MissingList`, `DiffCell`), `new/` (`page.tsx`, `start-form.tsx` with `failText()`), `[id]/page.tsx` (count screen while open, else banner + review + Decide / Take back), `[id]/count-screen.tsx` (the blind scan screen and its save queue), `[id]/count-actions.tsx` (`CancelCount`, `SendCount`, `Decide`, `TakeBack`), `[id]/review-body.tsx`, `[id]/review/page.tsx`, `actions.ts` |
| **`src/lib/count-rules.ts`** (+ `.test.ts`), **`src/lib/counts.ts`** | T18 rules (code matching, the optimistic queue, totals, value at cost, decision check) and loaders (section 2) |
| `src/app/(app)/settings/summary-time.tsx` | T25 Super Admin's "Daily sales summary appears" dropdown (saves on change; action `setSummaryTime`) |
| `src/app/(app)/settings/company-details.tsx` | T23c Company details form (Super Admin) |
| **`src/components/item-preview.tsx`** | `ItemSummary`, `ItemPictures`, `itemName`: what a slip, bill or sale holds, for list rows |
| **`src/lib/validation/transfer.ts`** | `checkTransfer`, `isEmptyTransferRow`, `pileKey` (tested) |
| `src/app/(app)/settings/settings-ui.ts` | Also `salesRows()`, `placeRows()`, `parsePlaceKey()` (`place:<id>:selling_on`); actions `setSalesVatOn`, `setPlaceSwitch` |
| **`src/components/scanner/*`** | T17, also used by the counter and counts (`CameraView`, with `autoStart`; the scan card has **Sell** → `/pos?code=…` for people with "Make sales" when the size has a price): `scan-panel.tsx` (`ScanPanel`: camera + code box a USB scanner types into, result, recent scans, "Add this barcode to a size"), `camera-reader.ts` (`getDetector()`: built-in `BarcodeDetector` or the `barcode-detector` package with its `.wasm` from **`public/zxing/`**; `openCamera`, `cameraProblem`, `scanFeedback` beep), `scan-card.tsx` (the result card), `reader-file.test.ts` (the served `.wasm` matches the package: **after updating `barcode-detector`, copy the new file**, the test says how) |
| **`src/lib/scan-rules.ts`, `scan.ts`, `src/app/(app)/scan/*`** | T17: `tidyScan`, `isOurCode`, `acceptScan` (same code ignored for 1.5 s, sliding while in view), `cardExpiry` (tested); `findByCode()`, `scanAllowed()`; the `/scan` page and actions `scanCode`, `findSizes`, `addMakerBarcode`. Top bar `ScanButton` (sheet) in `shell/top-bar.tsx`; phone header Scan link in `phone-nav.tsx`; Stock page takes **`?move=in|out&size=<id>&batch=<id>`** to start its form |
| **`src/lib/code128.ts`, `label-rules.ts`, `labels.ts`** | T16: Code 128 encoder (tested; a test checks the symbol table), label maths (A4 geometry, rolls, `printersOn`, `defaultCount`, `checkCount`, `labelPrices`, `sortLabelItems`; tested), server loaders `loadLabelItems()`, `loadPrinterSwitches()` |
| **`src/lib/purchases.ts`, `purchase-rules.ts`, `validation/purchase.ts`** | T15 loaders (server), totals and VAT maths, form checks (both tested) |
| `src/app/(app)/settings/staff/*`, `permissions/*`, `records/*` | T5–T7 pages. `staff-ui.tsx` has the shared button classes. `records/actions.ts` has `RESTORABLE`; `records/page.tsx` names log lines (`rowLabel`, `showValue`). |
| `src/lib/auth.ts`, `auth-rules.ts` | `getCurrentUser()`, `requireSuperAdmin()`, login paths |
| `src/lib/permissions.ts`, `permission-rules.ts` | `can(key)`, the 3-layer rule |
| `src/lib/audit.ts`, `audit-rules.ts` | Reading the log and Deleted items; names for log lines: `loadNames()` (people, roles, catalog, places, suppliers, branches and their papers); `fieldKey()` (a branch's `is_active` reads "Status", not "Login") and `addRecordNames()` (only the bills, slips and sales the shown rows mention, found by `recordIdsIn()`) |
| `src/lib/catalog.ts`, `catalog-rules.ts` | Reading categories/sub-categories/brands; name rules |
| **`src/lib/products.ts`** | `loadProducts()`, `loadProduct()`, `productCounts()`, `priceRange()`, `listed()` |
| **`src/lib/batches.ts`**, **`src/lib/expiry.ts`** | `loadBatches()`, `loadExpiryList()`, `nepalToday()` (server only); expiry rules and BS/AD date text (tested) |
| `src/lib/profit.ts`, `src/lib/costs.ts` | Profit on cost maths (tested); `canSeeCosts()`, `loadCosts(ids)`, `loadAllCosts()` |
| **`src/app/login/turnstile.tsx`, `turnstile-config.ts`** | The Cloudflare check on the login page; the public site key (empty = check off) |
| **`src/lib/supabase/max-rows.ts`** | `MAX_ROWS` (a test checks it matches `supabase/config.jsonc`) and `warnIfCut()` for reads that expect every row |
| `src/lib/stock.ts`, `src/lib/purchases.ts` | Also: `loadPlaces()` / `loadPlaceNames()` share one read per page load; `loadOwedToSuppliers()` is the Dashboard's supplier total in one read |
| `scripts/switch-off-login.mts`, `vercel.json` | `pnpm login:off`; the Mumbai region |
| **`playwright.config.ts`**, `.env.example` | Tests always load `.env.development.local`, stop without it, and start their own production build on port 3100 |
| `src/lib/scan.ts`, `src/lib/scan-rules.ts` | Also: `findByCode()` asks every place; `stockByPlace()` (tested) gives the card one stock line per place |
| **`src/lib/product-rules.ts`** | `UNITS`, `bestPrice`, `rsToPaisa` / `paisaToText`, `discountPct`, `compareSizes`, `unitFromSize` (all tested) |
| `src/lib/product-filters.ts` | Products page filters in the address (tested) |
| `src/lib/validation/product.ts`, `batch.ts`, `stock.ts` | Form checks → database payloads (tested). `checkProduct(…, { stock: true })` also returns each new size's first stock |
| **`src/lib/stock.ts`**, **`src/lib/stock-rules.ts`** | Stock reading (server) and stock maths (tested); see section 2 |
| `src/lib/photo-search.ts`, `photo-rules.ts` | Openverse search, saving photos to our buckets, `photoUrl()` |
| **`src/lib/dates.ts`** (T21, tested) | `Cal`, `Dates = { lang, cal }`, `formatDay`, `formatDayShort`, `formatWhen`, `monthLabel`, `monthStart`, `addMonths`, BS picker maths `bsYears`/`clampBs`/`pickBs`/`bsPicker`; dates outside the BS table (before 1943 / after 2033 AD) show as AD text instead of crashing |
| `src/lib/i18n-server.ts`, `i18n-actions.ts`, `display-rules.ts`, `src/components/shell/display-sync.tsx`, `language-switch.tsx` (T21) | `getDates()` (cookies), `setDisplay` / `syncDisplay` (Server Actions), the menu's two groups |
| `src/components/bs-date-input.tsx`, `date-input.tsx` (T21) | The BS picker and the wrapper that gives AD people the normal date box |
| `src/lib/format.ts`, `nepali-date.ts` | Rs lakh/crore, `moneyCard()`; BS/AD, fiscal year, `formatWhen()` ("23 Mangsir 2083, 12:50" in Nepal time) |
| `src/lib/i18n*.ts`, `src/messages/en.json`, `ne.json` | Labels in both languages (`fill()` for `{blanks}`); a test checks both files have the same keys |
| `src/lib/supabase/*`, `src/proxy.ts` | Supabase clients (`createClient`, `createAdminClient(actorId)`), session refresh |
| `e2e/*.spec.ts`, **`e2e/test-rows.ts`** | Playwright: login, staff, permissions, records, catalog, products, product-list, costs, batches, stock, **purchases** (+ list row names), **barcodes**, scan, **branches** (T28: add on laptop and phone, edit with a photo, used name, the phone's location, the map, showroom only by Super Admin), **transfers** (T23a, with its own showroom since T30: slip there and back, place picker, no "Sold" at the showroom, phone width with a long name, the menu line with two places and with one; + list row names), **counter** (T23b: USB-style scan + Enter twice, 5 Harpic = Rs 680 with "10 days left", unknown code, expired asks for a reason, cash Rs 1,000 → Rs 320, Sell, stock −5 FEFO, "Sale · S…" lines; maker's barcode in lower case, tile tap, **10% discount**, mixed cash + eSewa with change, customer; phone bottom bar and sheet; `SHOTS_DIR` saves `counter-laptop/pay/phone/phone-pay.png`), **sales** (T23c: Sell prints at once (`window.print` replaced by a counter), receipt text and QR, Print receipt, Open sale; sale page batches and COPY; list row; Scan sheet opens the sale; cancel puts stock back and "Sale cancelled" lines; company details on the receipt (restored after); phone width; `SHOTS_DIR` saves `receipt-80mm.pdf` and screenshots) (with `SHOTS_DIR` it also saves screenshots and the printouts as `labels-a4.pdf` / `labels-80mm.pdf`). `clearTestRows()` **empties test stock first** and **settles and deletes "E2E …" suppliers** (a product with stock can't be deleted). `logInAsStaff()` (one-time link) and `setStaffSwitch()` are copied in `costs.spec.ts` and `batches.spec.ts`; `costs.spec.ts` also logs staff in through the API to prove RLS. `test-rows.ts` has the shared `clearTestRows(db)` (since T14 it also **withdraws waiting write-offs on test products**; since T18 it **cancels or refuses test counts** left open or waiting). **`counts.spec.ts`** (T18): start a count of the test shelf, USB-style scans (maker's barcode in lower case, typing with no box focused), typed number, "Which batch?", batch-label scans, blind (no "Books"), unknown code, review vs books and "Not counted", send → stock unchanged, the bell, Prem Sir's value at cost, approve → stock corrected and "Count · SC…" on the Stock page, take back + send again + refuse, Prem Sir's own all-match count, phone width + cancel. **`write-offs.spec.ts`** (T14): ask with a photo (drawn on a canvas in the page), the bell, approve, loss Rs 200 at a Rs 50 cost, refuse, withdraw (accepts the `confirm()`), the Expiry page button, closed without permission, phone width. **`alerts.spec.ts`** (T25) writes ledger lines with the secret key, opens the bell, checks one alert / clears / click / Mark all read / staff without stock permissions / the Settings time (put back afterwards) / `?day=`. |

**Outside the repo:**
- **Approved mockups:** [PasalPal screen mockups](https://claude.ai/artifact/Koubg8e8NmMQWxavVC8teR). Files `project/Inventory.dc.html` (T10; has "Recent Stock Movements", "Stock Alerts", "Inventory Stock Overview"), `ProductCategories.dc.html` (T8), `Main.dc.html` (Dashboard), `SalesDashboard.dc.html`, `DashboardBranches.dc.html`, `BrandBoard.dc.html`. Read them with the artifact tools (`list_files`, `read_file`). **There is no Stock page mockup:** check the mockups first, then copy the nearest look (the Expiry page did this with the Products page's cards and table).
- **Branches drawings (T26, approved):** [PasalPal Branches drawings](https://claude.ai/artifact/HL8RzfcjgL9BBFC4oj4156), private to the developer. Read its pictures with `read_file`: `img/<screen>-laptop.webp` and `img/<screen>-phone.webp`, where the screen is `list`, `form-own`, `form-own-more`, `form-ext`, `form-ext-more`, `own`, `ext` or `pos`.
- **GitHub:** `himavolt3569-design/showroom-system`, branches `main` and `legacy-v0`. `phase-2-shops` (pushed after T30).
- **Supabase dashboard:** project `pasalpal`, Mumbai.
- **AI memory notes:** `~/.claude/projects/-home-praashon-Projects-showroom-system/memory/`.

## 4. What changed

- **T22, 2026-12-11:**
  1. The developer chose to stay on showroomsystem.vercel.app in the current Vercel account. The server moved from Washington to Mumbai.
  2. **Measured before fixing:** counted database calls per page, timed the live pages, then read temporary log lines. The Dashboard overloaded the database when several heavy pages loaded at once. Details: [speed-measurements.md](speed-measurements.md).
  3. **Code audit:** 6 findings, fixed one at a time (table in section 2).
  4. **Login check:** Supabase's own "count wrong passwords" hook needs the Team plan, so the developer chose Cloudflare Turnstile and put the secret key in Supabase.
  5. **Dashboard:** fewer, lighter database calls; the numbers on screen did not change. Cold starts need no fix.
- **T22, 2026-12-12:**
  1. **Prem Sir's login** made by the developer; its email had a typo and was corrected on Settings → Staff.
  2. **Nepali check** done by the developer; the guide written in Nepali with the exact words on screen.
  3. **Scan bug found on a real phone:** the card said 225 in stock (the warehouse) while the counter had 0 (the Showroom). Fixed.
  4. **The developer gave a second Supabase project for tests.** The tables were set up there with the normal migrations; the tests and `pnpm dev` now use it.
  5. **The real database was emptied:** backup, rehearsal on the test database, the list shown to the developer, their yes, then one all-or-nothing SQL step plus removing old logins and photos. Checked afterwards: it matches a new system, and the "never delete" guards are on.
  6. **Sale page overflow** on small phones, and the top bar at 1024px: fixed (`851f9f8`).
  7. **One company stock** (`9037de1`): the developer found 45 chocolates "in stock" that the counter couldn't sell. Planned together, written as a short design, built on the test database, then applied to the real one (empty, so nothing moved).
  8. **Stock on the Add Product page**, so a new product can be sold as soon as it is saved. No database change.
  9. **A simpler Add Product page:** 18 boxes down to 8, optional ones under "More", one photo box at the top, no online photo search. The edit page is the same form. Both guides for Prem Sir follow it.
  10. **The whole e2e set was run in one go**; one test's time limit was too short and was fixed (`48a1a88`). `docs/screenshots/` (old proof shots, never in git) was moved to the developer's trash.
  11. **Phase 1 building closed.** The database checks were run again: 769 passed.
- **Phase 2, 2026-12-12:** the developer picked **shops and showrooms** first, with sending stock to an own showroom, and chose **one shop list linked to a stock place** (`shops` + `locations`) over putting everything in places. Design approved and plan written.
- **T26 and T27, 2026-12-13:**
  1. **Drawings** made from the app's own components and approved as they were. On the counter, the large place name is itself the picker.
  2. **The database.** Two changes from the plan: a waiting write-off is named before leftover stock (those pieces can't be sent back), and the tables are locked counts → write-offs → stock, the order approving uses.
  3. **Records** shows a branch by name, with "Status: On → Off" (the plan had missed it).
  4. **"Add and edit shops" is in use**, and off for the Agent role.
  5. Tried on the test database as its admin: 24 times a slip and a switch-off at the same moment; one always won and no stock was lost.
- **T28, 2026-12-13 (`fc54656`):** the Branches list and form, as drawn, then the map. The menu line shows only with "Add and edit shops". No database change. **Made without asking (easy to change):**
  1. On the Add form **no type is picked at first**: it can't be changed later and names are never freed, so a wrong tap would stay for ever. Someone who isn't Super Admin sees "External shop" as plain text.
  2. If the photo fails, the branch is still saved and its edit page says so.
  3. A saved photo can be changed, not removed (as for suppliers).
  4. The map (the developer's idea) opens on all of Nepal, has no place search, and the mouse wheel scrolls the page, not the map.

- **T29, 2026-12-13 (`62b7b24`):** one branch's page, as drawn, with the small map added (the developer's choice). After adding a branch its page opens, and the list opens it too. The developer tried it and said it works.
  1. **The developer found the map stuck:** it now drags and zooms, and the form has a place search. No new package.
  2. `?to=` on the transfer form came forward from T30, or "Send stock" could have started with the wrong showroom.
  3. **Made without asking (easy to change):** a paper opens in a new tab; Switch on doesn't ask first; a showroom that is off hides its numbers but keeps its last slips; "Last slips" looks through the newest 100 slips of all places.
  4. No database change.
- **T30, 2026-12-13 (`5eb20b1`):** as planned, and the counter's top row as drawn. The whole story is an e2e test: add a showroom, send 20, sell 1 there, Company has 20 fewer and the showroom 19, the counter remembers it, Switch off is refused with 19, send them back, off. The developer has not clicked through it yet (as far as this session knows).
  1. **One change from the plan:** the device remembers only a place somebody picked, not the one it fell back to.
  2. **Found by looking at the pages with a long showroom name on a 360px phone:** the Stock page (372px) and New transfer (501px) were too wide. Fixed in the place dropdown and both forms.
  3. The Stock Transfer subtitle said "from the warehouse to the showroom"; it says Company now. The Dashboard's "More branches come in Phase 2" line is gone.
  4. No database change.
  5. **After the commit (developer's yes):** the counter asks before another place empties a bill. The map fix in section 5 came with it.

**Earlier tasks (T1–T21, T23–T25):** what each gave is in section 2, the developer's answers are in [todo.md](../tasks/todo.md), and the full session notes are in git at `e30d859`.

**Decisions still standing (made without asking; easy to change if the client asks):**
- **T14:** Made without asking (easy to change): **a waiting write-off holds its quantity** (a second request may take only what's left); the photo is stored at 800px WebP under `<person id>/<time>-<random>.webp` and a failed request removes its unused photo; the loss is at **today's** cost; "this month" on the cards is the BS month of the decision; Withdraw asks with the browser's own `confirm()`; the bell's write-off alert uses the sand card colours.
- **T25:** the bell lists the newest **30** (the number counts all); it refreshes when opened, when the tab comes back and **every 5 minutes**; a click marks that alert read; expiry alerts are **per batch over every place** (not per place); summaries only for days with a non-cancelled bill; a stock alert's time shows, expiry and sales show their date instead; old read rows are never cleaned up; summary times are half-hours from 12:00 pm.
- **T23a:** transfer slips can't be cancelled (send back instead); VAT switches are Super Admin only; a product with no photo shows its category's photo. (The separate Showroom stock was replaced by one company stock.)
- **Product form (2026-12-12):** cost, "sold by" and stock stay in front, **expiry date is under "More"** (move it to the front if most of his products expire); the stock box shows only for a size that isn't saved yet (more of a saved size goes through Inventory → Stock); typing 0 means none; the stock part failing keeps the product and says so (not tried in a browser).
- **T9:** the product form copies the Add Staff form (no mockup); discount isn't stored (MRP and selling price are); commission % is per product (per-agent % is Phase 2); no automatic photo for products; a size picked from a sub-category is saved as text; a failed save still uses up a product number.
- **T10:** the header dropdown filters by **brand**; number cards are Products / No price (Sales/Customers/Profit belong to the Dashboard). Since T13 the cards show stock, as the mockup.
- **T11:** cost is **per size**; no profit column on the Products list; clearing a cost sets it to null (old values stay in the log); a cost above the selling price is allowed (red "Loss"), 0 is refused.
- **T12:** batches can be added by **"Add and edit products" or "Move stock"**; a batch number is required, expiry and warranty optional; the expiry date is typed as **AD** (the packet's date) with BS shown under it; the Expiry page shows expired + expiring soon by default; a removed size or product keeps its batches (hidden with it).
- **T13:** stock out picks the pile (batch or "no batch"), preselected when there is one; product cards show **"Stock: N"** (all sizes added, as the mockup) instead of code · sizes; the Products page's **Low Stock Alerts** counts low + out and opens the Stock page's Low filter; **Stock value for Prem Sir is at cost** (sizes with no cost are left out, the card says how many); the chart shows units by category (top 5), green = sizes above their level, orange = low.

## 5. What failed + why

These are also the **rules** for new work.

| What failed | Why, and the rule now |
|---|---|
| **T29's map sometimes stayed put when a place was picked** (found by an e2e run after T30) | Leaflet ignores `setView()` while a zoom is still running (about ¼ second), without an error. Fixed in `spot-map.tsx`: it goes when the zoom ends. **Rule:** a test that fails once after passing may be a real timing bug; reproduce it before running it again. |
| **T30: pages too wide for a phone, only with a long place name** | A flex child holding a dropdown had no `min-w-0`, and stacked form grids had no `grid-cols-1` (the T16 rule again). Short names hid it. **Rule:** check phones at 360px with a long name; `transfers.spec.ts` does now. |
| **T30: "Send stock" seemed stuck on "Saving…" in one e2e run** | It was saved; the answer took 14 s because the test database (Sydney) was slow that minute, and the test waited 15. **Rule:** look at the request times in the trace before blaming the code; a save that redraws a page gets 45 s. |
| **T29: the map felt stuck** (the developer found it) | The mouse wheel was switched off, dragging was off on the branch's page, and on the form the drag limit was exactly the first view, so a drag snapped back. **Rule:** try a map by hand (drag, wheel, buttons), and give `maxBounds` room around the first view. |
| **T29: a button ran off a 360px phone in Nepali, and the width check said all was well** | On a test phone `window.innerWidth` grows with a page that is too wide, so `scrollWidth <= innerWidth` is always true. **Rule:** compare with `document.documentElement.clientWidth`, and look at the Nepali phone picture. `branches.spec.ts` is right now; **`counts.spec.ts` and `write-offs.spec.ts` still have the old check** (fix in T31). |
| **T29: a photo of a paper could be too big to send** | Next stops a form at 1 MB in all, the same as the bucket's limit for the file alone. **Rule:** keep a file sent through an action at or under 1,000,000 bytes and check it in the browser first. |
| **T29 e2e: "Switch off" wasn't there** | An earlier test's clean-up had already switched the shop off. **Rule:** a test sets its own starting state. |
| **T29: a Nepali screenshot run hung** | Not fully traced: the script changed only the `lang` cookie, which the app puts back to match the profile. Setting the profile too fixed it. **Rule:** set the language with `set_my_display()`, and set it back at the end. |
| **T29: a write-off test couldn't find "Refuse"** | `pnpm dev` and the tests share one test admin login. Someone switched it to Nepali for 14 seconds in the app while the test ran. **Rule:** don't change the language in `pnpm dev` during an e2e run. If a button "isn't there", look at the language in the trace and the change log first. |
| **A showroom left on breaks other tests** | They expect one place. **Rule:** name test branches "E2E …" and switch them off at the end (`clearTestRows(db)`). One you add by hand: use Switch off on its page. |
| **T28: a form is emptied after a mistake** (avoided, not hit) | React clears a form after its `action`, so a refused form would lose what was typed. **Rule:** submit with `onSubmit` + `preventDefault()` + `startTransition(() => formAction(formData))`, as `shop-form.tsx`. |
| **T28: "free map" isn't always free** | Leaflet is only the tool; the pictures come from a service with its own rules. CARTO (cleanest) needs a key, OpenFreeMap needs a second, heavy library. **Rule:** read the service's rules first, and block it in e2e tests. |
| **T28: the Next.js guides weren't where expected** | They are in `node_modules/next/dist/docs/app/…`, with no numbers in the folder names. |
| **T27: I wrote that a plain `supabase db push` changes the real database. It doesn't** | With no `--remote` it looks for a local database and fails. **`--remote` alone is the real one.** **Rule:** for the test database always give the address (`--remote="$SUPABASE_DB_URL"`), check it first, and read the CLI's "Target:" line in the dry run. |
| **T27: a check passed without proving anything** | "The file is private" was checked after the upload had failed, so there was no file. **Rule:** first show the thing exists and the right person can read it, then that others can't. |
| **Found in T27, not fixed: the change log shows write-offs and stock counts as `{"id": …}`** | They were never given a name in `rowLabel()` (`settings/records/page.tsx`). **Rule:** a new logged table needs a name there and in `loadNames()` (`src/lib/audit.ts`), besides its words. |
| **Found while planning part 1: a showroom's cashier could sell Company's stock** | `/pos` always opened on the first place. **Done in T30:** the device remembers the place picked, and every picker link carries `?place=`. **Rule:** any new link to a showroom's counter carries `?place=` too. |
| **Found while planning part 1: the Agent role can add shops** | It has "Add and edit shops" and "Make sales" by default, but nothing limits an agent to their own shops yet. **Done in T27:** "Add and edit shops" is off for that role until agents are built (on the real database from T31). Give nobody the Agent role before then. |
| **A failed e2e run was reported as "exit code 0"** | The command ended with `echo`, so the shell gave the echo's result. **Rule:** read the "passed / failed" lines in the log, never only the exit code. |
| **T22: every live page was slow** | The server ran in Washington and the database in Mumbai. **Rule:** keep `"regions": ["bom1"]` in `vercel.json`. |
| **T22: whole-table reads were about to lose rows without an error** | Supabase cuts every answer at "Max rows" (it was 1,000; the catalog had 909 sizes). **Rule:** a read that expects every row calls `warnIfCut()`; tables that grow with each sale are read by id or with a limit. |
| **T22: a plain `supabase config push` would have changed 14 other live settings** | `supabase/config.jsonc` doesn't match the live project (site URL, MFA, email confirmations and others). **Rule:** never run it plainly. Push a throwaway config with only the one setting, and read `config diff` first. |
| **T22: the 5-tries lock could be bypassed** | It is counted only in our login form, but anyone can call Supabase directly with the public key. **Rule:** keep Supabase's CAPTCHA on. To turn the check off, switch Supabase off first, then empty the site key, or every login fails. |
| **T22: the e2e tests stopped logging in** | Test browsers can't pass the Cloudflare check. Fixed with a test database where the check is off. **Rule:** tests never use `.env.local`; `playwright.config.ts` always loads `.env.development.local` and stops without it. |
| **T22: the stock count e2e stopped at "Saving…"** | The count screen saves changes one at a time. The test queues 8, and with the test database slow that day they took 18.5 s; the test waited 15. All 8 were saved. **Rule:** when a test waits for several saves in a row, give that wait a longer limit (`allSaved()` in `counts.spec.ts` has 60 s). |
| **T22: "Verification failed" in the Claude app's browser** | Cloudflare treats that browser as automated. **Rule:** log in from normal Chrome or Safari. An AI must not tick the box or type a password on the live site. |
| **e2e: a switch looked saved but wasn't** (permissions, suppliers) | Switches move at once and save a moment later; the test reloaded in between and left the switch on for the next run. **Rule:** wait for the POST (`page.waitForResponse`) before leaving the page. |
| **A `pnpm dev` started before the test database existed** | It may mix old and new settings. **Rule:** restart `pnpm dev` after `.env` files change. |
| **The edit page's photo box was squeezed on a phone** | Only the Add page was looked at first. **Rule:** look at add **and** edit, at 360px, in Nepali (longer words), with a photo. |
| **The client got bored with the product form** | Every optional box and its help text was on show. **Rule:** show only what most people fill in; fold the rest, and say in the fold's label what is inside. |
| **T22: the sale page was wider than a small phone** | A grid column grows to its widest card unless the card has `min-w-0`, and the test only looked at 390px. **Rule:** give grid children holding fixed-width things (receipts, labels) `min-w-0`, centre them with `mx-auto`, not `justify-center` (that cuts off the left side), and check phones at 360px. |
| **T22: the scan card said 225 in stock, the counter said 0** | The card showed the Main warehouse without naming it; the counter sells from the Showroom. Replaced by one company stock. **Rule:** with several places, a stock number always names its place. |
| **T22: "45 in stock" but the counter couldn't sell them** | Stock went into the Main warehouse, the counter sold from the Showroom. The two places were our guess while client question 3 was open. Now there is one, Company. **Rule:** don't split something in two on a guess; ask, or build the simple version. |
| **T22: `supabase db reset` broke the test database** | It leaves our six number counters (`…_code_seq`) behind, then stops with the tables gone. **Rule:** never run it on the real one. To rebuild the test one: drop those six sequences, then `db reset --remote="$SUPABASE_DB_URL"`, then make the two test logins and one category with a photo. |
| **T22: `node --env-file` can't start `next dev`** | Next passes it on in `NODE_OPTIONS`, where Node refuses it. **Rule:** dev-only settings go in `.env.development.local`. |
| **T22: test data filled the real database** | Until 2026-12-12 the tests and `pnpm dev` wrote to it: 92 sales, 624 products. **Rule:** only real work on the live site; everything else on the test database. |
| T22: Reset password could leave the slip's password in use | Later steps ignored their errors. **Rule:** save the safety flag first, and check every step's error. |
| T22: `tsc` failed once the real site key was in | `const KEY = "…"` gets a literal type, so `KEY !== ""` looked impossible. **Rule:** type such constants as `string`. |
| T22: two wrong guesses about speed | "Menu links build pages in the background" and "cold starts are the main cost" were both disproved by the logs. Only Safari sometimes asked for the Dashboard twice (3 of 10 requests; not fixed). **Rule:** measure before fixing. |
| **T21: a year outside the BS table crashed the page** (e.g. typing 1930 in an expiry box) | The converter only knows BS 2000–2090 (AD ~1943–2033) and throws outside it. **Rule:** convert through `adToBsOrNull()` / the `inTable` guard and fall back to AD text. |
| T21: `stock.spec.ts` failed on live data | Real out-of-stock products filled the 4-line Stock Alerts box, so the test's product never showed. **Rule:** tests check uncapped lists (`/inventory/stock?show=low`), never a capped box. |
| T21: the change log showed "lang: en → ne" | New choice columns were printed raw. **Rule:** give choice columns a label map (`choiceLabel` in `audit-rules.ts`). |
| T21: `supabase db push` refused with "HostedMutationConsentRequiredError" | The CLI wants consent for live changes. **Rule:** only after the developer's OK in chat, re-run with `--yes`. |
| T21: the reviewer hit the 5-hour usage limit mid-review | Long Opus reviews can run out. **Rule:** if the limit hits, wait for the developer's word and resume the same reviewer. |
| T21: a dry e2e run could leave the test login in AD/नेपाली | A failing test skipped its reset. **Rule:** e2e that change the profile reset it in `finally`, with an admin-client fallback. |
| **T20: the developer's `pnpm dev` failed: "Another next dev server is already running"** | A preview server started for checking was left running on port 3000. **Rule:** stop any dev server you start as soon as the check is done (`preview_stop`); run e2e through Playwright, which starts and stops its own. |
| T20: the staff e2e landed on "Choose your password" | The one-time login link (`/auth/confirm`) always opens the password page first. **Rule:** after `logInAsStaff()`, `page.goto()` the page under test. |
| T20: a row of dashboard boxes left gaps for staff | `SalesChart` and `PaymentMethods` carry `md:col-span-2` for the Sales Dashboard's grid. **Rule:** reuse them inside `BoxRow` (each box in its own cell). |
| T20: an e2e expected Prem Sir's profit from his sale only | Prem Sir's dashboard adds up **everyone's** sales. **Rule:** work out expected totals from what that person may see. |
| **T19: a dead public link answered 200 on `next start`** (404 on `pnpm dev`) | The proxy rewrote it to a page with status 404, but with Cache Components that page is served from its **prerendered shell**, whose stored status (200) overwrites the proxy's. **Rule:** to answer 404 from a page, make the prerender itself a 404: the page calls `notFound()` and a `not-found.tsx` beside it shows the words (`src/app/p/price-list/not-available/`). **Always run new e2e once against a production build** (`pnpm test:e2e` does since 2026-12-12). |
| T19: "Date.now() while prerendering" on the public page for logged-in visitors | The Supabase client reads the clock. **Rule (again):** `await io()` before `createClient()` in server loaders, including ones that work without a login. |
| T19: the top-model reviewer failed with "requires usage credits" | Fable needs paid credits on this account. **Rule:** use Opus for reviews and hard tasks. |
| "URL data outside of `<Suspense>`" | Next 16.5 has Cache Components on. **Rule:** a page reading `params`, `searchParams`, `cookies()` or data does it in a child component inside `<Suspense fallback={<PageSkeleton />}>` (see any page). |
| "Next.js encountered the unstable value `Date.now()`" | The Supabase client reads the clock when created. **Rule:** `await io()` before reading the clock or creating it in rendering server code (done in `getCurrentUser()`, `can()` and `nepalToday()`). |
| "Could not validate `instant`" warnings | The shell awaited the user above `{children}`. **Rule:** never await the user in a layout; pass the promise and `use()` it in its own `<Suspense>`. A long-running dev server can also give false alarms: re-check on a fresh one. |
| `curl` said the Supabase URL was malformed | `.env.local` has Windows line endings. Strip `\r` in shell scripts. |
| Public sign-up was on, twice | New Supabase projects start with it on. Check `GET <url>/auth/v1/settings` → `disable_signup: true`. |
| `tabular-nums` did nothing | Poppins has no equal-width digits. **Rule:** right-align numbers in tables. |
| Active menu pill had pale text | Two text colours on one element. **Rule:** never apply active and inactive classes together. |
| Menus or dropdown lists opened in the wrong place or got covered | Popovers live in the top layer; `absolute` lists get covered by the bottom tabs and ＋. **Rule:** shell menus use `onToggle={openUnderButton}`; dropdown lists use `openBeside()`; use `Select` / `TypeOrPick`, never a bare `<select>`. |
| T7 page broke: "column roles.deleted_at does not exist" | Code ran before its migration was pushed. **Rule:** push the migration (with OK) before clicking through or running e2e. |
| `supabase start` can't test SQL | Docker isn't running. **Rule:** run the migrations and SQL checks on PGlite with `supabase/checks/pglite-run.mjs` (how is at its top), from a scratch folder. |
| `supabase db push` blocked by auto mode | It needs the developer's OK in chat. **Rule:** show the dry run, ask, then push. |
| Reading `.env.local` values blocked | Correct: an AI shouldn't hold the test password. **Rule:** drive logged-in checks through Playwright (the specs read the env); for screenshots use `SHOTS_DIR` or a throwaway `e2e/zz-*.spec.ts`, deleted afterwards. |
| `PageProps<…>` type errors in `tsc` | Route types come from `next build`/`next dev`. **Rule:** use `pnpm build` for type checks. |
| A page file can't export extra components | Next type-checks page exports. Shared bits go in `*-ui.tsx` or `src/components/`. |
| "More than one relationship found for 'profiles' and 'roles'" | `roles.created_by` also points at profiles. **Rule:** name the link, e.g. `roles!profiles_role_id_fkey(name)`. |
| Upsert failed on column grants | PostgREST upsert updates every sent column. **Rule:** update, then insert if no row. |
| Playwright found two `alert`/`status`/`searchbox` elements | Next's route announcer, "All Systems Online" and the top-bar search. **Rule:** look inside `getByRole("main")` or a named region. |
| T9: the edit form lost "Saved." and could add a new size twice | The form remounted and new sizes didn't learn their ids. **Rule:** `saveProduct` returns size ids in form order; the form keys on the product id. |
| Openverse is slow (8–16 s) and ~4 in 10 searches answer 504 | Built around it: parallel sources, 20 s limits, one retry, a day's cache. If it gets worse, a free **Pexels** key would be faster; `photo-search.ts` is the one place to change. |
| Automatic category photos were wrong for some names | Tags are loose. Only StockSnap photos whose title has every word are picked automatically. |
| T10: test categories piled up ("category_in_use") | One test row still in use made a whole cleanup update fail every run. **Rule:** use `clearTestRows(db)` from `e2e/test-rows.ts`. |
| T10: Playwright "strict mode" on tables and links | Two tables on the Products page; "Open X" contains X. **Rule:** pick the table by a column header; use `exact: true` for product-name links. |
| T10: sub-category chips didn't show | `loadSubCategories()` returns `productCount: 0`. **Rule:** count from the loaded products. |
| Only one `next dev` per folder | Next 16.5 refuses a second one; starting one can stop the other. **Rule:** the e2e tests run on a production build, so they never clash with `pnpm dev`. |
| Vercel site "didn't open" after adding env vars (fixed) | Deployed before the vars existed (`NEXT_PUBLIC_` values are built in; redeploy). `E2E_*` vars don't belong on Vercel. |
| T11: a PGlite check said a shared log line "mentions cost" | The test switched on `cost.view` for staff and that switch row is logged. **Rule:** search log values for real column names (`cost_paisa`), not loose words. |
| T11: first screenshots missed the fields | **Rule:** in screenshot specs, `scrollIntoView({ block: "center" })` on the field you want to show. |
| **T12: `batches.spec.ts` passed alone but failed on the next run** | A batch deleted by the earlier run stayed in Deleted items under the same name ("strict mode: 3 elements"). **Rule:** anything a test deletes and then looks for in Deleted items gets a **per-run name** (`Date.now().toString(36)`). Run a new spec **twice** before calling it done. |
| **T12: screenshot spec failed on the phone** | `getByText(...).first()` found the laptop table, hidden on a phone. **Rule:** add `.filter({ visible: true })` when a page has laptop and phone versions of a list. |
| **T12: laptop and phone screenshot runs broke each other** | Both projects ran at once and each `clearTestRows()` deleted the other's rows. **Rule:** run screenshot specs one project at a time (`--project=laptop`, then `--project=phone`). |
| **T12: "Warranty (months) (optional)" wrapped and pushed its box down** | A long label in a 4-column row. **Rule:** keep labels to one line; put "Optional." in the hint under the field. |
| **T13: lines in one transaction tied on time** ("newest first" flipped in PGlite) | `now()` is the same for a whole transaction. **Rule:** ledger lines take `clock_timestamp()`. |
| **T13: test cleanup would have stopped working** | A product with stock can't be deleted, and stock lines can't be changed. **Rule:** `clearTestRows()` adds "out" lines to empty test stock first. |
| **T13: e2e found two elements for a product name** | The name shows in Stock Alerts and Recent Stock Movements. **Rule:** cards on the Products page now have names (`aria-label`); scope to `getByRole("region", { name: "Stock Alerts" })`. A filtered Stock list is named after its filter ("Low on stock"). |
| **T15: the PGlite harness was lost again** | It lived in the scratchpad. **Rule:** it's in the repo now (`supabase/checks/pglite-run.mjs`); add each task's checks to it. |
| **T15: a trigger read `cancelled_at` on a table that hasn't it** | Caught while writing: PL/pgSQL may evaluate every part of an `AND`. **Rule:** nest the `IF`s when a field exists only on some tables. |
| **T15: `getByText` found the old page too** | Next 16 keeps the previous page in the DOM, hidden, after a client navigation. **Rule:** add `.filter({ visible: true })` to every `getByText` (role queries already skip hidden ones). |
| **T15: "Cancel payment" didn't open** | The dialog had a `key` that changed on the same click that opened it, so the opened one was thrown away. **Rule:** never key a `<dialog>` on the thing that opens it; reset its fields in `onClose`. |
| **T15: gated menu links checked too early** | Gated links stream in after the page. **Rule:** `waitForLoadState("networkidle")` before asserting a link is absent. |
| **T16: `stock.spec.ts` failed after T16** | Its "names aren't links" check matched the new "Print labels for E2E Stock Soap · 100g" link. **Rule:** match link names with `exact: true` when other links contain the same words. |
| **T16: the phone page was wider than the screen** | A one-column CSS grid track is `minmax(auto, 1fr)`, so long one-line (`truncate`) text stretched it. **Rule:** use `grid-cols-1` (= `minmax(0, 1fr)`) for stacked grids, and assert `scrollWidth <= viewport` in a phone check. |
| **T16: a server page called a function from a `"use client"` file** | Caught while writing: client modules export references, not callable functions. **Rule:** helpers used by both server and client go in a plain `*-ui.ts` file (here `settings/settings-ui.ts`). |
| **T16: `@page { size: 80mm auto }`** | Not valid CSS; the whole rule would be dropped. **Rule:** a roll printout sets only `@page { margin: 0 }` and keeps the printer's own paper. |
| **T16: Playwright couldn't see the print view by role** | `#label-print` is `display: none` on screen, so it isn't in the accessibility tree. **Rule:** check print-only DOM with CSS locators (`locator("svg")`), and use `page.pdf()` for the real printout. |
| **T16: PDF text looks letter-spaced in `pdftoppm` images** | Poppler's rendering of Chrome's embedded Poppins, not the page. The browser screenshot is normal. |
| **T17: e2e test size insert failed** ("product_variants_check") | A size with a selling price must have an MRP (price ≤ MRP). **Rule:** test rows with `price_paisa` also set `mrp_paisa`, and throw the insert's error so it's visible. |
| **T17: lint "Avoid calling setState() directly within an effect"** | React 19's hooks lint. **Rule:** read browser state (localStorage, `document.visibilityState`) with `useSyncExternalStore`; set state only in event handlers, async callbacks or effect cleanups. |
| **T17: `barcodes.spec.ts` failed in the full run** | Not the code: the live printer switches had been changed to 80mm off. **Rule:** when a spec fails on a "missing option", check `company_settings` first; don't flip the developer's settings without asking. |
| **T17: how to test the camera without a phone** | Chromium's fake camera: draw the label with `code128Bars()` as SVG → `rsvg-convert` to PNG → `ffmpeg -loop 1 -i label.png -t 4 -r 15 -pix_fmt yuv420p label.y4m`, then a throwaway spec with `launchOptions.args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--use-file-for-fake-video-capture=<file>"]` and `permissions: ["camera"]`. Desktop Chromium has no built-in reader, so this tests the package path. |
| **T17: `node` can import `src/lib/*.ts` directly** | Node 26 strips types; it warns about module type but works. Handy for one-off scripts (`node script.mts`). |
| Unknown addresses return 200, not 404 | The catch-all page decides while streaming. Harmless behind a login. |
| **T23a: Stock page "This page couldn't load"** | The server page passed a **function** prop (`href={(id) => …}`) to the client `PlacePicker`; React can't send functions to the browser. **Rule:** pass plain values (here each place's address, made on the server). |
| **T23a: Settings showed "1 Issue" (`Date.now()` while prerendering)** | `loadPlaces()` created the Supabase client before anything awaited `io()`; other pages hid it because `can()` ran first. **Rule:** a loader that may be the first await on a page calls `await io()` (or `getCurrentUser()`) first. Check the console with a throwaway Playwright spec that logs `console` errors. |
| **T23a: e2e "strict mode: 2 elements" for combobox "From"** | Role names match **substrings**: "From" also matched "Take from". **Rule:** `exact: true` for short names. |
| **T23a: `getByLabel("Note")` found 2** | Next keeps the previous page hidden in the DOM. **Rule:** use `getByRole("textbox", { name, exact: true })` (role queries skip hidden elements). |
| **T23a: the 2nd e2e run failed on the slip note** | The first run's note was still in the hidden list page. **Rule:** text a test types and later looks for gets a **per-run name** (here the batch `lot`), and `.filter({ visible: true })`. |
| **T23b: the Pay box didn't open** | It had `key={payRound}` and `openPay()` bumped the key and called `showModal()` on the **old** dialog in the same click (the T15 rule again). **Rule:** a keyed dialog opens itself on mount (`useEffect` + `open` prop), or don't key it. |
| **T23b: typing "Cash (Rs)" in Mixed filled "Cash received"** | Two inputs got the same id (`${id}-cash` from `${id}-${method}`). **Rule:** ids made from data (`${id}-${m}`) must not clash with fixed ones; give fixed ones distinct words (`-received`). |
| **T23b: e2e couldn't find the "searchbox"** | An `<input>` inside `role="search"` is still a textbox. **Rule:** `type="search"` for search boxes. |
| **T23b: tiles said "15 left" with 2 expired** | Counted every pile. **Rule:** count what can be sold (`usableQty(item, false, today)`). |
| **T23b PGlite: bill number S0004 in a later check** | **Sequences don't roll back** with the check's transaction. **Rule:** assert exact codes only in the first check that uses a sequence; later ones match `/^S\d{4}$/`. |
| **T23b PGlite: "7 Harpic = Rs 960" expected, got Rs 950** | My arithmetic (3 + 3 + 1 = 400 + 400 + 150). Both sides were right. |
| **List fix: label files reordered "58"/"80" keys** | `JSON.stringify` puts integer-like keys first. **Rule:** edit `src/messages/*.json` with Python's `json` (keeps order, `ensure_ascii=False, indent=2`) or by inserting lines; check `git diff` has only additions. |
| **`preview_start` failed: "Another next dev server is already running"** | The developer's own `next dev` on port 3000 in this folder. **Rule:** open `http://localhost:3000` directly; it hot-reloads your edits. |
| **T23c PGlite: three checks failed on the first run** | My test data: selling 15 Harpic where only 13 were good, and expecting 18 left where 2 were. **Rule:** when a new check fails, work the stock out by hand before changing the SQL. |
| **T23c e2e: the receipt's QR "not found" by role** | The print copy is `display: none` (the T16 rule again). **Rule:** check print-only DOM with CSS selectors, e.g. `[role="img"][aria-label$="S0011"] svg`. |
| **T23c e2e: testing "prints by itself"** | Headless Chrome's print window can't be seen. **Rule:** replace `window.print` with a counter in `page.evaluate` before the click (`countPrints()` in `sales.spec.ts`) and poll it. |
| **T23c: the sales card note was cut off** ("Cancelled bills left o…") | A note in a quarter-width card. **Rule:** card notes are 2–3 words; if it needs more, say it elsewhere. |
| **T24: the bill list was wider than a phone** | A fifth period tab ("This year"). **Rule:** a row of tabs gets `max-w-full overflow-x-auto`. |
| **T24: lint "Cannot reassign variable after render completes"** | A running total (`start +=`) inside `map` in JSX. **Rule:** work running totals out before the JSX (`arcs.slice(0, i).reduce(…)`). |
| **T24: a picker's icon prop** | A server page can't hand a Lucide component to a client component. **Rule:** pass a name (`icon="period"`) and map it inside the client file. |
| **T24: e2e found the item name twice** | Phones get a list, laptops a table; both are in the page. **Rule:** `.filter({ visible: true })`, and a per-run product name (old test sales keep the old name). |
| **T25: the old rule "stop the dev server before `pnpm build`"** | Not needed any more: `next dev` writes to `.next/dev`, `next build` to `.next`. **Rule:** build alongside the developer's dev server; `curl localhost:3000/login` after to be sure it still answers. |
| **T25: `supabase db push --dry-run` tried the local stack** | Without `--remote` the CLI 3.5 targets `127.0.0.1:54322` (Docker isn't running). **Rule:** `pnpm exec supabase db push --remote --dry-run`; after the developer's OK, `--remote --yes` (in agent mode it refuses without `--yes`: "HostedMutationConsentRequiredError"). |
| **T25 PGlite: "at 20:00: today's so far (1 bill)" got 2** | The check's 21:00 test sale was already in the table, and the function counted sales after the moment asked. **Rule:** a function that takes a moment counts only rows up to it (`created_at <= p_now`). |
| **T25 e2e: the bell didn't open after a reload** | The click hit the **placeholder bell** shown while the shell streams (no list behind it yet). **Rule:** `waitForLoadState("networkidle")`, then click inside `expect(…).toPass()` until the dialog shows. |
| **T25 e2e: staff login showed "Choose your password"** | The one-time link lands there; the other specs go to a page next. **Rule:** `page.goto("/")` (or the page under test) right after `logInAsStaff()`. |
| **T25: the summary's expected BS date** | Worked out with the app's own converter (`node script.mts` importing `src/lib/nepali-date.ts`), not by hand: 9 Dec 2026 = **23 Mangsir 2083**. |
| **T14: the write-off form was wider than a phone** | A long item name in the dropdown stretched the form's one-column grid (the T16 rule again). **Rule:** every stacked form grid starts with `grid-cols-1`; the spec now asserts `scrollWidth <= innerWidth`. |
| **T18: count lines too narrow on a phone** | Name, number box, +1 and remove in one row left ~5 letters of the name. **Rule:** on a phone, controls beside a long name wrap to their own row (`flex-wrap`, `max-sm:w-full`); check the phone screenshot, not only `scrollWidth`. |
| **T18: `Omit<Union, "seq">` lost the add/set choice** | `Omit` on a union merges it. **Rule:** spell out the input type as its own union instead of `Omit` on a union. |
| **T18: route types for new pages** | `PageProps<"/inventory/counts/...">` failed until the types were made again. **Rule:** run `pnpm exec next typegen` (or `pnpm build`) after adding a page, before `tsc`. |
| **T18 e2e: `main` text includes the page before** | Next keeps the last page hidden in the DOM, so `getByRole("main")` text has both. **Rule:** assert on a heading or role inside the page, and wait for the new page's heading before a screenshot (one phone screenshot caught the loading skeleton). |
| **T14 e2e: Send clicked before the photo was ready** | The photo is made small in the browser (async). **Rule:** a form that prepares a file disables Send until it's ready; tests wait for "Change photo". |
| **T14 e2e: two bell alerts for one product** | The test's expired batch had its own Expired alert. **Rule:** filter bell alerts by their label too. |
| **T14: a blank-alt preview isn't an "img"** | `<img alt="">` has role presentation. **Rule:** assert on nearby text ("Change photo") instead. |

## 6. Next step

### Start here: T31, check everything and go live

**What:** the last look at part 1, the guides, then the real database and the live site. **Done when** all tests pass, both guides have a "Branches" part, and the live site has it. The steps are in the [plan](superpowers/plans/2026-12-12-shops-and-showrooms.md) (T31).

1. **Look at the pages with two places** (add a test showroom, switch it off after): Counter, Stock, Dashboard, Sales, Write-offs and Counts, in English and Nepali, laptop and 360px phone. Look for a wrong total or a missing place name. T30 only checked that nothing is too wide there (nothing is) and looked closely at the Counter, Stock, Dashboard and Stock Transfer.
2. **Run everything:** `pnpm lint && pnpm test && pnpm build`, the SQL checks and the whole `pnpm test:e2e`. Also fix the phone-width check in `counts.spec.ts` and `write-offs.spec.ts` (section 5, T29).
3. **Guides:** a short "Branches" part in both, with the exact words on screen. Say how to send stock and how the counter picks its place.
4. **Go live, each step with the developer's OK:** back up the real database; show the migration's dry run; push the migration; merge `phase-2-shops` into `main` and push. Then check `/api/health`, and the developer opens Branches on the live site. **The migration goes first:** the pages need its tables.
- **Waiting on the developer:**
  - **Try T30** (`pnpm dev`): add a showroom, Send stock, Open counter, sell one. Switch it off afterwards, or the tests fail.
  - **Read the new Nepali words:** in Records (शाखाको कागज, "Branch paper"), on the Branches pages (साहु, "Owner"; कागजपत्र, "Documents"; नक्सामा ठाउँ खोज्नुहोस्, "Find a place on the map"), and on the counter (यहाँबाट बेच्दै, "Selling from"; बदल्नुहोस्, "Change"; and the question ठाउँ बदल्ने?, "Change the place?").
  - Worth one try on a real iPhone: adding a paper with the camera.
- **A small extra, only if the developer wants it:** names for write-offs and stock counts in the change log (section 5).
- **Every e2e test that makes a showroom must switch it off at the end** (`clearTestRows(db)` does). Names are never freed, so give each run its own.
- **How we work:** one task at a time; the developer checks each one, then we commit. **Nothing to `main` before T31's step 4.**

### A. Finish the Phase 1 handover (the developer and Prem Sir)

| What | Who |
|---|---|
| Fill the real system: company details, printers, staff, categories, products with stock | Developer, as Prem Sir |
| Try it on real devices: iPhone camera, USB scanner, roll printer, photo from a phone's camera | Developer |
| Read the new Nepali words on the Add Product page once | Developer |
| Prem Sir's answers: set prices (11), shop sales and kiosk printing (14–15), receipt details (16) | Prem Sir |
| Hand over the login and the guide, then gather feedback | Developer |

The details, in the order to do them:

1. **Set up the real system** (the developer, logged in as Prem Sir on the live site), following "First day" in the guide: company details, printers, suppliers and VAT switches, staff, categories, products, each with its opening stock under "Stock now" (it can be sold at once). If Prem Sir has a product list or spreadsheet, offer to add it in one go; the old names and prices are in the backup.

2. **Test on real devices.** A sale on the live site is now a real bill, so test selling and the receipt on the test database (`pnpm dev` on the laptop, with the USB scanner and the printer). Phone cameras need the live site (https): scanning is safe there, but don't press Sell. Write-offs and stock counts also leave records for ever, so try those on a phone with the first real ones.
   - **Android (Chrome): camera scanning a label works (developer, 2026-12-12)**; the rest of this line is still to try. `/scan` → **Use camera** → allow → hold a printed batch label in the box: card + beep within about a second. Holding still must not read again; another label reads at once. Try a maker's barcode. Screen off and on: the camera comes back. **Then the same on `/pos`** (the green scan button by the search box): each read adds the item.
   - **iPhone (Safari):** the same; the first read may take 1–2 s while the reader loads.
   - **USB scanner on the laptop:** top bar **Scan** (a card each time), and **`/pos`** without clicking anything (each scan adds a line or 1 to it).
   - **Roll printer (80mm or 58mm):** Sell at `/pos`: the print window opens with the receipt; print it and check the width, the QR (scan it with the top bar Scan: the sale opens) and that nothing is cut off. Chrome's kiosk printing (`--kiosk-printing`) prints without the window (client question 15).
   - **Camera blocked:** a red message says how to allow it.
   - **Add a product on a phone:** Inventory → Products → Add Product → tap **Add a photo**: the phone should offer the camera and its pictures. (`pnpm dev` on the laptop, or the first real product on the live site.)
   - **The bell on a phone:** open it, tap an alert (it opens the page and the dot goes), "Mark all read".
   - **Write-off photo on a phone:** New write-off → "Take or choose a photo" should open the camera; the picture shows before sending.
   - **Stock count on a phone and with a USB scanner:** Inventory → Stock count → New count → scan a few labels (camera and USB), type a number, Review, Send; on a second phone or the laptop, scan the same count at the same time and check both lines show within about 10 s.
   - **Price list on the live site:** open a made-up `/p/price-list/abc` address: "not available". As Prem Sir, Reports → Price list → Switch on → Share on a phone → open the link in WhatsApp; then Switch off and the link says "not available".
   - Then tick T17's last box in todo.md.

3. **Waiting on the client:** send Prem Sir [client-questions-2026-12-08.md](client-questions-2026-12-08.md) (16 questions; **3** is answered: one company stock; **11** set prices is still open; 14–15 about the showroom seeing shop sales and kiosk printing; **16** the receipt's company details). Tell him about **Settings → General → Bell alerts**. Ask if he wants to pay for a bigger Supabase database: it helps when several people load heavy pages at once.

4. **Handover day:** Prem Sir gets his login, the Nepali guide (a Nepali reader should read it once first) and Settings → General → Bell alerts explained. He uses it with real products (Checkpoint F). Gather his feedback early: what he finds hard in Phase 1 should shape the Phase 2 screens. No login may use an `@pasalpal.com` address until the domain is bought: its owner would get the password reset emails.

5. **T21 small things left (from the reviews; none blocks T22):** `setDisplay` shows the error page if saving the choice fails (could keep the old choice instead); picking only the Year on an empty change-log "From" fills in today's month and day (not 1 Baisakh); a typed expiry year outside the BS table shows "In BS: 5 Jan 1930" (AD text); the on-screen label list shows "Exp" in BS for AD people (it mirrors the printed label); a few test-pinning tidy-ups. QR login doesn't write the cookies, so the first page after it refreshes once.

6. **Possible later asks:** the Dashboard's **Export Report** button (left out in T20); fill the Products page's "Top Selling" card from `sales_summary()`; an export on the Sales Dashboard (the mockup's Export Report); supplier statements (print), linking a payment to a bill, a supplier filter on the Purchase list, VAT reports; the mockup's "All Categories" dropdown instead of the brand one, a searchable size picker on the Stock form; "scan to pick the size" on the Stock form and purchase bill rows; a place on the scan card (so Sell shows only at selling places); single-item returns (Phase 2); a printer choice on the counter; the company phone in the side menu; a "View all alerts" page if 30 in the bell is too few; per-person choice of which alert kinds to get.

7. **Next.js 16.5.1 is out.** Upgrade only if the developer asks.

### B. The whole of Phase 2: agents and shops

**For each part: design and plan first, code after.** In order:

1. **Part 1 is picked (developer, 2026-12-12): shops and showrooms, with sending stock to an own showroom.** Design: [shops-and-showrooms](superpowers/specs/2026-12-12-shops-and-showrooms-design.md), approved; T26–T30 are done. Tasks: [todo-phase-2.md](../tasks/todo-phase-2.md). The order of the later parts is a suggestion:
   1. **Shops and showrooms:** add a place with its owner, phone, address, PAN and photo.
   2. **Sending goods to an external shop:** a sale at the shop's price, with a Bill + Delivery slip.
   3. **Shop money:** cash or baki, credit limit, due days, part payments, what each shop owes.
   4. **Logins for shops:** phone + PIN; the shop confirms what it received; mismatch alerts.
   5. **Agents:** their shops, areas and routes, morning loading and return, commission, cash hand-over.
   6. **Returns, then the agent and shop dashboards, then offline for agents.**

   Why this order: the office can use parts 1–3 by itself, and Prem Sir has no agents or external shops yet (2026-12-12).
2. **Before part 2, write the questions for Prem Sir** in a new numbered list in `docs/`, each with an "if unsure" default (part 1 needs none). Already known to be open:
   - **C1b:** does the agent keep his commission from the cash he collects? If unsure: yes.
   - **Question 14:** what "the showroom sees the shop's sales" means. If unsure: a report; each place keeps its own stock.
   - Which shop, showroom and agent come first, and when? The pilot is 1 agent and 2–3 shops (spec Q73).
3. **Build part 1 task by task** (T31 is left) on the branch `phase-2-shops`; nothing goes to `main` before T31.
4. **Then design part 2** the same way: questions one at a time, a short design, a plan.

**Take care:** the live site is about to hold real sales.
- A push to `main` goes live by itself. Keep unfinished Phase 2 pages out of the menu and behind a permission.
- Build and test on the test database. Take a backup before any migration goes to the real one, and get the developer's OK.
- Adding a second place brings back the place pickers and Stock Transfer. Check the counter, the Stock page, counts and the dashboard with two places (T31).

### Rules for new tables

**Every new table follows the T9 pattern** (see `20261208063746_products.sql` and `20261209052242_batches.sql`): `deleted_at`/`deleted_by` + `stamp_deleted()`, `touch_updated_at()`, `audit_row('all', 'id')` (`'super_admin'` for Prem Sir-only tables), RLS with `has_permission('…')` (`is_super_admin()` for Prem Sir-only tables), column grants, a line in the `deleted_items` view (copy the latest one, from `20261213062010_shops.sql`), the table in `RESTORABLE` (`records/actions.ts`), its name in `records.tables` and its columns in `records.fields` in both message files, `deleted_at is null` everywhere live rows are listed, `can('…')` in pages, hidden menu items, and secret-key writes through `createAdminClient(me.id)` so the log names the person. **Exceptions:** a ledger such as `stock_movements` is insert-only and never soft-deleted (see `…_stock.sql`); **records** such as bills, sales, slips, write-offs and counts are never soft-deleted either: final, with one cancel or decision (see `…_write_offs.sql`, `…_stock_counts.sql`).

### How to work with this developer

- **Never leave `pnpm dev` running.** Stop any dev server you start once you have checked your work (Playwright starts and stops its own); the developer starts it themself. A leftover one on port 3000 blocks theirs.
- **Plain, simple English.** Ask **one question at a time**, with your best guess as the first option.
- **Client questions** go in numbered lists in `docs/`, each with an "if unsure" default; the developer carries them to Prem Sir.
- **Client answers arrive garbled** (transcribed speech): "Iceva" = eSewa, "Delhi" = daily, "shells" = sales, "vir shell" = Vercel, "superb stuff" = Supabase, "FO printer" = A4 printer, "LA and Cod" = lakh and crore, "mash right men" = master admin, "peace" = piece, "cartoon" = carton.
- **Follow the client's designs exactly.** Don't redesign for style. Where something must differ, keep the element in place, change its wording, and say so.
- **Don't commit, push, delete or push migrations** without the developer's OK in chat.
- **Push as `himavolt3569-design`:** `GH_TOKEN="$(gh auth token -u himavolt3569-design)" git push origin phase-2-shops` (`main` only when going live; the active `Praashon` account gets a 403). Ask before each push.
- **After each task:** the developer clicks through it, then we commit. Show screenshots (laptop and phone) as proof.
