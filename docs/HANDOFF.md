# Handoff: Showroom System rebuild

- **Written:** 2026-12-07, at the end of the discovery session
- **For:** the next session, human or AI. Read this first, then [SPEC-draft.md](SPEC-draft.md).
- **Working folder:** `/home/praashon/Projects/showroom-system`

---

## 1. The goal

Build, **from scratch**, a stock, sales and money system for **Prem Sir**, a manufacturer in Nepal. Every item and every rupee is tracked along this path:

> his warehouse → **agent** → **own showroom** or **external shop (pasal)** → **customer**

- **Who uses it:**
  - Prem Sir (Super Admin / "master admin") sees everything, including the company's cost and profit (only he sees those).
  - Office staff and agents only get what he switches on for them.
  - Each shop sees only its own data.
- **What success looks like:** he stops using paper and can see stock, money owed, each shop's profit and his own profit without being there.
- **Hard requirements:**
  - mobile-first
  - Nepali + English
  - BS + AD dates
  - lakh/crore amounts
  - works offline for agents and shops
  - nothing is ever really deleted
  - every change is recorded
  - no public sign-up
- **Look:** based on the **web designs the client gave**, but with **new colours**. He says the current colours look AI-generated. Overall feel: eSewa / Swiggy / Zomato, colourful and smooth but not cluttered. The shop counter should feel like **Bhat-Bhateni's**.
- **Built in 3 phases:**
  1. Office and warehouse core
  2. Agents and shops (the client wants this as soon as possible)
  3. Offline shop counter (POS)

The full rules, roles, commission split, profit formulas and phase contents are in [SPEC-draft.md](SPEC-draft.md).

## 2. Where things stand

**Done:**

- [x] Audited the old code and found why it failed (section 5).
- [x] Interviewed the developer, then the client: 81 answers on 2026-12-04 and 11 WhatsApp follow-ups on 2026-12-07.
- [x] Spec **v1** written. Every client question is answered.
- [x] Client accepted the 3-phase plan, paid hosting (Vercel Pro + paid Supabase) and a weekly check-in when he's free.

**Not done:**

- [ ] **No new code exists.** Phase 1 has not started.
- [ ] **Client designs not reviewed yet.** The developer has them but hasn't shared them in a session.
- [ ] **Old code is not saved anywhere.** There is 1 commit (`2258c15 first commit`). On top of it, on `main`, sit 45 modified files, 1 deleted file and 9 untracked paths, all uncommitted.
- [ ] **`docs/` is not committed either.**
- [ ] **Two client confirmations are open** (Phases 2–3 only):
  - **C1:** are the commission percentages "% of MRP", and does the agent keep his commission from the cash he collects?
  - **C2:** are today's 4–5 shops own showrooms or external pasal?

**Decided:**

- **Nothing from the old code is reused.** The new project starts fresh, using only `docs/` and this handoff.
- **Design comes before Phase 1.** We first rework the client's designs with new colours, then plan Phase 1.

**Environment:**

- No dev server is running (port 3000 is free).
- `.env.local` holds the **old** project's Supabase keys and is git-ignored.

## 3. Files involved

**Keep (move these into the new project):**

| File | What it is |
|---|---|
| [docs/HANDOFF.md](HANDOFF.md) | This file |
| [docs/SPEC-draft.md](SPEC-draft.md) | **The spec (v1).** Roles, rules, money, profit, phases, out of scope |
| [docs/client-answers-2026-12-04.md](client-answers-2026-12-04.md) | Client's raw meeting answers Q1–Q84, plus his feature sorting sheet |
| [docs/client-answers-2026-12-07.md](client-answers-2026-12-07.md) | Client's follow-up answers: commission, payment flows, profit formulas, W5–W11 |
| [docs/client-questions.md](client-questions.md) | The 84-question meeting guide (reference only) |
| Client web designs | **Location not given yet.** Ask the developer for them |

**Discard (the old system; nothing is reused):**

- `src/`, `supabase/`, `public/`, `CLIENT_GUIDE.md`, `README.md`
- `package.json`, `pnpm-lock.yaml`, `next.config.ts`, `postcss.config.mjs`, `tsconfig.json`
- Build and cache output: `.next/`, `tsconfig.tsbuildinfo`, `next-env.d.ts`

**Outside the repo:**

- **AI memory notes** (`~/.claude/projects/-home-praashon-Projects-showroom-system/memory/`). They hold the business model and the client-relay workflow. They are tied to this folder path. If the project moves to a new folder, they won't load automatically. This handoff repeats what matters.

## 4. What changed (this session)

- **The goal changed.** It's no longer "fix the old ERP". The old system mixed two business models and the client dislikes all of it, so we rebuild from scratch.
- **The business model is now clear:**
  - manufacturer → agents → own showrooms and external shops
  - Own showrooms receive stock without paying.
  - External shops pay cash or take credit (baki).
- **The money rules are clear** (spec section 3):
  - Commission split on an MRP of Rs 200: shop 20–30%, agent ~20%, company ~20%. All editable.
  - Profit % = (selling − cost) ÷ cost × 100, plus an overall weighted %.
- **New requirements surfaced during the interviews:**
  - shops can sell other companies' products
  - categories and brands can be typed in freely
  - a Bill and a Delivery slip with signatures on every delivery
  - 3-layer permissions (global switch, role template, per person)
  - a best-selling products ranking
  - a Bhat-Bhateni-style checkout
- **Removed from the first version:**
  - institution sales (universities/schools), now Later
  - delivery trucks/manifests, sub-dealers, province managers, the "fake barcode" checker
  - GPS, shop expenses, Tally export
- **Files created:** all of `docs/`. No code was changed.

## 5. What failed and why

| What failed | Why |
|---|---|
| **The old system** (about 48,000 lines, Next.js + Supabase) | **Two business models mixed together:** the committed code was an HQ that ships stock by truck to partner shops; the uncommitted code turned every shop into its own separate business. Every screen tried to serve both. |
| | **Built far past a first version:** signed "anti-fake" barcodes, a 7-province heatmap, payment gateways and overdue-payment reports, before the basic flow worked. |
| | **Huge files nobody can change safely:** `SettlementsManager.tsx` was 4,807 lines and `OfflinePosTerminal.tsx` was 3,601. Each AI edit made things messier. |
| | **The front door was wrong:** a public "Register New Shop Account" page let anyone create a shop and login, against the client's rules. There was no Agent role. |
| | **No safety net:** 1 commit and 20,000+ uncommitted lines. No tests, and an empty README. |
| | **The client's verdict (Q75):** he dislikes the whole thing, including the SKU numbers and the province screens. |
| **Asking the client** | He couldn't answer design-level questions such as approvals, the "got 10, not 12" dispute, login method, and a shop leaving. We proposed answers instead (spec section 4). |
| | **His feature sheet contradicted his answers.** Example: agent commission marked "Must", but agents selling to shops marked "Later", with no agents hired yet. Fixed through follow-ups. |
| | **"15–20 days for everything" isn't possible.** Fixed by splitting the work into 3 phases, which he accepted. |
| **Tooling** (not blocking) | The GitHub MCP server failed to connect (bad auth header). The Vercel MCP server needs `/mcp` sign-in. The Vercel CLI is not installed. |

## 6. Next step

Do these in order.

1. **Save the old code before removing it.** On a branch named `legacy-v0`, commit everything (the 45 modified files, the deleted file and the untracked files; `.env.local` stays git-ignored). Commit `docs/` on `main`. Ask the developer before running any of this.
2. **Choose how to start fresh** (the developer decides):
   - **(a) Same repo, recommended:** on `main`, delete all old code and keep `docs/`. Git history and the `legacy-v0` branch keep the old code just in case.
   - **(b) New folder:** create a new project and copy `docs/` into it. The AI memory notes won't follow automatically (section 3).
   - **Database:** also decide whether to use a **new Supabase project** or reset the old one. The client pays for a paid plan either way.
3. **Design first.**
   - Get the client's web designs from the developer.
   - Study their layout and screens.
   - Make a new colour palette, fonts and design tokens that don't look AI-generated (eSewa/Swiggy/Zomato feel, mobile-first).
   - Show the result to the client before building.
4. **Set up the new project.** Next.js on Vercel + Supabase, using the current stable versions. Read the version-matched docs in `node_modules/next/dist/docs/` before writing Next.js code.
5. **Plan Phase 1** with the `planning-and-task-breakdown` skill, using spec section 7. Build in small slices: the developer clicks through each slice in the browser, then we commit.
6. **Get C1 and C2 from the client** over WhatsApp before Phase 2.

### How to work with this developer

- **Write in simple, plain English.** The developer passes questions to the client in person or over WhatsApp, and both of them forget unanswered questions.
- **Write client questions down** as numbered lists in `docs/`, with "if unsure" defaults.
- **One question at a time,** each with your best guess, for anything unclear (`interview-me` style). This worked well.
- **The client's answers are transcribed speech,** so words come out garbled. Examples:
  - "Iceva" = eSewa
  - "Delhi" = daily
  - "shells" = sales
  - "vir shell" = Vercel
  - "superb stuff" = Supabase
  - "FO printer" = A4 printer
  - "LA and Cod" = lakh and crore
