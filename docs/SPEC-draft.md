# Showroom System: spec draft v1

- **Sources:** Prem Sir's answers in [client-answers-2026-12-04.md](client-answers-2026-12-04.md) (Q1–Q84) and [client-answers-2026-12-07.md](client-answers-2026-12-07.md) (follow-ups). "Q12" means his answer to question 12. "W5" means his WhatsApp follow-up answer 5.
- **Status:** DRAFT v1.1 (2026-12-07). Prem Sir approved the PasalPal mockups. C1 and C2 are answered (section 6). One small point is still open: C1b, the agent's cash hand-over. Nothing is built from this yet.

---

## 1. The business in plain words

- He **makes his own products** in his own factory, and sometimes buys from suppliers (Q17). He also handles **other companies' products** (W1).
- **More than 100 categories**, with sub-categories. Categories and brands can be typed in freely (a type-or-pick box, not a fixed list) (Q10, W1).
- Products come in **sizes**, each with its own price (Harpic 500ml / 600ml / 700ml / 1L) (Q11).
- **Units differ by product:** some are sold by litre or ml, others by carton or dozen (Q12).
- **Barcodes:** he is the manufacturer, so he prints his own barcode stickers (Q13).
- **Today everything is on paper.** Details get missed: stock, money, who got which goods. Counting stock by hand is "the most irritating part" (Q2, Q8, Q21).
- **Two kinds of shops** (W5):
  - **Own showrooms** (company-owned): stock moves in without payment, and money counts only when an item is sold to a customer.
  - **External shops (pasal):** independent shops that buy the goods, paying **cash** at once or on **credit (baki)**.
- **Today:** he sells mainly to universities, schools and colleges, plus 4–5 small kirana shops (Q43). **Institution sales are NOT in the first version** (W5 "No").
- **No agents and no office staff yet.** He plans to hire both (Q23, Q55). **One warehouse now**, with 2–3 more planned (Q19).
- **Goal:** he can step back and run his other businesses, and always know what each shop owes, each shop's profit/loss, and all stock (Q4).

## 2. People and what they can do

| Person | Can do | Cannot do |
|---|---|---|
| **Super Admin** (Prem Sir, "master admin") | Everything. Switches features and permissions on or off. | — |
| **Office staff** (storekeeper, accountant, manager, own-showroom staff — future) | Only what Super Admin switched on **for that person** (Q55, W8). | See company cost prices or company profit. **Never switchable: Super Admin only** (Q18, Q78). |
| **Agent** (employee) | Looks after their own shops, one agent per shop (Q26). Fixed area, route and visit days (Q27). Creates shop accounts during visits (Q29). Loads goods in the morning and returns unsold goods later (Q25). Delivers with a bill and delivery slip (W2). Collects money and hands it to a chosen staff member or Super Admin (Q36). Has their own dashboard and daily report (Q64, W3). | Change prices or percentages, give discounts, cancel sales, see other agents' shops, see sensitive data, or do anything not switched on (Q30, Q34). |
| **External shop owner** | Their own shop only: stock, sales, profit/loss, what they owe the company, what their customers owe them (Q45, Q53). Can also sell **other companies' products** (W1). Adds their own cashiers (Q47). Own dashboard. | Create a new shop or business (Q47). See any other shop. |
| **Shop cashier / shop staff** | Sell at the counter, with only what the owner gives them. | — |
| **Customer** | Buys at an own showroom or a shop. Can take goods on udharo (credit), which is tracked (Q51). | — |

- **External shops** know the company sees their sales and profit, and they agree (Q45). They pay **no monthly fee** (Q46).

### Permissions: 3 layers (W8)

1. **Global feature switch:** a feature on or off **for everyone except Super Admin**.
2. **Role template:** the default switches for Manager, Storekeeper, Accountant, Agent, Shop owner, Cashier.
3. **Per-person switch:** turn any permission on or off for one person (Manager A ≠ Manager B).

Plus **one Settings page** for the main business rules.

## 3. Rules

### How money is split (W4, W5)

His example for one item with **MRP Rs 200** (all percentages editable). **All percentages are % of MRP** (confirmed, C1):

| Share | % of MRP | Rs |
|---|---|---|
| External shop's margin | 20–30% | 40–60 → the shop pays the company Rs 140–160 |
| Agent's commission | ~20% | 40 |
| Company's profit | ~20% | 40 |
| What's left = product cost (our reading, C1) | ~30–40% | 60–80 |

- **Our reading of the cash flow (C1b, still open):** the agent collects Rs 140–160 from the shop, keeps Rs 40 commission, and hands the rest to the office. The system shows exactly what the agent **should** hand over (Q36: "are they giving us the complete money with their commission cut off").
- **Own showroom:** no shop margin. The company gets the full sale price when the item sells to a customer (W5).
- **No agent involved** (office sells directly to a shop): no agent commission.
- **Who can change percentages:**
  - Default % per product.
  - Optional special % per shop.
  - A change on a single sale only by someone with that permission. Agents never can (Q30).
- **Agent commission is set by Super Admin, per agent** (C1, 2026-12-07). Two ways, his choice for each agent:
  - **One % for the agent:** the same % of MRP on every product that agent sells.
  - **A % per product for the agent:** for example, Agent A gets 18% on Harpic 500ml and 22% on Harpic 1L.
  - **Which % applies (our proposal):** agent + product % → else agent's one % → else the product's default %. The bill and the agent's report show which % was used.
- **Agent pay:** salary and/or commission, set per agent. Commission is either automatic (on sales **or** on money collected, Super Admin chooses) or a manual % or amount. Super Admin can allow a specific agent to edit their own commission (Q28).

### Profit (W6, Q18, Q78)

- **Per product:** Profit (Rs) = Selling price − Cost. **Profit % = (Selling − Cost) ÷ Cost × 100.**
  Example: bought at Rs 50, sold at Rs 70 → Rs 20 profit, **40%**.
- **Overall:** Overall profit % = total profit ÷ total cost × 100 (weighted across all products sold). Shown with the total Rs profit.
- **Labelled "profit on cost"** everywhere, so it's never confused with the "% of MRP" used for commissions. (40% on cost = 28.6% of the selling price.)
- **Company profit** = sales − product cost − agent commission, counted on the day the goods are sold, also when the shop pays later. Money received, and what shops still owe, are shown separately. **Super Admin only.** (Changed 2026-12-14, developer; it said "money received" before.)
- **Shops see their own profit.** For items they bought from us, their cost is the price they paid. For other companies' items, it's the cost they enter.

### Selling and payment

- The company sets prices. It's the same price for every shop, with the option of a special price for one shop (Q33).
- A shop sells at its own price but **never above the MRP** the company sets (Q50).
- **Agents give no discounts.** Super Admin sets offers ("buy 10, get 1 free"). Keep it as a permission (Q34).
- **External shop:** cash or credit (baki). Each shop has its own credit limit and due days (3 days to 6 months), and can **pay in parts** (Q35, W5).
- **Payment methods:** cash, cheque, bank, eSewa, Khalti and others (Q36). Agent cash hand-over is **confirmed in the system** (Q36).
- **Every delivery prints a Bill and a Delivery Slip (challan)**, each with a signature space (W2). **Our reading (A1):** the company's details, numbering and layout are set once by Super Admin and are the same on every document; agents and staff can print them but cannot change them.
- **Returns:** shops can return unsold, damaged or expired goods. The office approves. The money back is calculated at **the price the shop actually paid** (Q37).
- **Cancelling a sale** needs a recorded reason. Only office or Super Admin can do it, or someone given that permission (Q40).
- **VAT:** the company is not VAT registered yet, so VAT bills are an option that can be switched on later. Each shop decides VAT for itself (Q52, Q65).
- **Reports follow the Nepali fiscal year** (Shrawan–Asar) (Q63).
- **Fresh start:** no old balances or lists to import (Q42, Q72).

### Records and safety

- **Every change is recorded:** who, what, when (Q57).
- **Nothing is ever really deleted.** Deleted items go to a **"Deleted items" tab** for Super Admin, filterable by person and date (Q57).
- **Lost phone or staff member leaves:** switch their login off instantly (Q59).
- **No public sign-up.**
- **Fears:** an agent keeping cash, a shop claiming short delivery or no delivery, staff changing numbers, salary and commission disputes (Q60).
- **Mismatch alerts:** when the shop's and the agent's numbers differ, alert the shop, the agent and Super Admin. Super Admin can assign someone to fix it (Q41).
- **Notifications inside the system** for every delivery, every invoice and money owed. No SMS for now (Q41, Q81).

### Stock and products

- **For each product, record:** name, brand, category, sub-category, size/variant, photo, description, product code, cost price, MRP, warranty, expiry, plus anything else useful (Q14).
- **Expiry warnings** go to Super Admin **and** the shop. Scanning an item shows its expiry (Q15).
- **Suppliers and purchase bills** are a setting that can be switched on or off (Q20).
- **Multiple warehouses** must be possible later (Q19).
- **Shops' own products from other companies (A4):** private to that shop. The shop types its own brand or category.

### Dashboards and reports (Q62, Q64, W3)

- **Super Admin daily report** (the full list):
  - money shops owe
  - overdue money
  - low stock
  - stock left
  - stock value
  - each shop's profit/loss
  - best agent
  - goods expiring soon
  - **best-selling products ranked 1st, 2nd, 3rd…**
- **Agents** get their own daily report, covering only their shops.
- **Every person** has their own dashboard.
- **Reports:** view, print and save inside the system, with a history by number and date.

### Look, devices and language

- **His view of the current system:** he dislikes the whole thing (Q75).
- **Style he likes:** eSewa / Swiggy / Zomato. Colourful, smooth, animated, **not cluttered** (Q76, Q77).
- **Mobile-first.** It must work on any device: phone, laptop or tablet (Q68).
- **Counter sales:** a supermarket-style checkout **like Bhat-Bhateni**, "snappy fast". Phone-camera barcode scanning plus a pick list (Q49, W7).
- **Must work without internet:** agents avoid mobile data, and shops have power cuts (Q32, Q70).
- **Language and formats:** Nepali and English, BS and AD dates, amounts in lakh/crore (Q71).
- **Printing:** 58mm and 80mm receipt printers, A4 printer, barcode scanners. Each can be switched on or off, and he wants a setup guide (Q69).
- **Training:** a written guide and videos (Q74).

### Project

- **Deadline:** 15–20 days asked. He accepted 3 phases, but wants agents and shops **as soon as possible** (Q80, W9).
- **Hosting:** he pays for Vercel Pro and a paid Supabase plan; the domain is from Namecheap (Q81, W10).
- **Testers:** Prem Sir and the developer (Q84).
- **Pilot:** 1 agent and 2–3 shops first (Q73). **Today he has his own showroom and his own factory, and no external shops yet** (C2, developer's reading). So the pilot starts with the **own showroom**. External shops (cash/baki) are still built in Phase 2, ready for when he signs the first ones.
- **Developer maintains** the system after launch (Q82).
- **Contact:** WhatsApp, plus a weekly check-in when he is free (Q83, W11).

## 4. Things he asked us to decide (our proposals)

| Q | Proposal |
|---|---|
| Q9 Who approves | By default Super Admin approves price changes, cancellations, returns, write-offs and credit-limit changes. He can hand any of these to a person as a permission. |
| Q22 Damaged/expired goods in the warehouse | "Write-off" with a reason and photo, approved by Super Admin. It shows in the loss report. |
| Q39 "I got 10, not 12" | **Two-sided confirmation.** The agent's carried stock is tracked: loaded − delivered − returned must equal 0. The shop confirms each delivery on its own login (or enters its PIN on the agent's phone) and signs the challan. The agent's cash is tracked too: collected − commission − handed over must equal 0. Any difference creates an alert to Super Admin, and nobody can quietly edit it away. |
| Q54 Shop stops working with us | The login is switched off and all data is kept forever. Any balance owed stays on record, and unsold stock can be returned. |
| Q58 Login | Everyone has **their own** login. No shared "admin/admin". **Shops and agents:** phone number + 6-digit PIN. The agent creates the owner in under a minute, the owner sets their own PIN at first login, and the owner adds their own cashiers. Login locks after 5 wrong tries. Super Admin can switch off any login or log out any device. **Office staff:** email + password. |
| Q73 Pilot | 1 agent and 2–3 shops first. |

## 5. Key records (for building)

- **Category → Sub-category → Product → Variant** (size, own price) **→ Batch** (expiry, own barcode, so scanning shows the expiry). Brand on each product. Products belong to the company, or to one shop (A4).
- **Locations:** warehouse(s), own showrooms and external shops.
- **Stock movements:** every in, out, transfer, sale, return and write-off is one line. Lines are never edited. Stock on hand at any location = sum of its movements.
- **Person + Permissions:** global feature switches, role templates and per-person switches.
- **Settings:** suppliers on/off, VAT bills, printers, commission defaults, credit rules, document layout.
- **Shop** (own showroom or external), **Agent** (area, route, shops), **Supplier**
- **Sale** (company → shop, agent → shop, showroom/shop → customer), **Bill + Delivery slip**, **Payment**, **Cash hand-over**, **Return**, **Credit (baki / udharo)**, **Commission** (layers: product default %, agent %, agent + product %; the most specific one wins)
- **Audit log** and **Deleted items**

## 6. Still to confirm (small, Phases 2–3 only)

- **C1 Commission check: ANSWERED** (2026-12-07). Yes, % of MRP. Super Admin sets commission per agent: one % for the agent, or a % per product (section 3).
- **C1b Still open:** does the agent keep his commission from the cash he collects (collect Rs 160, keep Rs 40, hand over Rs 120)? **If unsure:** yes, the system shows what he should hand over after his commission. Needed before agent cash hand-over is built in Phase 2.
- **C2 Current shops: ANSWERED** (2026-12-07, developer's reading; Prem Sir was unclear). No external shops yet. He has his own showroom and his own factory. The pilot starts with the own showroom.

### Our assumptions (change them if wrong)

- **A1:** bill and challan layout is set by Super Admin. Agents and staff print but can't edit.
- **A2:** profit % is "profit on cost", labelled that way.
- **A3:** agents never change percentages or prices on a sale.
- **A4:** a shop's own other-company products and categories are private to that shop.

## 7. Phases

### Phase 1: Office and warehouse core (his Q78 day-one list)

Kept lean so Phase 2 starts as soon as possible (W9).

- **Login and people:** login for Super Admin and office staff; global feature switches, role templates and per-person switches; staff records with photo, phone and email.
- **Products:** type-or-pick categories, sub-categories and brands; products with variants, units and pack sizes, photos, description, code, MRP, selling price, discount and default commission %. Cost price is visible to Super Admin only.
- **Batches:** expiry and warranty per batch, with expiry warnings.
- **Stock:** warehouse (ready for more); stock in, stock out, adjustments and write-offs; optional suppliers and purchase bills (a setting).
- **Barcodes:** print our own barcode labels (per variant and batch); scan with a phone camera or USB scanner; **scan-to-count** stock.
- **Price list table:** image, name, MRP, price, discount. Download as PDF/Excel and share.
- **Money:** Super Admin profit view (Rs and % on cost, per product and overall).
- **Records:** audit log and Deleted items tab.
- **Language and formats:** Nepali/English, BS/AD, lakh/crore, Nepali fiscal year.
- **Super Admin dashboard:** stock value, low stock, expiring soon.
- **Look:** the new design (eSewa-like, mobile-first).
- **Added 2026-12-08 (his request):** an **own-showroom counter (POS) that needs internet**: scan or pick, cash/eSewa/Khalti/bank, receipt, and each sale records who sold it. **Each staff member's sales dashboard** (today, week, month). **Price by quantity** per size (Harpic: 1 piece, 2 or 3 at set prices). Questions in [client-questions-2026-12-08.md](client-questions-2026-12-08.md).

### Phase 2: Agents and shops

- **Shops:** own showrooms (stock transfer with no payment) and external shops (cash or credit). Created by agents with name, owner, phone, PAN/VAT, address, map pin, photo and documents. Owner and cashier logins (phone + PIN).
- **Agents:** areas, routes and visit list; morning loading list and later return; delivery with **Bill + Delivery slip**, signature and shop confirmation.
- **Money:** cash collection and hand-over with confirmation; commission split (shop margin, agent commission, company share); **per-agent commission set by Super Admin (one % for the agent, or a % per product)**; shop baki (credit), credit limit, due days and part payments.
- **Exceptions:** returns with approval; mismatch alerts.
- **Dashboards:** for agents and shops, with the full daily report and best-selling ranking.
- **Offline mode** for agents.

### Phase 3: Shop counter (Bhat-Bhateni-style)

- Fast POS for own showrooms and external shops: phone camera, USB scanner and a pick list; **works offline**. (The own showroom's internet-only counter comes earlier, in Phase 1; this phase adds offline and external shops.)
- Shops can add their own other-company products.
- Receipts on 58/80mm and A4; VAT bill option per shop.
- Customer udharo (credit); shop profit/loss.
- **Menu editing:** Super Admin can change the side menu's items and order himself (developer, 2026-12-07). Until then the menu follows the approved mockup.

### Later

- **Other sales:** institution sales (universities, schools, colleges).
- **Billing and tax:** CBMS/IRD billing.
- **Payments and messages:** eSewa/Khalti/Fonepay online payments; SMS/Viber reminders; shop ↔ agent messages (Q27).
- **Apps and data:** separate mobile app; Excel import and export.

## 8. Out of scope (for now)

- Public sign-up or a public website
- GPS tracking (Q31)
- Shop expenses such as rent and salary (Q53)
- Tally export (Q67)
- Sub-dealers, province managers, delivery trucks and manifests, and the "fake barcode" checker from the old system
