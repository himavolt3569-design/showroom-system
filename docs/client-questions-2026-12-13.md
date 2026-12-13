# Questions for Prem Sir (2026-12-13): selling to shops

Showrooms and shops can be added now. Next is **selling goods to a shop (pasal)**
that isn't yours: you pick the shop and the items, and the system makes the bill
and the delivery slip.

Write his answer under each question. **If he isn't sure, use the default.**
The four marked ★ change how we build it, so ask those first.

## What he has already told us (no need to ask again)

- You set the shop's price. It is the same for every shop, and one shop can get a special price.
- A shop earns about 20–30% of MRP. (MRP Rs 200: the shop pays you Rs 140–160.)
- A shop pays **cash** at once, or takes it on **credit (baki)**. You set each shop's limit and days. It can pay in parts.
- Every delivery gets **two papers**: a Bill and a Delivery Slip, each with a place to sign.
- You are not VAT registered yet, so no VAT on these bills. It can be switched on later.
- Shops can return goods if the office approves, at the price they paid.
- Nobody owes you money from before: we start from zero.

## A. The price

1. ★ **How do you want to set the price a shop pays?**
   - **(a) A percentage:** "shops get 25% off MRP". The system works out every price. Harpic, MRP Rs 200: the shop pays Rs 150.
   - **(b) A price in rupees** typed for each product.

   *If unsure:* (a), one percentage for everything, and you can change it for any one product. A product with no MRP needs (b).
   **Answer (2026-12-13, through the developer):** both options must be there; either one will be used.
   *Our reading:* a percentage works out the price, and a price typed in rupees for a product is used instead of it.
2. **If (a): what percentage do shops normally get?**
   *If unsure:* 25%, the middle of the 20–30% you told us. You can change it at any time; old bills stay as they were.
3. **Does a shop pay less for each piece when it buys a lot, such as a full carton?**
   *If unsure:* no. The same price for each piece, whether it takes 1 or 100. (The "2 for Rs 280" prices stay for counter customers only.)

## B. The delivery

4. ★ **Until you have agents, who sells to the shops and takes the goods there?** You, someone in the office, or a driver?
   *If unsure:* you, or anyone you allow, makes the bill in the office. The name of the person who takes the goods is written on the delivery slip.
   **Answer (2026-12-13, through the developer):** he needs agents as soon as possible.
   *Our reading:* agents move forward in the build order, ahead of logins for shops.
5. **Do the goods for shops always go out of the company's stock, or sometimes from one of your showrooms?**
   *If unsure:* always from the company's stock.
6. **If the shop says "I got 10, not 12", or sends something back at the door, what should happen to the bill?**
   *If unsure:* a bill is never changed. The office cancels it with a reason, the goods come back into stock, and a new bill is made with the right number. (Later the shop confirms each delivery on its own phone.)

## C. The money

7. ★ **When a shop takes goods on credit, what limit and how many days should a new shop start with?**
   *If unsure:* 30 days, and no credit until you type a limit for that shop. So nobody gets credit by accident.
   **Answer (2026-12-13, through the developer):** credit is given shop by shop, so it must be an option on each shop.
   *Our reading:* each shop has credit on or off, its own limit and its own days. The default stays: off until he sets it.
8. **If a new bill takes the shop over its limit, should the system stop it, or only warn?**
   *If unsure:* stop it. Only you, or someone you allow, can let it through, and the system writes down who did.
9. **Can a shop pay part when the goods arrive and the rest later?** (Bill Rs 5,000: Rs 2,000 now, Rs 3,000 baki.)
   *If unsure:* yes.

## D. The papers

10. ★ **Can you send us a photo of a bill you give to a shop now, and of a delivery slip if you have one?** Please also ask your accountant what must be written on the bill while you are not VAT registered.
    *If unsure:* the **Bill** shows your company's name, address, phone and PAN, the shop's name and PAN, and for each item the MRP, the shop's price, the quantity and the total, then paid and baki. The **Delivery Slip** shows only the items and quantities, no prices. The accountant should still check the bill before the first real one.
    **Answer (2026-12-13, through the developer):** he has no bill today.
    *Our reading:* we design the bill and slip as in the default. What the law needs on the bill is still to be checked with an accountant.
11. **How many copies: one for the shop and one signed copy for you?**
    *If unsure:* yes, two of each, on A4 paper.

## E. The first shops

12. **Which 2 or 3 shops do you want to start with, and when?** Name, owner and phone are enough.
    *If unsure:* we build and test it first, then you choose them.

## Asked before, still open

These don't stop this part. If there is time, ask them too.

- **The agent's commission:** the agent collects Rs 160 from a shop and his commission is Rs 40. Does he keep the Rs 40 and hand over Rs 120, or hand over everything and get paid later? *If unsure:* he keeps it, and the system shows that he must hand over Rs 120.
- From the [list of 2026-12-08](client-questions-2026-12-08.md): **11** (how Harpic's quantity price works), **14** (what "the showroom sees the shop's sales" means), **15** (bills that print by themselves) and **16** (the company name, address, phone and PAN for the receipt; the shop's bill needs these too).
