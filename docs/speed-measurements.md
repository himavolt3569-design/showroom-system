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

The server now writes one `[perf]` line per database call to Vercel's runtime
logs (see `src/lib/supabase/perf.ts`; **temporary**, remove after the speed work):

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
