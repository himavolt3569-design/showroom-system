# Everything Opens Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every card and number opens the rows behind it (or is plainly not a button). A product opens as a read-only page with an Edit button, its stock in every place and its latest moves. Back keeps searches.

**Architecture:** Filters live in the page address (`?show=`, `?bills=`, `?product=`, `?q=`) and are applied on the server, copying the Stock page's `?show=low`. The product form moves to `/inventory/products/[id]/edit`, copying `/branches/[id]/edit`. One read-only database function, `stock_movement_list`, gets an optional `p_product` so a product's moves can be listed.

**Tech Stack:** Next.js 16.5, React 19, Tailwind 4, Supabase (Postgres, RLS), Vitest, PGlite checks, Playwright. No new packages.

**Spec:** [2026-12-16-everything-opens-design.md](../specs/2026-12-16-everything-opens-design.md). **Drawings:** [PasalPal: everything opens](https://claude.ai/artifact/2oCKovLqs35wuavHpeT26y).

## Global Constraints

- Read the matching guide in `node_modules/next/dist/docs/` before writing Next.js code (`PageProps`, `useSearchParams`, `window.history.replaceState`).
- Every word on screen is in both `src/messages/en.json` and `ne.json`. Reuse `showOnly` / `showAllAgain` for card hints.
- A filtering card uses `NumberCard`'s `href`, `active` and `hint`, as `inventory/write-offs/page.tsx` does for `?show=pending`. A card that counts the whole list has no `href`.
- A card that opens a list must open a list whose count matches the card. If it can't, it stays plain.
- Permissions as today, checked on the server. Costs and stock never reach a browser that may not see them (`canSeeCosts()`, `canSeeStock()`).
- Phone first (360px): no sideways scrolling; every new link or row is at least 44px tall.
- **One migration only** (T41): `stock_movement_list` gains `p_product uuid default null`; every call without it returns exactly what it returns today.
- Commits, pushes and the migration push (test database too) need the developer's OK. Commit each task after the developer has clicked through it, with laptop and phone screenshots. Nothing goes to `main` before T44.
- Tests use the test database only; test rows are named `E2E …` with a per-run suffix, and `clearTestRows(db)` runs at the end.

## Review Focus

1. **An unknown or old filter in the address** (`?show=nonsense`, `?product=<deleted or not a uuid>`, `?bills=late` when nothing is late): the page shows the whole list, never an error page (T41, T42).
2. **A person who may see products but not stock** opens a product: no "Stock in every place", no moves, no stock numbers in the HTML (T41).
3. **Someone without "Edit products" types `…/edit`:** the "no access" box, and no form, cost or Delete (T40).
4. **A product with no stock lines at all** (new, nothing in): every place shows 0, the moves card says "No stock moves yet" (T41).
5. **Back after a filter and a search:** Back returns to the same filtered, searched list (T42, T43).

## Files

| File | Change |
|---|---|
| `src/app/(app)/inventory/products/[id]/page.tsx` | Read-only for everyone, Edit button, stock by place, latest moves |
| `src/app/(app)/inventory/products/[id]/edit/page.tsx` | New: today's form, Delete, "← Back to the product" |
| `src/app/(app)/inventory/products/[id]/product-stock.tsx` | New: the "Stock in every place" and "Latest stock moves" cards |
| `src/app/(app)/inventory/products/product-form.tsx` | After saving an existing product, go to its page; Cancel goes there too |
| `src/lib/stock.ts` | `loadMovements` takes a product; new `loadProductStock` |
| `src/lib/stock-rules.ts` | New pure `placeTotals` |
| `supabase/migrations/<time>_product_moves.sql` | `stock_movement_list(p_limit, p_location, p_product)` |
| `supabase/checks/pglite-run.mjs` | Checks for `p_product` |
| `src/app/(app)/inventory/stock/page.tsx`, `stock-workspace.tsx` | `?product=` filter, its chip, `?q=` |
| `src/lib/use-search-text.ts` | New: the search box's text, kept in `?q=` |
| Write-offs, Counts, Products, Categories, Sales, Branches, one branch, `branches/[id]/money.tsx` | Cards per the design's table |
| `src/lib/shop-bill-rules.ts` | New pure `pickBills` |
| `e2e/everything-opens.spec.ts` | New browser tests; `products`, `batches`, `costs`, `stock`, `shop-bills` specs that edit a product go to `…/edit` |

---

### Task T40: The product page reads; the form moves to Edit

**Files:**
- Modify: `src/app/(app)/inventory/products/[id]/page.tsx`, `src/app/(app)/inventory/products/product-form.tsx`, `src/messages/en.json`, `src/messages/ne.json`
- Create: `src/app/(app)/inventory/products/[id]/edit/page.tsx`
- Test: `e2e/everything-opens.spec.ts`; update the product-editing steps in `e2e/products.spec.ts`, `batches.spec.ts`, `costs.spec.ts`, `stock.spec.ts`, `shop-bills.spec.ts`

**Interfaces:**
- Produces: route `/inventory/products/[id]/edit`; `ProductView` (already in `[id]/page.tsx`) shown to everyone with `products.view` or `products.edit`; new message keys `products.edit` ("Edit"), `products.backToProduct` ("Back to the product").

- [ ] **Step 1: Write the failing browser tests** in `e2e/everything-opens.spec.ts`:
  - `a product opens read-only for Prem Sir, with Edit`: open `/inventory/products/<id>` as Super Admin → no `input[name=name]`, the "Edit" link is visible, its `href` ends `/edit`; the cost shows in the sizes card.
  - `Edit opens the form; Save returns to the product`: click Edit → the form; change the description to `E2E desc <suffix>` → Save → URL is `/inventory/products/<id>` (no `/edit`) and the description shows.
  - `no Edit for people who can only view`: as staff with `products.view` only → no Edit link; going to `…/edit` shows the no-access text and no form.
  - `Delete is on the edit page only`: the product page has no Delete button; `…/edit` has it.
- [ ] **Step 2: Run them** — `pnpm test:e2e e2e/everything-opens.spec.ts --project=laptop`. Expected: FAIL (editors land in the form; `/edit` is 404).
- [ ] **Step 3: Move the form.** `edit/page.tsx` holds what the `canEdit` branch of `[id]/page.tsx` renders today (form, `BatchesCard`, `DeleteProduct`), with a back link to `/inventory/products/<id>` (`text.backToProduct`) and the existing no-access box when `!canEdit`. `[id]/page.tsx` always renders `ProductView` + `BatchesCard`, and an Edit link (pencil, `secondaryButton` look, at the title's right) when `canEdit`. Keep the "Added P0042" / photo / stock notices on the read-only page. Remove `ProductView`'s "readOnly" line for people who can edit.
- [ ] **Step 4: After save.** In `product-form.tsx`, when an existing product is saved, `router.push("/inventory/products/<id>")` in place of `router.refresh()`; its Cancel link goes to `/inventory/products/<id>` when editing (still `/inventory/products` when adding).
- [ ] **Step 5: Update the old specs** that open a product to change it: their `goto` becomes `…/<id>/edit`. Don't change what they assert.
- [ ] **Step 6: Run** `pnpm lint && pnpm exec tsc --noEmit && pnpm test` and `pnpm test:e2e e2e/everything-opens.spec.ts e2e/products.spec.ts e2e/batches.spec.ts e2e/costs.spec.ts e2e/stock.spec.ts e2e/shop-bills.spec.ts`. Expected: all pass (skips only where they skip today).
- [ ] **Step 7: Screenshots** (laptop, phone, Nepali) to the developer; commit on their OK: `feat: a product opens read-only; Edit has its own page`.

### Task T41: Stock in every place, latest moves, Stock for one product

**Files:**
- Create: `supabase/migrations/<time>_product_moves.sql`, `src/app/(app)/inventory/products/[id]/product-stock.tsx`
- Modify: `supabase/checks/pglite-run.mjs`, `src/lib/stock.ts`, `src/lib/stock-rules.ts` (+ `stock-rules.test.ts`), `[id]/page.tsx`, `src/app/(app)/inventory/stock/page.tsx`, `stock-workspace.tsx`, both message files
- Test: `e2e/everything-opens.spec.ts`

**Interfaces:**
- Consumes: T40's read-only page.
- Produces:
  - SQL `public.stock_movement_list(p_limit integer default 50, p_location uuid default null, p_product uuid default null)`; the old two-argument function is dropped, grants copied.
  - `loadMovements(limit = 50, place: PlaceChoice = "all", productId?: string): Promise<Movement[]>`
  - `placeTotals(places: { id: string; name: string }[], sizesByPlace: Map<string, { productId: string; onHand: number }[]>, productId: string): { id: string; name: string; onHand: number }[]` — one row per place, in `places` order, 0 where nothing; negatives count as they are.
  - `loadProductStock(productId: string): Promise<{ id: string; name: string; onHand: number }[]>` — `loadPlaces()` (on places only: the default place and showrooms that are on), `loadStockSizes(place.id)` for each, then `placeTotals`. `// shortcut: one stock_sizes call per place; one query when there are many showrooms.`
  - Stock page address: `?place=<id>&product=<id>` (keeps `show` and `q`).

- [ ] **Step 1: Failing PGlite checks** at the end of `pglite-run.mjs`, in `check("stock_movement_list for one product", …)`: with two products (the existing Harpic `prod` with `S1`/`S2`, plus a second product with one size and one `in` line), `stock_movement_list(50, null, prod)` returns only Harpic's lines; `stock_movement_list(50, $place, prod)` only that place's; `stock_movement_list(50)` returns every line (the same count as before the migration); a role without `stock.view`/`stock.move` gets 0 rows.
- [ ] **Step 2: Run** (see the file's header) — Expected: FAIL (function has no third argument).
- [ ] **Step 3: Write the migration**: copy the latest `stock_movement_list` from `20261210090149_stock_counts.sql`, add `and (p_product is null or p.id = p_product)`; `drop function public.stock_movement_list(integer, uuid)` first; `revoke … from public, anon; grant … to authenticated` on `(integer, uuid, uuid)`.
- [ ] **Step 4: Run the checks** — Expected: all old checks and the new ones pass.
- [ ] **Step 5: Failing unit tests** in `stock-rules.test.ts`: `placeTotals` adds a product's sizes per place (10 + 5 → 15), keeps a place with nothing as 0, ignores other products, keeps the order of `places`.
- [ ] **Step 6: Implement** `placeTotals`, `loadProductStock`, and the `productId` argument of `loadMovements` (`p_product` only when given). Run `pnpm test` — PASS.
- [ ] **Step 7: Failing browser tests**: `stock in every place adds up and opens Stock for one product` (make an `E2E` product, put 7 in Company, send 3 to an `E2E` showroom: product page shows Company 4, showroom 3, Total 7; click "3" → URL has `place=<showroom>&product=<id>`, only that product's rows, the chip shows its name; ✕ → all products); `latest moves open their slip` (click the `TR…` link → the transfer page); `no stock parts without See stock` (staff with `products.view` only: neither card, no stock numbers in the page text); `a product with nothing in shows 0s and "No stock moves yet"`; `?product=not-a-uuid on Stock shows every product`.
- [ ] **Step 8: Build** `product-stock.tsx` (two cards side by side from `md`, stacked on a phone, per the drawings; each place row is a whole-row link to `/inventory/stock?place=<id>&product=<productId>`; moves: up to 10 rows, each linking its sale, purchase bill, transfer, write-off or count, as the Stock page's moves list does; "See all" → `/inventory/stock?place=all&product=<id>` when `all` is a choice there, else the default place). Show it in `[id]/page.tsx` only when `canSeeStock()`. On the Stock page read `product` (ignore it unless `isUuid` and found), narrow the sizes, piles and `loadMovements(20, place.id, product)`, and show a chip "Only: <name>" with a ✕ link that drops `product`.
- [ ] **Step 9: Run** lint, `tsc`, `pnpm test`, the PGlite checks and `pnpm test:e2e e2e/everything-opens.spec.ts e2e/stock.spec.ts e2e/transfers.spec.ts` — all pass.
- [ ] **Step 10: Push the migration to the test database** only with the developer's OK; screenshots; commit on their OK: `feat: a product's stock in every place and its latest moves`.

### Task T42: Cards that filter and cards that open

**Files:**
- Modify: `inventory/write-offs/page.tsx`, `inventory/counts/page.tsx`, `inventory/products/page.tsx`, `inventory/categories/page.tsx`, `sales/page.tsx`, `branches/[id]/page.tsx`, `branches/[id]/money.tsx`, `src/lib/shop-bill-rules.ts` (+ test), message files if a new hint is needed
- Test: `e2e/everything-opens.spec.ts`

**Interfaces:**
- Produces: `pickBills<T extends { stillOwed: number; lateDays: number; state: string; createdAt: string }>(bills: T[], show: "owing" | "late" | "month" | null, monthStartKey: string, keyOf: (iso: string) => string): T[]` in `shop-bill-rules.ts`; `MoneyCards` takes `hrefs: { owing: string; late: string; month: string }` and `active: "owing" | "late" | "month" | null`.
- Address values: Write-offs and Counts `?show=approved|refused` (beside the existing `pending` / `open` / `waiting`); a shop's page `?bills=owing|late|month`.

- [ ] **Step 1: Failing unit tests** for `pickBills`: `owing` keeps bills with `stillOwed > 0`; `late` keeps `lateDays > 0`; `month` keeps not-cancelled bills on or after the month's start key (the same rule `MoneyCards` uses today for "Bought this month"); `null` keeps all; an unknown value is treated as `null` by the page (not by this function).
- [ ] **Step 2: Implement `pickBills`**; run `pnpm test` — PASS. Make `MoneyCards`' own month and late numbers use it, so card and list always agree.
- [ ] **Step 3: Failing browser tests**: `Refused filters write-offs and Back keeps it` (two `E2E` write-offs, refuse one: click Refused → only it, card has `aria-current`; click again → both; filter, open the row, Back → still filtered); the same for Counts' Approved; `a shop's Late card shows only late bills` (use `shop-bills.spec`'s helpers for a late bill and a paid one); `Sales Total opens Bills with the same period and place` (URL has the same `period` and `place`, the bills total equals the card); `Products Stock value opens Stock`; `a branch's Items card opens its Stock`; `?show=nonsense on Write-offs shows all`.
- [ ] **Step 4: Wire every card** in the design's table ("New" rows only). Filtering cards: `href` toggles the value (the active card's `href` drops it), `active`, `hint={active ? showAllAgain : showOnly}`. Opening cards: `href` with the same filters the page has (Sales → `/sales/bills?period=…&place=…&person=…`, only the ones set). Plain cards are left without `href`. Write-offs and Counts: "Approved" and "Refused" filter to this month, as the cards count.
- [ ] **Step 5: Run** lint, `tsc`, `pnpm test`, and `pnpm test:e2e e2e/everything-opens.spec.ts e2e/write-offs.spec.ts e2e/counts.spec.ts e2e/shop-bills.spec.ts e2e/sales-dashboard.spec.ts e2e/branches.spec.ts` — all pass.
- [ ] **Step 6: Screenshots; commit on OK:** `feat: every card filters its list or opens one`.

### Task T43: Back keeps the search

**Files:**
- Create: `src/lib/use-search-text.ts`
- Modify: `inventory/products/product-browser.tsx`, `inventory/products/product-table.tsx` (only if its search box is the list's search), `inventory/stock/stock-workspace.tsx` (the list search at its `query` state), `suppliers/supplier-list.tsx`, `branches/shop-list.tsx`
- Test: `e2e/everything-opens.spec.ts`

**Interfaces:**
- Produces: `useSearchText(): [string, (text: string) => void]` — starts from `?q=` (`useSearchParams`), and on change writes `q` with `window.history.replaceState` (kept, other params untouched; empty text removes `q`). Filtering stays in the browser as today.

- [ ] **Step 1: Failing browser test** `search survives Back on Products, Stock, Suppliers and Branches`: for each list type a word that matches one `E2E` row, open that row, press Back → the box still holds the word and the list is still narrowed. Plus: open `/suppliers?q=E2E` directly → the box is filled.
- [ ] **Step 2: Run** — FAIL (the boxes come back empty).
- [ ] **Step 3: Write `useSearchText`** and swap each list's `useState("")` for it. No debounce: `replaceState` adds no history entry.
- [ ] **Step 4: Run** lint, `tsc`, `pnpm test`, `pnpm test:e2e e2e/everything-opens.spec.ts e2e/product-list.spec.ts e2e/stock.spec.ts e2e/purchases.spec.ts e2e/branches.spec.ts` — all pass.
- [ ] **Step 5: Screenshots; commit on OK:** `feat: Back keeps the search on every list`.

### Task T44: Full check, guide, and going live

**Files:**
- Modify: the user guide (English and Nepali: "Products" — Edit is a button; a card can be tapped to show only those), `docs/HANDOFF.md`, `tasks/todo-phase-2.md`, `docs/requirements-2026-12-15-connected-system.md` (step 2 done; the Dashboard rows it lists as missing were already done)

- [ ] **Step 1: Full check:** `pnpm lint`, `pnpm exec tsc --noEmit`, `pnpm test`, the PGlite checks, `pnpm build`, the **whole** `pnpm test:e2e` (about 45 minutes, in the background). Expected: 0 failed; any failure is explained or fixed.
- [ ] **Step 2: Click-through on the test database**, laptop and 360px phone, English and Nepali: every "New" card in the design's table, a product as Prem Sir and as view-only staff, Back after a search. No sideways scrolling.
- [ ] **Step 3: Commit the docs** on the developer's OK.
- [ ] **Step 4: Going live, each only with the developer's OK in chat:** back up the real database (as before step A, to `~/Backups/pasalpal-real-<date>-before-product-moves`); `supabase db push --dry-run` lists exactly the one migration; push it; fast-forward `phase-2-everything-opens` into `main`; push `main` as `himavolt3569-design`; check https://pasalpal.com `/api/health` and that `/inventory/products/<id>/edit` sends a logged-out visitor to login.
