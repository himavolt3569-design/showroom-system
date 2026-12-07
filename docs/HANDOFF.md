# Handoff: PasalPal (Showroom System rebuild)

- **Written:** 2026-12-07, at the end of the design and planning session
- **For:** the next session, human or AI. Read this first, then:
  1. [tasks/todo.md](../tasks/todo.md), the work to do
  2. [tasks/plan.md](../tasks/plan.md), why it's done that way
  3. [SPEC-draft.md](SPEC-draft.md), the rules
  4. [DESIGN-SYSTEM.md](DESIGN-SYSTEM.md), the look
- **Working folder:** `/home/praashon/Projects/showroom-system`
- **The previous handoff** (discovery session) is in git at commit `61f256e`.

---

## 1. The goal

Build, **from scratch**, **PasalPal**: a stock, sales and money system for **Prem Sir**, a manufacturer in Nepal. Every item and every rupee is tracked along this path:

> his factory/warehouse → **agent** → **own showroom** or **external shop (pasal)** → **customer**

- **Who uses it:**
  - **Prem Sir** (Super Admin) sees everything, including company cost and profit. Only he sees those.
  - **Office staff and agents** get only what he switches on for them, through 3 layers: global switch, role template, per person.
  - **Each shop** sees only its own data.
- **Success:** he stops using paper and can see stock, money owed, each shop's profit and his own profit without being there.
- **Hard requirements:**
  - mobile-first
  - Nepali + English
  - BS + AD dates
  - lakh/crore amounts
  - offline for agents and shops
  - nothing is ever really deleted
  - every change is recorded
  - no public sign-up
- **Look:**
  - Copy the **layout of the client's AURA designs exactly** (`docs/designs/`).
  - Change only the **colours** (PasalPal tokens), the **font** (Poppins) and the **logo**.
  - The approved result is the [PasalPal screen mockups](https://claude.ai/artifact/Koubg8e8NmMQWxavVC8teR).
- **Built in 3 phases:**
  1. Office and warehouse core
  2. Agents and shops (wanted soon)
  3. Offline shop counter (POS), Bhat-Bhateni style

## 2. Where things stand

**Done:**
- [x] **Old code saved and cleared:**
  - It's saved on branch `legacy-v0`, pushed to GitHub.
  - `main` holds only `docs/` and `.gitignore`, also pushed.
- [x] **Client designs reviewed.** The notes are in `docs/designs/REVIEW.md`.
- [x] **Brand chosen: PasalPal.**
  - The developer supplied the logo.
  - Colours: green `#0F6B4F` (main), tangerine `#FF7A00` (accent), burnt orange `#B84B00` (orange text and icons), warm ivory `#FFF9ED` (page) and charcoal `#1F2937` (text).
  - Font: **Poppins**. It covers Nepali letters too.
- [x] **Design system written:** `docs/DESIGN-SYSTEM.md`, with contrast-checked tokens, type scale and component rules.
- [x] **Mockups approved by Prem Sir** ("he liked everything"):
  - 6 screens, each recreating one AURA design: Dashboard, Sales Dashboard, Dashboard · Branches, Inventory, Product Categories, Brand board.
- [x] **Client answers C1 and C2** (written into the spec, v1.1):
  - **C1:** commission is **% of MRP**. Prem Sir sets it **per agent**: one % for all products, or a % per product for that agent. The most specific wins.
  - **C2:** he has **no external shops yet**, only his own showroom and factory. This is the developer's reading; the client was unclear. The pilot starts with the own showroom.
- [x] **Phase 1 plan written and approved:**
  - 22 tasks in 6 groups (A–F), with a checkpoint after each group.
  - Details in `tasks/todo.md`.
  - The developer said **"Approved, start T1"**.

**Not done:**
- [ ] **No app code exists yet.** T1 has not started.
- [ ] **The new Supabase project isn't created.**
  - The developer decided on a **new project** in Prem Sir's **paid Supabase organisation**, not through the Vercel Marketplace, which would bill him twice.
  - Only the developer or Prem Sir can create it. T2 needs its URL and keys in `.env.local`.
- [ ] **Docs since the last commit are NOT committed.** These are:
  - changed: `docs/SPEC-draft.md`, `docs/client-answers-2026-12-07.md`, `docs/HANDOFF.md`
  - new: `docs/DESIGN-SYSTEM.md`, `docs/brand-names.md`, `docs/client-questions-design.md`, all of `docs/designs/`, and `tasks/`

**Open questions** (also in `tasks/plan.md`):
1. Can the developer create projects in Prem Sir's Supabase organisation, or must Prem Sir? (Needed for T2.)
2. Does the old Supabase project hold anything worth keeping? If not, pause or delete it to save cost. **Ask before touching it.**
3. Which Vercel account hosts PasalPal, and is **pasalpal.com** bought? (It was free on 2026-12-07. Needed by T22.)
4. **C1b** (Phase 2 only): does an agent keep his commission from the cash he collects? Default: yes.
5. In Nepali mode, should numbers use Nepali digits (१२३) or English digits (123)? Default: English.

**Environment:**
- Node 26, pnpm 12.
- Latest versions on 2026-12-07: Next.js 16.5.0, Tailwind 4.3.5, @supabase/ssr 0.12.7, @supabase/supabase-js 2.120.0.
- **Not installed:** the Supabase CLI and the Vercel CLI.
- **Image tools:** `vips` and `ffmpeg` are available. ImageMagick and Python PIL are not.
- `.env.local` still holds the **old** project's Supabase keys. It's git-ignored. Replace them in T2.

## 3. Files involved

**In the repo:**

| File | What it is |
|---|---|
| [docs/HANDOFF.md](HANDOFF.md) | This file |
| [tasks/todo.md](../tasks/todo.md) | **Phase 1 tasks T1–T22**, each with acceptance checks, files and size. Start here. |
| [tasks/plan.md](../tasks/plan.md) | Phase 1 architecture decisions, risks and open questions |
| [docs/SPEC-draft.md](SPEC-draft.md) | **The spec, v1.1:** roles, rules, money, profit, phases, out of scope |
| [docs/DESIGN-SYSTEM.md](DESIGN-SYSTEM.md) | **Tokens, type, components and layout rules.** Section 14 says to follow the AURA designs exactly. |
| [docs/designs/](designs/) | The client's 5 AURA images + the AURA Product Categories image, the PasalPal logo mockup and logo sheet (transparent PNG), and `REVIEW.md` |
| [docs/brand-names.md](brand-names.md) | How PasalPal was chosen (two rounds of names) |
| [docs/client-answers-2026-12-04.md](client-answers-2026-12-04.md) | Client's meeting answers Q1–Q84 |
| [docs/client-answers-2026-12-07.md](client-answers-2026-12-07.md) | Follow-ups W1–W11, plus **section 5: the after-mockup answers (C1, C2)** |
| [docs/client-questions-design.md](client-questions-design.md) | Name, logo and colour questions and his answers |
| [docs/client-questions.md](client-questions.md) | The original 84-question guide (reference only) |

**Outside the repo:**
- **The approved mockups:** [PasalPal screen mockups](https://claude.ai/artifact/Koubg8e8NmMQWxavVC8teR). This is a private design canvas. Its photos are cut from the client's AURA images.
- **The mockup generator** (`/tmp/claude-1000/s/736425260077/scratchpad/gen/`) is **temporary** and may be gone. The canvas itself is the source of truth.
- **AI memory notes** in `~/.claude/projects/-home-praashon-Projects-showroom-system/memory/`:
  - business model, rebuild plan, client relay workflow
  - the GitHub push account
  - **follow-client-designs**
- **GitHub:** `himavolt3569-design/showroom-system`. Branches `main` and `legacy-v0`.

## 4. What changed (this session)

- **Repo:**
  - Saved the old system on `legacy-v0`.
  - Committed `docs/` on `main`.
  - Removed the old code from `main` and deleted about 1.2 GB of old `node_modules` and `.next`.
  - Pushed both branches.
- **Design:**
  - Reviewed the AURA designs.
  - Picked a name, PasalPal, after the client rejected pure Nepali names. The developer then made the logo.
  - Wrote the design system.
  - Built the mockups twice. The second version, an exact copy of the AURA layouts, was approved.
- **Spec v1.1:**
  - Commission is % of MRP, set per agent (one % or a % per product).
  - The pilot starts with the own showroom.
  - C1b is still open.
- **Plan:** wrote `tasks/plan.md` and `tasks/todo.md` for Phase 1.

## 5. What failed and why

| What failed | Why, and what we do now |
|---|---|
| **First mockups** (8 screens: phone + web login, home, products, add product) | I redesigned instead of copying. I made "calm" screens with white number cards and dropped AURA sections. The developer called them "shit". **Rule now:** recreate the client's AURA layouts exactly and swap only colours, font and logo (memory: follow-client-designs). |
| **First name shortlist** (Jhulka, Gaagri, Chamkilo) | The client found pure Nepali names "not interesting". He wanted a spicy Nepali-English mix. That led to PasalPal. |
| **First git push** | 403 error. The active `gh` account **Praashon** has no write access. **Push as `himavolt3569-design`** for that command only: `GH_TOKEN="$(gh auth token -u himavolt3569-design)"`. Ask before each push. |
| **Logo files** | Only PNG pictures exist, with no SVG and no white (reversed) or black-only version. On the green side menu we use the green app icon and type "pasal" in white and "pal" in tangerine in Poppins. Ask the developer for SVG, reversed and black logo files before T3/T16. |
| **Orange contrast** | White text on tangerine `#FF7A00` is 2.6:1, which fails. Tangerine always gets **charcoal text**. Orange text and icons use burnt orange `#B84B00`. |
| **Tooling** (not blocking) | The GitHub MCP server fails (bad auth header). The Vercel MCP server needs `/mcp` sign-in. The Vercel CLI and Supabase CLI are not installed. |

## 6. Next step

Do these in order.

1. **Commit the uncommitted docs** (section 2) on `main` before starting code. **Ask the developer first.** Push only with their OK, as `himavolt3569-design`.
2. **Start T1** in `tasks/todo.md`. It's already approved.
   - Scaffold Next.js 16.5 at the repo root, next to `docs/` and `tasks/`.
   - `create-next-app` refuses a folder with `.env.local` in it. Scaffold in a temporary folder and copy the files in, leaving `.env.local` alone.
   - Read `node_modules/next/dist/docs/` before writing Next.js code. Some APIs changed in 16; for example, middleware is now `proxy`.
   - Add the PasalPal tokens as the Tailwind theme, and load Poppins through `next/font` (Latin + Devanagari, weights 400–700).
   - Add tested helpers for Rs + lakh/crore, BS ↔ AD dates and the Nepali fiscal year.
   - Finish with lint, test and build passing, then let the developer click through and commit.
3. **Meanwhile, the developer creates the new Supabase project** in Prem Sir's organisation:
   - Pick the Mumbai or Singapore region.
   - Put the URL and keys in `.env.local`.
   - Switch off "Allow new users to sign up".
   - Then do T2.
4. **Work slice by slice:** one task, the developer checks it in the browser, commit, then the next. Stop at each checkpoint.
5. **Ask Prem Sir C1b** before Phase 2's cash hand-over work.

### How to work with this developer

- **Plain English:**
  - Write in simple, plain English.
  - Ask one question at a time, with your best guess.
  - Write client questions as numbered lists in `docs/`, each with an "if unsure" default.
- **Client answers arrive garbled:** the developer relays them, from transcribed speech. Examples:
  - "Iceva" = eSewa
  - "Delhi" = daily
  - "shells" = sales
  - "vir shell" = Vercel
  - "superb stuff" = Supabase
  - "FO printer" = A4 printer
  - "LA and Cod" = lakh and crore
  - "mash right men" = master admin
- **Follow the client's designs exactly.** Don't redesign for style.
- **Don't commit, push or delete** without the developer's OK.
