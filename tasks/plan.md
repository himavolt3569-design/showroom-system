# Implementation plan: PasalPal Phase 1 (office and warehouse core)

- **Source spec:** [docs/SPEC-draft.md](../docs/SPEC-draft.md) section 7, Phase 1 (v1.1)
- **Look:** [docs/DESIGN-SYSTEM.md](../docs/DESIGN-SYSTEM.md) and the [approved mockups](https://claude.ai/artifact/Koubg8e8NmMQWxavVC8teR)
- **Written:** 2026-12-07
- **Status:** draft, waiting for the developer's approval
- **Tasks:** [tasks/todo.md](todo.md)

## Overview

Phase 1 gives Prem Sir the office and warehouse part of PasalPal:
- login for him and office staff, with his 3-layer permission switches
- products with sizes, batches and expiry
- warehouse stock in and out, write-offs and scan-to-count
- barcode labels and a price list
- his private profit view (on cost)
- an audit log and a Deleted items tab
- his dashboard, in Nepali and English, with BS dates and lakh/crore amounts

Agents, shops and the counter (POS) come in Phases 2 and 3. Phase 1 is kept lean so Phase 2 can start soon.

**Changed 2026-12-08 (client's request, developer's OK):** Prem Sir wants sales, purchase entry, categories, the counter and barcodes first, plus a sales dashboard per staff member, and quantity prices (Harpic: 1, 2 or 3 pieces at different prices). He has his own showroom and no external shops yet, so Phase 1 now also gets **an internet-only counter for the own showroom (T23)** and **"My sales" dashboards (T24)**, and purchase bills (T15) move up. Write-offs, scan-to-count, the price list and the main dashboard follow after. Offline counter and external shops' counters stay in Phase 3. The order is at the top of [todo.md](todo.md).

## How we work

- **One task at a time, each a thin working slice.** After each task, the developer clicks through it in the browser and we commit. Nothing moves on until the last slice works.
- **Checkpoints** after every 2–4 tasks. We stop, review together and commit.
- **Each task is small** (1–5 files). If one grows, we split it.

## Architecture decisions

| Decision | Why |
|---|---|
| **Next.js 16.5 (App Router) + TypeScript + Tailwind 4, with pnpm** | Current stable versions. Before writing Next.js code, read the docs bundled in `node_modules/next/dist/docs/`, because some APIs changed in 16. |
| **A new Supabase project in Prem Sir's paid Supabase organisation** | Developer's decision, 2026-12-07. He already pays Supabase directly, so we don't add Supabase through the Vercel Marketplace. That would bill him a second time. |
| **Supabase Auth: email + password for office staff** | Spec Q58. Public sign-up is switched off in the Supabase settings. Phone + PIN for agents and shops is Phase 2. |
| **Postgres row-level security (RLS) for permissions** | The 3 layers (global switch → role template → per person) are tables, read by one `has_permission()` function. RLS and the server code both call it, so a hidden button can never be bypassed. |
| **Cost price in its own table, readable only by Super Admin** | The spec says company cost and profit are never shareable. A separate table with strict RLS is simpler and safer than hiding a column. |
| **Stock is a ledger** | Every in, out, transfer, adjustment and write-off is one row that is never edited. Stock on hand = the sum of the rows. That is spec section 5, and it makes the "got 10, not 12" disputes provable. |
| **Nothing is ever really deleted** | Every business table has `deleted_at` and `deleted_by`. Deleting sets them, and the Deleted items tab shows those rows. |
| **Every change is recorded** | One Postgres trigger writes who, what, when, old value and new value to `audit_log` for every business table. |
| **Money stored as whole paisa (integers)** | No rounding errors. Shown as Rs with lakh/crore grouping (`Rs 28,50,420`). |
| **Dates stored in UTC** | Shown as BS or AD, as the user prefers. The BS converter and the Nepali fiscal year (Shrawan–Asar) live in one tested helper. |
| **Database changes as migration files in `supabase/migrations/`** | Every change is reviewable, repeatable and in git. Typed database types are generated from the schema. |
| **Tests:** Vitest for the money, profit, date, permission and stock maths; a Playwright smoke test at each checkpoint | Testing the rules that cost money if they're wrong, not every button. |

## Task list

Full details (what's done when, how to check, files) are in [todo.md](todo.md).

### A. Foundation
- [ ] T1. Set up the app with PasalPal colours, Poppins and formatting helpers
- [ ] T2. Connect the new Supabase project
- [ ] T3. App shell: green side menu, top bar, phone menu, English/Nepali switch

**Checkpoint A:** it builds, opens on phone and laptop, and talks to Supabase.

### B. Login, people and records
- [ ] T4. Super Admin login, logout and lockout (no public sign-up)
- [ ] T5. Office staff: add, edit, switch login off
- [ ] T6. Permissions: global switches, role templates, per-person switches
- [ ] T7. Audit log and Deleted items tab

**Checkpoint B:** Prem Sir can log in, add a staff member, limit what they see, and see every change.

### C. Products
- [ ] T8. Categories, sub-categories and brands (type or pick)
- [ ] T9. Products and sizes (variants), units, prices, discount, commission %
- [ ] T10. Product photos and the product list screens
- [ ] T11. Cost price and profit on cost (Super Admin only)
- [ ] T12. Batches with expiry and warranty, and expiry warnings

**Checkpoint C:** a product with 2 sizes and a batch can be added, found and priced, and staff can't see cost.

### D. Stock
- [ ] T13. Warehouse stock in and stock out (the ledger)
- [ ] T14. Adjustments and write-offs, with a reason, a photo and Super Admin approval
- [ ] T15. Suppliers and purchase bills (behind a Settings switch)

**Checkpoint D:** stock on hand is right after in, out, adjustments and write-offs.

### E. Barcodes
- [ ] T16. Barcode labels: generate and print (A4 and thermal sizes)
- [ ] T17. Scan with a phone camera or USB scanner to find a product (shows expiry)
- [ ] T18. Scan-to-count stock

**Checkpoint E:** print a label, scan it, count a shelf, and post the difference.

### E2. Showroom counter (moved up, 2026-12-08)
- [ ] T23. Showroom counter (POS), internet needed: scan or pick, quantity prices, payment, receipt, records the salesperson
- [ ] T24. Staff sales dashboard: today / week / BS month, per person, Super Admin sees all

**Checkpoint E2:** a salesperson sells at the counter and sees it on their own dashboard.

### F. Reports and finish
- [ ] T19. Price list table with PDF and Excel download
- [ ] T20. Super Admin dashboard: stock value, low stock, expiring soon, profit
- [ ] T21. Full Nepali translation and the BS/AD setting
- [ ] T22. Deploy to Vercel, test on a real phone, and hand over to Prem Sir

**Checkpoint F (Phase 1 done):** Prem Sir uses it for real with his own products.

## Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Supabase Auth has no built-in "lock after 5 wrong tries" | Medium | Count failed tries in our own table inside the login server action, and lock in our code (T4). |
| An audit trigger on every table slows writes | Low | Phase 1 volumes are small. Index `audit_log` by table, row and time. |
| BS ↔ AD date conversion errors | Medium | Use one tested converter. Unit-test known dates checked against the official Nepali calendar (for example, the first day of each year from 2080 to 2085). |
| The mockups show sales, branch and customer numbers that Phase 1 doesn't have | Medium | Phase 1 dashboard boxes show stock, expiry and profit. Sales and branch boxes show "Coming in Phase 2", not fake numbers. |
| Camera scanning differs across phones | Medium | Use the browser's barcode reader where it exists, with a JavaScript fallback. Test on a cheap Android early (T17). |
| Next.js 16 APIs differ from older examples | Medium | Read `node_modules/next/dist/docs/` before each Next.js task. |
| A second Supabase project adds monthly cost | Low | Pause or delete the old project once we're sure nothing in it is needed (open question 2). |

## Open questions

1. **Supabase access:** can the developer create projects in Prem Sir's paid Supabase organisation, or must he do it? (Needed for T2.)
2. **The old Supabase project:** is there anything in it to keep? If not, pause or delete it after T2 to save cost.
3. **Vercel:** which Vercel team or account hosts PasalPal, and is **pasalpal.com** bought? (Needed by T22. Local work can start without it.)
4. **C1b** (Phase 2 only): does an agent keep his commission from the cash he collects?
