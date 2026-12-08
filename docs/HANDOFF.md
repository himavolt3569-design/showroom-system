# Handoff: PasalPal (Showroom System rebuild)

- **Written:** 2026-12-08, after **T10** (Products page as the Inventory mockup) was approved, committed (`e310e3b`, handoff `8732f06`) and **pushed**. The working tree was clean and in step with GitHub `main` before this file was rewritten.
- **For:** the next session, human or AI, starting with no memory of this one. Read this first, then:
  1. [tasks/todo.md](../tasks/todo.md): the work to do. **Follow the build order at its top** (T1–T10 are ticked).
  2. [tasks/plan.md](../tasks/plan.md): why it's built that way.
  3. [docs/SPEC-draft.md](SPEC-draft.md): the business rules.
  4. [docs/DESIGN-SYSTEM.md](DESIGN-SYSTEM.md): the look.
  5. [AGENTS.md](../AGENTS.md): **read `node_modules/next/dist/docs/` before writing Next.js code** (Next 16.5 differs from older versions).
- **Working folder:** `/home/praashon/Projects/showroom-system`
- **Older, longer handoffs** are in git: discovery `61f256e`, design and planning `6b7cd54`, T1–T3 `1406786`, T4 `93abd0a`, T8 `115d3f8` (full T5–T8 notes), T9 `8d16a10` (full T9 notes), T10 `8732f06`.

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
- **Build order** (client's request, 2026-12-08, developer's OK): T7 → T8 → T9 → T10 → **T11** → T12 → T13 → T15 → T16 → T17 → T23 (showroom counter, internet only) → T24 (staff "My sales" dashboard) → T14 → T18 → T19 → T20 → T21 → T22.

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
| **T10** | **`e310e3b`** | **Products page as the Inventory mockup**: photo grid, category list, filters in the address, List view. Details below. |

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

**Tests now:** lint, build, **139 unit tests** and **21 end-to-end tests** pass.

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

**Database** (`supabase/migrations/`, all 9 pushed; T10 added none):

| File | What |
|---|---|
| `…_health_check.sql`, `…_auth_lockout.sql` | T2 health check, T4 lockout |
| `…_profiles.sql`, `…_permissions.sql` | T5 staff profiles, T6 permissions (`has_permission`) |
| `20261208050612_audit.sql` | T7 `audit_log` (with `super_admin_only`), `audit_row()` trigger (first argument `'all'` or `'super_admin'`), `stamp_deleted()`, `deleted_items` view |
| `…_catalog.sql`, `…_category_photos.sql` | T8 categories, sub-categories, brands, `pick_or_add_*()`, `category-photos` bucket |
| `20261208063746_products.sql` | T9 products, sizes, `save_product()`, `may_set_prices()`, delete rules, latest `deleted_items` view. **The pattern to copy for new tables.** |
| `20261208071209_product_photos.sql` | T9 product photo columns, `product-photos` bucket |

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
| **`src/app/(app)/inventory/products/*`** | `page.tsx` (the Inventory-mockup page: number cards, category list, stock/sales cards, banner), `product-browser.tsx` (the Inventory Management card: search, brand filter, view switch, photo cards), `product-table.tsx` (the List view, also on the Categories page; exports `Photo`, `Status`, `priceText`, `searchProducts`), `new/`, `[id]/` (+ `delete-product.tsx`), `actions.ts` (`saveProduct`, `deleteProduct`), **`product-form.tsx`** (T11 adds the cost field here), `product-ui.tsx` |
| `src/app/(app)/inventory/photo-actions.ts` | `searchOnlinePhotos`, `chooseOnlinePhoto`, `uploadPhoto`, `removePhoto` (owner `"categories"` or `"products"`), `fillMissingPhotos` |
| `src/app/(app)/settings/staff/*`, `permissions/*`, `records/*` | T5–T7 pages. `staff-ui.tsx` has the shared button classes (`heroButton`, `primaryButton`, `secondaryButton`, `dangerButton`). `records/actions.ts` has `RESTORABLE`. |
| `src/lib/auth.ts`, `auth-rules.ts` | `getCurrentUser()`, `requireSuperAdmin()`, login paths |
| `src/lib/permissions.ts`, `permission-rules.ts` | `can(key)`, the 3-layer rule |
| `src/lib/audit.ts`, `audit-rules.ts` | Reading the log and Deleted items; names for log lines |
| `src/lib/catalog.ts`, `catalog-rules.ts` | Reading categories/sub-categories/brands (with product counts, except `loadSubCategories()`, whose counts are 0); name rules |
| **`src/lib/products.ts`** | `loadProducts()`, `loadProduct()`, `productCounts()`, `priceRange()`, `listed()` → `ListedProduct` rows (with category, sub-category and brand ids) |
| **`src/lib/product-rules.ts`** | `UNITS`, `bestPrice`, `rsToPaisa` / `paisaToText`, `discountPct`, `compareSizes`, `unitFromSize` (all tested) |
| `src/lib/product-filters.ts` | Products page filters in the address: `readFilters`, `filterProducts`, `filtersHref`, `isFiltered` (tested) |
| `src/lib/validation/product.ts` | Product form checks → `save_product` payload; `emptySize()` |
| `src/lib/photo-search.ts`, `photo-rules.ts` | Openverse search, ranking, saving photos to our buckets, `photoUrl()` |
| `src/lib/format.ts`, `nepali-date.ts` | Rs lakh/crore; BS/AD, fiscal year |
| `src/lib/i18n*.ts`, `src/messages/en.json`, `ne.json` | Labels in both languages (`fill()` for `{blanks}`); a test checks both files have the same keys |
| `src/lib/supabase/*`, `src/proxy.ts` | Supabase clients (`createClient`, `createAdminClient(actorId)`), session refresh |
| `e2e/*.spec.ts`, **`e2e/test-rows.ts`** | Playwright: login, staff, permissions, records, catalog, products, product-list. `logInAsStaff()` (one-time link) is in `catalog.spec.ts` and `products.spec.ts`. `test-rows.ts` has the shared `clearTestRows(db)`. |

**Outside the repo:**
- **Approved mockups:** [PasalPal screen mockups](https://claude.ai/artifact/Koubg8e8NmMQWxavVC8teR). Files `project/Inventory.dc.html` (T10), `ProductCategories.dc.html` (T8), `Main.dc.html` (Dashboard), `SalesDashboard.dc.html`, `DashboardBranches.dc.html`, `BrandBoard.dc.html`. Read them with the artifact tools (`list_files`, `read_file`). There is **no mockup for cost or profit**: put the cost field on the product form in the form's own style.
- **GitHub:** `himavolt3569-design/showroom-system`, branches `main` and `legacy-v0` (the old system, kept as a backup).
- **Supabase dashboard:** project `pasalpal`, Mumbai.
- **AI memory notes:** `~/.claude/projects/-home-praashon-Projects-showroom-system/memory/`.

## 4. What changed

**T10 session (2026-12-08), in order:**
1. Read the T9 handoff, read the Inventory mockup, and built T10 as in section 2. No database change.
2. `NumberCard` moved from the Categories page into `src/components/number-card.tsx`; `ProductTable` can take its search text from outside; `ListedProduct` gained `categoryId`, `subCategoryId`, `brandId`.
3. New `src/lib/product-filters.ts` (+ 11 tests) and `e2e/product-list.spec.ts` (seeds "E2E List …" products with photos, checks every filter, search and the List view; deletes them at the end).
4. Fixed the test cleanup (section 5) and moved it into `e2e/test-rows.ts`, used by the catalog, products and product-list specs. The T9 products spec now checks its row in the List view (`?view=list`).
5. Laptop, tablet and phone screenshots were shown; **developer:** "Looks good, commit" → `e310e3b`, then the handoff `8732f06`; **developer:** "Yes, push" → pushed as `himavolt3569-design`.
6. This handoff was rewritten for a fresh session (developer's request).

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
| `supabase start` can't test SQL | Docker isn't running. **Rule:** test migrations on PGlite in the scratchpad: `npm i @electric-sql/pglite@0.3`, stub the roles `anon`/`authenticated`/`service_role` with Supabase's default grants on `public`, `auth.uid()`/`auth.jwt()` read from `set_config`, `auth.users` (incl. `raw_app_meta_data`, `raw_user_meta_data`), `auth.sessions`, `storage.buckets`; run every migration in order, then rule checks as each role. (T9's harness is gone; rebuild it for T11's RLS checks.) |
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
| Unknown addresses return 200, not 404 | The catch-all page decides while streaming. Harmless behind a login. |

## 6. Next step

Do these in order.

1. **Start T11: cost price and profit on cost (Super Admin only)** (todo.md "T11").
   - **Table `product_costs`** in a new migration (`pnpm supabase migration new costs`): one cost per size (`variant_id` → `product_variants`), `cost_paisa`, plus the usual columns. Follow the T9 pattern below, with **`audit_row('super_admin', 'id')`** so its log lines are Super Admin-only (`audit_log.super_admin_only`). **RLS: only `is_super_admin()`** may select, insert, update; no permission key opens it. Keep cost **out of** `products` / `product_variants`, so no other query can leak it.
   - **Profit maths** in `src/lib/profit.ts` (+ tests, written first): Rs profit, **% on cost** (bought Rs 50, sold Rs 70 → Rs 20, 40%), and the overall **weighted %** across items. Label it "profit on cost". Decide and test: no cost → no profit shown (never 100%); a zero or missing price → no profit.
   - **Product form:** a **Cost (Rs)** field per size that **only Prem Sir sees** (decide on the server with `(await getCurrentUser()).role === "super_admin"`, as `requireSuperAdmin()` in `src/lib/auth.ts` does; don't even send cost to others), with "Profit Rs X (Y% on cost)" beside the selling price. Save through a Super Admin-only function or server action, as the logged-in person.
   - **Checks:** a staff login gets **nothing** from `product_costs`, even straight through the API (test on PGlite and in an e2e test with `e2e-staff@pasalpal.test`). Cost doesn't appear in Deleted items or the change log for staff.
   - **Push the migration only after showing the dry run and getting the developer's OK.** Then lint, `pnpm test`, `pnpm build`, e2e, laptop + phone screenshots, update this handoff and todo.md, and **ask the developer to click through before committing**.
   - **Questions to ask the developer (one at a time) if they come up:** should cost be per size (default) or per product? Should T11 also show a profit column on the Products list for him (default: not yet, keep T11 small)?
2. **Prem Sir's real login:** the developer runs `pnpm admin:create --email <his email> --name "Prem Sir"`.
3. **Send Prem Sir the client questions** if not sent yet.
4. **After T11:** T12 (batches, expiry, warranty, "Expiring soon"), T13 (stock ledger: fills the Products page's stock cards, the Stock column and stock badges; refuse removing a size that has stock).
5. **Possible later asks from the developer:** the mockup's "All Categories" dropdown instead of the brand one, different number cards on the Products page, or a real small thumbnail for photos.
6. **Next.js 16.5.1 is out.** Upgrade only if the developer asks.

**Every new table follows the T9 pattern** (see `20261208063746_products.sql`): `deleted_at`/`deleted_by` + `stamp_deleted()`, `touch_updated_at()`, `audit_row('all', 'id')` (`'super_admin'` for cost), RLS with `has_permission('…')` (`is_super_admin()` for cost), column grants, a line in the `deleted_items` view, the table in `RESTORABLE` (`records/actions.ts`), its name in `records.tables` in both message files, `deleted_at is null` everywhere live rows are listed, `can('…')` in pages, hidden menu items, and secret-key writes through `createAdminClient(me.id)` so the log names the person.

### How to work with this developer

- **Plain, simple English.** Ask **one question at a time**, with your best guess as the first option.
- **Client questions** go in numbered lists in `docs/`, each with an "if unsure" default; the developer carries them to Prem Sir.
- **Client answers arrive garbled** (transcribed speech): "Iceva" = eSewa, "Delhi" = daily, "shells" = sales, "vir shell" = Vercel, "superb stuff" = Supabase, "FO printer" = A4 printer, "LA and Cod" = lakh and crore, "mash right men" = master admin, "peace" = piece, "cartoon" = carton.
- **Follow the client's designs exactly.** Don't redesign for style. Where something must differ, keep the element in place, change its wording, and say so.
- **Don't commit, push, delete or push migrations** without the developer's OK in chat.
- **Push as `himavolt3569-design`:** `GH_TOKEN="$(gh auth token -u himavolt3569-design)" git push origin main` (the active `Praashon` account gets a 403). Ask before each push.
- **After each task:** the developer clicks through it, then we commit. Show screenshots (laptop and phone) as proof.
