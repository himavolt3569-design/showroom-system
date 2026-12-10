# T19 Price list: design

- **Date:** 2026-12-10. **Task:** T19 in [tasks/todo.md](../../../tasks/todo.md) ("Shows image, name, MRP, price and discount. Downloads as PDF and Excel. Has a share link.").
- **Spec line:** "Price list table: image, name, MRP, price, discount. Download as PDF/Excel and share." ([SPEC-draft.md](../../SPEC-draft.md))
- **Decided with the developer** (2026-12-10, one question at a time): who it is for, where it lives, what each row shows, what Share does, the public link's behaviour and who controls it, how the PDF and the Excel file are made.

## 1. Intent

Prem Sir's staff and agents hand prices to **customers and shops**. Today that is paper. The price list gives them one up-to-date list to show on screen, download as a PDF or an Excel file, and send by WhatsApp or Viber as a link that always shows today's prices.

**Success:** an agent opens Reports → Price list on a phone, taps Share, picks WhatsApp, and the shop owner opens the link (no login) and sees today's prices with pictures. In the office, someone downloads the A4 PDF or the Excel file for one category.

## 2. Goals, non-goals, anti-goals

**Goals**
- A logged-in page that lists every priced size with its picture, grouped by category.
- A PDF (A4, through the browser's print window) and a real `.xlsx` file.
- A public link, one for the whole list, that always shows today's prices, which Prem Sir alone can switch on, off or replace.

**Non-goals (this task)**
- Per-shop or per-customer price lists, special prices or agent rates.
- Frozen ("as it was on the day") links.
- A server-made PDF file (ruled out, see section 4).
- Filling the rest of the Reports page (it stays "Coming soon", with a link to the price list).

**Anti-goals (a failure even if it works)**
- **Cost, profit, stock on hand, suppliers or commission anywhere** on the page, the files or the public link, even for Prem Sir. It is a list for outsiders.
- A public link that can't be switched off, or that keeps working after Prem Sir replaces it.
- A public page that reveals anything beyond the price list (other pages, other data, who made it).
- Nepali names printed as broken letters.

## 3. Constraints

- Next.js 16.5 (read `node_modules/next/dist/docs/` before writing route handlers or pages; `proxy.ts` replaces middleware).
- Supabase with RLS. Prices are readable only with "See products" / "Add and edit products", so readers that serve `pricelist.view` users and the public go through **security-definer functions** that return prices and never cost (copy `label_items()`, `20261209105319_barcodes.sql`).
- Permission **`pricelist.view`** ("See and download the price list") already exists and is on for Manager, Accountant, Salesman and Agent; nothing uses it yet.
- Money is paisa (`formatRs()`); dates show BS (and AD per setting) as elsewhere.
- Every new table follows the T9 pattern (HANDOFF section 6, last paragraph).
- The proxy (`src/lib/supabase/proxy.ts`) sends anyone not logged in to `/login`, and **sends a logged-in person away from public paths**. The public price page needs a third kind of path: open to everyone, logged in or not (like `isAuthStepPath`).
- Look: no mockup has a price list. Copy the **Products page List view** (`/inventory/products`, photos, filters in the address via `src/lib/product-filters.ts`), number cards in **soft colours**, and for print the **Barcodes page / receipt** pattern (a portal with an `@page` rule; `globals.css` hides everything else when printing). Check the [mockups canvas](https://claude.ai/artifact/Koubg8e8NmMQWxavVC8teR) once for anything close.
- Pictures on every list (developer, 2026-12-09).

## 4. Approaches considered

**PDF**
1. **The browser's print window (chosen).** "Download PDF" opens an A4 print layout; the person picks "Save as PDF". The browser draws Nepali correctly, pictures come for free, it matches receipts and labels, no package. Trade-off: two taps, and Share sends the public link rather than attaching a file.
2. Server-made PDF (`@react-pdf/renderer` or `pdf-lib`). One tap, a real file Share could attach. Rejected: large package, a Poppins font file to ship, PDF libraries often break joined Devanagari letters, and fetching every picture on the server is slow on long lists.

**Excel**
1. **A real `.xlsx` with `write-excel-file` (chosen).** About 2 MB, maintained (updated 2026-12-09), two dependencies; made on the server in a route handler.
2. `exceljs`: ten times larger, unchanged since 2024. Rejected.
3. CSV: no package, but Nepali can show as garbled text in Excel and there is no header or formatting. Rejected.

**Share**
1. **Share sends the public link (chosen)**, through the phone's share sheet (Web Share API); on a laptop, Copy link. Staff without the link switched on get a message that Prem Sir hasn't switched it on.
2. Attaching the PDF file to the share sheet: not possible with the print-window PDF.

## 5. What was decided

- **For:** customers and shops. Selling prices only.
- **Where:** **Reports → Price list**, `/reports/price-list`, usable only with `pricelist.view` (Prem Sir has all).
- **Menu (developer, after the builder check):** **Reports becomes a sub-menu** like Inventory and Settings, with **Overview** (`/reports`, still "Coming soon") and **Price list** (hidden without `pricelist.view`). The phone's Reports tab keeps opening `/reports` (Overview), which gets a link card to the price list for those who can see it. Today Reports is a single link and a bottom tab (`src/components/shell/nav.ts`, `TAB_KEYS`, `findLink("reports")` in `phone-nav.tsx`): keep a child link with key `reports` and href `/reports` so the tab still finds it, and give the group its own new nav key and words in both message files.
- **Each row:** picture, product · size, code, MRP, selling price, discount in Rs and % of MRP, quantity deals ("2 for Rs 280"). **Grouped under category headings.** **Sizes with no selling price are left out** (the counter can't sell them either).
- **PDF:** print window, A4.
- **Excel:** real `.xlsx` via `write-excel-file`.
- **Share:** sends the public link (Web Share API on phones, copy on laptops).
- **Public link:** **one link for the whole list, always today's prices.** Open without login.
- **Control:** **only Prem Sir** switches the public link on or off, or makes a new one (the old one stops working at once). Anyone with `pricelist.view` can copy or share it while it is on.

## 6. Design (the builder's starting point)

### 6.1 Data

- **Readers (security definer, `set search_path = ''`):**
  - `price_list_items()`: for logged-in people; returns rows only when `has_permission('pricelist.view')`. Columns: variant id and code, size, unit, pack size, MRP, price, qty_prices; product id, code, name, photo path; category id, name, photo path (and its sort order); sub-category and brand names (for filters). Only live products and sizes with `price_paisa is not null`. **No cost, stock, supplier or commission columns.**
  - `public_price_list(p_token text)`: for `anon` and `authenticated`; returns the same rows only when `p_token` matches the live link. Plus a small reader for the public header: company name, address and phone (never PAN, since PAN isn't on the list today; builder may include it if the receipt does) when the token is live.
  - Granted to the right roles only; `revoke ... from public`.
- **The link:** keep the current token where Prem Sir controls it. **Builder's choice** between a column on `company_settings` (`price_link_token text`, `price_link_on boolean`, updated only by Prem Sir) and a tiny table. Either way: a long random token (≥ 128 bits, e.g. `encode(gen_random_bytes(18), 'base64url')`-style), changes logged by `audit_row`, "make a new link" replaces the token, "switch off" sets it off. Only `is_super_admin()` may write it.
- **Migration:** one, following the T9 pattern for anything new.

### 6.2 The logged-in page `/reports/price-list`

- Header with the title, and buttons **Download PDF**, **Download Excel**, **Share**. For Prem Sir only: the public link's state (on/off), **Switch on / Switch off**, **Make a new link** (asks first: "The old link will stop working").
- **Number cards (soft colours):** items (priced sizes), categories, with a discount, with quantity deals.
- **Filters in the address** (copy `product-filters.ts`): category, brand, search. Downloads and Print follow the filters on screen.
- **Table (laptop):** category heading rows, then per size: picture · product · size, code, MRP, price, discount "Rs 20 (10%)" (blank when none), quantity deals "2 for Rs 280". **Phone:** a list with pictures (copy the Products page's phone layout).
- **Pictures:** `pickPicture()` (product's own, else category's).
- Empty state when nothing is priced or nothing matches.

### 6.3 PDF (print window)

- A portal `#price-list-print` with `@page { size: A4; margin: … }` like `#label-print`.
- Top: company name, address, phone (from `loadCompany()`; leave out what's empty, client question 16), "Price list", the BS date (and AD), and the filter in use if any.
- Category headings, rows with small pictures, page breaks that don't split a row; heading repeated on each page if the browser allows.

### 6.4 Excel route handler

- `GET /reports/price-list/download?…filters` (route handler, `runtime` default Node). Checks login and `pricelist.view`; reads through `price_list_items()`; builds the `.xlsx` with `write-excel-file`.
- Top rows: company name, "Price list", date. Then columns: Category, Product, Size, Code, MRP (Rs), Price (Rs), Discount (Rs), Discount (%), Quantity deals. Prices as **numbers in Rupees** with 2 decimals; no pictures.
- File name with the BS date: `price-list-2083-08-24.xlsx`.
- The public page offers the same Excel download through the token (`/p/price-list/<token>/download` or similar, builder's choice), only while the link is on.

### 6.5 Public page

- An address outside the app's menu, e.g. **`/p/price-list/<token>`** (builder's choice of path). The proxy lets anyone through, logged in or not. A wrong or switched-off token shows a plain "This price list link is not available" page (no hint whether it ever existed).
- Same list, category filter, search, Download PDF (print) and Download Excel, an English / नेपाली switch (no login, so remember it in a cookie or the address), company name at the top. No app menu, no links into the app.
- Not indexed by search engines (`robots: noindex`), no caching of a switched-off link (served fresh).

### 6.6 Language and dates

- Logged-in page: the person's language. Public page: English by default with the switch. All new words in `en.json` and `ne.json`.

### 6.7 Tests

- Unit (vitest): discount Rs and %, quantity-deal wording, grouping and sorting, the Excel rows from a price list, filter parsing.
- PGlite checks: `price_list_items()` returns nothing without `pricelist.view`; never returns cost; leaves out unpriced and deleted sizes; `public_price_list()` returns nothing for a wrong or switched-off token and rows for the live one; only Prem Sir can change the link; the old token stops at once after "new link".
- Playwright (`price-list.spec.ts`, laptop + phone): page shows rows with pictures; filters; Excel downloads with the dated name; print layout shows; Prem Sir switches the link on, a logged-out browser opens it, Prem Sir makes a new one and the old one fails; a Salesman sees the page but not the switch; someone without `pricelist.view` doesn't see the menu item and gets refused at the address and the download.

## 7. Left to the builder

- Where the link's token lives (a column vs a small table) and the public path's exact shape.
- Whether the public page and the logged-in page share one list component (likely yes).
- Column widths and the print layout's fine detail, copying the receipt and labels.
- Whether "Make a new link" also switches it on.
- How many rows before the logged-in page needs paging (probably none: the catalogue is small).

**Checked by the builder review (no question needed):** photos are in public buckets, so the logged-out page shows pictures without signed links; "live" means `deleted_at is null` (no active flag); the database already refuses a price above MRP and quantity deals without a price, so discounts are never negative; `company_settings` already has `audit_row` and the Prem-Sir-only update rule, so a token column fits there; products have one name (no separate Nepali name), so the public page's language switch changes only the page's own words.

## 8. Open with the client (not blocking)

- Client question 16: the company details for the header (empty on the live database). The list works without them.
