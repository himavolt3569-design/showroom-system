# Shops and showrooms (Phase 2, part 1): design

- **Date:** 2026-12-12. **Status:** approved by the developer, 2026-12-12. Being built (tasks/todo-phase-2.md).
- **Drawings:** [PasalPal Branches drawings](https://claude.ai/artifact/HL8RzfcjgL9BBFC4oj4156), approved 2026-12-13. They are the mockup for these screens.
- **Rules it follows:** [SPEC-draft.md](../../SPEC-draft.md) sections 1–3 and 7; Prem Sir's answers 47, 48 and 54 in [client-answers-2026-12-04.md](../../client-answers-2026-12-04.md).

## Why

Prem Sir will send goods to his own showrooms and sell to external shops. Today the system knows one place, "Company", and no shops. Bills, credit (baki), shop logins and agents all need a shop to point to, so the shop list comes first.

**Success:** Prem Sir adds "Baneshwor Showroom", sends it 20 Harpic, opens the counter there and sells one. Company's stock is 20 lower, the showroom has 19, and his total stock value is right. The office adds "Sharma Kirana" with its owner and phone, and nothing about stock changes.

## Goals

- One **Branches** page with every own showroom and external shop.
- Own showrooms keep their own stock, receive it on a transfer slip and sell at the counter.
- External shops are on record, ready for bills and credit.

## Not now

- Selling to external shops, bills, delivery slips, credit (parts 2 and 3).
- Shop logins, cashiers, "I received it" (part 4). Agents, areas and routes (part 5).
- The mockup's map of Nepal, sales ranking page and Export Report.
- Tying a salesperson to one showroom. Anyone with "Make sales" can pick either place.
- PDF documents. A photo of the paper is enough for now.

## Must not happen

- An external shop's goods are counted in the company's stock or stock value.
- Goods go to an external shop without a bill.
- A showroom is switched off with stock still in it.
- A cashier at a showroom sells from Company's stock without noticing.
- An old bill or slip loses its place's name.

## Approaches

1. **One shop list, linked to a stock place (picked by the developer, 2026-12-12).** A new `shops` table holds both kinds. An own showroom also gets a row in `locations`; an external shop doesn't. Every page that reads places keeps working, and an external shop can't reach the stock numbers. Cost: a showroom's name and on/off switch live in two rows, kept the same by the database.
2. **Everything in `locations`.** One table, but every page and report must remember to leave external shops out; one miss makes the stock value wrong.
3. **Two separate lists.** Dropped: the Branches page, agents and reports would need everything twice.

## What people see

**Branches** (`/branches`, already in the menu; "Coming soon" until now)

```
Branches                                  [+ Add branch]
[All 3]  [Own showrooms 1]  [External shops 2]
photo  Baneshwor Showroom   Own showroom    98…   On
photo  Sharma Kirana        External shop   98…   On
```

- Number cards are filters, as on the Suppliers and Expiry pages. Branches that are off come last, marked "Off". A search box finds a name, owner or phone.

**Add / edit branch**

| In front | Under "More" |
|---|---|
| Type: two big boxes, Own showroom or External shop (can't change after saving) | Photo |
| Name | PAN / VAT number (9 digits) |
| Owner (external) or Manager (showroom) | Map location: "Use my location", or paste the two numbers from Google Maps |
| Phone | Note |
| Address | |

- **A small map (developer, 2026-12-13), under "More":** tap it to place the shop; it shows the pin for typed or found numbers too. Leaflet with OpenStreetMap's free map, colours softened. It is for placing one shop; the mockup's map of Nepal with all branches is still "Not now". **Since T29 (developer, 2026-12-13):** it drags and zooms, also with the mouse wheel; a search box above it finds a place by name (Photon, free, OpenStreetMap's names); and a branch's own page shows the same map, only to look at.

- **Must be filled in:** the name; for an external shop the owner and phone too (the phone will be its login in part 4).
- Names are unique among all branches, on or off, and can't be "Company".

**One branch** (`/branches/<id>`): the details, "Open in Google Maps", Edit, and Switch off / on.
- **Documents:** photos of papers, up to 10, each with a short name. They are added here, after the branch is saved (changed from the first draft, which had them in the form: a paper needs a saved branch to belong to, and one upload can carry 1 MB).
- **Own showroom** also shows its stock (items, pieces, low and out), its last slips, and two buttons: **Send stock** and **Open counter**.
- **External shop** says "Bills and credit come next."

**Stock Transfer** returns to the Inventory menu when there are two or more places. "Send stock" opens the form with Company → this showroom filled in. Only the company's own places are offered.

**Counter:** with two places, the place name is shown large at the top ("Selling from Baneshwor Showroom"). The name is itself the picker, and it takes the place of the page title (drawings, 2026-12-13). **The device remembers the last place used**, so a showroom's laptop opens on its own showroom. The printed receipt stays as it is.

**Other pages:** the place pickers on Stock, Dashboard, Sales, Write-offs and Counts come back by themselves with two places, and so do the Places switches in Settings. The Dashboard's "More branches come in Phase 2" line goes.

## Who can do what

| | See | Add and edit | Switch on / off |
|---|---|---|---|
| Own showroom | "Add and edit shops" | Super Admin | Super Admin |
| External shop | "Add and edit shops" | "Add and edit shops" | Super Admin |

- The Branches menu line shows only to those people. "Add and edit shops" loses its "Phase 2" tag. Managers have it by default.
- **The Agent role has it switched on today; this part switches it off** until part 5, because an agent may see only their own shops, and that rule isn't built yet.
- Sending stock still needs "Move stock"; selling still needs "Make sales".

## Switching off

- **External shop:** at once. It stays in the list, marked "Off", and can be switched on again.
- **Own showroom:** refused while it has stock, a write-off waiting or a stock count open; the message says which, with a link. Once off, it leaves the counter and the pickers. Old bills and slips keep its name. Cancelling an old bill puts the items back into Company, as today.
- There is no delete. A branch added by mistake is renamed or switched off.

## Database (one migration)

- **`shops`:** `kind` (`showroom` | `external`), `name`, `contact_name`, `phone`, `address`, `pan_vat`, `lat` / `lng`, `note`, `photo_path`, `is_active`, `location_id` (only and always for a showroom), and the usual who/when columns.
- **`shop_documents`:** shop, name, file. Removing one is a soft delete: it goes to Deleted items and can be restored.
- **`save_shop(p)`** and **`set_shop_active(id, on)`** check the rules above. Photos and documents are written directly, with the same rules in RLS. `save_shop` makes the showroom's `locations` row (kind `showroom`, sells at the counter) in the same step and keeps its name the same. Switching off sets that row's `deleted_at`, which every page already respects; switching on clears it.
- Both tables follow the T9 pattern: RLS, change log, tidy text.
- One private bucket, `shop-files`, for photos and documents. Pictures are made smaller in the browser first; papers are kept larger than photos so they can be read.
- `products`, `sales`, the ledger and the old retired "Showroom" are not touched.

## Checks

- **SQL checks:** each row of "Who can do what"; a showroom gets a place and an external shop doesn't; the name stays the same in both rows; every switch-off refusal; on again; an external shop changes no stock total; a slip can't go to an external shop.
- **e2e:** the Success story above; add an external shop; the counter remembers its place; a phone-width check. `transfers.spec.ts` is un-paused.
- **By eye with two places:** Counter, Stock, Dashboard, Sales, Write-offs, Counts, in English and Nepali, laptop and phone.
- The real database gets the migration only after a backup and the developer's yes.

## Left to the builder

- On an own showroom's page, **Send stock** is the one orange button and **Open counter** the plain one; Switch off has its own card at the bottom (drawings, 2026-12-13).
- Reuse the Suppliers pages, the transfer form (add `?to=`), the photo shrinker and the Product form's "More" fold.
- Nepali for every new word; both guides get a short "Branches" part.
