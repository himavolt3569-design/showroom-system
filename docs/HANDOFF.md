# Handoff: PasalPal (Showroom System rebuild)

- **Written:** 2026-12-08, after **T9 was built** (products, sizes, units, prices, quantity prices) **plus the developer's first changes** (product photos, themed dropdowns that nothing covers). T1–T8 are committed and pushed (T8 = `115d3f8`). **T9 is approved, committed and pushed** (the commit "feat: products, sizes, quantity prices, product photos and themed dropdowns (T9)", right after `115d3f8`). Both its migrations are pushed to Supabase (with the developer's OK).
- **The build order changed** (client's request, 2026-12-08): after T7, work in the order at the top of [tasks/todo.md](../tasks/todo.md). The showroom counter (T23) and staff sales dashboards (T24) moved up from Phase 3; purchase bills (T15) moved up.
- **For:** the next session, human or AI. Read this first, then:
  1. [tasks/todo.md](../tasks/todo.md), the work to do (T1–T9 are ticked; follow the build order at its top)
  2. [tasks/plan.md](../tasks/plan.md), why it's done that way
  3. [SPEC-draft.md](SPEC-draft.md), the rules
  4. [DESIGN-SYSTEM.md](DESIGN-SYSTEM.md), the look
  5. [AGENTS.md](../AGENTS.md): read `node_modules/next/dist/docs/` before writing Next.js code
- **Working folder:** `/home/praashon/Projects/showroom-system`
- **Earlier handoffs** are in git: discovery at `61f256e`, design and planning at `6b7cd54`, T1–T3 at `1406786`, T4 at `93abd0a`.

---

## 1. The goal

Build, **from scratch**, **PasalPal**: a stock, sales and money system for **Prem Sir**, a manufacturer in Nepal. Every item and every rupee is tracked along this path:

> his factory/warehouse → **agent** → **own showroom** or **external shop (pasal)** → **customer**

- **Who uses it:**
  - **Prem Sir** (Super Admin) sees everything, including company cost and profit. Only he sees those.
  - **Office staff and agents** get only what he switches on for them, through 3 layers: global switch, role template, per person.
  - **Each shop** sees only its own data.
- **Success:** he stops using paper and can see stock, money owed, each shop's profit and his own profit without being there.
- **Hard requirements:** mobile-first, Nepali + English, BS + AD dates, lakh/crore amounts, offline for agents and shops, nothing is ever really deleted, every change is recorded, no public sign-up.
- **Look:** copy the **layout of the client's AURA designs exactly** (`docs/designs/`). Change only the **colours** (PasalPal tokens), the **font** (Poppins) and the **logo**. The approved result is the [PasalPal screen mockups](https://claude.ai/artifact/Koubg8e8NmMQWxavVC8teR).
- **Built in 3 phases:** (1) office and warehouse core, (2) agents and shops, (3) offline shop counter (POS).

## 2. Where things stand

**Done** (T1–T7 committed and pushed to `main`):

- [x] **T1** (`4c5f81a`): the app.
  - Next.js 16.5 at the repo root, with TypeScript, Tailwind 4, ESLint, Vitest and pnpm.
  - PasalPal colours and type scale as the Tailwind theme. Tailwind's own palette is **switched off**, so only brand colours exist.
  - Poppins 400–700 through `next/font`. The English letters are preloaded; the Nepali letters download only when Nepali text appears.
  - Tested helpers: `formatRs` (`Rs 28,50,420`), `formatRsShort` (`Rs 28.5 L`, `Rs 1.2 Cr`), BS ↔ AD, Nepal-time date, fiscal year (`2083/84`), `formatBs`.
  - A token page at `/design`.
- [x] **T2** (`edbd625`): Supabase.
  - **New project `pasalpal`, ref `bawsymtddblwmifetace`, region Mumbai (`ap-south-1`)**. Public sign-up is **off** (checked: a sign-up attempt is refused).
  - Browser, server and secret-key clients; the session refresh in `src/proxy.ts`.
  - `GET /api/health` returns the database time (about 85ms). Its `health_check()` function can only be called with the secret key.
  - The Supabase CLI is a dev tool (`pnpm supabase`). It's **logged in on this computer and linked** to the Mumbai project. The first migration is applied.
- [x] **T3** (`edbd625`): the app shell from the Dashboard mockup.
  - **Laptop:** green side menu (logo, 11 menu items, guide box, help line, user) and top bar (search, online status, bell, language, user).
  - **Tablet:** slim icon rail. **Phone:** ivory top bar, bottom tabs (Home, Products, Stock, Reports, More) and a slide-out green menu.
  - **English/नेपाली switch** for the shell labels (cookie + Server Action).
  - Every menu page opens. Pages not built yet say "Coming soon" or "Coming in Phase 2/3", never made-up numbers.
  - Checked at 1280, 820 and 360px, in both languages, and with the keyboard. All colour pairs pass AA contrast.
- [x] **Checkpoint A:** lint, 43 tests and build pass; it opens on phone and laptop; the health check is green.
- [x] **T4** (`a3d925c`, pushed): login, logout and lockout. The developer clicked through it and asked for one fix (below), then approved the commit.
  - **`/login`** copies the approved brand board's phone login: green, mountains, app icon, "pasal**pal**" wordmark, tagline, orange Login button, version. No sign-up link; "Login with Phone & PIN" is Phase 2. English and Nepali.
  - **Every page needs a login.** `src/lib/supabase/proxy.ts` sends logged-out visitors to `/login?next=<page>` and back there after login (`safeNext()` blocks other sites). The server checks again in `getCurrentUser()` (`src/lib/auth.ts`).
  - **Lockout:** table `login_lockouts` plus 5 functions (migration `20261207122300_auth_lockout.sql`, pushed). Only the secret key can use them; checked: the public key gets 401. 5 wrong tries in a row lock the login, and the 6th try is refused even with the right password. **A Super Admin's lock clears after 15 minutes** (developer's choice); staff locks stay until unlocked. Unknown emails are counted the same way, so the replies don't reveal which emails exist.
  - **Scripts:** `pnpm admin:create --email … --name "…"` (asks for the password twice, hidden) and `pnpm login:unlock --email …`.
  - **The shell shows the real person.** Log out is in the top-right menu (laptop/tablet) and at the bottom of the slide-out menu (phone).
  - **Menus open under their own button** (language, bell, account), after the developer's click-through showed them all opening at one fixed spot. `src/components/shell/popover.ts`; checked on laptop and phone.
  - **Tests:** 48 unit tests (5 new in `src/lib/auth-rules.test.ts`) and `pnpm test:e2e` (Playwright 1.65.2, laptop + phone): redirect, log in → home → log out, and the lockout. All pass on the dev server and on a production build (`E2E_BASE_URL=http://localhost:3200 pnpm test:e2e` after `pnpm build && pnpm start -p 3200`).
  - **Test-only login:** `e2e-admin@pasalpal.test` ("E2E Test Admin", Super Admin), approved by the developer. Its password is only in `.env.local` (`E2E_ADMIN_EMAIL`, `E2E_ADMIN_PASSWORD`). **Delete it before go-live (T22).**

- [x] **T5** (`342471f`, pushed): office staff. The developer approved it ("pretty okay") and asked for the Add Staff form to be centered (done).
  - **Database:** migration `20261207132734_profiles.sql` (pushed with the developer's OK). Table `profiles` (name, email, phone, photo, role, on/off, must-change-password); roles live here now, not in `app_metadata`. `is_super_admin()`, `is_active_user()`, `end_user_sessions(user)` (server only), `login_is_super_admin()` reads profiles. RLS: Super Admin sees/edits all, others only see themselves; only some columns can be edited from the app; a Super Admin can't be switched off; nothing can be deleted. Private bucket `staff-photos` (500 KB, images).
  - **Staff page** `/settings/staff` (Super Admin only; others see "Only Super Admin can open this page"): table on laptop, list cards and an orange ＋ on phone, like the mockup's Product List. **Add** (`/new`) and **edit** (`/[id]`) with photo (made a 320px WebP in the browser). Login card: **Switch off / on** (confirm dialog), **Unlock**, **Reset password**.
  - **Temporary password + QR** (developer's choice): the app makes `word-word-1234`, shows it once with a QR code. The QR is a one-time Supabase login link (no email sent) to `/auth/confirm`, works once within 1 hour, and opens **`/account/password`**, where staff must choose their own password. Every app page sends them there until they do.
  - **Switch off:** profile `is_active=false`, Supabase Auth ban, all sessions deleted. `getCurrentUser()` reads the profile on every request, so an open session ends at the next click (via `/auth/switched-off`, which logs out and shows "This login is switched off"). Login shows the same message.
  - **Tests:** 61 unit tests; `e2e/staff.spec.ts` (3 tests, laptop). All e2e pass. Test-only staff login **`e2e-staff@pasalpal.test`** ("E2E Test Staff") now exists; remove at T22 with the test admin.
  - `scripts/create-super-admin.mts` now also makes the profile (role `super_admin`).

- [x] **T6** (`37d171c`, pushed): permissions. The developer clicked through it ("OK"). The developer asked for "permission based" staff with roles like salesman, agent, manager.
  - **Database:** migration `20261207135401_permissions.sql` (pushed with OK). `permissions` (22 keys; `cost.view`, `profit.view` are Super Admin-only), `feature_switches` (for everyone), `roles` (Manager, Storekeeper, Accountant, Salesman, Agent, plus his own), `role_permissions`, `person_permissions` (null = follow role), `profiles.role_id`. `has_permission(key)`, `my_permissions()`, server-only `has_permission_for(user, key)`. Nothing deleted: switches are rows that get updated. Staff with `staff.view` can read the staff list (RLS).
  - **Order:** login off → no; Super Admin → yes; cost/profit → no; off for everyone → no; person's own switch; role's switch. Same rule in `src/lib/permission-rules.ts` (`resolvePermission`), tested for every combination.
  - **Pages:** `/settings/permissions`: "For everyone" and each role on the left, switches on the right, add/rename role. Staff add/edit has a **Role** picker (required); the edit page has the person's own switches ("From role: X" / "Changed for this person" + "Use role"). Staff list shows the role name; staff with "See the staff list" get it read-only.
  - **Tests:** 71 unit tests; `e2e/permissions.spec.ts` (DB rule + page). All e2e pass (laptop: login 3, staff 3, permissions 2; phone: login 2).
  - **Checked by screenshots** (laptop and phone): Permissions page, staff edit page with switches, centered Add Staff form with the Role picker.

- [x] **T7** (`2136c4c`, pushed): change log and Deleted items. Approved at Checkpoint B.
  - **Database:** migration `20261208050612_audit.sql` (pushed with the developer's OK, after a test run of all 5 migrations on PGlite). `audit_log` (who, when, table, row key, action insert/update/delete/restore, old → new of only the changed fields, `super_admin_only`). One trigger `audit_row('all'|'super_admin', key columns…)` on profiles, roles, role_permissions, person_permissions, feature_switches. **Append-only:** update, delete and truncate are refused for everyone, the secret key included. RLS: Super Admin reads all; staff with `records.view` read the non-private rows.
  - **Who:** `audit_actor()` = `auth.uid()`; for secret-key work, the header `x-pasalpal-actor` (trusted only from the secret key). `createAdminClient(me.id)` sends it. Checked: a password reset shows the admin, choosing a password shows the staff member. Scripts = "System".
  - **Soft delete:** `deleted_at` / `deleted_by` (stamped by `stamp_deleted()`). Roles first: Delete role on the Permissions page (only when nobody has it; DB refuses `role_in_use`), nobody can be given a deleted role (`role_deleted`), role names are unique among live roles only. View `deleted_items` (security invoker).
  - **Page** `/settings/records`: tabs Change log / Deleted items, filter by person (incl. System) and AD dates (Nepal days), latest 200. Rows added together (a new role's switches) show as one line. Restore button (Super Admin).
  - **Tests:** 79 unit tests (8 new in `audit-rules.test.ts`); `e2e/records.spec.ts` (3). Full e2e: 13 pass. The e2e reuses one role, **"E2E Test Role"**, left in Deleted items; remove it at T22 with the test logins.
  - **Checked by screenshots** (laptop and phone): log, Deleted items, Delete role button.

- [x] **T8** (2026-12-08, approved by the developer: "Looks good, commit"; committed and pushed as `115d3f8`): categories, sub-categories and brands.
  - **Database:** migration `20261208052507_catalog.sql` (pushed with the developer's OK, after a PGlite test run of all 6 migrations with 23 rule checks). Tables `categories` (name, `is_main` = big tile, sort), `sub_categories` (one level, under a category), `brands`. Names are tidied (`tidy_name()`: trimmed, single spaces) and unique among live rows **ignoring letter case** (`lower(name)` partial indexes). `pick_or_add_category(name)`, `pick_or_add_sub_category(category, name)`, `pick_or_add_brand(name)` return `{id, name, added}`: the live row with that name, or a new one (safe if two people add the same name at once). The first 10 categories become tiles by themselves. T7 pattern on all 3 (soft delete, `audit_row('all','id')`, `deleted_items` view). A category with live sub-categories can't be deleted (`category_in_use`); a sub-category can't be live under a deleted category (`category_deleted`). RLS: read with `products.view` or `products.edit`; add/rename/delete with `products.edit`.
  - **Type-or-pick box** `src/components/type-or-pick.tsx` (ARIA combobox): type to filter; a name that exists in any letter case is picked, never copied; otherwise the last choice is "Add “…”". ↓/↑, Enter, Escape. Enter picks the highlighted choice (the first match), so to add "Rice" when "Rice Bran" exists, arrow down to "Add". Optional `name` prop sends the picked id with a form (for T9's product form). Rules in `src/lib/catalog-rules.ts` (+ 10 tests).
  - **Pages:** `/inventory/categories` copies the Product Categories mockup: title, **Brands** button, orange **Add Category** (round ＋ on a phone) that opens the type-or-pick box; up to 10 big tiles (photo area is a green placeholder until photo upload in T10); "All Categories" searchable list (instead of the mockup's checkbox filters, for 100+ categories) beside the Product List (empty until T9/T10); 4 coloured number cards (Total Products, Total Categories real; Stock Value and Low Stock say "Comes with Stock"). `/inventory/categories/[id]`: rename, "Show as a big tile" switch, sub-categories (type-or-pick, rename, delete), Delete category. `/inventory/categories/brands`: one find-or-add box and the list with rename/delete. View-only staff see everything read-only.
  - **Menu items now hide** for people who can't use them: Products and Categories need `products.view` or `products.edit` (`permissions` on the link in `nav.ts`, `Gate` in `src/components/shell/gate.tsx`). Only gated links wait for the permissions; the rest of the menu shows at once. The phone's bottom tabs are a flex row now, so a hidden tab leaves no gap.
  - **Records:** the 3 tables can be restored from Deleted items (restoring a sub-category whose category is deleted says so). Log lines name the category/brand.
  - **Product counts are 0** everywhere until T9 adds products (`productCount` in `src/lib/catalog.ts`; T9 must count them and also refuse deleting a category, sub-category or brand that has products).
  - **Tests:** 93 unit tests; `e2e/catalog.spec.ts` (3: brand add/pick ignoring case; Add Category opens existing/adds new, sub-categories, delete rules, Deleted items; Storekeeper is read-only and loses the menu item when "See products" is off). Full e2e: 16 pass. Test rows are named "E2E …" and end in Deleted items; remove them at T22 with the test logins.
  - **Checked by screenshots** at 1440, 820 and 390px (laptop, tablet, phone).
  - Live categories **"Noodles"** and **"toilet cleaner"** were made by the developer while trying it. Left alone ("toilet cleaner" got a robot-vacuum photo under the first, looser photo rule; change it in its Photo card).
  - **Developer's changes after the first look (2026-12-08):**
    - **Category photos.** The developer chose **real free photos from online** (over Fluent 3D emoji or animated emoji). Migration `20261208060552_category_photos.sql` (pushed with OK): `categories.photo_path`, `categories.photo_credit` (title, creator, licence, source, link), public bucket `category-photos` (1 MB, images; only the server uploads, as the person, so the log names them).
    - **Source: Openverse** (`api.openverse.org`, no key, 1,000 searches/day), **CC0 and public domain only**, so no payment or credit is needed. Measured: searches take 8–16 s and about 4 in 10 answer 504. So: StockSnap and all sources are searched at once, each call has a 20 s limit, a failed search is tried once more, good answers are remembered for a day (per server instance), and the chosen photo's 600px copy (~20 KB) is **copied into our bucket**, so nothing depends on Openverse afterwards.
    - **Automatic photo:** adding a category starts a search after the page has answered (`after()`; about 10–30 s). `src/lib/photo-rules.ts` turns the name into search words (drops "category", "items"…; ~45 Nepali/romanised shop words such as chamal → rice, kirana → grocery, चाउचाउ → instant noodles), then picks a photo **only if it is from StockSnap and its title says every word** ("Basket Groceries" for grocery). Otherwise no photo: tags are loose ("Robot Vacuum" is tagged cleaner) and other public-domain sources are often old scanned adverts. Tested with 8 names: 6 got good photos; Stationery and Toilet Cleaner got none, which is the intended result.
    - **Photo card** on each category page: the photo with its credit and link, **Find photos online** (searches at once with the name's words; 18 results, best first; tap one to use it), **Upload from device** (made ≤800px WebP in the browser), **Remove photo** (old files stay in storage). Categories page: tiles and list rows show photos; editors see "N categories have no photo yet. [Find photos]" (up to 10 at a time, in the background).
    - **Number cards moved to the top** and became filters: **Total Categories** → every category as a photo tile with a search box (`?show=all`); **Total Products** → the product list (`?show=products`); tap again to go back. The active card has a ring and a tick. Stock Value and Low Stock stay plain until Stock (T13), then become filters too. On small phones the cards hide their icons so the labels fit.
    - **Tests:** 102 unit tests (photo rules: 9); `e2e/catalog.spec.ts` now also uploads a photo from the device and checks the card filters (4 tests). The online search is checked by hand only (it depends on Openverse). Full e2e: 17 pass.

- [x] **T9** (2026-12-08, approved by the developer: "we are pretty much good to go"; committed and pushed): products and their sizes.
  - **Database:** migration `20261208063746_products.sql` (pushed with the developer's OK, after a PGlite run of all 8 migrations with 30 rule checks). `products` (code **P0001…** from a sequence, name, category, optional sub-category and brand, description, `commission_pct` = default agent commission, % of MRP). `product_variants` = sizes (code **P0001-1…**, size label or null for "one size", unit, pack size, `mrp_paisa`, `price_paisa`, `qty_prices` jsonb, maker's `barcode`, sort). Money in whole paisa. Rules in the database: price ≤ MRP; price needs MRP; set prices: 2–1000 pieces, ≤ MRP × qty, no repeated qty, max 10; dozen = 12; size names unique per product, barcodes unique among live sizes (letter case ignored for sizes); sub-category must belong to the category; nothing points at a deleted category/brand. **`save_product(p jsonb)`** saves a product and all its sizes in one go as the caller; sizes left off the form are soft-deleted.
  - **Prices need "Change prices" (`prices.edit`)**, checked in the database (`may_set_prices()`; the secret key may too). Without it, a person with "Add and edit products" can add products and sizes; prices stay empty and the price fields are locked with a note. By default only Super Admin has it (client question 13's default).
  - **Delete rules grew:** a category, sub-category or brand with live products can't be deleted (`category_in_use`, `sub_category_in_use`, `brand_in_use`). Products and sizes are in Deleted items; restoring a size of a deleted product, or a product whose category is deleted, is refused ("What it belongs to is deleted…").
  - **Price by quantity:** `bestPrice(qty, unitPrice, sets, mrp)` in `src/lib/product-rules.ts` (dynamic programming, so 6 with sets of 4 and 3 gives 3 + 3, not 4 + 1 + 1; ties prefer bigger sets; capped at MRP × qty). The form shows "Rs 140 each" per set and a live example ("5 pieces cost Rs 680 (3 + 2)"). A set dearer than buying singly is refused. Still waiting on client question 11.
  - **Pages:** `/inventory/products` (list with search by name, code or brand; mockup columns; stock says "—" until T13; status "Priced" / "No price yet"), `/inventory/products/new` and `/inventory/products/[id]`: two cards like the Add Staff form: **Product details** (name, category / sub-category / brand as type-or-pick boxes that can add new ones, code shown after saving, description, commission %) and **Sizes and prices** (a card per size: size, sold by, pieces inside for packet/box/carton/dozen, MRP, selling price with "% off MRP", maker's barcode, price by quantity; Add another size / Remove). Delete product at the bottom. See-only staff get a read-only view. The Categories page's Product List and Total Products card are real now; categories, sub-categories and brands show real product counts.
  - **Type-or-pick box:** new `onClear` (emptying an optional box clears it) and `disabled`; in a form, text that wasn't chosen goes back to the picked name when you leave the box.
  - **Change log:** products and sizes are named in log lines ("P0001 · Harpic", "Harpic › 500ml"); MRP and prices show as Rs, set prices as "2 for Rs 280".
  - **Tests:** 124 unit tests (22 new: `product-rules.test.ts`, `validation/product.test.ts`); `e2e/products.spec.ts` (3: add Harpic with 2 sizes and set prices, price above MRP refused; remove a size, add one and save twice (only one copy), category shows the count, delete → Deleted items; see-only staff read-only, edit-without-prices gets locked fields and prices stay). Full e2e: 20 pass.
  - **Checked by screenshots** at 1440px and phone width (the form, size card, quantity rows).
  - **Code gaps:** a save that fails in the database still uses up a product number (P0001, then P0003). The form checks first, so this is rare. Harmless; say so if Prem Sir asks.
  - **Developer's changes after the first look (2026-12-08): "Add the product image (online/web search + own product through device). Also fix the dropdown" → "All, match the style and theme, make sure nothing is overlapping dropdown".**
    - **Product photos.** Migration `20261208071209_product_photos.sql` (pushed with OK): `products.photo_path`, `products.photo_credit`, public bucket `product-photos` (1 MB, images; only the server uploads, as the person). Same machinery as category photos: **Find photos online** (Openverse, CC0/public domain only, starts from the product name) or **Upload from device** (made ≤800px WebP in the browser), **Remove photo** (old file kept). On the **Add** form the chosen photo is shown at once and saved right after the product ("The photo is saved together with the product."); if that photo step fails the product is still added and the page says so. On the **edit** page every choice saves at once. Photos show in the Product List (Products and Categories pages) and on the read-only view. No automatic photo for products (branded items rarely have free photos; a wrong one is worse than none).
    - **Shared code:** `src/components/photo-picker.tsx` (`PhotoPicker`, `shrinkPhoto`) is the photo card for both; the category `PhotoCard` is now a thin wrapper. Actions moved to `src/app/(app)/inventory/photo-actions.ts` and take an owner (`"categories"` / `"products"`): `searchOnlinePhotos`, `chooseOnlinePhoto`, `uploadPhoto`, `removePhoto`, `fillMissingPhotos`. `savePhoto`, `saveOnlinePhoto` and `photoUrl` in `photo-search.ts` take the owner too.
    - **Dropdowns.** New `src/components/select.tsx` (`Select`): PasalPal-styled dropdown (white box, chevron, green-tint highlight, tick on the chosen one; keyboard ↓/↑, Home/End, Enter/Space, Escape, type a letter to jump; `name` sends it with a form). It replaced all 3 grey browser dropdowns: product **Sold by**, staff **Role**, Records **Person** filter. Every dropdown list (these and the type-or-pick boxes) now opens in the browser's **top layer** (`popover="manual"`, placed by `src/components/floating.ts` `openBeside()`), so the bottom tabs, the round ＋, the top bar and pop-ups can't cover it; it opens below its box, or **above it when there's more room there**, and follows on scroll. Checked on phone: near the bottom, the Sold by list flips up over the form.
    - **Size from sub-categories** (developer, 2026-12-08: Prem Sir may add sizes such as 100 ml, 1 liter, 500 ml, 50 ml as sub-categories). Under each **Size** box, once a category is chosen: a small **"Pick from ‹category› sub-categories (N)"** button opens that category's sub-categories as chips, **smallest first** (`compareSizes` in `product-rules.ts`: 50 ml, 100 ml, 500 ml, 1 liter; grams before kilos; anything else A–Z). Tapping one fills the size **and sets Sold by from its name** (developer's fix: `unitFromSize` in `product-rules.ts`: "500 ml" → ml, "1 liter"/"1L" → Litre, "2kg" → Kg, "250 g" → Gram, "Carton of 24" → Carton with 24 inside, "Dozen" → 12; a name that says nothing leaves Sold by as it was); one already used by another size is greyed out. Typing the size by hand and choosing **Sold by** still work as before. The size is saved as text (a copy of the name), not linked to the sub-category, and picking it doesn't set the product's own sub-category. With no sub-categories, a tip says they can be added there. The product e2e adds "1L" as a sub-category and picks it as the second size.
    - **Tests:** the product e2e now uploads a photo on the Add form (preview, then saved as .webp, shown in the list), removes it on the edit page, and checks the Sold by list is in the top layer. Staff and permissions e2e use the new Role dropdown. Full e2e: 20 pass. The online photo search was checked by hand ("Rice": results in ~10 s, picking one works).

**Vercel:** https://showroomsystem.vercel.app/ works (checked 2026-12-08: login page opens, `/api/health` reaches the database). Still open: which Vercel account is the final home, and whether **pasalpal.com** is bought (T22).

**Not done:**
- [ ] **Prem Sir's real login:** the developer runs `pnpm admin:create --email <his email> --name "Prem Sir"` and picks the password. An AI must not handle his password.
- [ ] Prem Sir's answers to [client-questions-2026-12-08.md](client-questions-2026-12-08.md) (counter, staff dashboard, purchase entry, barcodes, Harpic quantity prices). Use the "if unsure" answers until then.

**Answered by the developer (2026-12-07):**
- **Menu layout:** keep it as it is. Later (the last phase), Super Admin should be able to change the menu himself. Recorded in SPEC section 7, Phase 3.
- **Office phone:** 9849905408. The "Need Help?" line shows it and calls it (`OFFICE_PHONE` in `side-menu.tsx`).

**Still waiting on the developer:**
1. **Nepali labels:** I wrote [src/messages/ne.json](../src/messages/ne.json) myself, now including the login words. A native speaker should check it (e.g. मौज्दात for Inventory, हिसाब for Accounting).
2. **Logo files:** SVG, reversed (for green) and black-only versions. The current logo is cut from a PNG and is a bit soft.

**Still open from before:**
- **C1b** (Phase 2 only): does an agent keep his commission from the cash he collects? Default: yes.
- **Nepali digits:** in Nepali mode, Nepali digits (१२३) or English (123)? Default: English (the code uses English).
- **Other Supabase projects** in the same organisation: `HimaVolt-project` (Singapore, active) and `quivo_test` (Tokyo, paused). Is one of them the old system's? **Ask before touching either.** Also confirm this organisation is Prem Sir's paid one.
- **The mockups canvas is shared publicly** (anyone with the link), not private as the last handoff said. It holds photos cut from the client's AURA images. Only the developer can change its sharing.

**Environment:**
- **Tools:** Node 26.14, pnpm 12.25.1. Not installed: Vercel CLI (so an AI can't read the Vercel project or its logs without `/mcp` sign-in to the Vercel server, or `npm i -g vercel`). `vips` and `ffmpeg` are there (set `VIPS_WARNING=0` to quiet vips).
- **Packages:** qrcode 1.5.4 (T5, for the login QR), Next 16.5.0, React 19.3.1, Tailwind 4.3.5, @supabase/ssr 0.12.7, @supabase/supabase-js 2.120.0, Supabase CLI 3.5.0, Vitest 5.1.2, lucide-react 1.88.0, nepali-date-converter 3.4.2, @playwright/test 1.65.2 (its Chromium 1255 was already on this computer).
- **`.env.local`** holds 5 variables: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, and the test login's `E2E_ADMIN_EMAIL` and `E2E_ADMIN_PASSWORD`. It has **Windows line endings**. Next.js copes; for shell scripts, strip them first: `eval "$(tr -d '\r' < .env.local)"`.
- **Dev server:** `pnpm dev`, or the `pasalpal-dev` entry in `.claude/launch.json` for the app's browser pane.
- **Commands:** `pnpm lint`, `pnpm test`, `pnpm build`, `pnpm test:e2e` (Playwright; uses the test logins; Supabase allows about 30 logins per 5 minutes, and one full run uses about 12), `pnpm admin:create`, `pnpm login:unlock`. One file on the laptop only: `pnpm exec playwright test e2e/staff.spec.ts --project=laptop`.
- **Database changes:**
  1. `pnpm supabase migration new <name>`, then write the SQL.
  2. `pnpm supabase db push --remote --dry-run`, to see what will run.
  3. `pnpm supabase db push --remote --yes`.
- **MCP servers:** the GitHub one fails (bad auth header) and the Vercel one needs `/mcp` sign-in. Neither has blocked anything.

## 3. Files involved

**Docs and plans:**

| File | What it is |
|---|---|
| [docs/HANDOFF.md](HANDOFF.md) | This file |
| [tasks/todo.md](../tasks/todo.md) | Phase 1 tasks T1–T22 with checks. T5 and T6 are ticked, with the developer's decisions. |
| [tasks/plan.md](../tasks/plan.md) | Phase 1 architecture decisions and risks |
| [docs/SPEC-draft.md](SPEC-draft.md) | The spec, v1.1 |
| [docs/DESIGN-SYSTEM.md](DESIGN-SYSTEM.md) | Tokens, type and components. Section 6 now records that Poppins has no equal-width digits. |
| [docs/designs/](designs/) | The AURA images, the logo sheet (transparent PNG) and `REVIEW.md` |
| [docs/client-answers-*.md](client-answers-2026-12-07.md) | The client's answers, including C1 and C2 |
| [docs/client-questions-2026-12-08.md](client-questions-2026-12-08.md) | 13 questions for Prem Sir about his 2026-12-08 requests, each with an "if unsure" default |
| [AGENTS.md](../AGENTS.md) | Written by Next.js: read its bundled docs before coding |

**The app:**

| File | What it does |
|---|---|
| `src/app/globals.css` | All design tokens (colours, type scale, corners, shadows). Nepali text gets +4px line height through `:lang(ne)`. |
| `src/app/layout.tsx` | Root layout: Poppins, title, theme colour |
| `src/app/design/page.tsx` | The token page (outside the shell) |
| `src/app/(app)/layout.tsx` | Wraps every app page in the shell, inside `<Suspense>` |
| `src/app/(app)/page.tsx` | Dashboard placeholder (real boxes in T20) |
| `src/app/(app)/[...slug]/page.tsx` | "Coming soon" page for every menu address not built yet. A real page file takes over its address. |
| `src/app/api/health/route.ts` | The health check |
| `src/app/icon.png`, `apple-icon.png`, `favicon.ico`, `public/brand/*.webp` | App icon and house mark, cut from the logo sheet |
| `src/components/shell/nav.ts` | **The menu data:** items, order, icons, phase, bottom tabs, and `activeHref()` (+ test) |
| `src/components/shell/side-menu.tsx` | Green menu: laptop, tablet rail and phone drawer in one |
| `src/components/shell/top-bar.tsx` | Laptop top bar: search (Ctrl+K), online status, bell |
| `src/components/shell/phone-nav.tsx` | Phone top bar, bottom tabs, slide-out menu (`<dialog>`) |
| `src/components/shell/language-switch.tsx` | The English/नेपाली switch |
| `src/components/shell/popover.ts` | `openUnderButton`: opens the language, bell and account menus under their own button |
| `src/components/shell/app-shell.tsx` | Puts the shell together. Passes the logged-in person down as a promise (never awaited here; see section 5). |
| `src/app/login/page.tsx`, `login-form.tsx`, `actions.ts` | The login screen, its form, and the login Server Action with the lockout |
| `src/lib/auth.ts` | `getCurrentUser()` (login + profile check, once per request; sends switched-off people out and first-login people to choose a password), `getUserForPasswordChange()`, `requireSuperAdmin()` |
| `src/lib/auth-rules.ts` (+ test) | Paths (`/login`, `/account/password`, `/auth/*`), `safeNext`, `userFromProfile` (role and on/off come from `profiles`) |
| `src/lib/auth-actions.ts` | `logout()` (this device only) |
| `scripts/create-super-admin.mts`, `scripts/unlock-login.mts` | Make a Super Admin login; unlock a login |
| `e2e/login.spec.ts`, `playwright.config.ts` | The Playwright tests (`pnpm test:e2e`) |
| `src/components/shell/user.tsx` | User type and letter avatar |
| `src/app/(app)/settings/staff/*` | T5 Staff page: list, `new/`, `[id]/`, `actions.ts`, `staff-form.tsx`, `login-card.tsx`, `handover-card.tsx`, `staff-ui.tsx` |
| `src/app/account/password/*` | Choose your own password (first login, after a reset) |
| `src/app/auth/confirm/route.ts`, `src/app/auth/switched-off/route.ts` | QR login link; log out a switched-off login |
| `src/lib/staff.ts` | Reading staff (with lock state and photo links), the QR handover, photo upload |
| `src/lib/temp-password.ts` (+ test), `src/lib/validation/staff.ts` (+ test) | Temporary passwords; staff form checks |
| `e2e/staff.spec.ts` | T5 Playwright tests |
| `src/lib/permission-rules.ts` (+ test), `src/lib/permissions.ts` | T6: the permission list and the 3-layer rule; `can(key)`, loading roles and switches |
| `src/app/(app)/settings/permissions/*` | T6 Permissions page, its actions and role forms |
| `src/components/switch-list.tsx`, `permission-groups.ts` | On/off switch rows (optimistic), grouped permission rows |
| `e2e/permissions.spec.ts` | T6 Playwright tests |
| `src/lib/audit-rules.ts` (+ test), `src/lib/audit.ts` | T7: which fields a log line shows, grouping, Nepal-day ranges; reading the log, names and deleted items |
| `src/app/(app)/settings/records/*` | T7 Records page (log + Deleted items), restore action and button |
| `e2e/records.spec.ts` | T7 Playwright tests |
| `supabase/migrations/20261208052507_catalog.sql` | T8: categories, sub-categories, brands, pick-or-add functions |
| `src/lib/catalog-rules.ts` (+ test), `src/lib/catalog.ts` | T8: name rules (tidy, compare, match) and reading categories/brands |
| `src/components/type-or-pick.tsx` | T8: the reusable type-or-pick box (list in the top layer since T9) |
| `src/components/select.tsx`, `src/components/floating.ts` | T9: the themed dropdown; placing dropdown lists in the top layer (below or above their box) |
| `src/components/photo-picker.tsx` | T9: the photo card for categories and products (online search, upload, remove) |
| `supabase/migrations/20261208071209_product_photos.sql` | T9: product photo columns and the `product-photos` bucket |
| `src/app/(app)/inventory/categories/*` | T8: Categories page, `[id]/` (one category), `brands/`, `actions.ts`, `catalog-ui.tsx` |
| `src/components/shell/gate.tsx` | T8: hides a menu link without its permission |
| `supabase/migrations/20261208060552_category_photos.sql` | T8: category photo columns and the `category-photos` bucket |
| `src/lib/photo-rules.ts` (+ test), `src/lib/photo-search.ts` | T8: search words and ranking for photos; Openverse search, saving a photo |
| `src/app/(app)/inventory/photo-actions.ts`, `categories/[id]/photo-card.tsx` | Photo search/choose/upload/remove for categories and products (moved up from `categories/` in T9), and the category Photo card |
| `e2e/catalog.spec.ts` | T8 Playwright tests |
| `supabase/migrations/20261208063746_products.sql` | T9: products, sizes, `save_product()`, price permission, delete rules |
| `src/lib/product-rules.ts` (+ test) | T9: units, `bestPrice`, `rsToPaisa` / `paisaToText`, `discountPct` |
| `src/lib/validation/product.ts` (+ test) | T9: product form checks → `save_product` payload; `emptySize()` |
| `src/lib/products.ts` | T9: reading products, `productCounts()`, `listed()` for the Product List |
| `src/app/(app)/inventory/products/*` | T9: list `page.tsx`, `new/`, `[id]/` (+ `delete-product.tsx`), `actions.ts`, `product-form.tsx`, `product-table.tsx`, `product-ui.tsx` |
| `e2e/products.spec.ts` | T9 Playwright tests |
| `src/components/coming-soon.tsx` | Page header, loading skeleton, "Coming soon" card |
| `src/lib/format.ts` (+ test) | Rs with lakh/crore |
| `src/lib/nepali-date.ts` (+ test) | BS ↔ AD, Nepal date, fiscal year |
| `src/lib/i18n.ts` (+ test), `i18n-server.ts`, `i18n-actions.ts` | Languages, reading the choice, saving it |
| `src/messages/en.json`, `ne.json` | The labels: shell, login, password, staff, permissions (full translation in T21). `fill()` in `i18n.ts` fills `{name}` blanks. |
| `src/lib/supabase/{client,server,admin,proxy,env}.ts` | Supabase connections and the session refresh |
| `src/proxy.ts` | Next.js 16's middleware: refreshes the login session |
| `src/types/sbmdkl-nepali-date-converter.d.ts` | Types for the test-only second date converter |
| `supabase/config.jsonc`, `supabase/migrations/` | CLI config (sign-up off locally too) and migrations: health check, auth lockout (T4), profiles (T5), permissions (T6), audit (T7). All 5 are pushed. |
| `.env.example` | The variable names, no values |

**Outside the repo:**
- **The approved mockups:** [PasalPal screen mockups](https://claude.ai/artifact/Koubg8e8NmMQWxavVC8teR). `project/Main.dc.html` is the Dashboard and `project/ProductCategories.dc.html` shows the opened Inventory menu. Read them with the artifact tools.
- **AI memory notes** in `~/.claude/projects/-home-praashon-Projects-showroom-system/memory/`: business model, rebuild plan, client relay workflow, GitHub push account, follow-client-designs.
- **GitHub:** `himavolt3569-design/showroom-system`, branches `main` and `legacy-v0`.
- **Supabase dashboard:** project `pasalpal` in Mumbai.

## 4. What changed

**This session (T9), 2026-12-08:**
- Read the handoff and docs, then built T9 (above). One question to the developer: OK to push the products migration (yes).
- **Design decisions (mine, easy to change at the click-through):**
  - There's no product form in the mockups, so the form copies the **Add Staff form** (centered white cards, labels above fields, one green Save).
  - **Discount is not stored:** each size stores MRP and selling price; the discount is shown as "% off MRP". One less number to keep in step.
  - **Commission %** sits on the product (spec: default % per product). Per-agent % is Phase 2.
  - **Prices need "Change prices"**, which no role has by default, so only Prem Sir sets prices unless he switches it on.
  - The Products page is a plain list for now; T10 makes it the mockup's photo grid with filters.
  - Removing a size on the form deletes it (to Deleted items) when saved. Stock (T13) will have to refuse removing a size that has stock.

**Earlier this day (T8), 2026-12-08:**
- Read the handoff and docs, then built T8 (above). One question to the developer: OK to push the catalog migration (yes).
- **Design decisions (mine, easy to change at the click-through):**
  - Brands have their own page, reached from a **Brands** button on the Categories page (the mockup has no place for brands, and the menu stays as it is).
  - Add Category is a type-or-pick box, so typing an existing name opens it instead of making a copy.
  - The mockup's "Category Filters" checkboxes became a searchable "All Categories" list; filters return with the product list (T10).
  - Category photos wait for T10's photo upload.
  - Sub-categories are one level deep (spec: Category → Sub-category → Product).
- **Developer's changes after a first look:** photos for categories ("animated but clean… copyright-free… upload from the device too"), and the number cards at the top as clickable filters. Asked which photos: offered Fluent 3D emoji (recommended), real photos, or animated emoji; **the developer chose real photos.** Then asked OK to push the photo migration (yes).

**Earlier this day (T6 commit, new order, T7), 2026-12-08:**
- **Client feedback** (relayed by the developer): (1) each staff member's sales dashboard (day, week, month); (2) next he wants sales, purchase / item entry, categories, POS and barcodes; (3) Harpic bought as 1, 2 or 3 pieces at different prices. **Developer approved a new order:** T7 → T8–T13 → T15 → T16–T17 → **T23 showroom counter (internet only)** → **T24 staff sales dashboard** → T14, T18–T22. Quantity prices are in T9 (default: set prices, cheapest mix for the customer, in paisa). Plan, todo and spec updated (not yet committed).
- **T6 committed and pushed** (`37d171c`) after the developer's OK. Vercel site confirmed working.
- **T7 built** (above). Migration pushed with the developer's OK.

**Earlier (T5 and T6), 2026-12-07 to 08:**
- **Read the handoff, then built T5 (office staff).** Asked the developer 2 things: OK to push the profiles migration (yes), and how first passwords work. Answer: an easy temporary password shown once, staff choose their own at first login, **and staff can log in by scanning a QR code** right away.
- **Database:** `20261207132734_profiles.sql` and `20261207135401_permissions.sql`, each pushed after a dry run and the developer's OK.
- **T5 code:** staff list / add / edit pages, temporary password + QR handover, switch off/on, unlock, reset password, choose-your-password page, `/auth/confirm` (QR) and `/auth/switched-off`, profile check in `getCurrentUser()`, login shows "switched off", Super Admin script makes a profile. Added `qrcode`.
- **Developer's click-through of T5:** "pretty okay", but (1) the Add Staff form sat on the left: now centered (`mx-auto`), and (2) staff must be **permission based**, with roles like salesman, agent, manager. That is T6, started straight away.
- **T6 decisions (developer):** starting roles Manager, Storekeeper, Accountant, **Salesman**, Agent; Super Admin adds and renames roles himself.
- **T6 code:** permission rule (TS + SQL), Permissions page, role picker on staff forms, a person's own switches, read-only staff list for `staff.view`.
- **Commits:** `342471f` (T5 + centering), pushed as `himavolt3569-design`. T6 was committed later, after the click-through (`37d171c`).
- **Design decisions:**
  - The QR holds a **one-time login link** (Supabase `generateLink` magic link, no email sent), never the password. If the link can't be made, the password still works and the QR is left out.
  - **Every request reads the profile**, so switching off works at the next click even though login tokens last an hour. Plus a Supabase ban and deleted sessions as extra locks.
  - **Changes run as the logged-in Super Admin** (his own Supabase client, RLS-checked) wherever possible, so T7's log can name him. Only login work (create user, email, password, ban) uses the secret key.
  - **Order of the 3 layers:** off for everyone beats everything; a person's own switch beats their role. (The old todo text said "role beats person"; that contradicted "Manager A ≠ Manager B" and was fixed.)
  - Matching a person's switch to their role stores nothing of their own, so later role changes still reach them.
  - **Nothing is deleted** in the permission tables: switches are rows that get updated; profiles can't be deleted (`on delete restrict`).

**Earlier sessions (T1–T3):**
- **BS dates:** our own small converter. It reads the month table from `nepali-date-converter` (MIT, kept up to date) and never uses local time. A test compares **every day from BS 2000 to 2090** with a second library.
- **Money in code is rupees** for display. Storing as whole paisa starts with the first money table (T9).
- **Menu tokens from the mockup:** `on-green-muted` (#E3EFEA), `text-nav` (15px), `radius-nav` (10px). **Icons:** `lucide-react`, stroke 1.9.
- **Language:** a `lang` cookie for now; it moves to each person's profile in T21.
- **"All Systems Online"** is real (shows "Offline"). **The bell** shows no number yet. **Search** does nothing until T10.
- **Page addresses:** Staff, Permissions and Records under `/settings/…`; Stock under `/inventory/stock`.
- **Supabase project moved to Mumbai** (80ms from Nepal, vs 210ms from Sydney).

## 5. What failed and why

| What failed | Why, and what we do now |
|---|---|
| **`curl` said the Supabase URL was malformed** | `.env.local` has Windows line endings. Strip `\r` in shell scripts (see section 2). Next.js is fine. |
| **First Supabase project was in Sydney** | Picked by mistake. Recreated in Mumbai. When creating projects, check the region in `pnpm supabase projects list`. |
| **Public sign-up was on, twice** | Every new Supabase project starts with sign-up on. Check with `GET <url>/auth/v1/settings` → `disable_signup: true`. |
| **Plan said `supabase/config.toml`** | Supabase CLI 3 writes `config.jsonc`. todo.md now says so. |
| **Vitest warned about `vite-tsconfig-paths`** | Vite resolves `@/` paths itself now: `resolve.tsconfigPaths: true`. The plugin was removed. |
| **Build couldn't find types for `@sbmdkl/nepali-date-converter`** | Its `package.json` hides them. A two-line declaration is in `src/types/`. |
| **`tabular-nums` did nothing** | Poppins has no equal-width digits. Right-align numbers instead. Recorded in DESIGN-SYSTEM.md section 6. |
| **The active menu pill had pale text** | Two Tailwind text colours on one element; the wrong one won. **Rule:** active and inactive classes must never both be applied (see `state()` in side-menu.tsx). |
| **Menu tagline wrapped** | The menu's scrollbar took 15px. The scrollbar is hidden; the menu still scrolls. |
| **Next.js error: "URL data outside of `<Suspense>`"** | Cache Components and instant navigation are on in Next 16.5. **Rule:** any page that reads `params`, `searchParams`, `cookies()` or uncached data must do it in a child component inside its own `<Suspense fallback={<PageSkeleton />}>`. See `[...slug]/page.tsx`. |
| **Focus ring invisible in the green menu** | The ring was green on green. Inside the menu it's white now. |
| **Browsers' `/favicon.ico` requests fell into the catch-all page** | The default favicon had been deleted. A 32px one from the app icon is back. |
| **Unknown addresses return status 200, not 404** | The catch-all page decides "not found" while streaming, after the status is sent. It still shows the not-found page. Harmless behind a login; revisit if it matters. |
| **T2 and T3 went in one commit** | Splitting `package.json` and the lockfile between them wasn't clean. Next time, commit each task before starting the next. |
| **T4: "Next.js encountered the unstable value `Date.now()`"** | The Supabase client reads the clock (token expiry) as soon as it's created. **Rule:** `await io()` (from `next/cache`) before creating it in server code that renders. Done in `getCurrentUser()`. |
| **T4: "Could not validate `instant`…" warnings on every page** | Two causes. (1) Real: the shell awaited the logged-in person above `{children}`, so the page waited too. **Rule:** never await the user in a layout; pass the promise down and `use()` it inside its own `<Suspense>` (see `app-shell.tsx`, `top-bar.tsx`, `side-menu.tsx`). (2) False alarms: the long-running `next dev` on port 3000 kept stale compiled code and kept warning even for a bare page. **Rule:** before chasing an "instant" warning, check it on a freshly started dev server. |
| **T4: only one `next dev` per folder** | Next 16.5 refuses a second dev server in the same folder. Another session's server on port 3000 blocked `preview_start`. To compare versions, use a `git worktree` on another port. |
| **T4: empty `E2E_ADMIN_*=` lines appeared in `.env.local`** | Something outside this session appended them at 18:15; empty values hid the real ones and the tests failed. They were removed. If the tests say the variables are missing, check for duplicates. |
| **T4: auto-mode blocked `supabase db push`** | It needs the developer's explicit OK in chat. Ask with the dry-run result, then push. |
| **T4: Playwright `getByRole("alert")` found two elements** | Next.js has its own hidden `role="alert"` route announcer. Look inside `main`. |
| **T4: Node warned the scripts' module type was unknown** | Scripts are `.mts`, so Node runs them as ES modules with no warning. |
| **T4: the menus opened in the wrong place** (developer's click-through) | They were `position: fixed` at one spot (top-16 right-4), which happened to sit under the account button. Popovers live in the browser's top layer, so they can't be placed relative to a parent with CSS. **Rule:** give every popover menu `onToggle={openUnderButton}`. |
| **T6: "Could not embed because more than one relationship was found for 'profiles' and 'roles'"** | `roles.created_by` also points at `profiles`. Name the link: `roles!profiles_role_id_fkey(name)`. |
| **T6: upsert would fail on column grants** | PostgREST's upsert updates every column it sends, including key columns without UPDATE rights. Every role gets a row per permission when made, so role switches are plain updates; person switches update, then insert if there was no row. |
| **T6: a staff e2e test failed on its second run** | It looked for "Add photo", but the test staff already had a photo ("Change photo"). Tests that reuse the fixed test logins must work on any run. |
| **T5: reading `.env.local` values was blocked by auto mode** | Correct: an AI shouldn't hold the test password. Drive logged-in checks through Playwright (the tests read the env themselves), e.g. a throwaway spec that saves screenshots. |
| **T5: a page file can't export extra components** | Next.js type-checks page exports. Shared bits (e.g. `BackLink`) live in `staff-ui.tsx`. |
| **T5: new `PageProps<"/settings/staff/[id]">` types errored in `tsc`** | Route types are generated by `next dev`/`next build`; run the build, not bare `tsc`. |
| **T7: the Permissions page broke ("column roles.deleted_at does not exist")** | The new code ran before its migration was pushed. Expected; fixed by the push. **Rule:** when code and a migration land together, push the migration (with OK) before clicking through. |
| **T7: Docker isn't running here, so `supabase start` can't test SQL** | Test migrations on PGlite instead: in the scratchpad, `npm i @electric-sql/pglite@0.3`, stub `auth.uid()`, `auth.jwt()`, the 3 roles, `auth.users`, `auth.sessions` and `storage.buckets`, then run every migration in order. Caught nothing this time, but takes a minute. |
| **T8: Playwright `getByRole("status")` found two elements** | The top bar's "All Systems Online" is a status too. Look inside `main` (same as the alert rule from T4). |
| **T8: Openverse is slow and often answers 504** | Measured 8–16 s per search, about 4 in 10 failing. Built around it (parallel sources, time limits, one retry, a day's memory, background search, photos copied to our bucket). If it gets worse, a **Pexels** key (free, the developer signs up) would be faster and better; `photo-search.ts` is the one place to change. |
| **T8: first automatic photos were wrong for some names** | Matching on tags picked a robot vacuum for "Toilet Cleaner" and a fashion photo for "Stationery"; other sources gave 1909 adverts. Now only StockSnap photos whose title says every word are picked by themselves. |
| **T8: logging in as test staff without the temporary-password dance** | `e2e/catalog.spec.ts` sets `must_change_password=false` with the secret key and opens a one-time `generateLink` login (like the QR). Reuse `logInAsStaff()` for staff-side checks. |
| **T9: the edit form lost "Saved." and could add a new size twice** | After saving, the page reloaded the form (its key held the size ids), and sizes added on the edit page didn't learn their new ids. Now `saveProduct` returns each size's id and code in form order, the form keeps its state (key = product id), and the e2e saves twice to prove one copy. |
| **T9: the T8 catalog e2e failed on the photo check** | The online photo for "cleaning" is cached now, so the automatic photo (.jpg) lands before the test's upload (.webp) replaces it; the test read the database too early. It now waits for the .webp. Also its "can't delete" text changed (now mentions products). |
| **T9: PGlite needs `auth.users.raw_user_meta_data`** | Add it to the stub. The harness is in the scratchpad (gone after a reboot): stubs for roles, `auth.uid()` / `auth.jwt()` from `set_config`, `auth.users`, `auth.sessions`, `storage.buckets`, plus Supabase's default grants on `public`. |
| **T9: another `next dev` was already running on port 3000** | `preview_start` refused (one dev server per folder). The e2e ran against it with `E2E_BASE_URL=http://localhost:3000`. |
| **Vercel: the site "didn't open" after adding env vars** (fixed: it works now) | Not confirmed yet. Most likely the deployment was made before the vars existed (`NEXT_PUBLIC_` values are built in, so a redeploy is needed). A missing var makes every page fail in the proxy (500). The `E2E_ADMIN_*` vars don't belong on Vercel. |

## 6. Next step

Do these in order.

1. **T9 is done** (approved, committed and pushed).
2. **The developer creates Prem Sir's real login:** `pnpm admin:create --email <his email> --name "Prem Sir"`. An AI must not handle his password.
3. **Send Prem Sir [client-questions-2026-12-08.md](client-questions-2026-12-08.md)** if not sent yet. Question 11 (set prices vs per-piece drop) and 13 (who changes prices) now affect built code.
4. **T10 (product list screens).** Product photos are already done (in T9, developer's request). Left: the mockup's photo grid on `/inventory/products` and photos in `ProductTable` (`src/app/(app)/inventory/products/product-table.tsx`, used on both Products and Categories pages); search by name, code or brand already works client-side; add the category filter and status badges. Every new table follows the T7/T8 pattern (see T9's migration as the latest example).
5. **Next.js 16.5.1 is out** (the dev overlay says 16.5.0 is stale). Upgrade only if the developer asks.
6. **Still open:** the Nepali labels check (now including Records, Categories and Products), the logo files, and C1b.

### How to work with this developer

- **Plain English:**
  - Write in simple, plain English.
  - Ask one question at a time, with your best guess.
  - Write client questions as numbered lists in `docs/`, each with an "if unsure" default.
- **Client answers arrive garbled:** the developer relays them, from transcribed speech. Examples:
  - "Iceva" = eSewa
  - "Delhi" = daily
  - "shells" = sales
  - "vir shell" = Vercel
  - "superb stuff" = Supabase
  - "FO printer" = A4 printer
  - "LA and Cod" = lakh and crore
  - "mash right men" = master admin
- **Follow the client's designs exactly.** Don't redesign for style.
- **Don't commit, push or delete** without the developer's OK.
- **Push as `himavolt3569-design`**: `GH_TOKEN="$(gh auth token -u himavolt3569-design)"`, passed to git as a credential for that one push. The active `Praashon` account gets a 403.
- **Database changes:** show the dry run, then push. Never touch the other Supabase projects without asking.
