# Everything opens: design

- **Written:** 2026-12-16, with the developer. Step 2 of the connected system ([requirements](../../requirements-2026-12-15-connected-system.md), section 10).
- **Status:** waiting for the developer's approval. No code before the plan is approved.
- **Drawings:** [PasalPal: everything opens](https://claude.ai/artifact/2oCKovLqs35wuavHpeT26y) (the product page on a laptop and a phone, a card that filters, Stock for one product).

## Why

Nobody should wonder "where do I click to see this?". Prem Sir should be able to check any number himself, without asking anyone. A number either opens the rows behind it or plainly isn't a button.

## Goals

1. **Cards.** A card that counts **part of the list under it** filters that list when clicked. Clicking it again shows all rows (the ring and tick `NumberCard` already has). A card that counts **the whole list** stays a plain number. A card that counts something **on another page** opens that page with the same filters.
2. **The product page opens for reading, for everyone.** The form moves to `/inventory/products/<id>/edit`, behind an **Edit** button that only people with "Edit products" see. Delete moves there too.
3. **The product page shows its stock in every place.** Each number opens the Stock page for that place, showing only this product. Under it: the product's latest stock moves, each opening its bill or slip.
4. **The Stock page can show one product** (`?product=<id>`): its stock rows and its stock moves list both narrow to that product. "See all" under the product's moves opens it.
5. **Back keeps the search.** The search boxes on Products, Stock, Suppliers and Branches write `?q=` into the address.

## Not in this step

A product's sales on its page; the all-branches Stock view (step 4); single units (step 5); the branch dashboard (step 3); a payments list behind "Received" and "Paid". **Anti-goal:** a card that looks clickable but shows a different number from its card when opened.

## Approaches (chosen by the developer, 2026-12-16)

| | Chosen | Not chosen |
|---|---|---|
| Product form | **Its own address `/inventory/products/<id>/edit`**, as branches do (`/branches/<id>/edit`). Back from the form returns to the product | One address with `?edit=1`: fewer links change, but Back flips between the view and the form, and the page code gets tangled |
| Card filters | **In the address (`?show=…`)**, filtered on the server, as Stock, Expiry, Counts and Branches already do. Back and a shared link keep the filter | Filtered in the browser only: feels instant, but Back loses the filter (breaks rule 8) |
| Search | **`?q=` in the address**, as the Products page's other filters already work | — |

## Every card, one by one

✅ = already works, left alone. **New** = this step.

| Page | Card | What a click does |
|---|---|---|
| Dashboard | all | ✅ (Customers waits for Phase 2) |
| Products | Total, No price, Low stock | ✅ |
| Products | Stock value | **New:** opens Stock |
| Categories | Products, Categories, Low stock | ✅ |
| Categories | Stock value | **New:** opens Stock |
| Stock | Low, Out, In | ✅ |
| Stock | Value | Plain (the whole list) |
| Expiry | all three | ✅ |
| Write-offs | Waiting | ✅ |
| Write-offs | Approved, Refused | **New:** `?show=approved`, `?show=refused` (this month, as the card counts) |
| Write-offs | Loss | Plain (Prem Sir; the money of the approved ones) |
| Counts | Open, Waiting | ✅ |
| Counts | Approved, Refused | **New:** `?show=approved`, `?show=refused` (this month) |
| Counts | Value | Plain |
| Suppliers | To pay | ✅ |
| Suppliers | Suppliers | Plain (the whole list) |
| Suppliers | Bought, Paid (this month) | Plain for now: the Purchase list has no month filter and there is no payments list (later) |
| Sales | Total, Bills | **New:** opens Bills with the same period, place and person |
| Sales | Owed | ✅ |
| Sales | Received, Profit, Average | Plain |
| Bills | all four | Plain (they count the list under them) |
| Branches | all four | ✅ |
| One branch | Low, Out | ✅ |
| One branch | Items, Pieces | **New:** open Stock for this place |
| A shop's money | Owes | **New:** `?bills=owing` shows only the bills still owed |
| A shop's money | Late (when something is late) | **New:** `?bills=late` |
| A shop's money | Bought this month | **New:** `?bills=month` |
| A shop's money | We owe this shop, Credit left, Late (nothing late) | Plain |
| Barcodes, a count's review, the price list | all | Plain (they count what is being worked on) |

A card that filters shows "Show only these" under its number, and "Show all again" when it is on (the words that exist already).

## The product page

```
← Products                                   [ Edit ✎ ]   (only with "Edit products")
Harpic 500ml                    P0042 · Cleaning › Toilet · Brand
[photo]  Sizes: as the read-only view today (MRP, counter price, shop price,
         barcode, low-stock level; cost for Prem Sir only)
Stock in every place                         Total 50
  Company stock        20  ›
  Kathmandu Showroom   15  ›   → /inventory/stock?place=<id>&product=<id>
  Pokhara Showroom     15  ›
Batches                                     (as today; add batch with "Move stock")
Latest stock moves (10)                      See all ›  → Stock, this product
  15 Dec  −10  Sold · S0042 ›
  14 Dec  +20  Stock in ›
  12 Dec  −5   Transfer TR0007 ›
```

- **Who sees what:** "Stock in every place" and "Latest stock moves" only for people who can see stock (`canSeeStock()`). Places come from `loadPlaces()`: the company stock and showrooms that are on (external shops hold no company stock). A place with 0 shows 0, so the list doesn't jump around. With more than one size: one row per place, with the total; each size's split shows on the Stock page it opens.
- **The form** (`…/edit`): exactly today's form, with "← Back to the product" and Delete at the bottom. Saving returns to the product page. People without "Edit products" who open `…/edit` see the "no access" box.
- **A new product** still lands on its page with "Added P0042" (now the read-only page).
- **Links that meant "edit":** anything pointing at the product to change it now points at `…/edit`. Lists, the Dashboard, scans and bills keep opening the product page.

## Constraints

- **One small migration, read-only** (found while planning): the database's stock-moves list (`stock_movement_list`) can't be narrowed to one product, so a product's latest moves could come back empty. It gets an optional product (`p_product`, empty by default); every page that uses it today gets exactly what it gets now. No table changes; everything else reads what exists.
- Permissions as today, checked on the server; costs never reach a browser that may not see them.
- English and Nepali for every new word; phone first (360px), no sideways scrolling.
- Follow the mockups' look; the product page has no client design, so it uses the existing cards and the read-only view's style.

## Left to the builder

- Where the filter for `?show=approved` lives in each page (copy `?show=pending` on Write-offs).
- The query for "this product's stock by place" (`loadStockSizes` per place, in `src/lib/stock.ts`).
- The exact Nepali, checked by the developer.
- Which e2e tests change: those in `products`, `batches`, `costs`, `stock` and `shop-bills` that open a product to edit it now go to `…/edit`.
