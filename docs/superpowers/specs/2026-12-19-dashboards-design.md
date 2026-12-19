# Richer dashboards (D1) — design

Date: 2026-12-19. Status: **approved by the developer, 2026-12-19.** Built as D1. Changes: the agent's shops bar is not late / late only (no paid part); Cash with agents shows only when the company has an agent.

The client wants "all the visual stuff". This adds charts and pictures to the
three home pages. **No migration, no new database function, no new permission:**
every number comes from loaders the pages already use or the Reports already
use, with the person's own login. If one turns out to need a migration, I stop
and ask.

Reused, not new: the line chart (`SalesChart`), the category donut
(`CategoryDonut`), the split bar (`SplitBar`), `lateGroup` (Reports), product
photos (`Photo` / `SupplierPhoto`). One new small piece: a plain **bar chart**
(SVG, same look as the line chart), used on the agent's and the shop's pages.

## 1. Prem Sir's Dashboard (`/`)

Keeps every box it has. Adds one row (each box only for people who may see it):

| Box | What it shows | Who | From |
|---|---|---|---|
| **Sales by category** | the donut, for the period and place picked | anyone who sees sales | `summary.categories` (already loaded) |
| **Money to collect** | shops owe, as a split bar: not late / 1–30 days / 31–60 / 60+ late; under it the 5 shops that owe most, each opening its page | shop-money switches (`canSeeShopMoney`) | `loadBalances()` (already loaded) + bill late days, as the Shops owe report does |
| **Cash with agents** | each agent's photo/initials, cash he holds, red when held longer than the warn days; opens Agent money | `cash.view_agents` | `loadBalances()` of agent-money |

## 2. The agent's Home

Adds, below "Today":

- **My last 7 days**: a bar chart of what he sold each day (Rs), today in green.
  From his own bills only (the same data as "Today").
- **My shops' money**: one split bar over all his shops: paid / not late / late
  (same colours as the shop app). Above "My shops", the list stays.
- **My bag as pictures**: the bag rows already show photos; no change.

## 3. The shop's Home (`/shop`)

Adds, after the "You owe" card:

- **Credit used**: a bar, used vs left of its credit limit (only when credit is on).
- **Bought each month**: a bar chart of the last 6 months' bill totals (Rs),
  from the bills it already sees (`myshop_bills`, not cancelled). Hidden when
  the Bills switch is off.

## Not doing (on purpose)

Counter / shop / agent split of sales (needs a migration); targets; anything
new for staff beyond what their switches already show; new Nepali words beyond
the box titles (the developer reads them once).

## Tests

Unit tests for the bar chart's maths and the 7-day / 6-month grouping; the
existing `dashboard`, `agents`, `shop-app` e2e files plus one check per new
box (shows for the right person, hidden for the wrong one). Screenshots:
laptop, phone, Nepali.
