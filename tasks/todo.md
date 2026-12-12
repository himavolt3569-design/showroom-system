# Phase 1 tasks

The plan and the reasons behind it are in [plan.md](plan.md). Work top to bottom. After each task:
1. The developer clicks through it.
2. We commit.

**Verification commands** (once T1 exists):
- `pnpm lint`
- `pnpm test` (Vitest)
- `pnpm build`
- `pnpm dev`, then open http://localhost:3000

**Build order (changed 2026-12-08, client's request, developer's OK):** Prem Sir wants sales, item and purchase entry, categories, the counter (POS) and barcodes next, and a sales dashboard for each staff member. He has his own showroom and no external shops yet, so an internet-only showroom counter moves up from Phase 3. Task numbers stay the same; work in this order:

> T7 → T8 → T9 → T10 → T11 → T12 → T13 → **T15** → T16 → T17 → **T23 (counter)** → **T24 (staff sales dashboard)** → **T25 (alerts, added 2026-12-09)** → **T14** → **T18** → **T19** → **T20** → **T21** → **T22 (next)**

**Added 2026-12-09 (client, via the developer):** a "big supermarket" counter: scan again and again with any phone camera (Android or iPhone), expiry and price on each line, change to give back, the receipt prints on Sell, stock drops at once, everything logged; alerts for the showroom. Written into T17, T23 and the new **T25**. Agents seeing their shops' sales and stock (with Prem Sir's switch) stays in Phase 2; the external shops' counter stays in Phase 3. T25's place in the order is a best guess.

Open client questions for this are in [docs/client-questions-2026-12-08.md](../docs/client-questions-2026-12-08.md) (needed from T9 on; use the "if unsure" answers until he replies).

---

## A. Foundation

### T1. Set up the app with PasalPal colours, Poppins and formatting helpers
**What:** a fresh Next.js 16.5 app (TypeScript, Tailwind 4, ESLint, pnpm) at the repo root, next to `docs/`. It includes:
- the design tokens from DESIGN-SYSTEM.md section 5 as Tailwind theme colours
- Poppins (400/500/600/700, Latin and Devanagari) loaded through `next/font`
- tested helpers for Rs + lakh/crore, BS/AD dates and the Nepali fiscal year

- [x] `pnpm dev` shows a token page: every colour swatch, the type scale, and the Nepali and English sample text in Poppins.
- [x] `formatRs(2850420)` → `Rs 28,50,420`; `formatRsShort` → `Rs 28.5 L` / `Rs 1.2 Cr`.
- [x] BS ↔ AD tests pass for known dates. The fiscal year for 7 Dec 2026 is 2083/84.

**Verify:** lint, test and build pass. Open the token page on a phone-width window.
**Depends on:** nothing. **Files:** `package.json`, `src/app/layout.tsx`, `src/app/globals.css`, `src/lib/format.ts`, `src/lib/nepali-date.ts` (+ tests). **Size:** M

### T2. Connect the new Supabase project
**What:**
- **The developer** creates the new Supabase project in Prem Sir's organisation and puts its URL and keys in `.env.local`. The old keys there are replaced.
- **Code:**
  - Add `@supabase/ssr` and `@supabase/supabase-js`.
  - Add server and browser client helpers, and the session-refresh request hook. Next.js 16 calls it `proxy`; check the bundled docs.
  - Add the `supabase/` folder for migrations, and `.env.example` with the variable names only.

- [x] A health check on the server returns the database time.
- [x] `.env.local` stays out of git, and `.env.example` lists every variable.
- [x] Public sign-up is switched off in the Supabase Auth settings.

**Verify:** build passes, and the health check works locally.
**Depends on:** T1 and the new project's keys. **Files:** `src/lib/supabase/server.ts`, `src/lib/supabase/client.ts`, `src/proxy.ts`, `.env.example`, `supabase/config.jsonc` (Supabase CLI 3 format). **Size:** S

### T3. App shell: green side menu, top bar, phone menu, English/Nepali switch
**What:** the layout from the Dashboard mockup, used by every page:
- green side menu with the logo, menu, guide box, help line and user
- top bar with search, bell, Nepal and the user
- on a phone, the side menu becomes a slide-out menu plus bottom tabs
- an English/नेपाली switch that changes the menu labels (the full translation comes in T21)

- [x] It matches the mockup on a laptop, and works at 360px wide on a phone.
- [x] The active page is highlighted, and the menu works with the keyboard.

**Verify:** compare side by side with the Dashboard mockup.
**Depends on:** T1. **Files:** `src/components/shell/*` (3–4 files), `src/app/(app)/layout.tsx`, `src/messages/en.json`, `src/messages/ne.json`. **Size:** M

### Checkpoint A
- [ ] Lint, test and build pass. It opens on a phone and a laptop. The health check is green.
- [ ] Review with the developer, then commit.

---

## B. Login, people and records

### T4. Super Admin login, logout and lockout
**What:**
- An email + password login page in the PasalPal style. There is no sign-up link.
- One script creates the first Super Admin.
- Every app page needs a login.
- After 5 wrong tries the login is locked, and Super Admin can unlock it.

- [x] A wrong password shows a clear message. The 6th try is refused even with the right password.
- [x] A logged-out user opening any app page lands on the login page.

**Verify:** a Playwright smoke test for log in → home → log out. Done: `pnpm test:e2e` (laptop and phone), passing on the dev server and on a production build.
**Depends on:** T2, T3. **Files:** `src/app/login/*`, `src/lib/auth*.ts`, `src/lib/supabase/proxy.ts`, `supabase/migrations/*_auth_lockout.sql`, `scripts/create-super-admin.mts`, `scripts/unlock-login.mts`, `e2e/login.spec.ts`. **Size:** M
**Decisions (developer, 2026-12-07):** a Super Admin's own lock clears after 15 minutes; staff locks stay until Super Admin unlocks them (button in T5, script until then).

### T5. Office staff: add, edit, switch login off
**What:**
- A `profiles` table holding name, phone, email, photo, role and active flag.
- A People page where Super Admin can add a staff member (with a temporary password), edit them, and switch their login off. Switching off signs them out everywhere.

- [x] A switched-off staff member can't log in, and an open session ends (at their next click; e2e test).
- [x] Only Super Admin sees the People page (for now; T6 makes this a permission).
- [x] Super Admin can unlock a staff login that was locked after 5 wrong tries (calls `unlock_login(email, by)` from T4).
- [x] Roles move from the login token's `app_metadata.role` into `profiles`; `login_is_super_admin()` and `getCurrentUser()` follow (`userFromClaims()` became `userFromProfile()`).

**Verify:** `pnpm test:e2e` (`e2e/staff.spec.ts`, laptop): add/reset → first login → own password → switch off; QR link; edit + photo + unlock. All pass.
**Depends on:** T4. **Files:** `supabase/migrations/20261207132734_profiles.sql`, `src/app/(app)/settings/staff/*`, `src/app/account/password/*`, `src/app/auth/{confirm,switched-off}/route.ts`, `src/lib/{auth,auth-rules,staff,temp-password}.ts`, `src/lib/validation/staff.ts`. **Size:** M
**Decisions (developer, 2026-12-07):** the app makes an easy-to-read temporary password (`mango-river-4827`), shows it once, and staff must choose their own at first login. **Staff can also log in by scanning a QR code** shown with the temporary password: a one-time login link (works once, within 1 hour) that opens "choose your password". Added on the way: **Reset password** (new temporary password + QR; ends their sessions and clears the lock), and staff photos (made a 320px WebP in the browser, private bucket).

### T6. Permissions: global switches, role templates, per-person switches
**What:**
- **Tables:** `permissions` (the list), `feature_switches`, `roles` + `role_permissions`, `person_permissions`, and `profiles.role_id`.
- **One SQL function:** `has_permission(key)` (and `has_permission_for(user, key)`, server only) resolves the layers in this order: login off → no; Super Admin → yes; cost/profit → no; **switched off for everyone → no; the person's own switch; otherwise the role's switch.** (So a global switch beats everything, and a person's switch beats their role: Manager A ≠ Manager B.)
- **Use it everywhere:** RLS and the server code call it (`src/lib/permissions.ts`: `can(key)`).
- **A Permissions screen with toggles.**

- [x] Global off → nobody except Super Admin has the permission.
- [x] Manager A on and Manager B off for the same permission works.
- [x] Staff can never get "see cost / profit", even if they're switched on by mistake.
- [x] Adding a staff member needs a role (developer, 2026-12-07: "salesman, agent, manager…").

**Verify:** `src/lib/permission-rules.test.ts` tests every combination; `e2e/permissions.spec.ts` checks the same rule in the database and the Permissions page and a person's switches.
**Depends on:** T5. **Files:** `supabase/migrations/20261207135401_permissions.sql`, `src/lib/permission-rules.ts` (+ test), `src/lib/permissions.ts`, `src/components/{switch-list.tsx,permission-groups.ts}`, `src/app/(app)/settings/permissions/*`, staff pages. **Size:** M
**Decisions (developer, 2026-12-07):** starting roles Manager, Storekeeper, Accountant, Salesman, Agent; Super Admin adds and renames roles himself.
**Moved on:** the "one Settings page for the main rules" (`/settings`) fills up as its rules arrive (supplier switch in T15, printers in T16). Hiding menu items a person has no permission for comes with the first real pages that use a permission (T8 onwards).

### T7. Audit log and Deleted items tab
**What:**
- **Audit trigger:** a trigger on every business table records who, what, when, the old value and the new value.
- **No real deletes:** the `deleted_at` / `deleted_by` pattern replaces deleting.
- **Deleted items tab** (Super Admin): filter by person and date, and restore.

- [x] Editing a staff member's phone shows the old → new value in the log.
- [x] Deleting moves the item to Deleted items, and Restore brings it back. (Roles are the first deletable thing; only when nobody has the role.)

**Verify:** `src/lib/audit-rules.test.ts`; `e2e/records.spec.ts` (log can't be changed even with the secret key; phone old → new with who; delete → Deleted items → Restore).
**Depends on:** T6. **Files:** `supabase/migrations/20261208050612_audit.sql`, `src/lib/{audit,audit-rules}.ts`, `src/app/(app)/settings/records/*`, `src/lib/supabase/admin.ts` (actor header), Delete role on the Permissions page. **Size:** M
**Later:** the date filter uses AD dates; a BS date picker comes with T21. **Done (T21):** BS people get Year/Month/Day dropdowns for From/To; the address still carries AD dates.

### Checkpoint B
- [ ] Prem Sir logs in, adds a staff member, limits them, and sees every change in the log. (Waits for his real login.)
- [x] Smoke test passes. Reviewed by the developer and committed (2026-12-08).

---

## C. Products

### T8. Categories, sub-categories and brands (type or pick)
**What:**
- Tables for categories, sub-categories and brands.
- A reusable type-or-pick box that creates a new value when nothing matches.
- The Product Categories page with tiles, as in the mockup.

- [x] Typing a new brand in the box adds it. Typing an existing one picks it, ignoring letter case.
- [x] Copes with 100+ categories: search, with tiles for the main ones only.
- [x] Menu items hide for people without the permission (Products and Categories need "See products" or "Add and edit products").

**Verify:** `src/lib/catalog-rules.test.ts`; `e2e/catalog.spec.ts` (add/pick ignoring case, delete rules, Deleted items, view-only staff, hidden menu item). Approved by the developer and committed (2026-12-08).
**Depends on:** T7. **Files:** `supabase/migrations/20261208052507_catalog.sql`, `src/components/type-or-pick.tsx`, `src/lib/{catalog,catalog-rules}.ts`, `src/app/(app)/inventory/categories/*` (incl. `[id]/`, `brands/`), `src/components/shell/gate.tsx`. **Size:** M
- [x] **Category photos** (developer, 2026-12-08): a free online photo (Openverse, CC0/public domain) is found by itself when a category is added, if one clearly fits; pick another, upload from the device, or remove it.
- [x] **Number cards on top, as filters** (developer, 2026-12-08): Total Categories shows every category as photo tiles with search; Total Products shows the product list.

**Later:** product counts and "can't delete while products use it" (T9); Stock Value and Low Stock cards become filters with Stock (T13).

### T9. Products and sizes (variants), units, prices, discount, commission %
**What:**
- Product and variant tables. Each size has its own MRP, selling price, discount, unit and pack size.
- An auto product code.
- A default commission % (of MRP).
- The add and edit product form (the mockup's form layout).

- [x] Harpic 500ml / 600ml / 1L can each have their own price under one product.
- [x] Units cover piece, carton and dozen, plus litre/ml/kg, with a pack size.
- [x] **Price by quantity** (client, 2026-12-08): each size can have optional set prices, e.g. 1 piece Rs 150, 2 for Rs 280, 3 for Rs 400. `bestPrice(qty, sets)` picks the cheapest mix for the customer (5 → 3 + 2 = Rs 680), in whole paisa, never above MRP × qty (tested). Waiting on client question 11: set prices (default) or a per-piece price that drops after N.
- [x] A size can store the barcode already printed on it (e.g. Harpic's own), as well as our own code (client question 10).

**Done 2026-12-08** (approved, committed and pushed): migration `20261208063746_products.sql` (pushed with OK), `src/lib/product-rules.ts` (`bestPrice`, money parsing), `src/lib/validation/product.ts`, pages `/inventory/products`, `/new`, `/[id]`. Prices and commission need "Change prices" (`prices.edit`). Developer's additions: product photos (online search + upload, migration `20261208071209_product_photos.sql`) and themed dropdowns in the top layer (`Select`). See HANDOFF.md.

**Depends on:** T8. **Files:** `supabase/migrations/*_products.sql`, `src/app/(app)/inventory/products/new/*`, `src/lib/validation/product.ts`. **Size:** M

### T10. Product photos and the product list screens
**What:**
- ~~Photo upload to Supabase Storage, resized and limited to images.~~ Done early in T9 (developer's request): online search + upload.
- The Inventory screen's product grid and the Product List table, with search, category filter and status badges.
- Built (2026-12-08): `/inventory/products` laid out like the Inventory mockup; category list, sub-category chips, brand filter, "No Price Yet" card and Photos/List switch, all in the address; stock and sales parts say when they come.

- [x] A photo shows within a second on a slow connection (thumbnail size). Measured ~1 s on Chrome's "3G" preset; product photos are 2–29 KB WebP, lazy-loaded. A separate small thumbnail would need a server image library; not added.
- [x] Search finds a product by name, code or brand. (`e2e/product-list.spec.ts`)

**Depends on:** T9. **Files:** `src/app/(app)/inventory/*` (2–3 files), `src/lib/storage.ts`. **Size:** M

### T11. Cost price and profit on cost (Super Admin only)
**What:**
- A `product_costs` table with Super Admin-only RLS.
- A cost field that only he sees on the product form.
- The profit maths, fully tested: Rs, % on cost, and the overall weighted %. It's labelled "profit on cost".

- [x] Bought Rs 50, sold Rs 70 → Rs 20, 40%.
- [x] A staff login gets nothing back from `product_costs`, even through the API.

**Depends on:** T9. **Files:** `supabase/migrations/*_costs.sql`, `src/lib/profit.ts` (+ test), product form. **Size:** S

### T12. Batches with expiry and warranty, and expiry warnings
**What:**
- A batch table (variant, batch number, expiry, warranty, own barcode).
- An "Expiring soon" list, using the warning days set per product.

- [x] A batch expiring in 20 days appears under Expiring soon. A batch that has expired shows as Expired. (`e2e/batches.spec.ts`, `src/lib/expiry.test.ts`)

**Depends on:** T9. **Files:** `supabase/migrations/*_batches.sql`, `src/app/(app)/inventory/expiry/*`, `src/lib/expiry.ts`, `src/lib/batches.ts`, `src/lib/validation/batch.ts`, `products/[id]/batches-card.tsx`, `products/batch-actions.ts`. **Size:** S

### Checkpoint C
- [x] A product with 2 sizes and a batch can be added, found and priced. Staff can't see cost. (`e2e/products.spec.ts`, `product-list.spec.ts`, `batches.spec.ts`, `costs.spec.ts`)
- [x] Review, then commit. (`faef268`)

---

## D. Stock

### T13. Warehouse stock in and stock out (the ledger)
**What:**
- A locations table (one warehouse now, ready for more).
- A `stock_movements` ledger that can't be edited.
- Stock-in and stock-out screens, and stock on hand per variant and batch.

- [x] Stock on hand = the sum of movements, matched by a database test. (PGlite: 300 random lines; on hand = sum = expected.)
- [x] A movement can't be edited or deleted. Corrections are new movements. (No grants, and a trigger refuses even the owner.)

**Done 2026-12-09** (committed `0081847` and pushed; the developer's click-through still to come): migration `20261209064741_stock.sql` (pushed with OK), `src/lib/stock.ts`, `src/lib/stock-rules.ts`, `src/lib/validation/stock.ts` (+ tests), page `/inventory/stock`, stock on the Products and Categories pages, "Low stock at" per size. Developer's answers: counted in the size's own unit, whole numbers; out reasons "Sent to showroom", "Given out", "Other" + note; stock in needs a batch only when the size has dated batches; never below zero; low stock level per size, default 10. See HANDOFF.md.

**Depends on:** T12. **Files:** `supabase/migrations/*_stock.sql`, `src/app/(app)/inventory/stock/*` (2–3 files), `src/lib/stock.ts` (+ test). **Size:** M

### T14. Adjustments and write-offs, with a reason, a photo and Super Admin approval
- [x] A write-off needs a reason and a photo. It waits for approval, and only then moves stock.
- [x] Write-offs appear in a loss list (Rs at cost, Super Admin only).

**Depends on:** T13. **Size:** M

**Developer's answers (2026-12-10):**
1. Reasons: **Damaged, Expired, Lost / stolen, Other** ("Other" needs a note).
2. A **photo for every reason**.
3. **Prem Sir's own write-offs are approved at once** (still logged).
4. **Count corrections ("adjust") wait for T18**; T14 is write-offs only.
5. A waiting write-off shows in the approvers' **bell** ("Write-off to approve").
6. The **Expiry page gets a "Write off" button** on each expired batch with stock.
7. **"Approve write-offs"** (`writeoffs.approve`, already in the permission list, off for every role) lets Prem Sir hand approval to someone. Nobody approves their own. The loss in Rs stays his only.
8. The person who asked can **withdraw** it while it waits.

**T14 done 2026-12-10 (committed `1c9abe5` and pushed at the developer's OK):** migration `20261210081751_write_offs.sql` (**pushed** with OK; 88 new PGlite checks, 522 in all): table `write_offs` (code `WO0001…`, place, size, batch, qty, reason, note, `photo_path`, status pending/approved/refused/withdrawn, asked/decided by and at, decision note; final: only the one decision, once, even for the owner; logged; no soft delete), private bucket **`write-off-photos`**, `request_write_off(p)` (needs `stock.adjust`; the photo must be in the bucket; refuses more than the pile holds **less what already waits on it**; Super Admin's approved at once), `decide_write_off(id, approve, note)` (needs `writeoffs.approve`; refuse needs a note; `own_request`; approve adds one ledger line kind `write_off`, −qty, `stock_movements.write_off_id`, refused with `not_enough` if the stock went since), `withdraw_write_off(id)` (only the one who asked), `write_off_piles(place)`, `write_off_list(limit, id)`, `stock_movement_list()` now names the write-off, `alerts_for()`/`my_alerts()` with kind **`writeoff`** and new columns `ref_id`, `ref_code`, `detail`. App: `src/lib/write-off-rules.ts` (+ 15 tests), `src/lib/write-offs.ts`, pages `/inventory/write-offs` (cards: waiting, approved and refused this BS month, Prem Sir's loss; list; Prem Sir's **loss list** at today's cost), `/inventory/write-offs/new`, `/inventory/write-offs/[id]` (photo, Approve / Refuse / Withdraw), menu Inventory → Write-offs, the bell, stock lines "Write-off · WO0001", the Expiry page's button; `e2e/write-offs.spec.ts` (5 tests, laptop twice and phone once).

### T15. Suppliers and purchase bills (behind a Settings switch)
- [x] With the switch off, nothing about suppliers shows anywhere. (Menu links hidden, pages say it's off, the database refuses and hides everything, even for Prem Sir.)
- [x] With it on, a purchase bill posts stock in against a supplier. (One "purchase" ledger line per item; cancel adds them back minus.)

**Done 2026-12-09** (developer clicked through; committed `cee1944` and pushed): migration `20261209082021_purchases.sql` (pushed with OK; 110 PGlite checks in `supabase/checks/pglite-run.mjs`), `src/lib/purchases.ts`, `src/lib/purchase-rules.ts`, `src/lib/validation/purchase.ts` (+ tests), pages `/settings` (General), `/purchase`, `/purchase/new`, `/purchase/[id]`, `/suppliers`, `/suppliers/new`, `/suppliers/[id]`, `e2e/purchases.spec.ts` (4 tests, run twice).

**Developer's answers (2026-12-09):**
1. A bill **does not change** the size's cost price. Prem Sir sees the bill's cost beside his own cost and can copy it with one click.
2. Track **bills and payments**, with a balance owed per supplier. No supplier statements yet.
3. A saved bill **can't be edited**: a wrong bill is **cancelled** (its stock goes back out with new lines; refused if that stock is gone) and entered again. Payments work the same way.
4. A supplier has **name** (the only required field), address, phone, VAT/PAN number, contact person's name and photo.
5. **VAT is optional per bill**: a tick box adds 13% on (items − discount).
6. Everyone with "Manage purchases" sees **every bill and its costs**. Prem Sir's own cost price and profit stay hidden from them.

**Design:**
- **The switch:** a one-row `company_settings` table (`suppliers_on`, default off). Super Admin changes it on **Settings → General**; everyone reads it. `may_purchase()` = `purchase.manage` **and** the switch, used by every RLS policy and function, so with it off even Prem Sir can't add bills. The menu hides Purchase and Suppliers when it is off.
- **Tables:** `suppliers` (T9 pattern: soft delete, log, Deleted items; can't be deleted while it owes or is owed money); `purchase_bills` (code `PB0001`, supplier, supplier's bill number unique per supplier among live bills, bill date AD shown BS, never in the future, discount, VAT tick, totals in paisa, `cancelled_at/by`, cancel reason); `purchase_bill_items` (size, batch or new batch, qty, unit cost); `supplier_payments` (date, amount, method, reference, note, cancellable). Supplier photos in a **private** bucket (a person's photo), shown with signed links like staff photos.
- **Stock:** each item adds a ledger line of the new kind **`purchase`** with `purchase_item_id`; cancelling adds the same lines minus. Posted only by the security-definer functions `save_purchase_bill()` and `cancel_purchase_bill()`; the people-insert policy stays `in`/`out` only. The same rules as stock in (batch needed for dated sizes; never below zero on cancel).
- **Pages:** no mockup has them, so they copy the Stock page: `/purchase` (number cards, bills list), `/purchase/new` (bill form with item rows and totals), `/purchase/[id]` (bill, cancel, Prem Sir's cost beside the bill's cost with Copy), `/suppliers` (list with balances), `/suppliers/new`, `/suppliers/[id]` (edit, balance, bills, payments, Record payment).

**Depends on:** T13, T6. **Size:** L (bigger than planned: payments and VAT were added)

### Checkpoint D
- [ ] Stock on hand is right after in, out, an adjustment and a write-off. Review, then commit.

---

## E. Barcodes

### T16. Barcode labels: generate and print (A4 and thermal sizes)
- [x] Each variant and batch gets a code. A label sheet prints from A4 and from 58mm/80mm printers.
- [x] Each printer type can be switched on or off in Settings.

**Developer's answers (2026-12-09):**
1. A label shows the product name, size, selling price (MRP crossed out when it's higher), the barcode with our code under it, and a batch's expiry in BS.
2. A batch's label uses the **batch code** (`P0001-1-B1`), so a scan shows its expiry; a size with no batches uses the **size code** (`P0001-1`).
3. A4: **65 per sheet** (5 × 13, 38.1 × 21.2 mm).
4. Thermal (58mm / 80mm): **one label per row**, as tall as its content.
5. Pick sizes or batches and type a count for each; the count **starts at what is on hand** (1 if none).

**Decisions (not asked):** Code 128 drawn as SVG by our own tested encoder (no new package); printer switches on `company_settings` (`print_a4_on`, `print_58_on`, `print_80_on`; A4 and 80mm on by default, client question 4); printing uses the browser's print dialog.

**Verify:** `src/lib/code128.test.ts`, `src/lib/label-rules.test.ts`; 26 PGlite checks (printer switches, codes final and never re-used, `label_items()` access); `e2e/barcodes.spec.ts` (run twice); the printed A4 and 80mm PDFs scanned with `zbarimg` at 300/203 dpi, every sticker decoded. Waiting for the developer's click-through, then commit.
**Depends on:** T12. **Size:** M

### T17. Scan with a phone camera or USB scanner to find a product
**What:**
- One scanner component (camera + typed/USB input) that T18 (scan-to-count) and T23 (counter) reuse.
- A scan finds, in this order: our batch code → our size code → the maker's barcode (client question 10) → our product code. The result shows photo, name, size, price, batch and expiry (BS), and stock on hand for people who may see stock.
- **Any phone camera, Android and iPhone** (client, 2026-12-09): the browser's own barcode reader where it exists (Chrome on Android), with a JavaScript reader as the fallback for iPhone Safari and laptops (a new package: ask the developer first).
- **Continuous scanning:** the camera stays open and reads one item after another, with a short pause so one item isn't read twice. T23 needs this.

**Developer's answers (2026-12-09):**
1. **Where:** a **Scan button in the top bar** (next to the search) on every page opens the scanner; a scan shows a result card with **Open product**, **Print labels** and **Stock in/out**. Plus a **`/scan` page** for phones.
2. **Who:** anyone logged in can scan and sees photo, name, size, price and expiry (with its badge). Stock on hand and Stock in/out only with "See stock" / "Move stock"; Print labels only with "Print barcodes". **Cost never shows on the card, even for Prem Sir.**
3. **Price on the card = what the customer pays**, VAT included where that place charges VAT (T23). Until then, the selling price (MRP crossed out when higher).
4. **The card's buttons depend on the place:** the warehouse shows **Stock in / Stock out**; a place that sells (showroom now, shops in Phase 3) shows **Sell** (T23). Only the Main warehouse exists in T17, so T17 shows Stock in / Stock out.

5. **Camera reader:** the browser's own `BarcodeDetector` where it exists, else the **`barcode-detector`** package (same API, built on `zxing-wasm`, MIT); its reader file is served from our own site, not a CDN. Reads Code 128 (our labels), EAN-13/EAN-8, UPC-A/UPC-E (makers' barcodes) and Code 39.
6. **Best guesses (developer: "whatever is better, just do that"):** a maker's barcode that matches nothing offers **"Add this barcode to a size"** to people with "Add and edit products" (others see "Not found"); a USB scanner works in the scan box with no setup (it types the code and presses Enter), and while the scanner is open; a deleted item says "This item was deleted".

The developer will show these to Prem Sir once there is more to see and bring back any changes.

- [ ] Scanning a printed label opens the product and shows its expiry. (Built and tested; waits for the developer's click-through.)
- [ ] Tested on a cheap Android phone, an iPhone and with a USB scanner. (Not yet: the developer's checklist is in docs/HANDOFF.md section 6.)

**Verify:** `src/lib/scan-rules.test.ts`, `src/components/scanner/reader-file.test.ts`; 39 PGlite checks (`find_by_code` order, UPC/EAN twins, who sees stock, deleted rows; `set_maker_barcode`); `e2e/scan.spec.ts` (run twice: top bar sheet → batch card → Stock out form; /scan page with size, product, maker's, unknown, deleted codes and "Add this barcode"; staff without stock); a throwaway run with Chromium's fake camera showing a printed label read it by itself (package reader, file from our own site) and Stop camera ended the stream.

**Depends on:** T16. **Size:** M

### T18. Scan-to-count stock
- [x] Start a count, scan items, see counted vs system stock, and post the differences as adjustments.

**Developer's answers (2026-12-10, every best guess):**
1. **A count covers one place** (Main warehouse or Showroom), optionally one category. **Only the items scanned are compared**; items with stock that weren't scanned show as "not counted" on the review and are left alone.
2. **Differences wait for approval, like write-offs:** Prem Sir's own post at once; anyone else's wait for Prem Sir or "Approve write-offs" (never their own); shows in the bell.
3. **Blind count:** while scanning, the counter sees only what they counted. The system number and the difference show on the review.
4. **Several people on one count** at once; each line remembers who counted it.
5. **Per batch where possible:** a batch label counts that batch; a maker's barcode or size code on a size with batches asks "which batch?"; a size with no batches is one pile.
6. **Sales during a count:** the system number is the one **at the moment each line was counted**, so things sold after that aren't "missing".
7. **Each scan adds 1**, or type a number for a line (typing replaces it).
8. **Prem Sir sees the Rs value** of the differences at today's cost (his only), like the write-off loss.

**T18 built 2026-12-10 (the developer clicked through; committed `20280b3` and pushed at their OK):** migration `20261210090149_stock_counts.sql` (**pushed** with OK; 148 new PGlite checks, 670 in all): tables `stock_counts` (code `SC0001…`, place, category or all, note, status open/waiting/approved/refused/cancelled, started/sent/decided by and at, decision note; final once closed; logged; no delete) and `stock_count_lines` (size, batch or none, `counted_qty`, `system_qty` taken each time the line changes, generated `difference`, counted by/at, removed by/at: a wrong line is marked removed, never deleted); `stock_movements.count_line_id` (kind `adjust` only). Functions `start_count`, `count_line` (add 1… or set), `remove_count_line`, `send_count` (Prem Sir's own, and a count where everything matches, close at once), `decide_count` (needs `writeoffs.approve`; never on a count you started, sent or counted a line of, unless Prem Sir; refuse needs a note; approve posts one `adjust` line per differing pile, `not_enough` if the stock went since), `take_back_count` (the sender, while it waits), `cancel_count` (open; who started it, or Prem Sir); reading `stock_count_list`, `stock_count_lines`, `stock_count_missing`, `count_items` (no quantities: blind); `stock_movement_list()` names the count; the bell kind **`count`** ("Count to approve"). A size can be in only one open/waiting count per place (`in_other_count`). App: `src/lib/count-rules.ts` (+ 24 tests), `src/lib/counts.ts`, pages `/inventory/counts` (cards: being counted, waiting, approved this BS month, Prem Sir's difference at cost; list with pictures and names), `/inventory/counts/new` (place, category or "All items", note; the Stock page's **Count stock** button fills the place), `/inventory/counts/[id]` (open: the **blind count screen**: scan box for a USB scanner, camera, tiles when a name is typed, "Which batch?" box, each line's number can be typed, +1, remove; saves in the background, one change at a time, and reads others' lines every 10 s; once sent: banner, counted vs books, Approve / Refuse or Take back) and `/inventory/counts/[id]/review` (counted vs books vs difference, differences first, "Not counted", Send / Post now / Back to counting / Cancel). Menu Inventory → Stock count; "Approve write-offs" is now labelled "Approve write-offs and counts"; stock lines read "Count · SC0001". `e2e/counts.spec.ts` (4 laptop tests + 1 phone test, run twice); `clearTestRows()` cancels or refuses test counts a failed run left open.

**Depends on:** T17, T14. **Size:** M

### Checkpoint E
- [x] Print → scan → count → post works end to end. Review, then commit. (Met 2026-12-10 by T16 labels, T17 scanning and T18 counts.)

---

## E2. Showroom counter (moved up from Phase 3, 2026-12-08)

### T23. Showroom counter (POS), internet needed
**What:**
- A showroom location with its own stock, filled by a warehouse → showroom transfer slip (client question 3; default: separate stock).
- A fast counter screen: scan (camera or USB) or pick an item, change quantity, quantity prices from T9 applied automatically, payment by cash / eSewa / Khalti / bank / mixed.
- Saving the sale writes the bill, lowers the showroom's stock (ledger rows) and records **who sold it**.
- Receipt on 80mm, with 58mm and A4 as options (client question 4).
- Cancelling a sale needs a reason and the permission (spec Q40). Staff can't change a price by hand without permission (client question 13).

**Added 2026-12-09 (client, via the developer: "like a big supermarket"):**
- **Scan again and again:** each scan adds the item to the bill (or adds 1 to its line), price filled in, total updates at once; the items show as a list or grid.
- **Expiry on each bill line** (BS date). Best guess: an "Expiring soon" badge; **expired stock is refused** unless someone with the permission allows it.
- **Change to give back:** for cash, type the cash received and see the change due (and how much is still short). Saved with the sale and printed on the receipt.
- **The receipt prints by itself on Sell:** the print opens straight after saving. A browser always shows its print window unless Chrome runs in kiosk-printing mode (`--kiosk-printing`), which prints straight to the default printer: put this in the printer setup guide (spec Q69).
- **Everything logged:** every sale, cancel and stock line in the log, named by the person who made it.
- **Sell, not stock out** (developer, 2026-12-09): at a place that sells, the scan card and the counter say **Sell**. A sale is still a stock-out in the ledger: one `sale` line per item, tied to the bill, so stock drops at once.
- **VAT on sales** (moved up from Phase 3's "VAT bill per shop"), **two switches** (developer, 2026-12-09): **Super Admin** turns sales VAT on or off for the whole company on Settings → General (default off). Only while it is on, **each place** (showroom now, shops in Phase 3) can turn VAT on or off for itself, in its own settings (default on once the company switch is on). VAT is charged only where both are on. A place that charges VAT can charge 13%; prices on the scan card, counter lines and receipt are what the customer pays, VAT included. **The typed selling price (and MRP and quantity prices) already include VAT** (developer, 2026-12-09): VAT never changes what the customer pays; the receipt shows the VAT inside the total (Rs 150 → VAT Rs 17.26 = 150 × 13/113, rounded to the paisa).
- **Selling switch per place** (in Settings): a place that doesn't use the counter switches it off. Its scan card then shows **Stock out**, and staff take stock out by hand with a new reason **"Sold"**, so stock stays up to date. Showroom in T23; external shops in Phase 3.

**Developer's answers (2026-12-09, asked one at a time):**
1. **(Replaced 2026-12-12: one company stock, no separate Showroom; see HANDOFF section 2.)** **Showroom stock:** the developer said the goods come from Prem Sir's **own production firm (factory)**, and wasn't sure whether the showroom has its own stock: **ask Prem Sir** (client question 3). Built for now as a **separate place "Showroom"** (kind `showroom`) filled by **warehouse → showroom transfers** on the **Stock Transfer** page (`/inventory/transfers`, moved up to Phase 1). The Stock page gets a place picker.
2. **Permissions:** "Make sales" (`sales.create`) for Manager and Salesman; "Cancel sales" (`sales.cancel`) for Manager; "Change price / give discount" (`discounts.give`) for nobody by default (only Prem Sir until he switches it on). These move from Phase 2 to Phase 1.
3. **Payment:** cash, eSewa, Khalti, bank (QR or transfer) and **mixed** (split across methods); only recorded, no online payment. Change to give back only for the cash part.
4. **Bill numbers:** `S0001…`, **never restart** (like `PB0001`); each bill shows its BS date and fiscal year.
5. **Which batch is sold:** the **batch scanned** when a batch label is scanned; otherwise **first-expiring first**, moving to the next batch when one runs out; expired batches skipped.
6. **Expired item:** refused with a red message. A **new permission "Sell expired stock"** (`sales.expired`, nobody by default, only Prem Sir) lets someone allow it with a reason, which is logged.
7. **Counter layout:** **copy the approved brand board's tablet counter** (`project/BrandBoard.dc.html` in the mockups canvas; the client's own design `docs/designs/WhatsApp Image 2026-12-04 at 21.02.30.jpeg`): place picker, search box "Search product... (Scan barcode)" with a scan button, product photo grid, **Current Bill (n)** with Clear, lines with photo, name, price, − qty +, line total, Subtotal, Discount, Total, orange **Pay Now**. **Pay Now opens a box:** total, method buttons (Cash, eSewa, Khalti, Bank, Mixed), cash received → change, and a big **Sell** that saves and prints. Expiry is a small badge under each bill line. On a phone the bill is a bottom bar with the total and Pay Now.
8. **Cancel:** the **whole sale only**, by someone with "Cancel sales", with a reason; the stock goes back at once; the bill stays in the list marked Cancelled. Single-item returns wait for Phase 2.
9. **Receipt:** copy the brand board's receipt (logo, company name, address, phone, bill number, date, lines "qty × price", Subtotal, Discount, Total, "Thank you! Visit Again...", QR). **The QR holds the bill number**: scanning it with the Scan button opens that sale.
10. **Build in three parts**, with a click-through and commit after each: **T23a** Showroom place, Stock Transfer page, selling and VAT switches, "Sold" reason; **T23b** the counter and saving a sale; **T23c** receipt printing, sales list and cancel.
11. **Discount (asked at T23b start):** **one Rs amount for the whole bill** (the design's "Discount" row), only with "Change price / give discount" (`discounts.give`). A hand-typed price on a line also needs `discounts.give`. **Developer, later the same day: "not just Rs, add % as well"**: a Rs / % switch beside the Discount box; a percent is of the subtotal, rounded to the paisa, and the sale keeps the Rs amount.
12. **Customer (asked at T23b start):** a counter bill may carry an **optional customer name and phone** (plain text on the sale; empty = walk-in). No customer list yet: the "Customers" menu comes in Phase 3.

**Developer's answers at T23c start (2026-12-10):**
13. **Sales list:** **both**: the menu's **"Sales"** link (`/sales`, moved to Phase 1) **and** a clearly visible button on the counter (`/pos`) that opens it.
14. **Discount %:** **yes**, the receipt and sale page show "Discount (10%)" when a percent was typed: new column `sales.discount_pct`.
15. **Company details** (name, address, phone, PAN): **Prem Sir types them** on Settings → General (Super Admin only); until then the receipt shows "PasalPal" and no address. Client question 16.
16. **Print again:** **anyone who can see the sale** (a seller their own; "Cancel sales" and Super Admin any); a reprint says **"COPY"**.

**T23a done 2026-12-09 (developer clicked through: "Looks good"; committed):** migration `20261209155238_showroom.sql` (pushed with OK): place **Showroom** (sells at the counter), `locations.selling_on` / `vat_on`, `company_settings.sales_vat_on`, transfer slips `TR0001…` (`stock_transfers`, `stock_transfer_items`, `transfer_stock()`, final like the ledger; a mistake goes back on a new slip), stock-out reason **"Sold"** (refused where the counter sells: `use_counter`), **"Sent to showroom" refused for new lines** (`use_transfer`: it's a transfer now), counter permissions in Phase 1 plus **"Sell expired stock"**. App: place picker on the Stock page, Stock Transfer pages (list, new, slip with "Send back"), Settings → General's Sales and Places switches, Products and Categories pages add up every place. Checks: 284 unit tests, 236 PGlite checks, `transfers.spec.ts` passed twice, `stock.spec.ts` updated.

**T23b built 2026-12-09 (waiting for the developer's click-through, then commit):** migration `20261209165253_sales.sql` (pushed with OK): `best_price()` (same answers as `bestPrice()`), `sales` (`S0001…`), `sale_items`, `sale_payments` (final; cancel once for T23c), ledger kind `sale` with `sale_item_id`, `counter_items(place)`, `save_sale(p)` (works out prices, totals, FEFO batches, VAT, change itself; refuses a changed total), sellers read their own sales, "Cancel sales" and Super Admin all. App: `/pos` (menu "POS & Billing", Phase 1, "Make sales"), `src/lib/sale-rules.ts` (tested), Pay box (cash/eSewa/Khalti/bank/mixed, change, quick cash, optional customer), Rs or % discount and typed price with "Give discounts", "Sell expired stock?" with a reason, scan card **Sell**, stock lines "Sale · S0001", change log names sales. Checks: 321 unit tests, 300 PGlite checks (64 for T23b), `e2e/counter.spec.ts` passed three times.

**T23c built 2026-12-10 (waiting for the developer's click-through, then commit):** migration `20261210053201_sales_receipt.sql` (pushed with OK): `company_settings.company_name/address/phone/pan` (Super Admin types them on Settings → General, everyone reads), `sales.discount_pct` (save_sale() checks the percent of the subtotal is the Rs discount), **`cancel_sale(id, reason)`** ("Cancel sales", reason 1–300, once; adds the opposite "sale" lines to the same place and batches; never refused for stock). App: **receipt** (`src/components/receipt.tsx`, copies the brand board; 80mm first, then 58mm, A4; QR = bill number; COPY on reprints, CANCELLED on cancelled sales) prints by itself after Sell, with "Print receipt" and "Open S0001" on the counter; **Sales** (`/sales`, menu Phase 1 for "Make sales"/"Cancel sales", and a Sales button on the counter): Today / This week / This month (BS) / All, place picker, number cards, rows with pictures + names; **one sale** (`/sales/[id]`, also `/sales/S0001`): items with batches and expiry, Discount (10%), payment, customer, seller, receipt preview + Print again, Cancel with a reason; scanning a receipt's QR opens the sale; stock lines "Sale cancelled · S0001". Side menu's help phone left as it is (developer's own line). Checks: 336 unit tests, 332 PGlite checks (32 for T23c), `e2e/sales.spec.ts` (6 tests) passed three times; counter, scan, stock, permissions, records, purchases, transfers re-run and pass; `pnpm build` passes.

- [ ] Selling 5 Harpic with set prices 1/2/3 charges Rs 680, and stock drops by 5.
- [ ] Cash Rs 1,000 for a Rs 680 bill shows change Rs 320, on screen and on the receipt.
- [ ] Scanning an expired batch is refused (or needs the permission); an expiring one shows its badge.
- [ ] A sale can't be edited; a cancel is a new record that puts the stock back.
- [ ] Works on a phone and a laptop; a scan adds the item in under a second.

**Depends on:** T13, T17, T9. **Size:** L (split into counter screen + receipt if it grows). Offline mode stays in Phase 3.

### T24. Staff sales dashboard ("My sales")
**What:**
- Each person sees their own sales: today, this week (Sunday–Saturday), this month (BS month), this fiscal year. Rs total, number of bills, items sold, top 5 items, cash vs eSewa/Khalti/bank (client question 6).
- Super Admin sees every salesperson side by side and can open one.
- Behind a permission (`sales.view_own`; seeing others' sales is a separate permission).

- [x] The totals match the bills for each period, checked by a test with sales on period edges (BS month start, Saturday night Nepal time).
- [x] Staff can't see another person's sales unless switched on.

**Developer's answers (2026-12-10):**
1. **Where:** at the top of `/sales`, copying the Sales Dashboard mockup; the bill list moved to **`/sales/bills`** (the dashboard's "Bills" button and "View All").
2. **Permissions:** "See own sales" (`sales.view_own`) for **Manager and Salesman**; "See everyone's sales" (`sales.view_all`) for **Manager**. Both Phase 1, right after "Make sales". "See everyone's sales" also reads everyone's bills.
3. **Cancelled sales** are left out of every total, on the day they were sold; the dashboard shows only how many.
4. **Layout** (mockup boxes we have no data for): cards Total Sales, Bills, Items Sold, and **Profit for Prem Sir** (after discount and VAT, **at today's cost**: sales don't keep the cost) / **Average Bill** for everyone else; the cards show ↑/↓ against the period before, up to the same point. Sales Overview (line chart; profit line for Prem Sir), Sales by Product Category (donut), Top Selling Products, **Sales by Person** (bars, a bar opens that person; **Sales by Place** for one person or a seller), Recent Sales Transactions, and **Payment Methods in place of the "Grow your business" banner**.

**T24 built (made without asking, easy to change):** the dashboard opens on **This month** (the bill list still opens on Today); periods Today / This week / This month / **This year (fiscal, from Shrawan 1)** / All, also on the bill list; the mockup's Export Report button is the **Bills** button (no export yet); the chart is by hour today, by day for a week or month, by BS month for the year, by BS month (or fiscal year past two years) for all; the donut shows 6 categories + Others; a seller without "See own sales" is sent to their bills; three columns only on screens ≥ 1536px (two below, one on phones); phones get a list of recent sales instead of the table.

**Depends on:** T23. **Size:** M

### T25. Alerts in the bell (added 2026-12-09)
**What:** the top bar's bell (T3, empty so far) shows alerts inside the system. Not a ping for every sale or payment (client, 2026-12-09). Best guess for Phase 1:
- **Low stock** and **out of stock** at a place (the size's "Low stock at", T13).
- **Expiring soon** and **expired** batches that still have stock (T12).
- **A daily sales summary** for the showroom: bills, Rs, items sold.
- Each alert goes to people who may see it (`stock.view`, `expiry.view`, sales permissions); read/unread per person; a click opens the page behind it.
- Phase 2 adds delivery, invoice, money-owed and mismatch alerts (spec Q41) and shop alerts.

- [x] A size going low at the showroom shows one alert (not one per sale), and it clears once stock is back above its level.
- [x] Staff without stock or expiry permission don't see those alerts.

**Developer's answers (2026-12-10):** all four kinds; low, out and expiry alerts **vanish once fixed**, daily summaries stay **30 days**; stock alerts for **every place**; **Prem Sir chooses** when the summary appears (Settings → General → Bell alerts: "Next morning", or a time every half hour from 12:00 pm; after that time today's sales show and later sales are added); the summary goes to Super Admin and "See everyone's sales" (each place's day) and to a seller with "See own sales" (their own day).

**T25 built (2026-12-10):** migration `20261210073123_alerts.sql`: `stock_alerts` (low/out per place and size, kept by triggers on the ledger and on "Low stock at", so "since" is when it went low and going low again is a new alert), `alert_reads` (own rows), `alerts_for(user, moment)` (not for the app) and `my_alerts()`, `mark_alerts_read()`, `company_settings.sales_alert_at`. App: `src/lib/alert-rules.ts` (tested), `alerts.ts`, `alert-actions.ts`, the bell `src/components/shell/notifications.tsx` (the mockup's tangerine number, "9+" past 9; the list copies the top bar's menus because no mockup shows it open; refreshes when opened, when the tab comes back and every 5 minutes; a click opens the page behind it and marks it read; "Mark all read"). The bill list takes `?day=` (the summary's link). Checks: PGlite (434), `e2e/alerts.spec.ts` (laptop and phone, twice).

**Depends on:** T23. **Size:** M

### Checkpoint E2
- [ ] A salesperson logs in, sells at the counter, prints a receipt, and sees the sale on their own dashboard. Prem Sir sees it under that person. Review, then commit.

---

## F. Reports and finish

### T19. Price list table with PDF and Excel download
- [x] Shows image, name, MRP, price and discount. Downloads as PDF and Excel. Has a share link.

**Developer's answers (2026-12-10, one at a time; design in [docs/superpowers/specs/2026-12-10-price-list-design.md](../docs/superpowers/specs/2026-12-10-price-list-design.md), plan in [docs/superpowers/plans/2026-12-10-price-list.md](../docs/superpowers/plans/2026-12-10-price-list.md)):**
1. **For customers and shops:** selling prices only, never cost, stock, supplier or commission (Prem Sir included).
2. **Where:** Reports → Price list. **Reports is now a sub-menu** (Overview, still "Coming soon", and Price list); the phone's Reports tab opens Overview, which links to the price list.
3. **Each row:** picture, product · size, code, MRP, price, discount in Rs and %, quantity deals ("2 for Rs 280"), grouped by category; sizes with no selling price are left out.
4. **PDF through the browser's print window** (A4, "Save as PDF"), so Nepali always draws right; no PDF package.
5. **Excel:** a real `.xlsx` with `write-excel-file` (one row per size, prices as numbers in Rupees, no pictures).
6. **Share = a public link** that always shows today's prices (one link for the whole list), opened without a login. **Only Prem Sir** switches it on or off or makes a new one (the old one dies at once). Downloads follow the filters on screen.

**T19 built 2026-12-10 (the developer clicked through):** migration `20261210102544_price_list.sql` (**pushed** with OK; 57 new PGlite checks, 727 in all): one-row table `price_list_link` (token, `is_on`; no grants, logged Super-Admin-only), readers `price_list_items()` (`pricelist.view`), `public_price_list(token)` and `public_price_company(token)` (anon, live token only), `price_link()` (token hidden from staff while off), `set_price_link(on, new)` (Super Admin). App: `src/lib/price-list-rules.ts` (+ tests), `src/lib/price-list.ts`, `src/lib/price-list-xlsx.ts`, `src/components/price-list/` (shared view + A4 print sheet `#price-list-print`; its pictures load only when printing), pages `/reports` (Overview + card), `/reports/price-list` (cards, search / brand / category in the address, table and phone list, Download PDF / Excel, Share; Prem Sir's Switch on/off and Make a new link, which also switches it on), Excel `/reports/price-list/download` (403 without the permission). **Public:** `/p/price-list/<token>` (no menu, `?lang=ne`, noindex, no-store) and its `/download`; the proxy lets `/p/price-list/` through logged in or not (`isOpenPath`) and rewrites a wrong, off or replaced token to `/p/price-list/not-available`, a **real 404 on dev and production builds** (the page calls `notFound()`; `not-found.tsx` shows the words). `e2e/price-list.spec.ts` (5 laptop + 1 phone; passes on `pnpm dev` and on `pnpm build && pnpm start`); 443 unit tests. **Still to check on Vercel:** a made-up `/p/price-list/…` address answers 404.

**Depends on:** T10. **Size:** M

### T20. Super Admin dashboard: stock value, low stock, expiring soon, profit
- [x] Matches the Dashboard mockup layout. Sales boxes show real showroom sales (from T23); branch and customer boxes say "Coming in Phase 2".
- [x] Profit shows Rs and % on cost, per product and overall, to Super Admin only.

**T20 built 2026-12-11:** developer's answers: Prem Sir sees all of it, staff only the boxes their permissions allow (never cost, profit or stock value); today by default with the period picker; stock value at cost and at selling price; a "Top Products by Profit" box; 5 rows per list; one "Needs Your OK" box. Migration `20261211090000_dashboard.sql` (**pushed** with OK; 17 new PGlite checks, 744 in all): `profit_by_product(from, to, place, limit)`, Super Admin only, worked out as `sales_summary()` (after discount and VAT, today's cost, no-cost lines left out and counted). App: `src/lib/dashboard.ts` (`loadProductProfit`), `pctOnCost()` in `src/lib/profit.ts` (+ tests), `src/app/(app)/dashboard-ui.tsx` (`BoxRow`, `ProfitTable`, `PlacesTable`, `TopTiles`, `StockAlerts`, `ExpiringList`, `WaitingBox`), `/` (`src/app/(app)/page.tsx`) copying `project/Main.dc.html` row by row: cards Total Sales / Total Stock Value / Total Customers ("Coming in Phase 2") / Total Profit (staff: Items in Stock and Bills), each opening its page with the period and place (developer's ask, 2026-12-11); the mockup's three banners hold Top Products by Profit (staff: Payment Methods), Expiring Soon and Needs Your OK. Rows with fewer boxes share the width evenly (`BoxRow`). Left out: the mockup's **Export Report** button (no export exists yet). The T24 chart's last-value label now sits below the point when the point is at the top. `e2e/dashboard.spec.ts` (3 laptop tests); `login` and `staff` specs now look for "Welcome Back, …"; 446 unit tests.

**Depends on:** T11, T13. **Size:** M

### T21. Full Nepali translation and the BS/AD setting
- [x] Every screen reads correctly in नेपाली. Each person can choose BS or AD dates.

**Verify:** `src/lib/{i18n,dates,expiry,display-rules}.test.ts`; `e2e/dates.spec.ts`; the click-through list in `docs/nepali-check.md`.

**Depends on:** all screens. **Size:** M

### T22. Deploy to Vercel, test on a real phone, and hand over to Prem Sir
- [ ] Production is on Vercel with the domain. Env vars are set in Vercel, not in git.
  - **Decided 2026-12-11 (developer):** hand over on **https://showroomsystem.vercel.app** in the **current Vercel account**; pasalpal.com is not bought yet (steps to connect it later are at the end of [docs/guide-for-prem-sir.md](../docs/guide-for-prem-sir.md)).
  - **Found 2026-12-11:** the server code ran in **Washington (iad1)** while Supabase is in **Mumbai**, so every database call crossed the world. `vercel.json` now pins functions to **`bom1`** (Mumbai). Check after the next deploy: `curl -sI https://showroomsystem.vercel.app/api/health | grep x-vercel-id` should show `bom1::bom1::…`.
- [x] **Done 2026-12-12:** the real database was emptied (only Prem Sir's login is left) and the tests moved to a separate test project. The test-only logins `e2e-admin@pasalpal.test` (T4) and `e2e-staff@pasalpal.test` (T5) are removed, or the tests move to a separate test project. Profiles can't be deleted (`on delete restrict`), so either switch them off or delete their `profiles` rows first as the database owner.
  - **Decided 2026-12-11 (developer):** keep them for this week's fixes and e2e runs; **switch both off on handover day** with `pnpm login:off --email … --yes` (new, `scripts/switch-off-login.mts`; dry run without `--yes`). It refuses to switch off the last Super Admin, so **Prem Sir's own login must be made first**. A separate test database can come later.
- [x] A short written guide exists for Prem Sir (spec Q74): [docs/guide-for-prem-sir.md](../docs/guide-for-prem-sir.md), simple English (developer's choice). Nepali copy: [docs/guide-for-prem-sir-ne.md](../docs/guide-for-prem-sir-ne.md) (2026-12-12, after the Nepali check found nothing to fix). Videos come later.

**Depends on:** T21. **Size:** M

### Checkpoint F: Phase 1 done
- [ ] Prem Sir uses it with his real products. Gather feedback before Phase 2.
