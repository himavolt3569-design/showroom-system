# PasalPal design system

- **Written:** 2026-12-07
- **Status:** draft for the developer's approval. After that, it's shown to Prem Sir as screen mockups before any building.
- **Sources:** Prem Sir's look-and-feel answers (Q75–Q77, W7), his feedback on the AURA designs ([designs/REVIEW.md](designs/REVIEW.md)), the PasalPal logo ([designs/Pasalpal Brand Identity Mockup.png](designs/Pasalpal%20Brand%20Identity%20Mockup.png)) and the developer's colour tokens and rules (2026-12-07).

## 1. Intent

- **Who uses it:** Prem Sir, office staff, agents on the road and shop owners at the counter. Most of them are **on a phone**, often a cheap Android, in shops and in sunlight.
- **How it should feel:** like eSewa, Swiggy or Zomato. Colourful, smooth and lively, but **never cluttered** (Q76, Q77). He likes the AURA designs' **simplicity and clarity**: clean cards, clear labels, one obvious action.
- **What it must not feel like:** the AURA colours. Purple-blue gradients, rainbow cards and glowing shadows read as "AI-made" to him.
- **The developer's rule:** keep one identity everywhere. **Green dominates, orange is the occasional spark.** Use the colours warmly, not everywhere. Font: **Poppins**.

## 2. Goals, non-goals, anti-goals

- **Goals**
  - Phone-first screens that stretch well to tablet and laptop.
  - Easy to read in a bright shop and on a small, cheap screen.
  - Nepali and English look equally good.
  - Loads fast on slow mobile data, and works offline.
- **Not in the first version**
  - Dark mode.
  - A public website.
  - A custom illustration set.
- **Anti-goals.** Any of these makes it a failure, even if it works:
  - Gradient or rainbow number cards, purple, glow shadows.
  - Orange on every screen element.
  - White text on bright orange.
  - Tiny text, or laptop tables squeezed onto a phone.
  - More than one big "do this" action competing on a screen.

## 3. Constraints

- **Contrast (WCAG AA):** at least 4.5:1 for text and 3:1 for input borders, icons and focus rings.
- **Fonts:** Poppins includes Nepali (Devanagari) letters, so **one font covers both languages**.
- **Weight:** only 4 font weights, served from our own site rather than Google's, because of slow data and offline use.
- **Numbers:** amounts are always in **lakh/crore** grouping (Rs 28,50,000). Dates are BS or AD.
- **Thermal receipts (58/80mm)** print in black only. Brand colours never carry meaning on a bill.

## 4. Approaches considered

| | Approach | Trade-off | |
|---|---|---|---|
| **A** | **Green leads, orange sparks.** Green for main buttons, navigation and money in. Orange only for the single most important thing on a screen. | Calm like eSewa, with a touch of Swiggy energy. Needs discipline to keep orange rare. | **Chosen** by the developer |
| B | Neutral first. Charcoal buttons, brand colours only in the logo, active tab and charts. | Calmest, but probably less colourful than Prem Sir wants. | |
| C | Orange leads. Orange buttons with dark text, green for headers. | Most energetic, but it's the "colour everywhere" look, and orange clashes with low-stock warnings. | |

## 5. Colour

### 5.1 Brand tokens (the developer's)

| Token | Hex | Used for | Contrast |
|---|---|---|---|
| `green` (Primary green) | `#0F6B4F` | Main buttons, active navigation, links, brand identity | White text on it 6.5:1. As text on ivory 6.2:1 |
| `tangerine` | `#FF7A00` | Highlights, badges, illustrations, accents. **Never text, never white text on it.** | Charcoal text on it 5.6:1 |
| `burnt-orange` | `#B84B00` | Orange **text and icons** | On white 5.2:1, on ivory 5.0:1 |
| `ivory` (Warm ivory) | `#FFF9ED` | Page background | — |
| `charcoal` | `#1F2937` | Body text, headings, tables | On ivory 14:1 |

### 5.2 Supporting tokens (our calls, derived from the brand tokens)

| Token | Hex | Used for | Contrast |
|---|---|---|---|
| `surface` | `#FFFFFF` | Cards, sheets, inputs, the bottom tab bar | — |
| `surface-muted` | `#FBF4E6` | Table headers, grouped rows, pressed state | — |
| `divider` | `#EFE6D6` | Lines between rows and card edges (decorative) | — |
| `input-border` | `#8B8173` | Input and checkbox outlines (warm grey) | 3.8:1 on white |
| `text-muted` | `#6B7280` | Labels, helper text, timestamps | 4.6:1 on ivory |
| `green-hover` | `#0B5A42` | Pressed or hover state of green buttons | White on it 8.2:1 |
| `green-tint` | `#E8F3EE` | Selected rows, the active menu item, icon circles, "good" badges | Green text on it 5.7:1 |
| `tangerine-tint` | `#FFF1E0` | Background of the one highlighted item | Burnt orange on it 4.7:1 |

### 5.3 Status colours

These are kept separate from the brand orange, so a warning never looks like a brand accent.

| Meaning | Text / icon | Background | Contrast | Examples |
|---|---|---|---|---|
| Good | `#0F6B4F` (green) | `#E8F3EE` | 5.7:1 | In stock, Paid, Delivered |
| Warning | `#8A6100` (amber) | `#FFF4CC` | 5.0:1 | Low stock, Expiring soon, Due soon |
| Danger | `#B42318` (red) | `#FEE4E2` | 5.5:1 | Out of stock, Expired, Overdue, Mismatch |
| Info | `#1D5FA8` (blue) | `#E6EEF8` | 5.5:1 | Pending approval, Synced later |

Every status also has an **icon and a word**, never colour alone.

### 5.4 How much of each

- **Ivory and white:** about 80% of every screen.
- **Charcoal:** all text.
- **Green:** structure and the main action: the laptop side menu, the active tab, the primary button, links, money in.
- **Orange:** at most **one** element on a screen. When a screen has no clear hero action, it has no orange (the logo doesn't count).

### 5.5 Where orange is allowed

- The **hero action** on screens that have one, as tangerine with charcoal text. Examples: the POS **Pay** button, the **＋ Add** button on a list.
- **Notification dots** and the "new" badge.
- The **#1 best seller** highlight, and one highlighted number card on the dashboard (tangerine-tint icon circle).
- The second series in a chart.
- The logo, illustrations and empty states.
- Orange **text or icons** always use `burnt-orange`.

### 5.6 Money colours

- **Received, paid, profit up:** green.
- **Owed (baki) and not yet due:** charcoal (it's normal, not alarming).
- **Overdue, loss, mismatch:** danger red.
- **Never orange** for money.

### 5.7 Charts

- Series 1 is green (6.5:1 on white). Series 2 is tangerine. Anything more is warm grey `#8B8173` (3.8:1). **At most 3 colours** on a chart.
- Tangerine is only 2.6:1 on white, below the 3:1 needed for chart shapes. So any chart that uses it **also shows the values as text** (a label on each bar or point, or the legend with numbers).
- The AURA-style category donut becomes a **ranked bar list** (1st, 2nd, 3rd…), which is easier to read on a phone.

## 6. Type: Poppins

- **Weights:** 400 (regular), 500 (medium), 600 (semibold), 700 (bold). Only these, served from our own site with the Latin and Devanagari letter sets.

| Style | Size / line height | Weight | Used for |
|---|---|---|---|
| `number-xl` | 28 / 36 | 700 | Big dashboard numbers |
| `title` | 22 / 30 | 600 | Screen title |
| `heading` | 18 / 26 | 600 | Card and section titles |
| `body` | 16 / 24 | 400 | Default text and **all inputs**. 16px stops phones from zooming in. |
| `body-sm` | 14 / 20 | 400 | Secondary text, laptop table cells |
| `label` | 13 / 18 | 500 | Field labels, chips, tab labels |
| `caption` | 12 / 16 | 500 | Badges, timestamps. **Nothing smaller than 12.** |

- **Nepali text** gets 4px more line height, because Devanagari vowel marks need room above and below.
- **Amounts:** "Rs" plus lakh/crore grouping. Number cards may show the short form (Rs 28.5 L, Rs 1.2 Cr), with the full amount on tap.
- **Numbers in tables** are right-aligned. Poppins has **no** tabular (equal-width) digits: checked in T1, `tabular-nums` changes nothing (a "1" is half as wide as a "0"). Right-aligning keeps columns readable.
- **Digits in Nepali mode:** English digits (123) in both languages, because bills, phone numbers and barcodes stay readable. This is our call and goes to Prem Sir to confirm (section 13).

## 7. Shape, space, depth, motion

- **Spacing:** a 4px grid. The steps are 4, 8, 12, 16, 20, 24, 32 and 40.
- **Corners:** rounded, matching the logo. Inputs and buttons 12px, cards 16px, bottom sheets 20px at the top, chips and badges fully round.
- **Shadows:** two soft levels in charcoal at low opacity (cards: barely there; sheets and menus: a little more). **No coloured glows.**
- **Icons:** one outline icon set with rounded ends and a 1.75–2px stroke, matching the logo's rounded strokes. The builder picks the set.
- **Motion** (he asked for "interesting animations" and smoothness):
  - Taps respond in about 150ms.
  - Sheets and page changes take 200–250ms and ease out.
  - Dashboard numbers count up when they appear.
  - Skeleton shapes show while loading, instead of spinners.
  - One small celebration for finished moments, such as a tick when a sale or delivery is confirmed.
  - All motion switches off when the phone's "reduce motion" setting is on.

## 8. Layout

- **Phone (under 768px):**
  - **Top bar:** ivory, with the logo icon, screen title and bell.
  - **Content:** one column of white cards.
  - **Bottom tab bar:** white, 4 tabs plus "More". The active tab is green.
  - **Hero action:** a round tangerine **＋** button above the tab bar, only on screens with a main action.
- **Tablet (768–1023px):**
  - A slim icon side rail.
  - Cards in 2 columns.
- **Laptop (1024px and up):**
  - **Side menu:** a full menu in **brand green** with white text. This keeps the strong side menu Prem Sir liked in AURA, now in green. The active item is a white pill with green text.
  - **Content:** up to about 1280px wide.
- **Tables:** become **list cards on a phone**. Each row shows a title, 2–3 key facts and a status badge.
- **Calm by default:** the phone home screen shows **at most 6 boxes**. The rest sits behind "View all".

## 9. First components

| Component | Look |
|---|---|
| **Primary button** | Green with white text. 48px tall on phone, 40px on laptop. |
| **Secondary button** | White with a green border and green text. |
| **Text button** | Green text only. |
| **Hero button** | Tangerine with **charcoal** text. One per screen. POS keys are 56px tall. |
| **Danger button** | Red text and outline. Filled red only inside a "Are you sure?" dialog. |
| **Input** | White, `input-border` outline, 12px corners, 2px green focus ring, red border and message on error. Labels sit above the field, never only inside it. |
| **Search bar** | A rounded pill, like AURA's, with a scan-barcode button at the end. |
| **Number card** | Replaces AURA's rainbow cards. White card, muted label, big charcoal number, a small icon in a green-tint circle, and a trend chip (green ↑ / red ↓). Only one card may use the tangerine-tint circle. |
| **Status badge** | Round chip in the status colours (section 5.3), with an icon and a word. |
| **Segmented control** | Like AURA's 7D / 30D / 3M / 1Y. The active segment is green with white text. |
| **List row** | Photo or icon, title, 2–3 facts, badge, and a chevron when it opens something. |
| **Bottom sheet** | For quick actions on a phone, instead of pop-up dialogs. |
| **Toast** | Short message at the bottom. Good = green, problem = red. |
| **Empty state** | Small logo-style illustration, one sentence, one button. |
| **Bill / receipt** | Black and white, logo in single-colour black, lakh grouping, QR code. |

## 10. From the AURA designs

- **Keep:**
  - Clean white cards and clear labels.
  - The side menu on laptop.
  - Number cards with a trend.
  - The POS layout: products on the left, bill on the right, one big Pay.
  - Product photo cards.
  - Stock alerts with one action.
  - The stock movements table.
  - The best-seller ranking.
  - The receipt with a QR code.
  - The pill search bar.
  - The 7D/30D control.
- **Change:**
  - Purple to green.
  - Rainbow gradient cards to white number cards.
  - The dark purple menu to a green menu.
  - Glow shadows to soft shadows.
  - Category photo tiles for the main categories only.
- **Remove:**
  - Adverts and "Upgrade Plan".
  - "Create Account".
  - The Nepal map.
  - The customer count.

## 11. Logo use

- **Full logo** on the login screen and at the top of the laptop menu. **Icon only** in the phone top bar.
- **App icon** (home screen): the **green** square icon.
- **On the green side menu,** the green "pasal" in the wordmark would disappear, so a **reversed version** (white "pasal", orange "pal") is needed there.
- **On thermal receipts:** a **single-colour black** version.
- **Clear space:** around the logo, at least the height of the window in the house icon. Minimum size: the icon 24px, the full logo 120px wide.
- **Files needed from the logo maker:** see section 13.

## 12. Accessibility checklist

- Text 4.5:1 and borders, icons and focus rings 3:1, using the pairs in section 5.
- Status is never shown by colour alone.
- Tap targets are at least 44×44px (48 for main buttons, 56 for POS keys).
- A visible green focus ring on everything that can be selected with a keyboard or scanner.
- Text grows with the phone's font-size setting without breaking the layout.
- Reduced motion is respected.

## 13. Still open

| # | Question | Who | Default until answered |
|---|---|---|---|
| 1 | Logo files: **SVG** (or large PNG with a transparent background) of the full logo and the icon, plus a **reversed** version for green backgrounds and a **black-only** version for receipts | Developer, from the logo maker | Cut out of the mockup picture. Blurry on large screens and in print. |
| 2 | In Nepali mode, should numbers show Nepali digits (१२३) or English digits (123)? | Prem Sir | English digits |
| 3 | Has **pasalpal.com** been bought? | Developer | Buy it soon. It was free on 2026-12-07. |

## 14. Next, after approval

1. **Mockups follow the client's AURA designs exactly** (developer, 2026-12-07). Keep the same layout, sections and components, including the coloured number cards, photo banners and the dark side menu (now green). Change only the colours (section 5 tokens), the font (Poppins) and the logo. This rule overrides section 10 where they differ.

   **Done 2026-12-07:** [PasalPal screen mockups](https://claude.ai/artifact/Koubg8e8NmMQWxavVC8teR). Six frames, one per design image: Dashboard, Sales Dashboard, Dashboard · Branches, Inventory, Product Categories and the Brand board. Number cards use green, charcoal, burnt orange and tangerine. Photos come from the client's design images. Numbers are sample data.

   **Changed 2026-12-10 (client: he didn't like the orange cards, "make it natural"; developer chose option A):** number cards are now **soft and light**: pale green, blue, sand and sage cards (in that order, replacing green, charcoal, burnt orange and tangerine), an icon box a step darker, and text in the same colour's dark shade. Tokens `card-{green,blue,sand,sage}`, `-box`, `-ink` (section 5.4 in `globals.css`); `NumberCard` takes `tone="green" | "blue" | "sand" | "sage"`. Tangerine stays for hero buttons (＋ Add, Pay Now).
2. Send the mockups to Prem Sir. Adjust once, then lock the tokens into code when Phase 1 starts.

## 15. Left to the builder

- The icon set, the chart library, and the exact way tokens are written in code (CSS variables or a Tailwind theme). The token names above should stay the same.
- In-between tint shades, if they stay inside the rules in section 5.
- Exact skeleton, toast and sheet animations, inside the timings in section 7.
