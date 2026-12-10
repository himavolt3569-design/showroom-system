# T19 Price list Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A price list for customers and shops at Reports → Price list, with an A4 PDF (print window), a real `.xlsx` download, and one public link (always today's prices) that only Prem Sir switches on, off or replaces.

**Architecture:** One migration adds a single-row `price_list_link` table and security-definer readers (`price_list_items()`, `public_price_list(token)`, `public_price_company(token)`, `price_link()`) plus `set_price_link()` for Prem Sir. Pure rules in `src/lib/price-list-rules.ts` (discount, deals, filters, grouping, Excel rows) are shared by the logged-in page, the public page `/p/price-list/[token]` and two Excel route handlers. The PDF is a print portal `#price-list-print`, as labels and receipts do it.

**Tech Stack:** Next.js 16.5 App Router (read `node_modules/next/dist/docs/` for route handlers, `proxy.ts`, metadata before writing them), Supabase Postgres + RLS, `write-excel-file` (new; import from `write-excel-file/node`, API `writeExcelFile(sheetData).toBuffer()`; read its README in `node_modules` first, v4 changed the API), vitest, PGlite harness, Playwright.

**Spec:** [docs/superpowers/specs/2026-12-10-price-list-design.md](../specs/2026-12-10-price-list-design.md)

## Global Constraints

- **Never cost, profit, stock on hand, supplier or commission** in any reader, page, file or link added here, even for Prem Sir.
- Only sizes with `price_paisa is not null` on live products and sizes (`deleted_at is null`).
- Access: logged-in reading needs `pricelist.view` (Prem Sir has all); changing the link needs `is_super_admin()`.
- Money is paisa in the database and the app; `formatRs()` on screen; Rupees as numbers with 2 decimals in Excel.
- Discount = MRP − price; % = discount ÷ MRP × 100, rounded to 1 decimal place; blank when 0.
- Pictures: `pickPicture(productPhotoPath, categoryPhotoPath)` from `src/lib/pictures.ts` (works without login; never `loadPictures()`, which needs a login).
- Number cards use the soft colours (DESIGN-SYSTEM.md section 2 "Number cards"); copy the Products page List view for the table and phone list.
- Every new word goes in both `src/messages/en.json` and `src/messages/ne.json`.
- Dates at the top: BS (`formatBs(nepalDate(now), lang)`), with AD beside it as on the receipt.
- File names: `price-list-<BS yyyy-mm-dd>.xlsx` (e.g. `price-list-2083-08-24.xlsx`).
- Developer rules: **no commit, push or migration push without the developer's OK in chat.** Migration: PGlite checks pass → `supabase db push --dry-run` → ask → push. One commit at the end, after the developer clicks through.

## Review Focus

1. **A switched-off or replaced link opened afterwards** (bookmarked by a shop): the page and its Excel download must show "This price list link is not available" at once, with no cached copy. Test: Task 1 PGlite "old token returns nothing", Task 6 e2e "old link fails after new link".
2. **A logged-in staff member opens the public link** (agents test it on their own phone): the proxy must not redirect them to the app; they see the public page. Test: Task 5 `isOpenPath` unit test + Task 6 e2e opens the link while logged in.
3. **A size with MRP but no selling price, or a deleted product/size**: left out everywhere (page, PDF, Excel, public). Test: Task 1 PGlite checks.
4. **Nepali product names and Nepali page words** in the PDF and the `.xlsx`: letters must not break (print window) and the file must open in Excel with the names intact. Test: Task 2 `excelRows` keeps the name string as-is; Task 6 e2e downloads the file and reads it back with a Nepali-named row.
5. **Someone with "See products" but not `pricelist.view`**: no menu item, the page and the download refuse. Test: Task 1 PGlite + Task 6 e2e.

---

### Task 1: Migration, readers and the link (SQL first)

**Files:**
- Create: `supabase/migrations/<timestamp>_price_list.sql` (timestamp from `date -u +%Y%m%d%H%M%S`)
- Modify: `supabase/checks/pglite-run.mjs` (new section `// ---- T19 price list: price_list_items(), public_price_list(), price_link(), set_price_link()` after T18)
- Modify: `src/messages/en.json`, `src/messages/ne.json` (`records.tables.price_list_link`, `records.fields.on`, `records.fields.token` if missing)

**Interfaces:**
- Produces (SQL):
  - table `public.price_list_link (id boolean primary key default true check (id), token text not null, is_on boolean not null default false, updated_at timestamptz not null default now(), updated_by uuid references public.profiles(id) default auth.uid())`, one row inserted. `touch_updated_at()`, `audit_row('super_admin', 'id')`. RLS on, **no grants to anon or authenticated** (read and write only through the functions below).
  - Token: `replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')` (64 hex chars; works on Supabase and PGlite).
  - `price_list_items()` returns table `(variant_id uuid, variant_code text, size text, unit text, pack_size integer, mrp_paisa bigint, price_paisa bigint, qty_prices jsonb, product_id uuid, product_code text, product_name text, product_photo text, category_id uuid, category_name text, category_photo text, category_sort integer, brand_id uuid, brand_name text)`; rows only when `has_permission('pricelist.view')`; ordered by category sort, category name, product name, variant sort. Granted to `authenticated` only.
  - `public_price_list(p_token text)` same columns; rows only when `exists (select 1 from price_list_link where is_on and token = p_token)`. Granted to `anon, authenticated`.
  - `public_price_company(p_token text)` returns table `(name text, address text, phone text)` from `company_settings`, only for a live token. Granted to `anon, authenticated`.
  - `price_link()` returns table `(token text, is_on boolean)`: the row for `has_permission('pricelist.view')`, **token null when `is_on` is false and the caller is not Super Admin**. Granted to `authenticated`.
  - `set_price_link(p_on boolean, p_new_token boolean default false)` returns `text` (the token): raises unless `is_super_admin()`; sets `is_on`, and replaces the token when `p_new_token`. Granted to `authenticated`.
  - All `security definer`, `set search_path = ''`, `revoke execute … from public`.
- `category_sort` is `categories.sort` (integer, default 100); photos are `products.photo_path` and `categories.photo_path`.

- [ ] **Step 1: Write the PGlite checks** (in the harness style, rolled back per check):
  - `price_list_items` as a Salesman role person with `pricelist.view` returns the priced size; as a person without it returns 0 rows.
  - returns 0 rows for: a size with MRP and null price, a soft-deleted size, a size of a soft-deleted product.
  - the function's result has no column named like `cost`, `on_hand`, `supplier`, `commission` (check `pg_get_function_result`).
  - `public_price_list('wrong')` = 0 rows as `anon`; with the live token while `is_on` = false → 0 rows; after `set_price_link(true)` as Super Admin → rows as `anon`.
  - `set_price_link(true, true)` as Super Admin returns a new token; the old token now returns 0 rows; the new one returns rows.
  - `set_price_link(...)` as a staff member with every permission → error.
  - `price_link()` as staff with `pricelist.view` while off → token null; while on → the token; as staff without it → 0 rows.
  - `select` on `price_list_link` as `authenticated` and `anon` → permission denied.
  - `public_price_company` returns the company name for the live token and 0 rows for a wrong one.
  - a change by `set_price_link` writes an `audit_log` row.
- [ ] **Step 2: Run the harness; the new checks fail** (functions missing). Run (as the harness header says): copy `supabase/checks/pglite-run.mjs` to the scratchpad folder with `@electric-sql/pglite@0.3` installed, `node pglite-run.mjs /home/praashon/Projects/showroom-system/supabase/migrations`. Expected: the new T19 checks FAIL, the other 670 pass.
- [ ] **Step 3: Write the migration** (header comment in the style of the others, listing the developer's decisions from the spec section 5).
- [ ] **Step 4: Run the harness.** Expected: all pass (670 + new).
- [ ] **Step 5: Dry run** `pnpm supabase db push --dry-run`. Expected: only the new migration listed. **Ask the developer before pushing.** Push after their OK.

---

### Task 2: Pure rules (`price-list-rules.ts`)

**Files:**
- Create: `src/lib/price-list-rules.ts`, `src/lib/price-list-rules.test.ts`

**Interfaces:**
- Consumes: `QtyPrice` and `Unit` from `src/lib/product-rules.ts`; `CalendarDate` from `src/lib/nepali-date.ts`.
- Produces:
  - `type PriceRow = { variantId: string; variantCode: string; size: string | null; unit: Unit; packSize: number; mrp: number; price: number; qtyPrices: QtyPrice[]; productId: string; productCode: string; productName: string; photoUrl: string | null; categoryId: string; categoryName: string; brandId: string | null; brandName: string | null }` (paisa).
  - `discountOf(mrp: number, price: number): { paisa: number; pct: number } | null` (null when 0).
  - `dealTexts(qtyPrices: QtyPrice[], words: { for: string }): string[]` → `["2 for Rs 280"]`, sorted by qty, using `formatRs`.
  - `type PriceFilters = { category: string | null; brand: string | null; q: string }`; `readPriceFilters(params: Record<string, string | string[] | undefined>): PriceFilters` (ids must be uuids as in `product-filters.ts`; `q` trimmed, max 60 chars); `priceFiltersHref(current: PriceFilters, change: Partial<PriceFilters>, path: string): string`; `filterPriceRows(rows: readonly PriceRow[], f: PriceFilters): PriceRow[]` (q matches product name, code, size code or brand, case-insensitive).
  - `groupByCategory(rows: readonly PriceRow[]): { categoryId: string; categoryName: string; rows: PriceRow[] }[]` (keeps the order it is given).
  - `priceCards(rows: readonly PriceRow[]): { items: number; categories: number; discounted: number; withDeals: number }`.
  - `excelRows(rows: readonly PriceRow[], head: { company: string; title: string; date: string; columns: string[]; dealWord: string }): SheetData` (the `write-excel-file` row/cell shape: title rows, a blank row, a bold column-header row, then one row per size: Category, Product, Size, Code, MRP (Rs), Price (Rs), Discount (Rs), Discount (%), Quantity deals; money as numbers in Rupees with `format: "#,##0.00"`, empty cells for no discount). Declare `SheetData` locally to match the README's cell shape, so this file stays free of the package.
  - `priceListFileName(bs: CalendarDate, ext: "xlsx"): string` → `price-list-2083-08-24.xlsx`.

- [ ] **Step 1: Write the failing tests**, including:
  - `discountOf(30000, 28000)` → `{ paisa: 2000, pct: 6.7 }`; `discountOf(30000, 30000)` → `null`.
  - `dealTexts([{qty: 3, price: 40000}, {qty: 2, price: 28000}], {for: "for"})` → `["2 for Rs 280", "3 for Rs 400"]`.
  - `readPriceFilters({ category: "not-an-id", q: "  tea " })` → `{ category: null, brand: null, q: "tea" }`.
  - `priceFiltersHref` leaves out empty filters; `filterPriceRows` with `q: "harpic"` matches the brand or name case-insensitively and a Nepali name `"चिया"` matches `q: "चिया"`.
  - `groupByCategory` keeps two categories in the given order with their rows.
  - `excelRows`: the first row holds the company name; a size row has `mrp` as the number `300` (from 30000 paisa) and the Nepali product name unchanged; a no-discount row has empty discount cells.
  - `priceListFileName({ year: 2083, month: 8, day: 4 }, "xlsx")` → `"price-list-2083-08-04.xlsx"`.
- [ ] **Step 2: Run** `pnpm test src/lib/price-list-rules.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement** the functions above.
- [ ] **Step 4: Run** `pnpm test`. Expected: all pass (414 + new).

---

### Task 3: Server loaders, link actions and the Reports menu

**Files:**
- Create: `src/lib/price-list.ts` (server-only), `src/app/(app)/reports/price-list/actions.ts`, `src/app/(app)/reports/page.tsx`
- Modify: `src/components/shell/nav.ts`, `src/components/shell/nav.test.ts`, `src/components/shell/phone-nav.tsx`, `src/messages/en.json`, `src/messages/ne.json`

**Interfaces:**
- Consumes: SQL from Task 1; `PriceRow` from Task 2; `pickPicture` (`src/lib/pictures.ts`); `can()` (`src/lib/permissions.ts`); `getCurrentUser()`, `requireSuperAdmin()` (`src/lib/auth.ts`); `createClient()` (`src/lib/supabase/server.ts`).
- Produces:
  - `loadPriceList(): Promise<PriceRow[]>` (logged in; `rpc("price_list_items")`).
  - `loadPublicPriceList(token: string): Promise<{ rows: PriceRow[]; company: { name: string | null; address: string | null; phone: string | null } } | null>` (null when the token is wrong or off; works without a login, so it must not call `getCurrentUser()`). Reject tokens not matching `/^[0-9a-f]{64}$/` before calling the database.
  - `loadPriceLink(): Promise<{ token: string | null; isOn: boolean }>`.
  - Server actions `setPriceLinkOn(on: boolean): Promise<void>` and `makeNewPriceLink(): Promise<void>` (both `requireSuperAdmin()`, then `rpc("set_price_link", …)`, then `revalidatePath("/reports/price-list")`).
  - Nav: the `reports` item becomes a group `{ key: "reports", icon: ChartLine, children: [{ key: "reportsOverview", href: "/reports", icon: ChartLine, phase: 1 }, { key: "priceList", href: "/reports/price-list", icon: Tags (or ReceiptText), phase: 1, permissions: ["pricelist.view"] }] }`. `TAB_KEYS` uses `"reportsOverview"`; the phone tab shows the label `nav.reports` for it (a small `TAB_LABEL` override in `phone-nav.tsx`). New nav words: `reportsOverview` "Overview" / "सारांश", `priceList` "Price list" / "मूल्य सूची".
  - `/reports` page: the same `ComingSoon` as today plus a link card "Price list" shown only when `can("pricelist.view")`.

- [ ] **Step 1: Write the failing nav tests** in `nav.test.ts`: `findLink("priceList").href === "/reports/price-list"`; `canSeeLink(findLink("priceList"), [])` is false and true with `["pricelist.view"]`; `activeHref("/reports/price-list") === "/reports/price-list"`; `TAB_KEYS` contains `"reportsOverview"`.
- [ ] **Step 2: Run** `pnpm test src/components/shell/nav.test.ts`. Expected: FAIL.
- [ ] **Step 3: Change the nav, phone tab label, messages; add the loaders, actions and `/reports` page.**
- [ ] **Step 4: Run** `pnpm test` and `pnpm lint`. Expected: pass.

---

### Task 4: The logged-in page, the PDF print sheet and Share

**Files:**
- Create: `src/app/(app)/reports/price-list/page.tsx`, `src/components/price-list/price-list-view.tsx` (shared with the public page: cards, filters, table, phone list), `src/components/price-list/price-list-sheet.tsx` (print portal), `src/app/(app)/reports/price-list/price-link-controls.tsx` (client: Share / Copy link; Prem Sir's switch and "Make a new link")
- Modify: `src/app/globals.css` (add `#price-list-print` beside `#label-print`, `#receipt-print` in all three rules; `@page { size: A4; margin: 12mm }` scoped like the labels'), messages

**Interfaces:**
- Consumes: Task 2 rules; Task 3 `loadPriceList()`, `loadPriceLink()`, the actions; `loadCompany()` (`src/lib/sales.ts`); the Products page's `Photo` (`src/app/(app)/inventory/products/product-table.tsx`; move it to a shared spot if importing across route folders breaks the lint rules).
- Produces: `<PriceListView rows company date words filters basePath downloadHref />` (props plain values; `basePath` is `/reports/price-list` or `/p/price-list/<token>`), `<PriceListSheet groups company date words />` (renders into `document.body` as `#price-list-print`, opened by a "Download PDF" button that calls `window.print()`).

- [ ] **Step 1: Page:** refuse without `can("pricelist.view")` (`notFound()` as other pages do); read filters from `searchParams` with `readPriceFilters`; header buttons **Download PDF**, **Download Excel** (`<a href="/reports/price-list/download?…filters" download>`), **Share**. Share: `navigator.share({ title, url })` when available, else copy the link and show "Link copied". When the link is off: staff see "Prem Sir hasn't switched on the public link yet" and Share is disabled; Prem Sir sees **Switch on**.
- [ ] **Step 2: Prem Sir's controls** (only when the user is Super Admin): state "Public link: On/Off", **Switch on / Switch off**, **Make a new link** with a confirm "The old link will stop working. Make a new one?".
- [ ] **Step 3: Print sheet:** company name, address, phone (leave out empty ones; "PasalPal" when no name, as the receipt does), "Price list", BS date (AD beside), the filter in use; category headings; rows with a 12 mm picture, product · size, code, MRP, price, discount, deals; `break-inside: avoid` per row; `thead { display: table-header-group }` so column heads repeat.
- [ ] **Step 4: Check in the browser** (preview server, laptop and phone sizes, English and Nepali): cards, filters change the address, empty state, the print preview (Chrome's print window → Save as PDF) shows only the sheet. Run `pnpm lint`.

---

### Task 5: Excel downloads and the public page

**Files:**
- Modify: `package.json` / `pnpm-lock.yaml` (`pnpm add write-excel-file`; check the installed version's README for the Node import and cell shape)
- Create: `src/lib/price-list-xlsx.ts` (server-only: `priceListXlsx(rows: PriceRow[], head: …, ): Promise<Buffer>` using `excelRows` + `write-excel-file/node`), `src/app/(app)/reports/price-list/download/route.ts`, `src/app/p/price-list/[token]/page.tsx`, `src/app/p/price-list/[token]/download/route.ts`, `src/app/p/layout.tsx` (minimal: no app shell, same fonts and `globals.css` as the root layout gives)
- Modify: `src/lib/auth-rules.ts` + `src/lib/auth-rules.test.ts` (`isOpenPath(pathname)`: true for paths starting `/p/`), `src/lib/supabase/proxy.ts` (return the response early for `isOpenPath`, like `isAuthStepPath`), messages

**Interfaces:**
- Consumes: Tasks 2–4.
- Produces: `GET /reports/price-list/download?category&brand&q` → 200 `.xlsx` (`Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`, `Content-Disposition: attachment; filename="price-list-<BS>.xlsx"`, `Cache-Control: no-store`), 401 when logged out (the proxy already does it for `/api/` only, so check `getCurrentUser` in the handler), 403 without `pricelist.view`. `GET /p/price-list/<token>/download?…` → the same file while the link is on, else 404. The public page: `PriceListView` with `basePath="/p/price-list/<token>"`, a language switch through `?lang=ne` (default English), `export const metadata`/`generateMetadata` with `robots: { index: false, follow: false }`, rendered per request (no caching; check the 16.5 docs for how a page opts out of caching), and a plain "This price list link is not available" page for a wrong or switched-off token (status 404, same words either way).

- [ ] **Step 1: Write the failing unit tests:** `isOpenPath("/p/price-list/abc")` true, `isOpenPath("/price-list")` false, `isOpenPath("/pos")` false; `safeNext("/p/price-list/x")` stays as today's rule decides (check it's not used to bounce logged-in people).
- [ ] **Step 2: Run** `pnpm test src/lib/auth-rules.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `isOpenPath`, the proxy change, `priceListXlsx`, both route handlers and the public page and layout.
- [ ] **Step 4: Run** `pnpm test`, `pnpm lint`. Expected: pass. Then in the browser: download the `.xlsx` and open it (LibreOffice `soffice --headless --convert-to csv` or a quick read with the package's reader if present) to check the columns and a Nepali name; open the public link logged out and logged in.

---

### Task 6: End-to-end tests, docs and handover

**Files:**
- Create: `e2e/price-list.spec.ts` (style of `e2e/barcodes.spec.ts`: rows named "E2E …", `clearTestRows` at the end; add the new table to `e2e/test-rows.ts` only if test rows land in it, and put the link back as it was)
- Modify: `tasks/todo.md` (tick T19, a "T19 built" note), `docs/HANDOFF.md` (fresh, T20 next), `.env.example` only if anything new is needed (nothing expected)

- [ ] **Step 1: Write the tests** (laptop; one phone test for the list with pictures):
  - Admin opens Reports → Price list from the side menu: an "E2E Price Tea" size with MRP 300 and price 280 shows "Rs 20 (6.7%)" and a deal "2 for Rs 540"; a size without a price is not listed; a category filter narrows the list and the address.
  - Download Excel: the file name matches `price-list-\d{4}-\d{2}-\d{2}\.xlsx`; read it back and find the E2E row with MRP 300 and a Nepali-named E2E product intact.
  - Download PDF: `page.emulateMedia({ media: "print" })` shows `#price-list-print` with the company line and the E2E row, and hides the app shell.
  - Prem Sir switches the link on; a fresh logged-out browser context opens it and sees the E2E row; a logged-in staff context opens it and is not redirected; Prem Sir makes a new link; the old address and its download now show "not available" / 404.
  - A staff member with `products.view` but without `pricelist.view`: no Price list in the menu, `/reports/price-list` not found, the download returns 403. With `pricelist.view` they see the page but no Switch / Make a new link.
  - Put the link and the staff switches back as they were.
- [ ] **Step 2: Run** `pnpm test:e2e e2e/price-list.spec.ts` twice; re-run `permissions`, `records`, `products`, `product-list`. Expected: all pass.
- [ ] **Step 3: Run** `pnpm lint` and `pnpm build` (dev server stopped). Expected: clean.
- [ ] **Step 4: Screenshots** (laptop and phone, the page, the print preview, the public page) for the developer; ask them to click through.
- [ ] **Step 5: Update** `tasks/todo.md` and `docs/HANDOFF.md`; then **ask the developer** before committing (one commit: `feat: price list with PDF, Excel and a public link (T19)`) and before pushing (`GH_TOKEN="$(gh auth token -u himavolt3569-design)" git push origin main`).
