# Shops and Showrooms Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Branches page for own showrooms and external shops, where an own showroom can be sent stock and sell it at the counter.

**Architecture:** A new `shops` table holds both kinds. An own showroom also gets a row in `locations`, made and kept the same by `save_shop()` and `set_shop_active()`, so every page that reads places works as it is. An external shop has no place and can't touch stock.

**Tech Stack:** Next.js 16.5, React 19, Tailwind 4, Supabase (Postgres, RLS, Storage), Vitest, PGlite checks, Playwright. No new packages.

**Spec:** [2026-12-12-shops-and-showrooms-design.md](../specs/2026-12-12-shops-and-showrooms-design.md)

## Global Constraints

- Read the matching guide in `node_modules/next/dist/docs/` before writing Next.js code.
- Every word on screen is in both `src/messages/en.json` and `ne.json`, in simple English and Nepali.
- Every date goes through `src/lib/dates.ts`; every dropdown is `src/components/select.tsx`.
- Every Server Action checks the permission itself; the database checks it again.
- External shops never get a `locations` row. Nothing is deleted except a document, and that is a soft delete.
- Work on a local branch, `phase-2-shops`. **Nothing goes to `main` before T31:** a push to `main` goes live, and these pages need a table the real database doesn't have yet.
- Commits, pushes and every migration push (test database too) need the developer's OK. Commit each task after they have clicked through it.
- Tests use the test database only. Test branches are named `E2E …` with a per-run suffix, because names are never freed.

## Review Focus

1. The phone refuses to share its location: the form says so, and the numbers can still be pasted (T28).
2. The map numbers are pasted the wrong way round (`85.3240, 27.7172`): refused, not saved as a place outside Nepal (T28).
3. A device remembers a showroom that has since been switched off: the counter opens on Company (T30).
4. Stock is sent to a showroom at the moment it is switched off: one of the two is refused; no stock is left in a switched-off place (T27).
5. A document photo the browser can't read (some iPhone HEIC files): a clear message, and nothing is saved (T29).

## Files

| File | What it holds |
|---|---|
| `supabase/migrations/<time>_shops.sql` | Tables, rules, functions, bucket, permission changes |
| `supabase/checks/pglite-run.mjs` | SQL checks, added at the end |
| `src/lib/validation/shop.ts` + `.test.ts` | `checkShop`, `parseSpot`, `mapsUrl`, `sortShops`, `checkDocName` |
| `src/lib/shops.ts` | Server loaders and uploads |
| `src/app/(app)/branches/` | `page.tsx`, `shop-list.tsx`, `shop-form.tsx`, `shop-ui.tsx`, `actions.ts`, `new/page.tsx`, `[id]/page.tsx`, `[id]/edit/page.tsx`, `[id]/documents.tsx`, `[id]/switch-shop.tsx` |
| `src/components/more.tsx` | The "More" fold, moved out of `product-form.tsx` |
| `src/lib/counter-place.ts` + `.test.ts` | Which place the counter opens on |
| `e2e/branches.spec.ts`, `e2e/test-rows.ts` | The browser checks and their clean-up |

---

### T26: Drawings

**Files:** none in the repo. The drawings are shown in the chat.

- [x] **Step 1:** Draw these in the PasalPal look (tokens from `docs/DESIGN-SYSTEM.md`, cards and tables as on the Suppliers and Expiry pages), laptop and phone width: the Branches list; the Add branch form with "More" closed and open, for each type; an own showroom's page; an external shop's page; the counter's top row with two places.
- [x] **Step 2:** Show them to the developer and change them until they say yes. **No code before that.**
- [x] **Step 3:** Write what they changed into the spec.

---

### T27: The database

**Files:**
- Create: `supabase/migrations/<time>_shops.sql` (`pnpm supabase migration new shops`)
- Modify: `supabase/checks/pglite-run.mjs`, `src/lib/permission-rules.ts`, `src/lib/permission-rules.test.ts`, `src/app/(app)/settings/records/actions.ts` (`RESTORABLE`), `src/messages/en.json`, `src/messages/ne.json` (`records.tables`, `records.fields`)

**Interfaces, produced:**
- `shops`: `id, kind ('showroom'|'external'), name (1–60), contact_name (≤100), phone, address (≤200), pan_vat, lat, lng, note (≤300), photo_path, is_active (default true), location_id, created_at, created_by, updated_at`. Phone, PAN and photo path use the same checks as `suppliers`. Checks: `(kind = 'showroom') = (location_id is not null)`; an external shop has `contact_name` and `phone`; `lat` between 26 and 31 and `lng` between 80 and 89, both or neither. Unique: `lower(name)`, and `location_id`.
- `shop_documents`: `id, shop_id, name (1–60), path, created_at, created_by, deleted_at, deleted_by`.
- `save_shop(p jsonb) returns uuid`: keys `id?, kind, name, contact_name, phone, address, pan_vat, lat, lng, note`. No `id` = add.
- `set_shop_active(p_id uuid, p_on boolean) returns void`.
- `may_edit_shop(p_shop uuid) returns boolean`: "Add and edit shops", and for a showroom also Super Admin.
- Errors: `not_allowed`, `name_taken`, `bad_shop`, `kind_fixed`, `shop_gone`, `has_stock` (detail = pieces), `write_off_waiting`, `count_open`, `too_many_documents`.
- Private bucket `shop-files`, 1 MB a file, webp / jpeg / png.

- [x] **Step 1: Write the failing SQL checks** at the end of `pglite-run.mjs`:

```js
const saveShop = async (q, who, p) => (await q(who, `select public.save_shop($1::jsonb) as id`, [JSON.stringify(p)]))[0].id;
const trySave = (err, who, p) => err(who, `select public.save_shop($1::jsonb)`, [JSON.stringify(p)]);
const SR = { kind: "showroom", name: "Baneshwor Showroom" };
const EX = { kind: "external", name: "Sharma Kirana", contact_name: "Hari Sharma", phone: "9841000000" };

await check("shops: a showroom gets a place, an external shop doesn't", async ({ q }) => {
  const before = (await q(null, `select count(*)::int as n from public.locations`))[0].n;
  const ex = await saveShop(q, "manager", EX);
  ok("external: no place", (await q(null, `select location_id from public.shops where id = $1`, [ex]))[0].location_id === null
    && (await q(null, `select count(*)::int as n from public.locations`))[0].n === before);
  const sr = await saveShop(q, "admin", SR);
  const place = (await q(null, `select l.* from public.locations l join public.shops s on s.location_id = l.id where s.id = $1`, [sr]))[0];
  ok("showroom: a place that sells", place.kind === "showroom" && place.name === SR.name && place.selling_on && !place.is_default);
  await saveShop(q, "admin", { ...SR, id: sr, name: "Koteshwor Showroom" });
  ok("renamed in both", (await q(null, `select name from public.locations where id = $1`, [place.id]))[0].name === "Koteshwor Showroom");
});
```

  And, in the same style, one `check` for each of these:
  - **Who:** `store` can't save or read any shop; `manager` can't add or edit a showroom (`not_allowed`) but can an external shop; `manager` can't switch either kind (`not_allowed`); `admin` can do all of it; a person with the Agent role gets `false` from `has_permission('shops.manage')`.
  - **Bad values:** an external shop with no phone or no owner, PAN `12345`, and `lat 85.3240, lng 27.7172` give `bad_shop`; "company" in any case and "SHARMA kirana" twice give `name_taken`, also when the first one is switched off; changing `kind` gives `kind_fixed`.
  - **Switching off a showroom:** with 5 pieces → `has_stock`, detail `5`; with a waiting write-off → `write_off_waiting`; with an open or waiting count → `count_open`; empty → its place has `deleted_at`, and `transfer_stock()` to it gives `location_deleted`. On again → the place is live, with the same id.
  - **Old bills:** sell at the showroom, send the rest back, switch it off, `cancel_sale()` → the pieces are in the default place and the sale still names the showroom.
  - **Documents:** an 11th live one gives `too_many_documents`; a removed one is in `deleted_items`; `store` reads none; `manager` can't add one to a showroom.
  - **Log:** `audit_log` has the insert and the switch-off with the person who did it.
- [x] **Step 2:** Run them (the commands are at the top of the file). Expected: the 769 old checks pass and the new ones fail with `function public.save_shop(jsonb) does not exist`.
- [x] **Step 3: Write the migration.** Follow the T9 pattern ("Rules for new tables" in [HANDOFF.md](../../HANDOFF.md) section 6).
  - `shops` has no insert grant and only `photo_path` as an update grant (policy `may_edit_shop(id)`). `shop_documents` has insert (`shop_id, name, path`) and update (`deleted_at`), policy `may_edit_shop(shop_id)`; a `before insert or update of deleted_at` trigger counts the live ones.
  - `name_taken` also looks at live `locations` names, so "Company" is refused.
  - `set_shop_active(…, false)` starts with `lock table public.stock_counts, public.write_offs, public.stock_movements in share row exclusive mode`, then checks, then sets the place's `deleted_at`. That is what makes Review Focus 4 safe: `stock_movement_check()` then sees the place as gone.
  - `update public.permissions set phase = 1 where key = 'shops.manage'`, and `allowed = false` for the Agent role on that key.
  - `create or replace view public.deleted_items` = the latest one (`20261209082021_purchases.sql`) plus `shop_documents`, label `shop name › document name`.
- [x] **Step 4:** Run the SQL checks. Expected: `0 failed`.
- [x] **Step 5:** In `permission-rules.ts` set `shops.manage` to `phase: 1`, change the test on line 78 to expect `1`, add `shop_documents` to `RESTORABLE` and `too_many_documents` to its refusals, and add the two tables and their columns to `records.tables` and `records.fields`. Run `pnpm test && pnpm lint`. Expected: all pass.
- [x] **Step 6:** Show the developer `pnpm supabase db push --dry-run` for the **test** database. With their OK, push it there. The real one waits for T31.
- [x] **Step 7:** Commit: `feat: shops and showrooms in the database (T27)`.

---

### T28: The Branches list and the form

**Files:**
- Create: `src/lib/validation/shop.ts`, `src/lib/validation/shop.test.ts`, `src/lib/shops.ts`, `src/components/more.tsx`, `src/app/(app)/branches/{page,shop-list,shop-form,shop-ui}.tsx`, `src/app/(app)/branches/actions.ts`, `src/app/(app)/branches/new/page.tsx`, `src/app/(app)/branches/[id]/edit/page.tsx`, `e2e/branches.spec.ts`
- Modify: `src/app/(app)/inventory/products/product-form.tsx` (use the shared `More`), `src/components/shell/nav.ts` (`branches`: `phase: 1`, `permissions: ["shops.manage"]`) and `nav.test.ts`, `e2e/test-rows.ts`, both message files (`branches`)

**Interfaces, produced:**

```ts
// validation/shop.ts (no server code: the form uses it too)
export type ShopKind = "showroom" | "external";
export type ShopForm = { kind: string; name: string; contactName: string; phone: string; address: string; panVat: string; spot: string; note: string };
export type ShopProblem = "badKind" | "badName" | "badContact" | "needContact" | "badPhone" | "needPhone" | "badAddress" | "badPanVat" | "badSpot" | "badNote";
export type ShopPayload = { kind: ShopKind; name: string; contact_name: string | null; phone: string | null; address: string | null; pan_vat: string | null; lat: number | null; lng: number | null; note: string | null };
export function checkShop(form: ShopForm): { ok: true; payload: ShopPayload } | { ok: false; problems: ShopProblem[] };
export function parseSpot(text: string): { lat: number; lng: number } | null;
export function mapsUrl(spot: { lat: number; lng: number }): string;
export function sortShops<T extends { name: string; active: boolean }>(shops: T[]): T[]; // on first, then A to Z

// shops.ts (server only)
export type Shop = { id: string; kind: ShopKind; name: string; contactName: string | null; phone: string | null; address: string | null; panVat: string | null; spot: { lat: number; lng: number } | null; note: string | null; photoUrl: string | null; active: boolean; locationId: string | null };
export async function canSeeShops(): Promise<boolean>;
export async function loadShops(): Promise<Shop[]>;
export async function loadShop(id: string): Promise<Shop | null>;
export async function uploadShopFile(shopId: string, file: File): Promise<string>;
```

- [x] **Step 1: Write the failing unit tests:**

```ts
const shop = (over = {}) => ({ kind: "external", name: "Sharma Kirana", contactName: "Hari Sharma", phone: "9841000000", address: "", panVat: "", spot: "", note: "", ...over });

it("an external shop needs its owner and phone, a showroom only its name", () => {
  expect(checkShop(shop({ contactName: "", phone: "" }))).toEqual({ ok: false, problems: ["needContact", "needPhone"] });
  expect(checkShop(shop({ kind: "showroom", contactName: "", phone: "" })).ok).toBe(true);
});
it("takes the numbers as Google Maps copies them, and only inside Nepal", () => {
  expect(parseSpot(" 27.7172, 85.3240 ")).toEqual({ lat: 27.7172, lng: 85.324 });
  expect(parseSpot("85.3240, 27.7172")).toBeNull(); // the wrong way round
  expect(parseSpot("Baneshwor")).toBeNull();
});
it("branches that are off come last", () => {
  const list = [{ name: "B", active: false }, { name: "C", active: true }, { name: "A", active: true }];
  expect(sortShops(list).map((s) => s.name)).toEqual(["A", "C", "B"]);
});
```

- [x] **Step 2:** Run `pnpm test shop`. Expected: FAIL, the module doesn't exist.
- [x] **Step 3:** Write `validation/shop.ts`. Run `pnpm test shop`. Expected: PASS.
- [x] **Step 4:** Write `shops.ts`, copying the supplier loaders in `src/lib/purchases.ts` (signed links for 1 hour, a new file name for each upload).
- [x] **Step 5:** Write the list: header with **Add branch**, three number cards that filter (`?show=showroom|external`), and a search box over name, owner and phone. Someone without "Add and edit shops" sees the "no access" card.
- [x] **Step 6:** Write the form and `saveShop(previous, formData)`. Type, name, owner/manager, phone and address are in front; photo, PAN/VAT, map location and note are under **More**, which opens by itself when a folded box has a mistake. Only Super Admin is offered "Own showroom", and the type is fixed text when editing. **Use my location** fills the same box the numbers are pasted into; refused or failed, it shows `branches.noLocation`: "We couldn't get your location. You can paste the numbers from Google Maps." The photo is uploaded after `save_shop()` returns the id, then `photo_path` is updated (as `savePhoto()` does for suppliers). After saving a new branch, open `/branches/<id>`.
- [x] **Step 7:** Add `clearTestShops(db)` to `clearTestRows()`, after the stock is emptied: for shops named `E2E %`, set `is_active = false`, and `deleted_at` on their places.
- [x] **Step 8: Write the e2e** in `e2e/branches.spec.ts` (laptop):
  - `Prem Sir adds an external shop`: without a phone the alert names the phone; with one it saves, shows in the list under "External shops 1 or more", and `locations` has no new row.
  - `the phone's location`: permission granted at 27.7172, 85.3240 fills the box; permission refused shows `noLocation` and keeps what was typed.
  - `a manager can't add an own showroom`: the type box doesn't offer it. `a storekeeper` has no Branches line, and the page says no access.
- [x] **Step 9:** Run `pnpm lint && pnpm test && pnpm test:e2e branches.spec products.spec --project=laptop`. Expected: all pass (`products.spec` covers the moved `More`).
- [x] **Step 10:** Show screenshots (laptop, phone, Nepali). After the developer's OK, commit: `feat: Branches page and form (T28)`.

---

### T29: One branch's page

**Files:**
- Create: `src/app/(app)/branches/[id]/page.tsx`, `[id]/documents.tsx`, `[id]/switch-shop.tsx`
- Modify: `src/lib/shops.ts`, `src/lib/validation/shop.ts`, `src/app/(app)/branches/actions.ts`, `src/components/photo-picker.tsx`, `e2e/branches.spec.ts`, both message files

**Interfaces:**
- Consumes: `loadShop`, `uploadShopFile`, `set_shop_active`, `shop_documents`; `loadStockSizes(placeId)`, `loadTransfers()`, `canSeeStock()` (already in the app).
- Produces: `shrinkPhoto(file: File, maxWidth = 800): Promise<File>`; `checkDocName(text: string): string | null` (tidied, 1–60 characters); `loadShopDocuments(shopId: string): Promise<{ id: string; name: string; url: string }[]>`; actions `addShopDocument(shopId, formData)`, `removeShopDocument(id)`, `switchShop(id, on)`, each returning `{ ok: true } | { ok: false; reason: ShopFail; detail?: string }`.

- [x] **Step 1:** Write the failing unit test: `checkDocName("  PAN   card ")` is `"PAN card"`; `""` and 61 letters give `null`. Run `pnpm test shop` (FAIL), write it, run again (PASS).
- [x] **Step 2:** Write the page: details, **Open in Google Maps** (`mapsUrl`, a new tab), Edit, and an "Off" badge. An external shop says "Bills and credit come next." An own showroom shows items, pieces, low and out, its last 5 slips (`loadTransfers()` kept to this place), and **Send stock** (`/inventory/transfers/new?to=<place>`) and **Open counter** (`/pos?place=<place>`), each only for people allowed to use it.
- [x] **Step 3:** Write the documents card. It is on this page, not in the Add form, because a paper needs a saved branch to belong to. One photo at a time with a name, made smaller to 1600px; a picture the browser can't read shows `branches.fails.badPhoto` and sends nothing. Remove asks first.
- [x] **Step 4:** Write Switch off / on (Super Admin) with `ConfirmDialog` from `catalog-ui.tsx`. Each refusal says why and links to the fix: `has_stock` → Stock at that place, `write_off_waiting` → Write-offs, `count_open` → Stock count.
- [x] **Step 5: Add the e2e:**
  - `a paper is added and removed`: it shows with its name; after Remove it is in Settings → Records → Deleted items, and Restore brings it back.
  - `a file that isn't a picture`: the message shows and no row is added.
  - `an external shop is switched off and on`: last in the list with "Off", then back.
- [x] **Step 6:** Run `pnpm lint && pnpm test && pnpm test:e2e branches.spec records.spec --project=laptop`. Expected: all pass.
- [x] **Step 7:** Screenshots, the developer's OK, commit: `feat: a page for each branch (T29)`.

---

### T30: Sending stock, and a counter with two places

**Files:**
- Create: `src/lib/counter-place.ts`, `src/lib/counter-place.test.ts`
- Modify: `src/app/(app)/pos/page.tsx`, `src/app/(app)/pos/counter.tsx`, `src/app/(app)/inventory/transfers/new/page.tsx`, `src/components/shell/nav.ts` and `nav.test.ts`, `src/components/shell/app-shell.tsx`, `src/app/(app)/page.tsx` and `dashboard-ui.tsx` (remove `morePlaces`), `e2e/transfers.spec.ts`, `e2e/branches.spec.ts`, both message files

**Interfaces, produced:**
- `COUNTER_COOKIE = "counter_place"` and `counterPlace<T extends { id: string }>(places: T[], asked: string | undefined, remembered: string | undefined): T` (asked, else remembered, else the first).
- `NavLink.permissions` also takes `"places.many"`, which `menuPermissions()` adds when there are two or more places and the person has "See stock" or "Move stock".

- [x] **Step 1: Write the failing unit test:**

```ts
const places = [{ id: "company" }, { id: "showroom" }];
it("opens on the place asked for, then the device's last one, then Company", () => {
  expect(counterPlace(places, "showroom", "company").id).toBe("showroom");
  expect(counterPlace(places, undefined, "showroom").id).toBe("showroom");
  expect(counterPlace(places, undefined, undefined).id).toBe("company");
});
it("a remembered place that was switched off falls back to Company", () => {
  expect(counterPlace(places, undefined, "gone").id).toBe("company");
});
```

- [x] **Step 2:** Run `pnpm test counter-place` (FAIL), write it, run again (PASS).
- [x] **Step 3:** Use it in `/pos`. The counter writes the cookie (one year, `path=/pos`) **only for a place in the address**, so one somebody picked (changed while building: a showroom that stops selling for a day would otherwise leave its laptop on Company). **Every picker link must carry `?place=`, Company's too:** today Company's link is plain `/pos`, which would open the remembered showroom instead. With two or more places, the top row is as in the drawings: the place's name, large, is the picker and replaces the title.
- [x] **Step 4:** `transfers/new` reads `?to=<place id>` (done in T29). Add the `transfers` line to Inventory in `nav.ts` with `permissions: ["places.many"]`, and read the places beside `purchasesOn()` in `menuPermissions()`.
- [x] **Step 5:** Un-pause `e2e/transfers.spec.ts`: make its own `E2E Showroom <run>` with `save_shop()` logged in as the test admin, replace "Main warehouse" with "Company" and "Showroom" with its name, and switch it off at the end. Every spec that makes a showroom must do that, because the other specs expect one place.
- [x] **Step 6: Add the spec's Success story** to `branches.spec.ts`: add a showroom; **Send stock** opens the slip with Company → it filled in; send 20 of the test product; **Open counter**; sell 1 there. Company has 20 fewer, the showroom 19, and the total is 1 lower. Open `/pos` again with no address: still the showroom. Pick Company: it opens Company. Switch off is refused with "19"; send back 19; switch off works; `/pos` opens Company.
- [x] **Step 7:** Run `pnpm lint && pnpm test && pnpm test:e2e branches.spec transfers.spec counter.spec stock.spec dashboard.spec`. Expected: all pass, laptop and phone.
- [x] **Step 8:** Screenshots, the developer's OK, commit: `feat: send stock to a showroom and sell there (T30)`.

---

### T31: Check everything and go live

**Files:** Modify `docs/guide-for-prem-sir.md`, `docs/guide-for-prem-sir-ne.md`, `docs/HANDOFF.md`, `tasks/todo-phase-2.md`

- [x] **Step 1:** With two places on the test database, click through Counter, Stock, Dashboard, Sales, Write-offs and Counts, in English and Nepali, laptop and phone (360px). Look for a wrong total, a missing place name and sideways scrolling.
- [x] **Step 2:** Run everything: `pnpm lint && pnpm test && pnpm build`, the SQL checks, and the whole `pnpm test:e2e`. Expected: no failures.
- [x] **Step 3:** Add a short "Branches" part to both guides, with the exact words on screen. The developer reads the Nepali.
- [x] **Step 4:** Go live, each step with the developer's OK: back up the real database; show the migration's dry run; push the migration; merge `phase-2-shops` into `main` and push. Afterwards check `/api/health`. The developer opens Branches on the live site.
- [ ] **Step 5:** Update the handoff's six sections, then start part 2 (selling to external shops).
