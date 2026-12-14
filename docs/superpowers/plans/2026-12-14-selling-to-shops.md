# Selling to Shops Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The office sells goods to an external shop at the shop's price, for cash or baki, prints a Bill and a Delivery Slip, and sees what every shop owes.

**Architecture:** A shop bill is a row in `sales` with a `shop_id`, so stock, profit, best sellers and cancelling work as they are. Shops' money goes in a new `shop_payments` table; which bill a payment pays is worked out by one database function and never saved. The database works out every price, total and limit itself.

**Tech Stack:** Next.js 16.5, React 19, Tailwind 4, Supabase (Postgres, RLS), Vitest, PGlite checks, Playwright. No new packages.

**Spec:** [2026-12-14-selling-to-shops-design.md](../specs/2026-12-14-selling-to-shops-design.md). **Drawings:** [PasalPal Selling to shops drawings](https://claude.ai/artifact/VFPwBxBC2MvpRYmNRF25rP); they are the mockup for every screen here.

## Global Constraints

- Read the matching guide in `node_modules/next/dist/docs/` before writing Next.js code.
- Every word on screen is in both `src/messages/en.json` and `ne.json`, in simple English and Nepali.
- Every date goes through `src/lib/dates.ts`; every dropdown is `src/components/select.tsx`. Printed papers always use BS.
- Money is whole paisa. Percentages are % of MRP, 0 or more and under 100, at most 2 decimals; the normal one starts at 25.
- Every Server Action checks the permission itself; the database checks it again.
- **`save_sale()` and the counter's screen are not changed.** `sales.spec` and `counter.spec` pass without edits to what they expect.
- An external shop never gets a stock place. Goods for shops leave the default place ("Company").
- Records (bills, payments) are never edited or deleted: one cancel, with a reason.
- Nothing goes to `main` before T39. Commits, pushes and every migration push (test database too) need the developer's OK. Commit each task after they have clicked through it.
- Tests use the test database only. Test shops are named `E2E …` with a per-run suffix.
- Test values: Harpic with MRP Rs 200 → Rs 150 at 25%, Rs 144 at 28%; MRP Rs 199 → Rs 149.25.

## Review Focus

1. **Save is pressed, the internet drops, Save is pressed again:** one bill or payment, not two (T33, T35).
2. **Two people bill the same shop at the same moment:** together they can't pass its limit (T35).
3. **A price or percentage changes while a bill is open:** refused with the new prices shown, and the items stay on the screen (T35).
4. **A long bill:** 40 items print over several pages, the column names repeat, and no row or signature box is cut in two (T36).
5. **A cheque bounces after its money already paid several bills:** cancelling it makes those bills owed again, with their own "pay by" dates (T33).

## Files

| File | What it holds |
|---|---|
| `supabase/migrations/<time>_shop_prices.sql` | T32: percentages, rupee price, credit, permissions, who reads shops |
| `supabase/migrations/<time>_shop_bills.sql` | T33: bills, payments, balances |
| `supabase/migrations/<time>_received.sql` | T38: Received in `sales_summary()` and the bell |
| `supabase/checks/pglite-run.mjs` | SQL checks, added at the end |
| `src/lib/shop-bill-rules.ts` + `.test.ts` | Pure rules: price, totals, limit, which bills a payment pays |
| `src/lib/shop-bills.ts` | Server loaders: items for a shop, balances, a shop's bills and payments |
| `src/app/(app)/sales/shop/new/` | `page.tsx`, `bill-form.tsx`, `actions.ts`: the new bill |
| `src/components/shop-papers.tsx` | The two papers and printing them |
| `src/app/(app)/branches/[id]/` | `money.tsx` (cards, bills, payments), `payment-dialog.tsx`, `price-credit.tsx`, `actions.ts` |
| `e2e/shop-bills.spec.ts`, `e2e/test-rows.ts` | The browser checks and their clean-up |

Three migrations, one for each task that can be tested by itself; all three go to the real database together in T39.

---

### T32: Prices, credit and permissions in the database

**Files:**
- Create: `supabase/migrations/<time>_shop_prices.sql` (`pnpm supabase migration new shop_prices`), `src/lib/shop-bill-rules.ts`, `src/lib/shop-bill-rules.test.ts`
- Modify: `supabase/checks/pglite-run.mjs`, `src/lib/permission-rules.ts` and its test, both message files (`permissions`, `records.fields`)

**Interfaces, produced:**
- Columns: `company_settings.shop_pct numeric(5,2) not null default 25`; `shops.price_pct numeric(5,2)` (null = the normal one), `shops.credit_on boolean default false`, `shops.credit_limit_paisa bigint`, `shops.credit_days integer` (1–365); `product_variants.shop_price_paisa bigint` (over 0, never above MRP when there is one; allowed without an MRP). Credit on needs a limit over 0 and days. The four `shops` columns are only for external shops.
- `shop_price(p_mrp bigint, p_typed bigint, p_shop_pct numeric, p_normal_pct numeric) returns bigint` (null = no shop price).
- `set_normal_shop_pct(p_pct numeric)`, `set_shop_pct(p_shop uuid, p_pct numeric)` (null = back to normal): need `prices.edit`. `set_shop_credit(p_shop uuid, p_on boolean, p_limit_paisa bigint, p_days integer)`: needs `shops.credit`; switching off keeps the limit and days.
- `may_see_shop_money() returns boolean`: any of `shops.sell`, `cash.collect`, `shops.credit`, `sales.cancel`, `sales.view_all`.
- Errors: `not_allowed`, `bad_pct`, `bad_credit`, `shop_gone`, `not_external`.
- Permissions `shops.sell` ("Sell to shops", on for Manager) and `shops.credit` ("Manage shop credit", on for nobody), group `sales`, phase 1. `cash.collect` becomes phase 1 and is off for the Agent role.
- TypeScript:

```ts
export type PriceFrom = "typed" | "shop" | "normal";
export function shopPrice(mrp: number | null, typed: number | null, shopPct: number | null, normalPct: number): { price: number; from: PriceFrom } | null;
```

- [ ] **Step 1: Write the failing unit tests:**

```ts
it("the typed price wins, then the shop's percentage, then the normal one", () => {
  expect(shopPrice(20000, 15500, 28, 25)).toEqual({ price: 15500, from: "typed" });
  expect(shopPrice(20000, null, 28, 25)).toEqual({ price: 14400, from: "shop" });
  expect(shopPrice(20000, null, null, 25)).toEqual({ price: 15000, from: "normal" });
});
it("keeps the paisa, and 0% is a real percentage", () => {
  expect(shopPrice(19900, null, null, 25)?.price).toBe(14925);
  expect(shopPrice(20000, null, 0, 25)).toEqual({ price: 20000, from: "shop" });
});
it("no MRP needs a typed price", () => {
  expect(shopPrice(null, null, 28, 25)).toBeNull();
  expect(shopPrice(null, 9000, null, 25)).toEqual({ price: 9000, from: "typed" });
});
```

- [ ] **Step 2:** Run `pnpm test shop-bill-rules` (FAIL), write `shopPrice` with whole-number arithmetic (percent × 100), run again (PASS).
- [ ] **Step 3: Write the failing SQL checks:**

```js
await check("shop prices: the same answers as shopPrice() in the app", async ({ q }) => {
  const price = async (...a) => { const v = (await q("admin", `select public.shop_price($1, $2, $3, $4) as p`, a))[0].p; return v === null ? null : Number(v); };
  ok("typed wins", (await price(20000, 15500, 28, 25)) === 15500);
  ok("the shop's own", (await price(20000, null, 28, 25)) === 14400);
  ok("the normal one", (await price(20000, null, null, 25)) === 15000);
  ok("paisa kept", (await price(19900, null, null, 25)) === 14925);
  ok("0% is the shop's own", (await price(20000, null, 0, 25)) === 20000);
  ok("no MRP, no typed price", (await price(null, null, 28, 25)) === null);
});
```

  And, in the same style, one `check` for each:
  - **Who:** `manager` can't call `set_shop_credit`, `set_shop_pct` or `set_normal_shop_pct` until given the permission (`grant()` helper), `admin` can; the Agent role has none of `shops.sell`, `shops.credit`, `cash.collect`; `manager` has `shops.sell`; `accountant` has `cash.collect`.
  - **Bad values:** 100, −1 and 25.555 give `bad_pct`; credit on with limit 0, no limit, 0 days or 366 days gives `bad_credit`; a showroom gives `not_external`; a shop price above MRP is refused; a shop price without "Change prices" gives `prices_not_allowed`.
  - **Reading:** `accountant` reads external shops but no showroom and no `shop_documents`; `store` reads no shop.
  - **Log:** each setting is in `audit_log` with who did it.
- [ ] **Step 4:** Run them (commands at the top of the file). Expected: the 854 old checks pass, the new ones fail.
- [ ] **Step 5: Write the migration.** `variant_check()` also guards `shop_price_paisa` with `may_set_prices()`; `save_product()` (latest in `20261209064741_stock.sql`) saves it beside `price_paisa`, only with "Change prices"; repeat any column grant that lists `price_paisa`. A second select policy on `shops` lets `may_see_shop_money()` read rows with `kind = 'external'`.
- [ ] **Step 6:** Run the SQL checks. Expected: `0 failed`.
- [ ] **Step 7:** Add the permissions to `permission-rules.ts` (after `shops.manage`), its test and both message files; add the new columns to `records.fields`. Run `pnpm test && pnpm lint`. Expected: all pass.
- [ ] **Step 8:** Show the dry run for the **test** database; push it there with the developer's OK. Commit: `feat: shop prices and credit in the database (T32)`.

---

### T33: Bills, payments and balances in the database

**Files:**
- Create: `supabase/migrations/<time>_shop_bills.sql`
- Modify: `supabase/checks/pglite-run.mjs`, both message files (`records.tables`, `records.fields`), `src/app/(app)/settings/records/page.tsx` (a label for `shop_payments`, as `sale_payments` has)

**Interfaces:**
- Consumes: T32's `shop_price()`, credit columns, `may_see_shop_money()`.
- Produces:
  - `sales` gains `shop_id`, `agent_id` (always null until step B), `credit_days`, `due_on`, `over_limit_by`, `delivered_by` (≤80), `from_account_paisa`, `customer_address`, `customer_pan`. All null on a counter sale. On a shop bill `shop_id`, `credit_days`, `due_on` and `from_account_paisa` are set, and the shop's name and phone are copied to `customer_name` and `customer_phone`.
  - `sale_items` gains `mrp_paisa` and `price_from`.
  - `shop_payments`: `id, shop_id, kind ('payment'|'given_back'), sale_id (the bill it was made with), paid_on, amount_paisa, method ('cash'|'cheque'|'bank'|'esewa'|'khalti'), reference (≤60), note (≤300), created_at, created_by, cancelled_at, cancelled_by, cancel_reason`.
  - `shop_bill_items(p_shop uuid)`: the columns of `counter_items()` at the default place, with the shop's price in `price_paisa` (null = no shop price), plus `price_from`; `qty_prices` always `[]`. Also lists sizes that have no counter price. Needs `shops.sell`.
  - `save_shop_bill(p jsonb) returns jsonb {id, code, total_paisa}`; `p`: `{id, shop_id, lines: [{variant_id, qty, batches?}], payments: [{method, amount_paisa, reference?}], expected_total_paisa, expected_account_paisa, delivered_by?, note?, allow_over_limit?}`. Needs `shops.sell`.
  - `save_shop_payment(p jsonb) returns uuid`; `p`: `{id, shop_id, paid_on, amount_paisa, method, reference?, note?}`. Needs `cash.collect`. `give_money_back(p jsonb) returns uuid`, same `p`, needs `sales.cancel`.
  - `cancel_shop_payment(p_id uuid, p_reason text)`: needs `sales.cancel`; for either kind.
  - `shop_bill_balances(p_shop uuid default null)`: `sale_id, shop_id, still_owed_paisa, due_on, late_days` for each live bill. `shop_balances(p_shop uuid default null)`: `shop_id, owes_paisa, late_paisa, account_paisa` for each external shop. Both need `may_see_shop_money()`.
  - Errors, beyond `save_sale()`'s own: `shop_gone`, `shop_off`, `no_shop_price`, `overpaid`, `account_changed`, `no_credit`, `over_limit` (detail = paisa over), `no_over_limit`, `over_owed` (detail = what is owed), `over_account`, `future_date`, `given_back`, `not_external`.

**How balances work** (the one rule every page uses):
1. A payment made with a bill pays that bill, while the bill is live.
2. Everything else is the **pool**: payments with no bill, plus payments whose bill was cancelled, minus money given back. Cancelled payments and give-backs don't count.
3. The pool pays live bills by `created_at`, oldest first. What is left is `account_paisa`.
4. A bill is late when it still owes and `nepal_today() > due_on`; `late_days = nepal_today() - due_on`.

- [ ] **Step 1: Write the failing SQL checks.** Setup: credit on for "Sharma Kirana" (limit Rs 20,000, 30 days), S2 with MRP Rs 200, 40 pieces in the default place. Write these helpers first: `shopSetup(q)` → `{ shop, place }`; `shopBill(q, who, shop, { qty, total, pay = [], account = 0, ...rest })` → the function's answer; `payShop(q, who, shop, paisa, over = {})`; `saleRow(q, id)`; `stockAt(q, place, variant)`; `balance(q, shop)` → `{ owes, late, account }` and `owed(q, saleId)`, as numbers, read as `admin`.

```js
await check("shop bill: 10 Harpic, part cash, part baki", async ({ q }) => {
  const { shop, place } = await shopSetup(q);
  const b = await shopBill(q, "manager", shop, { qty: 10, total: 150000, pay: [{ method: "cash", amount_paisa: 50000 }] });
  const s = await saleRow(q, b.id);
  ok("total at the shop's price", Number(s.total_paisa) === 150000 && s.customer_name === "Sharma Kirana" && !s.vat_charged);
  ok("stock left Company", (await stockAt(q, place, S2)) === 30);
  ok("owes the rest", (await balance(q, shop)).owes === 100000);
  await payShop(q, "manager", shop, 60000);
  ok("a later payment lowers it", (await balance(q, shop)).owes === 40000);
});
await check("oldest bill first; a cancelled bill's money stays", async ({ q }) => {
  const { shop } = await shopSetup(q);
  const a = await shopBill(q, "manager", shop, { qty: 2, total: 30000 });
  const b = await shopBill(q, "manager", shop, { qty: 4, total: 60000, pay: [{ method: "cash", amount_paisa: 20000 }] });
  await payShop(q, "manager", shop, 40000);
  ok("30,000 to the first, 10,000 to the second", (await owed(q, a.id)) === 0 && (await owed(q, b.id)) === 30000);
  await q("manager", `select public.cancel_sale($1, 'Got 1, not 2')`, [a.id]);
  ok("its money moves to the other bill", (await owed(q, b.id)) === 0 && (await balance(q, shop)).account === 0);
  await q("manager", `select public.cancel_sale($1, 'All wrong')`, [b.id]);
  ok("then waits on the account", (await balance(q, shop)).account === 60000);
  const c = await shopBill(q, "manager", shop, { qty: 5, total: 75000, account: 60000 });
  ok("the next bill uses it", (await owed(q, c.id)) === 15000 && Number((await saleRow(q, c.id)).from_account_paisa) === 60000);
});
```

  And, in the same style, one `check` for each:
  - **Saved twice (Review Focus 1):** the same `id` sent again returns the same code, and leaves one bill, one set of stock lines and one payment; the same for `save_shop_payment`. The same `id` for another shop gives `not_allowed`.
  - **Bounced cheque (Review Focus 5):** one cheque pays two bills; cancelled, both owe their full amount again with their own `due_on`.
  - **Credit:** credit off with baki → `no_credit`; credit off but paid in full → saved; limit exactly reached → saved; 1 paisa over → `over_limit`, detail `1`; `allow_over_limit` by `manager` → `no_over_limit`, by `admin` → saved with `over_limit_by`; a tick that wasn't needed leaves `over_limit_by` null.
  - **Late:** with `due_on` today → not late; yesterday → `late_days` 1 and in `late_paisa`; changing the shop's days changes neither. A late shop's new bill is saved.
  - **Refusals:** a showroom → `not_external`; a switched-off shop → `shop_off` for a bill, but a payment is taken; no shop price → `no_shop_price`; only expired stock → `expired`; 41 of 40 → `not_enough`; old total → `price_changed`; old account money → `account_changed`; paid more than is left → `overpaid`; payment over what is owed → `over_owed`; tomorrow's date → `future_date`; giving back more than the account → `over_account`; cancelling a payment whose money was given back → `given_back`.
  - **Who:** `store` can do none of it; `accountant` takes a payment but can't make a bill or cancel; a person with only "Make sales" can't make a shop bill; `store` reads no `shop_payments` and no shop's sales.
  - **Old bills stay:** after changing the MRP, both percentages and the shop's name, the bill's row and items are the same as before.
  - **Final:** updating or deleting a `shop_payments` row as the owner is refused; cancelling twice → `already_cancelled`.
  - **The counter:** a plain `save_sale()` leaves every new column null.
- [ ] **Step 2:** Run them. Expected: the old ones pass, the new ones fail with `function public.save_shop_bill(jsonb) does not exist`.
- [ ] **Step 3: Write the migration.**
  - Lock order, the same everywhere: the shop's row (`for update`), then sizes, then sales. `cancel_sale()` (latest in `20261212100000_one_company_stock.sql`) reads the sale's `shop_id` and locks the shop before the sale.
  - In `save_shop_bill()`, look up `p.id` right after the shop lock: found for this shop → return it unchanged.
  - Pick batches exactly as `save_sale()` does, without its expired-with-a-reason part. Copy that block; don't move it out of `save_sale()`.
  - `baki = total − from_account − paid now`. `due_on = nepal_today() + credit days`, or today when credit is off, so a bounced payment is late the next day.
  - `shop_payments` gets the `purchase_is_final` kind of trigger, `audit_row('all', 'id')`, no-truncate, and a read policy on `may_see_shop_money()`.
  - A second read policy on `sales`: `shop_id is not null and may_see_shop_money()`. Items follow by their own policy.
- [ ] **Step 4:** Run the SQL checks. Expected: `0 failed`.
- [ ] **Step 5:** Add the message keys; run `pnpm test && pnpm lint`. Expected: all pass.
- [ ] **Step 6:** Dry run, then push to the **test** database with the developer's OK. Commit: `feat: shop bills and payments in the database (T33)`.

---

### T34: Setting prices and credit

**Files:**
- Create: `src/app/(app)/branches/[id]/price-credit.tsx`, `src/app/(app)/branches/[id]/actions.ts`, `e2e/shop-bills.spec.ts`
- Modify: `src/lib/shops.ts`, `src/lib/products.ts`, `src/lib/validation/product.ts` and its test, `src/app/(app)/inventory/products/product-form.tsx` and its action, `src/app/(app)/settings/page.tsx` and `actions.ts`, `src/app/(app)/branches/page.tsx`, `src/app/(app)/branches/[id]/page.tsx`, `src/components/shell/nav.ts` and its test, both message files

**Interfaces, produced:**

```ts
// shops.ts
export type Shop = { /* as today, plus: */ pricePct: number | null; creditOn: boolean; creditLimit: number | null; creditDays: number | null };
export const canSeeShops: () => Promise<boolean>;      // "Add and edit shops", or may_see_shop_money()
export const normalShopPct: () => Promise<number>;     // read once per request
// shop-bill-rules.ts
export function checkPct(text: string): number | null;  // "28", "27.5"; null when bad
export function checkCredit(limit: string, days: string): { limit: number; days: number } | null; // limit in paisa
// branches/[id]/actions.ts
export async function saveShopPct(shopId: string, pct: number | null): Promise<ShopMoneyResult>;
export async function saveShopCredit(shopId: string, on: boolean, limit: number | null, days: number | null): Promise<ShopMoneyResult>;
export type ShopMoneyResult = { ok: true } | { ok: false; reason: ShopMoneyFail; detail: number | null };
```

`ShopMoneyFail` is the database's error names from T32 and T33 in camelCase, plus `failed`, mapped as `REASONS` does in `pos/actions.ts`. Each has its own sentence in both message files.

- [ ] **Step 1:** Write the failing unit tests: `checkPct("27.5")` is `27.5`, `"0"` is `0`, and `"100"`, `"-1"`, `"25.555"`, `""` give `null`; `checkCredit("20,000", "30")` is `{ limit: 2000000, days: 30 }`, and `("0", "30")`, `("20000", "0")`, `("20000", "366")` give `null`; `checkProduct` takes a shop price with no MRP, and gives `badShopPrice` for `0` and `shopPriceAboveMrp` above the MRP. Run (FAIL), write them, run again (PASS).
- [ ] **Step 2:** Product form: **Price for shops (optional)** under the size's **More**, with the hint "Empty: 25% off MRP, Rs 105. Every shop pays this price.", worked out with `shopPrice`. The fold opens by itself on its two problems. Disabled without "Change prices", as the other prices are.
- [ ] **Step 3:** Settings → General: the **Shop prices** card, shown to anyone with "Change prices", also when the rest of the page is hidden from them.
- [ ] **Step 4:** An external shop's page: the **Price and credit** card and its dialog. The price half is open to "Change prices", the credit half to "Manage shop credit"; the card itself to everyone who opens the page. First time on, days start at 30 and the limit is empty.
- [ ] **Step 5:** Open Branches to `canSeeShops()` people: in `nav.ts`, `branches` gets `shops.manage` and the five keys of `may_see_shop_money()`. People without "Add and edit shops" see external shops only, with no Add, Edit, papers or Switch off.
- [ ] **Step 6: e2e**, laptop: `Prem Sir sets a shop's price and credit` (28%, Rs 20,000, 30 days; the card shows them after a reload; credit on with an empty limit is refused and keeps what was typed). `a price for shops on a product` (saved, and above MRP refused). `an accountant opens a shop but can't change it`.
- [ ] **Step 7:** Run `pnpm lint && pnpm test && pnpm test:e2e shop-bills.spec branches.spec products.spec --project=laptop`. Expected: all pass.
- [ ] **Step 8:** Screenshots (laptop, phone, Nepali), the developer's OK, commit: `feat: set prices and credit for shops (T34)`.

---

### T35: Making a bill for a shop

**Files:**
- Create: `src/lib/shop-bills.ts`, `src/app/(app)/sales/shop/new/{page,bill-form}.tsx`, `src/app/(app)/sales/shop/new/actions.ts`
- Modify: `src/lib/shop-bill-rules.ts` and its test, `src/app/(app)/branches/[id]/page.tsx` (**New bill**, orange), `src/app/(app)/sales/page.tsx` (**Sell to a shop**), `e2e/shop-bills.spec.ts`, `e2e/test-rows.ts`, both message files

**Interfaces:**
- Consumes: `matchCode`, `addScan`, `setLineQty`, `usableQty` from `sale-rules.ts`; the camera and scan parts of `src/components/scanner/`; `Shop`.
- Produces:

```ts
// shop-bill-rules.ts
export const SHOP_METHODS = ["cash", "cheque", "bank", "esewa", "khalti"] as const;
export type ShopMethod = (typeof SHOP_METHODS)[number];
export type ShopItem = CounterItem & { priceFrom: PriceFrom | null }; // null: no shop price, can't be added
export type ShopMoney = { owes: number; late: number; account: number };
export function billMoney(total: number, paidNow: number, money: ShopMoney, credit: { on: boolean; limit: number | null }):
  { fromAccount: number; left: number; baki: number; owesAfter: number; block: null | { reason: "overpaid" | "noCredit" | "overLimit"; by: number } };
// shop-bills.ts
export async function loadShopItems(shopId: string): Promise<ShopItem[]>;
export async function loadShopMoney(shopId: string): Promise<ShopMoney & { lateDays: number; lateCode: string | null }>;
// actions.ts
export async function saveShopBill(p: ShopBillPayload): Promise<{ ok: true; code: string } | { ok: false; reason: ShopBillFail; detail: number | null; items: ShopItem[] | null; money: ShopMoney | null }>;
```

`ShopBillPayload` is `save_shop_bill()`'s `p` in camelCase, and `ShopBillFail` its error names in camelCase, plus `failed`.

- [ ] **Step 1: Write the failing unit tests:**

```ts
const money = { owes: 750000, late: 300000, account: 0 };
const credit = { on: true, limit: 2000000 };
it("what isn't paid is baki, and adds to what the shop owes", () => {
  expect(billMoney(445000, 145000, money, credit)).toEqual({ fromAccount: 0, left: 445000, baki: 300000, owesAfter: 1050000, block: null });
});
it("stops at the limit, not before it", () => {
  expect(billMoney(1250000, 0, money, credit).block).toBeNull();
  expect(billMoney(1332000, 0, money, credit).block).toEqual({ reason: "overLimit", by: 82000 });
});
it("a bill paid in full is always allowed", () => {
  expect(billMoney(445000, 445000, { ...money, owes: 9000000 }, credit).block).toBeNull();
  expect(billMoney(445000, 445000, money, { on: false, limit: null }).block).toBeNull();
  expect(billMoney(445000, 0, money, { on: false, limit: null }).block).toEqual({ reason: "noCredit", by: 445000 });
});
it("money on the account is used first", () => {
  const ours = { owes: 0, late: 0, account: 200000 };
  expect(billMoney(420000, 220000, ours, credit)).toMatchObject({ fromAccount: 200000, left: 220000, baki: 0 });
  expect(billMoney(420000, 220001, ours, credit).block).toEqual({ reason: "overpaid", by: 1 });
});
```

- [ ] **Step 2:** Run `pnpm test shop-bill-rules` (FAIL), write it, run again (PASS).
- [ ] **Step 3:** Write the loaders. `loadShopItems` maps `shop_bill_items()` as `loadCounterItems` does, with `price: 0, priceFrom: null` when there is no shop price.
- [ ] **Step 4:** Write the page: `/sales/shop/new?shop=<id>`, needs "Sell to shops". Only external shops that are on are offered; a bad or switched-off `shop` opens with none picked. Changing the shop keeps the items and reloads their prices.
- [ ] **Step 5:** Write the form as drawn, laptop and phone. Sizes with no shop price show "No shop price" and can't be added; out-of-stock ones say so. **Allow over the limit** shows only to "Manage shop credit", only when the bill is over.
- [ ] **Step 6:** Write `saveShopBill`. The form makes the bill's `id` once (`crypto.randomUUID()`), and a new one only after a save that worked. On any refusal it sends back fresh items and money, and the lines stay. After saving, open `/sales/<code>?print=1`.
- [ ] **Step 7:** In `clearTestShops(db)`, before switching off: cancel live bills and payments of `E2E %` shops with reason "E2E cleanup", by direct update, as `clearTestSuppliers` does.
- [ ] **Step 8: e2e**, laptop and phone:
  - `the office sells 10 to a shop, part cash, part baki`: MRP Rs 200 → Rs 1,500, Rs 500 paid, Rs 1,000 baki; Company has 10 fewer.
  - `over the limit`: blocked with the amount over; Prem Sir ticks Allow and it saves; a manager sees no tick.
  - `a late shop` shows the red warning and still saves (make the old bill's `due_on` past by inserting it with the secret key).
  - `the price changes while the bill is open` (Review Focus 3): change the percentage by `rpc` between adding and saving; the new total shows, the items stay, and a second Save works.
  - `saved twice` (Review Focus 1): the request reaches the server but its answer is lost (`page.route`: `await route.fetch()`, then `route.abort()`); Save again opens the same bill, and the database has one.
  - `two bills at once` (Review Focus 2): two logged-in clients call `save_shop_bill` together with `Promise.all`, each inside the limit but not both; one saves, the other gives `over_limit`.
  - `a salesman` with only "Make sales" has no button, and the page says no access.
- [ ] **Step 9:** Run `pnpm lint && pnpm test && pnpm test:e2e shop-bills.spec counter.spec`. Expected: all pass.
- [ ] **Step 10:** Screenshots, the developer's OK, commit: `feat: make a bill for a shop (T35)`.

---

### T36: The two papers, and one bill's page

**Files:**
- Create: `src/components/shop-papers.tsx`
- Modify: `src/lib/sales.ts`, `src/app/(app)/sales/[id]/page.tsx`, `src/app/globals.css` (`#shop-print` beside the other print boxes), `e2e/shop-bills.spec.ts`, both message files

**Interfaces, produced:**

```ts
// sales.ts: SaleDetail gains
shop: null | {
  id: string; address: string | null; pan: string | null; owner: string | null; deliveredBy: string | null; dueOn: string;
  fromAccount: number; paidNow: { method: ShopMethod; amount: number }[]; bakiThen: number; // as on the signed paper
  stillOwed: number | null; lateDays: number; allowedByName: string | null;                 // today; null: may not see
};
// SaleLine gains mrp: number | null and priceFrom: PriceFrom | null
// shop-papers.tsx
export function ShopPapers(props: { sale: SaleDetail; company: Company; qrSvg: string; printFirst: boolean; lang: Lang; text: ShopPaperText }): JSX.Element;
```

- [ ] **Step 1:** `loadSale` fills `shop`. `paidNow` adds up the payments made with the bill **even if cancelled since**, and `bakiThen = total − fromAccount − paidNow`, so a reprint matches the signed paper. A counter sale has `shop: null`.
- [ ] **Step 2:** Write the papers as drawn: A4, black only, BS dates. The Bill shows "From the shop's account" when that isn't 0. The slip has no prices, MRP or totals in rupees. A company detail that isn't filled in is left out.
- [ ] **Step 3:** Long bills (Review Focus 4): the items are a real `<table>` whose `<thead>` repeats, and rows and the signature box have `break-inside: avoid`.
- [ ] **Step 4:** `?print=1` prints once by itself: 2 Bills and 2 Delivery Slips, not marked COPY; then the address loses `print`, so a reload doesn't print again. **Print bill** and **Print delivery slip** print one, marked COPY.
- [ ] **Step 5:** One bill's page for a shop: the shop's name as a link, state, still owed, "Pay by", who allowed it over the limit, MRP beside each price, the papers instead of the receipt. Cancel says the money paid stays on the shop's account. The counter's version of the page doesn't change.
- [ ] **Step 6: e2e:** `both papers` (stub `window.print`, count one call, check the numbers, and that the slip's text has no "Rs", "MRP" or price); `a reload doesn't print again`; `40 items` (make the PDF with `page.pdf()` in the laptop project: more than one page, and the last page holds both signature labels); `a reprint says COPY and keeps the old baki after a later payment`.
- [ ] **Step 7:** Run `pnpm lint && pnpm test && pnpm test:e2e shop-bills.spec sales.spec`. Expected: all pass, `sales.spec` unchanged.
- [ ] **Step 8:** Show the developer both papers as PDF, in English and Nepali. After their OK, commit: `feat: the bill and delivery slip for shops (T36)`. **Give them the Bill for the accountant now:** the answer is needed by T39.

---

### T37: What a shop owes

**Files:**
- Create: `src/app/(app)/branches/[id]/money.tsx`, `src/app/(app)/branches/[id]/payment-dialog.tsx`
- Modify: `src/lib/shop-bills.ts`, `src/lib/shop-bill-rules.ts` and its test, `src/app/(app)/branches/[id]/{page,actions}.ts(x)`, `src/app/(app)/branches/{page,shop-list}.tsx`, `src/components/number-card.tsx` (tone `red`), `src/app/globals.css` (its three colours: `danger-bg`, a step darker, and a dark red of at least 4.5:1), `e2e/shop-bills.spec.ts`, both message files

**Interfaces, produced:**

```ts
// shop-bill-rules.ts
export type BillState = "paid" | "part" | "baki" | "late" | "cancelled";
export function billState(b: { total: number; stillOwed: number; lateDays: number; cancelled: boolean }): BillState; // late beats part and baki
export function paysBills(amount: number, bills: { code: string; stillOwed: number }[]): { code: string; pays: number; left: number }[]; // bills oldest first; only those it reaches
// shop-bills.ts
export type ShopBill = { id: string; code: string; createdAt: string; dueOn: string; items: ItemPreview[]; total: number; stillOwed: number; lateDays: number; state: BillState };
export type ShopPayment = { id: string; kind: "payment" | "given_back"; paidOn: string; amount: number; method: ShopMethod; reference: string | null; note: string | null; billCode: string | null; byName: string | null; cancelReason: string | null; cancelled: boolean };
export async function loadShopBills(shopId: string): Promise<ShopBill[]>;        // newest first
export async function loadShopPayments(shopId: string): Promise<ShopPayment[]>;  // newest first
export async function loadBalances(): Promise<Map<string, ShopMoney>>;           // every shop
// actions.ts
export async function takePayment(p: ShopPaymentPayload): Promise<ShopMoneyResult>;
export async function giveMoneyBack(p: ShopPaymentPayload): Promise<ShopMoneyResult>;
export async function cancelShopPayment(id: string, reason: string): Promise<ShopMoneyResult>;
```

`ShopPaymentPayload` is `save_shop_payment()`'s `p` in camelCase.

- [ ] **Step 1:** Write the failing unit tests: `paysBills(500000, [{ code: "S0018", stillOwed: 300000 }, { code: "S0027", stillOwed: 450000 }])` is `[{ code: "S0018", pays: 300000, left: 0 }, { code: "S0027", pays: 200000, left: 250000 }]`, and `300000` reaches only S0018. `billState`: nothing owed → `paid`; part owed → `part`; all owed → `baki`; any owed and late → `late`; cancelled → `cancelled`. Run (FAIL), write them, run again (PASS).
- [ ] **Step 2:** Write the cards, bills and payments as drawn. Late is a red card only when something is late; otherwise it is the sage card with Rs 0. With money on the account, the first card becomes "We owe this shop" with **Give money back**.
- [ ] **Step 3:** Write the payment dialog (a bottom sheet on a phone): amount, way, cheque number for a cheque, date (today or earlier), and which bills it pays, live, from `paysBills`. **Give money back** is the same dialog without that box. Like a bill, each has one `id` per opening.
- [ ] **Step 4:** Cancel on a payment asks for a reason with the existing `ReasonDialog`. Each button shows only with its permission.
- [ ] **Step 5:** Branches list: the **Owes us** column, "late" in red under it, "We owe …", and the **Shops owe us** card, which filters (`?show=owing`). The column and card show only to people who may see shops' money.
- [ ] **Step 6: e2e**, laptop and phone: `a later payment clears the oldest bill first` (the drawing's numbers: owes 7,500, pays 5,000, owes 2,500); `more than it owes is refused`, keeping what was typed; `a wrong payment is cancelled and owed again`; `a cancelled bill's money` (shows "We owe this shop", the next bill uses it, and the rest can be given back); `a switched-off shop` has no New bill but takes a payment.
- [ ] **Step 7:** Run `pnpm lint && pnpm test && pnpm test:e2e shop-bills.spec branches.spec`. Expected: all pass.
- [ ] **Step 8:** Screenshots, the developer's OK, commit: `feat: what each shop owes, and its payments (T37)`.

---

### T38: Sold and received

**Files:**
- Create: `supabase/migrations/<time>_received.sql`
- Modify: `supabase/checks/pglite-run.mjs`, `src/lib/{sales,dashboard-rules,alert-rules,alerts}.ts` and their tests, `src/app/(app)/sales/{page,dashboard-ui,sale-ui}.tsx`, `src/app/(app)/sales/bills/page.tsx`, `src/app/(app)/page.tsx`, `src/components/shell/notifications.tsx`, `e2e/shop-bills.spec.ts`, both message files

**Interfaces, produced:**
- `sales_summary()` keeps its parameters and gains `received`; `methods` now adds up money **received** in the period, with `cheque`. `received` is always the sum of `methods`.
- `alerts_for()` and `my_alerts()` gain `received_paisa bigint` (latest versions in `20261210090149_stock_counts.sql`).
- `SalesSummary` gains `received: number`; `methods` is `Partial<Record<ShopMethod, number>>`. `Alert` gains `received: number | null`. `SaleRow` gains `shopId: string | null` and `state: BillState | null` (null: may not see).

- [ ] **Step 1: Write the failing SQL checks**, as Super Admin:

```js
await check("sold on the day, received on the day the money comes", async ({ q }) => {
  const { shop } = await shopSetup(q);
  const b = await shopBill(q, "admin", shop, { qty: 10, total: 150000, pay: [{ method: "cash", amount_paisa: 50000 }] });
  await payShop(q, "admin", shop, 60000, { method: "cheque", paid_on: yesterday }); // yesterday and todayStart: Nepal time
  const s = await summary(q, "admin", todayStart);
  ok("sold today", Number(s.total) === 150000);
  ok("received today", Number(s.received) === 50000 && Number(s.methods.cash) === 50000 && !s.methods.cheque);
  await q("admin", `select public.cancel_sale($1, 'Wrong')`, [b.id]);
  const after = await summary(q, "admin", todayStart);
  ok("cancelled: not sold, but the money did come in", Number(after.total) === 0 && Number(after.received) === 50000);
});
```

  And: a cancelled counter sale counts in neither, as today; a give-back lowers `received` and its method; a cancelled payment isn't counted; with a place, shops' money is only under the default place; with a person, only under who took it; profit of a shop bill counts on its day; the bell's summary has both numbers, and a day with a payment but no sale gets one for Company.
- [ ] **Step 2:** Run (new ones FAIL), write the migration, run again: `0 failed`. Show the dry run and push it to the **test** database with the developer's OK (the e2e in Step 6 needs it).
- [ ] **Step 3:** Unit tests first: `methodShares` lists five ways in `SHOP_METHODS` order, leaves Cheque out when it is 0, and gives a minus amount 0% width; `toAlert` reads `received_paisa`.
- [ ] **Step 4:** The pages, as drawn. Sales: Total Sales, Received, **Shops owe us** (today, with the late part), Profit. People who may not see shops' money keep the Bills card in that place. Bills: a filter All / Counter / Shops (`?kind=`), the shop's name and state on each row; its cards already hold Bills and Pieces. Dashboard: the Customers card becomes **Shops owe us** (to `/branches?show=owing`), and stays as it is for people who may not see it.
- [ ] **Step 5:** The bell: "Sold Rs 5,000 · Received Rs 2,000"; with no bills that day, "Received Rs 2,000".
- [ ] **Step 6: e2e:** `sold and received differ by the baki` (on Sales, for today and this shop's numbers before and after; Payment Methods adds up to Received); `the bills filter`; `the dashboard card opens the shops that owe`.
- [ ] **Step 7:** Run `pnpm lint && pnpm test && pnpm test:e2e shop-bills.spec sales.spec sales-dashboard.spec dashboard.spec alerts.spec`. Expected: all pass. A spec may change only where it names the Sales page's Bills or Pieces card, or the Customers card.
- [ ] **Step 8:** Screenshots, the developer's OK, commit: `feat: sold and received are two numbers (T38)`.

---

### T39: Check everything and go live

**Files:** Modify `docs/guide-for-prem-sir.md`, `docs/guide-for-prem-sir-ne.md`, `docs/HANDOFF.md`, `tasks/todo-phase-2.md`

- [ ] **Step 1:** Click through the Success story and every page in the design's "Sold and received" table, in English and Nepali, at 360px and on a laptop. Look for a wrong total, a long shop name that breaks a row, and sideways scrolling.
- [ ] **Step 2:** Run `pnpm lint && pnpm test && pnpm build`, the SQL checks, and the whole `pnpm test:e2e`. Expected: no failures.
- [ ] **Step 3:** A code review of the whole branch; fix what is real.
- [ ] **Step 4:** Add "Selling to shops" to both guides, with the exact words on screen. The developer reads the Nepali.
- [ ] **Step 5:** **The accountant has checked the Bill**, and what they asked for is in. Without it the pages may go live, but Prem Sir is told to make no real shop bill yet.
- [ ] **Step 6:** Go live, each step with the developer's OK: back up the real database; show the dry run of the three migrations; push them; merge into `main` and push. Check `/api/health`, and whether Vercel promotes it by itself.
- [ ] **Step 7:** On the live site the developer fills in the company details and the normal percentage, opens one shop, and makes **no** test bill (bills can't be deleted).
- [ ] **Step 8:** Update the handoff's six sections, then start step B (agents).
