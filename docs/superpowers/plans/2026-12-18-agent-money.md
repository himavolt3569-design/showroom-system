# Agent money (step C) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An agent's commission is fixed on each of his bills and earned as the shop pays; one running number says what cash he holds; he starts hand-overs that the office confirms (and the other way to pay him); Prem Sir is warned about mismatches and cash held too long; profit subtracts commission.

**Architecture:** Worked out, never saved, like step A's balances. `sale_items.commission_paisa` is fixed when an agent's bill is saved. What he has earned is worked out from `shop_bill_rows()` (the paid part of each of his bills). Only hand-overs get a table, `agent_handovers`, a record that is never edited once decided. All writes go through security-definer functions; the screens use `src/components/visual.tsx`.

**Tech Stack:** Next.js 16.5, React 19, Tailwind 4, Supabase (Postgres, RLS), Vitest, PGlite checks, Playwright. No new packages.

**Status:** waiting for the developer's approval. Build it in this session yourself (no subagents), one task at a time.

**Spec:** [2026-12-18-agent-money-design.md](../specs/2026-12-18-agent-money-design.md). **Drawings:** [PasalPal Agent money drawings](https://claude.ai/artifact/U8J18YKasGNmYBnoB7wtyx) (approved, with the visual set).

## Global Constraints

- Read the matching guide in `node_modules/next/dist/docs/` before writing Next.js code.
- **One migration** (T50), following "Rules for new tables" in the handoff; `agent_handovers` is a **record** (never soft-deleted, final once decided, like write-offs).
- Commission = **MRP × qty × % ÷ 100**, rounded to whole paisa per line; % = `profiles.commission_pct` → `products.commission_pct` → 0; a line with no MRP gets 0. Only bills with `sales.agent_id` get commission (office bills: null).
- Earned on a bill = **floor(commission × paid ÷ total)**, paid = total − still owed (from `shop_bill_rows`). Cancelled bills earn 0.
- **Holds = cash he took − commission earned − confirmed `to_office` counted + confirmed `to_agent` counted.** Cash he took = his own `shop_payments` (`created_by` = him, `kind = 'payment'`, `method = 'cash'`, not cancelled).
- Only the **counted** amount of a **confirmed** hand-over moves the number. Waiting and withdrawn ones never do.
- Nobody confirms their own: `to_office` is confirmed by someone with `cash.confirm_handover` who is not the agent; `to_agent` is confirmed by the agent only.
- An agent sees only his own money (rows, functions, pages). Everyone else needs `cash.view_agents`.
- Commission never prints on the Bill or the Delivery Slip.
- Sales with no agent: every figure (profit, sales, bills) stays exactly as today.
- Every word in both `src/messages/en.json` and `ne.json`; copy follows the drawings. Pictures from `src/components/visual.tsx` (Title, Person, SplitBar, Steps, EmptyState); no emoji or photos.
- Phone first (360px): no sideways scrolling, tap targets ≥ 44px.
- Commits, pushes and migration pushes (test database too) need the developer's OK in chat. Deadline 2026-12-20: work fast, test what you touch.
- Branch `phase-2-agent-money`.

## Review Focus

1. **Send pressed twice / two phones:** a second waiting hand-over in the same direction is refused (`already_waiting`); the same `id` sent twice makes one row (T50 check).
2. **The office cancels a cash payment after a confirmed hand-over:** Ram's commission and cash taken both drop; holds is recomputed, the confirmed hand-over and its `should_paisa` never change (T50 check).
3. **A payment taken by the office on Ram's bill:** no cash for Ram, but he earns its commission, so holds goes down (or below zero: "company owes you") (T50 check).
4. **Paying an agent more than the company owes him, or Rs 0 / minus / letters:** refused (`over_owed`, `bad_amount`) in SQL and on the form (T50 check, T52 test).
5. **An agent opens another agent's money page or hand-over by address:** not found, nothing in the HTML (T50 check, T53 test).

## Files

| File | Change |
|---|---|
| `supabase/migrations/<time>_agent_money.sql` | Columns, permissions, `agent_handovers`, the functions, two alert kinds, profit minus commission, the days setting |
| `supabase/checks/pglite-run.mjs` | `agent money: …` checks |
| `src/lib/agent-money-rules.ts` (+ test) | New, pure: `moneyLines`, `daysHolding`, `handoverMismatch` |
| `src/lib/agent-money.ts` | New: `loadAgentBalances`, `loadAgentMoney`, `loadBillCommission`, `loadWaitingHandovers` |
| `src/app/(app)/agent-money/page.tsx`, `[id]/page.tsx`, `actions.ts`, `money-ui.tsx`, `handover-dialog.tsx` | New: office page, one agent's page (his My money), hand-over and confirm dialogs |
| `src/app/(app)/agent-home.tsx` | "Cash with you" card |
| `src/app/(app)/settings/staff/[id]/agent-card.tsx`, `settings/staff/actions.ts` | "Agent's commission %" |
| `src/app/(app)/sales/[id]/page.tsx` | Commission card |
| `src/app/(app)/settings/page.tsx` (+ its form) | "Warn after N days" |
| `src/lib/alert-rules.ts`, `src/components/shell/notifications.tsx` | Kinds `handover`, `holding` |
| `src/components/shell/nav.ts`, `src/lib/permission-rules.ts` | Menu item "Agent money", two permissions |
| `src/app/(app)/page.tsx` | Profit card note "Agent commission Rs X" |
| `e2e/agent-money.spec.ts`, `e2e/test-rows.ts` | Browser tests; cleanup of test hand-overs (they are records: name them by a test agent and leave them) |

---

### Task T50: Agent money in the database

**Files:**
- Create: `supabase/migrations/<time>_agent_money.sql`
- Modify: `supabase/checks/pglite-run.mjs`

**Interfaces:**
- Produces (SQL, all `security definer`, `set search_path = ''`):
  - `sale_items.commission_paisa bigint` (null = not an agent's bill; check ≥ 0)
  - `profiles.commission_pct numeric(5,2)` (null; check 0–100); `set_agent_commission(p_profile uuid, p_pct numeric) returns void` (Super Admin only; `bad_pct`, `not_agent`)
  - `company_settings.agent_cash_days integer not null default 3 check (between 1 and 60)`, column-granted for update to `authenticated` (RLS/trigger as `sales_alert_at`: Super Admin)
  - permissions `cash.view_agents` (group `sales`, sort 198; on for Manager and Accountant) and `cash.confirm_handover` (sort 199; on for Manager); both in `feature_switches`
  - table `agent_handovers (id uuid pk, agent_id uuid → profiles, direction text check in ('to_office','to_agent'), sent_paisa bigint check 1..100000000000, counted_paisa bigint check ≥ 0, should_paisa bigint, note text 1..300, status text check in ('waiting','confirmed','withdrawn') default 'waiting', created_by uuid default audit_actor(), created_at timestamptz, decided_by uuid, decided_at timestamptz)`; check `(status = 'confirmed') = (counted_paisa is not null)`, `(status = 'waiting') = (decided_at is null)`; partial unique `(agent_id, direction) where status = 'waiting'`; `audit_row('all','id')`; RLS select `agent_id = auth.uid() or has_permission('cash.view_agents')`; no insert/update/delete grants
  - `agent_bills(p_agent uuid default null, p_sale uuid default null) returns table (sale_id uuid, agent_id uuid, code text, shop_name text, total_paisa bigint, commission_paisa bigint, earned_paisa bigint, last_paid_at timestamptz)`: live bills with an agent; visibility rule below
  - `agent_balances(p_agent uuid default null) returns table (agent_id uuid, name text, cash_paisa bigint, earned_paisa bigint, to_office_paisa bigint, to_agent_paisa bigint, holds_paisa bigint, last_handover_at timestamptz, first_cash_at timestamptz)`: one row per person with a live bag
  - `save_handover(p jsonb) returns jsonb` (`{id, direction, agent_id?, amount_paisa, note?}` → `{id, status}`); `withdraw_handover(p_id uuid) returns void`; `confirm_handover(p_id uuid, p_counted bigint, p_note text default null) returns jsonb` (`{id, should_paisa, counted_paisa}`)
  - `alerts_for` gains kinds `handover` (`ref_id` = hand-over id, `detail` = agent name, `total_paisa` = sent, `received_paisa` = counted, `pieces` = should) and `holding` (`ref_id` = agent id, `detail` = name, `total_paisa` = holds, `bills` = days)
  - `profit_by_product` subtracts `coalesce(i.commission_paisa, 0)` from each costed line's profit and returns a new key `commission`
- **Visibility rule (one place):** `public.may_see_agent_money(p_agent uuid) returns boolean` = `p_agent = auth.uid() or has_permission('cash.view_agents')`; every function above filters by it.

- [ ] **Step 1: Write the failing PGlite checks** in `pglite-run.mjs` (the T45 helpers make Ram, Shyam, Sharma Kirana; Ram 25%; a Harpic MRP Rs 200 at Rs 150 for shops):
  - `agent money: an agent's bill fixes commission per line` — Ram bills 10 Harpic → `commission_paisa = 50000`; Prem Sir changes Ram to 10% → the old line still 50000; an office bill's lines are null; a size with no MRP → 0; Ram empty % + product 5% → 5%.
  - `agent money: earned follows what is paid` — bill Rs 1,500 baki, earned 0; Ram takes Rs 500 cash → earned `floor(50000*500/1500) = 16666`, cash 50000, holds `50000 − 16666 = 33334`; office takes Rs 1,000 by eSewa → earned 50000, cash still 50000, holds 0; office cancels the Rs 500 payment → earned `floor(50000*1000/1500)=33333`, cash 0, holds −33333.
  - `agent money: hand-over to the office` — Ram sends 33334 → waiting, holds unchanged; sending again → `already_waiting`; same id twice → one row; Ram confirms own → `not_allowed`; a Manager confirms counted 30000 → `should_paisa = 33334`, holds 3334; confirming again → `not_waiting`; Ram withdraws a waiting one → `withdrawn`, holds unchanged.
  - `agent money: paying the agent` — with holds −33333, Manager `save_handover` `to_agent` 40000 → `over_owed`; 33333 → waiting; Manager confirms it → `not_allowed`; Ram confirms → holds 0.
  - `agent money: who sees what` — Shyam's `agent_balances(Ram)` → no rows; Shyam selects `agent_handovers` → only his; a Storekeeper without `cash.view_agents` → none; `bad_amount` for 0, −1 and > 1e11.
  - `agent money: alerts` — a confirmed hand-over with counted ≠ sent gives one `handover` alert to a Manager, none to Ram; sent > should gives one too; counted = sent ≤ should gives none; Ram holding 33334 with his first cash 4 days ago (`p_now` + 4 days) and `agent_cash_days = 3` gives one `holding` alert, at 2 days none.
  - `agent money: profit minus commission` — Prem Sir's `profit_by_product` for Ram's bill: profit = net − cost − 50000, `commission = 50000`; a counter sale's profit unchanged from before the migration.
- [ ] **Step 2: Run them, see them fail:** `node supabase/checks/pglite-run.mjs` → the new checks FAIL, the old 1159 pass.
- [ ] **Step 3: Write the migration.** `save_shop_bill`: `create or replace` copying the T45 body; in Pass 2 insert `commission_paisa = case when v_bag is not null then round(coalesce(mrp,0) * qty * v_pct / 100) end` where `v_pct := coalesce((select commission_pct from profiles where id = auth.uid()), p.commission_pct, 0)` per line. `alerts_for`: `drop` and `create` copying the latest body from `20261215135452_received.sql`, adding the two CTEs, gated by `has_permission_for(p_user, 'cash.view_agents')`; `holding` key = `'holding:' || agent_id || ':' || since-epoch` so it re-alerts after the next hand-over. `confirm_handover` and `save_handover` lock the agent's `profiles` row `for update` first, then work out holds from `agent_balances` internals.
- [ ] **Step 4: Run the checks:** all pass (1159 + new).
- [ ] **Step 5:** `pnpm lint`, `pnpm tsc --noEmit`, `pnpm vitest run`. Ask the developer to push to the **test** database (dry run first must list only `…_agent_money.sql`). Commit with OK.

### Task T51: The agent's % and a bill's commission

**Files:**
- Modify: `src/app/(app)/settings/staff/[id]/agent-card.tsx`, `src/app/(app)/settings/staff/actions.ts`, `src/app/(app)/sales/[id]/page.tsx`, both message files
- Create: `src/lib/agent-money.ts` (first part)

**Interfaces:**
- Consumes: `set_agent_commission`, `agent_bills(null, p_sale)`.
- Produces: `setAgentCommission(profileId: string, pct: string): Promise<AgentResult>` (server action; "" = empty = use the product's); `loadBillCommission(saleId: string): Promise<{ commission: number; earned: number; noMrp: string[] } | null>`.

- [ ] **Step 1:** e2e test in `e2e/agent-money.spec.ts`: `Prem Sir sets Ram's % and the bill shows his commission` — set 25 on Ram's Staff page ("Saved."), Ram makes a bill of 10 Harpic (MRP 200) half paid, its page shows "Commission Rs 500" and "Earned Rs 250" (SplitBar), the printed Bill and Slip do not contain "Commission"; an office bill has no commission card.
- [ ] **Step 2:** Run it: FAIL.
- [ ] **Step 3:** Build: the % box under the Agent switch (only Super Admin edits; others read), the commission card on the bill's page for the agent and `cash.view_agents` (drawing "2 · A bill's page"), "No commission on: <item>" for lines with 0 and no MRP.
- [ ] **Step 4:** Run it (laptop and phone): PASS. Screenshots, developer clicks through, commit with OK.

### Task T52: Ram's cash, hand-overs and My money

**Files:**
- Create: `src/lib/agent-money-rules.ts` (+ `.test.ts`), `src/app/(app)/agent-money/[id]/page.tsx`, `src/app/(app)/agent-money/actions.ts`, `src/app/(app)/agent-money/money-ui.tsx`, `src/app/(app)/agent-money/handover-dialog.tsx`
- Modify: `src/lib/agent-money.ts`, `src/app/(app)/agent-home.tsx`, both message files

**Interfaces:**
- Consumes: `agent_balances`, `agent_bills`, `save_handover`, `withdraw_handover`, `confirm_handover`.
- Produces:
  - `moneyLines(input: { payments: { id: string; at: string; amount: number; code: string | null; shop: string; cancelled: boolean }[]; bills: { code: string; shop: string; earned: number; lastPaidAt: string | null }[]; handovers: { id: string; direction: "to_office" | "to_agent"; status: "waiting" | "confirmed" | "withdrawn"; sent: number; counted: number | null; at: string; decidedAt: string | null; by: string | null }[] }): { kind: "cash" | "commission" | "to_office" | "to_agent" | "waiting" | "withdrawn" | "cancelled"; at: string; amount: number; left: number | null; label: string; sub: string }[]` — newest first; `left` = the running number after that line (null for waiting, withdrawn, cancelled); a bill's commission line is dated at its `lastPaidAt`; the oldest line's `left` + the sum of the counted lines equals `holds` (test).
  - `loadAgentMoney(agentId: string): Promise<{ balance: AgentBalance; lines: MoneyLine[]; waiting: Handover[] } | null>`, `AgentBalance = { agentId; name; cash; earned; toOffice; toAgent; holds; lastHandoverAt: string | null; firstCashAt: string | null }`.
  - Server actions `startHandover(form)`, `withdrawHandover(id)`, `confirmHandover(id, counted, note)` returning `{ ok: true } | { ok: false; problem: "bad_amount" | "already_waiting" | "over_owed" | "not_waiting" | "not_allowed" }`.
  - Route `/agent-money/<agentId>`: an agent may open only his own (others → `notFound()`).
- [ ] **Step 1:** unit tests for `moneyLines`: the drawing's numbers (cash 940, commission 235 and 675, hand-over 6,000 confirmed, a waiting 750, a cancelled payment) give the drawing's `left` column (595 → 720 … → 750) and waiting/cancelled have `left = null`.
- [ ] **Step 2:** e2e `Ram hands over and the office confirms`: Ram's Home shows "Cash with you" with the cash bar; Hand over Rs X → "Waiting"; Withdraw → gone; send again; (T53 confirms). `Ram can't open Shyam's money page` → not found.
- [ ] **Step 3:** Run both: FAIL.
- [ ] **Step 4:** Build following drawings "1 · Agent's Home", "1 · Hand over", "1 · My money": the card on `AgentHome` (SplitBar of commission / handed over / with you, last hand-over, Hand over button, the waiting line with Withdraw); the hand-over dialog (Steps "You send it → Office counts → Confirmed", amount prefilled with holds, note); the My money page (one line per `moneyLines` row with its icon, "Show older" after 30); "The company owes you Rs X" and "I got it: Confirm" for a waiting `to_agent`.
- [ ] **Step 5:** Run unit + e2e (laptop and phone): PASS. Screenshots, commit with OK.

### Task T53: The office's Agent money page

**Files:**
- Create: `src/app/(app)/agent-money/page.tsx`
- Modify: `src/app/(app)/agent-money/money-ui.tsx`, `handover-dialog.tsx`, `src/components/shell/nav.ts` (link `agentMoney`, `/agent-money`, icon `Wallet`, permissions `["cash.view_agents"]`, under Sales), `src/lib/permission-rules.ts` (the two keys, group `sales`), both message files (`nav.agentMoney`, `permissions.*`)

**Interfaces:**
- Consumes: T52's loaders and actions; `loadAgentBalances(period: { from: string; to: string | null }): Promise<(AgentBalance & { sold: number; periodCash: number; periodEarned: number; periodHanded: number })[]>`; `loadWaitingHandovers(): Promise<Handover[]>`.
- Produces: `daysHolding(b: AgentBalance, now: Date): number` (in `agent-money-rules.ts`: days since `lastHandoverAt ?? firstCashAt`, 0 when holds ≤ 0) and `handoverMismatch(h: { sent: number; counted: number; should: number }): { short: number; over: boolean } | null`.

- [ ] **Step 1:** unit tests: `daysHolding` (2 days, 0 when holds ≤ 0, falls back to first cash); `handoverMismatch` (counted < sent → short; sent > should → over; equal → null).
- [ ] **Step 2:** e2e `The office confirms Ram's hand-over and pays Shyam`: a Manager opens Agent money, sees Ram waiting with his initials, Confirm with counted 50 less → the red note "Rs 50 less than Ram sent…", Confirm → Ram's "Holds now" is 50; Pay Shyam over what is owed → refused; the right amount → waiting for Shyam. A Storekeeper has no menu item and `/agent-money` says no access.
- [ ] **Step 3:** Run: FAIL.
- [ ] **Step 4:** Build following drawings "2 · Office: Agent money" and "2 · Office: confirm a hand-over": Title with Wallet, waiting list, one row per agent (Person, period columns, holds with the orange compare bar, the four day marks), "Pay <name>" when holds < 0, period picker (this month default, as Sales), each row opens `/agent-money/<id>`.
- [ ] **Step 5:** Run unit + e2e (laptop and phone): PASS. Screenshots, commit with OK.

### Task T54: Warnings, the days setting and profit

**Files:**
- Modify: `src/lib/alert-rules.ts` (+ test), `src/components/shell/notifications.tsx`, `src/app/(app)/settings/page.tsx` and its bell-alerts form/action, `src/app/(app)/page.tsx`, `src/lib/dashboard.ts`, both message files

**Interfaces:**
- Consumes: `alerts_for` kinds `handover`, `holding`; `profit_by_product().commission`; `company_settings.agent_cash_days`.
- Produces: `ALERT_KINDS` gains `"handover"`, `"holding"`; `alertText`/`alertHref` for them (`/agent-money` for handover, `/agent-money/<agentId>` for holding).

- [ ] **Step 1:** unit tests in `alert-rules.test.ts`: a `handover` row → "Ram's hand-over doesn't match", "Sent Rs 750, counted Rs 700 (Rs 50 short)."; a `holding` row → "Gopal holds cash for 6 days", href `/agent-money/<id>`.
- [ ] **Step 2:** e2e: Prem Sir sets "Warn after 3 days" (Settings → General, "Saved."); after T53's short hand-over the Manager's bell shows the mismatch with the warning icon. Dashboard profit card shows "Agent commission Rs 500" in its note when there is commission.
- [ ] **Step 3:** Run: FAIL. **Step 4:** Build (drawings "3 · Settings → General" without per-kind on/off switches: today's bell has none, so only the days box; "3 · The bell" icons). **Step 5:** PASS on laptop and phone, screenshots, commit with OK.

### Task T55: Full check, guide, going live

- [ ] `pnpm lint`, `tsc`, unit, PGlite, the **whole** e2e; click-through of the design's Success story on the test database (laptop, 360px phone, English and Nepali).
- [ ] Both guides (`guide-for-prem-sir*.md`): a short "Agent money" part.
- [ ] With the developer's OK at each step: back up the real database (script in section 6 of the handoff), dry run lists only `…_agent_money.sql`, push, fast-forward `main`, push `main` as `himavolt3569-design`, check `/api/health`. Rewrite the handoff.
