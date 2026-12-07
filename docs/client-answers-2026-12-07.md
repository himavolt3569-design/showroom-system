# Client Requirements & Q&A Summary (Prem Sir)

This document summarizes the finalized business rules, workflows, and calculation requirements confirmed by Prem Sir for the distribution and sales management system.

---

## 1. Confirmed Q&A Summary

| # | Topic | Question | Confirmed Answer |
| :--- | :--- | :--- | :--- |
| **1** | **Other Brands** | Can shops sell other companies' products in this system, or only ours? | **Yes**, other companies' products are allowed. The **Category** field must be editable/typeable so users can freely add new categories or brands. |
| **2** | **Paperwork & Signatures** | When a shop gets goods, what paper should it get (bill, delivery slip, or both)? Who signs? | Generate **both** a Bill and a Delivery Slip (Challan), each with a signature space. This must be centrally controlled and issued uniformly from the **Master Admin** side. |
| **3** | **Daily Report & Rankings** | Which 5 metrics from the daily list are most important? | Display the full daily report on the **Master Admin** dashboard, along with a dedicated view for **Agents**. Also add a **Best-Selling Products Ranking** (1st, 2nd, 3rd, 4th, etc.). |
| **4** | **Commission Split** | How does the commission split work (e.g., Harpic MRP Rs. 200)? | All percentages must be **editable/adjustable**. In the Rs. 200 example: Agent takes ~20% (Rs. 40), Shop takes 20%–30% (Rs. 40–60), combined ~50%, and Company keeps ~20% margin. |
| **5** | **Payment Flow** | Do shops buy goods upfront, or pay only after selling? | Two distinct flows: **Own Showrooms** do not pay upfront (revenue is recorded after sales). **External Shops (Pasal)** support **Cash** (paid immediately) or **Credit** (tracked as due/baki). |
| **6** | **Profit % Calculation** | How should profit percentages be calculated across products? | Auto-calculate profit in both Rs. and % per product, plus an **overall blended/average profit %** and total Rs. profit across all products sold. |

---

## 2. Detailed Business Logic

### A. Product Catalog & Categories
* Support both in-house products and third-party company products.
* **Category Field:** Implement as a creatable/typeable input (e.g., combobox) rather than a fixed dropdown.

### B. Billing & Delivery Slips
* Every dispatch generates both a **Bill** and a **Delivery Slip**.
* Include a **Signature** field/box on both documents.
* **Access Control:** Master Admin controls and issues these documents uniformly across the system.

### C. Dashboards & Daily Reporting
* **Master Admin Dashboard:** Full daily metrics (money shops owe, overdue amounts, low stock, stock left, stock value, shop profit/loss, best agent, expiring goods).
* **Agent Dashboard:** Scoped daily report view for agents.
* **Best-Selling Products:** Ranked list (1st, 2nd, 3rd, 4th, etc.) based on sales volume/revenue.

### D. Payment Workflows (Showroom vs. External Shop)
1. **Own Showrooms (Company-Owned):**
   * Stock is transferred without upfront payment.
   * Revenue is recorded only when items are sold to end customers.
2. **External Shops (Pasal):**
   * **Cash Mode:** Payment is settled immediately upon delivery.
   * **Credit Mode:** Invoice amount is added to the shop's due (*baki*) ledger.

---

## 3. Financial & Profit Formulas

### A. Editable Commission Split (Example: MRP Rs. 200)
Percentages must be configurable per product or transaction:
* **Agent Commission:** $20\% \text{ of Rs. } 200 = \text{Rs. } 40$ (Remaining: Rs. 160)
* **Shop Margin:** $20\% \text{ to } 30\%$ (Rs. 40 to Rs. 60)
* **Combined Agent + Shop Share:** $\approx 50\%$
* **Company Margin:** $\approx 20\%$

### B. Single Product Profit Percentage
For a product bought at Cost Price ($C$) and sold at Selling Price ($S$):
$$\text{Profit (Rs.)} = S - C$$

$$\text{Profit \%} = \left( \frac{S - C}{C} \right) \times 100$$

*Example:* Bought at Rs. 50, sold at Rs. 70 $\rightarrow$ Profit = Rs. 20, Profit % = $40\%$.

### C. Overall Blended Profit Percentage (Across Multiple Products)
Since individual products have different margins (e.g., Harpic at $20\%$, Colin at $25\%$), calculate the overall weighted average profit percentage across all sold items:

$$\text{Overall Profit \%} = \left( \frac{\sum \text{Total Profit}}{\sum \text{Total Cost}} \right) \times 100$$

This gives Prem Sir both the exact **overall profit %** (e.g., $22\%$) and the **total profit in Rs.** at a glance.
---

## 4. WhatsApp follow-ups 5–11 (his words, as transcribed)

| # | Question we sent | His answer |
| :--- | :--- | :--- |
| 5 | Should the system record sales to universities, schools and colleges in the first version? | No |
| 6 | You have no agents yet. Can we build all agent features together in phase 2? | Whatever you like, if you think that is the great great thing which will which won't affect in future, well you can definitely use this approach. |
| 7 | Can we build udharo and the shop counter (POS) together? | That would be very perfect considering there are a lot of similar kind of so system in Nepal which offers this also I think you need to adopt a bit of a Bhatbhateni kind of feature and I think this would be the perfect one |
| 8 | First version = you switch each permission ON/OFF for each person + one Settings page for main rules. OK? | Yeah, that is exactly what I was looking for. I should be able to switch on or off for each person and one setting pace for the main rules. Also, if I want this specific feature will be disabled for everyone, not specific person. There should be that option as well. So I can just disable for all everyone except me or just disable for a specific person. |
| 9 | 15–20 days covers the office part. OK to go in 3 phases? | That would be great, but if we could just pull that agents and shop thing a bit faster, that would be great. But okay, it's also okay. |
| 10 | Running cost about USD 45 per month. OK? | $45 per month. Well, I'm providing vercel's $20 plan and supabase $20 plan. So I don't think you should just rely on free hosting, so yeah, you don't need to worry about that. |
| 11 | Can we do a short weekly check-in? | Yeah, that is okay. I am okay with that, but only if I'm free because I got a lot of jobs and businesses to handle |

## 5. After the mockups (2026-12-07, relayed by the developer)

| # | Topic | What Prem Sir said (developer's summary) |
| :--- | :--- | :--- |
| M1 | The 6 PasalPal mockups | He liked everything. |
| C1 | Is commission "% of MRP"? | **Yes, % of MRP is good.** He also wants to **set commission himself, per agent**: either one % that applies to every product for that agent, or a specific % for each product for that agent. The second half of C1 (does the agent keep the commission from the cash he collects?) was **not answered**. |
| C2 | Are today's 4–5 shops own showrooms or external pasal? | Unclear. He sometimes says he has shops and sometimes says he doesn't. **The developer's reading: he has no external shops yet. He has his own showroom and his own factory (industry) that makes the products.** |
