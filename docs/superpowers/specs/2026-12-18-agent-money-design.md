# Agent money (Phase 2, step C): design

- **Date:** 2026-12-18. **Status:** approved by the developer, 2026-12-18.
- **Drawings:** [PasalPal Agent money drawings](https://claude.ai/artifact/U8J18YKasGNmYBnoB7wtyx), approved by the developer, 2026-12-18 (with the visual set added). They are the mockup for these screens.
- **Builds on:** step A, [selling to shops](2026-12-14-selling-to-shops-design.md), and step B, [agents](2026-12-17-agents-design.md). Both are live. Their bill, payment, bag and "only his shops" rules are used as they are.
- **Rules it follows:** [SPEC-draft.md](../../SPEC-draft.md) section 3 ("How money is split", "Company profit", Q36) and the Q39 row ("collected − commission − handed over must equal 0; any difference creates an alert").
- **How to read it:** **(D)** = decided by the developer in chat on 2026-12-18. **(my call)** = not asked one by one; listed for the developer, who approves the whole design. **(P?)** = Prem Sir has not answered; the default is used until he does.

## Why

Step B lets an agent sell and take payments, but nothing checks the cash he then holds. Prem Sir's first fear is "an agent keeping cash" (spec Q60), and he asked: "are they giving us the complete money with their commission cut off?" (Q36). **No real agent starts before this step is live.**

**Success:** Ram's commission is 25%. He bills Sharma Kirana 1 Harpic at MRP Rs 200 (shop price Rs 160), all baki; his commission on the bill is Rs 50. Sharma Kirana pays him Rs 80 cash. Ram's Home shows **"Cash with you: Rs 55"** (Rs 80 cash − Rs 25, his half of the Rs 50). He taps **Hand over**, types Rs 55 and gives the cash to the office. The office counts Rs 50 and confirms Rs 50. Prem Sir's bell says "Ram's hand-over: Rs 5 short", and Ram's Home now shows "Cash with you: Rs 5". The next day the shop pays the other Rs 80 by eSewa: Ram earns another Rs 25, so his number becomes **"The company owes you Rs 20"**. The office pays him Rs 20 with a "Paid to Ram" record, and he confirms it on his phone. Prem Sir's profit on the bill's day was Rs 160 − cost − Rs 50.

## Goals

- Each agent's bill fixes his **commission** when it is made.
- He **earns** it as the shop pays, whoever takes the payment and however it is paid.
- **One running number** per agent says what he must hand over (or what the company owes him).
- **Hand-overs** are started by the agent and confirmed by the office, both ways, and never edited.
- Prem Sir is **warned** when a hand-over doesn't match, and when an agent holds money for too long.
- **Profit** subtracts commission.

## Non-goals (not now)

- An **agent + product %** (layer 1 of the spec): left out **(D)**. Only the agent's one % and the product's own %.
- Commission **on the bill's day** (the spec's "on sales"), or a choice of the two per agent: left out **(D)**. Only "when the shop pays".
- Salary, a manual commission amount, an agent editing his own % (spec "Agent pay", Q28).
- A warning for "holds too much money" **(D: only "too many days")**. No new bag warning: he can't sell what isn't in his bag, and the office checks what comes back with the transfer slip and the stock count it already has **(my call)**.
- Shop logins, "I received it", returns from shops, routes, the agent's daily report, offline (later Phase 2 steps).

## Anti-goals (it would be a failure if)

- An agent's number can be lowered by anyone typing a figure: only a confirmed hand-over lowers it.
- A confirmed hand-over, or the commission on an old bill, changes when a % is changed later.
- A difference disappears: a short hand-over must stay as "Cash with you" until a later hand-over covers it.
- An agent confirms his own hand-over, or sees another agent's money.
- Anything the counter, the office or Prem Sir's profit pages do today changes for sales with no agent.

## Approaches

1. **Worked out, never saved, like step A's balances (picked by the developer, 2026-12-18).** Each bill line keeps its commission in rupees, fixed when the bill is made. What Ram has earned is worked out each time from how much of each of his bills is paid, the same way a shop's balance is worked out today. Only hand-overs get a new table. It always agrees with what the shop owes, and cancelling a bill or payment needs no new rules. Cost: Ram's number can move after the fact (a cancelled payment lowers his commission and raises "Cash with you"); his list shows why.
2. **Saved commission lines,** one per payment ("Ram earned Rs 25"). Dropped: every cancellation, and every time a payment moves to another bill, needs undo lines, and it could disagree with what the shop's page says it owes.
3. **Commission worked out only at hand-over time and frozen there.** Dropped: between hand-overs nobody, Ram included, could see what he holds, and the 3-day warning would have nothing to count.

## Commission

- **Where the % comes from (D):** the agent's own **"Agent's commission %"** (a new box on his Settings → Staff page, next to the Agent switch; only Super Admin can set it) → else the product's own commission % (already on the product form) → else **0%**. 0% shows on the bill's page as "No commission" so Prem Sir notices **(my call)**.
- **It is % of MRP (spec C1).** For each line: MRP at that moment × qty × the %, rounded to whole paisa. **It is fixed on the bill line when the bill is made (my call):** changing a % later changes only new bills.
- **Only an agent's own bills have commission.** An office bill, even for a shop that has an agent, has none (step B: those goods leave Company, with no agent).
- **He earns it when the shop pays (D),** in proportion: earned on a bill = the bill's commission × (what is paid on it ÷ its total). A bill half paid has earned half. "Paid on it" is exactly what step A already works out (the bill's total − what it still owes), so a later payment that pays the oldest bill first earns commission for whichever agent made that bill.
- **Every way of paying counts (D):** cash, cheque, bank, eSewa, Khalti. Whoever took the payment (Ram, another agent, the office), the commission goes to the agent who made the bill **(my call)**.
- **A cancelled bill earns nothing,** and its money goes back to the shop's pool, as in step A. A cancelled payment un-earns what it paid. Both just fall out of the worked-out numbers.
- **The bill's page and both papers:** the agent sees his commission on his bill's page ("Your commission Rs 50, earned Rs 25"). **The papers given to the shop never show commission (my call).** The office sees it on the bill's page only with "See agent money" (below).

## The running number

For each agent (D):

> **What he holds = cash he took − commission he earned − confirmed hand-overs to the office + confirmed payments to him.**

- **Cash he took:** his own payments (`shop_payments.created_by` = him) with method **cash**, not cancelled. Cheques, bank, eSewa and Khalti go straight to the company, so they don't add to what he holds **(my call)**. Money given back is done only by the office (step B), so it never touches his number.
- **Commission he earned:** as above, on all his bills, however they were paid.
- **Above zero:** "Cash with you: Rs X". **Below zero:** "The company owes you Rs X". **Zero:** "All handed over".
- **It is worked out, never saved (D, approach 1).**

## Hand-overs

Two directions, the same steps **(D)**:

| | Started by | Confirmed by | Lowers / raises |
|---|---|---|---|
| **To the office** | the agent, on his phone | the office ("Confirm cash hand-overs") | lowers what he holds |
| **Paid to the agent** | the office ("Confirm cash hand-overs") | the agent, on his phone | raises it back toward zero |

1. **Start.** The agent taps **Hand over** on his Home. It shows "Cash with you: Rs 1,240" and an amount box filled with Rs 1,240, which he may change. He taps Send. It is **waiting**. Only **one waiting hand-over per agent per direction at a time (my call)**, so it can't be sent twice.
2. **Withdraw.** While waiting, whoever started it can withdraw it, with no reason needed **(my call)**. A withdrawn one is kept, marked withdrawn.
3. **Confirm.** The other side counts the cash, types **what they counted** (filled with the amount sent) and taps Confirm. That moment saves: the amount sent, the amount counted, **what he should have handed over at that moment** (the running number, before this hand-over), who confirmed it and when. **Only the counted amount changes the running number.** Once confirmed, it is final: never edited, never cancelled **(my call: a mistake is put right by the next hand-over, which the record shows)**.
4. **Nobody confirms their own:** the agent can't confirm a hand-over to the office, and the office person who started a payment to an agent can't confirm it for him.

**Cash, all of it (my call):** a hand-over is always cash. If an agent deposits money in the company's bank, the office confirms it as a normal hand-over and writes the bank's reference in a **note** box (optional, both sides).

## Warnings (the bell)

Two new alert kinds, to people with **"See agent money"** **(my call)**. (Found while planning: today's bell has no on/off per kind, so these have none either; Settings → General gets only the days box.)

1. **"Hand-over doesn't match" (D).** When a hand-over to the office is confirmed and **counted ≠ sent**, or **counted ≠ what he should have handed over**. The text gives both differences: "Ram: sent Rs 1,240, counted Rs 1,200 (Rs 40 short). Should have been Rs 1,240." Opens the hand-over. **A smaller hand-over on purpose is allowed:** if Ram sends Rs 500 of Rs 1,240 and Rs 500 is counted, that is not a mismatch; the Rs 740 stays with him and the 3-day warning watches it **(my call)**. So the "should have been" difference warns only when **counted ≠ sent**, or when **sent > what he held** (he claims to give more than the system says he has).
2. **"Holding cash for N days" (D: 3 days).** When an agent's number is above zero and his last confirmed hand-over to the office (or his first cash payment, if he has none) is more than N days ago. **N is in Settings → General, default 3 (D).** Opens his Agent money page.

Nothing new for agents in the bell **(my call)**. His Home already shows a waiting hand-over and a "Paid to you" waiting for him.

## Who (permissions)

Two new permissions **(my call)**:

- **"See agent money"** (`agent_money.view`): the Agent money page, commission on bills, the warnings. Prem Sir; Managers and Accountants get it by default.
- **"Confirm cash hand-overs"** (`agent_money.confirm`): confirm hand-overs to the office, and start payments to agents. Prem Sir; Managers get it by default.
- **An agent always sees his own money,** whatever his switches, and never anyone else's (the same "he has a bag" rule as step B). He never needs these two permissions.

## Profit (D)

- **Company profit = sales − cost − agent commission,** on the **bill's day**, using the **bill's full commission** (not the part earned so far), as the spec says. His profit is never shown too high.
- Wherever Prem Sir sees profit (the Dashboard, profit by product, a product's profit, Sales): the profit figure subtracts commission. Where there is room, a separate "Agent commission Rs X" line shows how much was taken off **(my call)**.
- Sales with no agent have 0 commission, so every profit figure today stays exactly as it is.

## Screens

Drawn in the drawings. Phone-first for the agent, as in step B.

**The agent's Home** gains a card at the top, under New bill / Take payment:

```
Cash with you                               Rs 1,240
  Taken Rs 1,600 · Your commission Rs 360
  Last hand-over 16 Dec (2 days ago)
[ Hand over ]
  Waiting: Rs 1,240 sent 18 Dec 4:10 pm        Withdraw
```

Tapping the card opens **My money**: each cash payment he took, each commission he earned, each hand-over, newest first, with the running number after each. A line that changed later (a cancelled payment) shows "cancelled by the office".

**The office: a new "Agent money" page** (menu: under Sales, only with "See agent money"):

```
Waiting to confirm
  Ram    sent Rs 1,240   18 Dec 4:10 pm      [ Confirm ]

Agents                                       This month ▾
  Ram     Sold Rs 12,000  Collected Rs 9,000  Commission Rs 2,250
          Handed over Rs 6,000   Holds Rs 750   Last 16 Dec  ! 3 days
  Shyam   ...                                The company owes Rs 120 [ Pay ]
```

- **Confirm** opens a short dialog: "Ram sent Rs 1,240. Counted: [ 1,240 ]. Note." It shows "Should have been Rs 1,240" next to it.
- Each agent row opens **that agent's money page**: the same list as his My money, plus the bills and their commission.
- Every number opens its list ("everything opens").

**A bill's page:** "Commission Rs 50, earned Rs 25" for the agent and for people with "See agent money". Never on the papers.

**Settings → Staff, an agent's page:** "Agent's commission %" under the Agent switch. Empty = each product's own %.

**Settings → General:** "Warn when an agent holds cash for [ 3 ] days", next to the bell alerts.

## In the database (for the builder)

- `sale_items.commission_paisa` (bigint, null = not an agent's bill). The line keeps the rupees; the bill's page adds them up. `save_shop_bill` fills it for an agent's bill: (`profiles.commission_pct` → `products.commission_pct` → 0) × the size's `mrp_paisa` × qty. **A size with no MRP gives 0 on that line (my call)**; the bill's page then says "No commission on: <item>".
- `profiles.commission_pct` (numeric 0–100, null = use the product's), written only by Super Admin, recorded in the change log.
- **New table `agent_handovers`:** id, agent_id, direction (`to_office` / `to_agent`), sent_paisa, counted_paisa, should_paisa (saved at confirm), note, status (`waiting` / `confirmed` / `withdrawn`), created_by/at, decided_by/at. A **record**: never soft-deleted, final once decided (like write-offs). One waiting row per agent and direction (a partial unique index). RLS: the agent reads his own; "See agent money" reads all.
- **Functions:** `agent_commission_earned(p_agent)` from `shop_bill_rows` (paid part × the bill's commission); `agent_balances(p_agent default null)` (taken, earned, handed over, paid to him, holds, last hand-over); `start_handover`, `withdraw_handover`, `confirm_handover`. All security definer, with the step B rule for who may see what.
- **Alerts:** two kinds in `alerts_for` (`handover`, `holding`) and in `ALERT_KINDS`; the days setting next to the existing alert settings.
- **Profit:** `profit_by_product` and the Dashboard's profit subtract `sale_items.commission_paisa`.
- **One migration,** following the handoff's "rules for new tables" (record exception). PGlite checks for each rule, including the Success story's numbers, a cancelled payment, a payment by the office on Ram's bill, "Shyam can't read Ram's hand-overs" and "Ram can't confirm his own".

## Must not happen

- An agent sees another agent's money, or confirms his own hand-over.
- A confirmed hand-over, or an old bill's commission, changes.
- Commission shows on the papers the shop gets.
- Profit or any number changes for sales with no agent.

## Left to the builder

- The exact words in English and Nepali (both message files), following the drawings.
- Rounding: commission per line to whole paisa; earned commission rounded down to the paisa (the agent is never paid a paisa more than the bill's commission) **(my call)**.
- The Agent money page's period filter (this month by default), like the Sales page's.
- The order of lines in My money (newest first).
