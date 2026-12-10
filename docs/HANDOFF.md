# Handoff: PasalPal (Showroom System rebuild)

- **Written:** 2026-12-10, after **T25** (alerts in the bell) was built, clicked through, committed (`20a8388`) and pushed at the developer's request. A fresh handoff for a new session that starts **T14** (adjustments and write-offs).
- **State right now:**
  - **T1–T13, T15, T16, T17, all of T23 (a, b, c), T24 and T25 are committed and pushed** to GitHub `main`. This handoff is a docs-only change on top: check `git status -sb`; commit and push it if that hasn't been done (ask first).
  - **20 migrations, all pushed** (the last is `20261210073123_alerts.sql`).
  - **No loose ends:** `pnpm build` passed after T24 and after T25; the developer clicked through T24 ("all fine") and T25 before the commit.
  - **Next: T14, adjustments and write-offs** (section 6 has the build brief and the questions to ask). Then **T18 → T19 → T20 → T21 → T22**.
  - **Still the developer's to do:** try scanning, the counter and **receipt printing** on a real Android phone, an iPhone, a USB scanner and a roll printer (checklist in section 6); send Prem Sir client questions 3, 14–16.
- **For:** the next session, human or AI, starting with no memory of this one. Read this first, then:
  1. [tasks/todo.md](../tasks/todo.md): the work to do. **Follow the build order at its top.** T14's section is short: **section 6 here is the brief**. T25's "Developer's answers" and "T25 built" notes say what the bell does.
  2. [tasks/plan.md](../tasks/plan.md): why it's built that way.
  3. [docs/SPEC-draft.md](SPEC-draft.md): the business rules (stock adjustments and write-offs; section 5 "Key records").
  4. [docs/client-questions-2026-12-08.md](client-questions-2026-12-08.md): 16 open questions to Prem Sir (use each "if unsure" answer until he replies). **Question 3 (does the showroom keep its own stock?) is still open**; **16 asks for the receipt's company details**.
  5. **Look:** no mockup has a write-off screen. Check the [mockups canvas](https://claude.ai/artifact/Koubg8e8NmMQWxavVC8teR) first (read it with the artifact tools `list_files` / `read_file`), then copy the nearest built page (the Purchase bill pages and the Stock page). [docs/DESIGN-SYSTEM.md](DESIGN-SYSTEM.md) for tokens; **number cards are soft colours** (section 2 "Number cards").
  6. [AGENTS.md](../AGENTS.md): **read `node_modules/next/dist/docs/` before writing Next.js code** (Next 16.5 differs from older versions).
- **Working folder:** `/home/praashon/Projects/showroom-system`
- **Older, longer handoffs** are in git: discovery `61f256e`, design and planning `6b7cd54`, T1–T3 `1406786`, T4 `93abd0a`, T8 `115d3f8` (full T5–T8 notes), T9 `8d16a10` (full T9 notes), T10 `ff2e331`, T11 `4c6852a`, T12 `fd0bd92` (full T11 and T12 session notes), T13 `f82e8b3`, T15 `4c94292` (full T15 build brief), T16 `99b3757` (full T16 build brief), T17 `9d31cdd` (T17 build brief), after T17 `e978087` (the T23 questions as they were asked), after T23a `1a21cc0` (the full T23b build brief), after T23b `c6a6ae3` (the full T23c build brief), after T23c `55a308f` (the full T24 build brief), after T24 `ba2dfbb` (the full T25 build brief).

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
- **Build order** (client's request, 2026-12-08, developer's OK; confirmed again 2026-12-09): T7 → … → T13, T15, T16, T17 (done) → **T23** (showroom counter, internet only, in three parts: **T23a, T23b and T23c done**) → **T24 (staff "My sales" dashboard, done)** → **T25 (alerts in the bell, done)** → **T14 (next)** → T18 → T19 → T20 → T21 → T22.
- **Added 2026-12-09 (client wants "a big supermarket" counter):** written into todo.md T17 (any phone camera incl. iPhone, continuous scanning), T23 (expiry on each line, expired refused, change to give back, receipt prints on Sell, all logged) and new T25 (low stock, expiry and daily sales alerts). Client questions 14–15 ask what "the showroom sees the shop's sales" means and about Chrome's kiosk printing.
- **Added 2026-12-09 (developer):** wherever a product or category is listed, **show its picture** (done, `9023b93`; see section 2 "Pictures"). Keep doing this on every new screen.
- **Added 2026-12-09 (developer, on the Stock Transfer and Purchase lists): "No clear item name as well as image… which product's stock is transferred, there's no idea."** Every list of slips, bills or **sales** shows in each row the items' pictures and "name · size × qty" ("+2 more"), never just "2 items" (done in `423c499`; the T23c sales list does it too).
- **Added 2026-12-10 (client, via the developer): he didn't like the orange number cards, "make it natural".** The developer chose **soft, light cards** from three options (`0d20aa9`; see section 2 "Number cards"). Never bring back solid orange cards. Also: the Add product form's button says **"Save product"** (the list's "Add Product" stays).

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
| T23a | `146d58a` | **Showroom** as a second place (sells at the counter), **Stock Transfer** (`/inventory/transfers`: slips `TR0001…`, list, new, slip page with "Send back"), place picker on the Stock page, Settings → General **Sales** (VAT on sales) and **Places** (each place: sells at the counter, charges VAT) switches, stock-out reason **"Sold"**, counter permissions in Phase 1 + **"Sell expired stock"** |
| Pictures | `9023b93` | A picture beside every listed product (its own photo, else its category's): dropdowns, movements, bill items, label lists, scan's size picker |
| Lists | `423c499` | Stock Transfer and Purchase rows show the items: overlapping pictures, "name · size × qty", "+N more" (`src/components/item-preview.tsx`, `loadItemPreviews()` in `pictures.ts`) |
| T23b | `423c499` | **The counter** `/pos` ("POS & Billing", Phase 1, needs "Make sales"): tablet-POS layout, scan (USB/camera/tile), quantity prices, FEFO batches, expiry on lines, expired with reason, Rs **or %** discount and typed price (with "Give discounts"), Pay box (cash/eSewa/Khalti/bank/mixed, change, quick cash, optional customer), phone bottom bar; `save_sale()`; scan card **Sell**; stock lines "Sale · S0001" |
| T23c | `0e9cf1c` | **Receipt** prints by itself after Sell (80mm → 58mm → A4; COPY on reprints; QR = bill number), **Sales** `/sales` (menu + counter button; Today/This week/This month/All, place, cards, rows with items), **one sale** `/sales/[id]` or `/sales/S0001` (batches, payment, receipt preview, Print again, **Cancel** with a reason → stock back), company details on Settings → General, `discount_pct`, scanning a receipt opens the sale |
| Cards | `0d20aa9` | Number cards in soft green / blue / sand / sage (client disliked orange); "Save product" on the product form |
| **T24** | `1bf3af8` | **Sales Dashboard** at `/sales` (copies `SalesDashboard.dc.html`; bills moved to `/sales/bills`): permissions "See own sales" / "See everyone's sales", `sales_summary()`, cards with ↑/↓ vs the period before, line chart, category donut, top 5, Sales by Person / Place, recent sales, Payment Methods; Prem Sir's profit card; "This year" (fiscal) period |
| **T25** | `20a8388` | **Alerts in the bell**: low / out of stock per place, expiring / expired batches with stock, daily sales summary (Prem Sir picks when: next morning or a time); read/unread per person, Mark all read; a click opens the page behind it; Settings → General **Bell alerts**; the bill list takes `?day=` |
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
  - **`locations`**: places that hold stock. **"Main warehouse"** (`is_default`, kind `warehouse`) and, since T23a, **"Showroom"** (kind `showroom`); kind `shop` is ready for Phase 3. **Since T23a anyone logged in reads them and Super Admin switches `selling_on`/`vat_on`**; still no new places from the app (no Settings page for places; not in Deleted items).
  - **`stock_movements`**: the ledger. `location_id`, `variant_id`, `batch_id` (optional, must belong to the size), `qty` **signed** (+ in, − out), `kind` (`in`, `out`; `transfer`, `sale`, `return`, `adjust`, `write_off` allowed by the table but **RLS lets people insert only `in` and `out`**: post them through security-definer functions as T15 (`purchase`) and T23a (`transfer`) do), `reason` (`given`, `sold`, `other`; old lines may have `showroom`; required on `out`, `other` needs a note), `note` ≤ 300, `created_at` (clock time) and `created_by` (`audit_actor()`) set by the trigger.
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
- **Places and transfers (T23a), for the counter:**
  - **`locations`** now has **`selling_on`** (it sells at the counter; Showroom on, Main warehouse off) and **`vat_on`** (default on). **Anyone logged in reads places** (RLS `is_active_user()`); **only Super Admin updates** the two switches (column grants). Still no new places from the app. Live ids: read them, don't hard-code (Showroom is `kind = 'showroom'`).
  - **`company_settings.sales_vat_on`** (default off): VAT only where **company switch AND place `vat_on`** are both on. `salesVatOn()` in `src/lib/sales.ts` reads it.
  - **Transfer slips:** `stock_transfers` (code `TR0001…`, from, to, note, created_by) + `stock_transfer_items` (size, batch, qty, sort); **final like the ledger** (`stock_ledger_is_final()`, even for the owner); a mistake goes back on a new slip. Written only by **`transfer_stock(p jsonb)`** (security definer, needs `stock.move`, checks piles with all rows of one pile added up **before** using a number, then writes − at "from" and + at "to", same batch, kind `transfer` with `stock_movements.transfer_item_id`). Read with **`stock_transfer_list(limit, id?)`** and **`stock_transfer_lines(id)`** (`stock.view` or `stock.move`).
  - **Ledger changes:** reason **`sold`** added; **`stock_movement_check()` latest version is in `…_showroom.sql`**: refuses `reason = 'showroom'` for new lines (**`use_transfer`**) and `sold` at a place with `selling_on` (**`use_counter`**). Kinds `sale`, `return`, `adjust`, `write_off` are still allowed by the table but RLS lets people insert only `in`/`out`: **post sales through a security-definer `save_sale()`**, like `transfer_stock()`.
  - **Reading by place:** `stock_sizes(p_location, p_all)` (no place = Main warehouse; `p_all` = every place added up, used by the Products and Categories pages), `stock_piles(p_location)`, `stock_movement_list(p_limit, p_location)` (now with `transfer_id`, `transfer_code`, `other_place`). App: `loadPlaces()`, `loadStockSizes(place | "all")`, `loadStockPiles(place)`, `loadMovements(limit, place)`, `loadStockSummary(place = "all")` in `src/lib/stock.ts`; transfers in `src/lib/transfers.ts`.
  - **Permissions:** `sales.create` (Manager, Salesman), `sales.cancel` (Manager), `discounts.give` (nobody), **`sales.expired` "Sell expired stock"** (nobody, sort 185) are **Phase 1** in SQL and `src/lib/permission-rules.ts`.
- **Sales (T23b), for T23c to build on:**
  - **Tables** (`20261209165253_sales.sql`): `sales` (code **`S0001…`** from `sale_code_seq`, never restarts; `location_id`, `subtotal_paisa`, `discount_paisa`, `total_paisa` = subtotal − discount, `vat_charged`, `vat_paisa` (the VAT **inside** the total), `cash_received_paisa` (null = cash paid exactly or no cash), `change_paisa`, `customer_name`, `customer_phone`, `note`, `sold_by`, `created_at`, **`cancelled_at`, `cancelled_by`, `cancel_reason`** ready for T23c), `sale_items` (one line per size: `variant_id`, `qty` 1–10,000, `price_paisa` = the size's price at the time, `typed_price_paisa`, `sets_used` jsonb `[{qty, count, price}]`, `line_paisa`, `expired_reason`, `sort`), `sale_payments` (`method` cash/esewa/khalti/bank, `amount_paisa`, one row per method). **Which batches a line sold are in the ledger**: `stock_movements` kind **`sale`** with **`sale_item_id`** (one line per pile, minus at the place; `stock_movements_sale_check`).
  - **Final:** `sale_is_final()` allows **only one change: setting `cancelled_at`/`cancelled_by`/`cancel_reason` once** (`already_cancelled` after); items and payments never change; no truncate. All three tables are logged (`audit_row('all')`).
  - **RLS:** a seller reads **their own** sales (`sold_by = auth.uid()`); **"Cancel sales" and Super Admin read all**; items and payments follow their sale. No insert/update grants: written only by functions.
  - **`best_price(qty, unit, sets, mrp)`** (SQL) = `bestPrice()` (TS), tested on the same cases.
  - **`counter_items(place)`** (security definer, needs `sales.create`): every live size with a price, its codes, prices, `qty_prices`, `expiry_warn_days`, `loose_qty` (no-batch stock there) and `batches` jsonb (`id, code, batch_no, expires_on, qty, seq`) with stock at that place. Never cost.
  - **`save_sale(p)`** (security definer): `sales.create`; place live and `selling_on` (`selling_off`); ≤100 lines, one per size (`same_size_twice`); works out each line's price (`best_price()`, or a typed price with `discounts.give`, never above MRP: `no_price_change`, `over_mrp`); picks piles: **scanned batches first, then first-expiring first, undated batches by number, no-batch stock last; expired skipped** unless the line has `expired_reason` and the person has `sales.expired` (`expired`, `no_expired`, `not_enough` with the usable count in `detail`); one Rs discount (`no_discount`, `bad_discount`); **refuses if its total differs from `expected_total_paisa` (`price_changed`, detail = its total)**; payments one per method adding up to the total (`bad_payments`, `not_paid`); cash received ≥ cash part (`cash_short`); VAT inside only when `company_settings.sales_vat_on` **and** the place's `vat_on`: `round(total × 13/113)`; customer name ≤ 80, phone `^\+?[0-9][0-9 -]{4,18}[0-9]$` with ≥ 6 digits (`bad_customer`). Returns `{id, code, total_paisa, change_paisa}`.
  - **`stock_movement_list()`** now also returns `sale_id`, `sale_code` (latest version in `…_sales.sql`).
  - **App:** `src/lib/sale-rules.ts` (tested, 37 tests: `vatInside`, `lineTotal`, `billTotals`, `checkPayments`, `pickBatches` = the SQL's order, `usableQty`, `codeTwins`, `matchCode`, `addScan`, `setLineQty`, `checkCustomer`, `quickCash`, **`discountFromPct`**); `loadCounterItems()` in `src/lib/sales.ts`; `src/app/(app)/pos/` (`page.tsx`, `counter.tsx`, `actions.ts` with `sell()` and `refreshCounter()`). The **% discount** is worked out in the browser (`discountFromPct`, of the subtotal, in hundredths of a percent so it matches SQL exactly) and since T23c the sale also keeps **`discount_pct`** (`save_sale()` checks `round(subtotal × pct / 100)` = the Rs discount, else `bad_discount`).
  - **After Sell** the counter shows "Saved S0001. Give back Rs 320.", a clean bill, and (T23c) prints the receipt at once, with "Print receipt" and "Open S0001" buttons until the next item is added.
- **Receipts, the sales list and cancel (T23c), for T24 to build on:**
  - **Migration `20261210053201_sales_receipt.sql`:** `company_settings.company_name` (≤80), `company_address` (≤160), `company_phone` (≤60), `company_pan` (9 digits), Super Admin updates (column grants + the old RLS), everyone reads; `sales.discount_pct numeric(5,2)` (null = typed in Rs); **latest `save_sale()`** (takes `discount_pct`); **`cancel_sale(id, reason)`** (security definer: `sales.cancel`, reason 1–300 tidied, locks the sale, `already_cancelled`, `not_found`; sets the three columns, then inserts the opposite of the sale's own `sale` lines grouped by place/size/batch/item (kind `sale`, **+qty**, same `sale_item_id`); never refused for stock; a deleted size/place/batch makes it fail with `size_deleted` etc.).
  - **`src/lib/receipt-rules.ts`** (tested): `ReceiptData`, `amount()` (figures without "Rs"), `pctLabel()`, `lineText()` ("2 x 120", or "5 x" with "(3 for 400 + 2 for 280)"), `fiscalYearAt()`, `nepalTime()`, **`receiptPrinters()`** (80, 58, A4; 80 if none on), **`PERIODS` + `periodStart(period, todayAd)`** (today / week from **Sunday** / **BS month** / all, as ISO at midnight Nepal time: **reuse for T24**), `isSaleCode()`.
  - **`src/lib/sales.ts`** (server): `loadCompany()`, **`loadSales(from, placeId)`** (RLS: own or all; ≤ `SALES_LIST_MAX` 1,000 rows; place names, seller names, item previews, pieces, methods), **`loadSale({id} | {code})`** (lines with names, units, pictures, set parts, typed price, expired reason, **batches from the ledger read with the secret key after RLS let the person read the sale**), `receiptOf(sale, oneSize)` (adds company and the QR SVG from the `qrcode` package).
  - **`src/components/receipt.tsx`:** `Receipt` (mm-sized, black only, Poppins; `copy` / cancelled marks) and `ReceiptPrint` (portal `#receipt-print` + `@page`; `printNow` counter: each bump waits for images then `window.print()`). `globals.css` hides everything else in print for `#receipt-print` as for `#label-print`.
  - **Pages:** `/sales` (`sales/page.tsx`, `sale-ui.tsx` with `SaleTable`, `SaleStatus`), `/sales/[id]` (`page.tsx`, `print-again.tsx`, `cancel-sale.tsx`), `sales/actions.ts` (`cancelSale`). Menu "Sales" is **Phase 1** with `["sales.create", "sales.cancel"]`; the counter has a **Sales** button (`/sales?place=`). **The sales list shows a seller only their own sales** (RLS); "Cancel sales" and Super Admin see all.
  - **Scanning:** `scanCode()` returns `{ ok: "sale", id }` for an `S0001` the person may read; `ScanPanel` closes its dialog and opens `/sales/<id>`.
  - **Settings → General:** a **Company details** card (`settings/company-details.tsx`, action `setCompanyDetails`), read-only for staff. **Empty on the live database** (Prem Sir types them; client question 16). The side menu's "Need help?" phone is **not** the company phone (it is the developer's help line; left as it was).
  - Stock lines: a cancel reads **"Sale cancelled · S0001"** (`kindText()`, qty > 0 on a `sale` line).
- **The Sales Dashboard (T24), for later reports:**
  - **Migration `20261210062506_sales_dashboard.sql`:** permissions **`sales.view_own`** (sort 164; Manager + Salesman) and **`sales.view_all`** (166; Manager), Phase 1; the sales read policy now also lets **"See everyone's sales"** read every bill; **`sales_summary(p_from, p_to, p_person, p_location, p_bucket)`** (security definer, stable): `p_person` null needs view_all (or Super Admin), = me needs view_own, someone else needs view_all; cancelled sales left out (counted in `cancelled`); returns `total, bills, cancelled, pieces, lines_total, profit, no_cost, methods {cash: …}, top (5 sizes by Rs, with names), categories, people (only for everyone), places, trend [{at, total, profit}]` grouped by **Nepal's clock (+5:45, no `time zone` names)** by `hour` or `day`. **Profit and no_cost are null unless Super Admin**: each line's share of the bill after discount and VAT, less **today's** `product_costs` (sales don't keep a cost; lines with no cost are left out and counted).
  - **`src/lib/dashboard-rules.ts`** (tested): `previousRange()` (the period before, up to the same point, never into this period), `changePct`, `shareOf`, `trendPoints()` (today by hour, week Sun–Sat, BS month days, fiscal year Shrawan–Asar by BS month, all by BS month or fiscal year), `donutSlices`, `methodShares`, `axisRs` ("5K", "2.5L"), `niceTop`. **`PERIODS` now has `year`** and `periodStart("year")` = Shrawan 1 (`receipt-rules.ts`); `MONTH_NAMES` is exported from `nepali-date.ts`.
  - **`loadSalesSummary()`** in `src/lib/sales.ts`; **`loadSales(from, place, { person, limit })`**.
  - **Pages:** `/sales` = `sales/page.tsx` + `sales/dashboard-ui.tsx` (`Panel`, `SalesChart`, `CategoryDonut`, `TopProducts`, `SalesBars`, `RecentSales`, `PaymentMethods`); the bill list is **`/sales/bills`** (`?period=&place=&person=`, back link to the dashboard). The counter's Sales button and the sale page's back link go to `/sales/bills`. Menu "Sales" shows for any of create / cancel / view_own / view_all. **`PlacePicker` takes `icon="place" | "period" | "person"`** (a name: server pages can't send components).
  - **The Products page's "Top Selling" card still says "Comes with Sales"**; `sales_summary()` could fill it now (not asked yet).
- **Alerts in the bell (T25), for T20 and Phase 2 alerts:**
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
- **Number cards (2026-12-10):** `NumberCard` takes **`tone="green" | "blue" | "sand" | "sage"`** (tokens `card-{tone}`, `-box`, `-ink` in `globals.css` section 5.4); the old `dark` prop is gone. Order on every page: green, blue, sand, sage (replacing green, charcoal, burnt orange, tangerine). Active filter card: a ring in its own ink colour plus a tick.
- **Pictures (2026-12-09):** **`loadPictures()`** in `src/lib/pictures.ts` (cached per request, secret-key read of products + categories) returns a lookup **by product id or product code**: own photo, else category photo, else null (`pickPicture()`). Every product loader uses it. **`Select` options take `photo`** (a small square in the list and the box). `Photo` from `inventory/products/product-table.tsx` (`contain` for packshots) is the picture component. **The counter must show pictures too.**
- **Codes and labels (T16):**
  - **Our codes:** products `P0001` (a sequence), sizes `P0001-1` (`product_variants.code`), batches `P0001-1-B1` (`product_batches.code`); all unique. Since T16 they **can't be changed and these rows can't be really deleted, even by the owner** (`code_is_final()`; batches were already guarded by `batch_check()`), so a printed code always finds the same item. The **maker's barcode** is `product_variants.barcode` (`^[0-9A-Za-z-]{4,40}$`, unique among live sizes): **T17 must find it too.**
  - **A label carries:** product name, size, selling price (MRP crossed out when higher), the Code 128 barcode with the code under it, and a batch's expiry in BS ("Exp 18 Magh 2086"). A batch's label has the **batch code**; a size with no batches (or stock with no batch) has the **size code**.
  - **Code 128 set B** (`src/lib/code128.ts`): any printable ASCII, so USB scanners type it back exactly. Some scanners send lower case or extra spaces: trim and compare upper-case.
  - **`label_items()`** (security definer, needs only `barcodes.print`): every live batch + sizes with no batches or loose stock, with prices (never cost) and on hand at the warehouse.
  - **Printer switches:** `company_settings.print_a4_on` (default on), `print_80_on` (on), `print_58_on` (off); Super Admin changes them on Settings → General; they only hide choices. **T23 receipts read the same switches** (`loadPrinterSwitches()`, `printersOn()`).
  - **Printing pattern** (reuse for T23 receipts): on `beforeprint` the page puts the printout in `<body>` as `#label-print` (React portal + `flushSync`), with an `@page` rule; `globals.css` hides everything else in print; removed on `afterprint`.

**Tests now (after T25, 2026-12-10):** lint and `pnpm build` clean; **372 unit tests**; **434 PGlite checks** (57 new for T25: one alert per time it goes low, transfers and level changes, who sees what, expiry edges in Nepal time, the summary's time and 30 days, read/unread); e2e **`alerts.spec.ts`** (5 tests on the laptop, run twice; 2 on the phone) and `stock`, `sales`, `sales-dashboard`, `transfers`, `batches` re-run and pass (15). After T24: 360 unit tests, 377 PGlite checks, `sales-dashboard.spec.ts` (3 tests). Before T24: `pnpm build` passes (run 2026-12-10 after T23c, with the dev server stopped). e2e: **47 tests** (`sales.spec.ts` 6 tests, passed three times; after T23c and the card change these were re-run and pass: `counter`, `scan`, `stock`, `permissions`, `records`, `purchases`, `transfers`, `products`, `product-list`; the last full suite run was 2026-12-09, all passing except `barcodes.spec.ts`, which failed only because of the live printer switches). SQL rules: **332 PGlite checks** (110 T15 + 26 T16 + 39 T17 + 61 T23a + 64 T23b + 32 T23c) in **`supabase/checks/pglite-run.mjs`** (how to run it is at its top; it needs `@electric-sql/pglite@0.3` in a scratch folder).

**Live data in the database** (made by the developer while trying things; leave alone unless asked): categories **Noodles**, **Harpic** (has a photo), **bed**, **toilet cleaner** (no photo); brand **Noodles**; products **adfg** (P0016, has a photo, batch **LOR1** = `P0016-1-B1`, expires **2026-12-23**) and **toilet cleaner** (P0023, no photo, so it shows the empty picture icon). **Stock now:** adfg LOR1 **46 ml at the Main warehouse** and **12 ml at the Showroom** (the developer sent it on **TR0001**). **Test slips TR0002 onwards** (notes "E2E test slip…") are from e2e runs; slips can't be deleted, like bills **PB0002 onwards** and **test sales** (from `counter.spec.ts`: "E2E Counter Harpic/Soap", some with customer "E2E Customer …"); the sales list shows them. **Test sales up to S0016** ("E2E Sales Harpic", "E2E Counter …", customers "E2E Receipt …"/"E2E Customer …"), some cancelled by `sales.spec.ts`; sales can't be deleted. **Switches on the live database:** suppliers **on**, **VAT on sales on** (the developer turned it on; the counter shows "VAT inside (13%)"), Showroom sells **on** / Main warehouse **off**, printers: on 2026-12-10 **A4, 80mm and 58mm were all on** (set by the developer, not a session); **company details empty** (`sales.spec.ts` fills them and puts the old values back). Test rows are named "E2E …" and sit in Deleted items; **test stock lines stay in the ledger for ever** (emptied with "Other · E2E cleanup" lines).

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
| `tasks/todo.md` | Phase 1 tasks T1–T25 with checks and the build order |
| `tasks/plan.md` | Architecture decisions and risks |
| `docs/SPEC-draft.md` | The spec, v1.1 |
| `docs/DESIGN-SYSTEM.md` | Tokens, type, components |
| `docs/designs/` | The client's AURA images, the logo sheet, `REVIEW.md` |
| `docs/client-answers-*.md`, `docs/client-questions-2026-12-08.md` | Client answers; 16 open questions with "if unsure" defaults (14–15 added 2026-12-09, 16 on 2026-12-10) |

**Database** (`supabase/migrations/`, all 20 pushed):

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
| **`20261209155238_showroom.sql`** | T23a: counter permissions to Phase 1 + `sales.expired`; `company_settings.sales_vat_on`; `locations.selling_on/vat_on`, place **Showroom**, places readable by everyone, switches Super Admin only; `stock_transfers`, `stock_transfer_items`, `stock_movements.transfer_item_id`, reason `sold`; **latest `stock_movement_check()`** (`use_transfer`, `use_counter`); `transfer_stock()`; **latest `stock_sizes(place, all)` and `stock_movement_list(limit, place)`**; `stock_transfer_list()`, `stock_transfer_lines()` |
| **`20261209165253_sales.sql`** | T23b: `best_price()`, `sales` / `sale_items` / `sale_payments` (final, `sale_is_final()`, RLS own sales or Cancel sales / Super Admin), ledger `sale_item_id` + `stock_movements_sale_check`, `counter_items(place)`, `save_sale(p)`, **latest `stock_movement_list()`** (with `sale_id`, `sale_code`) |
| **`20261210053201_sales_receipt.sql`** | T23c: company details on `company_settings`, `sales.discount_pct`, `cancel_sale(id, reason)`, **latest `save_sale()`** |
| **`20261210062506_sales_dashboard.sql`** | T24: `sales.view_own`, `sales.view_all`, **latest sales read policy**, `sales_summary()` |
| **`20261210073123_alerts.sql`** | T25: `company_settings.sales_alert_at`, `stock_alerts` + `refresh_stock_alert()` and its two triggers, `alert_reads`, `mark_alerts_read()`, `alerts_for()`, `my_alerts()` |
| `supabase/checks/pglite-run.mjs` | Not a migration: the PGlite harness that runs every migration and the SQL checks (434 after T25). How to run it is at its top. **Add each task's checks here.** |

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
| **`src/app/(app)/inventory/transfers/*`** | T23a Stock Transfer: `page.tsx` (list), `transfer-ui.tsx` (`TransferTable`, `Route` "A → B"), `new/page.tsx` + `new/transfer-form.tsx` (from, to, item boxes with size → pile → qty; copies the purchase bill form; `?from=&size=` start it), `[id]/page.tsx` (slip, expiry badges, "Send back"), `actions.ts` (`saveTransfer`) |
| **`src/components/place-picker.tsx`** | T23a: the place dropdown (like the mockups' "Main Store" box); takes each place's address, made on the server. **Reuse on the counter.** |
| **`src/lib/transfers.ts`, `src/lib/sales.ts`, `src/lib/pictures.ts`** | T23a slip loaders (`loadTransfers()` also fills each slip's `items`); `salesVatOn()`, **`loadCounterItems(place)`** T23c's `loadCompany()`, `loadSales()`, `loadSale()`, `receiptOf()`; pictures for every product list, plus **`loadItemPreviews()`** (a list's items with names and pictures; the item rows are read as the person, so RLS decides) |
| **`src/app/(app)/pos/*`** | T23b counter: `page.tsx` (access, selling places, `?place=`, `?code=` from the scan card's Sell), `counter.tsx` (grid, search box that USB scanners type into, `CameraView`, `BillPanel`, `BillLineRow`, `PayDialog`, `ExpiredDialog`, phone bottom bar), `actions.ts` (`sell()`, `refreshCounter()`, error names → `pos.errors`) |
| **`src/lib/sale-rules.ts`** (+ `.test.ts`) | The counter's rules, the same as `save_sale()` (see section 2 "Sales"); `parsePct()` since T23c |
| **`src/lib/receipt-rules.ts`** (+ `.test.ts`), **`src/components/receipt.tsx`** | T23c receipt data, line text, periods, printer order; the printed receipt and its print portal (section 2 "Receipts") |
| **`src/app/(app)/sales/*`** | T24 dashboard (`page.tsx`, `dashboard-ui.tsx`); T23c bill list (now `bills/page.tsx`), one sale (`[id]`: Print again, Cancel), `actions.ts` (`cancelSale`) |
| **`src/lib/dashboard-rules.ts`** (+ `.test.ts`) | T24 periods before, chart points, shares, axis labels |
| **`src/components/shell/notifications.tsx`** | T25 the bell (laptop top bar and phone header): number, list, Mark all read, refresh on open / tab back / every 5 min |
| **`src/lib/alert-rules.ts`** (+ `.test.ts`), **`alerts.ts`**, **`alert-actions.ts`** | T25 rules, loader, server actions (section 2 "Alerts in the bell") |
| `src/app/(app)/settings/summary-time.tsx` | T25 Super Admin's "Daily sales summary appears" dropdown (saves on change; action `setSummaryTime`) |
| `src/app/(app)/settings/company-details.tsx` | T23c Company details form (Super Admin) |
| **`src/components/item-preview.tsx`** | `ItemSummary`, `ItemPictures`, `itemName`: what a slip/bill (and later a sale) holds, for list rows |
| **`src/lib/validation/transfer.ts`** | `checkTransfer`, `isEmptyTransferRow`, `pileKey` (tested) |
| `src/app/(app)/settings/settings-ui.ts` | Also `salesRows()`, `placeRows()`, `parsePlaceKey()` (`place:<id>:selling_on`); actions `setSalesVatOn`, `setPlaceSwitch` |
| **`src/components/scanner/*`** | T17, **reuse for T18 and T23** (`CameraView` is exported since T23b, with `autoStart`; the scan card has **Sell** → `/pos?code=…` for people with "Make sales" when the size has a price): `scan-panel.tsx` (`ScanPanel`: camera + code box a USB scanner types into, result, recent scans, "Add this barcode to a size"), `camera-reader.ts` (`getDetector()`: built-in `BarcodeDetector` or the `barcode-detector` package with its `.wasm` from **`public/zxing/`**; `openCamera`, `cameraProblem`, `scanFeedback` beep), `scan-card.tsx` (the result card), `reader-file.test.ts` (the served `.wasm` matches the package: **after updating `barcode-detector`, copy the new file**, the test says how) |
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
| `e2e/*.spec.ts`, **`e2e/test-rows.ts`** | Playwright: login, staff, permissions, records, catalog, products, product-list, costs, batches, stock, **purchases** (+ list row names), **barcodes**, scan, **transfers** (T23a: slip there and back, place picker, no "Sold" at the Showroom, phone width; + list row names), **counter** (T23b: USB-style scan + Enter twice, 5 Harpic = Rs 680 with "10 days left", unknown code, expired asks for a reason, cash Rs 1,000 → Rs 320, Sell, stock −5 FEFO, "Sale · S…" lines; maker's barcode in lower case, tile tap, **10% discount**, mixed cash + eSewa with change, customer; phone bottom bar and sheet; `SHOTS_DIR` saves `counter-laptop/pay/phone/phone-pay.png`), **sales** (T23c: Sell prints at once (`window.print` replaced by a counter), receipt text and QR, Print receipt, Open sale; sale page batches and COPY; list row; Scan sheet opens the sale; cancel puts stock back and "Sale cancelled" lines; company details on the receipt (restored after); phone width; `SHOTS_DIR` saves `receipt-80mm.pdf` and screenshots) (with `SHOTS_DIR` it also saves screenshots and the printouts as `labels-a4.pdf` / `labels-80mm.pdf`). `clearTestRows()` **empties test stock first** and **settles and deletes "E2E …" suppliers** (a product with stock can't be deleted). `logInAsStaff()` (one-time link) and `setStaffSwitch()` are copied in `costs.spec.ts` and `batches.spec.ts`; `costs.spec.ts` also logs staff in through the API to prove RLS. `test-rows.ts` has the shared `clearTestRows(db)`. **`alerts.spec.ts`** (T25) writes ledger lines with the secret key, opens the bell, checks one alert / clears / click / Mark all read / staff without stock permissions / the Settings time (put back afterwards) / `?day=`. |

**Outside the repo:**
- **Approved mockups:** [PasalPal screen mockups](https://claude.ai/artifact/Koubg8e8NmMQWxavVC8teR). Files `project/Inventory.dc.html` (T10; has "Recent Stock Movements", "Stock Alerts", "Inventory Stock Overview"), `ProductCategories.dc.html` (T8), `Main.dc.html` (Dashboard), `SalesDashboard.dc.html`, `DashboardBranches.dc.html`, `BrandBoard.dc.html`. Read them with the artifact tools (`list_files`, `read_file`). **There is no Stock page mockup:** check the mockups first, then copy the nearest look (the Expiry page did this with the Products page's cards and table).
- **GitHub:** `himavolt3569-design/showroom-system`, branches `main` and `legacy-v0`.
- **Supabase dashboard:** project `pasalpal`, Mumbai.
- **AI memory notes:** `~/.claude/projects/-home-praashon-Projects-showroom-system/memory/`.

## 4. What changed

- **T25 notes (2026-12-10):**
  1. Closed T24's loose ends: `pnpm build` **passed while the developer's dev server ran** (dev writes to `.next/dev` now); the developer had clicked through `/sales`: "all fine".
  2. Checked the mockups: every page shows the bell with "3" (a small **tangerine** badge, dark number), **none shows it open**, so the list copies the top bar's menus (said so).
  3. **Asked five questions one at a time** (answers in todo.md T25): all four kinds; fixed alerts **vanish**, summaries stay 30 days; stock alerts for **every place**; **"let there be an option for Super Admin to choose"** when the summary appears (built as "Next morning" or a half-hour time, worked out when read, no scheduled job); summary to bosses + own day for sellers.
  4. Migration + **57 PGlite checks** first (434 in all); `alert-rules.test.ts`; then the app. Dry run → developer's OK → pushed.
  5. e2e `alerts.spec.ts`; `stock`, `sales`, `sales-dashboard`, `transfers`, `batches` re-run; laptop, phone and Settings screenshots. The live bell already showed the developer's "food · 50ml" low and expiring alerts and yesterday's Showroom summary.
  6. Developer: "Commit", then "Yes, push": `20a8388` pushed.

- **T24 notes (2026-12-10):**
  1. Read this handoff, todo.md T24 and the mockup; **asked four questions one at a time** (answers in todo.md T24): dashboard at the top of `/sales`; own = Manager + Salesman, everyone's = Manager; cancelled left out; the box mapping (Profit for Prem Sir / Average Bill, Sales by Person, Payment Methods in place of the banner).
  2. Migration + **45 PGlite checks** first (all passed); `dashboard-rules.test.ts` before the code. Dry run → developer's OK → pushed.
  3. App: dashboard, bills moved to `/sales/bills`, labels in English and Nepali (`salesDashboard`, `sales.periods.year`, two permission names).
  4. e2e `sales-dashboard.spec.ts` writes sales straight into the tables (no stock lines) and **cancels them in `afterAll`** so they leave the live totals (sales can't be deleted). Screenshots checked at 1280, 1600 (the mockup's width), the staff view and a phone; fixed the cramped 3-column rows (now only ≥ 1536px), the donut legend, long product names and the recent table (a list on phones).
  5. The developer said "commit" (before clicking through), then "push it": committed `1bf3af8`, pushed. `pnpm build` not run yet (see the top).

- **T23c notes (2026-12-10):**
  1. Ran `pnpm build` (passed); the developer clicked through T23b: "Works, start T23c".
  2. **Asked the four T23c questions** (todo.md T23 answers 13–16): sales list in **both** the menu and a counter button; **show "Discount (10%)"** (new column); **Prem Sir types company details** (client question 16 added); **anyone who can see a sale may print it again**, marked COPY.
  3. Migration with **32 PGlite checks**; dry run → developer's OK → pushed. Then the app, tests (`receipt-rules.test.ts`, `sales.spec.ts`), screenshots, the receipt PDF decoded with `zbarimg` (QR = `S0011`).
  4. Made without asking (easy to change): the receipt logo is the brand mark + "pasalpal" in black (roll printers print one colour); the receipt shows the place next to the fiscal year; set prices print as "5 x" + "(3 for 400 + 2 for 280)"; the counter's own "Print receipt" right after a sale prints the **original** (a paper jam), only the sale page's Print again says COPY; the counter prints on the **first** switched-on printer (no choice there), the sale page has a printer choice; a seller who scans someone else's receipt gets the normal "unknown code" card; the list shows at most 1,000 bills per period and the cards add up those rows; the Sales page lists places that sell or aren't the warehouse; the receipt beside the items only on screens ≥ 1536px (below them otherwise); the side menu phone stays the developer's help line.
  5. Developer clicked through: "Yes, commit and push" (after the card change below).
- **Number cards and "Save product" (2026-12-10):** the client didn't like the orange cards ("make it natural"); three options shown (soft tints, earthy solids, white cards); the developer chose **soft and light**. All 28 cards changed through named tones. The product form's submit button always says "Save product"; `products.create` removed from the message files. Committed as `0d20aa9` before T23c (`0e9cf1c`), both pushed.

- **T23b notes (2026-12-09/10):**
  1. **Started with the developer's complaint** (screenshots of Stock Transfer and Purchase): rows said "1 item" with no name or picture. Fixed first: each row shows pictures + "name · size × qty" + "+N more"; e2e checks added; memory note "lists show items".
  2. **Asked the two T23b questions** (todo.md T23 answers 11–12): discount = **one Rs amount for the whole bill**, only with "Give discounts" (typed line price too); customer = **optional name and phone**, empty = walk-in.
  3. Tests first (`sale-rules.test.ts`), then the migration with **64 PGlite checks**, then the app. Dry run → developer's OK → pushed.
  4. **Developer mid-build: "Not just Rs, add % as well"** → a **Rs / %** switch beside Discount; percent of the subtotal, rounded to the paisa; the sale keeps Rs (no migration). In todo.md answer 11.
  5. Made without asking (easy to change): one bill line per size (several scanned batches of one size stay on one line, priced together); **line quantity 1–10,000**; a typed price is "each" (no sets); unknown codes are matched only among the counter's items (no `find_by_code()` fallback); tiles show **good stock only** ("13 left", expired not counted) but a tile with only expired stock still opens "Sell expired stock?"; quick cash buttons (Exact, next Rs 100/500/1,000); the scan card's Sell shows for "Make sales" at any place (the scan card has no place yet); the Pay box resets each time it opens; the price check uses `expected_total_paisa` and refuses with the new total.
  6. e2e `counter.spec.ts` passed three times; `stock`, `scan`, `transfers`, `records` re-run and pass. Screenshots checked (laptop, Pay box, phone, phone Pay box).
  7. **Committed `423c499` and pushed at the developer's request, before their click-through.**

- **T23a notes (2026-12-09):**
  1. **Asked the developer the T23 questions one at a time** (answers in todo.md T23, "Developer's answers", 10 points): showroom stock **not sure → ask Prem Sir** (built as a separate place for now; note added to client question 3: the goods come from his **own production firm**); sell = Manager + Salesman, cancel = Manager, price/discount = nobody; payment cash/eSewa/Khalti/bank/**mixed**; bill numbers **S0001… never restart**; batch = scanned one, else **first-expiring first**; expired → refused, **new permission "Sell expired stock"** allows it with a reason; layout = **copy the brand board's tablet POS**, **Pay Now opens a box**; cancel = **whole sale only**; receipt **QR = the bill number**; build in **three parts** (T23a/b/c).
  2. **Found a counter design:** the approved brand board (`project/BrandBoard.dc.html`) and the client's image `21.02.30.jpeg` have a tablet POS and a printed receipt (the old handoff thought there was none).
  3. Tests first (`validation/transfer.test.ts`, "Sold" and place tests in `validation/stock.test.ts`, permission phases), **61 PGlite checks**, then the migration; dry run → developer's OK → pushed.
  4. App: Stock page place picker + "Stock Transfer" button; transfer pages; Settings → General Sales and Places groups; change log names slips (`TR0001 (Main warehouse → Showroom)`) and the new columns; **"Sent to showroom" removed from stock out** (made without asking: a stock out wouldn't add to the showroom; old lines keep their label).
  5. Developer clicked through: **"Looks good"** → committed `146d58a`.
- **Pictures (2026-12-09):** developer: "Stock or any place, if there is product and category, show the image as well." Built `loadPictures()` (own photo, else **category photo**, made without asking; easy to drop), photos in dropdowns, movements, purchase bill items, barcode lists, scan's size picker. Full e2e run, screenshots. Committed `9023b93` and **pushed both commits** at the developer's request.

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
- **T25:** the bell lists the newest **30** (the number counts all); it refreshes when opened, when the tab comes back and **every 5 minutes**; a click marks that alert read; expiry alerts are **per batch over every place** (not per place); summaries only for days with a non-cancelled bill; a stock alert's time shows, expiry and sales show their date instead; old read rows are never cleaned up; summary times are half-hours from 12:00 pm.
- **T23a:** the Showroom has its own stock (client question 3 open); new stock outs can't use "Sent to showroom"; slips can't be cancelled (send back instead); place switches and VAT switches are Super Admin only; stock in is allowed at the Showroom too (goods straight from the factory); the Products/Categories pages add up every place; a product with no photo shows its category's photo.
- **T9:** the product form copies the Add Staff form (no mockup); discount isn't stored (MRP and selling price are); commission % is per product (per-agent % is Phase 2); no automatic photo for products; a size picked from a sub-category is saved as text; a failed save still uses up a product number.
- **T10:** the header dropdown filters by **brand**; number cards are Products / No price (Sales/Customers/Profit belong to the Dashboard). Since T13 the cards show stock, as the mockup.
- **T11:** cost is **per size**; no profit column on the Products list; clearing a cost sets it to null (old values stay in the log); a cost above the selling price is allowed (red "Loss"), 0 is refused.
- **T12:** batches can be added by **"Add and edit products" or "Move stock"**; a batch number is required, expiry and warranty optional; the expiry date is typed as **AD** (the packet's date) with BS shown under it; the Expiry page shows expired + expiring soon by default; a removed size or product keeps its batches (hidden with it).
- **T13:** stock was at the **Main warehouse** only (T23a added the Showroom and the place picker); stock out picks the pile (batch or "no batch"), preselected when there is one; product cards show **"Stock: N"** (all sizes added, as the mockup) instead of code · sizes; the Products page's **Low Stock Alerts** counts low + out and opens the Stock page's Low filter; **Stock value for Prem Sir is at cost** (sizes with no cost are left out, the card says how many); the chart shows units by category (top 5), green = sizes above their level, orange = low; places can't be added from the app yet.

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
| **T23a: Stock page "This page couldn't load"** | The server page passed a **function** prop (`href={(id) => …}`) to the client `PlacePicker`; React can't send functions to the browser. **Rule:** pass plain values (here each place's address, made on the server). |
| **T23a: Settings showed "1 Issue" (`Date.now()` while prerendering)** | `loadPlaces()` created the Supabase client before anything awaited `io()`; other pages hid it because `can()` ran first. **Rule:** a loader that may be the first await on a page calls `await io()` (or `getCurrentUser()`) first. Check the console with a throwaway Playwright spec that logs `console` errors. |
| **T23a: e2e "strict mode: 2 elements" for combobox "From"** | Role names match **substrings**: "From" also matched "Take from". **Rule:** `exact: true` for short names. |
| **T23a: `getByLabel("Note")` found 2** | Next keeps the previous page hidden in the DOM. **Rule:** use `getByRole("textbox", { name, exact: true })` (role queries skip hidden elements). |
| **T23a: the 2nd e2e run failed on the slip note** | The first run's note was still in the hidden list page. **Rule:** text a test types and later looks for gets a **per-run name** (here the batch `lot`), and `.filter({ visible: true })`. |
| **e2e "ERR_CONNECTION_REFUSED" halfway through** | The other chat's `next dev` on port 3000 stopped. **Rule:** `curl localhost:3000/login` first; if it's down, start this session's own with `preview_start` (`pasalpal-dev` in `.claude/launch.json`) and rerun. |
| **T23b: the Pay box didn't open** | It had `key={payRound}` and `openPay()` bumped the key and called `showModal()` on the **old** dialog in the same click (the T15 rule again). **Rule:** a keyed dialog opens itself on mount (`useEffect` + `open` prop), or don't key it. |
| **T23b: typing "Cash (Rs)" in Mixed filled "Cash received"** | Two inputs got the same id (`${id}-cash` from `${id}-${method}`). **Rule:** ids made from data (`${id}-${m}`) must not clash with fixed ones; give fixed ones distinct words (`-received`). |
| **T23b: e2e couldn't find the "searchbox"** | An `<input>` inside `role="search"` is still a textbox. **Rule:** `type="search"` for search boxes. |
| **T23b: tiles said "15 left" with 2 expired** | Counted every pile. **Rule:** count what can be sold (`usableQty(item, false, today)`). |
| **T23b PGlite: bill number S0004 in a later check** | **Sequences don't roll back** with the check's transaction. **Rule:** assert exact codes only in the first check that uses a sequence; later ones match `/^S\d{4}$/`. |
| **T23b PGlite: "7 Harpic = Rs 960" expected, got Rs 950** | My arithmetic (3 + 3 + 1 = 400 + 400 + 150). Both sides were right. |
| **List fix: label files reordered "58"/"80" keys** | `JSON.stringify` puts integer-like keys first. **Rule:** edit `src/messages/*.json` with Python's `json` (keeps order, `ensure_ascii=False, indent=2`) or by inserting lines; check `git diff` has only additions. |
| **The browser pane couldn't log in** | Reading the test login from `.env.local` is blocked (correct). **Rule:** prove logged-in pages with e2e + `SHOTS_DIR` screenshots; or ask the developer to sign in in the pane. |
| **`preview_start` failed: "Another next dev server is already running"** | The developer's own `next dev` on port 3000 in this folder. **Rule:** open `http://localhost:3000` directly and run e2e with `E2E_BASE_URL=http://localhost:3000`; it hot-reloads your edits. |
| **T23c PGlite: three checks failed on the first run** | My test data: selling 15 Harpic where only 13 were good, and expecting 18 left where 2 were. **Rule:** when a new check fails, work the stock out by hand before changing the SQL. |
| **T23c e2e: the receipt's QR "not found" by role** | The print copy is `display: none` (the T16 rule again). **Rule:** check print-only DOM with CSS selectors, e.g. `[role="img"][aria-label$="S0011"] svg`. |
| **T23c e2e: testing "prints by itself"** | Headless Chrome's print window can't be seen. **Rule:** replace `window.print` with a counter in `page.evaluate` before the click (`countPrints()` in `sales.spec.ts`) and poll it. |
| **T23c: `pnpm build` while the dev server runs** | They share `.next`. **Rule:** `preview_stop` the dev server, build, then `preview_start` again. |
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
| Products with no picture | Not a bug: `toilet cleaner` and its category both have no photo, so the empty icon shows. |

## 6. Next step

Do these in order.

1. **T14: adjustments and write-offs.** todo.md T14 has two checks: **a write-off needs a reason and a photo, waits for Super Admin approval, and only then moves stock**; **write-offs show in a loss list in Rs at cost, Super Admin only.**

   **a. What exists to build on:**
   - Permission **`stock.adjust`** exists (Manager and Storekeeper by default; phase 1). `stock.count` is for T18.
   - The ledger already allows kinds **`adjust`** and **`write_off`**, but RLS lets people insert only `in`/`out`: post them **through a security-definer function** (as `transfer_stock()`, `save_sale()`, `cancel_sale()` do), not a wider insert policy. `stock_movement_check()` (latest in `…_showroom.sql`) refuses anything that would take a pile below zero (`not_enough`).
   - **Bell (T25):** every ledger line refreshes `stock_alerts` by itself, so an approved write-off that takes a size low shows in the bell with no extra work. A "write-off waiting for approval" alert for Prem Sir would be a new kind in `alerts_for()` (ask).
   - **Photos:** copy the private **`supplier-photos`** bucket and its upload (T15, `PhotoPicker`) for the write-off photo (private: not a catalog picture).
   - **Cost:** `product_costs` (Prem Sir only, T11); the loss list is Super Admin only, in RLS too (like `product_costs`), and its log lines `audit_row('super_admin', …)` if they carry cost.
   - **Pages to copy:** the Purchase bill pages (list with item pictures, a form with item boxes, a final record with one cancel) and the Stock page (place picker, pile picker: size → batch → qty).

   **b. Build sketch (choose with the developer where it matters):**
   - Table **`stock_adjustments`** (code `WO0001…` from a sequence, never restarts): place, size, batch (or none), `qty`, `reason`, `note`, `photo_path`, `status` pending / approved / refused, `requested_by`/`at`, `decided_by`/`at`, `decision_note`; final like bills (only the one decision, once). T9 pattern for RLS, grants, change log; **no soft delete** (a request is a record, like a bill).
   - **`request_write_off(p)`** (needs `stock.adjust`; checks the pile has the qty now), **`decide_write_off(id, approve, note)`** (Super Admin only; on approve adds the ledger line kind `write_off`, −qty, with `stock_movements.adjustment_id`, refused with `not_enough` if the stock is gone since), maybe **`cancel_write_off`** by the person who asked while still pending.
   - Pages: `/inventory/write-offs` (list: pending first, item pictures and "name · size × qty"; cards: waiting, approved this month, loss this month for Prem Sir), new request form, one request (photo, Approve / Refuse for Prem Sir). Stock lines read "Write-off · WO0001". Menu item under Inventory (needs `stock.adjust`, or Super Admin).
   - **Loss list** (Super Admin): approved write-offs × today's `product_costs` (like `sales_summary()` profit; sizes with no cost left out and counted).
   - Never cost or loss for anyone but Prem Sir.

   **c. Ask the developer first (one at a time, best guess first):**
   - **Which reasons?** Best guess: "Damaged", "Expired", "Lost / stolen", "Other" (+ a note).
   - **Is the photo needed for every reason?** Best guess: yes, the brief says so (maybe not for "Lost").
   - **Can Prem Sir's own write-offs skip approval?** Best guess: yes (approved at once, still logged).
   - **Does "adjust" (a count correction, + or −) belong here, or wait for T18 scan-to-count?** Best guess: T14 is write-offs only; count corrections come with T18.
   - **Should a waiting write-off show in Prem Sir's bell?** Best guess: yes, a new alert kind "Write-off to approve".
   - **Where does the expired stock go?** Best guess: write-offs can take expired batches (the Expiry page could get a "Write off" button per batch).

2. **Then:** T18 (scan-to-count stock), T19 (price list PDF/Excel), T20 (Super Admin dashboard: can reuse `sales_summary()`, `loadStockSummary()` and `my_alerts()`), T21 (full Nepali and the BS/AD setting), T22 (deploy, real phone, hand over).

3. **The developer tries on real devices** (on the Vercel address, https, after Vercel has built `main`). Not blocking, but report problems before relying on them:
   - **Android (Chrome):** `/scan` → **Use camera** → allow → hold a printed batch label in the box: card + beep within about a second. Holding still must not read again; another label reads at once. Try a maker's barcode. Screen off and on: the camera comes back. **Then the same on `/pos`** (the green scan button by the search box): each read adds the item.
   - **iPhone (Safari):** the same; the first read may take 1–2 s while the reader loads.
   - **USB scanner on the laptop:** top bar **Scan** (a card each time), and **`/pos`** without clicking anything (each scan adds a line or 1 to it).
   - **Roll printer (80mm or 58mm):** Sell at `/pos`: the print window opens with the receipt; print it and check the width, the QR (scan it with the top bar Scan: the sale opens) and that nothing is cut off. Chrome's kiosk printing (`--kiosk-printing`) prints without the window (client question 15).
   - **Camera blocked:** a red message says how to allow it.
   - **The bell on a phone:** open it, tap an alert (it opens the page and the dot goes), "Mark all read".
   - Then tick T17's last box in todo.md.

4. **Waiting on the developer / client:** Prem Sir's real login (`pnpm admin:create --email <his email> --name "Prem Sir"`); send Prem Sir [client-questions-2026-12-08.md](client-questions-2026-12-08.md) (16 questions; **3** "does the showroom keep its own stock?" still open; 14–15 about the showroom seeing shop sales and kiosk printing; **16 the receipt's company details**). Tell him about **Settings → General → Bell alerts** (when the daily sales summary appears).

5. **Possible later asks:** fill the Products page's "Top Selling" card from `sales_summary()`; an export on the Sales Dashboard (the mockup's Export Report); supplier statements (print), linking a payment to a bill, a supplier filter on the Purchase list, VAT reports; the mockup's "All Categories" dropdown instead of the brand one, a Settings page for places, a searchable size picker on the Stock form; "scan to pick the size" on the Stock form and purchase bill rows; a place on the scan card (so Sell shows only at selling places); single-item returns (Phase 2); a printer choice on the counter; the company phone in the side menu; a "View all alerts" page if 30 in the bell is too few; per-person choice of which alert kinds to get.

6. **Next.js 16.5.1 is out.** Upgrade only if the developer asks.

**Every new table follows the T9 pattern** (see `20261208063746_products.sql` and `20261209052242_batches.sql`): `deleted_at`/`deleted_by` + `stamp_deleted()`, `touch_updated_at()`, `audit_row('all', 'id')` (`'super_admin'` for Prem Sir-only tables), RLS with `has_permission('…')` (`is_super_admin()` for Prem Sir-only tables), column grants, a line in the `deleted_items` view (copy the latest one from `…_batches.sql`), the table in `RESTORABLE` (`records/actions.ts`), its name in `records.tables` and its columns in `records.fields` in both message files, `deleted_at is null` everywhere live rows are listed, `can('…')` in pages, hidden menu items, and secret-key writes through `createAdminClient(me.id)` so the log names the person. **Exception:** a ledger such as `stock_movements` is insert-only and never soft-deleted (see `…_stock.sql`).

### How to work with this developer

- **Plain, simple English.** Ask **one question at a time**, with your best guess as the first option.
- **Client questions** go in numbered lists in `docs/`, each with an "if unsure" default; the developer carries them to Prem Sir.
- **Client answers arrive garbled** (transcribed speech): "Iceva" = eSewa, "Delhi" = daily, "shells" = sales, "vir shell" = Vercel, "superb stuff" = Supabase, "FO printer" = A4 printer, "LA and Cod" = lakh and crore, "mash right men" = master admin, "peace" = piece, "cartoon" = carton.
- **Follow the client's designs exactly.** Don't redesign for style. Where something must differ, keep the element in place, change its wording, and say so.
- **Don't commit, push, delete or push migrations** without the developer's OK in chat.
- **Push as `himavolt3569-design`:** `GH_TOKEN="$(gh auth token -u himavolt3569-design)" git push origin main` (the active `Praashon` account gets a 403). Ask before each push.
- **After each task:** the developer clicks through it, then we commit. Show screenshots (laptop and phone) as proof.
