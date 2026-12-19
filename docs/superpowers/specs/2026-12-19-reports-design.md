# Reports: short design (for approval)

Written 2026-12-19. Replaces the "Coming soon" on Reports → Overview (`src/app/(app)/reports/page.tsx`).

## What Prem Sir gets

**Reports → Overview** becomes a page of cards. Each card shows one headline number and opens its report. A person sees only the cards their permissions allow, the same rules the rest of the app already uses.

| Card | Headline number | Report page shows | Who sees it | Data (already exists) |
|---|---|---|---|---|
| Sales | This month's sales | Sales by day / week / month, by place, by kind (counter, shop, agent), with a bar chart | `sales.view_all` (or own sales with `sales.view_own`) | `sales_summary()` |
| Profit by product | This month's profit | Each product: sold, cost, profit, margin | Cost viewers only (Prem Sir) | `profit_by_product()` |
| Stock value | Stock at cost today | By place and category, at cost | Cost viewers only (Prem Sir) | `stock_piles()` + costs |
| Shops owe | Total owed, and how much is 60+ days late | Each shop: owed, split 0–30 / 31–60 / 60+ days | Shop money viewers | `shop_bill_balances()` |
| Supplier dues | Total we owe suppliers | Each supplier: owed | Purchase permission | `supplier_balances` view |
| Agent money | Cash agents still hold | Opens the existing Agent money page | As today | existing page |
| Expiry | Batches expiring in 30 days | Opens the existing Expiry page | As today | existing page |
| Price list | — | Opens the existing page | As today | existing page |

Every new report page has: **From / To** dates (BS or AD, per the person's display choice; default this month), a **Place** filter where it makes sense, **Print** (clean A4 print, no menu) and **Export (CSV)** for Excel.

## Calls I made

1. **Read-only, no migration** if the existing functions give what's needed. If `sales_summary()` can't split by kind (counter / shop / agent), I add that with one small read-only migration and tell you before it goes anywhere.
2. **Every number comes through the person's own login** (never the secret key), so the database's own permission checks decide what anyone sees. Hiding a card is just tidiness, not the protection.
3. **CSV export is a server route that runs the same query with the same login**, so it can never show more than the page. Cells starting with `= + - @` get a leading `'` so Excel can't run them as formulas.
4. **Accounting and Customers stay "Coming soon"** for now; they come after Reports if you want them before the dashboards.
5. Agents and shop logins don't see Reports (their menus don't have it, as today).

## Order of work (each one tested on the test database)

1. Overview cards + Sales report + the shared From/To, Print and CSV pieces.
2. Profit by product + Stock value.
3. Shops owe (by age) + Supplier dues.
4. e2e test for each page and a permission test (a staff member without the permission gets nothing, page or CSV). Then it can go live.
