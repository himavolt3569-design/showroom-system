# Agents (Phase 2, step B): design

- **Date:** 2026-12-17. **Status:** approved by the developer, 2026-12-17.
- **Drawings:** [PasalPal Agents drawings](https://claude.ai/artifact/Rrmegt8qqi6FeAzs4ckzYV), approved 2026-12-17. They are the mockup for these screens.
- **Builds on:** step A, [selling to shops](2026-12-14-selling-to-shops-design.md) (live). Its bill, prices, credit and payment rules are used as they are.
- **Rules it follows:** [SPEC-draft.md](../../SPEC-draft.md) sections 2–3 (the agent's row, "agents give no discounts", "agents never cancel"); section 1 of the [handoff](../../HANDOFF.md) ("a shop bill is a sale with a shop and an agent on it", "the agent's bag is a small stock place").
- **How to read it:** **(D)** = decided by the developer in chat on 2026-12-17. **(my call)** = not asked one by one; listed for the developer, who approves the whole design.

## Why

Prem Sir asked for agents "asap" (2026-12-13). An agent takes goods from the company to external shops, makes the bill there and collects money. Today only the office can make a shop's bill, and the goods always leave Company, so nobody can see what an agent is carrying or which bills he made. The pilot is 1 agent and 2–3 shops.

**Success:** Prem Sir gives Ram an agent login and Sharma Kirana. The office loads 20 Harpic into Ram's bag. On his phone Ram sees only Sharma Kirana, sells it 10 Harpic part cash and part baki, and takes a later payment. Company shows 20 fewer, Ram's bag 10 left, the bill says "Agent: Ram", Sharma Kirana's page shows what it owes, and Ram can't open any other shop, not even by typing its address. In the evening the office takes Ram's 10 back into Company.

## Goals

- An agent logs in on his phone and starts on his own **Home**: his bag, his shops, today.
- He sees and works with **only his own shops**, and the database enforces it.
- The office loads and empties his bag with the transfer slips it already uses.
- He makes a shop's bill from his bag, and takes payments, with step A's rules.
- Every bill and payment says which agent made or took it.

## Not now

- **Step C:** cash hand-over to the office, commission, "what he must hand over", mismatch warnings. **No real agent starts before step C is live (D, 2026-12-13).**
- Phone + PIN login **(D: email + password now)**. Shop logins and "I received it". Returns from shops. Routes, areas and visit days. Working offline. The agent's daily report and the "best agent" ranking.
- The agent making transfer slips himself **(my call)**: the office loads and empties the bag.
- Cancelling anything by the agent (spec: agents never cancel).

## Must not happen

- An agent sees another agent's shop, a showroom, cost or profit, by any page or address.
- An agent sells goods he isn't carrying, or sells from Company.
- An agent gives a discount, types a price, or goes over a shop's credit limit.
- A bill or payment loses the name of the agent who made it, or changes when the shop's agent changes later.
- Anything the office or the counter does today behaves differently, for people who are not agents.

## Approaches

1. **Same app, only his shops, plus an agent Home (picked by the developer, 2026-12-17).** The agent uses the office's pages for a shop, a bill and a payment, filtered to his shops by the database. A new phone-first Home is his start page. Cost: some office pages show more than an agent needs; we hide what he can't use.
2. **A separate agent section** (`/agent/...`) with its own shop, bill and payment screens. Dropped: a second copy of step A's screens to build, test and keep in step; about twice the work while Prem Sir wants it soon.
3. **Same app, no Home;** he lands on the Dashboard filtered to his shops. Dropped: the Dashboard's cards are about the whole business, and "what's in my bag" has no place.

## Who is an agent

- An agent is a **normal staff login, email + password (D)**, made by Prem Sir in Settings → Staff as today, with the **Agent** role.
- **What makes him an agent is having a bag (my call),** not the role's name (roles can be renamed). On a person's page in Settings → Staff, Prem Sir switches on **"Agent: carries goods to shops"**. That makes his bag, named "<his name>'s bag". Switching it off is refused while the bag holds goods or he still has shops; otherwise the bag is switched off, never deleted.
- **The Agent role's switches change (my call):** it gets "Sell to shops", "Collect cash" and "Add and edit shops" back, and **loses "Sell at the counter"** (`sales.create`): his goods are in his bag, not at a counter. Prem Sir can still change any switch, as today.
- **Being an agent narrows what he sees (my call):** whatever his switches say, an agent sees only his own shops, their bills and their payments. He never sees showrooms. Cost and profit stay Prem Sir's only, as today.

## His shops

- **Each external shop has at most one agent (spec Q26).** On the shop's page, someone who can manage shops picks him: **Agent: [ Ram v ]** or "No agent". No agent = the office serves it, as today.
- **An agent may add a new external shop during a visit (D).** It is his at once. Credit is off until Prem Sir switches it on, so the first bill there is paid in full. He can't add a showroom (as today, only Prem Sir can).
- He can edit his shops' details and papers, as "Add and edit shops" allows today. He **can't** change a shop's agent, its percentage, its credit, or switch it off **(my call)**: those stay with the office.
- **Changing a shop's agent** moves only the future: old bills and payments keep the agent who made them. The shop's baki moves with the shop.
- The Branches list, for an agent, shows only his shops. For the office it gains the agent's name on each external shop and an **Agent** filter **(my call)**.

## His bag

- A **stock place of a new kind, "bag"**, one per agent. It shows on the Stock page and in the transfer slip's places like any other place, named "Ram's bag".
- **The office loads it** with a normal transfer slip, Company → Ram's bag, and **empties it** with one the other way. Needs "Move stock", as today.
- **Goods may stay in the bag overnight (D).**
- A bag never sells at the counter and is never a counter's place **(my call)**.
- The agent sees what is in his bag (each item, size, quantity, nearest expiry) but not Company or any other place **(my call)**.

## At the shop: the bill

The **New bill** screen of step A, with three changes when an agent makes it:

1. The shop list holds only his shops.
2. **The goods come out of his bag,** not Company. Only what is in the bag can be added; the screen shows "in bag: 10" next to each item. Batches are picked as today (a scanned label first, then first-expiring first; expired goods never).
3. The bill records **him as the agent**, and the papers say **"Agent: Ram"** where "Goods taken by" was. The "Goods taken by" box is not shown to him.

Everything else is step A's: the shop's price only, no discounts, paid now / baki, the credit limit. **Over the limit he is stopped;** he has no "Allow over the limit" tick, so the office must raise the limit or take a payment first. A late shop gets the red warning and the bill is allowed. Both papers print from his phone's print window or share as PDF.

When the **office** makes a bill for a shop that has an agent, the goods still leave Company and no agent is recorded, as today **(my call)**: only the agent's own bills come from his bag.

## At the shop: payments

- He takes payments on his own shops with step A's screen: on the bill, or later with **Take payment** (oldest bill first). Ways to pay as in step A.
- Each payment records **who took it** (already saved today) and shows "Taken by Ram".
- **He can't cancel** a bill or a payment, or give money back. He asks the office, which can, as today.
- Until step C there is no hand-over: Home shows **cash taken today** and the office sees each payment with his name. Step C turns this into "what he must hand over".

## His Home (`/`, for an agent)

Phone-first; on a laptop the same, centred. Drawn in the drawings.

```
Namaste, Ram                         17 Dec · 2 Poush
[ + New bill ]            [ Take payment ]

My bag                                    3 items, 34 pieces
  pic Harpic · 500 ml          10   exp 2027 Mar
  pic Lizol · 1 L              20
  ...                                         See all

My shops                                  Owe Rs 8,500
  Sharma Kirana    owes Rs 3,000   ! Rs 1,000 late
  Gita Store       owes Rs 5,500
  + Add a shop                                See all

Today                         Bills 2 · Sold Rs 4,200
                              Cash taken Rs 2,700
  S0042  Sharma Kirana  Rs 1,500   Part paid
```

- Each number and row opens its page ("everything opens"): an item opens its product's page (he has no Stock page; "See all" shows the rest of his bag in place), a shop opens its page, a bill opens the bill.
- **His menu (my call):** Home, Shops (his Branches list), Bills (his bills), Price list, Scan. No Stock, Purchase, Reports, Settings or Counter.
- Someone who is not an agent never sees this Home; their Dashboard is unchanged.

## What the office sees

- **Stock:** each bag as a place; Stock for one product shows how many are in each bag (from "everything opens").
- **A shop's page:** its agent, and on each bill and payment the agent who made or took it.
- **Bills** (`/sales/bills`): the agent's name on his bills, and an **Agent** filter **(my call)**.
- **The bell:** nothing new in step B **(my call)**. Mismatch alerts are step C.

## In the database (for the builder)

- `locations.kind` gains `'bag'`, and `locations.agent_id` (the agent whose bag it is; one live bag per person).
- `shops.agent_id` (the shop's current agent; external shops only).
- `sales.agent_id` already exists (step A, always empty). It is filled with the agent who made the bill; such bills take their goods from his bag.
- **One rule decides what an agent may see:** a person with a live bag sees a shop only if it is his; the same rule is used by the read policies of `shops`, `shop_documents`, shop bills in `sales` (and their items and payments), `shop_payments`, and by every security-definer function that lists shops, bills, balances or bill items. Office staff keep today's rules.
- `save_shop_bill` takes the goods from the agent's bag when the caller is an agent, refuses a shop that isn't his, and never takes "allow over the limit" from him. Payments: the same "only his shops" check.
- `transfer`/stock functions refuse a counter sale from a bag.
- One migration, following the "rules for new tables" in the handoff. Each change gets PGlite checks, including "Ram can't read Gita Store when it is Shyam's".
- Changing a shop's agent and switching someone to agent are recorded in the change log, as every change is.

## Left to the builder

- The exact words in English and Nepali (both message files), following the drawings.
- Where the Agent switch sits on Settings → Staff, and the Agent pickers' look, following the drawings.
- How the bag's list is sorted (my suggestion: nearest expiry first).
