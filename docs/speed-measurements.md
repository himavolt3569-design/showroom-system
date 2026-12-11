# Speed measurements (logged-in pages)

Task 1 of 2: measure first. Making pages faster is a separate task, done after this.

## A. Database calls per page (local production build, 2026-12-11)

**How:** `pnpm build`, then `next start` on this laptop with a timer around every
Supabase request. Logged in as the e2e Super Admin. Each page loaded 3 times; the
middle value is shown. The laptop is far from Supabase (Mumbai), so one round trip
took **~95 ms** here. On Vercel (now also Mumbai) one round trip should be far
less, so the **number of calls and rounds** matters here, not the times.

- **Calls:** Supabase requests for one page load.
- **Rounds:** how many times the page waits for one batch of calls before starting the
  next. Each round costs at least one full round trip.
- **Done:** time until the whole page (with the parts that stream in) has arrived.

| Page | Done (local) | Calls | Rounds |
|---|---|---|---|
| `/` Dashboard | 587 ms | 23 | 4 |
| `/inventory/products` | 547 ms | 14 | 4 |
| `/inventory/counts` | 485 ms | 15 | 4 |
| `/settings/records` | 485 ms | 19 | 3 |
| `/sales` | 475 ms | 13 | 4 |
| `/sales/bills` | 467 ms | 11 | 4 |
| `/inventory/transfers` | 451 ms | 8 | 3 |
| `/purchase` | 440 ms | 12 | 3 |
| `/inventory/categories` | 408 ms | 11 | 3 |
| `/inventory/stock` | 405 ms | 10 | 4 |
| `/inventory/write-offs` | 388 ms | 7 | 3 |
| `/settings/staff` | 368 ms | 8 | 3 |
| `/inventory/expiry` | 355 ms | 9 | 3 |
| `/pos` | 316 ms | 9 | 3 |
| `/settings` | 301 ms | 10 | 2 |
| `/suppliers` | 300 ms | 9 | 3 |
| `/inventory/barcodes` | 298 ms | 7 | 2 |
| `/reports/price-list` | 297 ms | 8 | 3 |
| `/scan` | 297 ms | 5 | 3 |
| `/settings/permissions` | 287 ms | 9 | 3 |
| `/reports` | 276 ms | 5 | 3 |

**Seen so far:**
- Login checks don't call Supabase (`getClaims()` checks the token locally).
- Every page pays for the same shell calls: `profiles`, `my_permissions`,
  `company_settings` and `my_alerts` (the bell).
- Some pages read the same thing twice in one load (Dashboard and Sales:
  `profiles` ×2, `locations` ×2; Products: `products` ×3).
- The first byte comes back in ~5 ms (the skeleton is static), so the waiting
  happens while the real content streams in.

## B. Live site (https://showroomsystem.vercel.app, Mumbai region), 2026-12-11

**How:** the developer logged in (Super Admin) in Claude's browser pane, and timing
scripts ran in that page. All responses came from `bom1` (Mumbai).

- **Whole page:** the page's HTML, including the parts that stream in after the
  skeleton. Loaded 3 times; the middle value is shown, with the worst in brackets.
- **Menu click:** what the app fetches when a menu link is clicked (`?_rsc`). Also
  loaded 3 times.

### B1. Every page, loaded one after another

| Page | Whole page | Menu click | Page size |
|---|---|---|---|
| `/` Dashboard | 465 ms (1,081) | 384 ms | 229 KB |
| `/inventory/products` | 419 ms (781) | 379 ms | 227 KB |
| `/sales/bills` | 398 ms (772) | 295 ms | 359 KB |
| `/inventory/stock` | 359 ms (842) | 302 ms | 371 KB |
| `/inventory/counts` | 355 ms (595) | 343 ms | 301 KB |
| `/sales` | 343 ms (624) | 308 ms | 221 KB |
| `/settings/records` | 332 ms (811) | 401 ms | **575 KB** |
| `/inventory/write-offs` | 332 ms (570) | 311 ms | **426 KB** |
| `/inventory/transfers` | 331 ms (688) | 326 ms | 313 KB |
| `/pos` | 326 ms (713) | 244 ms | 145 KB |
| `/inventory/barcodes` | 314 ms (503) | 285 ms | 156 KB |
| `/inventory/categories` | 302 ms (566) | 272 ms | 217 KB |
| `/suppliers` | 300 ms (515) | 404 ms | 133 KB |
| `/purchase` | 292 ms (545) | 283 ms | 296 KB |
| `/inventory/expiry` | 291 ms (494) | 270 ms | 137 KB |
| `/settings/staff` | 276 ms (675) | 248 ms | 148 KB |
| `/settings` | 247 ms (684) | 238 ms | 139 KB |
| `/settings/permissions` | 240 ms (477) | 366 ms | 158 KB |
| `/scan` | 234 ms (467) | 237 ms | 118 KB |
| `/reports/price-list` | 227 ms (492) | 239 ms | 173 KB |
| `/reports` | 209 ms (444) | 212 ms | 119 KB |

### B2. The same page, 10 times in a row (0.7 s apart)

| Page | Times (ms) |
|---|---|
| `/` Dashboard | 862, 529, 451, 404, 453, 388, 352, 422, 398, 422 |
| `/settings/records` | 477, 495, 418, 321, 336, 380, 317, 510, 377, 368 |
| `/inventory/products` | 480, 532, 504, 896, 411, 566, 388, 569, 391, 399 |
| `/api/health` (one database call) | 308, 140, 131, 140, 186, 111, 146, 126, 123, 145 |

### B3. Real page loads in the browser (with scripts and pictures)

| Page | Times (ms) until the whole page had arrived |
|---|---|
| `/` Dashboard | 2,089 · 1,763 · 733 · 887 |
| `/inventory/products` | 1,274 · 2,526 · 3,171 · 2,107 |
| `/sales` | 3,724 · 1,350 · 1,979 |
| `/inventory/stock` | 1,558 · 1,811 · 2,081 |
| `/settings/records` | 3,865 · **6,328** · 2,806 |
| `/settings/staff` | 1,738 · 1,949 · 556 · 496 · 543 · 330 |
| `/pos` | 443 |

- **First byte in ~60–100 ms** every time: the skeleton comes from Vercel's edge
  in Mumbai, so the skeleton itself isn't slow.
- **Scripts:** ~800 KB (unzipped) of JavaScript on every page, in 13–14 files.
  They are cached after the first visit, but a cheap phone still has to run them.
- **Pictures** are small (thumbnails) and are not what makes pages slow.
- The menu's links load other pages in the background (2 requests per visible
  link, ~100 ms each). On a phone that's 4 tab links; on a laptop the side menu
  has more. Not proven to slow anything yet.

### What this says

1. **A warm page takes 0.3–0.6 s on the server.** The health check (one database
   call) takes ~0.13 s, so a page spends ~0.2–0.4 s on its own work: 2–4 rounds of
   database calls plus building the HTML.
2. **The same page sometimes takes 1–6 s** (B3, and the "worst" column in B1).
   This happens most on the first load after a pause, but not only then.
   **What causes it is not known yet.** Cold starts on Vercel, a slow database
   moment, or the server spending time building very large pages (Records
   575 KB, Write-offs 426 KB) all fit. The time is spent on the server: the
   skeleton arrives fast and the content arrives late.
3. **Pages are big.** Records, Write-offs, Stock and Bills send 300–575 KB of
   HTML. Each picture and each row is in there, and so is the data again for React.

### Still unknown, and how to find out

To see where the slow 1–6 s go, the server has to say how long each part took
(cold start, each database call, building the page). That needs timing lines in
the server logs, which means a small code change and a deploy, plus a way to read
Vercel's logs (the Vercel dashboard, or connecting the Vercel plugin).

## C. Timing logs on the live site (from 2026-12-11, commit `93d258f`)

The server wrote one `[perf]` line per database call to Vercel's runtime logs
(`src/lib/supabase/perf.ts`, **removed** after the speed work; it is in git at
commit `93d258f` if it is needed again):

```
[perf] k3f9 /settings/records +412ms db 38ms rpc/stock_sizes · inst x9f2 up 63s
[perf] k3f9 /settings/records proxy 12ms GET
```

`k3f9` is one request. `+412ms` is when the call ended, counted from the proxy
seeing the request. `db 38ms` is the call itself. `inst x9f2 up 63s` is the
server instance and how long it has run (`NEW` marks its first call: a cold
start). Calls through the secret-key client show `----`: they have no request tag.

### C1. Two rounds of the same pages, right after the deploy

| Page | 1st round (13:23:15–31 UTC) | 2nd round (13:23:34–43 UTC) |
|---|---|---|
| `/settings/records` | 2,289 ms | 434 ms |
| `/inventory/products` | 1,051 ms | 528 ms |
| `/sales` | 2,123 ms | 414 ms |
| `/` Dashboard | 2,048 ms | 519 ms |
| `/inventory/stock` | 775 ms | 405 ms |
| `/settings/staff` | 641 ms | 285 ms |

The first visit after a pause (here: a fresh deploy) is **2–5× slower** than the
next one. This points at **cold starts** (Vercel starting a new server instance,
then each page's code loading for the first time). The `[perf]` lines for these
times (`NEW`, small `up`) should confirm it.

## D. What the timing logs show (Vercel runtime logs, 12:51–14:51 UTC, 2026-12-11)

Read with the Vercel CLI (`vercel logs --since 2h --query perf --json`): 1,972
`[perf]` lines, 101 page loads (GET) that called the database.

| Page loads | How many | Average time | Calls per page | Average call | Slowest call per page | Fresh server (`NEW`) |
|---|---|---|---|---|---|---|
| Fast (≤ 0.6 s) | 67 | 0.29 s | 6 | 96 ms | 133 ms | 17 |
| Slow (> 1.5 s) | 18 | 3.95 s | 15 | 838 ms | 2,154 ms | 8 |

### 1. The biggest cause: the database slows down when several heavy pages load at once

The worst loads were all the **Dashboard**, at 14:21 UTC: 5.1 s, 8.4 s and
12.5 s. In those, single database calls took **2–8 seconds** (`stock_sizes`
8.3 s, `sales_summary` 7.9 s, `my_alerts` 7.4 s, `purchase_bills` 8.1 s). The
same calls normally take 50–300 ms (median).

At that moment, each Dashboard visit started **two full Dashboard renders within
25–75 ms of each other** (14:21:38.032 and .057; 14:21:51.042 and .115), each with
about 20 database calls. Most likely one is the real visit and the other is a
menu link loading the page in the background. Not proven yet. So ~40 queries hit
the database together, plus a category save (8.4 s) running at the same time,
and every call got slow. The database is on Supabase's Free plan (smallest
computer).

Slowest calls across all loads (90th percentile): `write_off_list` 5.3 s and
`stock_count_list` 4.5 s (both removed from the Dashboard by fix 4, 14:32 UTC),
`expiry_batches` 2.7 s, `purchase_bills` 2.6 s, `stock_sizes` 2.5 s,
`sales_summary` 2.5 s, `suppliers` 2.2 s, `sales` 2.1 s, `profit_by_product` 2.0 s.

### 2. Cold starts: a fresh server instance adds 1–2 s

8 of the 18 slow loads ran on a server instance that had just started (`NEW`,
up 1–80 s). A fresh instance first downloads the login keys
(`.well-known/jwks.json`, median 266 ms, up to 1 s), and loads the code. These
loads took 1.8–3.5 s for pages that are 0.3 s when warm.

### 3. Smaller things

- **Session refresh** (`token`): 0.6–1.4 s, about once an hour per person
  (when the login token runs out).
- **Even the simplest call takes ~50 ms** (`profiles` median 56 ms,
  `locations` 49 ms), so each round of calls costs at least that.
- **The proxy (login check before each page) is not a problem:** median 2 ms,
  90th percentile 7 ms (669 requests).

### What to work on next (the separate speed-up task)

1. Stop the second Dashboard render per visit (check the menu's background
   loading of `/`), so a visit costs half the database work.
2. Make the Dashboard ask the database fewer, lighter questions: the heaviest
   are `stock_sizes`, `sales_summary`, `expiry_batches`, `profit_by_product` and
   the supplier totals.
3. Decide whether a bigger Supabase database computer (paid plan) is worth it
   once 1 and 2 are done. That's Prem Sir's cost, so it's his decision.
4. Cold starts: keep the login keys from being fetched on every fresh instance
   if possible.

## E. Dashboard speed-up 1 (commit `0127ddc`, 2026-12-11)

Same test before and after: 10 Dashboard loads from the browser pane, 1.5 s
apart; server times from the `[perf]` lines.

| | Database calls | Server time, warm (median) | Server time, warm (range) |
|---|---|---|---|
| Before (14:55 UTC) | 22 | 0.32 s | 0.27–0.34 s |
| After (14:59 UTC) | 18 | 0.24 s | 0.20–0.31 s |

About **25 % less server time and 4 fewer calls** per visit. The numbers on
the Dashboard and the Sales bill list are unchanged (checked on the live site).

**Doubled Dashboard builds (section D) are not a general problem:** over two
hours, normal Chrome built each page once (143 builds, 0 doubled); only Safari
(Mac or iPad) doubled, 3 of 10. Not changed.

**Cold starts are now the biggest single cost.** Right after this deploy, a
fresh server spent ~0.6 s starting and ~1.5 s opening its first connection to
Supabase (`jwks.json` and `locations` both took ~1.5 s); the Dashboard itself
then took 0.2 s. Over the two hours in section D, 25 of 101 page loads ran on
a fresh server.

## F. Cold starts (Vercel logs, 12:10–15:11 UTC, 2026-12-11)

- **Vercel settings (read with `vercel api`):** Fluid compute is **on**, the
  team is on the **Pro** plan. Vercel's docs: Fluid compute pre-warms
  instances for production and caches compiled code (Node 20+). There is no
  "minimum warm instances" setting. The logs show the pre-warming working:
  some instances were up 8–11 minutes before their first request.
- **Away from deploys, cold starts cost nothing measurable.** Of 69 page loads
  more than 5 minutes after a deploy, 18 ran on a server up less than 15 s:
  median **0.32 s** server time, against **0.37 s** on warm servers.
- **The slow cold starts are the minutes after a deploy:** 1.5–2.3 s, mostly a
  fresh server's first connection to Supabase (~1.5 s right after a deploy,
  ~0.3 s typical). Today had about 8 deploys; after handover there will be few.
- **Decision:** no keep-warm ping and no bigger function size; neither has
  anything to fix in normal use.
