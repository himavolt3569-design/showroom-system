# Handoff: PasalPal (Showroom System rebuild)

- **Written:** 2026-12-07, at the end of the T1–T3 build session (Checkpoint A reached)
- **For:** the next session, human or AI. Read this first, then:
  1. [tasks/todo.md](../tasks/todo.md), the work to do (T1–T3 are ticked)
  2. [tasks/plan.md](../tasks/plan.md), why it's done that way
  3. [SPEC-draft.md](SPEC-draft.md), the rules
  4. [DESIGN-SYSTEM.md](DESIGN-SYSTEM.md), the look
  5. [AGENTS.md](../AGENTS.md): read `node_modules/next/dist/docs/` before writing Next.js code
- **Working folder:** `/home/praashon/Projects/showroom-system`
- **Earlier handoffs** are in git: discovery at `61f256e`, design and planning at `6b7cd54`.

---

## 1. The goal

Build, **from scratch**, **PasalPal**: a stock, sales and money system for **Prem Sir**, a manufacturer in Nepal. Every item and every rupee is tracked along this path:

> his factory/warehouse → **agent** → **own showroom** or **external shop (pasal)** → **customer**

- **Who uses it:**
  - **Prem Sir** (Super Admin) sees everything, including company cost and profit. Only he sees those.
  - **Office staff and agents** get only what he switches on for them, through 3 layers: global switch, role template, per person.
  - **Each shop** sees only its own data.
- **Success:** he stops using paper and can see stock, money owed, each shop's profit and his own profit without being there.
- **Hard requirements:** mobile-first, Nepali + English, BS + AD dates, lakh/crore amounts, offline for agents and shops, nothing is ever really deleted, every change is recorded, no public sign-up.
- **Look:** copy the **layout of the client's AURA designs exactly** (`docs/designs/`). Change only the **colours** (PasalPal tokens), the **font** (Poppins) and the **logo**. The approved result is the [PasalPal screen mockups](https://claude.ai/artifact/Koubg8e8NmMQWxavVC8teR).
- **Built in 3 phases:** (1) office and warehouse core, (2) agents and shops, (3) offline shop counter (POS).

## 2. Where things stand

**Done** (all committed and pushed to `main`):

- [x] **T1** (`4c5f81a`): the app.
  - Next.js 16.5 at the repo root, with TypeScript, Tailwind 4, ESLint, Vitest and pnpm.
  - PasalPal colours and type scale as the Tailwind theme. Tailwind's own palette is **switched off**, so only brand colours exist.
  - Poppins 400–700 through `next/font`. The English letters are preloaded; the Nepali letters download only when Nepali text appears.
  - Tested helpers: `formatRs` (`Rs 28,50,420`), `formatRsShort` (`Rs 28.5 L`, `Rs 1.2 Cr`), BS ↔ AD, Nepal-time date, fiscal year (`2083/84`), `formatBs`.
  - A token page at `/design`.
- [x] **T2** (`edbd625`): Supabase.
  - **New project `pasalpal`, ref `bawsymtddblwmifetace`, region Mumbai (`ap-south-1`)**. Public sign-up is **off** (checked: a sign-up attempt is refused).
  - Browser, server and secret-key clients; the session refresh in `src/proxy.ts`.
  - `GET /api/health` returns the database time (about 85ms). Its `health_check()` function can only be called with the secret key.
  - The Supabase CLI is a dev tool (`pnpm supabase`). It's **logged in on this computer and linked** to the Mumbai project. The first migration is applied.
- [x] **T3** (`edbd625`): the app shell from the Dashboard mockup.
  - **Laptop:** green side menu (logo, 11 menu items, guide box, help line, user) and top bar (search, online status, bell, language, user).
  - **Tablet:** slim icon rail. **Phone:** ivory top bar, bottom tabs (Home, Products, Stock, Reports, More) and a slide-out green menu.
  - **English/नेपाली switch** for the shell labels (cookie + Server Action).
  - Every menu page opens. Pages not built yet say "Coming soon" or "Coming in Phase 2/3", never made-up numbers.
  - Checked at 1280, 820 and 360px, in both languages, and with the keyboard. All colour pairs pass AA contrast.
- [x] **Checkpoint A:** lint, 43 tests and build pass; it opens on phone and laptop; the health check is green.

**Not done:**
- [ ] T4 onwards (group B: login, people, permissions, records).

**Waiting on the developer** (asked at Checkpoint A, no answer yet):
1. **Nepali labels:** I wrote [src/messages/ne.json](../src/messages/ne.json) myself. A native speaker should check it (e.g. मौज्दात for Inventory, हिसाब for Accounting).
2. **Menu layout:** I kept the mockup's 11 items and order, including later-phase ones. Phase 1 pages without a place in the mockup went into sub-lists: Barcodes under Inventory; Staff, Permissions and Records under Settings. Is that right?
3. **Office phone number** for the "Need Help?" line. It says "Call the office" until then.
4. **Logo files:** SVG, reversed (for green) and black-only versions. The current logo is cut from a PNG and is a bit soft.

**Still open from before:**
- **C1b** (Phase 2 only): does an agent keep his commission from the cash he collects? Default: yes.
- **Nepali digits:** in Nepali mode, Nepali digits (१२३) or English (123)? Default: English (the code uses English).
- **Vercel:** which account hosts PasalPal, and is **pasalpal.com** bought? Needed by T22.
- **Other Supabase projects** in the same organisation: `HimaVolt-project` (Singapore, active) and `quivo_test` (Tokyo, paused). Is one of them the old system's? **Ask before touching either.** Also confirm this organisation is Prem Sir's paid one.
- **The mockups canvas is shared publicly** (anyone with the link), not private as the last handoff said. It holds photos cut from the client's AURA images. Only the developer can change its sharing.

**Environment:**
- **Tools:** Node 26.14, pnpm 12.25.1. Not installed: Vercel CLI. `vips` and `ffmpeg` are there (set `VIPS_WARNING=0` to quiet vips).
- **Packages:** Next 16.5.0, React 19.3.1, Tailwind 4.3.5, @supabase/ssr 0.12.7, @supabase/supabase-js 2.120.0, Supabase CLI 3.5.0, Vitest 5.1.2, lucide-react 1.88.0, nepali-date-converter 3.4.2.
- **`.env.local`** holds 3 variables: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` and `SUPABASE_SECRET_KEY`. It has **Windows line endings**. Next.js copes; for shell scripts, strip them first: `eval "$(tr -d '\r' < .env.local)"`.
- **Dev server:** `pnpm dev`, or the `pasalpal-dev` entry in `.claude/launch.json` for the app's browser pane.
- **Commands:** `pnpm lint`, `pnpm test`, `pnpm build`.
- **Database changes:**
  1. `pnpm supabase migration new <name>`, then write the SQL.
  2. `pnpm supabase db push --remote --dry-run`, to see what will run.
  3. `pnpm supabase db push --remote --yes`.
- **MCP servers:** the GitHub one fails (bad auth header) and the Vercel one needs `/mcp` sign-in. Neither has blocked anything.

## 3. Files involved

**Docs and plans:**

| File | What it is |
|---|---|
| [docs/HANDOFF.md](HANDOFF.md) | This file |
| [tasks/todo.md](../tasks/todo.md) | Phase 1 tasks T1–T22 with checks. Later tasks' page paths now match the menu (e.g. `settings/staff`, `inventory/stock`). |
| [tasks/plan.md](../tasks/plan.md) | Phase 1 architecture decisions and risks |
| [docs/SPEC-draft.md](SPEC-draft.md) | The spec, v1.1 |
| [docs/DESIGN-SYSTEM.md](DESIGN-SYSTEM.md) | Tokens, type and components. Section 6 now records that Poppins has no equal-width digits. |
| [docs/designs/](designs/) | The AURA images, the logo sheet (transparent PNG) and `REVIEW.md` |
| [docs/client-answers-*.md](client-answers-2026-12-07.md) | The client's answers, including C1 and C2 |
| [AGENTS.md](../AGENTS.md) | Written by Next.js: read its bundled docs before coding |

**The app:**

| File | What it does |
|---|---|
| `src/app/globals.css` | All design tokens (colours, type scale, corners, shadows). Nepali text gets +4px line height through `:lang(ne)`. |
| `src/app/layout.tsx` | Root layout: Poppins, title, theme colour |
| `src/app/design/page.tsx` | The token page (outside the shell) |
| `src/app/(app)/layout.tsx` | Wraps every app page in the shell, inside `<Suspense>` |
| `src/app/(app)/page.tsx` | Dashboard placeholder (real boxes in T20) |
| `src/app/(app)/[...slug]/page.tsx` | "Coming soon" page for every menu address not built yet. A real page file takes over its address. |
| `src/app/api/health/route.ts` | The health check |
| `src/app/icon.png`, `apple-icon.png`, `favicon.ico`, `public/brand/*.webp` | App icon and house mark, cut from the logo sheet |
| `src/components/shell/nav.ts` | **The menu data:** items, order, icons, phase, bottom tabs, and `activeHref()` (+ test) |
| `src/components/shell/side-menu.tsx` | Green menu: laptop, tablet rail and phone drawer in one |
| `src/components/shell/top-bar.tsx` | Laptop top bar: search (Ctrl+K), online status, bell |
| `src/components/shell/phone-nav.tsx` | Phone top bar, bottom tabs, slide-out menu (`<dialog>`) |
| `src/components/shell/language-switch.tsx` | The English/नेपाली switch |
| `src/components/shell/app-shell.tsx` | Puts the shell together. **The placeholder user "Prem Sir · Super Admin" is here; T4 replaces it.** |
| `src/components/shell/user.tsx` | User type and letter avatar |
| `src/components/coming-soon.tsx` | Page header, loading skeleton, "Coming soon" card |
| `src/lib/format.ts` (+ test) | Rs with lakh/crore |
| `src/lib/nepali-date.ts` (+ test) | BS ↔ AD, Nepal date, fiscal year |
| `src/lib/i18n.ts` (+ test), `i18n-server.ts`, `i18n-actions.ts` | Languages, reading the choice, saving it |
| `src/messages/en.json`, `ne.json` | The labels (shell only; full translation in T21) |
| `src/lib/supabase/{client,server,admin,proxy,env}.ts` | Supabase connections and the session refresh |
| `src/proxy.ts` | Next.js 16's middleware: refreshes the login session |
| `src/types/sbmdkl-nepali-date-converter.d.ts` | Types for the test-only second date converter |
| `supabase/config.jsonc`, `supabase/migrations/` | CLI config (sign-up off locally too) and migrations |
| `.env.example` | The variable names, no values |

**Outside the repo:**
- **The approved mockups:** [PasalPal screen mockups](https://claude.ai/artifact/Koubg8e8NmMQWxavVC8teR). `project/Main.dc.html` is the Dashboard and `project/ProductCategories.dc.html` shows the opened Inventory menu. Read them with the artifact tools.
- **AI memory notes** in `~/.claude/projects/-home-praashon-Projects-showroom-system/memory/`: business model, rebuild plan, client relay workflow, GitHub push account, follow-client-designs.
- **GitHub:** `himavolt3569-design/showroom-system`, branches `main` and `legacy-v0`.
- **Supabase dashboard:** project `pasalpal` in Mumbai.

## 4. What changed (this session)

- **Built T1, T2 and T3**, each checked in the browser. Two commits: `4c5f81a` (T1) and `edbd625` (T2 + T3). Both pushed.
- **Decisions made along the way:**
  - **BS dates:** our own small converter. It reads the month table from `nepali-date-converter` (MIT, kept up to date) and never uses local time, so a server in another time zone can't shift a day. A test compares **every day from BS 2000 to 2090** with a second, independent library.
  - **Money in code is rupees** for display. Storing as whole paisa (plan.md) starts with the first money table (T9).
  - **Menu tokens added from the mockup:** `on-green-muted` (#E3EFEA), `text-nav` (15px), `radius-nav` (10px).
  - **Icons:** `lucide-react`, stroke 1.9, matching the mockup's rounded outline icons.
  - **Language:** a `lang` cookie for now; it moves to each person's profile in T21.
  - **"All Systems Online"** is real: it shows "Offline" when the device loses the internet.
  - **The bell** shows no number (no notifications exist yet). **Search** does nothing until T10.
  - **Page addresses:** Staff, Permissions and Records live under `/settings/…`; Stock under `/inventory/stock`. `tasks/todo.md` was updated to match.
- **Supabase project moved to Mumbai.** The first one was in Sydney (each round trip took 210ms from Nepal). The developer recreated it in Mumbai (80ms) and deleted the Sydney one.

## 5. What failed and why

| What failed | Why, and what we do now |
|---|---|
| **`curl` said the Supabase URL was malformed** | `.env.local` has Windows line endings. Strip `\r` in shell scripts (see section 2). Next.js is fine. |
| **First Supabase project was in Sydney** | Picked by mistake. Recreated in Mumbai. When creating projects, check the region in `pnpm supabase projects list`. |
| **Public sign-up was on, twice** | Every new Supabase project starts with sign-up on. Check with `GET <url>/auth/v1/settings` → `disable_signup: true`. |
| **Plan said `supabase/config.toml`** | Supabase CLI 3 writes `config.jsonc`. todo.md now says so. |
| **Vitest warned about `vite-tsconfig-paths`** | Vite resolves `@/` paths itself now: `resolve.tsconfigPaths: true`. The plugin was removed. |
| **Build couldn't find types for `@sbmdkl/nepali-date-converter`** | Its `package.json` hides them. A two-line declaration is in `src/types/`. |
| **`tabular-nums` did nothing** | Poppins has no equal-width digits. Right-align numbers instead. Recorded in DESIGN-SYSTEM.md section 6. |
| **The active menu pill had pale text** | Two Tailwind text colours on one element; the wrong one won. **Rule:** active and inactive classes must never both be applied (see `state()` in side-menu.tsx). |
| **Menu tagline wrapped** | The menu's scrollbar took 15px. The scrollbar is hidden; the menu still scrolls. |
| **Next.js error: "URL data outside of `<Suspense>`"** | Cache Components and instant navigation are on in Next 16.5. **Rule:** any page that reads `params`, `searchParams`, `cookies()` or uncached data must do it in a child component inside its own `<Suspense fallback={<PageSkeleton />}>`. See `[...slug]/page.tsx`. |
| **Focus ring invisible in the green menu** | The ring was green on green. Inside the menu it's white now. |
| **Browsers' `/favicon.ico` requests fell into the catch-all page** | The default favicon had been deleted. A 32px one from the app icon is back. |
| **Unknown addresses return status 200, not 404** | The catch-all page decides "not found" while streaming, after the status is sent. It still shows the not-found page. Harmless behind a login; revisit if it matters. |
| **T2 and T3 went in one commit** | Splitting `package.json` and the lockfile between them wasn't clean. Next time, commit each task before starting the next. |

## 6. Next step

Do these in order.

1. **Get the developer's answers** to the 4 questions in section 2 ("Waiting on the developer"). They don't block T4, but fix the labels and menu before the client sees them.
2. **Start T4** (Super Admin login, logout and lockout). See `tasks/todo.md`.
   - First read `node_modules/next/dist/docs/app/guides/authentication-with-cache-components.md` and the proxy docs.
   - **Login page** at `/login`, outside the `(app)` shell, in the PasalPal style, with **no sign-up link**. It needs the full logo. Cut it from the logo sheet: `vips crop "docs/designs/Pasalpal Brand Logo Sheet.png" logo-full.png 82 112 1608 342`, then resize to web size in `public/brand/`.
   - **`scripts/create-super-admin.ts`** using the secret-key client.
   - **Lockout:** a table plus a migration, counted in the login Server Action. The 6th try is refused even with the right password, and Super Admin can unlock.
   - **Redirect:** logged-out users opening any app page go to `/login`. Do it in `src/lib/supabase/proxy.ts`, and check again on the server.
   - **Replace the placeholder user** in `app-shell.tsx` with the logged-in person, and add logout to the user menu.
   - **Playwright smoke test** (log in → home → log out). Playwright isn't installed in the project yet.
3. **Then T5, T6 and T7, and stop at Checkpoint B.**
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
- **Push as `himavolt3569-design`**: `GH_TOKEN="$(gh auth token -u himavolt3569-design)"`, passed to git as a credential for that one push. The active `Praashon` account gets a 403.
- **Database changes:** show the dry run, then push. Never touch the other Supabase projects without asking.
