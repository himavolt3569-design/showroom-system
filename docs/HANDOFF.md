# Handoff: PasalPal (Showroom System rebuild)

- **Written:** 2026-12-09, after **T17** (scanning) was approved, committed and pushed. A fresh handoff for a new session that starts **T23**.
- **State right now:**
  - **T1–T13, T15, T16 and T17 are committed and pushed** to GitHub `main` (T17 = `d44e0ca`, docs `555331f`). Docs-only commits after `555331f` (`acd6c78` "docs: T17 pushed" and this handoff) are **local, not pushed**: check `git status -sb` and push them with the next push (ask first).
  - **15 migrations, all pushed** (the last is `20261209134434_scanning.sql`).
  - **Next: T23, the showroom counter** (section 6 has the full build brief and the questions to ask). **T14 (write-offs) is not skipped:** it comes after T25 (build order below).
  - **Still the developer's to do:** try T17 on a real Android phone, an iPhone and a USB scanner (checklist in section 6, step 1).
- **For:** the next session, human or AI, starting with no memory of this one. Read this first, then:
  1. [tasks/todo.md](../tasks/todo.md): the work to do. **Follow the build order at its top** (T1–T13, T15, T16 are ticked; T17 waits only for the real-device check).
  2. [tasks/plan.md](../tasks/plan.md): why it's built that way.
  3. [docs/SPEC-draft.md](SPEC-draft.md): the business rules (section 3 "Counter sales" Q49, "Printing" Q69; section 4 Q9 "who approves"; section 5 "Key records": Sale, Bill, Payment, stock movements; section 7 Phase 1's own-showroom counter).
  4. [docs/client-questions-2026-12-08.md](client-questions-2026-12-08.md): **questions 1–4 and 13–15 decide T23** (use each "if unsure" answer until Prem Sir replies).
  5. [docs/DESIGN-SYSTEM.md](DESIGN-SYSTEM.md): the look.
  6. [AGENTS.md](../AGENTS.md): **read `node_modules/next/dist/docs/` before writing Next.js code** (Next 16.5 differs from older versions).
- **Working folder:** `/home/praashon/Projects/showroom-system`
- **Older, longer handoffs** are in git: discovery `61f256e`, design and planning `6b7cd54`, T1–T3 `1406786`, T4 `93abd0a`, T8 `115d3f8` (full T5–T8 notes), T9 `8d16a10` (full T9 notes), T10 `ff2e331`, T11 `4c6852a`, T12 `fd0bd92` (full T11 and T12 session notes), T13 `f82e8b3`, T15 `4c94292` (has the full T15 build brief that section 6 used to hold), T16 `99b3757` (has the full T16 build brief), T17 `9d31cdd` (has the T17 build brief).

---

## 1. The goal

Build, **from scratch**, **PasalPal**: a stock, sales and money system for **Prem Sir**, a manufacturer in Nepal. Every item and every rupee is tracked along this path:

> his factory/warehouse → **agent** → **own showroom** or **external shop (pasal)** → **customer**

- **Who uses it:**
  - **Prem Sir** (Super Admin) sees everything, including company cost and profit. Only he sees those.
  - **Office staff and agents** get only what he switches on, in 3 layers: a switch for everyone, a role template, and a per-person switch.
  - **Each shop** sees only its own data.
- **Success:** he stops using paper, and can see stock, money owed, each shop's profit and his own profit without being there.
- **Hard requirements:** mobile-first, Nepali + English, BS + AD dates, lakh/crore amounts, offline for agents and shops (later phases), **nothing is ever really deleted, every change is recorded**, no public sign-up.
- **Look:** copy the **layout of the client's AURA designs exactly** (`docs/designs/`). Change only the **colours** (PasalPal tokens), the **font** (Poppins) and the **logo**. The approved result is the [PasalPal screen mockups](https://claude.ai/artifact/Koubg8e8NmMQWxavVC8teR).
- **3 phases:** (1) office and warehouse core, (2) agents and shops, (3) offline shop counter (POS).
- **Build order** (client's request, 2026-12-08, developer's OK; confirmed again 2026-12-09): T7 → … → T13, T15, T16, T17 (done) → **T23** (showroom counter, internet only) → T24 (staff "My sales" dashboard) → **T25 (alerts in the bell, added 2026-12-09)** → T14 → T18 → T19 → T20 → T21 → T22.
- **Added 2026-12-09 (client wants "a big supermarket" counter):** written into todo.md T17 (any phone camera incl. iPhone, continuous scanning), T23 (expiry on each line, expired refused, change to give back, receipt prints on Sell, all logged) and new T25 (low stock, expiry and daily sales alerts). Client questions 14–15 ask what "the showroom sees the shop's sales" means and about Chrome's kiosk printing.

## 2. Where things started (and where they stand now)

**Started:** Prem Sir ran everything on paper. An older version of this system exists only on the `legacy-v0` branch (kept as a backup); this rebuild started from an empty Next.js app on 2026-12-07 after discovery, a written spec and an approved set of screen mockups.

**Now: done, committed and pushed to `main`:**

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
| T16 | `6a9bc2b` | Barcode labels (`/inventory/barcodes`): own Code 128 encoder (SVG), A4 sheets of 65 and 58mm/80mm rolls through the browser's print window, printer switches on Settings → General, codes that can never change or be re-used, "Print labels" links on Stock rows, product batches and purchase bills |

**What T23 and later build on:**

- **Products (T9):** `products` (code **P0001…**, name, category, optional sub-category and brand, description, `commission_pct` = default agent commission % of MRP, `photo_path`, `photo_credit`, `expiry_warn_days`) and `product_variants` = **sizes** (code **P0001-1…**, `size` text or null for "one size", `unit` such as bottle/carton, `pack_size`, `mrp_paisa`, `price_paisa`, `qty_prices` jsonb, maker's `barcode`, `sort`). **Money is whole paisa** (Rs 150 = 15000).
  - Selling price ≤ MRP; set prices 2–1000 pieces, ≤ MRP × qty; size names unique per product; barcodes unique among live sizes; a dozen is 12.
  - **`save_product(p jsonb)`** saves a product and all its sizes in one go, as the logged-in person; sizes left off the form go to Deleted items. **Latest version is in `20261209064741_stock.sql`** (copy that one if you change it again).
  - **Prices need "Change prices" (`prices.edit`)**, checked in the database (`may_set_prices()`). No role has it by default, so only Prem Sir sets prices.
  - **Price by quantity:** `bestPrice(qty, unitPrice, sets, mrp)` in `src/lib/product-rules.ts` gives the customer the cheapest mix (Harpic: 1 = Rs 150, 2 = Rs 280, 3 = Rs 400 → 5 pieces = Rs 680). **The counter (T23) must use it.**
- **Products page (T10, T13):** `/inventory/products` copies `project/Inventory.dc.html`. Its stock cards are filled from the ledger (T13); **Top Selling** still says "Comes with Sales" (T23). Filters live in the address (`src/lib/product-filters.ts`).
- **Cost (T11):** table `product_costs` (one row per size, `cost_paisa`), **Super Admin only** in RLS, grants and log lines. `src/lib/costs.ts`: `canSeeCosts()`, `loadCosts()`. `src/lib/profit.ts`: `profitOnCost()`, `overallProfit()` (for reports). **Stock value at cost is Prem Sir-only too.**
- **Batches (T12):** table `product_batches`: `variant_id`, `batch_no` (required, unique per size among live batches, any case), `expires_on` (optional), `warranty_months` (optional), our own `code` made by the database (**`P0001-1-B1`**, for T16 labels and T17 scanning).
  - Read with `products.view`, `products.edit`, `expiry.view` or `stock.view`; add/change/delete with **`products.edit` or `stock.move`**.
  - `batch_check()` refuses a batch on a deleted size or product (`size_deleted`).
  - `expiry_batches()` (security definer, `expiry.view` only) feeds the Expiry page.
  - **Rules (`src/lib/expiry.ts`):** usable **through** the expiry date; today is **Nepal's date** (`nepalToday()` in `src/lib/batches.ts`, read on the server and passed down); Expired / Expiring soon (within `expiry_warn_days`, default 30) / OK. `formatExpiry()` → "21 Mangsir 2083 (7 Dec 2026)".
  - Quantities are in the stock ledger (T13), per batch.
- **Stock (T13):**
  - **`locations`**: places that hold stock. One row now, **"Main warehouse"** (`is_default`, kind `warehouse`; kinds `showroom`, `shop` ready for Phase 2). Read with `stock.view` or `stock.move`; **no insert/update grants yet** (no Settings page for places; not in Deleted items).
  - **`stock_movements`**: the ledger. `location_id`, `variant_id`, `batch_id` (optional, must belong to the size), `qty` **signed** (+ in, − out), `kind` (`in`, `out`; `transfer`, `sale`, `return`, `adjust`, `write_off` allowed by the table but **RLS lets people insert only `in` and `out`**: widen the insert policy in T14/T15/T23), `reason` (`showroom`, `given`, `other`; required on `out`, `other` needs a note), `note` ≤ 300, `created_at` (clock time) and `created_by` (`audit_actor()`) set by the trigger.
    - **Insert only:** no update/delete grants, and `stock_ledger_is_final()` refuses update, delete and truncate **even for the owner**. A mistake is fixed with a new line.
    - `stock_movement_check()` (before insert): locks the size row (`for no key update`) so lines for one size go one at a time; refuses a deleted size/product (`size_deleted`), a deleted place (`location_deleted`), a batch of another size (`batch_mismatch`), stock into a deleted batch (`batch_deleted`), stock in **without a batch when the size has a dated batch** (`batch_needed`), and **any out that would take a pile below zero** (`not_enough`, detail = what is on hand). A pile = place + size + batch ("no batch" is its own pile).
  - **`move_stock(p jsonb)`** (as the caller): `{location_id?, variant_id, kind: "in"|"out", qty: positive whole, batch_id?, new_batch?: {batch_no, expires_on?, warranty_months?}, reason?, note?}`; can add a new batch and its stock in one go. **T15 purchase bills must post their stock through the same table** (section 6).
  - Reading (security definer, empty without `stock.view`/`stock.move`, so product names show without "See products"): **`stock_sizes()`** (every live size with on hand, `low_stock_at`, price, `dated_batches`), **`stock_piles()`** (every live batch with its qty, 0 if empty, plus non-empty "no batch" piles), **`stock_movement_list(limit)`**; view **`stock_on_hand`** (security invoker); **`default_location()`**.
  - **`product_variants.low_stock_at`** (default 10, 0–10,00,000): at or below = Low, 0 = Out. Saved by `save_product()` (**latest version is in `…_stock.sql`**); not a price, anyone with "Add and edit products" sets it.
  - **Delete rules:** `stock_delete_check()` refuses deleting a size (`size_has_stock`, also from `save_product()`), a product (`product_has_stock`) or a batch (`batch_has_stock`) that still has stock anywhere.
  - **Code:** `src/lib/stock-rules.ts` (sums, `stockState`, `stockValue`, `stockAlertOrder`; tested), `src/lib/validation/stock.ts` (`checkStockMove`, `checkLowStock`; tested), `src/lib/stock.ts` (server: `loadStockSizes`, `loadStockPiles`, `loadMovements`, **`loadStockSummary()`** for the number cards, `canSeeStock()`).
  - **Stock value:** at selling price for staff; **at cost for Prem Sir** (from `loadCosts`); sizes with stock but no price/cost are left out and counted in the card's note.

- **Suppliers and purchases (T15):** see "T15 notes" in section 4. **The pattern to copy for sales:** `purchase_bills` + `purchase_bill_items` are final (`purchase_is_final()`: only a one-time cancel, even for the owner), `save_purchase_bill(p jsonb)` (security definer, checks permission, writes bill + items + ledger lines in one go), `cancel_purchase_bill(id, reason)` (adds opposite ledger lines, refused with `not_enough` if the stock is gone), code `PB0001…` from a sequence.
- **Scanning (T17), for the counter to reuse:**
  - `find_by_code(code, place)` (anyone logged in; never cost; `on_hand` and batch `qty` only with `stock.view`/`stock.move`; `next_expiry` = earliest expiry still on the shelf; deleted → `match: "deleted"`). **It already takes a place:** pass the showroom.
  - `src/components/scanner/`: `ScanPanel` (lookup screen), `CameraView` inside it (camera loop, same code ignored 1.5 s while in view, beep), `camera-reader.ts` (`getDetector`, `openCamera`, `cameraProblem`, `scanFeedback`). **For the counter, export `CameraView` and a code-box component and give them an `onCode` callback** instead of the lookup card.
  - `src/lib/scan-rules.ts`: `tidyScan`, `isOurCode`, `acceptScan`, `cardExpiry`.
  - The scan card's buttons: warehouse → **Stock in / Stock out**; T23 adds **Sell** at selling places.
  - The Stock page starts its form from `?move=in|out&size=<id>&batch=<id>`.
- **Codes and labels (T16):**
  - **Our codes:** products `P0001` (a sequence), sizes `P0001-1` (`product_variants.code`), batches `P0001-1-B1` (`product_batches.code`); all unique. Since T16 they **can't be changed and these rows can't be really deleted, even by the owner** (`code_is_final()`; batches were already guarded by `batch_check()`), so a printed code always finds the same item. The **maker's barcode** is `product_variants.barcode` (`^[0-9A-Za-z-]{4,40}$`, unique among live sizes): **T17 must find it too.**
  - **A label carries:** product name, size, selling price (MRP crossed out when higher), the Code 128 barcode with the code under it, and a batch's expiry in BS ("Exp 18 Magh 2086"). A batch's label has the **batch code**; a size with no batches (or stock with no batch) has the **size code**.
  - **Code 128 set B** (`src/lib/code128.ts`): any printable ASCII, so USB scanners type it back exactly. Some scanners send lower case or extra spaces: trim and compare upper-case.
  - **`label_items()`** (security definer, needs only `barcodes.print`): every live batch + sizes with no batches or loose stock, with prices (never cost) and on hand at the warehouse.
  - **Printer switches:** `company_settings.print_a4_on` (default on), `print_80_on` (on), `print_58_on` (off); Super Admin changes them on Settings → General; they only hide choices. **T23 receipts read the same switches** (`loadPrinterSwitches()`, `printersOn()`).
  - **Printing pattern** (reuse for T23 receipts): on `beforeprint` the page puts the printout in `<body>` as `#label-print` (React portal + `flushSync`), with an `@page` rule; `globals.css` hides everything else in print; removed on `afterprint`.

**Tests now:** lint, build, **272 unit tests** pass; e2e: **37 tests** (`scan.spec.ts` run twice, full suite run 2026-12-09: all pass except `barcodes.spec.ts`, which fails only because the live printer switches were changed to 80mm off / 58mm on and it expects the defaults; left as they are). SQL rules: **175 PGlite checks** (110 from T15 + 26 for T16 + 39 for T17) in **`supabase/checks/pglite-run.mjs`** (how to run it is at its top).

**Live data in the database** (made by the developer while trying things; leave alone unless asked): categories **Noodles**, **Harpic**, **bed**, **toilet cleaner**; brand **Noodles**; products **adfg** (P0016, with a batch **LOR1**, **13 ml on hand**: someone logged in as E2E Test Admin put 100 in and took 87 out on 2026-12-09, not this session's tests) and **toilet cleaner** (P0023). By the end of T16, adfg's batch LOR1 (code **`P0016-1-B1`**, expires **2026-12-23**) had **58 on hand** (the developer's own stock lines). **Printer switches were changed on the live database** (not by a session): **A4 on, 58mm on, 80mm off**. `barcodes.spec.ts` expects 80mm on and fails until it is switched back; leave it unless the developer says. Test rows are named "E2E …" and sit in Deleted items; **test stock lines stay in the ledger for ever** (emptied with "Other · E2E cleanup" lines), which is how a ledger works.

**Vercel:** https://showroomsystem.vercel.app/ works (checked 2026-12-08). Still open: which Vercel account is the final home, and whether **pasalpal.com** is bought (T22).

**Waiting on the developer / client:**
- **Prem Sir's real login:** the developer runs `pnpm admin:create --email <his email> --name "Prem Sir"`. An AI must never handle his password.
- **[client-questions-2026-12-08.md](client-questions-2026-12-08.md)** to Prem Sir. Use each "if unsure" answer until he replies.
- **Nepali labels** in `src/messages/ne.json` were written by an AI: a native speaker should check them.
- **Logo files:** SVG, a reversed version (for green) and a black-only version. The current logo is cut from a PNG.
- **C1b** (Phase 2): does an agent keep his commission from the cash he collects? Default: yes.
- **Nepali digits** in Nepali mode: default English digits.
- **Other Supabase projects** in the organisation (`HimaVolt-project`, `quivo_test`): **ask before touching either.**
- The mockups canvas is shared publicly; only the developer can change that.

**Environment:**
- **Tools:** Node 26.14, pnpm 12.25.1, Supabase CLI 3.5.0 (`pnpm supabase`, logged in and linked to `pasalpal`). Vercel CLI is **not** installed. Docker is **not** running.
- **Main packages:** Next 16.5.0, React 19.3.1, Tailwind 4.3.5, @supabase/ssr 0.12.7, @supabase/supabase-js 2.120.0, Vitest 5.1.2, @playwright/test 1.65.2, lucide-react 1.88.0, nepali-date-converter 3.4.2, qrcode 1.5.4.
- **`.env.local`** (never commit, never print): `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `E2E_ADMIN_EMAIL`, `E2E_ADMIN_PASSWORD`. It has **Windows line endings**: in shell scripts use `eval "$(tr -d '\r' < .env.local)"`. Node scripts can use `process.loadEnvFile(".env.local")` (run them from the repo root).
- **Test logins** (delete at T22): `e2e-admin@pasalpal.test` (Super Admin) and `e2e-staff@pasalpal.test`; plus the role "E2E Test Role" and "E2E …" rows in Deleted items.
- **Commands:**

  | Command | What |
  |---|---|
  | `pnpm dev` | Dev server on port 3000 (or `pasalpal-dev` in `.claude/launch.json`) |
  | `pnpm lint`, `pnpm test`, `pnpm build` | Checks. **Use `pnpm build` for type errors** (route types are generated by it). |
  | `E2E_BASE_URL=http://localhost:3000 pnpm test:e2e` | All Playwright tests against a running dev server (~3 min). One file: add `e2e/batches.spec.ts --project=laptop`. Supabase allows ~30 logins per 5 minutes; a full run uses ~15. |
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
| `docs/client-answers-*.md`, `docs/client-questions-2026-12-08.md` | Client answers; 15 open questions with "if unsure" defaults (14–15 added 2026-12-09) |

**Database** (`supabase/migrations/`, all 15 pushed):

| File | What |
|---|---|
| `…_health_check.sql`, `…_auth_lockout.sql` | T2 health check, T4 lockout |
| `…_profiles.sql`, `…_permissions.sql` | T5 staff profiles (`is_super_admin()`), T6 permissions (`has_permission()`; keys include `stock.view`, `stock.move`, `stock.adjust`, `stock.count`, **`purchase.manage`** (Manager and Accountant have it by default)); `feature_switches` (switch for everyone; **Super Admin is never switched off by it**) |
| `20261208050612_audit.sql` | T7 `audit_log` (with `super_admin_only`), `audit_row()` trigger (first argument `'all'` or `'super_admin'`), `stamp_deleted()`, `deleted_items` view |
| `…_catalog.sql`, `…_category_photos.sql` | T8 categories, sub-categories, brands, `pick_or_add_*()`, `category-photos` bucket |
| `20261208063746_products.sql` | T9 products, sizes, `may_set_prices()`, delete rules. **The pattern to copy for new tables.** |
| `20261208071209_product_photos.sql` | T9 product photo columns, `product-photos` bucket |
| `20261208133052_costs.sql` | T11 `product_costs` (Super Admin only) |
| `20261209052242_batches.sql` | T12 `product_batches`, `batch_check()`, `products.expiry_warn_days`, `expiry_batches()`, **latest `deleted_items` view** |
| `20261209064741_stock.sql` | T13 `locations`, `stock_movements`, `stock_on_hand`, `move_stock()`, `stock_sizes()`, `stock_piles()`, `stock_delete_check()`, `product_variants.low_stock_at`, **latest `save_product()`** |
| `20261209082021_purchases.sql` | T15 `company_settings` (`suppliers_on`), `may_purchase()`, `suppliers`, `purchase_bills`, `purchase_bill_items`, `supplier_payments`, `supplier_balances`, ledger kind `purchase` + `purchase_item_id`, **latest `stock_movement_check()`, `stock_movement_list()` and `deleted_items` view**, `save_purchase_bill()`, `cancel_purchase_bill()`, `save_supplier_payment()`, `cancel_supplier_payment()` |
| `20261209134434_scanning.sql` | T17 `find_by_code(code, place)` (security definer, anyone logged in: batch → size → maker's barcode (UPC-A ↔ EAN-13 twins) → product; prices, batches, expiry, `next_expiry`; `on_hand`/batch `qty` only with `stock.view`/`stock.move`; never cost; deleted rows → `match: "deleted"`), `set_maker_barcode(size, barcode)` (needs `products.edit`, only a size with no barcode, refuses our own codes) |
| `20261209105319_barcodes.sql` | T16 `company_settings.print_a4_on/print_58_on/print_80_on` (A4 and 80mm on), `code_is_final()` (codes of products, sizes, batches can't change and those rows can't be really deleted, even by the owner), `label_items()` (needs `barcodes.print` only) |
| `supabase/checks/pglite-run.mjs` | Not a migration: the PGlite harness that runs every migration and the SQL checks (110 for T15). How to run it is at its top. **Add each task's checks here.** |

**App code:**

| File | What it does |
|---|---|
| `src/app/globals.css` | All design tokens |
| `src/components/shell/*` | Side menu, top bar, phone nav, language switch; **`nav.ts`** is the menu data (with `permissions` to hide links; "Stock" needs `stock.view`/`stock.move`; "Purchase" and "Suppliers" need `purchase.manage` and are hidden when the suppliers switch is off; **"Barcodes" needs `barcodes.print` (T16)**); `gate.tsx` hides links; `popover.ts` places the shell's menus |
| `src/components/coming-soon.tsx` | Page header, `PageSkeleton`, "Coming soon" |
| `src/components/number-card.tsx` | The mockups' coloured number cards; with `href` a card is a filter |
| `src/components/expiry-badge.tsx` | Expired / Expiring soon / days-left badge |
| `src/components/type-or-pick.tsx` | Type-or-pick box (find or add a category/brand/…) |
| **`src/components/select.tsx`** | The themed dropdown. Use it for every new dropdown, never a bare `<select>`. |
| **`src/components/floating.ts`** | `openBeside()`: puts any dropdown list in the top layer |
| `src/components/photo-picker.tsx` | Photo card (online search, upload, remove) |
| `src/components/switch-list.tsx` | On/off switch rows |
| `src/app/(app)/[...slug]/page.tsx` | "Coming soon" for every menu page not built yet |
| **`src/app/(app)/inventory/stock/*`** | T13 Stock page: `page.tsx` (number cards that filter `?show=low|out|in`, the workspace, Recent Stock Movements), `stock-workspace.tsx` (Stock in / Stock out form and the stock list; each row's in/out buttons fill the form), `stock-ui.tsx` (`qtyText`, `StockBadge`, `MovementTable`, `stockValueNote`; also used by the Products page), `actions.ts` (`moveStock`) |
| `src/app/(app)/inventory/categories/*` | Categories page, one category, brands, `actions.ts`, `catalog-ui.tsx` (`ConfirmDialog`, `Note`, tiles, lists) |
| **`src/app/(app)/inventory/products/*`** | `page.tsx` (Inventory-mockup page with its stock cards, chart and movements), `product-browser.tsx`, `product-table.tsx` (List view; exports `Photo`, `Status`, `priceText`, `searchProducts`), `new/`, `[id]/` (`page.tsx`, `delete-product.tsx`, **`batches-card.tsx`**), `actions.ts` (`saveProduct`, `deleteProduct`), **`batch-actions.ts`** (`saveBatch`, `deleteBatch`), **`product-form.tsx`**, `product-ui.tsx` |
| `src/app/(app)/inventory/expiry/page.tsx` | T12 Expiry Alerts page: number cards that filter (`?show=expired|soon|all`), a table, phone list cards. With the Stock page, **the model for a page with no mockup.** |
| `src/app/(app)/inventory/photo-actions.ts` | Photo search, choose, upload, remove |
| **`src/app/(app)/settings/page.tsx`, `company-switches.tsx`, `actions.ts`** | Settings → General: company switches in groups (Purchase: suppliers; **Printers**: A4, 80mm, 58mm), Super Admin changes them (`setSuppliersOn`, `setPrinterOn`), staff see them read-only |
| **`src/app/(app)/inventory/barcodes/*`** | T16 Barcodes page: `page.tsx` (access, printers, items chosen from `?code=`, `?size=`, `?bill=`), `label-workspace.tsx` (cards, pick list, counts, printer `Select`, preview, print portal), `label-sheet.tsx` (`BarcodeSvg`, `A4Sheets`, `RollLabels`, `pageStyle`). **T17 can reuse `BarcodeSvg`** for showing a scanned code. |
| `src/app/(app)/settings/settings-ui.ts` | `printerRows()`: the printer rows, shared by the switches (client) and the read-only view (server) |
| **`src/app/(app)/purchase/*`, `src/app/(app)/suppliers/*`** | T15 pages: bills list, `new/bill-form.tsx` (item rows, live totals), `[id]` (cancel, "Use as my cost"); suppliers list, form, `[id]` (payments, delete). Shared bits: `suppliers/supplier-ui.tsx` (`rs`, `dayLabel`, `BalanceText`, `PurchaseCards`, `BackLink`…), `purchase/bill-ui.tsx`, `purchase/reason-dialog.tsx` |
| **`src/components/scanner/*`** | T17, **reuse for T18 and T23**: `scan-panel.tsx` (`ScanPanel`: camera + code box a USB scanner types into, result, recent scans, "Add this barcode to a size"), `camera-reader.ts` (`getDetector()`: built-in `BarcodeDetector` or the `barcode-detector` package with its `.wasm` from **`public/zxing/`**; `openCamera`, `cameraProblem`, `scanFeedback` beep), `scan-card.tsx` (the result card), `reader-file.test.ts` (the served `.wasm` matches the package: **after updating `barcode-detector`, copy the new file**, the test says how) |
| **`src/lib/scan-rules.ts`, `scan.ts`, `src/app/(app)/scan/*`** | T17: `tidyScan`, `isOurCode`, `acceptScan` (same code ignored for 1.5 s, sliding while in view), `cardExpiry` (tested); `findByCode()`, `scanAllowed()`; the `/scan` page and actions `scanCode`, `findSizes`, `addMakerBarcode`. Top bar `ScanButton` (sheet) in `shell/top-bar.tsx`; phone header Scan link in `phone-nav.tsx`; Stock page takes **`?move=in|out&size=<id>&batch=<id>`** to start its form |
| **`src/lib/code128.ts`, `label-rules.ts`, `labels.ts`** | T16: Code 128 encoder (tested; a test checks the symbol table), label maths (A4 geometry, rolls, `printersOn`, `defaultCount`, `checkCount`, `labelPrices`, `sortLabelItems`; tested), server loaders `loadLabelItems()`, `loadPrinterSwitches()` |
| **`src/lib/purchases.ts`, `purchase-rules.ts`, `validation/purchase.ts`** | T15 loaders (server), totals and VAT maths, form checks (both tested) |
| `src/app/(app)/settings/staff/*`, `permissions/*`, `records/*` | T5–T7 pages. `staff-ui.tsx` has the shared button classes. `records/actions.ts` has `RESTORABLE`; `records/page.tsx` names log lines (`rowLabel`, `showValue`). |
| `src/lib/auth.ts`, `auth-rules.ts` | `getCurrentUser()`, `requireSuperAdmin()`, login paths |
| `src/lib/permissions.ts`, `permission-rules.ts` | `can(key)`, the 3-layer rule |
| `src/lib/audit.ts`, `audit-rules.ts` | Reading the log and Deleted items; names for log lines (`loadNames()` covers sizes, batches and places) |
| `src/lib/catalog.ts`, `catalog-rules.ts` | Reading categories/sub-categories/brands; name rules |
| **`src/lib/products.ts`** | `loadProducts()`, `loadProduct()`, `productCounts()`, `priceRange()`, `listed()` |
| **`src/lib/batches.ts`**, **`src/lib/expiry.ts`** | `loadBatches()`, `loadExpiryList()`, `nepalToday()` (server only); expiry rules and BS/AD date text (tested) |
| `src/lib/profit.ts`, `src/lib/costs.ts` | Profit on cost maths (tested); `canSeeCosts()`, `loadCosts()` |
| **`src/lib/product-rules.ts`** | `UNITS`, `bestPrice`, `rsToPaisa` / `paisaToText`, `discountPct`, `compareSizes`, `unitFromSize` (all tested) |
| `src/lib/product-filters.ts` | Products page filters in the address (tested) |
| `src/lib/validation/product.ts`, `batch.ts`, `stock.ts` | Form checks → database payloads (tested) |
| **`src/lib/stock.ts`**, **`src/lib/stock-rules.ts`** | Stock reading (server) and stock maths (tested); see section 2 |
| `src/lib/photo-search.ts`, `photo-rules.ts` | Openverse search, saving photos to our buckets, `photoUrl()` |
| `src/lib/format.ts`, `nepali-date.ts` | Rs lakh/crore, `moneyCard()`; BS/AD, fiscal year, `formatWhen()` ("23 Mangsir 2083, 12:50" in Nepal time) |
| `src/lib/i18n*.ts`, `src/messages/en.json`, `ne.json` | Labels in both languages (`fill()` for `{blanks}`); a test checks both files have the same keys |
| `src/lib/supabase/*`, `src/proxy.ts` | Supabase clients (`createClient`, `createAdminClient(actorId)`), session refresh |
| `e2e/*.spec.ts`, **`e2e/test-rows.ts`** | Playwright: login, staff, permissions, records, catalog, products, product-list, costs, batches, stock, **purchases**, **barcodes** (with `SHOTS_DIR` it also saves screenshots and the printouts as `labels-a4.pdf` / `labels-80mm.pdf`). `clearTestRows()` **empties test stock first** and **settles and deletes "E2E …" suppliers** (a product with stock can't be deleted). `logInAsStaff()` (one-time link) and `setStaffSwitch()` are copied in `costs.spec.ts` and `batches.spec.ts`; `costs.spec.ts` also logs staff in through the API to prove RLS. `test-rows.ts` has the shared `clearTestRows(db)`. |

**Outside the repo:**
- **Approved mockups:** [PasalPal screen mockups](https://claude.ai/artifact/Koubg8e8NmMQWxavVC8teR). Files `project/Inventory.dc.html` (T10; has "Recent Stock Movements", "Stock Alerts", "Inventory Stock Overview"), `ProductCategories.dc.html` (T8), `Main.dc.html` (Dashboard), `SalesDashboard.dc.html`, `DashboardBranches.dc.html`, `BrandBoard.dc.html`. Read them with the artifact tools (`list_files`, `read_file`). **There is no Stock page mockup:** check the mockups first, then copy the nearest look (the Expiry page did this with the Products page's cards and table).
- **GitHub:** `himavolt3569-design/showroom-system`, branches `main` and `legacy-v0`.
- **Supabase dashboard:** project `pasalpal`, Mumbai.
- **AI memory notes:** `~/.claude/projects/-home-praashon-Projects-showroom-system/memory/`.

## 4. What changed

**By task, in short** (details per task in the older handoffs listed at the top):
- **T1–T8:** foundation, shell, login and lockout, staff with QR first login, the 3-layer permissions, change log and Deleted items, categories/brands with photos and filter cards.
- **T9:** products, sizes, prices, quantity prices, photos, themed dropdowns.
- **T10:** the Products page as the Inventory mockup (photo grid, category list, brand filter, filters in the address, List view).
- **T11:** cost per size, Super Admin only; profit/loss line on his product form.
- **T12 (2026-12-09):**
  1. Developer clicked through T11 → committed `4c6852a`, pushed.
  2. **Developer's answers:** expiry warning days default **30**; batches are added on a **Batches card on the product page**.
  3. Tests first (`expiry.test.ts`, `validation/batch.test.ts`, warn-days tests in `validation/product.test.ts`), then the code.
  4. `20261209052242_batches.sql`, checked with **45 PGlite checks**; pushed after the dry run and the developer's OK.
  5. App: Batches card, Expiry Alerts page (menu link needs `expiry.view`), "Warn before expiry (days)" on the product form, change-log and Deleted-items names for batches, labels in English and Nepali.
  6. `e2e/batches.spec.ts` (2 tests), laptop and phone screenshots; developer clicked through → committed `faef268`, pushed; handoff `fd0bd92`.

- **T17 notes (2026-12-09):**
  1. **Client's wider ask** (relayed by the developer): a "big supermarket" counter. Mapped onto tasks: written into todo.md T17, T23 (scan again and again, expiry on lines, expired refused, change to give back, receipt prints on Sell, **Sell** not stock out at selling places, a selling switch per place with a manual "Sold" stock out, **VAT: prices include VAT; Super Admin's company switch, then each place's own switch**) and a new **T25** (alerts in the bell). Client questions 14–15 added.
  2. **Developer's answers** (todo.md T17): Scan button in the top bar + `/scan` page; anyone logged in scans, stock only with stock permission, cost never; price on the card = what the customer pays; warehouse card shows Stock in/out, selling places will show Sell (T23); `barcode-detector` package approved; the rest "whatever is better" (best guesses in todo.md).
  3. Tests first (`scan-rules.test.ts`), then SQL with 39 PGlite checks, pushed after the dry run and the developer's OK, then the app. Text in English and Nepali (`scan` section, `nav.scan`, `shell.scan`).
  4. **Developer clicked through: "Looks good"** → committed `d44e0ca`, docs `555331f`, pushed at the developer's request; `acd6c78` "docs: T17 pushed" is local.
  5. **Proof:** `scan.spec.ts` passed twice; laptop and phone screenshots; a throwaway Playwright run with Chromium's fake camera (`--use-file-for-fake-video-capture`, a `.y4m` made from a Code 128 picture of `P0016-1-B1` with `rsvg-convert` + `ffmpeg`) read the label by itself through the package reader. **Not yet tried on a real phone or USB scanner.**

- **T16 notes (2026-12-09):**
  1. **Developer's answers** (also in todo.md T16): label = name, size, selling price (MRP crossed out if higher), barcode + code, batch expiry in BS; batch labels use the batch code, sizes with no batches the size code; A4 = **65 a sheet** (5 × 13, 38.1 × 21.2 mm); rolls = **one label a row, as tall as its content**; pick items and type a count each, **starting at what is on hand** (1 if none; at most 1,000 labels a print).
  2. **Not asked (said in todo.md):** own Code 128 encoder (no new package); printer switches on `company_settings` (A4 and 80mm on by default, client question 4); browser print window.
  3. **Database** (`20261209105319_barcodes.sql`, pushed with OK): printer columns, `code_is_final()` triggers (changing `code`/`ordinal`, or any delete, on products, sizes, batches is refused: `code_is_final` / `never_deleted`), `label_items()`. 26 PGlite checks.
  4. **App:** see section 2 "Codes and labels" and section 3. Text in English and Nepali (`barcodes` section; `printLabels`/`printLabelsFor` in `stock`, `expiry`, `purchase`; printer names in `settings` and `records.fields`).
  5. **Proof:** the e2e saved the real printouts as PDFs; `pdftoppm -r 300` / `-r 203` then `zbarimg` decoded every sticker, each cropped on its own. Laptop and phone screenshots checked. **Not yet tried on a real printer or a phone camera.**
  6. Developer clicked through: "Looks good" → committed `6a9bc2b`, docs `e26ec48`, pushed at the developer's request.

- **T15 notes (2026-12-09):**
  1. **Developer's answers** (also in todo.md T15): a bill never changes Prem Sir's cost (he sees it beside his own and can copy it); bills **and payments** with a balance per supplier; bills are **cancelled, never edited** (payments too); a supplier has name (only required), address, phone, PAN/VAT (9 digits), contact person, photo; **VAT 13% is a tick box per bill**, on (items − discount); everyone with "Manage purchases" sees every bill and its costs.
  2. **Database** (`20261209082021_purchases.sql`): `company_settings` (one row, `suppliers_on`, default off; Super Admin changes it, everyone reads it), `purchases_on()`, **`may_purchase()`** = switch AND `purchase.manage` (every policy uses it, so **off means off for Prem Sir too**); `suppliers` (T9 pattern, private `supplier-photos` bucket, can't be deleted while the balance isn't 0); `purchase_bills` (code `PB0001…`, supplier's bill number unique per supplier among live bills, bill date AD and not after Nepal's today, totals checked by the table), `purchase_bill_items` (`line_paisa` generated), `supplier_payments` (cash, bank, cheque, wallet); all three are **final** (`purchase_is_final()`: only a one-time cancel is allowed, even for the owner); view `supplier_balances`. **Ledger:** new kind **`purchase`** with `stock_movements.purchase_item_id`; `stock_movement_check()` treats purchase + like stock in (batch needed for dated sizes); `stock_movement_list()` now also returns `bill_id`, `bill_code`. **Write functions** (security definer, check switch then permission): `save_purchase_bill(p)`, `cancel_purchase_bill(id, reason)` (refused with `not_enough` if the stock is gone), `save_supplier_payment(p)`, `cancel_supplier_payment(id, reason)`. **Read functions:** `purchase_sizes()`, `purchase_batches()`, `purchase_bill_lines(bill)`. Latest `deleted_items` view is in this file (adds suppliers).
  3. **App:** `src/lib/purchases.ts` (`purchasesOn()`, `canPurchase()`, loaders, `loadPurchaseSummary()` for the 4 cards: suppliers, to pay, bought and paid this **BS month**), `src/lib/purchase-rules.ts` (`vatOn`, `billTotals`, `bsMonthRange`), `src/lib/validation/purchase.ts`. Pages copy the Stock page (no mockup): `/settings` (General: `SwitchList`, read-only for staff), `/purchase`, `/purchase/new` (type-or-pick supplier that can add one by name, item boxes, live totals, Prem Sir sees "Your cost" under each item), `/purchase/[id]` (cancel with reason, Prem Sir's "Use as my cost"), `/suppliers` (`?show=owed`), `/suppliers/new`, `/suppliers/[id]` (edit, balance, record and cancel payments, bills, delete). The menu hides Purchase and Suppliers when off (`app-shell.tsx` drops `purchase.manage`). Stock lines read "Purchase · PB0003" / "Purchase cancelled · PB0003". Change log names suppliers, bills, items, payments, company settings. The staff form's `PhotoPicker` is now exported and reused.
  4. **Test data:** bills can't be deleted, so test runs used up bill numbers **PB0002–PB0009** (all cancelled, under "E2E …" suppliers, now deleted; two left live by failed runs were cancelled by hand with their "E2E cleanup" payments, and `clearTestRows()` now does that itself). The developer's own supplier **"test"** and bill **PB0001** (and later ones) are live data: leave them. `clearTestRows()` now settles and deletes "E2E …" suppliers.
  5. **The switch is ON** in the live database (the developer turned it on while clicking through). The e2e spec puts it back as it found it.
  6. Developer clicked through: "Looks good" → committed `cee1944`, handoff `4c94292`, pushed at the developer's request.
  7. Developer asked "What about T14?" again → it is still after T24 (section 6 has its outline). This fresh handoff was written for a new session.

- **T13 (2026-12-09):**
  1. **Developer's answers** (one at a time): stock counted in the size's own unit, whole numbers; stock-out reasons "Sent to showroom", "Given out", "Other" + note (damaged → T14 write-offs); stock in needs a batch **only if the size has batches with an expiry date**; **never below zero**; "Low stock at" **per size, default 10**.
  2. Tests first (`stock-rules.test.ts`, `validation/stock.test.ts`, low-stock tests in `validation/product.test.ts`, `formatWhen`, `moneyCard`), then the code.
  3. `20261209064741_stock.sql`, **77 PGlite checks** (in/out, never below zero per pile, batch rules, new batch with stock, ledger final even for the owner, who sees what, delete rules, `save_product` low stock, change log, 300 random lines = sum). Pushed after the dry run and the developer's OK.
  4. App: `/inventory/stock`; menu "Stock" now needs `stock.view` or `stock.move`; Products page's Total Stock Value, Low Stock Alerts, Stock Alerts, Inventory Stock Overview (bar chart by category), Recent Stock Movements, "Stock: N" on cards and the List's Stock column; Categories page's two stock cards; "Low stock at" on the product form; change log names places and stock lines; "still has stock" messages for size/product/batch deletes. `formatWhen()` moved to `src/lib/nepali-date.ts`; `moneyCard()` in `format.ts`.
  5. `e2e/stock.spec.ts` (2 tests, run twice); `product-list.spec.ts` updated (cards show stock, not "2 sizes"); laptop and phone screenshots. Committed `0081847` and pushed at the developer's request; handoff `f82e8b3`.
  6. Developer asked "What about T14?" → **T14 stays after T24; T15 is next** (developer's choice). This fresh handoff was written for a new session.

**Decisions still standing (made without asking; easy to change if the client asks):**
- **T9:** the product form copies the Add Staff form (no mockup); discount isn't stored (MRP and selling price are); commission % is per product (per-agent % is Phase 2); no automatic photo for products; a size picked from a sub-category is saved as text; a failed save still uses up a product number.
- **T10:** the header dropdown filters by **brand**; number cards are Products / No price (Sales/Customers/Profit belong to the Dashboard). Since T13 the cards show stock, as the mockup.
- **T11:** cost is **per size**; no profit column on the Products list; clearing a cost sets it to null (old values stay in the log); a cost above the selling price is allowed (red "Loss"), 0 is refused.
- **T12:** batches can be added by **"Add and edit products" or "Move stock"**; a batch number is required, expiry and warranty optional; the expiry date is typed as **AD** (the packet's date) with BS shown under it; the Expiry page shows expired + expiring soon by default; a removed size or product keeps its batches (hidden with it).
- **T13:** stock is at the **Main warehouse** only (no place picker until there are more); stock out picks the pile (batch or "no batch"), preselected when there is one; product cards show **"Stock: N"** (all sizes added, as the mockup) instead of code · sizes; the Products page's **Low Stock Alerts** counts low + out and opens the Stock page's Low filter; **Stock value for Prem Sir is at cost** (sizes with no cost are left out, the card says how many); the chart shows units by category (top 5), green = sizes above their level, orange = low; places can't be added from the app yet.

## 5. What failed + why

These are also the **rules** for new work.

| What failed | Why, and the rule now |
|---|---|
| "URL data outside of `<Suspense>`" | Next 16.5 has Cache Components on. **Rule:** a page reading `params`, `searchParams`, `cookies()` or data does it in a child component inside `<Suspense fallback={<PageSkeleton />}>` (see any page). |
| "Next.js encountered the unstable value `Date.now()`" | The Supabase client reads the clock when created. **Rule:** `await io()` before reading the clock or creating it in rendering server code (done in `getCurrentUser()`, `can()` and `nepalToday()`). |
| "Could not validate `instant`" warnings | The shell awaited the user above `{children}`. **Rule:** never await the user in a layout; pass the promise and `use()` it in its own `<Suspense>`. A long-running dev server can also give false alarms: re-check on a fresh one. |
| `curl` said the Supabase URL was malformed | `.env.local` has Windows line endings. Strip `\r` in shell scripts. |
| Public sign-up was on, twice | New Supabase projects start with it on. Check `GET <url>/auth/v1/settings` → `disable_signup: true`. |
| `tabular-nums` did nothing | Poppins has no equal-width digits. **Rule:** right-align numbers in tables. |
| Active menu pill had pale text | Two text colours on one element. **Rule:** never apply active and inactive classes together. |
| Menus or dropdown lists opened in the wrong place or got covered | Popovers live in the top layer; `absolute` lists get covered by the bottom tabs and ＋. **Rule:** shell menus use `onToggle={openUnderButton}`; dropdown lists use `openBeside()`; use `Select` / `TypeOrPick`, never a bare `<select>`. |
| T7 page broke: "column roles.deleted_at does not exist" | Code ran before its migration was pushed. **Rule:** push the migration (with OK) before clicking through or running e2e. |
| `supabase start` can't test SQL | Docker isn't running. **Rule:** test migrations on PGlite in the session scratchpad: `npm i @electric-sql/pglite@0.3`; stub roles `anon`/`authenticated`/`service_role` (`bypassrls`), schemas `auth` and `storage`, tables `auth.users (id, email, raw_app_meta_data, raw_user_meta_data)`, `auth.sessions`, `storage.buckets`, functions `auth.jwt()` (reads `request.jwt.claims`) and `auth.uid()` (its `sub`); grant usage on the schemas and Supabase's default privileges on `public`; run every migration in order; insert users straight into `auth.users` and `public.profiles` (with `role_id`); then run each check in a transaction with `set local role authenticated` and `set_config('request.jwt.claims', '{"sub": …}', true)`, rolled back. T12's `run.mjs` was ~250 lines and is gone with the scratchpad. |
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
| Only one `next dev` per folder | Next 16.5 refuses a second one. **Rule:** test against the running one with `E2E_BASE_URL=http://localhost:3000`. |
| Empty `E2E_ADMIN_*=` lines appeared in `.env.local` once | Something outside the session appended them. If tests say the variables are missing, check for duplicates. |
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
| Dev overlay showed "1 Issue" on the other chat's dev server | No console errors or warnings on the Stock or Products pages, and `pnpm build` is clean; the handoff's "long-running dev server" false alarm. Re-check on a fresh server if it stays. |
| **T15: the PGlite harness was lost again** | It lived in the scratchpad. **Rule:** it's in the repo now (`supabase/checks/pglite-run.mjs`); add each task's checks to it. |
| **T15: a trigger read `cancelled_at` on a table that hasn't it** | Caught while writing: PL/pgSQL may evaluate every part of an `AND`. **Rule:** nest the `IF`s when a field exists only on some tables. |
| **T15: the developer clicked through while e2e ran** | Both used E2E Test Admin and flipped the same company switch, so each broke the other. **Rule:** before running e2e that changes a company setting, ask the developer to pause. |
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

## 6. Next step

Do these in order.

1. **The developer tries T17 on real devices** (on the Vercel address, https, after Vercel has built `main`). Not blocking T23, but report problems before the counter relies on the scanner:
   - **Android (Chrome):** `/scan` → **Use camera** → allow → hold a printed batch label in the box: card + beep within about a second. Holding still must not read again; another label reads at once. Try a maker's barcode (Harpic, noodles). Screen off and on: the camera comes back.
   - **iPhone (Safari):** the same; the first read may take 1–2 s while the reader loads.
   - **USB scanner on the laptop:** top bar **Scan**, scan labels without clicking: a card each time.
   - **Camera blocked:** a red message says how to allow it.
   - **Unknown maker's barcode** (as Super Admin): "Add this barcode to a size" → pick the size → the next scan opens it.
   - Then tick T17's last box in todo.md.

2. **Start T23: the showroom counter (POS), internet needed.** Read todo.md T23 first: the 2026-12-09 additions there are the client's "big supermarket" wishes and the developer's answers (Sell, VAT, selling switch). **Ask the developer one question at a time, best guess first, before building.** Record each answer in todo.md T23.

   **Already decided (don't ask again):**
   - Scan again and again (camera or USB) or pick from a list; each scan adds the item or adds 1 to its line; price filled in; the total updates at once.
   - Quantity prices: **`bestPrice(qty, unitPrice, sets, mrp)`** in `src/lib/product-rules.ts` (5 Harpic with 1/2/3 = 150/280/400 → Rs 680).
   - Expiry on each line (BS); "Expiring soon" badge; **expired stock refused** unless someone with the permission allows it (which permission: a question).
   - **Cash: type the cash received → change to give back** (and how much is short); saved and printed.
   - **The receipt prints straight after Sell** (the print window; kiosk printing in the setup guide, client question 15).
   - **Sell, not stock out:** a sale is one `sale` ledger line per item (negative qty), tied to the sale, so stock drops at once.
   - **VAT:** prices already include VAT; VAT never changes what the customer pays; the receipt shows the VAT inside (Rs 150 → Rs 17.26 = 150 × 13/113). **Two switches:** Super Admin's company switch on Settings → General (`company_settings.sales_vat_on`, default off), and only while it's on, each place's own switch (`locations.vat_on`, default on). VAT only where both are on.
   - **Selling switch per place** (`locations.selling_on`): off → the scan card shows Stock out, and stock out gets a new reason **"Sold"** (`stock_movements.reason` check and `src/lib/validation/stock.ts`).
   - Sales can't be edited; a cancel needs a reason and permission and puts the stock back. Everything is logged with who did it.

   **Questions to ask (one at a time, best guess first):**
   1. **Showroom stock** (client question 3): best guess a **separate place "Showroom"** (`locations` row, kind `showroom`) filled by a **warehouse → showroom transfer**. The menu already has **Stock Transfer** (`/inventory/transfers`, phase 2 in `nav.ts`): build it now. A transfer = two `transfer` lines (− at the warehouse, + at the showroom, same batch) through a security-definer `transfer_stock(p jsonb)`, refused with `not_enough`. Also: a place picker on the Stock page once there are two places (the Stock page and `stock_sizes()`/`stock_piles()` already take a place).
   2. **Who sells and what they need:** best guess **"Make sales" (`sales.create`)**, already given to Manager and Salesman; **cancel needs `sales.cancel`** (Manager); **price change or discount needs `discounts.give`** (no role by default, client question 13). These keys exist but are **phase 2** in `permissions` (SQL) and `src/lib/permission-rules.ts`: move them to phase 1.
   3. **Payment:** best guess cash, eSewa, Khalti, bank (QR/transfer), and **mixed** (split across methods); only recorded, no online payment link (that's "Later" in the spec). Change due only for cash.
   4. **Bill number and receipt content:** best guess numbers `S0001…` that never reset (like `PB0001`), and the receipt shows company name, address, phone, PAN/VAT number, bill number, BS date and time, seller's name, lines (name, size, qty, price, line total, set price used), total, VAT inside (only when charged), paid by method, cash received, change, "Thank you". **Company details don't exist yet** (the side menu's phone is hard-coded in `side-menu.tsx`): add name/address/phone/PAN to `company_settings` on Settings → General (Super Admin). Does he want the bill number to restart each fiscal year (Nepal bills often do)? Ask.
   5. **Which batch is sold:** best guess **the batch scanned** when a batch label is scanned; otherwise **first-expiring first** (FEFO) automatically, splitting across batches when one runs out; expired batches skipped.
   6. **Expired item scanned:** best guess refused with a red message; someone with `discounts.give` (or a new `sales.expired` permission?) can allow it with a reason. Ask which.
   7. **Counter layout:** there is **no POS mockup** among the approved mockups (check the [mockups canvas](https://claude.ai/artifact/Koubg8e8NmMQWxavVC8teR) with the artifact tools `list_files`/`read_file` first, and `docs/designs/`). Best guess: laptop = left: scanner + code box + item grid/list with search and category chips (pick list); right: the bill (lines with − qty +, expiry badge, line total), totals, payment, cash received → change, big **Sell** button. Phone = the bill as a bottom sheet with the total always visible. Copy the look of the Products page (photo grid) and the purchase bill form (item rows, live totals).
   8. **Cancel:** best guess `sales.cancel` + reason, only the whole sale, adds opposite `sale` lines (+qty) like `cancel_purchase_bill()`. Returns of single items are Phase 2 ("Exceptions: returns with approval").

   **Build sketch (adjust to the answers):**
   - **Tables** (T9/T15 pattern; final like bills): `sales` (code `S0001`, `location_id`, `sold_by` = `audit_actor()`, `created_at`, subtotal/discount/VAT/total paisa, `vat_charged`, cash received, change, `cancelled_at/by/reason`), `sale_items` (variant, batch, qty, unit price, set prices used, line total, sort), `sale_payments` (method, amount) for mixed. `company_settings.sales_vat_on`, company details; `locations.vat_on`, `locations.selling_on`.
   - **`save_sale(p jsonb)`** (security definer): checks `sales.create`, the place's selling switch; **works the prices out itself** (a SQL `best_price()` that gives the same answers as `bestPrice()`; test both on the same cases, Harpic first); picks batches (FEFO), refuses expired and `not_enough`; writes sale, items, payments and the `sale` ledger lines in one go; returns the code. Never trust totals from the browser. `cancel_sale(id, reason)`.
   - **RLS:** a seller reads their own sales (T24 builds on it); `sales.cancel` and Super Admin read all. Cost never on a sale screen (profit is Prem Sir's, from `product_costs`, later).
   - **Speed ("a scan adds the item in under a second"):** load the showroom's sellable items once when the counter opens (a security-definer `counter_items(place)`: sizes, batches, prices, set prices, on hand, codes and makers' barcodes) and match scans **in the browser**; fall back to `find_by_code()` for an unknown code. Refresh after each sale.
   - **Receipt:** reuse T16's print pattern (`beforeprint` → portal into `<body>`, `@page`, `globals.css` hides the rest; see `label-workspace.tsx`), probably generalised to one `#print-root`; printers from `loadPrinterSwitches()` / `printersOn()` (80mm first; **the live database has 80mm off right now**). Open the print window straight after Sell.
   - **Menu:** "POS & Billing" (`/pos`, phase 3 in `nav.ts`) becomes phase 1 with `permissions: ["sales.create"]`; the scan card gets **Sell** at selling places (adds to the counter's bill).
   - **Split if it grows** (todo.md says L): **T23a** showroom place + transfers + switches + "Sold" reason; **T23b** counter + `save_sale`; **T23c** receipt + cancel. Click-through and commit after each.
   - **Tests:** Vitest for price/VAT/change maths (`vatInside(15000) = 1726`, change and "short"); PGlite checks (prices worked out in SQL, FEFO split, `not_enough`, expired refused, switches, VAT inside only when both switches are on, cancel puts stock back and is final, who reads which sales, ledger lines and log name the seller); e2e run twice (USB-style code + Enter adds lines, 5 Harpic = Rs 680, cash Rs 1,000 → change Rs 320 on screen and in the print view, cancel, phone layout with no sideways scroll); laptop and phone screenshots.

3. **Then:** T24 ("My sales"), **T25** (alerts in the bell), **T14** (write-offs), then T18–T22.

4. **T14 (adjustments and write-offs), when its turn comes or if the developer moves it up.** todo.md T14: a write-off needs **a reason and a photo**, **waits for Super Admin approval**, and only then moves stock; write-offs show in a **loss list in Rs at cost, Super Admin only**.
   - Permission `stock.adjust` exists (Manager and Storekeeper by default). The ledger already allows kinds `adjust` and `write_off`, but people can insert only `in`/`out`: post them **through a security-definer function** (as T15 did with `purchase`), not a wider insert policy.
   - Likely tables: a `stock_adjustments` request (place, size, batch, qty, reason, note, photo in a private bucket, status pending/approved/refused, who asked, who decided, when). Approval adds the ledger line and is refused if the stock is gone (`not_enough`). Requests are final like bills: no edits; refused or withdrawn with a reason.
   - Loss at cost uses `product_costs` (Prem Sir-only, T11), so the loss list is Super Admin only, in RLS too.
   - Questions to ask then: which reasons ("Damaged", "Expired", "Lost", "Other" + note?); is the photo required for every reason; can Prem Sir's own write-offs skip approval (best guess: yes); does "adjust" (a count correction) need approval too, or is that T18 scan-to-count.

5. **Waiting on the developer / client:** Prem Sir's real login (`pnpm admin:create --email <his email> --name "Prem Sir"`); send Prem Sir [client-questions-2026-12-08.md](client-questions-2026-12-08.md) (now 15 questions; **14–15 added 2026-12-09**). The developer will show Prem Sir the work so far and bring back changes.

6. **Possible later asks:** supplier statements (print), linking a payment to a bill, a supplier filter on the Purchase list, VAT reports; the mockup's "All Categories" dropdown instead of the brand one, a Settings page for places, a searchable size picker on the Stock form; "scan to pick the size" on the Stock form and purchase bill rows.

7. **Next.js 16.5.1 is out.** Upgrade only if the developer asks.

**Every new table follows the T9 pattern** (see `20261208063746_products.sql` and `20261209052242_batches.sql`): `deleted_at`/`deleted_by` + `stamp_deleted()`, `touch_updated_at()`, `audit_row('all', 'id')` (`'super_admin'` for Prem Sir-only tables), RLS with `has_permission('…')` (`is_super_admin()` for Prem Sir-only tables), column grants, a line in the `deleted_items` view (copy the latest one from `…_batches.sql`), the table in `RESTORABLE` (`records/actions.ts`), its name in `records.tables` and its columns in `records.fields` in both message files, `deleted_at is null` everywhere live rows are listed, `can('…')` in pages, hidden menu items, and secret-key writes through `createAdminClient(me.id)` so the log names the person. **Exception:** a ledger such as `stock_movements` is insert-only and never soft-deleted (see `…_stock.sql`).

### How to work with this developer

- **Plain, simple English.** Ask **one question at a time**, with your best guess as the first option.
- **Client questions** go in numbered lists in `docs/`, each with an "if unsure" default; the developer carries them to Prem Sir.
- **Client answers arrive garbled** (transcribed speech): "Iceva" = eSewa, "Delhi" = daily, "shells" = sales, "vir shell" = Vercel, "superb stuff" = Supabase, "FO printer" = A4 printer, "LA and Cod" = lakh and crore, "mash right men" = master admin, "peace" = piece, "cartoon" = carton.
- **Follow the client's designs exactly.** Don't redesign for style. Where something must differ, keep the element in place, change its wording, and say so.
- **Don't commit, push, delete or push migrations** without the developer's OK in chat.
- **Push as `himavolt3569-design`:** `GH_TOKEN="$(gh auth token -u himavolt3569-design)" git push origin main` (the active `Praashon` account gets a 403). Ask before each push.
- **After each task:** the developer clicks through it, then we commit. Show screenshots (laptop and phone) as proof.
