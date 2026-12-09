# Handoff: PasalPal (Showroom System rebuild)

- **Written:** 2026-12-09, after **T12** (batches with expiry and warranty, and the Expiry Alerts page) was built and checked.
- **State right now:**
  - **T12's migration is pushed** to the database (developer's OK, 2026-12-09).
  - **T12's code is NOT committed.** It sits in the working tree (files listed in section 2), waiting for the developer to click through it. **Don't throw it away and don't commit it without the developer's OK.**
  - T1–T11 are committed and pushed to GitHub `main` (last commit `4c6852a`, T11).
- **For:** the next session, human or AI, starting with no memory of this one. Read this first, then:
  1. [tasks/todo.md](../tasks/todo.md): the work to do. **Follow the build order at its top** (T1–T11 are ticked).
  2. [tasks/plan.md](../tasks/plan.md): why it's built that way.
  3. [docs/SPEC-draft.md](SPEC-draft.md): the business rules.
  4. [docs/DESIGN-SYSTEM.md](DESIGN-SYSTEM.md): the look.
  5. [AGENTS.md](../AGENTS.md): **read `node_modules/next/dist/docs/` before writing Next.js code** (Next 16.5 differs from older versions).
- **Working folder:** `/home/praashon/Projects/showroom-system`
- **Older, longer handoffs** are in git: discovery `61f256e`, design and planning `6b7cd54`, T1–T3 `1406786`, T4 `93abd0a`, T8 `115d3f8` (full T5–T8 notes), T9 `8d16a10` (full T9 notes), T10 `8732f06` / `ff2e331`, T11 `4c6852a`.

---

## 1. The goal

Build, **from scratch**, **PasalPal**: a stock, sales and money system for **Prem Sir**, a manufacturer in Nepal. Every item and every rupee is tracked along this path:

> his factory/warehouse → **agent** → **own showroom** or **external shop (pasal)** → **customer**

- **Who uses it:**
  - **Prem Sir** (Super Admin) sees everything, including company cost and profit. Only he sees those.
  - **Office staff and agents** get only what he switches on, in 3 layers: a switch for everyone, a role template, and a per-person switch.
  - **Each shop** sees only its own data.
- **Success:** he stops using paper, and can see stock, money owed, each shop's profit and his own profit without being there.
- **Hard requirements:** mobile-first, Nepali + English, BS + AD dates, lakh/crore amounts, offline for agents and shops (later phases), nothing is ever really deleted, every change is recorded, no public sign-up.
- **Look:** copy the **layout of the client's AURA designs exactly** (`docs/designs/`). Change only the **colours** (PasalPal tokens), the **font** (Poppins) and the **logo**. The approved result is the [PasalPal screen mockups](https://claude.ai/artifact/Koubg8e8NmMQWxavVC8teR).
- **3 phases:** (1) office and warehouse core, (2) agents and shops, (3) offline shop counter (POS).
- **Build order** (client's request, 2026-12-08, developer's OK): T7 → T8 → T9 → T10 → T11 → **T12** → T13 → T15 → T16 → T17 → T23 (showroom counter, internet only) → T24 (staff "My sales" dashboard) → T14 → T18 → T19 → T20 → T21 → T22.

## 2. Where things stand

**Done, committed and pushed to `main`:**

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
| T9 | `7f77006` | Products and sizes: add/edit/delete, MRP and selling price, quantity prices, product photos, themed dropdowns. Details below. |
| T10 | `e310e3b` | Products page as the Inventory mockup: photo grid, category list, filters in the address, List view. Details below. |
| T11 | `4c6852a` | Cost price per size and profit on cost, Prem Sir only. Details below. |
| **T12** | **not committed** | **Batches (batch number, expiry, warranty, own code), warning days per product, Batches card, Expiry Alerts page.** Migration pushed; code in the working tree. Details below. |

**T12's uncommitted files** (`git status`): new `supabase/migrations/20261209052242_batches.sql`, `src/lib/expiry.ts` + `expiry.test.ts`, `src/lib/batches.ts`, `src/lib/validation/batch.ts` + `batch.test.ts`, `src/components/expiry-badge.tsx`, `src/app/(app)/inventory/expiry/page.tsx`, `src/app/(app)/inventory/products/batch-actions.ts`, `src/app/(app)/inventory/products/[id]/batches-card.tsx`, `e2e/batches.spec.ts`; changed `src/app/(app)/inventory/products/{product-form.tsx, new/page.tsx, [id]/page.tsx}`, `src/app/(app)/settings/records/{actions.ts, page.tsx}`, `src/components/shell/nav.ts`, `src/lib/audit.ts`, `src/lib/products.ts`, `src/lib/validation/product.ts` + `.test.ts`, `src/messages/en.json`, `ne.json`, `tasks/todo.md`, `docs/HANDOFF.md`. Suggested commit message: `feat: batches with expiry and warranty, and Expiry Alerts (T12)`.

**T9 in short (what T11–T13 build on):**
- **Tables:** `products` (code **P0001…**, name, category, optional sub-category and brand, description, `commission_pct` = default agent commission % of MRP, `photo_path`, `photo_credit`) and `product_variants` = sizes (code **P0001-1…**, `size` text or null for "one size", `unit`, `pack_size`, `mrp_paisa`, `price_paisa`, `qty_prices` jsonb, maker's `barcode`, `sort`). **Money is whole paisa** (Rs 150 = 15000).
- **Database rules:** selling price ≤ MRP; set prices 2–1000 pieces, ≤ MRP × qty; size names unique per product; barcodes unique among live sizes; a dozen is 12; the sub-category must belong to the category. **`save_product(p jsonb)`** saves a product and all its sizes in one go, as the logged-in person; sizes left off the form go to Deleted items. A category, sub-category or brand with live products (or a category with live sub-categories) **can't be deleted**.
- **Prices need "Change prices" (`prices.edit`)**, checked in the database (`may_set_prices()`). No role has it by default, so only Prem Sir sets prices. Others with "Add and edit products" see the price fields locked.
- **Price by quantity:** `bestPrice(qty, unitPrice, sets, mrp)` in `src/lib/product-rules.ts` gives the customer the cheapest mix (Harpic: 1 = Rs 150, 2 = Rs 280, 3 = Rs 400 → 5 pieces = 3 + 2 = Rs 680), never above MRP × qty. **The counter (T23) must use it.**
- **Pages:** `/inventory/products/new` and `/inventory/products/[id]` (edit + Delete product; read-only for see-only staff). The form has 3 cards: **Photo**, **Product details**, **Sizes and prices**. A size can be typed or **picked from the category's sub-categories** (chips, smallest first), and picking one also sets **Sold by** (`unitFromSize`).
- **Photos:** **Find photos online** (free CC0/public-domain from Openverse) or **Upload from device** (shrunk to ≤800px WebP in the browser). Public buckets `product-photos` and `category-photos`.
- **Dropdowns:** every dropdown is the themed `Select`, and every dropdown list opens in the browser's **top layer**, flipping above near the screen bottom, so nothing covers it.

**T10 in short:**
- **`/inventory/products`** copies `project/Inventory.dc.html`:
  - 4 number cards: **Total Products** ("N sizes in all"), **Total Stock Value** ("Comes with Stock"), **No Price Yet** (a filter), **Low Stock Alerts** ("Comes with Stock").
  - **Inventory Management** card: search, **All Brands** dropdown, **Photos / List** switch, orange **Add Product**; the **category list** on the left (photo, count, busiest first); **product photo cards** on the right (photo, name, code · sizes, price or "No price yet" badge, edit pencil or ›).
  - Beside it **Stock Alerts** and **Top Selling Products**; below, **Inventory Stock Overview**, **Recent Stock Movements** (table headings kept) and the green **Grow Your Business with PasalPal** banner (Learn More → `/guide`). Cards that need stock or sales show a badge ("Comes with Stock" / "Comes with Sales") and one sentence, never numbers.
- **Changed from the mockup on purpose (developer approved):** the header dropdown filters by **brand** (the category list already does categories); the card's cart button is an **edit pencil**; cards show **code · sizes** where the mockup shows stock; the number cards are Products/No-price instead of Sales/Customers/Profit (those belong to the Dashboard).
- **Filters live in the address** (`src/lib/product-filters.ts`, tested): `?category=&sub=&brand=&price=none&view=list`. Odd values are ignored; another category drops the sub-category; a chosen category shows its sub-categories that have products as **chips**. The typed search stays in the page (instant) and matches name, code or brand in both views.
- **Phone/tablet:** the category list becomes a sideways row; 2 cards per row on a phone, 3–5 by width (container queries); the round orange ＋ stays.
- **Photos:** lazy `<img>`, 2–29 KB WebP; ~1 s for one photo on Chrome's "3G" preset. No separate thumbnail (it would need a server image library such as `sharp`, or Supabase image transforms on a paid plan).

**T11 in short (what reports, T20 and the counter build on):**
- **Table `product_costs`** (`20261208133052_costs.sql`, pushed): one row per size (`variant_id` is the key), `cost_paisa` (null = not known; > 0 otherwise), `created_at/by`, `updated_at`. **RLS and grants: `is_super_admin()` only**; no permission key opens it (even `cost.view` is Super Admin-only and does nothing for staff). **No delete grant for anyone.** Clearing a cost sets it to null; old values stay in the change log, whose cost lines are **Super Admin-only** (`audit_row('super_admin', 'variant_id')`). Not in Deleted items: a cost goes with its size.
- **Saving:** `save_product()` was replaced: for Super Admin, a size with `"cost_paisa"` gets that cost (null clears it), a size without the key keeps its cost; for anyone else the key is ignored. One call, one transaction, as the logged-in person.
- **Server:** `src/lib/costs.ts`: `canSeeCosts()` (role is `super_admin`) and `loadCosts(variantIds)` (empty for anyone else, without even querying). `saveProduct` passes `costs` to `checkProduct`, which sends `cost_paisa` only then. Staff never get the field or the values.
- **Form:** with `showCost`, each size card has **Cost (Rs)** ("Only you see this", lock icon) before MRP, and under the selling price **"Profit Rs 20 (40% on cost)"** in green or **"Loss Rs 10 (-7.1% on cost)"** in red. The barcode field narrows to one column on his form.
- **Maths:** `src/lib/profit.ts` (16 tests): `profitOnCost(cost, price)` → `{ profit, pct }` or null (no cost, no price, zero or negative → null, never 100%); `overallProfit(items)` weighted by money (`{ profit, cost, sales, pct, counted, skipped }`), for reports (T20). % has one decimal.
- **Change log:** `product_costs` lines are named "Cost price · Product › size", the value shown in Rs.
- **Not done on purpose (keep T11 small):** no profit column on the Products list, no profit per quantity set. Ask before adding.

**T12 in short (what stock, labels, scanning and the dashboard build on):**
- **Table `product_batches`** (`20261209052242_batches.sql`, pushed): `variant_id` → a size, `batch_no` (required, 1–40, tidied, **unique per size among live batches, any case**), `expires_on date` (optional), `warranty_months` (optional, 1–240), and our own **`code` made by the database: `P0001-1-B1`, `-B2`…** (for T16 labels and T17 scanning), the usual `created_*`, `updated_at`, `deleted_*`. `batch_check()` sets the code and refuses a batch on a deleted size or product (`size_deleted`); a batch never moves size. Logged with `audit_row('all', 'id')`, in Deleted items as "Product › size · batch number". **No stock quantities** (T13).
- **Who:** read with `products.view`, `products.edit`, `expiry.view` or `stock.view`; add/change/delete with **`products.edit` or `stock.move`** (my call so the Storekeeper can add batches; easy to change). No delete grant.
- **`products.expiry_warn_days`** (1–365, **default 30**, developer's choice 2026-12-09): set on the product form ("Warn before expiry (days)"); not a price, so `products.edit` is enough. `save_product()` was replaced again (now the latest): a product with `"expiry_warn_days"` gets it; without the key, new = 30, saved = kept.
- **`expiry_batches()`** (security definer): every live batch with an expiry date, with product name, size and warn days, **only for `expiry.view`**, so the Expiry page works without "See products".
- **Rules (`src/lib/expiry.ts`, tested):** a batch is usable **through** its expiry date. Today is **Nepal's date** (`nepalToday()` in `batches.ts`, read on the server and passed down). Expired = date before today; Expiring soon = today up to warn days ahead (the expiry day itself = "Expires today"); else OK. `formatExpiry()` shows "21 Mangsir 2083 (7 Dec 2026)".
- **Product page:** a **Batches** card under the form (and under the read-only view): each batch with badge (red Expired / amber soon / green days left), pencil and bin; the add form (Size dropdown when there are 2+ sizes, Batch number, Expiry date as a date box with BS shown under it, Warranty months). With `stock.move` but not `products.edit`, the product stays read-only but the batch form shows.
- **`/inventory/expiry`** (menu link now needs `expiry.view`): no mockup, so it copies the Products page: 3 number cards that filter (`?show=expired|soon|all`; default = expired + soon): **Expired** (burnt orange), **Expiring Soon** (tangerine), **Batches with Expiry** (green); one card with the table (Product, Size, Batch, Expires on, Status, Warranty), list cards on a phone; product names link only for people who can open products.
- **Not done on purpose:** no notifications/bell for expiry (spec: "warnings go to Super Admin and the shop"; the bell and shops come later), no expiry on the Dashboard (T20), no batch picker at the counter (T23).

**Tests now:** lint, build, **185 unit tests** and **25 end-to-end tests** pass (new: `e2e/batches.spec.ts`: Prem Sir adds a 20-day batch → "20 days left" under Expiring soon, one expired yesterday → "Expired yesterday", a duplicate number is refused, the Expired card filters, 10 warning days take the 20-day batch off the alerts, a deleted batch goes to Deleted items; staff without `expiry.view` get the no-access text and no menu link, with only `expiry.view` see names without links, with `products.view` + `stock.move` add a batch on a read-only product page, with `products.view` alone see batches but no form). The SQL rules were also checked on PGlite (**45 checks**; harness `run.mjs` in the session scratchpad, gone after the session).

**T11 tests:** lint, build, 161 unit tests and 23 end-to-end tests passed (new: `e2e/costs.spec.ts`: Prem Sir sets a cost and sees profit/loss; staff with products, prices and change-log switches on get no field, and through the API with the public key get `[]` from `product_costs`, can't add/change/delete, `save_product` ignores their cost, and see no cost log lines). The SQL rules were also checked on PGlite (27 checks; harness in the session scratchpad, now gone).

**Live data in the database** (made by the developer while trying things; leave alone unless asked): categories **Noodles**, **Harpic**, **bed**, **toilet cleaner**; brand **Noodles**; products **adfg** (P0016) and **toilet cleaner** (P0023). Test rows are named "E2E …" and sit in Deleted items.

**Vercel:** https://showroomsystem.vercel.app/ works (checked 2026-12-08). Still open: which Vercel account is the final home, and whether **pasalpal.com** is bought (T22).

**Waiting on the developer / client:**
- **Prem Sir's real login:** the developer runs `pnpm admin:create --email <his email> --name "Prem Sir"`. An AI must never handle his password.
- **[client-questions-2026-12-08.md](client-questions-2026-12-08.md)** to Prem Sir. Use each "if unsure" answer until he replies. Question 11 (set prices vs a per-piece drop) and 13 (who may change prices) already affect built code.
- **Nepali labels** in `src/messages/ne.json` were written by an AI: a native speaker should check them.
- **Logo files:** SVG, a reversed version (for green) and a black-only version. The current logo is cut from a PNG.
- **C1b** (Phase 2): does an agent keep his commission from the cash he collects? Default: yes.
- **Nepali digits** in Nepali mode: default English digits.
- **Other Supabase projects** in the organisation (`HimaVolt-project`, `quivo_test`): **ask before touching either.**
- The mockups canvas is shared publicly; only the developer can change that.

**Environment:**
- **Tools:** Node 26.14, pnpm 12.25.1, Supabase CLI 3.5.0 (`pnpm supabase`, logged in and linked to `pasalpal`). Vercel CLI is **not** installed. Docker is **not** running.
- **Main packages:** Next 16.5.0, React 19.3.1, Tailwind 4.3.5, @supabase/ssr 0.12.7, @supabase/supabase-js 2.120.0, Vitest 5.1.2, @playwright/test 1.65.2, lucide-react 1.88.0, nepali-date-converter 3.4.2, qrcode 1.5.4.
- **`.env.local`** (never commit, never print): `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `E2E_ADMIN_EMAIL`, `E2E_ADMIN_PASSWORD`. It has **Windows line endings**: in shell scripts use `eval "$(tr -d '\r' < .env.local)"`. Node scripts can use `process.loadEnvFile(".env.local")` (run them from the repo root so `@supabase/supabase-js` resolves).
- **Test logins** (delete at T22): `e2e-admin@pasalpal.test` (Super Admin) and `e2e-staff@pasalpal.test`; plus the role "E2E Test Role" and "E2E …" rows in Deleted items.
- **Commands:**

  | Command | What |
  |---|---|
  | `pnpm dev` | Dev server on port 3000 (or `pasalpal-dev` in `.claude/launch.json`) |
  | `pnpm lint`, `pnpm test`, `pnpm build` | Checks. **Use `pnpm build` for type errors** (route types are generated by it). |
  | `E2E_BASE_URL=http://localhost:3000 pnpm test:e2e` | All Playwright tests against a running dev server (~2 min). One file: add `e2e/products.spec.ts --project=laptop`. Supabase allows ~30 logins per 5 minutes; a full run uses ~13. |
  | `SHOTS_DIR=<folder> E2E_BASE_URL=http://localhost:3000 pnpm test:e2e e2e/product-list.spec.ts --project=laptop` | Also saves laptop/tablet/phone screenshots of the Products page into `<folder>` |
  | `pnpm supabase migration new <name>` | New migration file |
  | `pnpm supabase db push --remote --dry-run`, then `--yes` | Push migrations: **show the dry run and get the developer's OK first** |
  | `pnpm admin:create`, `pnpm login:unlock` | Make a Super Admin; unlock a login |

## 3. Files involved

**Docs:**

| File | What it is |
|---|---|
| `docs/HANDOFF.md` | This file |
| `tasks/todo.md` | Phase 1 tasks T1–T24 with checks and the build order |
| `tasks/plan.md` | Architecture decisions and risks |
| `docs/SPEC-draft.md` | The spec, v1.1 |
| `docs/DESIGN-SYSTEM.md` | Tokens, type, components |
| `docs/designs/` | The client's AURA images, the logo sheet, `REVIEW.md` |
| `docs/client-answers-*.md`, `docs/client-questions-2026-12-08.md` | Client answers; 13 open questions with "if unsure" defaults |

**Database** (`supabase/migrations/`, all 11 pushed):

| File | What |
|---|---|
| `…_health_check.sql`, `…_auth_lockout.sql` | T2 health check, T4 lockout |
| `…_profiles.sql`, `…_permissions.sql` | T5 staff profiles, T6 permissions (`has_permission`) |
| `20261208050612_audit.sql` | T7 `audit_log` (with `super_admin_only`), `audit_row()` trigger (first argument `'all'` or `'super_admin'`), `stamp_deleted()`, `deleted_items` view |
| `…_catalog.sql`, `…_category_photos.sql` | T8 categories, sub-categories, brands, `pick_or_add_*()`, `category-photos` bucket |
| `20261208063746_products.sql` | T9 products, sizes, `save_product()`, `may_set_prices()`, delete rules, latest `deleted_items` view. **The pattern to copy for new tables.** |
| `20261208071209_product_photos.sql` | T9 product photo columns, `product-photos` bucket |
| `20261208133052_costs.sql` | T11 `product_costs` (Super Admin only), `save_product()` with costs |
| `20261209052242_batches.sql` | T12 `product_batches`, `products.expiry_warn_days`, `expiry_batches()`, `save_product()` with warn days (**latest `save_product`**), latest `deleted_items` view |

**App code:**

| File | What it does |
|---|---|
| `src/app/globals.css` | All design tokens |
| `src/components/shell/*` | Side menu, top bar, phone nav, language switch; **`nav.ts`** is the menu data (with `permissions` to hide links); `gate.tsx` hides links; `popover.ts` places the shell's menus |
| `src/components/coming-soon.tsx` | Page header, `PageSkeleton`, "Coming soon" |
| `src/components/number-card.tsx` | The mockups' coloured number cards; with `href` a card is a filter (Products and Categories pages) |
| `src/components/type-or-pick.tsx` | Type-or-pick box (find or add a category/brand/…); `onClear`, `disabled`, `name` |
| **`src/components/select.tsx`** | The themed dropdown. Use it for every new dropdown, never a bare `<select>`. |
| **`src/components/floating.ts`** | `openBeside()`: puts any dropdown list in the top layer, below or above its box; `LIST_CLASS`, `optionClass` |
| `src/components/photo-picker.tsx` | Photo card (online search, upload, remove) used by categories and products; `shrinkPhoto()` |
| `src/components/switch-list.tsx` | On/off switch rows |
| `src/app/(app)/inventory/categories/*` | Categories page, one category (`[id]/`), `brands/`, `actions.ts` (`pickOrAdd*`), `catalog-ui.tsx` (`ConfirmDialog`, `Note`, tiles, lists) |
| **`src/app/(app)/inventory/products/*`** | `page.tsx` (the Inventory-mockup page: number cards, category list, stock/sales cards, banner), `product-browser.tsx` (the Inventory Management card: search, brand filter, view switch, photo cards), `product-table.tsx` (the List view, also on the Categories page; exports `Photo`, `Status`, `priceText`, `searchProducts`), `new/`, `[id]/` (+ `delete-product.tsx`), `actions.ts` (`saveProduct`, `deleteProduct`; also saves Prem Sir's costs), **`product-form.tsx`** (with `showCost`: the Cost field and profit/loss line), `product-ui.tsx` |
| `src/app/(app)/inventory/photo-actions.ts` | `searchOnlinePhotos`, `chooseOnlinePhoto`, `uploadPhoto`, `removePhoto` (owner `"categories"` or `"products"`), `fillMissingPhotos` |
| `src/app/(app)/settings/staff/*`, `permissions/*`, `records/*` | T5–T7 pages. `staff-ui.tsx` has the shared button classes (`heroButton`, `primaryButton`, `secondaryButton`, `dangerButton`). `records/actions.ts` has `RESTORABLE`. |
| `src/lib/auth.ts`, `auth-rules.ts` | `getCurrentUser()`, `requireSuperAdmin()`, login paths |
| `src/lib/permissions.ts`, `permission-rules.ts` | `can(key)`, the 3-layer rule |
| `src/lib/audit.ts`, `audit-rules.ts` | Reading the log and Deleted items; names for log lines |
| `src/lib/catalog.ts`, `catalog-rules.ts` | Reading categories/sub-categories/brands (with product counts, except `loadSubCategories()`, whose counts are 0); name rules |
| **`src/lib/products.ts`** | `loadProducts()`, `loadProduct()`, `productCounts()`, `priceRange()`, `listed()` → `ListedProduct` rows (with category, sub-category and brand ids) |
| **`src/lib/profit.ts`**, **`src/lib/costs.ts`** | T11: profit on cost maths (tested); `canSeeCosts()`, `loadCosts()` (server only) |
| **`src/lib/expiry.ts`**, **`src/lib/batches.ts`**, `src/lib/validation/batch.ts` | T12: expiry rules and BS/AD date text (tested); `loadBatches()`, `loadExpiryList()`, `nepalToday()` (server only); batch form and warn-days checks (tested) |
| `src/components/expiry-badge.tsx` | Expired / Expiring soon / days-left badge, used by the Batches card and the Expiry page |
| `src/app/(app)/inventory/expiry/page.tsx` | T12 Expiry Alerts page |
| `src/app/(app)/inventory/products/batch-actions.ts`, `[id]/batches-card.tsx` | T12 `saveBatch`, `deleteBatch`; the Batches card |
| **`src/lib/product-rules.ts`** | `UNITS`, `bestPrice`, `rsToPaisa` / `paisaToText`, `discountPct`, `compareSizes`, `unitFromSize` (all tested) |
| `src/lib/product-filters.ts` | Products page filters in the address: `readFilters`, `filterProducts`, `filtersHref`, `isFiltered` (tested) |
| `src/lib/validation/product.ts` | Product form checks → `save_product` payload; `emptySize()` |
| `src/lib/photo-search.ts`, `photo-rules.ts` | Openverse search, ranking, saving photos to our buckets, `photoUrl()` |
| `src/lib/format.ts`, `nepali-date.ts` | Rs lakh/crore; BS/AD, fiscal year |
| `src/lib/i18n*.ts`, `src/messages/en.json`, `ne.json` | Labels in both languages (`fill()` for `{blanks}`); a test checks both files have the same keys |
| `src/lib/supabase/*`, `src/proxy.ts` | Supabase clients (`createClient`, `createAdminClient(actorId)`), session refresh |
| `e2e/*.spec.ts`, **`e2e/test-rows.ts`** | Playwright: login, staff, permissions, records, catalog, products, product-list, **costs** (T11). `logInAsStaff()` (one-time link) is in `catalog.spec.ts`, `products.spec.ts` and `costs.spec.ts`; `costs.spec.ts` also logs staff in **through the API** (`verifyOtp` with the public key) to prove RLS. `test-rows.ts` has the shared `clearTestRows(db)`. |

**Outside the repo:**
- **Approved mockups:** [PasalPal screen mockups](https://claude.ai/artifact/Koubg8e8NmMQWxavVC8teR). Files `project/Inventory.dc.html` (T10), `ProductCategories.dc.html` (T8), `Main.dc.html` (Dashboard), `SalesDashboard.dc.html`, `DashboardBranches.dc.html`, `BrandBoard.dc.html`. Read them with the artifact tools (`list_files`, `read_file`). There is **no mockup for cost/profit** (T11 used the form's own style) and none for the **Expiry Alerts** page (T12): check the mockups first, then copy the nearest one's look (e.g. the Inventory page's cards and tables).
- **GitHub:** `himavolt3569-design/showroom-system`, branches `main` and `legacy-v0` (the old system, kept as a backup).
- **Supabase dashboard:** project `pasalpal`, Mumbai.
- **AI memory notes:** `~/.claude/projects/-home-praashon-Projects-showroom-system/memory/`.

## 4. What changed

**T12 session (2026-12-09), in order:**
1. Developer clicked through T11 → committed `4c6852a`, pushed.
2. **Developer's answers:** warning days default **30**; batches are added on a **Batches card on the product page**.
3. Tests first: `src/lib/expiry.test.ts` and `validation/batch.test.ts` (23), then warn-days tests in `validation/product.test.ts`; then the code.
4. Wrote `20261209052242_batches.sql`, rebuilt the PGlite harness: **45 checks** pass (codes, duplicates, who may add/read, `expiry_batches()` for expiry-only staff and others, anon, no delete, delete/restore, `size_deleted`, change log).
5. App: Batches card, Expiry Alerts page, warn days on the form, menu permission, change-log names, labels in English and Nepali. Lint, 185 unit tests, build pass.
6. Showed the dry run; **developer:** "Yes, push" → migration pushed.
7. `e2e/batches.spec.ts` passed; the full run showed it failed on a **second** run (an old deleted batch with the same name in Deleted items), fixed with a per-run batch name; passes on repeat. Full run: all other specs passed.
8. Laptop and phone screenshots; moved "optional" from the batch labels into the hints so the 4 fields line up.
9. Updated `tasks/todo.md` (T12 and Checkpoint C's first check ticked) and this handoff. **Not committed:** waiting for the developer's click-through.

**Decisions made in T12 without asking (easy to change):**
- Batches can be added by **"Add and edit products" or "Move stock"** (Storekeeper).
- A batch number is **required**; expiry date and warranty are optional.
- The expiry date is typed as **AD** (the date on the packet) with BS shown under it.
- The Expiry page shows **expired + expiring soon** by default; the third card shows every dated batch.
- Removing a size or product leaves its batches as they are (hidden with it; restoring a batch needs its size live).

**T11 session (2026-12-08 → 09), in order:**
1. Read the T10 handoff. Wrote the tests first: `src/lib/profit.test.ts` (16) and 6 cost tests in `validation/product.test.ts`; then the code.
2. Wrote `20261208133052_costs.sql` (new `product_costs` table, new `save_product()`), rebuilt the PGlite harness and ran **27 database checks** as Super Admin, as a staff login with **every** switch on, and as anon. All passed.
3. App: `src/lib/costs.ts`, the cost field and profit/loss line on the form, cost in the save action, "Cost price" lines in the change log, labels in English and Nepali.
4. Lint, 161 unit tests and the build passed. Showed the dry run; **developer:** "Yes, push" → migration pushed.
5. New `e2e/costs.spec.ts` (2 tests) passed first time; full e2e run **23 passed, 0 failed**. Laptop and phone screenshots shown (profit in green, loss in red).
6. Updated `tasks/todo.md` (T11 ticked) and this handoff. **Not committed:** waiting for the developer's click-through.

**Decisions made in T11 without asking (defaults from the T10 handoff; easy to change):**
- Cost is **per size**, not per product.
- **No profit column** on the Products list yet, and no profit per quantity set.
- **Clearing a cost** sets it to null; the row stays and old values are in the change log. It is not a soft delete and not in Deleted items.
- A cost **above the selling price is allowed** (shown as a red "Loss"); a cost of 0 is refused.

**T10 session (2026-12-08), in short:** built the Products page as the Inventory mockup (photo grid, category list, brand filter, filters in the address, List view); `NumberCard` moved to `src/components/`; new `src/lib/product-filters.ts` (+ 11 tests) and `e2e/product-list.spec.ts`; test cleanup moved into `e2e/test-rows.ts`. Committed `e310e3b`, pushed.

**Decisions still standing from T9 (easy to change if the client asks):**
- No product form in the mockups, so it copies the **Add Staff form** layout (centered white cards, labels above fields, one green Save).
- **Discount isn't stored:** MRP and selling price are; "% off MRP" is shown.
- **Commission %** is on the product (default %); per-agent % is Phase 2.
- **No automatic photo for products** (a wrong photo is worse than none). Categories still get one automatically.
- A size picked from a sub-category is saved as **text**, not linked to the sub-category.
- A save that fails in the database still uses up a product number. Rare and harmless.
- Removing a size deletes it (to Deleted items) on save. **When stock exists (T13), refuse removing a size that has stock.**

**Earlier sessions, in short:** T1–T3 foundation and shell; T4 login and lockout; T5 staff with QR first login; T6 the 3-layer permissions; T7 change log and Deleted items; T8 categories/brands with photos and filter cards; then the client's new build order (counter and staff sales dashboards moved up); T9 products, sizes, prices, photos, themed dropdowns. Full notes in the older handoffs (see the top).

## 5. What failed + why

These are also the **rules** for new work.

| What failed | Why, and the rule now |
|---|---|
| "URL data outside of `<Suspense>`" | Next 16.5 has Cache Components on. **Rule:** a page reading `params`, `searchParams`, `cookies()` or data does it in a child component inside `<Suspense fallback={<PageSkeleton />}>` (see any page). |
| "Next.js encountered the unstable value `Date.now()`" | The Supabase client reads the clock when created. **Rule:** `await io()` before creating it in rendering server code (done in `getCurrentUser()`). |
| "Could not validate `instant`" warnings | The shell awaited the user above `{children}`. **Rule:** never await the user in a layout; pass the promise and `use()` it in its own `<Suspense>`. A long-running dev server can also give false alarms: re-check on a fresh one. |
| `curl` said the Supabase URL was malformed | `.env.local` has Windows line endings. Strip `\r` in shell scripts. |
| Public sign-up was on, twice | New Supabase projects start with it on. Check `GET <url>/auth/v1/settings` → `disable_signup: true`. |
| `tabular-nums` did nothing | Poppins has no equal-width digits. **Rule:** right-align numbers in tables. |
| Active menu pill had pale text | Two text colours on one element. **Rule:** never apply active and inactive classes together. |
| Menus or dropdown lists opened in the wrong place or got covered | Popovers live in the top layer; `absolute` lists get covered by the bottom tabs and ＋. **Rule:** shell menus use `onToggle={openUnderButton}`; dropdown lists use `openBeside()`; use `Select` / `TypeOrPick`, never a bare `<select>`. |
| T7 page broke: "column roles.deleted_at does not exist" | Code ran before its migration was pushed. **Rule:** push the migration (with OK) before clicking through. |
| `supabase start` can't test SQL | Docker isn't running. **Rule:** test migrations on PGlite in the scratchpad: `npm i @electric-sql/pglite@0.3`, stub the roles `anon`/`authenticated`/`service_role` with Supabase's default grants on `public`, `auth.uid()`/`auth.jwt()` read from `set_config`, `auth.users` (incl. `raw_app_meta_data`, `raw_user_meta_data`), `auth.sessions`, `storage.buckets`; run every migration in order, then rule checks as each role, each inside a transaction with `set local role` and `set_config('request.jwt.claims', …, true)`. T11's harness (`run.mjs`, ~150 lines) was in the session scratchpad and is gone; rebuild it the same way for T12. |
| `supabase db push` blocked by auto mode | It needs the developer's OK in chat. **Rule:** show the dry run, ask, then push. |
| Reading `.env.local` values blocked | Correct: an AI shouldn't hold the test password. **Rule:** drive logged-in checks through Playwright (the specs read the env); for screenshots use `SHOTS_DIR` or a throwaway `e2e/zz-*.spec.ts`, deleted afterwards. |
| `PageProps<…>` type errors in `tsc` | Route types come from `next build`/`next dev`. **Rule:** use `pnpm build` for type checks. Lint doesn't catch everything (a duplicate variable name broke T9's build). |
| A page file can't export extra components | Next type-checks page exports. Shared bits go in `*-ui.tsx` or `src/components/`. |
| "More than one relationship found for 'profiles' and 'roles'" | `roles.created_by` also points at profiles. **Rule:** name the link, e.g. `roles!profiles_role_id_fkey(name)`. |
| Upsert failed on column grants | PostgREST upsert updates every sent column. **Rule:** update, then insert if no row. |
| Playwright found two `alert`/`status`/`searchbox` elements | Next's route announcer, "All Systems Online" and the top-bar search. **Rule:** look inside `getByRole("main")`. |
| T9: the edit form lost "Saved." and could add a new size twice | The form remounted and new sizes didn't learn their ids. **Rule:** `saveProduct` returns size ids in form order; the form keys on the product id. |
| Openverse is slow (8–16 s) and ~4 in 10 searches answer 504 | Built around it: parallel sources, 20 s limits, one retry, a day's cache, photos copied to our buckets. If it gets worse, a free **Pexels** key would be faster; `photo-search.ts` is the one place to change. |
| Automatic category photos were wrong for some names | Tags are loose (robot vacuum for "Toilet Cleaner"). Only StockSnap photos whose title has every word are picked automatically. |
| T10: test categories piled up ("category_in_use") | Each spec cleared categories with one update; one test category still holding a sub-category not named "E2E …" ("1L", picked as a size) made the whole update fail every run. **Rule:** use `clearTestRows(db)` from `e2e/test-rows.ts` (products first, also what sits inside "E2E …" categories, categories one at a time). Tests must work on any run. |
| T10: Playwright "strict mode" on tables and links | The Products page has two tables (List view + the movements card's headings), and the edit pencil's name "Open X" contains X. **Rule:** pick the table by a column header; use `exact: true` for product-name links. |
| T10: sub-category chips didn't show | `loadSubCategories()` returns `productCount: 0` for every row. **Rule:** count from the loaded products (as `products/page.tsx` does), or fix `loadSubCategories()` if more pages need counts. |
| Only one `next dev` per folder | Next 16.5 refuses a second one; `preview_start` fails if the developer's server runs on port 3000. **Rule:** test against it with `E2E_BASE_URL=http://localhost:3000`. |
| Empty `E2E_ADMIN_*=` lines appeared in `.env.local` once | Something outside the session appended them. If tests say the variables are missing, check for duplicates. |
| Vercel site "didn't open" after adding env vars (fixed) | Most likely deployed before the vars existed (`NEXT_PUBLIC_` values are built in; redeploy). `E2E_*` vars don't belong on Vercel. |
| T11: a PGlite check said a shared log line "mentions cost" | False alarm: the test switched on every permission for staff, including `cost.view`, and that switch row is logged. `cost.view`/`profit.view` are Super Admin-only and do nothing for staff. **Rule:** search log values for real column names (`cost_paisa`), not loose words. |
| T11: first screenshots missed the fields | Scrolling to a heading left the cost row off-screen. **Rule:** in screenshot specs, `scrollIntoView({ block: "center" })` on the field you want to show. |
| Unknown addresses return 200, not 404 | The catch-all page decides while streaming. Harmless behind a login. |

## 6. Next step

Do these in order.

1. **Finish T12 (needs the developer):**
   - Ask the developer to click through: open a product, add a batch with an expiry date (see BS under the date box), see the badge; open **Inventory → Expiry Alerts**, tap the cards; change "Warn before expiry (days)" and see the list change.
   - On their OK: **commit** the files listed in section 2 (this also completes **Checkpoint C**), then **ask before pushing**.
2. **T13: warehouse stock in and out (the ledger)**, see todo.md "T13". Stock per size **and per batch** (`product_batches.id`); stock-in may create a batch on the spot (same rules as `saveBatch`). Refuse removing a size, or deleting a batch, that has stock. Fill the Products page's stock cards and the Stock column.
3. **Prem Sir's real login:** the developer runs `pnpm admin:create --email <his email> --name "Prem Sir"`.
4. **Send Prem Sir the client questions** ([client-questions-2026-12-08.md](client-questions-2026-12-08.md)) if not sent yet.
5. **After T13:** T15, T16, T17, T23, T24 (build order in section 1).
6. **Possible later asks from the developer:** the mockup's "All Categories" dropdown instead of the brand one, different number cards on the Products page, a real small thumbnail for photos, a profit column for Prem Sir.
7. **Next.js 16.5.1 is out.** Upgrade only if the developer asks.

**Every new table follows the T9 pattern** (see `20261208063746_products.sql`): `deleted_at`/`deleted_by` + `stamp_deleted()`, `touch_updated_at()`, `audit_row('all', 'id')` (`'super_admin'` for Prem Sir-only tables, as `product_costs`), RLS with `has_permission('…')` (`is_super_admin()` for Prem Sir-only tables), column grants, a line in the `deleted_items` view, the table in `RESTORABLE` (`records/actions.ts`), its name in `records.tables` in both message files, `deleted_at is null` everywhere live rows are listed, `can('…')` in pages, hidden menu items, and secret-key writes through `createAdminClient(me.id)` so the log names the person.

### How to work with this developer

- **Plain, simple English.** Ask **one question at a time**, with your best guess as the first option.
- **Client questions** go in numbered lists in `docs/`, each with an "if unsure" default; the developer carries them to Prem Sir.
- **Client answers arrive garbled** (transcribed speech): "Iceva" = eSewa, "Delhi" = daily, "shells" = sales, "vir shell" = Vercel, "superb stuff" = Supabase, "FO printer" = A4 printer, "LA and Cod" = lakh and crore, "mash right men" = master admin, "peace" = piece, "cartoon" = carton.
- **Follow the client's designs exactly.** Don't redesign for style. Where something must differ, keep the element in place, change its wording, and say so.
- **Don't commit, push, delete or push migrations** without the developer's OK in chat.
- **Push as `himavolt3569-design`:** `GH_TOKEN="$(gh auth token -u himavolt3569-design)" git push origin main` (the active `Praashon` account gets a 403). Ask before each push.
- **After each task:** the developer clicks through it, then we commit. Show screenshots (laptop and phone) as proof.
