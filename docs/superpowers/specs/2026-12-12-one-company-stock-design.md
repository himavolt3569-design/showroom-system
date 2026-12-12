# One company stock: short design

- **Date:** 2026-12-12. **Status:** approved by the developer and built on the test database, 2026-12-12. The real database waits for its own OK.
- **Answers client question 3** ("does the showroom keep its own stock?"), through the developer: **no**. Products belong to the company; the company sends goods out to shops and showrooms. He has none to send to yet.

## Why

Stock added for a product went into "Main warehouse", but the counter sells from "Showroom". So 45 chocolates showed as "Stock: 45" on the product page and "Out of stock" at the counter. The two places were our stand-in until question 3 was answered.

**Success:** add 45 of a product, open POS & Billing, see "45 left", and sell it. No transfer, and no place to choose.

## Goals

- One stock, called **Company**. Stock in, purchase bills, the counter, counts, write-offs and alerts all use it.
- No Showroom, no Stock Transfer and no place picker anywhere.
- No stock and no bill is lost.

## Not now

- Adding shops or showrooms, and sending goods to them (Phase 2, when he has one).
- Deleting the transfer feature. It is only hidden: sending goods to a shop can be built on it.

## Must not happen

- Stock disappears or is counted twice.
- An old bill changes, or can no longer be cancelled.

## Approaches

1. **Keep one place and retire the other (picked).** "Main warehouse" becomes "Company" and sells at the counter; "Showroom" is retired. Most pages already hide their place picker when there is one place, and Phase 2 can add shops as new places.
2. **Let the counter sell from both places.** No code, only a switch. But staff would still see two places and have to pick one, which the client doesn't want.
3. **Take places out of the system.** Every stock, sale and count function would be rewritten, and Phase 2 would need places back.

## What changes

**Database (one migration)**
- Rename the default place to "Company" and switch on "sells at the counter". It takes over the Showroom's VAT switch.
- Move whatever stock the Showroom holds to Company on one normal transfer slip, so the history shows it. Batches stay the same.
- Then retire the Showroom (soft delete). Old bills and slips keep its name.
- Cancelling a bill from a retired place puts the stock back into Company.
- If the Showroom has a write-off waiting or a stock count open, the migration stops and says so, and changes nothing.

**Screens**
- **Menu:** no Stock Transfer. Phase 2 puts the line back in `nav.ts` (checking the number of places on every page load would cost a database call for nothing until then).
- **Counter:** no place name. An item with none left says so and points to Inventory → Stock, not to Stock Transfer.
- **Stock, write-off and count forms:** no Place box while there is one place.
- **Scan card and alerts:** plain "In stock: 45" and "9 left", with no place name.
- **Settings → General:** no Places switches while there is one place.
- English and Nepali wording, and both guides for Prem Sir (the "Send stock to the showroom" step goes).

**Tests**
- SQL checks: stock moved exactly once, batches kept, the Showroom retired, an old Showroom bill cancelled into Company, the stop when something is still open.
- Browser tests: the ones that use the Showroom use Company. One new check: stock added on the Stock page can be sold at the counter at once. The transfer test is paused until Phase 2.

## Order of work

1. Build it and run the checks on the **test** database. The 45 chocolates should be sellable there.
2. The developer clicks through it.
3. With a separate OK: back up the real database, run the migration on it, and push the code at the same time.
