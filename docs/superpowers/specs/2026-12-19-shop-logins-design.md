# Step D: shop logins (design, 2026-12-19)

**The developer's words:** "Same login form. Super Admin gets everything. Agents
get what Super Admin enabled. Shops similar: the things enabled for them, plus
what Super Admin switches on. Email and password, and QR code as well. Pretty
beautiful and distraction free."

## What a shop owner gets

- **Logs in on the same `/login` page**, with email + password or the one-time
  QR code, exactly like staff. No public sign-up.
- **Lands on their own small app at `/shop`**, not the office app. Four parts,
  big cards, the usual pictures (section 1 of the handoff):
  1. **Home:** "You owe Rs X" as a bar (paid / due / late), late bills in red,
     the last 3 payments, bills waiting for "I received it".
  2. **Bills:** their bills, newest first; one bill opens with its items, prices
     and both papers (print / share). Buttons **"I received it"** and
     **"Something is wrong"** (a short note). Once answered, it stays answered.
  3. **Payments:** what they paid, when, how.
  4. **Price list:** the same list Prem Sir shares by link, shown only while
     that list is switched on.
- Language and calendar choice, change password, log out. No bell, no search,
  no side menu.

## What the office gets

- **On an external shop's page: a "Logins" card** (Super Admin only): add a
  login (name + email) → the temporary password and the QR code, like
  Settings → Staff. Switch a login off / on, reset its password.
- **On a shop bill's page:** "Shop says: received on <date>" (green) or
  "Shop says something is wrong: <note>" (red).
- **A bell alert** for people with "Add and edit shops" when a shop says
  something is wrong.
- **Settings → Roles** gets a role **Shop** with four switches (all on by
  default): See bills, See payments, See price list, Say received. Super Admin
  can switch them per role or per shop login (the existing 3 layers).

## How it stays safe (the database decides, not the page)

1. **A shop login is not staff.** `profiles.role` gains `'shop'`, with
   `profiles.shop_id` (must be an external shop; required for a shop login,
   empty for everyone else).
2. **Shut out of everything by default, with two small changes:**
   - `is_active_user()` is false for a shop login, so every "any logged-in
     person" rule (places, company settings, roles…) refuses it.
   - `has_permission_for()` gives a shop login **only** the four `myshop.*`
     switches, never an office one, even if someone switches it on by mistake.
     So shops, bills, stock, cost, profit, agents and their money all stay shut
     through the rules that already exist.
3. **Its own data only, through four read functions** (`myshop_home`,
   `myshop_bills`, `myshop_bill`, `myshop_payments`) that look up the shop from
   the login itself (never from what the page sends) and return only safe
   columns: no cost, commission, agent, over-limit or staff names. One write
   function, `myshop_answer(bill, ok, note)`, for its own bill, once.
4. **Shop switched off or deleted → its logins stop:** the functions find no
   shop, the app sends the person to the "switched off" page, and switching
   the shop off also ends its logins' sessions. Switching one login off works
   like staff (ban + end sessions).
5. **The app side:** `getCurrentUser()` sends a shop login to `/shop` from any
   office page or action; the shop pages use their own check, which sends
   everyone else away. So even a typed office address shows nothing.
6. **Checks before live:** PGlite checks (a shop login reads none of the
   office tables or functions, only its own rows, can't answer another shop's
   bill or answer twice; switched-off shop = nothing), and one e2e that logs
   in as a shop and calls Supabase directly with its token on every table.

## Calls I made (say if you want otherwise)

- **Only Super Admin makes shop logins** (agents have "Add and edit shops";
  they must not hand out logins).
- **External shops only** (our own showrooms have staff).
- **A shop may have more than one login** (owner and helper).
- **Extra switches for a shop are limited to the four shop ones**: an office
  switch can never reach a shop, so no mistake can open the stock or other
  shops.
- **No phone + PIN** now (the offline phase, as agreed).

## Plan (one task at a time, the developer clicks through each)

- **T56** migration + PGlite checks.
- **T57** making logins on the shop's page, the role in Settings, the app's
  redirect.
- **T58** the shop app (Home, Bills, Payments, Price list) + the bill's answer,
  the office's note and bell alert.
- **T59** e2e (with the token check), both guides, phone screenshots.
