# PasalPal: a short guide for Prem Sir

PasalPal keeps your stock, sales and money in one place, from the goods
coming in to the sale at the counter. This guide shows the everyday jobs. Words in **bold** are
the exact words on the screen.

You are the **Super Admin**: you see everything, including cost and profit, and
you decide what each staff member may see and do. Only you see cost and profit.

---

## 1. Opening PasalPal

- **Address:** https://pasalpal.com
- **On a phone:** open the address in Chrome (Android) or Safari (iPhone), then
  **Add to Home screen**, so it opens like an app.
- **Log in** with your email and password. If a "Verify you are human" box
  shows, tick it. There is no sign-up page: only you make logins for staff.
- **5 wrong passwords lock a login.** A staff login: you unlock it on
  **Settings → Staff**. Your own: it opens again after 15 minutes, or call the
  developer.
- **Language and dates:** the flag button in the top bar. Pick **English** or
  **नेपाली**, then **BS** or **AD** dates. Each person picks their own.
- **Amounts** show in lakh and crore (Rs 1,25,000).

**On a laptop** the menu is on the left. **On a phone** the tabs are at the
bottom (Dashboard, Products, Stock, Reports); everything else is under **More**.

---

## 2. First day: set it up once

Do these in order. You can change any of them later.

1. **Settings → General**
   - **Company details:** company name, address, phone, PAN / VAT number. These
     print at the top of every receipt.
   - **Printers:** switch on the printers you have (**A4 printer**, **80mm roll
     printer**, **58mm roll printer**). Switched-off printers don't show as choices.
   - **Sales:** **VAT on sales** on or off.
   - **Company rules:** **Suppliers and purchase bills** on, if you buy from
     suppliers and want to keep their bills.
   - **Bell alerts:** when the daily sales summary appears.
   - **Shop prices:** **Shops get off MRP** (25% until you change it), then
     **Save**. This is what external shops pay when a product has no price of
     its own for shops.
2. **Settings → Staff → Add Staff** for each person. They get a temporary
   password (or a QR code to scan) and choose their own password the first time.
3. **Settings → Permissions:** choose what each role (Manager, Storekeeper,
   Accountant, Salesman, Agent) can do. You can also switch something off for
   everyone, or change one person only.
4. **Inventory → Categories:** add your categories and brands, with a photo.
5. **Inventory → Products → Add Product:** tap **Add a photo**, then type the
   name, category, size, MRP, selling price and **Stock now** (how many you
   have), and **Save product**. It can be sold straight away. Only the name and
   category are needed. Tap **More** for the rest, such as the expiry date,
   brand, barcode or a price for buying 2 or 3.

---

## 3. Every day

### Stock comes in
- From a supplier: **Purchase → New Purchase Bill**, add the items (with the
  batch number and expiry printed on the packet), **Save Bill**. The items go
  into stock.
- More of a product you already have, without a bill: **Inventory → Stock**, pick the item, **Add to stock**.
- **Print labels** (on the bill or the stock line) and stick them on the items,
  so they can be scanned.

### Sell at the counter
Everything in stock can be sold straight away.

**POS & Billing**: scan the label (or search by name), and each scan adds the
item to the bill. **Pay Now**, enter the cash received (it shows the change to
give back), then **Sell**. The receipt prints. Expired stock is refused; someone
allowed to may still sell it by giving a reason, which is kept with the sale.

### Branches: your showrooms and the shops that buy from you
Until you add a showroom, everything stays in one stock, **Company**.

- **Add one:** **Branches → Add Branch**. Pick the type: **Own showroom** (yours:
  you send stock there and sell it there) or **External shop** (someone else's:
  **Owner** and **Phone** are needed). The type can't be changed later. To sell
  to an external shop, see **Selling to shops** below.
- **Send stock to a showroom:** open the showroom → **Send stock**, pick the
  item, batch and quantity, then **Send stock**. It leaves **Company** and is in
  the showroom at once. To undo it, send the goods back on a new slip
  (**Inventory → Stock Transfer**).
- **Sell there:** open the showroom → **Open counter**. The counter shows
  **Selling from** and the place. This phone or computer stays on that place until
  you tap its name and pick another. Look at it before the first sale.
- **Close a showroom:** send all its stock back first, then **Switch off** on its
  page. Its old bills and slips stay, and you can switch it on again.

### Selling to shops
Goods sold to an external shop leave from **Company**. The shop pays the **shop's
price**, never the MRP, and nobody can type a price or a discount on the bill.

**The shop's price**, the first that fits:
1. **Price for shops** on the product (Add Product or edit it → **More** under the
   size). Every shop pays this price.
2. The shop's own **% off MRP**: open the shop → **Price and credit** → **Its own
   percentage**.
3. **The normal price**: **Settings → General → Shop prices**.

**Credit (baki)** is off for each shop until you switch it on: open the shop →
**Price and credit** → **Credit (baki)**, with a limit in rupees and the days it
has to pay. With credit off, the shop pays each bill in full.

**Make a bill:** **Sales → Sell to a shop** (or open the shop → **New bill**).
1. **Pick a shop.** At the top you see what it **Owes**, **Credit left** and, in
   red, any late bill. A late bill is only a warning: you can still make the bill.
2. Scan or type the items, and the **Pieces** of each.
3. **Paid now:** the amount, and how (Cash, Cheque, Bank transfer, eSewa,
   Khalti). **Another way to pay** splits it, for example part cash and part
   cheque. What is not paid is **Baki**, with its pay-by date. Money already on
   the shop's account is used first, by itself.
4. If the baki takes the shop over its limit, the bill is stopped. Take more
   now, or, if you are allowed to "Manage shop credit", tick **Allow over the
   limit** (your name is saved on the bill).
5. **Goods taken by** (optional), then **Save and print**. Two papers print: the
   **Bill** and the **Delivery Slip**, which the shop signs when it counts the
   goods.

**The shop's page** (**Branches** → the shop): **What it owes** (Owes, Late,
Credit left, Bought this month), then its **Bills** (Paid, Part paid, Baki,
Late, Cancelled) and its **Payments**.
- **Take payment:** type the amount, how and the date, then **Save payment**. It
  pays the oldest bill first.
- **Cancel** a payment (a cheque that bounced, a mistake): the bills it paid
  are owed again.
- **Give money back:** when we owe the shop money (for example after a
  cancelled bill), **Give it back**. Otherwise the next bill uses it by itself.

**One bill** (Sales → Bills → the bill): what is still owed, **Print bill** and
**Print delivery slip** again (each says COPY), and **Cancel sale**. Cancelling
puts every item back in Company at once; money already paid stays on the shop's
account.

**Sold and received are two numbers.** Sales and profit count on the day the
goods go out; money counts on the day it comes in. **Sales** shows **Total
Sales**, **Received**, **Shops owe us** and **Profit**; the **Dashboard** shows
**Shops owe us** too. **Sales → Bills** has a filter: All / Counter / Shops.

**Who may do it** (Settings → Permissions): **Sell to shops** (Managers have it),
**Collect cash** to take later payments (Managers, Accountants), **Manage shop
credit** (only you, at first), and **Cancel sales** to cancel a bill or a
payment.

### Agents
An agent takes goods from the company to external shops, makes the bill there
on his phone and takes the money. His commission and the cash he hands over are
in **Agent money** below.

**Make an agent:**
1. **Settings → Staff → Add Staff**, with the role **Agent** (as for any staff).
2. Open the person → switch on **Agent: carries goods to shops**. He gets his
   own **bag**, a small stock place named "<his name>'s bag", and from now on
   he sees only his own shops.
3. To switch it off later, empty his bag and give his shops to someone else
   first.

**Give him shops:** open an external shop (**Branches** → the shop) → **Agent**
→ pick him. A shop has one agent, or **No agent (the office serves it)**. Only
the office can change it. Old bills and payments keep the agent who made them;
what the shop owes stays with the shop. **Branches** shows each shop's agent and
has an **Agent** filter. An agent may also add a new shop himself during a
visit: it is his at once, with credit off until you switch it on.

**Load and empty his bag** with a stock transfer slip: **Inventory → Stock
Transfer → New transfer**, **From** Company **To** his bag to load it, and the
other way to empty it. Goods may stay in the bag overnight. **Stock** shows each
bag as a place.

**What the agent sees:** he starts on his own **Home**: **My bag** (what he
carries, with expiry), **My shops** (what each owes, and late bills in red) and
**Today** (his bills, what he sold and the cash he took). His menu is short:
Home, Shops, Bills, Price list, Scan. He never sees another agent's shops, a
showroom, Company's stock, cost or profit.
- **New bill:** only his shops, and only goods in his bag ("In my bag: 10").
  The shop's price is fixed: no discount, no typed price. The bill and the
  delivery slip say **Agent: <his name>**.
- **Over the credit limit he is stopped:** he can't allow it. You or the office
  raise the limit or take a payment first.
- **Take payment** on his shops; each payment says who took it.
- **He can't cancel** a bill or a payment, or give money back. He asks the
  office.

**What the office sees:** **Sales → Bills** has an **Agent** column and filter.
A bill the office makes for an agent's shop still takes its goods from Company.

### Agent money
The agent keeps the cash he collects until he hands it over to the office. His
commission comes out of that cash, so the system shows what he must hand over.

**Set his commission** (only you): **Settings → Staff** → the agent → **Agent's
commission %** (a % of MRP on everything he sells). A bar shows an example on an
item with MRP Rs 200. Leave it empty to use each product's own %. A change counts
only on his new bills; an old bill's commission never changes. Commission never
prints on the Bill or the Delivery Slip.

**How he earns it:** a bill's commission is fixed when he makes the bill, and he
earns it as the shop pays that bill (cash, eSewa, cheque or bank, whoever takes
it). Only cash he takes himself adds to **Cash with you**. On a bill's page he
sees **Your commission**: earned, and still to come.

**What the agent does:** his **Home** shows **Cash with you Rs X** (or **The
company owes you**), where his cash went, and his last hand-over.
1. He gives the cash to the office and taps **Hand over**, with the amount (he
   may give less) and a note if he wants. It waits for the office.
2. Until the office confirms, he can **Withdraw** it.
3. **My money** (tap the card's title) lists every cash payment, commission and
   hand-over, with what is left with him after each.

**What the office does:** **Agent money** in the menu (needs **See agent money**
under the person's permissions).
- **Waiting to confirm:** count the cash, type what you counted, **Confirm**
  (needs **Confirm cash hand-overs**). If it is short or more, a red note says so
  and you get a bell alert. Nobody confirms his own. A confirmed hand-over never
  changes.
- One row per agent for the period: sold, cash taken, commission, handed over,
  what he holds now, and the last hand-over. Tap a row for his full list.
- **Pay <name>:** when the company owes him (his commission is more than the
  cash he held), pay him and he confirms on his phone that he got it.

**The bell** rings when a hand-over doesn't match, and when an agent holds cash
too long. Set how long on **Settings → General → Agent holding cash: warn
after** (3 days unless you change it).

**Profit:** the Dashboard's profit card shows **Agent commission Rs X**, and
profit already has it taken off. Sales with no agent are not changed.

### Shop logins
A shop that buys from you can have its own login. The owner (or a helper) sees
only that shop's own bills, payments and your price list, on a phone or a
laptop. Nothing else of yours: no stock, no costs, no other shop, no staff names.

**Add a login** (only you): **Branches** → an external shop → **Logins** → type a
name and an email → **Add login**. A temporary password and a QR show once: give
them to the shop. At the first login they choose their own password. A shop may
have several logins. A login stays with its shop for good.
- **Switch off** a login, or **Reset password**, on the same card. Switched off,
  they are logged out at once.
- **Switching the shop off** logs out all its logins too.

**What the shop sees:** a green bar with its name, and four tabs.
- **Home:** **You owe Rs X** (a red card when something is late), how much they
  can still buy on credit, late bills, **Bills to check**, and the last payments.
- **Bills:** every bill, newest first. On a bill: the items, the total, **Still to
  pay**, and both papers to print (Bill and Delivery Slip).
- **Payments:** what they have paid, and money given back.
- **Price list:** your shared price list (only while it is switched on: section 5).

**"I received it":** when the goods arrive, the shop counts them against the
Delivery Slip, opens the bill and taps **I received it**, or **Something is
wrong** with a short note (missing, broken or wrong goods). The answer is final.
A cancelled bill can't be answered.

**What the office sees:** on the bill's page, a green **Shop says: received** or
a red **Shop says something is wrong** with their note. "Something is wrong" also
rings the **bell** (for people who manage shops, and for that shop's agent):
tap it to open the bill, then call the shop.

**Turn parts off:** **Settings → Permissions → Shop login** has four switches:
**See own bills**, **See own payments**, **See the price list** and **Say "I
received it"**. Switched off, the tab is hidden for every shop login. Office
switches never reach a shop.

### Check how things are going
- **Dashboard:** sales, stock value, profit (only you), low stock, items
  expiring soon, and things waiting for your OK. Pick Today / This week / This
  month / This year.
- **Sales:** every bill, with its items. Open one to **Print again** or
  **Cancel sale**.
- **The bell** (top bar): low stock, expiring items and the daily sales summary.
- **Inventory → Expiry Alerts:** what expires soon.
- **Scan** (top bar): scan any label to see its price, stock and expiry.
- **Products:** tap a product to see it: its sizes and prices, **Stock in every
  place** (tap a place to see that stock) and its **Latest stock moves** (tap one
  to open its bill or slip; **See all** shows every move). To change it, tap
  **Edit**; only people allowed to "Add and edit products" see that button. **Delete
  product** is on the Edit page too.
- **Cards:** a card that says "show only these" shows just those rows when you
  tap it; tap it again to see all. Some cards open another page, for example
  **Total Stock Value** opens Stock.
- **Search stays:** after you search a list and open a row, **Back** brings you
  to the same list with the same search.

---

## 4. When something goes wrong

Nothing in PasalPal is ever really deleted, and every change is written down.

| Problem | What to do |
|---|---|
| A sale was wrong | **Sales** → open it → **Cancel sale**. The items go back into stock. Then sell again. |
| A purchase bill was wrong | **Purchase** → open it → **Cancel Bill**. Then enter it again. |
| Stock was damaged, expired or lost | **Inventory → Write-offs → New write-off** (with a photo). Staff write-offs wait for your **Approve**; yours go at once. |
| The shelf and the books don't match | **Inventory → Stock count → New count**, scan what is on the shelf, **Review**, send. Staff counts wait for your **Approve**. |
| Something was deleted by mistake | **Settings → Records → Deleted items** → **Restore**. |
| Who changed this? | **Settings → Records**: who, when, and what it was before. |
| A staff member forgot their password | **Settings → Staff** → open them → **Reset password**. You get a new temporary password and QR code to give them. |
| A staff member left | **Settings → Staff** → open them → **Switch login off**. Their records stay. |

---

## 5. Sharing your price list

**Reports → Price list** shows today's selling prices. **Switch on** makes a
link you can **Share** (for example on WhatsApp) with customers and shops.
**Switch off** stops the link at once. You can also print it or save it as a PDF.

---

## 6. Help

Call the developer for anything that doesn't work, or for a login you can't
open. Short videos will follow.

---

## For the developer (not for Prem Sir)

### Handover day: switch off the test logins

The test logins `e2e-admin@pasalpal.test` and `e2e-staff@pasalpal.test` live in
the real database. Profiles are never deleted, so switch them off:

1. Make Prem Sir's own login first (the script refuses to switch off the last
   Super Admin): `pnpm admin:create --email <his email> --name "Prem Sir"`.
2. `pnpm login:off --email e2e-staff@pasalpal.test` shows what it will do;
   add `--yes` to do it.
3. The same for `e2e-admin@pasalpal.test` (it is made ordinary staff, then off).
4. After this the e2e tests can't log in to the live database. Tests later need
   a separate Supabase test project.

### Connecting pasalpal.com later

1. Buy the domain on Namecheap.
2. Vercel → the project → **Settings → Domains → Add** `pasalpal.com` (and
   `www.pasalpal.com`). Vercel shows the records to add.
3. Namecheap → **Domain List → Manage → Advanced DNS**: add the records Vercel
   showed (usually an **A** record for `@` and a **CNAME** for `www`).
   Remove Namecheap's default parking records.
4. Wait until Vercel says **Valid Configuration** (minutes to a few hours).
5. Supabase → **Authentication → URL Configuration**: set the **Site URL** to
   `https://pasalpal.com` and add it to the redirect URLs.
6. Update the address at the top of this guide.
