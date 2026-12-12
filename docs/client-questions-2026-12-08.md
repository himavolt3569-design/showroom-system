# Questions for Prem Sir (2026-12-08)

His 3 requests (relayed 2026-12-08):
1. Each staff member gets a dashboard with their own sales for the day, week, month and so on.
2. Next, he wants to see: **sales, purchase / item entry, categories, POS (counter) and barcodes**.
3. Harpic: a customer may buy 1, 2 or 3 pieces, and the price can differ by quantity. How do we handle it?

Write his answer under each question. **If he isn't sure, use the default.**

## A. Sales and the counter

1. **When you say "sales", do you mean selling to customers at your own showroom counter?**
   *If unsure:* yes. Selling to external shops through agents stays in Phase 2 (you have no external shops yet).
2. **Is it OK if the first counter (POS) needs internet?** Working without internet comes later.
   *If unsure:* yes, internet first; offline later.
3. **Is the showroom in the same building as the warehouse, with one stock? Or does stock move from the warehouse to the showroom?**
   *If unsure:* separate. Stock moves warehouse → showroom with a transfer slip, so each place shows its own stock.
   *Note (2026-12-09):* we know the goods come from your own factory. What we need to know is whether the showroom counter sells from its own shelf stock (counted apart from the factory/warehouse) or straight from the one warehouse stock. Until you say, the system keeps them apart.
   **Answer (2026-12-12, through the developer):** one company stock. Products belong to the company, which will send goods to shops and other showrooms. There are none to send to yet.
4. **Receipt printer at the counter: 58mm, 80mm, or A4?**
   *If unsure:* 80mm, with A4 as an option.

## B. Staff sales dashboard

5. **Which staff sell?** Only the showroom salespeople, or office staff too?
   *If unsure:* anyone who makes a sale at the counter. Every sale records who made it.
6. **What should each person's dashboard show, apart from sales for today / this week / this month?**
   *If unsure:* total sales (Rs), number of bills, items sold, their top 5 items, and cash vs eSewa/Khalti/bank totals. Week = Sunday to Saturday. Month = Nepali (BS) month.
7. **Can staff see each other's sales, or only their own?**
   *If unsure:* only their own. You (Super Admin) see everyone's, side by side.

## C. Purchase / item entry

8. **When you buy goods (from a supplier or another company), do you want to enter the purchase bill?** (supplier, bill number, date, items, quantity, cost)
   *If unsure:* yes. Entering a purchase bill adds the items to stock.
9. **Goods from your own factory: are they entered as "stock in" without a supplier bill?**
   *If unsure:* yes.

## D. Barcodes

10. **Harpic and other companies' products already have a barcode printed on them. Should we scan that barcode, and print our own only for your own products?**
    *If unsure:* yes. Both work: the company's printed barcode, and our own label.

## E. Harpic: price by quantity

11. **Which of these is how you price Harpic?**
    - **(a) Price for a set:** 1 piece Rs 150, 2 pieces Rs 280, 3 pieces Rs 400. If someone buys 5, the system picks the cheapest mix for the customer (3 + 2 = Rs 680).
    - **(b) Price per piece drops after a number:** 1–2 pieces Rs 150 each, 3 or more Rs 135 each.
    *If unsure:* (a), price for a set. It never makes odd paisa amounts.
12. **Is the quantity price only for counter customers, or for shops too?**
    *If unsure:* counter customers only. Shops have their own price (Phase 2).
13. **Can staff at the counter change the price by hand?**
    *If unsure:* no. Only you, or someone you give that permission.

(Selling a whole carton vs single pieces is already planned: each size can have a carton price and a piece price.)

## F. Added 2026-12-09: shops and the showroom

14. **You said a shop's sales should also show "in the actual showroom: from this shop, this many items were sold and the stock is this much". Which do you mean?**
    - **(a)** Your showroom (and you) can see each shop's sales and stock, as a report.
    - **(b)** Shops get their goods from the showroom, so a shop's sale lowers the showroom's stock too.
    *If unsure:* (a). Each place keeps its own stock; you, and the people you switch on, see every shop's sales and stock. Agents see only their own shops' sales and stock, and only if you switch that on.
15. **The bill should print by itself when you press Sell. Is it OK if the counter computer runs Chrome in a special "print straight away" mode?** (We set it up once; the setup guide shows how. Without it, the print window opens and staff press Print.)
    *If unsure:* yes, on the counter computer. On phones the print window opens.

## G. Added 2026-12-10: the receipt

16. **What should the top of the counter receipt say? Please give: the company name, the address, the phone number, and the PAN / VAT number.** (You can also type them yourself on Settings → General.)
    *If unsure:* until you give them, the receipt says "PasalPal" and shows no address, phone or PAN.
