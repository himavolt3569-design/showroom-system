# Client meeting guide: building the system from scratch

> Everything we need to know before building from zero. Write his answer under each question.

## Meeting Details

- **Client:** Prem Sir
- **Business / Company:** _Not set_
- **Date:** 2026-12-04
- **Interviewer:** _Not set_
- **Audio Recording Consent:** No / Not confirmed
- **Progress:** 81/84 answered · ★ Must-Ask: 31/33 · Features sorted: 23/23
- **Exported:** 12/4/2026, 7:54:48 PM

## Before the meeting, ask him to bring

- [ ] A bill or invoice he gives to shops
- [ ] A delivery slip / challan, if he uses one
- [ ] The khata / ledger book where he writes what shops owe
- [ ] His product list and price list (paper or Excel)
- [ ] His list of shops and agents
- [ ] A bill that a shop gives to its customers
- [ ] Any Excel sheet or software he uses today

## Already decided (no need to ask)

- You (Super Admin) are the boss and see everything: all stock, every agent, every shop, every sale and every shop's profit.
- You have office (HQ) staff, and each one has a role that limits what they can see and do.
- You store products from every category (Harpic, electronics and so on) and always know what you have and how many.
- Agents look after their own shops (Agent A → Shop A, B, C) and do everything for them there.
- Everything an agent sells to a shop is recorded: items, money and who did it.
- Shops are independent businesses. Each shop sees only its own data and never another shop's.
- Nobody can sign up from the login page. Shop accounts are only created from inside the system.

## A. The big picture (10 min)

### ★ 1. In your own words: what does the business sell, to whom, and how does the money come back to you?

The business will basically sell a lot of category item it may be cleaning item it may be any other product it will sell basically via agent or it might get sold directly to the specific shop the money this is the tricky part the money either will come from the agent where agent will get the commission or directly the shop will provide to us we'll take the commission from there.

### ★ 2. How do you run it today: paper, Excel, Tally, other software? Which part hurts the most right now?

For now we are using Paper and the most furating part is a lot of details gets get missed sometimes pain is not working, sometimes something is not working, sometimes people forget to write their specific financial detail or any current kind of detail, the stock detail

### ★ 3. Why do you want this system now? Did something go wrong, or do you want to grow?

Our storeroom was very small and we didn't think that was very important to us but now as we are growing and there will be more than hundred categories and we are planning to open a lot of businesses a lot of shops I think this system would help our shop as well as the shop that basically are already there intact

### ★ 4. Three months after the system goes live, how will you know it was worth it? (Example: "I know exactly how much each shop owes me, every day.")

Basically I got a lot of businesses and for now I just have to stay with the pen and paper on my hand and talk about this business. But with this system, it will be very easy for me basically to just work on other businesses. Even though I got staff available, but they are also not enough, and I'll know the exact how much Itsov owes me, how they are doing the profit loss-wise, and all the financial details, all the stock management. It will be very easy for me

### 5. What must this system NEVER allow? What is the worst thing that could happen?

I think it would be the breaking part, you know, stock management, category management, payments, delivery, drop-in, drop-out, drop-off, agents, commissions, commissions directly to the shop that it should not break. All the features should be really real-time and working perfectly without any issue. And there are a lot of, but specifically telling that this would be the feature that would just make it break and it should not never allow it's just hard for me

### 6. What do you NOT want in it, because it would only confuse people?

Basically the UI part must be very smart enough and it should be very clear cut to all the agents all the shop for me and there will be the staff best access system as well so to the staff it for now in the system that you have created it's very congesting and most of the people even I am not understanding what's happening

## B. Follow one product from start to end (10 min)

### ★ 7. Take one real product, for example a Harpic bottle. Tell me every step, from when it comes to you until a customer buys it in a shop. Who handles it, what paper is made at each step, and when does money move?

For example, I got the Harpic now when it comes to me we got the factory and it produces to us and no we won't sell directly to the customer if we want we can put that feature actually it would be just great but for now I have just thought of my store my showroom to directly store in commission or me to attend to store and store will sell to the customer but if you are telling then well we can do we can add that specific feature as well that is our showroom directly to customer and there will be the discount and everything

### 8. At which steps do things go wrong today (missing goods, wrong counts, unpaid money, damage)?

As I already discussed, a lot of businesses and I have to focus on all the businesses. The thing is missing goods, wrong counts, unpaid money, damages, missing of the items and a lot of other features. The stock not working properly, not knowing whom I have given the specific stock or specific product to and talking about the barcodes and all, like everything is just messy

### 9. Who checks the work at each step? Who can say "yes" or "no"?

We basically haven't thought of it, but as I already discussed, we will have master admin that is me or super admin. Then there will be the staff, there will be the agents, there will be the store owners, and now you've told me new thing. There will be the customers. So it's all depends on you because I haven't thought of it properly

## C. Products and categories (10 min)

### ★ 10. About how many products do you have? How many categories? Do categories have sub-categories (for example Cleaning → Toilet cleaner)?

Yeah, this is the most important part where talking about the products because we might have more than 100 categories, and yeah, we will have soft categories. For example, we'll have Harpic with 700 ml, 500 ml, 600 ml with different pricing and the thing to think about here is how are we going to give the discounts and how are we going to take the commission of agents or customers or store owners as well, stock owners, so it's very crazy. But let's see what will happen. But yeah, for now, we'll have a lot of categories, maybe 100 to 100, and yeah, we'll have subcategories

### ★ 11. Does one product come in sizes or variants (Harpic 500ml and 1L, a fan in 3 colours)? Does each size have its own price?

Yes, as I just discussed in question number 10, we will have a lot of variants like 500 ml, 1 liter, 600 ml and each size has its own price, obviously

### ★ 12. Units: do you sell by piece, box, carton, dozen, kg or litre? Can the same item go to shops by the carton and to customers by the piece? How many pieces are in a carton?

We can't be 100% sure about this because we might sell some items in pace. For example, we might have to sell Harpik cleaner in liter or milliliter and we might have to sell some other items in cartoon and dozens, so it's totally not 100% the same thing

### 13. Do products already have barcodes from the manufacturer? Do you need to print your own barcode stickers?

No, because we are the manufacturer, so this is the craziest part that we are going to give the feature that one can print their own barcode stickers and they are going to paste it. And for example, if I got the noodles package, then we'll create our own barcode and we'll paste that there in the barcode

### 14. What should we record for each product: name, brand, category, size, photo, product code, cost price, MRP, warranty, expiry?

Most importantly name, brand, category, size, picture is obvious, product code, cost price, MRP, warranty and expiry all are important aspect. And if there are any other which I'm not able to recall right now, you can just add those things as well

### 15. Do some products have expiry dates or batch numbers (food, cleaning items)? Serial numbers and warranties (electronics)? Should the system warn you before items expire?
_If unsure: record expiry for products that have one, and warn 30 days before._

Yeah, this is the beautiful aspect where you asked me this question because I was not thinking of it, but yeah, some of the items will obviously have expiry dates, and well, one should actually warn us before the item expires. Not just me, if SOP owner have this system, because agents obviously will create store owner or the shop owner their own account, right? And they should also know that that item is going to expire because they will have this specific barcode and barcode scanner, and as soon as they scan the barcode, well, they should see that that item is expiring or whatever is their specific thing

### 16. Who is allowed to add a product or change a price?
_If unsure: only you and one office manager._

So, this is the tricky part because I want to have role-based access system where I can provide my specific staff the opportunity or the access to it. But I think master admin that is me and the manager or whoever stuff I provide that access to is the one

## D. Your store and stock (10 min)

### ★ 17. Do you make products in your own factory, buy them from suppliers, or both?

Okay, I'm talking about producing my on my own factory, but sometime someday I might have to buy them from the suppliers. So I'll say both

### ★ 18. Should the system record what each product costs you, so you can also see your own profit?
_If unsure: yes._

Yes, I think that would be just a beautiful thing to just take a look at my own profit, but the thing is, it should be only accessible to me that is either super admin or master admin, whatever you want to call me, only should be seen by me. None of the other person, like any staff or any other one

### 19. Do you have one store or warehouse, or several? If several, do goods move between them?

We should think of the future because scalability is the thing that is the most important and if I have to say for now I only got one warehouse but in future I have a plan to open two to three more stores or more warehouse so yeah I'll just go with a several option here

### 20. How do goods come into your store? Should we record suppliers, purchase bills and what you owe suppliers, or only "stock came in"?
_If unsure: only "stock came in" for the first version._

This is the craziest part because I think there should be the option to toggle both of the things, you know. If I want record suppliers, purchase bills, and stock. So I can just enable or disable any that I basically would like. There should not be just one thing because, once again, repeating question number 19, it's all about future, not just for now

### 21. Do you count stock by hand? How often? What happens when the count doesn't match?

This is the most irritating part of the job because we have to count everything by the hand every single time, and when it doesn't doesn't matter, we have to recount. For example, if we cut thousand of the items counting thousand once again, it's just a huge and heavy part, so yeah, to fix this issue. This is kind of the system that would just help me a lot.

### 22. What do you do with damaged or expired goods in your store?

We have never thought of this one because we got the heart peak and other items for now and we feel like those things get sold off pretty quick so we have no any proper idea of it. But if you got any plan you can just apply that or you can go with that, you can process with that basically

## E. Agents (10 min)

### ★ 23. How many agents do you have now? Are they your employees or independent?

For now there are no agents but I would like to add agents in near future and I will be adding there are employees, there are a few employees who are in reception section and product packaging section, things like that

### ★ 24. When an agent visits a shop, do they bring the goods and hand them over right there? Or do they only take an order, with the goods delivered later?
_If unsure: they bring the goods._

As I once again told you we for now doesn't have any agents so we got no proper idea of agents but your question is genuinely interesting for now for now I mean to say it should be like you know they would just bring the goods and hand them over right that would be the courageous.

### ★ 25. If they carry goods: how do they take goods from your store (a loading list?), and what happens to unsold goods at the end of the day or trip? Back to the store, or kept by the agent?
_If unsure: they load in the morning with a list and return unsold goods in the evening._

They load in the morning with the list and return unsold goods in the evening, or sometime if they just shel the items quickly, then they would just get back in the afternoon as well

### ★ 26. Does each shop have only one agent, or can different agents visit the same shop? Can a shop be moved to another agent?
_If unsure: one agent per shop, and you can move shops._

I'm thinking of one shop with one isn't because having multiple agent for one shop that would be confusing to the shop owner as well as us. So yeah, and yeah, you can move the shops basically to another agent if they don't like this agent or if there is some issue with this agent, they can just request us to the super admin or master admin and we'll be right there to help them

### 27. Do agents have fixed areas or routes, or fixed visit days?

Yeah, I think it would be just generous because that is what I am thinking about. They will have the fixed areas, fixed route, and fixed visited. Maybe every day, maybe someday, or there might be the connection between the shop and shop owner and the agents, and they could just talk to each other as well

### 28. How are agents paid: salary, commission or both? Should the system calculate commission? Is it based on sales, or on money actually collected?

Okay, now is the greatest question because agents should pay by their salary as well as commission and both there will be the option. Basically, what I want is there should be the option as well to toggle on or off all the options. Yeah, system should calculate the commission, but if we allow if master admin allow we can edit the commission as well it is based on the shells or money collected, it might be any. So, Master Admin would be the perfect fit. If Mash Radmin selected the shells on the best of shells and they should just calculate the commission, the system should calculate the commission, it will, but if master admin disabled this, then master admin can actually put their own amount of commission percentage, and it would just be beautiful out there. And if master admin allows or super admin allows a specific agent to just edit the commission by yourself, then that should also be an option

### 29. Can an agent create a new shop account alone, or do you approve it first?
_If unsure: the agent creates it and you can suspend it._

Isn't has the access to create a new shop account alone but in case of any fraudulence case what will you do? We have not thought of this but the thing is, what if agent does because I'm the master admin super admin and I can control anything well I'll be right there watching all of the agents work and if I don't like anything I'll be right there catching him

### 30. What must an agent NOT be allowed to do? (Examples: change prices, cancel a sale, see other agents' shops.)

Agents should not be allowed to change the price, cancel the sale, see the agent's shop, see any of the important or crucial data, should not be able to allow what super admin or master admin haven't gave the access to him. So, if there are any other, I have not thought of much, but whatever you told me, I am just repeating you back. I'm sorry for that. But well, if there are any other, you can just apply to that as well

### 31. Do you want to know which shops an agent visited today? With GPS location?
_If unsure: a simple visit list with no GPS._

That would be the perfect thing a simple widget list but I think a GPS that would be way far above so yeah no GPS but a simple widget list from the shop log as well shop owner log as well as well as the agent's log and list

### 32. Will agents use a phone? Is there internet everywhere they go, or must the system work without internet?

Agent basically will use their phone, but this is one of the most finest question I have heard because internet won't be there everywhere. We are talking in the context of Nepal, and we all know people doesn't use doesn't have internet connection everywhere, and they have to use the mobile data, which they do not prefer to use every single time. So, if it's possible to make system work without internet, that would just be fragrance in the gold

## F. Agent sells to shop: goods and money (15 min)

### ★ 33. Who sets the price the shop pays you? Is it the same for every shop, or different by shop or area?
_If unsure: you set one price for all shops._

It's the thing to think because I don't know the pr price will be set by Master Admin for now but as I already discussed above there should be something called role-based access system so whichever whoever the master admin or super admin wants to provide the access to well he can and while providing this access there should be not just the role base for example there is the agent there is the office director there is the manager in manager as well master admin should be able to see all the managers and if he wants to give specific access to for example manager G he should be able to provide that so yeah I think the price should be happening on that thing and is this same for this every shop maybe yes this is the yes but once again having an option to give a separate thing that would just be the perfect

### ★ 34. Can the agent give discounts or free items (offers like "buy 10, get 1 free")? Who approves?
_If unsure: no discounts by the agent; offers are set by you._

No, discounts by isn't I don't think would be the perfect thing but offers will be set by me so yeah I think it's not the staff thing but in future if I think about if it I'll just be right there with you and I'll just ask you to change it so better once again leave it as an option, Which super admin can enable or disable the access

### ★ 35. Does the shop pay at once or later (udharo / credit)? Is there a maximum each shop can owe? How many days until a payment is late? Can it pay in parts?
_If unsure: both are allowed, with a limit per shop and 30 days to pay._

Both are allowed, but once again, the same thing: there will be the role-based access system, and it depends on my mode if they can paint paths or will there be a specific shop with a specific maximum which can be owed, and that is based on my mode. And if I don't want to edit anything, I'll just give the access to any other stuff, so there should be that option. So, option is very important. Every singlewhere you can put the option out there. How many days until payment? If I want, I'll just put that to six months, maybe three days. You know, I'll just edit that according to my mood

### ★ 36. Who collects the money: the agent, or the company directly? How do shops pay: cash, cheque, bank, eSewa, Khalti, Fonepay? If the agent collects cash, when and how do they hand it over, and who confirms it was received?

Okay, I think for now we can just leave that on the agent because agent will be playing huge importance in the money collection. But the thing is, the risks should be considered because how much money the shop owner has to give, and what the hell are agents doing with the money? And are they giving us the complete money with their commission basically cut off? Should be seen, and shop can pay via cash, check, bank, isva, cultivation, whatever they like. If the agent collects the cash, they should hand over and they should hand over to the specific staff or even me because this is the beautiful thing about this system. We are not just working here to do one thing, we are here to basically talk and we are here to basically maintain the complete system. So yeah, I think should give to the specific person I select or me directly, and the confirmation of the receipt should be updated in the system as well

### ★ 37. Can a shop return unsold, damaged or expired goods? Who decides? How is the money adjusted?
_If unsure: returns only for damaged or expired goods, approved by the office._

Yeah, shop should be able to return unsold damaged or expiry goods, but it should be approved by the office and money adjustment. This is the very healthy question, but I have never thought of it. How is the money adjusted? I think just like the product price, price may be different in different parts, but whatever product, whatever price they have bought that specific product on, we can just make the system understand the logic, use the beautiful mathematical formula to calculate the risks and how much money should we give back if office super admin or any staff with access decide so yeah it should be the very crucial part of this system

### 38. What paper does the shop get when it buys: a bill, a VAT invoice, a delivery slip? Who signs it?

_[No answer recorded]_

### 39. What if the shop says "I got 10, not 12"? How is that settled today?

We are basically creating this system to stop such kind of scam and fraudulence if shopkeeper says I got 10 not 12 that should be seen via the system of super admin staff agents and store itself because if agents took two wealth items if agents took 500 pieces or 500 items of that specific thing and he gave 10 specific items to that specific shop and shopkeeper wanted twelve but at the end of the day and if he hides two of them at the end of the day now we won't have anything so nah bro it's it's a very complicated one it's very intricate that is why we are creating the system it's not my job to think about it if it's your job so think very wisely how are we going to just get everything work perfectly

### 40. Can a sale be cancelled or changed after it is made? By whom?
_If unsure: only the office can cancel, with a reason recorded._

Yeah, if and only if the official and proper reason is given and only the offic can or superadmin can or specific staff with the access can agents if given access else no manager if given access else no

### 41. Should shops get reminders about money they owe (SMS, Viber, WhatsApp)?

Shops should actually get the reminders about the money they owe via maybe the system itself. Systems should calculate the thing, system should be able to have notifications as well with each and every delivery, with each and every invoice created. All the thing will be saved in the specific part of this section or the settings or unit history, every single thing. Like if shop gets 10 items today, and if that is recorded, it will just get recorded in the items tab or something like that. So, just like that, there will be the notification thing, and the system itself will calculate how much money is remaining to get. And the system won't just see the specific shop system, but it will also be able to see just shopkeeper won't know about this one, but a system of shopkeeper will also be able to read the stock and thing, like the you know, how much money left, not the stock completely, but the how much money is left, and such kind of things of agents. So, it would just not be very confusing at the end of the day, where shopkeeper has 2200 and agencies saying 1400. So, if there is any mismatch like that, system should alert both of the thing, and alerting both basically means alerting super admin itself as well, and super admin will just allow any of the agents or shopkeeper or any stuff he wants. Just he can say, just go and fix that thing, and it should just get fixed

### 42. Some shops already owe you money today. Do you have a list of how much each one owes, so we can start with the right balances?

They might but no, I got no any list so we are just starting the system very fresh

## G. Shops (10 min)

### ★ 43. How many shops now? How many in one year? What kinds of shops (supermarket, small kirana, electronics)?

For now we got 4-5 swaps. Basically, we are not selling items to the shops, but we are directly going to the big universities or schools or colleges and we're selling the items there. So there is no fixed data. But you can say Small Kirana is the perfect thing right now. We got the kind of shops

### ★ 44. Can a shop also use this system to sell items from other suppliers, or only your goods?

_[No answer recorded]_

### ★ 45. You want to see every shop's sales and profit. Do the shops know about this and agree to it?

Yes, they are more than happy because there are many shopkeepers who doesn't have any idea on how to see Profit and Loss and They agreed on this feature where they can easily see their Profit and Loss  from their own system and If any confusion occurs they can directly consult to our office.

### ★ 46. Do shops pay you to use the system (a monthly fee), or is it free because they buy your goods?

It is completely free. Yeah, it's gonna be completely free. No any monthly fee. If they want to provide us monthly fee, well, that's very good. But the commission will be there, by the way, which is the most important thing out there

### 47. Who in a shop uses the system: only the owner, or also cashiers with their own logins?

Okay, this is the greatest thing because I want owner and cashiers with their own logins, but it should not be complicated because there will be a lot of shops, and if we provide email ID and password or specific shop ID and password, well, it's gonna get a very long time, you know, because agents have to also work not just on one shop but multiple shops. You know, agents might have 15 shops in a day, and if a shop has owner, cashier, receptionist, and manager, now their entire day will just go there. But the account created to the owner should not have the features where he just creates a new account and they start a new business out of there. No, but yeah, I think there should be the specific thing where each system should be used by owners or cashier or whoever they want. Now, give access to

### 48. What should we record for a shop: name, owner, phone, PAN/VAT, address, map location, photo, documents?

name, owner, phone, PAN/VAT, address, map location, photo, documents, stocks, products own, product sold, product remaining, prices everything. That would help Shops, Agents as well as Our System/Company.

### 49. At the counter, do they scan barcodes or pick items from a list? How fast must it be (a busy supermarket queue)?

It should be snappy fast. they should have access to Barcode scanning from their own mobile phone as well as in case their phone isn't working they should have list access as well where they can maintain everything. It should be super fast, it should be ridiculously amazing and it shouldn't feel like a small kirana or big supermarket because every single product, every single thing that we are building the system is basically we are hoping, we are thinking for thinking any small store, also as a huge supermarket. So yeah, everything should be quite fast. And if online thing is not working, as we already mentioned above, it should be offline support as well

### 50. Who sets the price the shop charges customers: the shop, or you (a fixed MRP)? Can the shop give discounts?
_If unsure: the shop sets its own price, but never above MRP._

the shop sets its own price, but never above MRP we set.

### 51. Do shops give udharo (credit) to their own customers? Do they need to track customer khata in the system?

Every single thing is trackable and even if they give to the credit that will seamlessly real time comes and it will stay in the shops log shop system agent system super admin system offices system and yes they need if there is the customer kata then they need to track that in the system as well

### 52. Does the shop give customers a simple receipt or a 13% VAT bill? Are the shops VAT registered?

It might differ. Some might be VAT registered, some might not. So it's basically the shop specific, not the feature that we anyone can just 100% take on. So yeah.

### 53. What should a shop see about its own money: sales, profit, what it owes you? Should it also record its own expenses (rent, salary)?

A shop should see sells profit, what it owes you, what it owes from the customer. It should also record, no, it should not record any expenses, own expenses like rent or salary. Why would we need that? Right, so yeah, just about the system, just about the product that we sell is the important thing

### 54. If a shop stops working with you, what happens to its account and its data?

We never thought of it. This is one of the most curious questions you have asked. You need to get the answer to us, please. Because we have no idea what will even happen.

## H. Office staff, permissions and security (10 min)

### ★ 55. Who are your office staff and what is each one's job (store keeper, accountant, manager…)? What should each one be allowed to see and do?

For now there is no nothing I have to think about it because we might hire storekeeper, we might hire accountant, we might hire manager in future. So yeah, it's all about them. And what each one should be allowed to do? Well, you will provide all the features and I'll for example go to the manager section, click on the specific manager, or I can just click on the manager, allow all the permissions, and click on this specific manager and disable few permissions to him. Click on the manager B, allow those permissions that I disable for the manager A, and I might just disable all the features. So yeah, it totally depends on this specific person.

### 56. Which actions need your approval? (Price changes, big discounts, cancelling a sale, writing off money a shop owes.)

every single action or we will have a toggle button as always we will have options so yeah it is genuinely the beautiful part having an option for everything

### 57. Should every change be recorded (who, what, when) so you can check later? Should anything ever be fully deleted?
_If unsure: record everything, and nothing is ever fully deleted._

Record everything and nothing will be ever fully deleted from SOP perspective, from agents perspective, from staff perspective, it will get fully deleted. But for me, whatever they delete will have specific delete a tab where we can see the specific staff name and whatever they deleted in the specific date, we can just filter them out as well. So, yeah, that would be just beautiful. Also, stuff same for agents, same for customers, and same for anyone

### 58. How should people log in: email and password, phone number with an OTP code, or a PIN?

Now talking about this one we in shop email and password phone number with OTP or a pin that is very generic one. What we can do is we can create a specific code for the specific shop. For example shop A there might be a random login code and password which they can use to log into the system. But what might happen is isn't A might provide for example H one B two this is the ID and admin password and as an A might just go to another shop and he might provide H1B3 and admin as a password now for in instance admin for example shop B mystically at H1B two and password admin that will just open in a snap right that is not secure so it should be very secure and it should be very working workable as well and it's a huge internal system so we are just talking about the shop share same might go with agents same might go with the staff same might go with the managers any other people so we need to think very interestingly here if we provide email and password as well I think it would just take a huge time it's just a time-consuming method right well you know you have to just plan for this first

### 59. If an agent loses their phone or a staff member leaves, what should happen?
_If unsure: you can switch their login off instantly._

If agent loses their phone or a staff member leaves then well you can basically switch their logo instantly because there is no need to just put them login and put everything in risk or if there is any other thing we can do that would just be crazy and beautiful as well but it's kind of like a technical thinking and you should do it

### 60. What cheating or theft worries you most? (An agent keeping cash, a shop claiming short delivery, staff changing numbers.)

Every single threat What is me agent keeping the cash, shop claiming shot deliveries, staff changing numbers, shop claiming they didn't even get the delivery and a lot of things staff complaining they didn't get the salary agents complaining their specific commission was cut off a lot of things like that very small details but he was impacted you know and these are just a few I am explaining but there are a lot

## I. Reports (5 min)

### ★ 61. Which 3 to 5 numbers do you want to see first thing every morning?

_[No answer recorded]_

### 62. Which reports do you need daily, weekly and monthly? Printed, Excel or PDF?

Okay, I will just tell you about the Delhi and you will think of weekly and monthly by yourself. I need a printed, I should be able to print it, I should be able to view it, I should be able to save it in the system itself, even without printing and it should be in a history with the number or the date specific time. Okay, so in Delhi, I want to see the total money shop owes me, overdue money, and stock running a little and all the stocks remaining, stock value, profit loss of every single shop and best agent out there with the goods expiring soon

### 63. Should reports follow the Nepali fiscal year (Shrawan to Asar)?

Yes, that is what all about.

### 64. Should agents see their own performance (sales, collections, commission)?

Yes, they should have their own dashboard. Not just agents but all the worker, all the staff should have their own specific dashboard as well, and all the shop owners should also have this specific dashboard for that.

## J. Bills, tax and accounts (5 min)
_Note: Ask his accountant if he isn't sure._

### ★ 65. Is your company VAT registered? Do you give VAT bills to shops?

The thing is our company is not VAT registered right now, but it in future will be so for now you can say we won't provide five wheels to the shops and in future we might so once again having an option would be just beautiful

### 66. Do you or the shops need IRD-approved billing software, or a connection to IRD's billing system (CBMS)? (This is a legal question. Check with the accountant.)

As much as it's free, well we are having a billing software system CBMS would be the perfect one. So yeah, I would just if it's free and if it's gonna help us in future well we are we will say yes

### 67. Does your accountant use other software (Tally or similar)? Should we export data to it?

Nope, Basically, we don't have any accountants till now, so I'm answering all the questions related to it. And no, we don't use any software like Tally or something

## K. Devices, internet and language (5 min)

### 68. What devices does each person use: office (computer?), agents (Android phone?), shops (computer, tablet, phone)?

We cannot say this specific person is going to use this specific device because any agents might have a laptop and he might work from the laptop or he might have an Android or shop might have anything office might have a computer or laptop or even tablet or Android phone so it we cannot be 100% sure about it.

### 69. Printers: a receipt printer (58mm or 80mm), an A4 printer? Barcode scanners?

Every because printer is a recei pr printer of fifty eight MM or 80mm, FO printer and barcode scanner. Everything should be there in the office when we all have this system and we all is we all are going to have all the features. So there should be the toggle option. So if we don't want a FO printer we can just disable it or if we don't want the receiver printer fifty eight MM we should be able to just you know disable it. But even if we just do the receipt printer even if we buy I think we need a driver and the things so we also want the setup guide from your side if possible

### 70. How good is the internet at shops and on agent routes? Are power cuts common?

Yeah, bar cuts are very common and sometimes a shop might not even have electricity, it just might be blackout. So, once again, as we talked, it should have offline system as well. And agents, they won't have internet every single time. They might open mobile data, but they want something that they basically want to share the money, so they might not do that thing. So, yeah power cutout are common.

### 71. English only, or Nepali too? BS dates, AD dates, or both? Amounts in lakh/crore format?

We are talking about the Nepali system. So having both BS and AD would be perfect. Amounts in LA and Cod format, it's just beautiful and it would just enhance the entire system. It would just make every shopkeeper, even the subkeeper, is not very technical, not very well educated. Well, he will be able to hear, she will be able to operate the system

## L. Existing data and going live (5 min)

### ★ 72. What lists can we import: products, prices, shops, agents, current stock, money shops owe? Are they in Excel?

I think we must do the fresh start for now and if I wanna add something I'll just add it later on create that feature for super admin

### ★ 73. Start with all shops at once, or try first with 1 agent and 2–3 shops?
_If unsure: start small with 1 agent and 2–3 shops._

It's more of a developer question, I think. It depends on you because testing is important, and yeah, I think first trying would be the best

### 74. Who will teach agents and shops to use it? Do they need a simple guide or video?

They actually need the guide video, yeah. And as you are going to be the developer, you are going to work on this. Yeah, it's going to be very important because you know, agents or shops or even my staff might not know how to work and how to make everything work properly. So, having a video, having a guide would be just great

## M. Look and feel (5 min)
_Note: Show him the current system if you can._

### ★ 75. In the current version, show me exactly what you didn't like. (Ask him to point at the screens; take screenshots or notes.)

You know, I don't like the entire system itself. Like it would just be horrific to say I'm sorry, but the system is very consistent, very bad, not very easy, and not very comfortable to use. It's just monotonous and every single thing, like the even SKU number or something that is near the provinces, are just very horrific. So yeah, it's just I don't like it

### 76. Is there any app or software whose look you like (eSewa, Daraz, a shop POS you've seen)?

I would definitely go something like Iceva format or Swiggy or Jomato style with a lot of different varieties, a lot of you know different scenarios, very interesting animations, colors, smoothness. Yeah

### 77. Simple screens with big buttons, or more information on each screen? Should it work well on a phone?

Each screen should be very beautiful even though there are text it should not just be cluttered. Hover and get it and well for phone you have to think quite amazingly everyone should be able to understand and well mobile responsiveness is the priority as well

## N. Priorities, deadline, budget and working together (10 min)

### ★ 78. What is the ONE thing that must work on the first day?

In first day, there are a few things that I want:
First one is category, subcategory, photo uploading, description, barcode scanner which will do this stock management thing, money, profit, everything with the sales information should be shown through barcode scanning and every single thing I described. There will be the RBSE mode with master admin that is me or you call it super admin and stuff I should be able to add stuff picture stuff official phone number email and all then there will be the product information profit loss which will only be shown to the master admin so the profit loss will be in percentage plus in normal where we can just add commission in percentage or in normal and basically a table where master admin or super admin that is me can add image product name MRP price and if discount given discount in a tabular form which I can just download and share to any people that are the most important and priority thing in the first day

### ★ 79. Fill in the feature sorting sheet below with him.

**Answer:** (see Feature Sorting Sheet below — 23/23 sorted)

### ★ 80. By what date? Is the date fixed (for example before Dashain) or flexible?

As soon as possible, if you can create this system in one day, that would just be perfect. But no, I know it's a very complex system. So 15 to 20 days is the maximum I can give for all feature working, if there are bugs, if there are any glitches, then we'll just continue debugging it and fixing the things

### 81. What is the budget? Who pays the monthly running costs (server, domain, SMS), and about how much per month is okay?

There won't be SMS for domain I'll be paying from the name chip for server I don't know what are you talking about because it's going to just run in the vir shell we will have the superb stuff running

### 82. Who owns the code and the data? Who fixes problems after launch?

It will be you because you are the developer, you know what you have written, so it would just be the perfect thing to just let you maintain everything

### ★ 83. When we have questions later, who answers, and how (Viber, WhatsApp, call)? How quickly? Can we have a fixed 30-minute check-in every week?

I provide you WhatsApp Fiverr information and the questions I haven't answered above you can WhatsApp me the questions I'll just answer them but not I'll not be available in every single time every single answer I every single question you ask me I'll give them instantly but well we can get some time we can talk

### 84. Who will test new parts before agents and shops use them?

It's gonna be me, super admin and you the developer

## Feature sorting sheet (question 79)

_For each feature, tick one: Must (day 1), Soon (first months), Later, or Never._

| Feature | Priority |
| --- | --- |
| Login and roles (you, office staff, agents, shops) | Must (day 1) |
| Products, categories, sizes and prices | Must (day 1) |
| Your store stock (in, out, counts) | Must (day 1) |
| Buying from suppliers (purchase bills, supplier dues) | Must (day 1) |
| Giving goods to agents, returning unsold goods | Soon (first months) |
| Agent sells to a shop (bill) | Later |
| What each shop owes you (khata) and payments | Later |
| Returns from shops | Soon (first months) |
| Shop counter sales (POS) | Soon (first months) |
| Shop's own stock | Must (day 1) |
| Shop's customer udharo (credit) | Must (day 1) |
| Shop expenses (rent, salary) | Later |
| Profit reports (yours and each shop's) | Must (day 1) |
| Agent commission | Must (day 1) |
| Agent visit list / GPS | Must (day 1) |
| Printing barcode stickers | Must (day 1) |
| VAT bills / IRD billing | Soon (first months) |
| Works without internet | Must (day 1) |
| SMS / Viber reminders | Soon (first months) |
| eSewa / Khalti / Fonepay online payments | Soon (first months) |
| Nepali language | Must (day 1) |
| Excel / Tally export | Later |
| Separate mobile app | Soon (first months) |

## O. Closing (5 min)

- **Read back ★ answers & got clear "yes":** Pending
- **Next meeting / check-in date:** 2026-12-25
