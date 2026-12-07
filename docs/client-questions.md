# Client meeting guide: building the system from scratch

Everything we need to know before building from zero. Write his answer under each question.

## How to use this guide

- **Time:** about 2 hours. **★ = must ask.** If you only get 1 hour, ask only the ★ questions (about 30) and do the feature sorting sheet at the end.
- **If he isn't sure:** write down the *default* shown in italics. We can change it later.
- **Ask for real examples, not general answers.** "Tell me about the last shop your agent visited" gets better answers than "How do agents work?"
- **When he says "everything" or "all":** ask "If you could only have 3, which 3?"
- **Don't promise features or dates in the meeting.** Just collect answers. We decide after.
- **Record audio if he agrees**, so nothing is lost.

## Before the meeting, ask him to bring

Take photos of all of these. Real paper shows how the business actually works.

- [ ] A bill or invoice he gives to shops
- [ ] A delivery slip / challan, if he uses one
- [ ] The khata / ledger book where he writes what shops owe
- [ ] His product list and price list (paper or Excel)
- [ ] His list of shops and agents
- [ ] A bill that a shop gives to its customers
- [ ] Any Excel sheet or software he uses today

## Agenda

| Time | Part |
|---|---|
| 0:00 | A. The big picture |
| 0:10 | B. Follow one product from start to end |
| 0:20 | C. Products and categories |
| 0:30 | D. Your store and stock |
| 0:40 | E. Agents |
| 0:50 | F. Agent sells to shop: goods and money |
| 1:05 | G. Shops |
| 1:15 | H. Office staff, permissions and security |
| 1:25 | I. Reports · J. Bills and tax · K. Devices |
| 1:35 | L. Existing data · M. Look and feel |
| 1:45 | N. Priorities, deadline, budget, working together |
| 1:55 | O. Read back the ★ answers and agree on the next meeting |

## Already decided (no need to ask)

- You (Super Admin) are the boss and see everything: all stock, every agent, every shop, every sale and every shop's profit.
- You have office (HQ) staff, and each one has a role that limits what they can see and do.
- You store products from every category (Harpic, electronics and so on) and always know what you have and how many.
- Agents look after their own shops (Agent A → Shop A, B, C) and do everything for them there.
- Everything an agent sells to a shop is recorded: items, money and who did it.
- Shops are independent businesses. Each shop sees only its own data and never another shop's.
- Nobody can sign up from the login page. Shop accounts are only created from inside the system.

---

## A. The big picture (10 min)

1. ★ In your own words: what does the business sell, to whom, and how does the money come back to you?
   Answer:

2. ★ How do you run it today: paper, Excel, Tally, other software? Which part hurts the most right now?
   Answer:

3. ★ Why do you want this system now? Did something go wrong, or do you want to grow?
   Answer:

4. ★ Three months after the system goes live, how will you know it was worth it? (Example: "I know exactly how much each shop owes me, every day.")
   Answer:

5. What must this system NEVER allow? What is the worst thing that could happen?
   Answer:

6. What do you NOT want in it, because it would only confuse people?
   Answer:

## B. Follow one product from start to end (10 min)

7. ★ Take one real product, for example a Harpic bottle. Tell me every step, from when it comes to you until a customer buys it in a shop. Who handles it, what paper is made at each step, and when does money move?
   Answer:

8. At which steps do things go wrong today (missing goods, wrong counts, unpaid money, damage)?
   Answer:

9. Who checks the work at each step? Who can say "yes" or "no"?
   Answer:

## C. Products and categories (10 min)

10. ★ About how many products do you have? How many categories? Do categories have sub-categories (for example Cleaning → Toilet cleaner)?
    Answer:

11. ★ Does one product come in sizes or variants (Harpic 500ml and 1L, a fan in 3 colours)? Does each size have its own price?
    Answer:

12. ★ Units: do you sell by piece, box, carton, dozen, kg or litre? Can the same item go to shops by the carton and to customers by the piece? How many pieces are in a carton?
    Answer:

13. Do products already have barcodes from the manufacturer? Do you need to print your own barcode stickers?
    Answer:

14. What should we record for each product: name, brand, category, size, photo, product code, cost price, MRP, warranty, expiry?
    Answer:

15. Do some products have expiry dates or batch numbers (food, cleaning items)? Serial numbers and warranties (electronics)? Should the system warn you before items expire?
    *If unsure: record expiry for products that have one, and warn 30 days before.*
    Answer:

16. Who is allowed to add a product or change a price?
    *If unsure: only you and one office manager.*
    Answer:

## D. Your store and stock (10 min)

17. ★ Do you make products in your own factory, buy them from suppliers, or both?
    Answer:

18. ★ Should the system record what each product costs you, so you can also see your own profit?
    *If unsure: yes.*
    Answer:

19. Do you have one store or warehouse, or several? If several, do goods move between them?
    Answer:

20. How do goods come into your store? Should we record suppliers, purchase bills and what you owe suppliers, or only "stock came in"?
    *If unsure: only "stock came in" for the first version.*
    Answer:

21. Do you count stock by hand? How often? What happens when the count doesn't match?
    Answer:

22. What do you do with damaged or expired goods in your store?
    Answer:

## E. Agents (10 min)

23. ★ How many agents do you have now? Are they your employees or independent?
    Answer:

24. ★ When an agent visits a shop, do they bring the goods and hand them over right there? Or do they only take an order, with the goods delivered later?
    *If unsure: they bring the goods.*
    Answer:

25. ★ If they carry goods: how do they take goods from your store (a loading list?), and what happens to unsold goods at the end of the day or trip? Back to the store, or kept by the agent?
    *If unsure: they load in the morning with a list and return unsold goods in the evening.*
    Answer:

26. ★ Does each shop have only one agent, or can different agents visit the same shop? Can a shop be moved to another agent?
    *If unsure: one agent per shop, and you can move shops.*
    Answer:

27. Do agents have fixed areas or routes, or fixed visit days?
    Answer:

28. How are agents paid: salary, commission or both? Should the system calculate commission? Is it based on sales, or on money actually collected?
    Answer:

29. Can an agent create a new shop account alone, or do you approve it first?
    *If unsure: the agent creates it and you can suspend it.*
    Answer:

30. What must an agent NOT be allowed to do? (Examples: change prices, cancel a sale, see other agents' shops.)
    Answer:

31. Do you want to know which shops an agent visited today? With GPS location?
    *If unsure: a simple visit list with no GPS.*
    Answer:

32. Will agents use a phone? Is there internet everywhere they go, or must the system work without internet?
    Answer:

## F. Agent sells to shop: goods and money (15 min)

33. ★ Who sets the price the shop pays you? Is it the same for every shop, or different by shop or area?
    *If unsure: you set one price for all shops.*
    Answer:

34. ★ Can the agent give discounts or free items (offers like "buy 10, get 1 free")? Who approves?
    *If unsure: no discounts by the agent; offers are set by you.*
    Answer:

35. ★ Does the shop pay at once or later (udharo / credit)? Is there a maximum each shop can owe? How many days until a payment is late? Can it pay in parts?
    *If unsure: both are allowed, with a limit per shop and 30 days to pay.*
    Answer:

36. ★ Who collects the money: the agent, or the company directly? How do shops pay: cash, cheque, bank, eSewa, Khalti, Fonepay? If the agent collects cash, when and how do they hand it over, and who confirms it was received?
    Answer:

37. ★ Can a shop return unsold, damaged or expired goods? Who decides? How is the money adjusted?
    *If unsure: returns only for damaged or expired goods, approved by the office.*
    Answer:

38. What paper does the shop get when it buys: a bill, a VAT invoice, a delivery slip? Who signs it?
    Answer:

39. What if the shop says "I got 10, not 12"? How is that settled today?
    Answer:

40. Can a sale be cancelled or changed after it is made? By whom?
    *If unsure: only the office can cancel, with a reason recorded.*
    Answer:

41. Should shops get reminders about money they owe (SMS, Viber, WhatsApp)?
    Answer:

42. Some shops already owe you money today. Do you have a list of how much each one owes, so we can start with the right balances?
    Answer:

## G. Shops (10 min)

43. ★ How many shops now? How many in one year? What kinds of shops (supermarket, small kirana, electronics)?
    Answer:

44. ★ Can a shop also use this system to sell items from other suppliers, or only your goods?
    Answer:

45. ★ You want to see every shop's sales and profit. Do the shops know about this and agree to it?
    Answer:

46. ★ Do shops pay you to use the system (a monthly fee), or is it free because they buy your goods?
    Answer:

47. Who in a shop uses the system: only the owner, or also cashiers with their own logins?
    Answer:

48. What should we record for a shop: name, owner, phone, PAN/VAT, address, map location, photo, documents?
    Answer:

49. At the counter, do they scan barcodes or pick items from a list? How fast must it be (a busy supermarket queue)?
    Answer:

50. Who sets the price the shop charges customers: the shop, or you (a fixed MRP)? Can the shop give discounts?
    *If unsure: the shop sets its own price, but never above MRP.*
    Answer:

51. Do shops give udharo (credit) to their own customers? Do they need to track customer khata in the system?
    Answer:

52. Does the shop give customers a simple receipt or a 13% VAT bill? Are the shops VAT registered?
    Answer:

53. What should a shop see about its own money: sales, profit, what it owes you? Should it also record its own expenses (rent, salary)?
    Answer:

54. If a shop stops working with you, what happens to its account and its data?
    Answer:

## H. Office staff, permissions and security (10 min)

55. ★ Who are your office staff and what is each one's job (store keeper, accountant, manager…)? What should each one be allowed to see and do?
    Answer:

56. Which actions need your approval? (Price changes, big discounts, cancelling a sale, writing off money a shop owes.)
    Answer:

57. Should every change be recorded (who, what, when) so you can check later? Should anything ever be fully deleted?
    *If unsure: record everything, and nothing is ever fully deleted.*
    Answer:

58. How should people log in: email and password, phone number with an OTP code, or a PIN?
    Answer:

59. If an agent loses their phone or a staff member leaves, what should happen?
    *If unsure: you can switch their login off instantly.*
    Answer:

60. What cheating or theft worries you most? (An agent keeping cash, a shop claiming short delivery, staff changing numbers.)
    Answer:

## I. Reports (5 min)

61. ★ Which 3 to 5 numbers do you want to see first thing every morning?
    Answer:

62. Which reports do you need daily, weekly and monthly? Printed, Excel or PDF?
    Answer:

63. Should reports follow the Nepali fiscal year (Shrawan to Asar)?
    Answer:

64. Should agents see their own performance (sales, collections, commission)?
    Answer:

## J. Bills, tax and accounts (5 min). Ask his accountant if he isn't sure.

65. ★ Is your company VAT registered? Do you give VAT bills to shops?
    Answer:

66. Do you or the shops need IRD-approved billing software, or a connection to IRD's billing system (CBMS)? *(This is a legal question. Check with the accountant.)*
    Answer:

67. Does your accountant use other software (Tally or similar)? Should we export data to it?
    Answer:

## K. Devices, internet and language (5 min)

68. What devices does each person use: office (computer?), agents (Android phone?), shops (computer, tablet, phone)?
    Answer:

69. Printers: a receipt printer (58mm or 80mm), an A4 printer? Barcode scanners?
    Answer:

70. How good is the internet at shops and on agent routes? Are power cuts common?
    Answer:

71. English only, or Nepali too? BS dates, AD dates, or both? Amounts in lakh/crore format?
    Answer:

## L. Existing data and going live (5 min)

72. ★ What lists can we import: products, prices, shops, agents, current stock, money shops owe? Are they in Excel?
    Answer:

73. ★ Start with all shops at once, or try first with 1 agent and 2–3 shops?
    *If unsure: start small with 1 agent and 2–3 shops.*
    Answer:

74. Who will teach agents and shops to use it? Do they need a simple guide or video?
    Answer:

## M. Look and feel (5 min). Show him the current system if you can.

75. ★ In the current version, show me exactly what you didn't like. (Ask him to point at the screens; take screenshots or notes.)
    Answer:

76. Is there any app or software whose look you like (eSewa, Daraz, a shop POS you've seen)?
    Answer:

77. Simple screens with big buttons, or more information on each screen? Should it work well on a phone?
    Answer:

## N. Priorities, deadline, budget and working together (10 min)

78. ★ What is the ONE thing that must work on the first day?
    Answer:

79. ★ Fill in the feature sorting sheet below with him.
    Answer: (see sheet)

80. ★ By what date? Is the date fixed (for example before Dashain) or flexible?
    Answer:

81. What is the budget? Who pays the monthly running costs (server, domain, SMS), and about how much per month is okay?
    Answer:

82. Who owns the code and the data? Who fixes problems after launch?
    Answer:

83. ★ When we have questions later, who answers, and how (Viber, WhatsApp, call)? How quickly? Can we have a fixed 30-minute check-in every week?
    Answer:

84. Who will test new parts before agents and shops use them?
    Answer:

## O. Closing (5 min)

- Read back the ★ answers to him and get a clear "yes".
- Agree the date of the next meeting or check-in.

---

## Feature sorting sheet (question 79)

For each feature, tick one: **Must** (day 1), **Soon** (first months), **Later**, or **Never**.

| Feature | Must | Soon | Later | Never |
|---|---|---|---|---|
| Login and roles (you, office staff, agents, shops) | | | | |
| Products, categories, sizes and prices | | | | |
| Your store stock (in, out, counts) | | | | |
| Buying from suppliers (purchase bills, supplier dues) | | | | |
| Giving goods to agents, returning unsold goods | | | | |
| Agent sells to a shop (bill) | | | | |
| What each shop owes you (khata) and payments | | | | |
| Returns from shops | | | | |
| Shop counter sales (POS) | | | | |
| Shop's own stock | | | | |
| Shop's customer udharo (credit) | | | | |
| Shop expenses (rent, salary) | | | | |
| Profit reports (yours and each shop's) | | | | |
| Agent commission | | | | |
| Agent visit list / GPS | | | | |
| Printing barcode stickers | | | | |
| VAT bills / IRD billing | | | | |
| Works without internet | | | | |
| SMS / Viber reminders | | | | |
| eSewa / Khalti / Fonepay online payments | | | | |
| Nepali language | | | | |
| Excel / Tally export | | | | |
| Separate mobile app | | | | |
