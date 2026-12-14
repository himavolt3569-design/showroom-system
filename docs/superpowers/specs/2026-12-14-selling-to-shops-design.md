# Selling to shops (Phase 2, step A): design

- **Date:** 2026-12-14. **Status:** approved by the developer, 2026-12-14.
- **Drawings:** [PasalPal Selling to shops drawings](https://claude.ai/artifact/VFPwBxBC2MvpRYmNRF25rP), approved 2026-12-14. They are the mockup for these screens.
- **Rules it follows:** [SPEC-draft.md](../../SPEC-draft.md) section 3; Prem Sir's answers in [client-questions-2026-12-13.md](../../client-questions-2026-12-13.md), with the "if unsure" default where he hasn't answered.
- **How to read it:** a point marked **(D)** was decided by the developer. One marked **(my call)** was not asked about one by one; it was listed for the developer, who approved the whole design.

## Why

Prem Sir wants to sell to external shops, and wants agents as soon as possible. Agents will make the same bills on their phones, so the bill, the shop's price and the baki have to exist first. Today a shop is only a name and a phone number, and every sale must be paid in full.

**Success:** the office sells 10 Harpic to "Sharma Kirana" at the shop's price, part cash and part baki. Company has 10 fewer, both papers print, the shop's page shows what it owes, a later payment lowers it, and a bill over the shop's limit is stopped.

## Goals

- A bill for a shop, at the shop's price, paid now, later, or part of each.
- A Bill and a Delivery Slip on A4.
- Each shop's page shows what it owes, which bills are late, and every payment.
- "Sold" and "Received" are never mixed up on any page.

## Not now

- Agents, their bag, their cash and commission (steps B and C). A bill only has a place for an agent's name.
- Shop logins and "I received it". Returns of single items. Offers ("buy 10, get 1 free").
- Advance payments **(D)**. Typed prices or discounts on a shop bill **(D)**. Rupee prices for one shop only **(D)**.
- Cheaper prices for a full carton. VAT on shop bills. Statements to print. A bell alert for each late bill. Writing off money a shop never pays.

## Must not happen

- A shop's baki is counted as money received.
- A shop gets credit that nobody switched on, or goes over its limit without a name recorded.
- A counter salesman sells at shop prices.
- An old bill changes because a price, percentage, number of days or shop's name changed.
- Money a shop paid disappears when a bill is cancelled.
- The counter starts behaving differently.

## Approaches

1. **A shop bill is a sale with a shop on it (picked by the developer, 2026-12-13).** It goes in the `sales` table, so the Dashboard, profit, best sellers, stock and cancelling work from one list. Cost: every page that reads "paid" from a sale must learn that a shop bill may not be.
2. **Separate tables for shop bills.** Dropped: every report would add up two lists.
3. **A transfer slip with a bill on top.** Dropped: sold goods would still count as company stock.

Inside the first approach, **which bill a payment pays is worked out each time, not saved (my call).** Every payment is saved once, against the shop. The rules under "Payments" then say what each bill still owes. If a bill or payment is cancelled, nothing has to be moved, so the bills and the shop's total can't disagree.

## The shop's price

Worked out for each size, first match wins **(D)**:

1. The **rupee price for shops** typed on the size. The same for every shop, and it also beats a shop's own percentage.
2. MRP minus **the shop's own percentage**, if it has one.
3. MRP minus the **normal percentage**: 25% until it is changed.

Harpic, MRP Rs 200: normally Rs 150; for a shop with its own 28%, Rs 144; with a typed price of Rs 155, Rs 155 for everyone.

- Never above MRP. A size with no MRP needs a typed price; without one it shows on the bill screen as "No shop price" and can't be added.
- The counter's quantity prices ("2 for Rs 280") are not used.
- Worked out to the paisa, not rounded to a rupee **(my call)**: MRP Rs 199 at 25% is Rs 149.25.
- The bill keeps the MRP, the price and where the price came from.
- **Where it is set:** the normal percentage on Settings → General; a shop's own on its page; the rupee price on the product form, under the size's "More".

## What people see

**New bill** (`/sales/shop/new`), opened by **New bill** on a shop's page or **Sell to a shop** on the Sales page. It works on a laptop and a phone.

```
New bill for a shop
Shop   [ Sharma Kirana            v ]   Owes Rs 3,000 · limit Rs 20,000
       ! Rs 3,000 is 15 days late
Items  [ scan or type a name        ]
  pic  Harpic · 500 ml    MRP 200   Rs 150  x [10]   Rs 1,500
Goods taken by  [ Ram, driver       ]  (optional)
                                     Total     Rs 1,500
Paid now   Cash [ 500 ]  + another way   Baki  Rs 1,000
                                     [ Save and print ]
```

- Only external shops that are on can be picked.
- Goods always leave **Company**. Batches are picked as at the counter: a scanned label first, then first-expiring first. **Expired goods are never sold to a shop (my call).**
- If the shop has money on its account, the screen shows it and takes it off what is left to pay.
- Baki is whatever isn't paid. The button is blocked, with the reason beside it, when the shop has no credit or the bill goes over its limit.

**The papers**, A4, through the print window, in the person's language with BS dates:

| | Bill | Delivery Slip |
|---|---|---|
| Top | Company name, address, phone, PAN; bill number and date; shop's name, owner, address, phone, PAN | The same |
| Each item | MRP, shop's price, quantity, total | Quantity only, **no prices** |
| Bottom | Total, paid now, baki, "Pay by" date | Number of pieces, "Goods taken by" |
| Sign | For the company, for the shop | Given by, received by |

- Saving prints two copies of each, and each can be printed again later, marked COPY.
- The bill's "Paid now" and "Baki" stay as they were when it was made, so a reprint matches the signed paper. Later payments are on the screen only **(my call)**.
- Numbers come from the same `S0001…` list as the counter. The slip carries its bill's number **(my call)**.
- **An accountant must check the Bill before the first real one.** If he wants a separate list of numbers, that changes before going live.

**An external shop's page** (`/branches/<id>`) replaces "Bills and credit come next" with:

- Number cards: **Owes**, **Late** (red), **Credit left**, **Bought this month**. When we owe the shop, the first card says so, with **Give money back**.
- Buttons: **New bill** and **Take payment**.
- **Bills:** number, date, items with pictures, total, still owed, and Paid / Part paid / Baki / Late / Cancelled.
- **Payments:** date, amount, how, who took it, and Cancel with a reason.
- **Price and credit:** own percentage; credit on or off, limit, days.

**The Branches list** shows what each external shop owes, with the late part in red, and a **Shops owe us** card that filters to those shops.

## Payments

- **Ways to pay:** cash, cheque, bank, eSewa, Khalti. A cheque can have its number typed. The counter keeps its four ways.
- **Paid while making a bill:** goes to that bill **(D)**, up to what is left after any money on the shop's account.
- **Paid later:** the office types the amount, way and date (today or earlier). It pays the **oldest bill first (D)**. More than the shop owes is refused **(D)**.
- **A cheque counts as received when it is entered.** If it bounces, the payment is cancelled with a reason **(my call)**.
- **A wrong payment** is cancelled with a reason, never edited, and the shop owes it again.
- **A cancelled bill's money stays on the shop's account (D):** it goes to the other unpaid bills, oldest first, then to the next bill by itself. What is left over shows as "We owe this shop".
- **Give money back** records the amount and how, never more than we owe the shop. A payment can't be cancelled if its money has already been given back; the give-back is cancelled first.

**What a shop owes** = its bills − its payments + money given back, leaving out cancelled ones.

## Credit

- Off for every shop until it is switched on with a limit and days. When switching it on, the days box starts at 30.
- **The limit stops a bill** when some of it is left as baki and the shop would then owe more than its limit. Someone with "Manage shop credit" can tick **Allow over the limit**, and the bill records who. With credit off there is no tick: credit must be switched on first.
- **A late shop gets a red warning, and the bill is still allowed (D).**
- **Late:** money is still owed on a bill after its days have passed. A 30-day bill may be paid up to and on the 30th day after it was made. Each bill keeps the days it was made with.
- A bill paid in full is always allowed, also for a late shop, one over its limit, or one with credit off.
- **A shop that is switched off** can't get new bills, but its payments can still be taken **(my call)**.

## Cancelling a bill

As for a counter sale: the whole bill, once, with a reason. The goods return to Company. The money follows the rule above.

## Sold and received (D)

Sales and profit count on the day the goods go out. Money counts on the day it comes in.

| Page | Change |
|---|---|
| Dashboard `/` | Total Sales and Profit include shop bills. The Customers card ("Coming in Phase 2") becomes **Shops owe us**, with the late part |
| Sales `/sales` | The four cards are Total Sales, **Received**, **Shops owe us** and Profit; the Bills and Pieces counts move to the Bills page (drawings). **Payment Methods adds up money received**, so it matches Received and not Total Sales, and gains Cheque |
| Bills `/sales/bills` | Shop bills show the shop's name and their state. A filter: All / Counter / Shops |
| One bill `/sales/S0001` | What is still owed, the two papers to print again, who allowed it over the limit |
| Bell, daily summary | "Sold Rs 5,000 · Received Rs 2,000". A day with payments but no sales gets one too |
| Best sellers, categories, profit by product | Include shop bills; nothing to change |

- **Received** = counter payments (cancelled sales left out, as today) + shops' payments − money given back.
- Shop payments count under **Company** when a place is picked, and under whoever took them when a person is picked **(my call)**.

## Who can do what (D)

| Action | Needs | On from the start for |
|---|---|---|
| Make a shop bill, print both papers | **"Sell to shops"** (new, `shops.sell`) | Manager |
| Take a later payment | "Collect cash" (`cash.collect`) | Manager, Accountant |
| Credit on/off, limit, days, allow over the limit | **"Manage shop credit"** (new, `shops.credit`) | Nobody but Super Admin |
| Normal percentage, a shop's own, rupee prices | "Change prices" (`prices.edit`) | Unchanged |
| Cancel a bill or payment, give money back | "Cancel sales" (`sales.cancel`) | Manager |
| See cost and profit | Super Admin | Unchanged |

- Anyone with "Sell to shops", "Collect cash" or "Manage shop credit" can open external shops and read all their bills and payments. So can "Cancel sales" and "See everyone's sales" **(my call)**. The shop's papers and details are still edited only with "Add and edit shops".
- The **Agent** role loses "Collect cash" and gets neither new permission until step B.
- Every rule is checked in the database, not only on the screen.

## Database (three migrations, one for each task that can be tested alone)

- **`sales`** gains `shop_id`, `agent_id` (always empty until step B), `credit_days`, `due_on`, `over_limit_by`, `delivered_by`, `from_account_paisa` (money already on the shop's account that this bill used, so a reprint matches the signed paper), and the shop's address and PAN as they were. The shop's name and phone go in `customer_name` and `customer_phone`. All are empty on a counter sale.
- **`sale_items`** gains `mrp_paisa` and `price_from` (`typed` | `shop` | `normal`), for shop bills only.
- **`shop_payments`** (new): shop, kind (`payment` | `given_back`), the bill it was made with (if any), date, amount, method, reference, note, who and when, and one cancel with a reason. Records, so never edited or deleted, like `supplier_payments`.
- **`sale_payments`** stays for the counter only.
- **`shops`** gains `price_pct`, `credit_on`, `credit_limit_paisa`, `credit_days`. **`product_variants`** gains `shop_price_paisa` (never above MRP; needs "Change prices"). **`company_settings`** gains `shop_pct`, default 25.
- **Saving twice makes one:** the screen gives each bill and payment its id, so pressing Save again after the internet drops finds the first one.
- **`save_shop_bill(p)`** works out every price, total, batch and limit itself, and refuses with `price_changed` when the screen was out of date. It locks the shop first, so two bills at once can't both fit under the limit. **`save_sale()` is not touched.**
- Functions to take and cancel a payment, give money back, set a shop's credit, set its percentage, and set the normal percentage. `cancel_sale()` also locks the shop.
- One function gives each shop's and each bill's balance, and every page uses it.
- `sales_summary()` and the bell's summary learn Received.

## Checks

- **SQL checks:** each price rule, with and without an MRP; each row of "Who can do what"; oldest first; money paid with a bill; a cancelled bill's money going to other bills, the next bill and back to the shop; every refusal; late on the right day; two bills at once; bills never change after a price, days or name change; Received against Total Sales; an external shop still has no stock.
- **The counter's own checks pass unchanged.**
- **e2e:** the Success story on a laptop and a phone; cancel and bill again; both papers.
- **By eye:** every page in "Sold and received", in English and Nepali, at 360px and on a laptop.
- The real database gets the migration only after a backup and the developer's yes.

## Waiting on others

| What | Who | If no answer |
|---|---|---|
| What the bill must show while not VAT registered, and if one list of numbers is fine | Accountant | No real bill is made |
| Company name, address, phone, PAN | Prem Sir | No real bill is made |
| The normal percentage (question 2) | Prem Sir | 25% |

## Left to the builder

- Reuse the counter's item search and scanning, the supplier payment panel, the A4 print way of the price list, and the bill list rows.
- New tables follow "Rules for new tables" in [HANDOFF.md](../../HANDOFF.md). Nepali for every new word; both guides get a "Selling to shops" part.
