# Client designs: review

- **Written:** 2026-12-07
- **Images:** the 5 WhatsApp images in this folder, sent on 2026-12-04.
- **What they are:** concept pictures for a made-up brand, **"AURA"**. They look AI-made: the same stock face appears everywhere, there are shop photos and invented numbers, and there are "Upgrade Plan" adverts. They show the look he likes. They are not exact screens to copy.

## What each image shows

| Image (time) | Screen | What's on it |
|---|---|---|
| 21.02.00 | Sales dashboard (laptop) | Dark purple side menu with 13 items. 4 coloured cards: sales, orders, customers, profit. Sales line chart, category donut, top 5 products, sales by branch, recent sales table, an "AURA" advert. |
| 21.02.08 | Home dashboard (laptop) | Same menu and cards, with stock value in place of orders. Large shopping-cart photo banner, branch ranking, top products as photo cards, sales chart with 7D/30D/3M/1Y buttons, stock alerts with a **Reorder** button, recent transactions, 2 adverts. |
| 21.02.17 | Home dashboard, version 2 | Nepal map with 27 branch pins, branch ranking with photos, Bhat-Bhateni photo, sales by branch, recent transactions with customer faces, a small "quick POS" box, and a preview of the last bill with a QR code. |
| 21.02.23 | Inventory | Category list with counts, product photo cards showing stock and price, stock alerts ("Only 10 left"), top sellers, stock chart by category, and a **recent stock movements** table (+500 purchase, −24 sale). |
| AURA Product Categories Dashboard.png (sent 2026-12-07) | Product categories | Inventory menu opened up (Products, Categories, Stock, Stock Transfer, **Expiry Alerts**). 10 category tiles with a big photo and product count, a category filter list, a product table (image, name, category, stock, price, status badge, view/edit/delete) and 4 number cards. |
| 21.02.30 | Brand board | Logo and tagline, the Nepali line "अब व्यवसायको सबै काम एकै एपमा", a phone login screen, a tablet POS (products on the left, bill on the right, Pay Now), a small dashboard, and a printed receipt with a QR code. |

## Worth keeping

- **Amounts in lakh format** (Rs. 48,75,320) and chart axes in lakh (10L, 20L).
- **Number cards** with a trend arrow (↑ 12.5%).
- **Side menu on laptop.** This needs a phone version, probably a bottom tab bar.
- **POS layout:** product grid on the left, the bill on the right, and one big Pay button. This fits the Bhat-Bhateni counter he wants.
- **Product photo cards** and **stock alerts with one clear action** (Reorder / Check).
- **Recent stock movements table.** It matches the spec: every in and out is one line (spec section 5).
- **Best-selling ranking 1, 2, 3.** The spec asks for this.
- **Printed receipt with a QR code.**
- **Nepali text** on the brand board. The real system needs a full Nepali/English switch.

## Where the designs clash with the spec

| In the designs | The spec says |
|---|---|
| "Create Account" on the login screen | No public sign-up |
| "AURA Pro", "Upgrade Plan", advert banners | He is the only client and there are no plans. Adverts add clutter (Q77: "not cluttered"). |
| Nepal map with 27 branches | He disliked the province screens (Q75). He has 1 warehouse and 4–5 shops today. |
| Made for a laptop; the only phone screen is the login | Mobile-first is the priority (Q68, Q77) |
| Supermarket goods (Coca-Cola, Lays) and customer counts | He is a manufacturer. Phase 1 is his own products, batches and warehouse stock. |
| No agents, shop credit (baki), expiry dates, BS dates or language switch | All of these are required |
| 9–10 boxes on every screen | "Not cluttered" (Q77) |
| Profit card on the home screen | Fine, but **only Super Admin** may see profit |

## The colours

- **What the designs use:** purple-to-blue gradients everywhere, a rainbow row of cards (purple, blue, green, orange) and glowing shadows. This is the usual look of AI-made designs, and is most likely what Prem Sir means.
- **What the apps he named use:** each uses **one strong colour on a clean white base**. eSewa is green, Swiggy is orange, Zomato is red. Colour marks the important things and the rest stays calm.

## Proposal

1. **Use the designs as a guide for layout and parts, not as exact screens.** Keep the parts listed above. Drop the parts that clash with the spec.
2. **Design phone screens first,** then spread them out for tablet and laptop.
3. **New colours:** one main brand colour plus a few helper colours (money in, money owed, warnings), on a warm white base. No gradients on every card.
4. **Show Prem Sir 2–3 colour options** on the same real screens (his products, his numbers) before building anything.

## What he said about them (2026-12-07)

- He likes their **simplicity and clarity**. So, to him, these screens are **not** cluttered. Keep their clean cards, clear labels, white space and one obvious action per box. Fit the content to a phone instead of cutting it.
- **Product categories image:** photo tiles work for 10 categories, but he will have **100+ categories with sub-categories** (spec section 1). Use photo tiles for the main categories only, with search and a list for the rest.
- **Delete buttons:** fine, as long as deleting moves the item to the **Deleted items** tab (spec: nothing is ever really deleted).

## Decided

- **Name and logo:** the system carries **Prem Sir's own company brand**, not "AURA" (developer, 2026-12-07).
- **Brand: PasalPal** (2026-12-07). The logo is in [Pasalpal Brand Identity Mockup.png](Pasalpal%20Brand%20Identity%20Mockup.png): a house with stacked boxes and an orange swoosh, a two-colour wordmark, and green, orange and plain icons.
- **Brand colours:** green `#0F6B4F` and orange `#FF7A00`.
- **Developer's rules:** use the colours **warmly** and **not everywhere** (loving the logo colours doesn't mean painting every screen with them). Font: **Poppins**. Poppins also has Nepali (Devanagari) letters, so one font covers both languages.
- **Contrast check:** white text on green passes (6.5:1). **White text on orange fails (2.6:1).** Orange can be a fill only with dark text on it, or used for icons, dots and lines. Orange text needs a deeper shade (about `#B45309`, 4.7:1).
