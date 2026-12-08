# Handoff: PasalPal (Showroom System rebuild)

- **Written:** 2026-12-08, after **T10** (the Products page as the Inventory mockup: photo grid, filters, list view) was **built and tested but not yet committed**: it waits for the developer's click-through and OK. T9 is committed and pushed as **`7f77006`**.
- **For:** the next session, human or AI, starting with no memory of this one. Read this first, then:
  1. [tasks/todo.md](../tasks/todo.md): the work to do. **Follow the build order at its top** (T1–T10 are ticked).
  2. [tasks/plan.md](../tasks/plan.md): why it's built that way.
  3. [docs/SPEC-draft.md](SPEC-draft.md): the business rules.
  4. [docs/DESIGN-SYSTEM.md](DESIGN-SYSTEM.md): the look.
  5. [AGENTS.md](../AGENTS.md): **read `node_modules/next/dist/docs/` before writing Next.js code** (Next 16.5 differs from older versions).
- **Working folder:** `/home/praashon/Projects/showroom-system`
- **Older, longer handoffs** are in git: discovery `61f256e`, design and planning `6b7cd54`, T1–T3 `1406786`, T4 `93abd0a`, T8 `115d3f8` (has the full T5–T8 notes).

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
- **Build order** (client's request, 2026-12-08, developer's OK): T7 → T8 → T9 → **T10** → T11 → T12 → T13 → T15 → T16 → T17 → T23 (showroom counter, internet only) → T24 (staff "My sales" dashboard) → T14 → T18 → T19 → T20 → T21 → T22.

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
| T9 | `7f77006` | Products and sizes (`/inventory/products`), details below |
| **T10** | **not committed** | **Products page as the Inventory mockup**: photo grid, category list, filters in the address, List view; details below |

**T9 in detail (what T10 builds on):**
- **Tables:** `products` (code **P0001…**, name, category, optional sub-category and brand, description, `commission_pct` = default agent commission % of MRP, `photo_path`, `photo_credit`) and `product_variants` = sizes (code **P0001-1…**, `size` text or null for "one size", `unit`, `pack_size`, `mrp_paisa`, `price_paisa`, `qty_prices` jsonb, maker's `barcode`, `sort`). **Money is whole paisa** (Rs 150 = 15000).
- **Database rules:** selling price ≤ MRP; set prices 2–1000 pieces, ≤ MRP × qty; size names unique per product; barcodes unique among live sizes; a dozen is 12; the sub-category must belong to the category. **`save_product(p jsonb)`** saves a product and all its sizes in one go, as the logged-in person; sizes left off the form go to Deleted items. A category, sub-category or brand with live products **can't be deleted**.
- **Prices need "Change prices" (`prices.edit`)**, checked in the database (`may_set_prices()`). No role has it by default, so only Prem Sir sets prices. Others with "Add and edit products" see the price fields locked.
- **Price by quantity:** `bestPrice(qty, unitPrice, sets, mrp)` in `src/lib/product-rules.ts` gives the customer the cheapest mix (Harpic: 1 = Rs 150, 2 = Rs 280, 3 = Rs 400 → 5 pieces = 3 + 2 = Rs 680), never above MRP × qty. **The counter (T23) must use it.**
- **Pages:** `/inventory/products` (Product List with search by name, code or brand), `/inventory/products/new`, `/inventory/products/[id]` (edit + Delete product; read-only view for see-only staff). The form has 3 cards: **Photo**, **Product details**, **Sizes and prices** (size, Sold by, pieces inside, MRP, selling price with "% off MRP", maker's barcode, price by quantity with a live example).
- **Developer's additions to T9:**
  - **Product photos:** **Find photos online** (free CC0/public-domain photos from Openverse, starting from the product name) or **Upload from device** (shrunk to ≤800px WebP in the browser). On the Add form the photo is saved right after the product. Public bucket `product-photos`. Shown in the Product List.
  - **Size from sub-categories:** under each Size box, **"Pick from ‹category› sub-categories (N)"** shows that category's sub-categories as chips, smallest first (`compareSizes`), and picking one also sets **Sold by** from the name (`unitFromSize`: "500 ml" → ml, "1 liter" → Litre, "Carton of 24" → Carton with 24 inside). Typing a size by hand still works.
  - **Dropdowns:** every dropdown is the themed `Select` (no grey browser dropdowns left) and every dropdown list opens in the browser's **top layer**, below its box or **flipped above** near the screen bottom, so nothing covers it.
- **Tests at T9:** lint, build, **128 unit tests** and **20 end-to-end tests** (laptop + phone) pass.

**T10 in detail (built 2026-12-08, not committed):**
- **Layout** copies `project/Inventory.dc.html`: 4 number cards (**Total Products** with "N sizes in all", **Total Stock Value** "Comes with Stock", **No Price Yet** = a filter, **Low Stock Alerts** "Comes with Stock"); the **Inventory Management** card (search, **All Brands** dropdown, **Photos / List** switch, orange **Add Product**; **category list** on the left with photo and count, busiest first; **product photo cards** on the right: photo, name, code · sizes, price or "No price yet" badge, edit pencil or ›); beside it **Stock Alerts** and **Top Selling Products**; below **Inventory Stock Overview**, **Recent Stock Movements** (table headings kept) and the green **Grow Your Business with PasalPal** banner (Learn More → `/guide`). Stock/sales cards show an info badge ("Comes with Stock" / "Comes with Sales") and one sentence, never numbers.
- **Changed from the mockup on purpose:** the header dropdown filters by **brand** (the category list already filters by category); the card's cart button is an **edit pencil** (no counter yet); cards show **code · sizes** where the mockup shows stock; the 4 number cards are Products/No-price instead of Sales/Customers/Profit (those belong to the Dashboard); the page title stays "Products".
- **Filters live in the address** (`src/lib/product-filters.ts`, tested): `?category=&sub=&brand=&price=none&view=list`. Odd values are ignored. Choosing another category drops the sub-category. When a category is chosen, its sub-categories that have products show as **chips**. The typed search stays in the page (instant) and searches name, code or brand in both views.
- **Phone/tablet:** the category list becomes a sideways-scrolling row; cards 2 per row on a phone, 3–5 by width (container queries); the round orange ＋ stays.
- **Photos:** lazy `<img>`, product photos are 2–29 KB WebP. On Chrome's "3G" preset one photo took ~1 s. A separate small thumbnail would need a server image library (e.g. `sharp`) or Supabase image transforms (paid plan); not added.
- **`NumberCard`** moved to `src/components/number-card.tsx` (Categories page uses it too). **`ProductTable`** takes an outside `query`, and exports `Photo`, `Status`, `priceText`, `searchProducts`.
- **Tests at T10:** lint, build, **139 unit tests** and **21 end-to-end tests** pass (new `e2e/product-list.spec.ts`; with `SHOTS_DIR=<folder>` it also saves laptop/tablet/phone screenshots).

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
- **`.env.local`** (never commit, never print): `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `E2E_ADMIN_EMAIL`, `E2E_ADMIN_PASSWORD`. It has **Windows line endings**: in shell scripts use `eval "$(tr -d '\r' < .env.local)"`.
- **Test logins** (delete at T22): `e2e-admin@pasalpal.test` (Super Admin) and `e2e-staff@pasalpal.test`; plus the role "E2E Test Role" and "E2E …" rows in Deleted items.
- **Commands:**

  | Command | What |
  |---|---|
  | `pnpm dev` | Dev server on port 3000 (or `pasalpal-dev` in `.claude/launch.json`) |
  | `pnpm lint`, `pnpm test`, `pnpm build` | Checks. **Use `pnpm build` for type errors** (route types are generated by it). |
  | `E2E_BASE_URL=http://localhost:3000 pnpm test:e2e` | All Playwright tests against a running dev server. One file: add `e2e/products.spec.ts --project=laptop`. Supabase allows ~30 logins per 5 minutes; a full run uses ~12. |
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

**Database** (`supabase/migrations/`, all 9 pushed):

| File | What |
|---|---|
| `…_health_check.sql`, `…_auth_lockout.sql` | T2 health check, T4 lockout |
| `…_profiles.sql`, `…_permissions.sql` | T5 staff profiles, T6 permissions (`has_permission`) |
| `…_audit.sql` | T7 `audit_log`, `audit_row()` trigger, `stamp_deleted()`, `deleted_items` view |
| `…_catalog.sql`, `…_category_photos.sql` | T8 categories, sub-categories, brands, `pick_or_add_*()`, `category-photos` bucket |
| `20261208063746_products.sql` | T9 products, sizes, `save_product()`, `may_set_prices()`, delete rules, latest `deleted_items` view |
| `20261208071209_product_photos.sql` | T9 product photo columns, `product-photos` bucket |

**App code:**

| File | What it does |
|---|---|
| `src/app/globals.css` | All design tokens |
| `src/components/shell/*` | Side menu, top bar, phone nav, language switch; **`nav.ts`** is the menu data (with `permissions` to hide links); `gate.tsx` hides links; `popover.ts` places the shell's menus |
| `src/components/coming-soon.tsx` | Page header, `PageSkeleton`, "Coming soon" |
| `src/components/type-or-pick.tsx` | Type-or-pick box (find or add a category/brand/…); `onClear`, `disabled`, `name` |
| **`src/components/select.tsx`** | The themed dropdown. Use it for every new dropdown, never a bare `<select>`. |
| **`src/components/floating.ts`** | `openBeside()`: puts any dropdown list in the top layer, below or above its box; `LIST_CLASS`, `optionClass` |
| **`src/components/photo-picker.tsx`** | Photo card (online search, upload, remove) used by categories and products; `shrinkPhoto()` |
| `src/components/switch-list.tsx` | On/off switch rows |
| `src/app/(app)/inventory/categories/*` | Categories page, one category (`[id]/`), `brands/`, `actions.ts` (`pickOrAdd*`), `catalog-ui.tsx` (`ConfirmDialog`, `Note`, tiles, lists) |
| **`src/app/(app)/inventory/products/*`** | `page.tsx` (the Inventory-mockup page: number cards, category list, stock/sales cards, banner), **`product-browser.tsx`** (the Inventory Management card: search, brand filter, view switch, photo cards), `new/`, `[id]/` (+ `delete-product.tsx`), `actions.ts` (`saveProduct`, `deleteProduct`), `product-form.tsx`, **`product-table.tsx`** (Product List = the List view, also used on the Categories page), `product-ui.tsx` |
| **`src/lib/product-filters.ts`** | Products page filters in the address: `readFilters`, `filterProducts`, `filtersHref`, `isFiltered` (tested) |
| `src/components/number-card.tsx` | The mockups' coloured number cards; with `href` a card is a filter |
| `src/app/(app)/inventory/photo-actions.ts` | `searchOnlinePhotos`, `chooseOnlinePhoto`, `uploadPhoto`, `removePhoto` (owner `"categories"` or `"products"`), `fillMissingPhotos` |
| `src/app/(app)/settings/staff/*`, `permissions/*`, `records/*` | T5–T7 pages. `staff-ui.tsx` has the shared button classes (`heroButton`, `primaryButton`, `secondaryButton`, `dangerButton`). `records/actions.ts` has `RESTORABLE`. |
| `src/lib/auth.ts`, `auth-rules.ts` | `getCurrentUser()`, `requireSuperAdmin()`, login paths |
| `src/lib/permissions.ts`, `permission-rules.ts` | `can(key)`, the 3-layer rule |
| `src/lib/audit.ts`, `audit-rules.ts` | Reading the log and Deleted items; names for log lines |
| `src/lib/catalog.ts`, `catalog-rules.ts` | Reading categories/sub-categories/brands (with product counts); name rules |
| **`src/lib/products.ts`** | `loadProducts()`, `loadProduct()`, `productCounts()`, `listed()` → `ListedProduct` rows |
| **`src/lib/product-rules.ts`** | `UNITS`, `bestPrice`, `rsToPaisa` / `paisaToText`, `discountPct`, `compareSizes`, `unitFromSize` (all tested) |
| `src/lib/validation/product.ts` | Product form checks → `save_product` payload; `emptySize()` |
| `src/lib/photo-search.ts`, `photo-rules.ts` | Openverse search, ranking, saving photos to our buckets, `photoUrl()` |
| `src/lib/format.ts`, `nepali-date.ts` | Rs lakh/crore; BS/AD, fiscal year |
| `src/lib/i18n*.ts`, `src/messages/en.json`, `ne.json` | Labels in both languages (`fill()` for `{blanks}`); a test checks both files have the same keys |
| `src/lib/supabase/*`, `src/proxy.ts` | Supabase clients (`createClient`, `createAdminClient(actorId)`), session refresh |
| `e2e/*.spec.ts` | Playwright: login, staff, permissions, records, catalog, products, product-list. `logInAsStaff()` (one-time link) is in `catalog.spec.ts` and `products.spec.ts`. **`e2e/test-rows.ts`** has the shared `clearTestRows(db)`. |

**Outside the repo:**
- **Approved mockups:** [PasalPal screen mockups](https://claude.ai/artifact/Koubg8e8NmMQWxavVC8teR). Files `project/Inventory.dc.html` (**T10's layout**), `ProductCategories.dc.html`, `Main.dc.html` (Dashboard), `SalesDashboard.dc.html`, `DashboardBranches.dc.html`, `BrandBoard.dc.html`. Read them with the artifact tools (`list_files`, `read_file`).
- **GitHub:** `himavolt3569-design/showroom-system`, branches `main` and `legacy-v0` (the old system, kept as a backup).
- **Supabase dashboard:** project `pasalpal`, Mumbai.
- **AI memory notes:** `~/.claude/projects/-home-praashon-Projects-showroom-system/memory/`.

## 4. What changed

**T10 session (2026-12-08):**
1. Read this handoff, then built T10 as above (no database change, no migration).
2. Found and fixed a test cleanup bug (see section 5): a sub-category "1L" left inside "E2E Product Cleaning" stopped every test category from being cleared.
3. Not committed: waiting for the developer's click-through.

**T9 session (2026-12-08), in order:**
1. Built T9: products, sizes, units, MRP/selling price, quantity prices, auto codes, Product List, add/edit/delete, change log names, delete rules. Migration `…_products.sql` pushed with the developer's OK.
2. **Developer:** "Add the product image (online/web search + own product through device). Also fix the dropdown." Asked which dropdown; answer: **"All, match the style and theme, make sure nothing is overlapping dropdown."** Built product photos (migration `…_product_photos.sql` pushed with OK), the shared `PhotoPicker`, the themed `Select` (replaced the 3 grey dropdowns: Sold by, staff Role, Records Person) and top-layer dropdown lists that flip up near the bottom.
3. **Developer:** Prem Sir may keep sizes (100 ml, 1 liter, 500 ml, 50 ml) as sub-categories, so let the size be typed **or** picked from the chosen category's sub-categories. Built the "Pick from ‹category› sub-categories" chips, smallest first.
4. **Developer:** picking such a size should also change **Sold by** (ml, box, carton…). Built `unitFromSize`.
5. **Developer:** "Yes, commit and push" → `7f77006`, pushed as `himavolt3569-design`.

**Decisions made in T9 (easy to change if the client asks):**
- No product form in the mockups, so it copies the **Add Staff form** layout (centered white cards, labels above fields, one green Save).
- **Discount isn't stored:** MRP and selling price are; "% off MRP" is shown.
- **Commission %** is on the product (default %); per-agent % is Phase 2.
- **No automatic photo for products** (branded items rarely have free photos; a wrong photo is worse than none). Categories still get one automatically.
- A size picked from a sub-category is saved as **text**, not linked to the sub-category, and does not set the product's own sub-category.
- Typing a size by hand does **not** change Sold by (so his own choice is never overwritten).
- A save that fails in the database still uses up a product number (P0001, then P0003). Rare and harmless.
- Removing a size deletes it (to Deleted items) on save. **When stock exists (T13), refuse removing a size that has stock.**

**Earlier sessions, in short:** T1–T3 foundation and shell; T4 login and lockout; T5 staff with QR first login; T6 the 3-layer permissions; T7 change log and Deleted items; T8 categories/brands with photos and filter cards; then the client's new build order (counter and staff sales dashboards moved up). Full notes in the older handoffs (see the top).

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
| Menus opened in the wrong place | Popovers live in the top layer; CSS can't place them by a parent. **Rule:** shell menus use `onToggle={openUnderButton}`; dropdown lists use `openBeside()`. |
| Dropdown lists could be covered (bottom tabs, ＋ button) | They were `absolute` inside the page. **Rule:** dropdown lists go in the top layer with `openBeside()`; use `Select` / `TypeOrPick`, never a bare `<select>`. |
| T7 page broke: "column roles.deleted_at does not exist" | Code ran before its migration was pushed. **Rule:** push the migration (with OK) before clicking through. |
| `supabase start` can't test SQL | Docker isn't running. **Rule:** test migrations on PGlite in the scratchpad: `npm i @electric-sql/pglite@0.3`, stub the roles `anon`/`authenticated`/`service_role` with Supabase's default grants on `public`, `auth.uid()`/`auth.jwt()` read from `set_config`, `auth.users` (incl. `raw_app_meta_data`, `raw_user_meta_data`), `auth.sessions`, `storage.buckets`; run every migration in order, then rule checks as each role. (T9's harness ran 30 checks; it lives in the scratchpad and is gone after a reboot.) |
| `supabase db push` blocked by auto mode | It needs the developer's OK in chat. **Rule:** show the dry run, ask, then push. |
| Reading `.env.local` values blocked | Correct: an AI shouldn't hold the test password. **Rule:** drive logged-in checks through Playwright (the specs read the env), e.g. a throwaway `e2e/zz-shots.spec.ts` that saves screenshots, deleted afterwards. |
| `PageProps<…>` type errors in `tsc` | Route types come from `next build`/`next dev`. **Rule:** use `pnpm build` for type checks. |
| A page file can't export extra components | Next type-checks page exports. Shared bits go in `*-ui.tsx` files. |
| "More than one relationship found for 'profiles' and 'roles'" | `roles.created_by` also points at profiles. **Rule:** name the link, e.g. `roles!profiles_role_id_fkey(name)`. |
| Upsert failed on column grants | PostgREST upsert updates every sent column. **Rule:** update, then insert if no row. |
| Playwright found two `alert`/`status`/`searchbox` elements | Next's route announcer, "All Systems Online" and the top-bar search. **Rule:** look inside `getByRole("main")`. |
| E2E tests failing on a second run | Tests reuse fixed test logins and "E2E …" names. **Rule:** tests must work on any run; clear leftovers in `beforeAll` (**products first**, then sub-categories, categories, brands). |
| T9: the edit form lost "Saved." and could add a new size twice | The form remounted and new sizes didn't learn their ids. **Rule:** `saveProduct` returns size ids in form order; the form keys on the product id. |
| T9: catalog e2e photo check flaked | The cached online photo arrived before the test's upload. The test now waits for the `.webp`. |
| T9: a name clash (`pending`) broke the build | Two variables with one name in the form; renamed. Lint doesn't catch it; **`pnpm build` does**. |
| Openverse is slow (8–16 s) and ~4 in 10 searches answer 504 | Built around it: parallel sources, 20 s limits, one retry, a day's cache, photos copied to our buckets. If it gets worse, a free **Pexels** key would be faster; `photo-search.ts` is the one place to change. |
| Automatic category photos were wrong for some names | Tags are loose (robot vacuum for "Toilet Cleaner"). Only StockSnap photos whose title has every word are picked automatically. |
| T10: test categories piled up ("category_in_use") | Each spec cleared categories with one update; one category still holding a sub-category not named "E2E …" ("1L", picked as a size) made the whole update fail. **Rule:** use `clearTestRows(db)` from `e2e/test-rows.ts`; it also clears what sits inside "E2E …" categories, and deletes categories one at a time. |
| T10: Playwright "strict mode" on tables and links | The page now has two tables (List view + the movements card's headings), and the edit pencil's name "Open X" contains X. **Rule:** pick the table by a column header, and use `exact: true` for product-name links. |
| Only one `next dev` per folder | Next 16.5 refuses a second one; `preview_start` fails if the developer's server runs on port 3000. **Rule:** test against it with `E2E_BASE_URL=http://localhost:3000`. |
| Empty `E2E_ADMIN_*=` lines appeared in `.env.local` once | Something outside the session appended them. If tests say the variables are missing, check for duplicates. |
| Vercel site "didn't open" after adding env vars (fixed) | Most likely deployed before the vars existed (`NEXT_PUBLIC_` values are built in; redeploy). `E2E_*` vars don't belong on Vercel. |
| Unknown addresses return 200, not 404 | The catch-all page decides while streaming. Harmless behind a login. |

## 6. Next step

Do these in order.

1. **The developer clicks through T10** on `/inventory/products` (laptop and phone): category list, sub-category chips, All Brands, No Price Yet card, Photos/List, search. Screenshots were shown in chat. **On their OK, commit** (and push as `himavolt3569-design` only when asked). Things they may want changed: the brand dropdown in place of the mockup's "All Categories" one, the 4 number cards' contents, or a real small thumbnail for photos.
2. **Prem Sir's real login:** the developer runs `pnpm admin:create --email <his email> --name "Prem Sir"`.
3. **Send Prem Sir the client questions** if not sent yet.
4. **T11: cost price and profit** (Super Admin only): cost goes in its own `product_costs` table with strict RLS and `audit_row('super_admin', …)`; a cost field on the product form only he sees; tested profit maths ("profit on cost"). Then T12 (batches, expiry), T13 (stock ledger: fills the Products page's stock cards, Stock: column and stock badges; refuse removing a size that has stock).
5. **Next.js 16.5.1 is out.** Upgrade only if the developer asks.

**Every new table follows the T9 pattern** (see `20261208063746_products.sql`): `deleted_at`/`deleted_by` + `stamp_deleted()`, `touch_updated_at()`, `audit_row('all', 'id')` (`'super_admin'` for cost), RLS with `has_permission('…')`, column grants, a line in the `deleted_items` view, the table in `RESTORABLE` (`records/actions.ts`), its name in `records.tables` in both message files, `deleted_at is null` everywhere live rows are listed, `can('…')` in pages, hidden menu items, and secret-key writes through `createAdminClient(me.id)` so the log names the person.

### How to work with this developer

- **Plain, simple English.** Ask **one question at a time**, with your best guess as the first option.
- **Client questions** go in numbered lists in `docs/`, each with an "if unsure" default; the developer carries them to Prem Sir.
- **Client answers arrive garbled** (transcribed speech): "Iceva" = eSewa, "Delhi" = daily, "shells" = sales, "vir shell" = Vercel, "superb stuff" = Supabase, "FO printer" = A4 printer, "LA and Cod" = lakh and crore, "mash right men" = master admin, "peace" = piece, "cartoon" = carton.
- **Follow the client's designs exactly.** Don't redesign for style.
- **Don't commit, push, delete or push migrations** without the developer's OK in chat.
- **Push as `himavolt3569-design`:** `GH_TOKEN="$(gh auth token -u himavolt3569-design)" git push origin main` (the active `Praashon` account gets a 403). Ask before each push.
- **After each task:** the developer clicks through it, then we commit. Show screenshots (laptop and phone) as proof.
