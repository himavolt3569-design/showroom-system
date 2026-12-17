# PasalPal: a connected system

> **The goal in one line:** nobody should ever wonder *"Where do I click to see this?"* or *"Where is this product right now?"* Every number opens its list, every row opens its page, and every item can be traced.

|  |  |
|---|---|
| **Written** | 2026-12-15, by the developer (requirements) and the AI (current state and plan) |
| **Status** | **Requirements received. Not designed or built yet.** Nothing here changes T34 (prices and credit for shops) or the approved plan for selling to shops |
| **Next** | The developer decides the order (end of this file). Each step then gets a design, drawings and a plan before any code, as with every step so far |

---

## 0. Where the system stands today

**Live on https://pasalpal.com:** all of Phase 1 (T1–T25), branches (T26–T31), the discount box.
**Built, not live (test database only):** T32 and T33 (shop prices, bills and payments in the database), and **T34** (the screens to set them; waiting for the developer's OK to commit).
**Next in the approved plan:** T35 to T39, making bills for shops, the two papers, what each shop owes, and going live.

### What already works the way these requirements ask

| Requirement | Today | Where |
|---|---|---|
| Clicking a branch opens the branch, not its edit page | ✅ Done. Edit is its own button | `/branches/<id>`, `/branches/<id>/edit` |
| Pause / switch a branch off without losing its history | ✅ "Switch off" and "Switch on". Nothing is deleted | Branch page, bottom |
| A list of every bill, and one bill's full page | ✅ Bill number, date and time, place, items with pictures, qty, price, discount, VAT, total, payment ways, who sold it, cancel, print again | `/sales/bills`, `/sales/S0001` |
| One product catalogue for the whole company | ✅ With categories, sub-categories and brands. Each category opens its products | `/inventory/products`, `/inventory/categories/<id>` |
| Stock for each place, worked out from real stock lines | ✅ Every number is the sum of `stock_movements`, never typed | `/inventory/stock?place=…` |
| Stock transfers between places, with history | ✅ Slips (TR0001…), from and to, items, who and when; each one opens | `/inventory/transfers/<id>` |
| Scan a label to see what it is | ✅ Scanning a size or batch label opens a card: product, size, batch, expiry, stock | Top bar **Scan**, `/scan` |
| Printing barcode labels | ✅ A4 sheets and 58/80 mm rolls, product name and code on each | `/inventory/barcodes` |
| Permissions and the change log | ✅ Three layers (company switch, role, person); every change recorded with who and when | `/settings/permissions`, `/settings/records` |

### What is missing or only part done

| Requirement | Gap today |
|---|---|
| ~~**Every card and number opens something** (section 1, 9)~~ | ✅ **Done in step 2 ("Everything opens", T40–T44).** Every card was checked one by one (the design's table): a card that counts part of its list filters it, one that counts another page opens it, the rest are plain numbers. The Dashboard's Stock value, Stock and Profit already opened their pages |
| ~~**View and edit are two actions** (section 1, 5)~~ | ✅ **Done in step 2 (T40).** A product opens read-only for everyone; **Edit** (`/inventory/products/<id>/edit`) shows only with "Add and edit products" |
| **A branch dashboard** (section 2) | A showroom's page shows its details, stock numbers and last 5 slips. **Not yet:** its sales and bills, its staff, its stock movements, best sellers. An external shop's page gets bills and money in T35–T37 |
| ~~**Product page: stock in every branch** (section 5, 7)~~ | ✅ **Done in step 2 (T41).** "Stock in every place", each opening Stock for that place and product, and the latest stock moves |
| **Global inventory view by branch** (section 7) | The Stock page shows one place at a time. **Not yet:** all places side by side, "Total 50 · Kathmandu 20 · Pokhara 15 · Lalitpur 15", each number clickable |
| **Unit-level barcodes** (section 6, 8) | **Not built.** Today stock is counted **by quantity**, per size and batch. Labels identify a **size** or a **batch**, not one single unit. There is no "unit 002 is in Pokhara, sold" |
| **Transfers of named units; pending transfers** (section 8) | Transfers move quantities, and are done at once. **Not yet:** picking unit numbers, "pending until received" |
| **Staff by branch** (section 2) | Staff are not linked to a branch today |
| **Keep filters when going back** (section 10) | Most lists keep filters in the address, so Back works; not checked on every page |

### Where these requirements clash with what was agreed before

These need the developer's (or Prem Sir's) answer before anything is built. The AI's suggestion is first.

| # | Requirement | Clashes with | Suggestion |
|---|---|---|---|
| C1 | **Delete a branch** (section 2) | Rule since the start: **nothing is ever really deleted**, and branch names are never freed. Sales and stock lines point at the branch | Keep **Switch off** as "pause". Add **Remove**: hidden from lists, everything kept, can be brought back under Records → Deleted items. Asks first, and is refused while the branch has stock |
| C2 | **Billing, subscription and Pay Now** (section 3) | PasalPal is **Prem Sir's own system**. Nobody pays to add an item or switch on a feature. There is no subscription today | Leave it out, unless PasalPal is to be **sold to other businesses** (that would be a new phase). If the meaning is **shops paying Prem Sir**, that is T35–T37 (bills, payments, what each shop owes) |
| C3 | **Products and categories per branch** (section 2, 5) | Client, 2026-12-12: **one company stock, one catalogue**; "there won't be anything like showroom and main warehouse" | One catalogue for all; each branch **shows** its own stock of it, and opens products from there. No separate product lists per branch |
| C4 | **Branch-specific settings** (section 2) | Settings are for the whole company; each place has only its two switches (sells at the counter, charges VAT) | Show those switches on the branch's own page, with a link to Settings. Nothing more until Prem Sir asks |
| C5 | **"Generate a unique barcode for each unit"** (section 6) | Many items (Harpic, rice) are cheap and sold by the hundred: a label each would be slow and costly | **The developer's own answer (2026-12-15): both.** Products that need it are tracked one by one; the rest stay counted by quantity (below) |

---

## 1. Rules for the whole app

1. **Simple first.** Fewer steps, fewer boxes, no page that only looks good.
2. **Everything that shows a number or a record opens it.** A card opens its list with the right filter; a row opens its page; a stock number opens that branch's stock.
3. **Opening and editing are separate.** A click opens; only the **Edit** button or pencil edits.
4. **The same thing works the same way everywhere:** the same buttons, icons, words and places.
5. **Clickable things look clickable:** hover on a laptop, a clear button or arrow, a tooltip on every icon-only button.
6. **Every screen has its states:** loading, empty ("No bills yet"), saved, and a clear error that says what to do.
7. **Anything that can't be undone asks first.**
8. **Back keeps the filters and search** the person had.
9. **Works on a phone without making the laptop worse.**

### Where each thing leads (section 9 of the request)

| Click on | Opens | Today |
|---|---|---|
| A branch card or row | The branch's own dashboard | ✅ (the dashboard itself is thin) |
| A branch's Edit pencil | The branch's edit page | ✅ |
| A sales number | Sales, filtered to that period and place | Partly |
| A bills number ("31 bills") | `/sales/bills` with the same filters | Check |
| One bill | The bill's full page | ✅ |
| A product card or row | The product's page (read-only) | ❌ editors land in the form |
| A category | The category and its products | ✅ |
| A stock number | That branch's stock of that product | Partly |
| A barcode | The barcode's page | ❌ (a card today, no page) |
| A branch's share of a product | Its units (unit-tracked) or its stock lines (quantity) | ❌ |
| A transfer | The transfer slip | ✅ |
| A staff member | Their page | ✅ |

---

## 2. Branches (Super Admin)

**Clicking a branch** opens its dashboard. **Edit** is a separate button. ✅ already.

**The branch dashboard** shows, each part opening its full list filtered to this branch:

- **Overview:** sales today and this month, bills, profit (Prem Sir only), stock value.
- **Sales and bills:** the latest bills, "See all" opens `/sales/bills?place=…`.
- **Stock:** items, pieces, low, out (already there), and for unit-tracked products the units held here.
- **Movements:** transfers in and out (already there), stock in, write-offs, counts.
- **Staff:** people who work here (needs staff to be linked to a branch).
- **Its switches:** sells at the counter, charges VAT (see C4).
- **For an external shop:** its price and credit (T34), bills, payments and what it owes (T35–T37).

**Actions:** view, edit, switch off and on (pause), remove (see C1), send stock, open its counter. All behind permissions, all recorded in the change log. **Removing or switching off never deletes history.**

---

## 3. Payment and subscription

See **C2**. Not planned until the developer confirms who pays whom. If confirmed later, the rules from the request stand: show the amount before anything is charged, a clear **Pay now**, and clear "waiting", "paid" and "failed" states that update by themselves.

---

## 4. Bills

Already built: `/sales/bills` and each bill's page (section 0). To add:

- Every **bills number** on any page opens `/sales/bills` with the same filters (period, place, person, shop).
- **Download** a bill as a PDF, next to Print. Both follow the person's permissions.
- **Customer:** counter sales have no customer today (a walk-in). Shop bills (T35) carry the shop.

---

## 5. Products and categories

- **Product page, read-only by default**, for everyone. An **Edit** button opens the form for those allowed. *(The gap today.)*
- **On the product page:** picture, name, code (SKU), barcode, category and sub-category, MRP and counter price, the price for shops (T34), the cost (Prem Sir only), **total stock**, a **branch-by-branch table** (each number opens that branch's stock), **stock history**, and for unit-tracked products **its units**.
- **Categories:** each opens its products, with a count. Add, edit and remove are already there; check they look and work the same everywhere.

---

## 6. Barcodes: two ways to track (developer's answer, 2026-12-15)

**A product chooses how it is tracked**, on the product form:

| | **Counted by quantity** (the default, as today) | **Tracked one by one** (new, for products that need it) |
|---|---|---|
| For | Cheap items sold in numbers: Harpic, rice, soap | Costly or warranty items: a TV, a phone |
| The label | One code per size or batch, printed as many times as needed | **One code per unit**, each different |
| Stock | "Kathmandu has 20" | "Kathmandu has units 001–020" |
| Selling | Scan or pick; qty goes down | Scan **that unit**; it is marked sold |

**The barcode is a normal barcode.** It does not hold the branch. **Where a unit is lives in the database**, from its stock lines.

**For a unit-tracked product:**

- **Each unit has one record:** its code, its product and size, its batch, **where it is now**, and **its state** (in stock, sold, written off, sent to a shop).
- **A unit is in one place at a time.** The database refuses to put it in two.
- **Every move is recorded:** from, to, when, who and on which slip. Its page shows the whole trail.
- **Labels are printed when stock comes in:** "20 units → 20 labels, 001 to 020".
- **Stock numbers are the count of units**, never typed.

**A unit's page** (open it from a list or by scanning): code, product, code (SKU), where it is now, state, when it got there, where it was before, and every move with its slip.

**On the product's page:**

| Unit | Where it is | State |
|---|---|---|
| P0042-1-001 | Kathmandu Showroom | In stock |
| P0042-1-002 | Kathmandu Showroom | Sold (S0123) |
| P0042-1-003 | Pokhara Showroom | In stock |

**Open questions for the design step:** can a product switch from quantity to one by one when it already has stock (suggestion: only with no stock, or by labelling what is there in a count)? Do returns bring a unit back into stock? Does a shop bill (T35) sell named units?

---

## 7. One view of all stock (Super Admin)

A **"By branch"** view on the Stock page:

| Product | Total | Company | Kathmandu | Pokhara | Lalitpur |
|---|---|---|---|---|---|
| Samsung TV 43" | **50** | 0 | 20 | 15 | 15 |

- Filters: branch, product, category, low or out of stock.
- Every number opens **that branch's stock of that product**: its stock lines, and for unit-tracked products its unit list.
- Totals always come from the stock lines and units, never typed.

---

## 8. Transfers

Already built: from, to, items, quantities, a permanent slip, stock moved at once. To add:

- **Ask before sending:** "Send 20 items to Pokhara?"
- **Pick units by scanning** for unit-tracked products; a unit that isn't at the "from" place is refused.
- **Pending → received → cancelled:** stock leaves when sent and arrives when the branch confirms (today it arrives at once). *This changes how stock is counted in between ("on the way") and needs its own design.*

---

## 9. Permissions and records

Kept as today, and extended to everything new: every edit, removal, transfer, payment and branch switch is checked by a permission **in the database**, and recorded in the change log with who and when. Bills, stock lines and transfers are never changed or deleted; only cancelled, with a reason.

---

## 10. Suggested order

**The developer chose this order on 2026-12-15 ("shops first").** The clashes C1–C4 are still open: ask before step 3.

Each is one step with its own design, drawings, plan, tests and the developer's click-through, like steps A to C.

| # | Step | Why this order | Size |
|---|---|---|---|
| 1 | **Finish step A (T35–T39):** bills for shops, the two papers, what each shop owes, go live | Already approved and half built; Prem Sir asked to sell to shops | 5 tasks |
| 2 ✅ | **Done (T40–T44). "Everything opens":** every card and number clickable, read-only product page with an Edit button, product page with branch-by-branch stock, keep filters on Back | Small, safe, and fixes the most common "where do I click?" | Small |
| 3 | **Branch dashboard:** sales, bills, stock, movements and staff per branch; Remove (C1) | Builds on step 2's links | Medium |
| 4 | **All stock by branch** (section 7) | Uses the same stock lines | Small |
| 5 | **Unit-level tracking** (sections 6 and 8): one-by-one products, unit labels, unit pages, transfers by unit | The biggest change: new tables, labels, counter, transfers | Large |
| 6 | **Pending transfers** (section 8) | Changes how stock is counted on the way | Medium |
| — | Agents (step B) and agent money (step C) | Prem Sir asked for agents "asap"; fit them in where the developer decides | — |
| — | Payment and subscription | Only if C2 is confirmed | — |

---

*Source: the developer's message of 2026-12-15 ("Complete System Enhancement Requirements"), plus: "Make the barcode system unit-level for products that need individual tracking. For products that are managed only in bulk, support quantity-based stock tracking too."*
