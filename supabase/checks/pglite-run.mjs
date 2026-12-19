// PGlite checks for the SQL rules (rebuilt in T15: 110 checks; T16 adds 26; T17, T23a, T23b, T23c, T24, T25, T14, T18, T19, T20, T21, T27, T32, T33, T38, T41, T45, T50 and T56 add their own). Docker is not
// running here, so migrations are tested on PGlite instead of `supabase start`.
//   cd <scratch folder> && npm i @electric-sql/pglite@0.3
//   cp <repo>/supabase/checks/pglite-run.mjs . && node pglite-run.mjs <repo>/supabase/migrations
// It stubs the auth and storage schemas, runs every migration in order, then
// runs each check in a transaction that is rolled back. Add checks per task.

import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[2];
const db = new PGlite();

await db.exec(`
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create schema storage;
  create schema extensions;
  create table auth.users (id uuid primary key, email text, raw_app_meta_data jsonb default '{}', raw_user_meta_data jsonb default '{}');
  create table auth.sessions (id uuid primary key default gen_random_uuid(), user_id uuid);
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
  create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt() ->> 'sub', '')::uuid $$;
  grant usage on schema auth, storage, extensions, public to anon, authenticated, service_role;
  grant execute on all functions in schema auth to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
`);

for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
  try {
    await db.exec(readFileSync(join(dir, file), "utf8"));
  } catch (e) {
    console.error(`MIGRATION FAILED: ${file}: ${e.message}`);
    process.exit(1);
  }
}
console.log("migrations ok");

// People.
const U = {
  admin: "00000000-0000-4000-8000-000000000001",
  manager: "00000000-0000-4000-8000-000000000002",
  store: "00000000-0000-4000-8000-000000000003",
  accountant: "00000000-0000-4000-8000-000000000004",
};
for (const [name, id] of Object.entries(U)) {
  await db.query(`insert into auth.users (id, email) values ($1, $2)`, [id, `${name}@t.test`]);
}

// Since 20261212100000 there is one place, "Company". The checks below also cover
// several places (transfers, sales per place: Phase 2), so they run with the
// Showroom back; "one company stock" at the end runs that migration again.
await db.exec(`
  update public.locations set name = 'Main warehouse', selling_on = false where is_default;
  update public.locations set deleted_at = null where kind = 'showroom';
`);

const role = async (name) => (await db.query(`select id from public.roles where name = $1`, [name])).rows[0].id;
await db.query(`insert into public.profiles (id, full_name, email, role) values ($1, 'Admin', 'admin@t.test', 'super_admin')`, [U.admin]);
await db.query(`insert into public.profiles (id, full_name, email, role_id) values ($1, 'Manager', 'manager@t.test', $2)`, [U.manager, await role("Manager")]);
await db.query(`insert into public.profiles (id, full_name, email, role_id) values ($1, 'Store', 'store@t.test', $2)`, [U.store, await role("Storekeeper")]);
await db.query(`insert into public.profiles (id, full_name, email, role_id) values ($1, 'Accountant', 'accountant@t.test', $2)`, [U.accountant, await role("Accountant")]);

// Products: one size with no batches (S1), one with a dated batch (S2).
const one = async (sql, params = []) => (await db.query(sql, params)).rows[0];
const cat = (await one(`insert into public.categories (name) values ('Cleaners') returning id`)).id;
const prod = (await one(`insert into public.products (name, category_id) values ('Harpic', $1) returning id`, [cat])).id;
const S1 = (await one(`insert into public.product_variants (product_id, size, unit) values ($1, '500ml', 'bottle') returning id`, [prod])).id;
const S2 = (await one(`insert into public.product_variants (product_id, size, unit) values ($1, '1L', 'bottle') returning id`, [prod])).id;
const B2 = (await one(`insert into public.product_batches (variant_id, batch_no, expires_on) values ($1, 'L1', '2027-06-30') returning id`, [S2])).id;

// ---------------------------------------------------------------- check tools
let passed = 0;
let failed = 0;
function ok(name, cond, extra = "") {
  if (cond) passed++;
  else {
    failed++;
    console.log(`FAIL: ${name} ${extra}`);
  }
}

/** One check: a transaction, rolled back at the end. */
async function check(name, fn) {
  await db.exec("begin");
  try {
    await fn(makeQ());
  } catch (e) {
    failed++;
    console.log(`FAIL (threw): ${name}: ${e.message}`);
  } finally {
    await db.exec("rollback");
  }
}

function makeQ() {
  let n = 0;
  const as = async (who) => {
    await db.exec("reset role");
    // who: a person in U, "anon" (not logged in: the public), or null (the owner, no rules).
    const person = who && who !== "anon";
    await db.query(`select set_config('request.jwt.claims', $1, true)`, [person ? JSON.stringify({ sub: U[who], role: "authenticated" }) : ""]);
    if (person) await db.exec("set local role authenticated");
    else if (who === "anon") await db.exec("set local role anon");
  };
  const q = async (who, sql, params = []) => {
    await as(who);
    const r = await db.query(sql, params);
    await as(null);
    return r.rows;
  };
  /** Runs sql and returns the error message, or null if it worked. */
  const err = async (who, sql, params = []) => {
    const sp = `sp${n++}`;
    await db.exec(`savepoint ${sp}`);
    try {
      await as(who);
      await db.query(sql, params);
      await as(null);
      await db.exec(`release savepoint ${sp}`);
      return null;
    } catch (e) {
      await db.exec(`rollback to savepoint ${sp}`);
      await as(null);
      return `${e.code ?? ""} ${e.message}`;
    }
  };
  return { q, err, as };
}

const switchOn = (q) => q("admin", `update public.company_settings set suppliers_on = true where id returning suppliers_on`);
const addSupplier = async (q, who = "manager", name = "Reckitt Nepal") =>
  (await q(who, `insert into public.suppliers (name) values ($1) returning id`, [name]))[0].id;
const bill = (supplier, over = {}) =>
  JSON.stringify({
    supplier_id: supplier, bill_no: "INV-101", bill_date: "2026-12-08", discount_paisa: 5500, with_vat: true,
    items: [
      { variant_id: S1, qty: 24, unit_cost_paisa: 5000 },
      { variant_id: S2, new_batch: { batch_no: "L2", expires_on: "2027-12-31" }, qty: 10, unit_cost_paisa: 12550 },
    ],
    ...over,
  });
const save = async (q, who, json) => (await q(who, `select public.save_purchase_bill($1::jsonb) as r`, [json]))[0].r;
const onHand = async (q, variant) =>
  Number((await q(null, `select coalesce(sum(qty), 0) as s from public.stock_movements where variant_id = $1`, [variant]))[0].s);

// ---------------------------------------------------------------- checks

await check("switch is off by default; nothing works", async ({ q, err }) => {
  ok("off by default", (await q("manager", `select suppliers_on from public.company_settings`))[0]?.suppliers_on === false);
  ok("everyone reads it (store)", (await q("store", `select suppliers_on from public.company_settings`)).length === 1);
  ok("purchases_on false", (await q("admin", `select public.purchases_on() as v`))[0].v === false);
  ok("may_purchase false even for Super Admin", (await q("admin", `select public.may_purchase() as v`))[0].v === false);
  const e1 = await err("admin", `insert into public.suppliers (name) values ('X')`);
  ok("off: Super Admin can't add a supplier", /row-level security/.test(e1 ?? ""), e1);
  const s = (await q(null, `insert into public.suppliers (name) values ('Old') returning id`))[0].id;
  ok("off: Super Admin reads no suppliers", (await q("admin", `select * from public.suppliers`)).length === 0);
  const e2 = await err("admin", `select public.save_purchase_bill($1::jsonb)`, [bill(s)]);
  ok("off: no bills", /purchases_off/.test(e2 ?? ""), e2);
  const e3 = await err("manager", `select public.save_supplier_payment($1::jsonb)`, [JSON.stringify({ supplier_id: s, paid_on: "2026-12-08", amount_paisa: 100, method: "cash" })]);
  ok("off: no payments", /purchases_off/.test(e3 ?? ""), e3);
  ok("off: purchase_sizes empty", (await q("admin", `select * from public.purchase_sizes()`)).length === 0);
});

await check("only Super Admin switches it, and it is logged", async ({ q }) => {
  const r = await q("manager", `update public.company_settings set suppliers_on = true where id returning id`);
  ok("manager can't switch", r.length === 0);
  ok("still off", (await q(null, `select suppliers_on from public.company_settings`))[0].suppliers_on === false);
  ok("admin switches on", (await switchOn(q))[0]?.suppliers_on === true);
  const log = await q(null, `select actor_id, new_values from public.audit_log where table_name = 'company_settings' and action = 'update'`);
  ok("logged with actor", log.length === 1 && log[0].actor_id === U.admin && log[0].new_values.suppliers_on === true, JSON.stringify(log));
});

await check("suppliers: who may add and read; tidy; unique; checks", async ({ q, err }) => {
  await switchOn(q);
  const id = (await q("manager", `insert into public.suppliers (name, phone, address, pan_vat, contact_name) values ('  Reckitt   Nepal ', ' 9801234567 ', ' Balaju ', '301234567', ' Ram ') returning *`))[0];
  ok("tidied", id.name === "Reckitt Nepal" && id.phone === "9801234567" && id.address === "Balaju" && id.contact_name === "Ram", JSON.stringify(id));
  ok("created_by", id.created_by === U.manager);
  ok("accountant reads", (await q("accountant", `select * from public.suppliers`)).length === 1);
  ok("storekeeper reads none", (await q("store", `select * from public.suppliers`)).length === 0);
  const e1 = await err("store", `insert into public.suppliers (name) values ('Y')`);
  ok("storekeeper can't add", /row-level security/.test(e1 ?? ""), e1);
  const e2 = await err("accountant", `insert into public.suppliers (name) values ('reckitt nepal')`);
  ok("name unique, any case", /^23505/.test(e2 ?? ""), e2);
  const e3 = await err("manager", `insert into public.suppliers (name, pan_vat) values ('Z', '12345')`);
  ok("PAN must be 9 digits", /^23514/.test(e3 ?? ""), e3);
  const e4 = await err("manager", `insert into public.suppliers (name, photo_path) values ('Z', '../x.png')`);
  ok("photo path shape", /^23514/.test(e4 ?? ""), e4);
  ok("good photo path", (await err("manager", `insert into public.suppliers (name, photo_path) values ('Z2', $1)`, [`${U.admin}/1733700000000.webp`])) === null);
  const e5 = await err("manager", `insert into public.suppliers (name, created_by) values ('Q', $1)`, [U.admin]);
  ok("no created_by from people", /permission denied/.test(e5 ?? ""), e5);
  ok("logged", (await q(null, `select 1 from public.audit_log where table_name = 'suppliers' and action = 'insert' and actor_id = $1`, [U.manager])).length >= 1);
});

await check("a bill saves totals, items and stock lines", async ({ q, err }) => {
  await switchOn(q);
  const s = await addSupplier(q);
  const r = await save(q, "manager", bill(s));
  ok("code", /^PB\d{4}$/.test(r.code), r.code);
  const b = (await q("manager", `select * from public.purchase_bills where id = $1`, [r.id]))[0];
  ok("totals", Number(b.subtotal_paisa) === 245500 && Number(b.discount_paisa) === 5500 && Number(b.vat_paisa) === 31200 && Number(b.total_paisa) === 271200, JSON.stringify(b));
  ok("by manager, at main warehouse", b.created_by === U.manager && b.location_id === (await q(null, `select public.default_location() as l`))[0].l);
  const items = await q("manager", `select * from public.purchase_bill_items where bill_id = $1 order by sort`, [r.id]);
  ok("2 items", items.length === 2 && Number(items[0].line_paisa) === 120000 && Number(items[1].line_paisa) === 125500);
  ok("new batch made", items[1].batch_id && (await q(null, `select batch_no from public.product_batches where id = $1`, [items[1].batch_id]))[0].batch_no === "L2");
  const lines = await q(null, `select * from public.stock_movements where purchase_item_id = any($1::uuid[]) order by qty desc`, [items.map((i) => i.id)]);
  ok("2 purchase lines", lines.length === 2 && lines.every((l) => l.kind === "purchase" && l.created_by === U.manager && l.reason === null));
  ok("on hand S1 24", (await onHand(q, S1)) === 24);
  ok("on hand S2 10", (await onHand(q, S2)) === 10);
  const list = await q("store", `select kind, qty, bill_code from public.stock_movement_list(10)`);
  ok("stock list shows the bill", list.length === 2 && list.every((l) => l.bill_code === r.code), JSON.stringify(list));
  const named = await q("accountant", `select * from public.purchase_bill_lines($1)`, [r.id]);
  ok("bill lines with names", named.length === 2 && named[0].product_name === "Harpic" && named[1].batch_no === "L2");
  ok("store: no bill lines", (await q("store", `select * from public.purchase_bill_lines($1)`, [r.id])).length === 0);
  ok("store: no bills", (await q("store", `select * from public.purchase_bills`)).length === 0);
  ok("no cost copied to product_costs", (await q(null, `select * from public.product_costs`)).length === 0);
  ok("bill logged", (await q(null, `select 1 from public.audit_log where table_name = 'purchase_bills' and actor_id = $1`, [U.manager])).length === 1);
  const bal = (await q("manager", `select * from public.supplier_balances where supplier_id = $1`, [s]))[0];
  ok("balance = total", Number(bal.balance_paisa) === 271200 && Number(bal.billed_paisa) === 271200 && Number(bal.paid_paisa) === 0);
  const e = await err("manager", `select public.save_purchase_bill($1::jsonb)`, [bill(s, { bill_no: " inv-101 " })]);
  ok("same bill number for the same supplier refused", /^23505.*purchase_bills_no_key/.test(e ?? ""), e);
  const s2 = await addSupplier(q, "manager", "Other");
  ok("same number for another supplier ok", (await err("manager", `select public.save_purchase_bill($1::jsonb)`, [bill(s2, { items: [{ variant_id: S1, qty: 1, unit_cost_paisa: 1 }] , discount_paisa: 0 })])) === null);
});

await check("bill rules", async ({ q, err }) => {
  await switchOn(q);
  const s = await addSupplier(q);
  const one = (over) => bill(s, { discount_paisa: 0, items: [{ variant_id: S1, qty: 1, unit_cost_paisa: 100 }], ...over });
  const cases = [
    ["dated size needs a batch", one({ items: [{ variant_id: S2, qty: 1, unit_cost_paisa: 100 }] }), /batch_needed/],
    ["existing batch ok", one({ items: [{ variant_id: S2, batch_id: B2, qty: 1, unit_cost_paisa: 100 }] }), null],
    ["batch of another size", one({ items: [{ variant_id: S1, batch_id: B2, qty: 1, unit_cost_paisa: 100 }] }), /batch_mismatch/],
    ["future date", one({ bill_date: "2099-01-01" }), /bad_date/],
    ["no date", one({ bill_date: null }), /bad_date/],
    ["discount above items", one({ discount_paisa: 101 }), /bad_discount/],
    ["discount = items ok", one({ discount_paisa: 100, bill_no: "D1" }), null],
    ["minus discount", one({ discount_paisa: -1 }), /bad_discount/],
    ["no items", one({ items: [] }), /no_items/],
    ["qty 0", one({ items: [{ variant_id: S1, qty: 0, unit_cost_paisa: 100 }] }), /bad_qty/],
    ["qty 1.5", one({ items: [{ variant_id: S1, qty: 1.5, unit_cost_paisa: 100 }] }), /bad_qty/],
    ["qty as text", one({ items: [{ variant_id: S1, qty: "1", unit_cost_paisa: 100 }] }), /bad_qty/],
    ["cost 0", one({ items: [{ variant_id: S1, qty: 1, unit_cost_paisa: 0 }] }), /bad_cost/],
    ["empty bill no", one({ bill_no: "  " }), /^23514/],
    ["no supplier", one({ supplier_id: null }), /supplier_deleted/],
    ["101 items", one({ items: Array.from({ length: 101 }, () => ({ variant_id: S1, qty: 1, unit_cost_paisa: 1 })) }), /too_many_items/],
  ];
  let k = 0;
  for (const [name, json0, want] of cases) {
    const parsed = JSON.parse(json0);
    const json = JSON.stringify({ ...parsed, bill_no: parsed.bill_no === "  " ? "  " : `C${k++}` });
    const e = await err("manager", `select public.save_purchase_bill($1::jsonb)`, [json]);
    ok(name, want === null ? e === null : want.test(e ?? ""), e);
  }
  const e1 = await err("store", `select public.save_purchase_bill($1::jsonb)`, [one({})]);
  ok("storekeeper not allowed", /^42501.*not_allowed/.test(e1 ?? ""), e1);
  ok("accountant allowed", (await err("accountant", `select public.save_purchase_bill($1::jsonb)`, [one({ bill_no: "A1" })])) === null);
  // VAT rounding: 50 paisa → 6.5 → 7.
  const r = await save(q, "manager", one({ bill_no: "V1", with_vat: true, items: [{ variant_id: S1, qty: 1, unit_cost_paisa: 50 }] }));
  ok("vat rounds half up", Number((await q("manager", `select vat_paisa from public.purchase_bills where id = $1`, [r.id]))[0].vat_paisa) === 7);
  // A deleted supplier, size or product.
  const gone = await addSupplier(q, "manager", "Gone");
  await q(null, `update public.suppliers set deleted_at = now() where id = $1`, [gone]);
  const e2 = await err("manager", `select public.save_purchase_bill($1::jsonb)`, [one({ bill_no: "Z9", supplier_id: gone })]);
  ok("deleted supplier refused", /supplier_deleted/.test(e2 ?? ""), e2);
  const e3 = await err("manager", `select public.save_supplier_payment($1::jsonb)`, [JSON.stringify({ supplier_id: gone, paid_on: "2026-12-08", amount_paisa: 1, method: "cash" })]);
  ok("no payment to a deleted supplier", /supplier_deleted/.test(e3 ?? ""), e3);
});

await check("deleted size refused; person switch off refused", async ({ q, err }) => {
  await switchOn(q);
  const s = await addSupplier(q);
  const S3 = (await q(null, `insert into public.product_variants (product_id, size, unit) values ($1, '2L', 'bottle') returning id`, [prod]))[0].id;
  await q(null, `update public.product_variants set deleted_at = now() where id = $1`, [S3]);
  const e = await err("manager", `select public.save_purchase_bill($1::jsonb)`, [bill(s, { discount_paisa: 0, items: [{ variant_id: S3, qty: 1, unit_cost_paisa: 1 }] })]);
  ok("deleted size", /size_deleted/.test(e ?? ""), e);
  await q(null, `insert into public.person_permissions (profile_id, permission_key, allowed) values ($1, 'purchase.manage', false)`, [U.manager]);
  const e2 = await err("manager", `select public.save_purchase_bill($1::jsonb)`, [bill(s)]);
  ok("person switch off", /not_allowed/.test(e2 ?? ""), e2);
  ok("person switch off: reads none", (await q("manager", `select * from public.suppliers`)).length === 0);
});

await check("people can't write bills, items or purchase lines directly", async ({ q, err }) => {
  await switchOn(q);
  const s = await addSupplier(q);
  const loc = (await q(null, `select public.default_location() as l`))[0].l;
  const e1 = await err("admin", `insert into public.purchase_bills (supplier_id, bill_no, bill_date, location_id, subtotal_paisa, total_paisa) values ($1, 'X', '2026-12-01', $2, 1, 1)`, [s, loc]);
  ok("no insert on bills", /permission denied/.test(e1 ?? ""), e1);
  const e2 = await err("manager", `insert into public.stock_movements (location_id, variant_id, qty, kind) values ($1, $2, 5, 'purchase')`, [loc, S1]);
  ok("no purchase lines from people", /row-level security|permission denied/.test(e2 ?? ""), e2);
  const e3 = await err("manager", `insert into public.supplier_payments (supplier_id, paid_on, amount_paisa, method) values ($1, '2026-12-01', 1, 'cash')`, [s]);
  ok("no insert on payments", /permission denied/.test(e3 ?? ""), e3);
  const r = await save(q, "manager", bill(s));
  const e4 = await err("admin", `update public.purchase_bills set note = 'x' where id = $1`, [r.id]);
  ok("no update on bills for people", /permission denied/.test(e4 ?? ""), e4);
  const e5 = await err(null, `update public.purchase_bills set total_paisa = total_paisa where id = $1`, [r.id]);
  ok("owner can't change a bill", /purchase_is_final/.test(e5 ?? ""), e5);
  const e6 = await err(null, `delete from public.purchase_bill_items where bill_id = $1`, [r.id]);
  ok("owner can't delete items", /purchase_is_final/.test(e6 ?? ""), e6);
  const e7 = await err(null, `update public.purchase_bill_items set qty = 1 where bill_id = $1`, [r.id]);
  ok("owner can't change items", /purchase_is_final/.test(e7 ?? ""), e7);
  const e8 = await err(null, `truncate public.purchase_bills cascade`);
  ok("no truncate", /ledger_is_final|purchase_is_final/.test(e8 ?? ""), e8);
  const e9 = await err(null, `update public.purchase_bills set cancelled_at = now(), cancel_reason = 'x', note = 'sneaky' where id = $1`, [r.id]);
  ok("cancel can't change other fields", /purchase_is_final/.test(e9 ?? ""), e9);
});

await check("cancel a bill: stock goes back out; reason; once; number free again", async ({ q, err }) => {
  await switchOn(q);
  const s = await addSupplier(q);
  const r = await save(q, "manager", bill(s));
  const e1 = await err("manager", `select public.cancel_purchase_bill($1, '  ')`, [r.id]);
  ok("reason needed", /bad_reason/.test(e1 ?? ""), e1);
  const e0 = await err("store", `select public.cancel_purchase_bill($1, 'x')`, [r.id]);
  ok("storekeeper can't cancel", /not_allowed/.test(e0 ?? ""), e0);
  await q("accountant", `select public.cancel_purchase_bill($1, ' wrong   supplier ')`, [r.id]);
  const b = (await q("manager", `select * from public.purchase_bills where id = $1`, [r.id]))[0];
  ok("cancelled by accountant", b.cancelled_at && b.cancelled_by === U.accountant && b.cancel_reason === "wrong supplier", JSON.stringify(b));
  ok("S1 back to 0", (await onHand(q, S1)) === 0);
  ok("S2 back to 0", (await onHand(q, S2)) === 0);
  const lines = await q(null, `select qty, kind, created_by from public.stock_movements where qty < 0`);
  ok("two minus purchase lines", lines.length === 2 && lines.every((l) => l.kind === "purchase" && l.created_by === U.accountant));
  const e2 = await err("manager", `select public.cancel_purchase_bill($1, 'again')`, [r.id]);
  ok("only once", /already_cancelled/.test(e2 ?? ""), e2);
  ok("balance back to 0", Number((await q("manager", `select balance_paisa from public.supplier_balances where supplier_id = $1`, [s]))[0].balance_paisa) === 0);
  ok("same bill number again ok", (await err("manager", `select public.save_purchase_bill($1::jsonb)`, [bill(s, { items: [{ variant_id: S1, qty: 1, unit_cost_paisa: 10000 }] })])) === null);
  ok("cancel logged", (await q(null, `select 1 from public.audit_log where table_name = 'purchase_bills' and action = 'update' and actor_id = $1`, [U.accountant])).length === 1);
});

await check("cancel refused when the stock is gone", async ({ q, err }) => {
  await switchOn(q);
  const s = await addSupplier(q);
  const r = await save(q, "manager", bill(s));
  await q("manager", `select public.move_stock($1::jsonb)`, [JSON.stringify({ variant_id: S1, kind: "out", qty: 20, reason: "given" })]);
  const e = await err("manager", `select public.cancel_purchase_bill($1, 'wrong')`, [r.id]);
  ok("not_enough", /not_enough/.test(e ?? ""), e);
  ok("bill still live", (await q("manager", `select cancelled_at from public.purchase_bills where id = $1`, [r.id]))[0].cancelled_at === null);
  ok("S2 untouched", (await onHand(q, S2)) === 10);
});

await check("payments and balance; delete rule; deleted items", async ({ q, err }) => {
  await switchOn(q);
  const s = await addSupplier(q);
  await save(q, "manager", bill(s));
  const pay = (over = {}) => JSON.stringify({ supplier_id: s, paid_on: "2026-12-08", amount_paisa: 100000, method: "cheque", reference: " CHQ 12 ", ...over });
  const p1 = (await q("accountant", `select public.save_supplier_payment($1::jsonb) as id`, [pay()]))[0].id;
  const row = (await q("manager", `select * from public.supplier_payments where id = $1`, [p1]))[0];
  ok("payment saved, tidy, by accountant", row.reference === "CHQ 12" && row.created_by === U.accountant, JSON.stringify(row));
  ok("balance 171200", Number((await q("manager", `select balance_paisa from public.supplier_balances where supplier_id = $1`, [s]))[0].balance_paisa) === 171200);
  for (const [name, json, want] of [
    ["future", pay({ paid_on: "2099-01-01" }), /bad_date/],
    ["amount 0", pay({ amount_paisa: 0 }), /^23514/],
    ["amount text", pay({ amount_paisa: "5" }), /bad_amount/],
    ["method", pay({ method: "gold" }), /^23514/],
  ]) {
    const e = await err("manager", `select public.save_supplier_payment($1::jsonb)`, [json]);
    ok(`payment: ${name}`, want.test(e ?? ""), e);
  }
  const e0 = await err("store", `select public.save_supplier_payment($1::jsonb)`, [pay()]);
  ok("storekeeper can't pay", /not_allowed/.test(e0 ?? ""), e0);
  const e1 = await err("manager", `update public.suppliers set deleted_at = now() where id = $1`, [s]);
  ok("can't delete with a balance", /supplier_has_balance/.test(e1 ?? ""), e1);
  await q("manager", `select public.cancel_supplier_payment($1, 'bounced')`, [p1]);
  ok("cancelled payment leaves balance", Number((await q("manager", `select balance_paisa from public.supplier_balances where supplier_id = $1`, [s]))[0].balance_paisa) === 271200);
  const e2 = await err("manager", `select public.cancel_supplier_payment($1, 'again')`, [p1]);
  ok("payment cancelled once", /already_cancelled/.test(e2 ?? ""), e2);
  await q("manager", `select public.save_supplier_payment($1::jsonb)`, [pay({ amount_paisa: 271200, method: "cash", reference: null })]);
  ok("delete when settled", (await err("manager", `update public.suppliers set deleted_at = now() where id = $1`, [s])) === null);
  const del = (await q("admin", `select * from public.deleted_items where table_name = 'suppliers'`))[0];
  ok("in Deleted items, stamped", del?.label === "Reckitt Nepal" && del.deleted_by === U.manager, JSON.stringify(del));
  ok("restore", (await err("admin", `update public.suppliers set deleted_at = null where id = $1`, [s])) === null);
  // Overpaid also counts as a balance.
  await q("manager", `select public.save_supplier_payment($1::jsonb)`, [pay({ amount_paisa: 5, method: "cash", reference: null })]);
  const e3 = await err("manager", `update public.suppliers set deleted_at = now() where id = $1`, [s]);
  ok("can't delete when paid in advance", /supplier_has_balance/.test(e3 ?? ""), e3);
});

await check("switched off again: bills hidden and frozen", async ({ q, err }) => {
  await switchOn(q);
  const s = await addSupplier(q);
  const r = await save(q, "manager", bill(s));
  await q("admin", `update public.company_settings set suppliers_on = false where id`);
  ok("bills hidden", (await q("manager", `select * from public.purchase_bills`)).length === 0);
  ok("balances hidden", (await q("admin", `select * from public.supplier_balances`)).length === 0);
  const e = await err("manager", `select public.cancel_purchase_bill($1, 'x')`, [r.id]);
  ok("can't cancel", /purchases_off/.test(e ?? ""), e);
  ok("stock lines still count", (await onHand(q, S1)) === 24);
});

await check("stock in and out still work as before (T13)", async ({ q, err }) => {
  ok("in", (await err("store", `select public.move_stock($1::jsonb)`, [JSON.stringify({ variant_id: S1, kind: "in", qty: 5 })])) === null);
  const e = await err("store", `select public.move_stock($1::jsonb)`, [JSON.stringify({ variant_id: S2, kind: "in", qty: 5 })]);
  ok("in: dated size needs batch", /batch_needed/.test(e ?? ""), e);
  ok("out", (await err("store", `select public.move_stock($1::jsonb)`, [JSON.stringify({ variant_id: S1, kind: "out", qty: 5, reason: "given" })])) === null);
  const e2 = await err("store", `select public.move_stock($1::jsonb)`, [JSON.stringify({ variant_id: S1, kind: "out", qty: 1, reason: "given" })]);
  ok("never below zero", /not_enough/.test(e2 ?? ""), e2);
  const list = await q("store", `select kind, bill_code from public.stock_movement_list(5)`);
  ok("list works, no bill", list.length === 2 && list.every((l) => l.bill_code === null));
});

// ---------------------------------------------------------------- T16 barcodes

await check("printer switches: defaults, only Super Admin, logged", async ({ q, err }) => {
  const s = (await q("store", `select print_a4_on, print_58_on, print_80_on from public.company_settings`))[0];
  ok("defaults: A4 and 80mm on, 58mm off", s.print_a4_on === true && s.print_58_on === false && s.print_80_on === true, JSON.stringify(s));
  const m = await q("manager", `update public.company_settings set print_58_on = true where id returning id`);
  ok("manager can't change them", m.length === 0);
  const a = await q("admin", `update public.company_settings set print_58_on = true, print_a4_on = false where id returning print_58_on, print_a4_on`);
  ok("Super Admin changes them", a[0]?.print_58_on === true && a[0]?.print_a4_on === false);
  const log = await q(null, `select new_values from public.audit_log where table_name = 'company_settings' and actor_id = $1 order by id desc limit 1`, [U.admin]);
  ok("change is logged", log[0]?.new_values?.print_58_on === true, JSON.stringify(log).slice(0, 200));
  const e = await err("admin", `update public.company_settings set id = true, updated_at = now() where id`);
  ok("other columns still closed", /permission denied/.test(e ?? ""), e);
});

await check("codes are final and never handed out twice", async ({ q, err }) => {
  const e1 = await err("admin", `update public.products set code = 'P9999' where id = $1`, [prod]);
  ok("people can't change a product code", /permission denied/.test(e1 ?? ""), e1);
  const e2 = await err(null, `update public.products set code = 'P9999' where id = $1`, [prod]);
  ok("not even the owner (product)", /code_is_final/.test(e2 ?? ""), e2);
  const e3 = await err(null, `update public.product_variants set code = 'X-1' where id = $1`, [S1]);
  ok("not even the owner (size code)", /code_is_final/.test(e3 ?? ""), e3);
  const e4 = await err(null, `update public.product_variants set ordinal = 99 where id = $1`, [S1]);
  ok("not even the owner (size number)", /code_is_final/.test(e4 ?? ""), e4);
  const e5 = await err(null, `update public.product_batches set code = 'X-B1' where id = $1`, [B2]);
  ok("not even the owner (batch code)", /bad_batch/.test(e5 ?? ""), e5);
  for (const [t, id] of [["products", prod], ["product_variants", S1], ["product_batches", B2]]) {
    const e = await err(null, `delete from public.${t} where id = $1`, [id]);
    ok(`${t}: never really deleted, even by the owner`, /never_deleted/.test(e ?? ""), e);
  }
  // A deleted size keeps its number: the next size gets a new one.
  const S3 = (await q("manager", `insert into public.product_variants (product_id, size, unit) values ($1, '2L', 'bottle') returning id, code`, [prod]))[0];
  await q("manager", `update public.product_variants set deleted_at = now() where id = $1`, [S3.id]);
  const S4 = (await q("manager", `insert into public.product_variants (product_id, size, unit) values ($1, '3L', 'bottle') returning code`, [prod]))[0];
  ok("deleted size's code not re-used", S3.code !== S4.code && /-4$/.test(S4.code), `${S3.code} ${S4.code}`);
  const b3 = (await q("store", `insert into public.product_batches (variant_id, batch_no) values ($1, 'L9') returning id, code`, [S2]))[0];
  await q("store", `update public.product_batches set deleted_at = now() where id = $1`, [b3.id]);
  const b4 = (await q("store", `insert into public.product_batches (variant_id, batch_no) values ($1, 'L10') returning code`, [S2]))[0];
  ok("deleted batch's code not re-used", b3.code !== b4.code, `${b3.code} ${b4.code}`);
  ok("ordinary edits still work", (await err("manager", `update public.products set description = 'x' where id = $1`, [prod])) === null);
});

await check("label_items: who sees what", async ({ q }) => {
  await q("store", `select public.move_stock($1::jsonb)`, [JSON.stringify({ variant_id: S1, kind: "in", qty: 7 })]);
  await q("store", `select public.move_stock($1::jsonb)`, [JSON.stringify({ variant_id: S2, kind: "in", qty: 3, batch_id: B2 })]);
  const rows = await q("store", `select * from public.label_items()`);
  const s1 = rows.find((r) => r.variant_id === S1);
  const b2 = rows.find((r) => r.batch_id === B2);
  ok("size with no batches: size code, on hand", s1 && s1.batch_id === null && /^P\d{4}-1$/.test(s1.code) && Number(s1.on_hand) === 7, JSON.stringify(s1));
  ok("batch: batch code, expiry, on hand", b2 && /^P\d{4}-2-B1$/.test(b2.code) && String(b2.expires_on).length > 0 && Number(b2.on_hand) === 3, JSON.stringify(b2));
  ok("size with batches and no loose stock: no size row", !rows.some((r) => r.variant_id === S2 && r.batch_id === null));
  ok("no cost columns", !Object.keys(rows[0]).some((k) => /cost/.test(k)));
  ok("manager sees them too", (await q("manager", `select * from public.label_items()`)).length === rows.length);
  ok("admin sees them", (await q("admin", `select * from public.label_items()`)).length === rows.length);
  ok("accountant (no Print barcodes) sees nothing", (await q("accountant", `select * from public.label_items()`)).length === 0);
  ok("anon can't call it", (await q(null, `select has_function_privilege('anon', 'public.label_items(uuid)', 'execute') as x`))[0].x === false);
  // Loose stock on a size with batches shows a size row too.
  await q("store", `update public.product_batches set expires_on = null where id = $1`, [B2]);
  await q("store", `select public.move_stock($1::jsonb)`, [JSON.stringify({ variant_id: S2, kind: "in", qty: 2 })]);
  const again = await q("store", `select * from public.label_items()`);
  ok("loose stock on a batched size: size row", again.some((r) => r.variant_id === S2 && r.batch_id === null && Number(r.on_hand) === 2));
  // Deleted batches and sizes drop out.
  await q("store", `select public.move_stock($1::jsonb)`, [JSON.stringify({ variant_id: S2, kind: "out", qty: 3, batch_id: B2, reason: "given" })]);
  await q("store", `update public.product_batches set deleted_at = now() where id = $1`, [B2]);
  ok("deleted batch gone", !(await q("store", `select * from public.label_items()`)).some((r) => r.batch_id === B2));
});

// ---------------------------------------------------------------- T17 scanning

const find = async (q, who, code) => (await q(who, `select public.find_by_code($1) as r`, [code]))[0].r;
const codes = async (q) => {
  const [p] = await q(null, `select code from public.products where id = $1`, [prod]);
  const [s1] = await q(null, `select code from public.product_variants where id = $1`, [S1]);
  const [s2] = await q(null, `select code from public.product_variants where id = $1`, [S2]);
  const [b2] = await q(null, `select code from public.product_batches where id = $1`, [B2]);
  return { p: p.code, s1: s1.code, s2: s2.code, b2: b2.code };
};

await check("find_by_code: batch, size, maker's barcode, product, in that order", async ({ q }) => {
  const c = await codes(q);
  await q("store", `select public.move_stock($1::jsonb)`, [JSON.stringify({ variant_id: S2, kind: "in", qty: 5, batch_id: B2 })]);
  const b = await find(q, "store", c.b2);
  ok("batch code → batch", b.match === "batch" && b.batch_id === B2 && b.variant_id === S2, JSON.stringify(b));
  ok("batch: one size, its batches, expiry", b.sizes.length === 1 && b.sizes[0].id === S2 && b.sizes[0].batches[0].expires_on === "2027-06-30");
  ok("batch: product name and warn days", b.product.name === "Harpic" && b.product.expiry_warn_days === 30, JSON.stringify(b.product));
  ok("batch: on hand for stock people", b.see_stock === true && Number(b.sizes[0].on_hand) === 5 && Number(b.sizes[0].batches[0].qty) === 5);
  ok("size's next expiry = stocked batch", b.sizes[0].next_expiry === "2027-06-30");
  const s = await find(q, "store", c.s1);
  ok("size code → size", s.match === "size" && s.variant_id === S1 && s.batch_id === null && s.sizes.length === 1 && s.sizes[0].id === S1);
  const lower = await find(q, "store", `  ${c.s1.toLowerCase()} `);
  ok("trimmed and upper-cased", lower.match === "size" && lower.variant_id === S1, JSON.stringify(lower));
  const p = await find(q, "store", c.p);
  ok("product code → every live size", p.match === "product" && p.variant_id === null && p.sizes.length === 2, JSON.stringify(p.sizes?.length));
  await q("manager", `update public.product_variants set barcode = '8901030865015' where id = $1`, [S1]);
  const m = await find(q, "store", "8901030865015");
  ok("maker's barcode → size", m.match === "maker" && m.variant_id === S1, JSON.stringify(m));
  await q("manager", `update public.product_variants set barcode = '036000291452' where id = $1`, [S2]);
  ok("UPC-A read as EAN-13 finds it", (await find(q, "store", "0036000291452")).variant_id === S2);
  await q("manager", `update public.product_variants set barcode = '0012345678905' where id = $1`, [S2]);
  ok("EAN-13 with a leading 0 read as UPC-A finds it", (await find(q, "store", "012345678905")).variant_id === S2);
  const none = await find(q, "store", "5555555555555");
  ok("nothing → match null", none.match === null && none.code === "5555555555555");
  ok("rubbish → match null", (await find(q, "store", "a b")).match === null);
  // A maker's barcode equal to our size code: our code wins.
  await q("manager", `update public.product_variants set barcode = $1 where id = $2`, [c.s1, S2]);
  ok("our size code beats a maker's barcode", (await find(q, "store", c.s1)).variant_id === S1);
});

await check("find_by_code: who sees what", async ({ q }) => {
  const c = await codes(q);
  await q("store", `select public.move_stock($1::jsonb)`, [JSON.stringify({ variant_id: S1, kind: "in", qty: 4 })]);
  await q(null, `insert into public.person_permissions (profile_id, permission_key, allowed) values ($1, 'stock.view', false)`, [U.accountant]);
  const a = await find(q, "accountant", c.s1);
  ok("no stock permission: found, with price fields", a.match === "size" && "price_paisa" in a.sizes[0] && "mrp_paisa" in a.sizes[0]);
  ok("no stock permission: no on hand", a.see_stock === false && a.sizes[0].on_hand === null, JSON.stringify(a.sizes[0]));
  ok("no stock permission: no batch qty", (await find(q, "accountant", c.b2)).sizes[0].batches.every((b) => b.qty === null));
  ok("never any cost", !JSON.stringify(await find(q, "admin", c.p)).includes("cost"));
  ok("Super Admin sees stock", Number((await find(q, "admin", c.s1)).sizes[0].on_hand) === 4);
  await q(null, `update public.profiles set is_active = false where id = $1`, [U.accountant]);
  ok("switched-off login: null", (await find(q, "accountant", c.s1)) === null);
  ok("not logged in: null", (await q(null, `select public.find_by_code($1) as r`, [c.s1]))[0].r === null);
  ok("anon can't call it", (await q(null, `select has_function_privilege('anon', 'public.find_by_code(text, uuid)', 'execute') as x`))[0].x === false);
});

await check("find_by_code: deleted rows say deleted", async ({ q }) => {
  const c = await codes(q);
  await q("store", `update public.product_batches set deleted_at = now() where id = $1`, [B2]);
  const b = await find(q, "store", c.b2);
  ok("deleted batch", b.match === "deleted" && b.product_name === "Harpic" && !("sizes" in b), JSON.stringify(b));
  ok("size still found", (await find(q, "store", c.s2)).match === "size");
  ok("deleted batch not listed on its size", (await find(q, "store", c.s2)).sizes[0].batches.length === 0);
  await q("manager", `update public.product_variants set barcode = '8901030865015' where id = $1`, [S1]);
  await q("manager", `update public.product_variants set deleted_at = now() where id = $1`, [S1]);
  ok("deleted size", (await find(q, "store", c.s1)).match === "deleted");
  ok("deleted size's maker barcode", (await find(q, "store", "8901030865015")).match === "deleted");
  // A live size given the same barcode wins over the deleted one.
  await q("manager", `update public.product_variants set barcode = '8901030865015' where id = $1`, [S2]);
  ok("live size beats deleted one", (await find(q, "store", "8901030865015")).variant_id === S2);
  ok("product hides deleted sizes", (await find(q, "store", c.p)).sizes.length === 1);
});

await check("set_maker_barcode: who, which sizes, which codes, logged", async ({ q, err }) => {
  const c = await codes(q);
  const e1 = await err("store", `select public.set_maker_barcode($1, '8901030865015')`, [S1]);
  ok("storekeeper (no Add and edit products) refused", /not_allowed/.test(e1 ?? ""), e1);
  const r = (await q("manager", `select public.set_maker_barcode($1, ' abc-1234 ') as r`, [S1]))[0].r;
  ok("saved tidied, upper case", r === "ABC-1234" && (await q(null, `select barcode from public.product_variants where id = $1`, [S1]))[0].barcode === "ABC-1234");
  ok("now found", (await find(q, "store", "abc-1234")).variant_id === S1);
  const e2 = await err("manager", `select public.set_maker_barcode($1, '8901030865015')`, [S1]);
  ok("size with a barcode refused", /has_barcode/.test(e2 ?? ""), e2);
  const e3 = await err("manager", `select public.set_maker_barcode($1, 'ABC-1234')`, [S2]);
  ok("barcode on another size refused", /barcode_taken/.test(e3 ?? ""), e3);
  const e4 = await err("manager", `select public.set_maker_barcode($1, $2)`, [S2, c.s1]);
  ok("our own code refused", /our_code/.test(e4 ?? ""), e4);
  const e5 = await err("manager", `select public.set_maker_barcode($1, 'x/1')`, [S2]);
  ok("bad barcode refused", /bad_barcode/.test(e5 ?? ""), e5);
  await q("manager", `update public.product_variants set deleted_at = now() where id = $1`, [S2]);
  const e6 = await err("manager", `select public.set_maker_barcode($1, '5555555555555')`, [S2]);
  ok("deleted size refused", /size_deleted/.test(e6 ?? ""), e6);
  const log = await q(null, `select actor_id, new_values from public.audit_log where table_name = 'product_variants' and action = 'update' and row_key ->> 'id' = $1::text order by id`, [S1]);
  ok("logged with who", log.some((l) => l.actor_id === U.manager && l.new_values?.barcode === "ABC-1234"), JSON.stringify(log));
  ok("anon can't call it", (await q(null, `select has_function_privilege('anon', 'public.set_maker_barcode(uuid, text)', 'execute') as x`))[0].x === false);
});

// ---------------------------------------------------------------- T23a showroom, transfers, switches

const places = async (q) => {
  const rows = await q(null, `select id, name, kind, is_default, selling_on, vat_on from public.locations order by is_default desc`);
  return { wh: rows[0], sr: rows.find((r) => r.kind === "showroom") };
};
const moveIn = (q, who, p) => q(who, `select public.move_stock($1::jsonb) as r`, [JSON.stringify({ kind: "in", ...p })]);
const transfer = (q, who, p) => q(who, `select public.transfer_stock($1::jsonb) as r`, [JSON.stringify(p)]);
const pile = async (q, place, variant, batch) =>
  Number((await q(null, `select coalesce(sum(qty), 0) as s from public.stock_movements where location_id = $1 and variant_id = $2 and batch_id is not distinct from $3`, [place, variant, batch]))[0].s);

await check("places: a Showroom, its switches, who reads and who changes them", async ({ q, err }) => {
  const { wh, sr } = await places(q);
  ok("two places", (await q(null, `select count(*)::int as n from public.locations`))[0].n === 2);
  ok("warehouse: default, doesn't sell", wh.is_default === true && wh.selling_on === false, JSON.stringify(wh));
  ok("Showroom: sells, VAT switch on", sr?.name === "Showroom" && sr.selling_on === true && sr.vat_on === true && sr.is_default === false, JSON.stringify(sr));
  ok("anyone logged in reads places (accountant)", (await q("accountant", `select id from public.locations`)).length === 2);
  ok("manager can't switch", (await q("manager", `update public.locations set selling_on = false where id = $1 returning id`, [sr.id])).length === 0);
  const a = await q("admin", `update public.locations set selling_on = false, vat_on = false where id = $1 returning selling_on, vat_on`, [sr.id]);
  ok("Super Admin switches", a[0]?.selling_on === false && a[0]?.vat_on === false);
  const log = await q(null, `select actor_id, new_values from public.audit_log where table_name = 'locations' and action = 'update' order by id desc limit 1`);
  ok("logged with who", log[0]?.actor_id === U.admin && log[0]?.new_values?.selling_on === false, JSON.stringify(log));
  const e = await err("admin", `update public.locations set name = 'Shop' where id = $1`, [sr.id]);
  ok("names stay closed", /permission denied/.test(e ?? ""), e);
});

await check("company VAT on sales: off by default, Super Admin only, logged", async ({ q }) => {
  ok("off by default, everyone reads it", (await q("accountant", `select sales_vat_on from public.company_settings`))[0]?.sales_vat_on === false);
  ok("manager can't", (await q("manager", `update public.company_settings set sales_vat_on = true where id returning id`)).length === 0);
  ok("Super Admin can", (await q("admin", `update public.company_settings set sales_vat_on = true where id returning sales_vat_on`))[0]?.sales_vat_on === true);
  const log = await q(null, `select new_values from public.audit_log where table_name = 'company_settings' and actor_id = $1 order by id desc limit 1`, [U.admin]);
  ok("logged", log[0]?.new_values?.sales_vat_on === true);
});

await check("counter permissions are Phase 1; Sell expired stock is nobody's by default", async ({ q }) => {
  const rows = await q(null, `select key, phase, sort from public.permissions where group_key = 'sales' order by sort`);
  const phase = Object.fromEntries(rows.map((r) => [r.key, r.phase]));
  ok("Phase 1", phase["sales.create"] === 1 && phase["sales.cancel"] === 1 && phase["discounts.give"] === 1 && phase["sales.expired"] === 1, JSON.stringify(rows));
  ok("shops too, since T27; selling to them and collecting cash since T32", ["shops.manage", "shops.sell", "shops.credit", "cash.collect"].every((k) => phase[k] === 1), JSON.stringify(rows));
  ok("after Give discounts", rows.map((r) => r.key).join() === "sales.create,sales.view_own,sales.view_all,sales.cancel,discounts.give,sales.expired,shops.manage,shops.sell,shops.credit,cash.collect,cash.view_agents,cash.confirm_handover", rows.map((r) => r.key).join());
  ok("switch row for everyone", (await q(null, `select is_on from public.feature_switches where permission_key = 'sales.expired'`))[0]?.is_on === true);
  const has = async (who, key) => (await q(null, `select public.has_permission_for($1, $2) as v`, [U[who], key]))[0].v;
  ok("manager sells and cancels", (await has("manager", "sales.create")) && (await has("manager", "sales.cancel")));
  ok("manager: no discounts, no expired", !(await has("manager", "discounts.give")) && !(await has("manager", "sales.expired")));
  ok("Super Admin has Sell expired stock", await has("admin", "sales.expired"));
  ok("every role has a row, off", (await q(null, `select count(*)::int as n from public.role_permissions where permission_key = 'sales.expired' and not allowed`))[0].n === 6); // 6: the Shop login role (T56)
});

await check("transfer: a pile goes from the warehouse to the showroom", async ({ q }) => {
  const { wh, sr } = await places(q);
  await moveIn(q, "store", { variant_id: S2, batch_id: B2, qty: 30 });
  await moveIn(q, "store", { variant_id: S1, qty: 8 });
  const r = (await transfer(q, "store", {
    from_location_id: wh.id, to_location_id: sr.id, note: "  For  Dashain ",
    items: [{ variant_id: S2, batch_id: B2, qty: 12 }, { variant_id: S1, batch_id: null, qty: 8 }],
  }))[0].r;
  ok("returns id and code TR0001", /^TR0001$/.test(r.code) && r.id, JSON.stringify(r));
  ok("warehouse 18 left", (await pile(q, wh.id, S2, B2)) === 18);
  ok("showroom has 12 of the same batch", (await pile(q, sr.id, S2, B2)) === 12);
  ok("no-batch pile moved too", (await pile(q, wh.id, S1, null)) === 0 && (await pile(q, sr.id, S1, null)) === 8);
  const slip = (await q(null, `select from_location_id, to_location_id, note, created_by from public.stock_transfers where id = $1`, [r.id]))[0];
  ok("slip: places, tidy note, who", slip.from_location_id === wh.id && slip.to_location_id === sr.id && slip.note === "For Dashain" && slip.created_by === U.store, JSON.stringify(slip));
  const lines = await q(null, `select m.qty, m.location_id, m.kind, m.reason, m.created_by from public.stock_movements m
    join public.stock_transfer_items i on i.id = m.transfer_item_id where i.transfer_id = $1 order by i.sort, m.qty`, [r.id]);
  ok("two transfer lines per item, by the store", lines.length === 4 && lines.every((l) => l.kind === "transfer" && l.reason === null && l.created_by === U.store), JSON.stringify(lines));
  ok("− at the warehouse, + at the showroom", lines[0].qty === -12 && lines[0].location_id === wh.id && lines[1].qty === 12 && lines[1].location_id === sr.id);
  const showSizes = await q("store", `select variant_id, on_hand from public.stock_sizes($1)`, [sr.id]);
  ok("stock_sizes(showroom)", Number(showSizes.find((s) => s.variant_id === S2)?.on_hand) === 12);
  const all = await q("store", `select variant_id, on_hand from public.stock_sizes(null, true)`);
  ok("stock_sizes(all places) adds them up", Number(all.find((s) => s.variant_id === S2)?.on_hand) === 30 && Number(all.find((s) => s.variant_id === S1)?.on_hand) === 8, JSON.stringify(all));
  ok("stock_sizes() is still the warehouse", Number((await q("store", `select on_hand from public.stock_sizes() where variant_id = $1`, [S2]))[0].on_hand) === 18);
  const piles = await q("store", `select batch_id, qty from public.stock_piles($1) where variant_id = $2`, [sr.id, S2]);
  ok("stock_piles(showroom)", piles.some((p) => p.batch_id === B2 && Number(p.qty) === 12));
  const list = await q("store", `select kind, qty, location_name, transfer_code, other_place from public.stock_movement_list(10, $1)`, [sr.id]);
  ok("movement list for the showroom names the slip and the other place", list.length === 2 && list.every((l) => l.kind === "transfer" && l.transfer_code === "TR0001" && l.other_place === "Main warehouse" && l.location_name === "Showroom"), JSON.stringify(list));
  ok("movement list for every place", (await q("store", `select id from public.stock_movement_list(50)`)).length === 6);
  const slips = await q("accountant", `select code, from_name, to_name, item_count, qty_total, created_by_name from public.stock_transfer_list(10)`);
  ok("slip list (See stock is enough)", slips[0]?.code === "TR0001" && slips[0].from_name === "Main warehouse" && slips[0].to_name === "Showroom" && slips[0].item_count === 2 && Number(slips[0].qty_total) === 20 && slips[0].created_by_name === "Store", JSON.stringify(slips));
  const slipLines = await q("accountant", `select product_name, size, batch_no, qty from public.stock_transfer_lines($1)`, [r.id]);
  ok("slip lines with names", slipLines.length === 2 && slipLines[0].product_name === "Harpic" && slipLines[0].size === "1L" && slipLines[0].batch_no === "L1" && slipLines[0].qty === 12, JSON.stringify(slipLines));
  const log = await q(null, `select table_name, actor_id from public.audit_log where table_name in ('stock_transfers', 'stock_transfer_items') and action = 'insert'`);
  ok("slip and items logged with who", log.length === 3 && log.every((l) => l.actor_id === U.store), JSON.stringify(log));
});

await check("transfer rules", async ({ q, err }) => {
  const { wh, sr } = await places(q);
  await moveIn(q, "store", { variant_id: S2, batch_id: B2, qty: 10 });
  const t = (who, over) => err(who, `select public.transfer_stock($1::jsonb)`, [JSON.stringify({
    from_location_id: wh.id, to_location_id: sr.id, items: [{ variant_id: S2, batch_id: B2, qty: 4 }], ...over,
  })]);
  const e1 = await t("store", { items: [{ variant_id: S2, batch_id: B2, qty: 11 }] });
  ok("more than the pile: not_enough", /not_enough/.test(e1 ?? ""), e1);
  const e2 = await t("store", { items: [{ variant_id: S2, batch_id: B2, qty: 6 }, { variant_id: S2, batch_id: B2, qty: 6 }] });
  ok("same pile twice adds up: not_enough", /not_enough/.test(e2 ?? ""), e2);
  ok("a refused slip leaves nothing behind", (await q(null, `select count(*)::int as n from public.stock_transfers`))[0].n === 0 && (await pile(q, wh.id, S2, B2)) === 10);
  const e3 = await t("store", { to_location_id: wh.id });
  ok("same place refused", /same_place/.test(e3 ?? ""), e3);
  const e4 = await t("store", { items: [] });
  ok("no items refused", /no_items/.test(e4 ?? ""), e4);
  const e5 = await t("store", { items: [{ variant_id: S2, batch_id: B2, qty: 2.5 }] });
  ok("bad qty refused", /bad_qty/.test(e5 ?? ""), e5);
  const e6 = await t("store", { note: "x".repeat(301) });
  ok("long note refused", e6 !== null, e6);
  const e7 = await t("accountant");
  ok("See stock alone can't transfer", /not_allowed/.test(e7 ?? ""), e7);
  ok("Super Admin can", (await t("admin")) === null);
  await q(null, `update public.locations set deleted_at = now() where id = $1`, [sr.id]);
  const e8 = await t("store");
  ok("deleted place refused", /location_deleted/.test(e8 ?? ""), e8);
  ok("anon can't call it", (await q(null, `select has_function_privilege('anon', 'public.transfer_stock(jsonb)', 'execute') as x`))[0].x === false);
});

await check("transfers are final; nobody writes them by hand", async ({ q, err }) => {
  const { wh, sr } = await places(q);
  await moveIn(q, "store", { variant_id: S1, qty: 5 });
  const r = (await transfer(q, "store", { from_location_id: wh.id, to_location_id: sr.id, items: [{ variant_id: S1, qty: 5 }] }))[0].r;
  const e1 = await err(null, `update public.stock_transfers set note = 'x' where id = $1`, [r.id]);
  ok("slip can't change, even for the owner", /ledger_is_final/.test(e1 ?? ""), e1);
  const e2 = await err(null, `delete from public.stock_transfer_items where transfer_id = $1`, [r.id]);
  ok("items can't be deleted, even for the owner", /ledger_is_final/.test(e2 ?? ""), e2);
  const e3 = await err("admin", `insert into public.stock_transfers (from_location_id, to_location_id) values ($1, $2)`, [wh.id, sr.id]);
  ok("no slips by hand", /permission denied/.test(e3 ?? ""), e3);
  const e4 = await err("store", `insert into public.stock_movements (location_id, variant_id, qty, kind) values ($1, $2, 1, 'transfer')`, [sr.id, S1]);
  ok("no transfer lines by hand", e4 !== null, e4);
  const e5 = await err(null, `insert into public.stock_movements (location_id, variant_id, qty, kind) values ($1, $2, 1, 'transfer')`, [sr.id, S1]);
  ok("a transfer line needs its slip item", /stock_movements_transfer_check/.test(e5 ?? ""), e5);
});

await check("who reads transfers", async ({ q }) => {
  const { wh, sr } = await places(q);
  await moveIn(q, "store", { variant_id: S1, qty: 5 });
  await transfer(q, "store", { from_location_id: wh.id, to_location_id: sr.id, items: [{ variant_id: S1, qty: 5 }] });
  ok("store reads slips", (await q("store", `select id from public.stock_transfers`)).length === 1);
  await q(null, `insert into public.person_permissions (profile_id, permission_key, allowed) values ($1, 'stock.view', false)`, [U.accountant]);
  ok("no stock permission: no slips", (await q("accountant", `select id from public.stock_transfers`)).length === 0);
  ok("no stock permission: empty list", (await q("accountant", `select * from public.stock_transfer_list(10)`)).length === 0);
});

await check("stock out: \"Sold\" only where the counter isn't used; \"Sent to showroom\" is a transfer now", async ({ q, err }) => {
  const { wh, sr } = await places(q);
  await moveIn(q, "store", { variant_id: S1, qty: 10 });
  await moveIn(q, "store", { location_id: sr.id, variant_id: S1, qty: 10 });
  ok("stock in at the showroom", (await pile(q, sr.id, S1, null)) === 10);
  const out = (place, reason) => err("store", `select public.move_stock($1::jsonb)`, [JSON.stringify({ location_id: place, variant_id: S1, kind: "out", qty: 1, reason })]);
  ok("Sold at the warehouse (selling off)", (await out(wh.id, "sold")) === null);
  const e1 = await out(sr.id, "sold");
  ok("Sold refused where the counter sells", /use_counter/.test(e1 ?? ""), e1);
  await q("admin", `update public.locations set selling_on = false where id = $1`, [sr.id]);
  ok("Sold once its selling switch is off", (await out(sr.id, "sold")) === null);
  const e2 = await out(wh.id, "showroom");
  ok("Sent to showroom refused: use a transfer", /use_transfer/.test(e2 ?? ""), e2);
  ok("Given out still works", (await out(wh.id, "given")) === null);
});


// ---------------------------------------------------------------- T23b the counter: best_price(), save_sale(), counter_items()

const bp = async (q, qty, unit, sets, mrp = null) =>
  (await q(null, `select public.best_price($1, $2, $3::jsonb, $4) as r`, [qty, unit, JSON.stringify(sets), mrp]))[0].r;
const HARPIC_SETS = [{ qty: 2, price: 28000 }, { qty: 3, price: 40000 }];

await check("best_price() gives bestPrice()'s answers", async ({ q }) => {
  const totals = [];
  for (const n of [0, 1, 2, 3, 4, 5, 7]) totals.push((await bp(q, n, 15000, HARPIC_SETS)).total);
  ok("Harpic 0–5, 7", totals.join() === "0,15000,28000,40000,55000,68000,95000", totals.join());
  const five = await bp(q, 5, 15000, HARPIC_SETS);
  ok("5 = 3 + 2, biggest set first", JSON.stringify(five.parts) === JSON.stringify([{ qty: 3, count: 1, price: 40000 }, { qty: 2, count: 1, price: 28000 }]), JSON.stringify(five));
  ok("never worse than greedy: 6 = 3 + 3", (await bp(q, 6, 15000, [{ qty: 4, price: 50000 }, { qty: 3, price: 33000 }])).total === 66000);
  ok("a dearer set is ignored", (await bp(q, 2, 15000, [{ qty: 2, price: 35000 }])).total === 30000);
  const capped = await bp(q, 2, 20000, [], 15000);
  ok("never above MRP × qty", capped.total === 30000 && capped.parts[0].price === 15000 && capped.parts[0].count === 2, JSON.stringify(capped));
  const tie = await bp(q, 2, 15000, [{ qty: 2, price: 30000 }]);
  ok("on a tie, the bigger set", tie.parts.length === 1 && tie.parts[0].qty === 2, JSON.stringify(tie));
  ok("single pieces", JSON.stringify((await bp(q, 7, 15000, [])).parts) === JSON.stringify([{ qty: 1, count: 7, price: 15000 }]));
});

/** Prices on S1 (Rs 50, MRP 60) and S2 (Rs 150, MRP 160, Harpic sets); batches on S2 at the showroom. */
const counterSetup = async (q) => {
  const { wh, sr } = await places(q);
  await q("admin", `update public.product_variants set price_paisa = 5000, mrp_paisa = 6000 where id = $1`, [S1]);
  await q("admin", `update public.product_variants set price_paisa = 15000, mrp_paisa = 16000, qty_prices = $2::jsonb where id = $1`, [S2, JSON.stringify(HARPIC_SETS)]);
  const early = (await one(`insert into public.product_batches (variant_id, batch_no, expires_on) values ($1, 'E1', '2027-01-15') returning id, code`, [S2]));
  const old = (await one(`insert into public.product_batches (variant_id, batch_no, expires_on) values ($1, 'X1', '2026-01-01') returning id, code`, [S2]));
  await moveIn(q, "store", { location_id: sr.id, variant_id: S2, batch_id: B2, qty: 10 });
  await moveIn(q, "store", { location_id: sr.id, variant_id: S2, batch_id: early.id, qty: 3 });
  await moveIn(q, "store", { location_id: sr.id, variant_id: S2, batch_id: old.id, qty: 4 });
  await moveIn(q, "store", { location_id: sr.id, variant_id: S1, qty: 20 });
  return { wh, sr, early: early.id, old: old.id };
};
const sale = (sr, over = {}) => ({
  location_id: sr.id, expected_total_paisa: 68000,
  lines: [{ variant_id: S2, qty: 5 }], payments: [{ method: "cash", amount_paisa: 68000 }], ...over,
});
const sell = async (q, who, json) => (await q(who, `select public.save_sale($1::jsonb) as r`, [JSON.stringify(json)]))[0].r;
const trySell = (err, who, json) => err(who, `select public.save_sale($1::jsonb)`, [JSON.stringify(json)]);

await check("a sale: 5 Harpic = Rs 680, cash Rs 1,000 → change Rs 320, first-expiring first", async ({ q }) => {
  const { sr, early } = await counterSetup(q);
  const r = await sell(q, "manager", sale(sr, { cash_received_paisa: 100000, customer_name: "  Ram   Bahadur ", customer_phone: "9841000000" }));
  ok("returns S0001, total and change", r.code === "S0001" && Number(r.total_paisa) === 68000 && Number(r.change_paisa) === 32000, JSON.stringify(r));
  const s = (await q(null, `select * from public.sales where id = $1`, [r.id]))[0];
  ok("sale row", Number(s.subtotal_paisa) === 68000 && Number(s.discount_paisa) === 0 && Number(s.total_paisa) === 68000
    && Number(s.cash_received_paisa) === 100000 && Number(s.change_paisa) === 32000 && s.sold_by === U.manager
    && s.vat_charged === false && Number(s.vat_paisa) === 0 && s.customer_name === "Ram Bahadur" && s.customer_phone === "9841000000", JSON.stringify(s));
  const item = (await q(null, `select * from public.sale_items where sale_id = $1`, [r.id]))[0];
  ok("item: qty, price, sets used, line", item.qty === 5 && Number(item.price_paisa) === 15000 && item.typed_price_paisa === null
    && Number(item.line_paisa) === 68000 && item.sets_used.length === 2, JSON.stringify(item));
  const lines = await q(null, `select batch_id, qty, kind, reason, location_id, created_by from public.stock_movements where sale_item_id = $1 order by qty`, [item.id]);
  ok("ledger: E1 (3) then L1 (2), expired X1 skipped", lines.length === 2 && lines.some((l) => l.batch_id === early && l.qty === -3)
    && lines.some((l) => l.batch_id === B2 && l.qty === -2) && lines.every((l) => l.kind === "sale" && l.reason === null && l.location_id === sr.id && l.created_by === U.manager), JSON.stringify(lines));
  ok("showroom stock dropped by 5", (await pile(q, sr.id, S2, early)) === 0 && (await pile(q, sr.id, S2, B2)) === 8);
  const pay = await q(null, `select method, amount_paisa from public.sale_payments where sale_id = $1`, [r.id]);
  ok("payment", pay.length === 1 && pay[0].method === "cash" && Number(pay[0].amount_paisa) === 68000);
  const list = await q("store", `select kind, sale_code from public.stock_movement_list(10, $1) where kind = 'sale'`, [sr.id]);
  ok("movement list names the sale", list.length === 2 && list.every((l) => l.sale_code === "S0001"), JSON.stringify(list));
  const log = await q(null, `select table_name, actor_id from public.audit_log where table_name in ('sales', 'sale_items', 'sale_payments') and action = 'insert'`);
  ok("sale, item and payment logged with the seller", log.length === 3 && log.every((l) => l.actor_id === U.manager), JSON.stringify(log));
  const r2 = await sell(q, "manager", sale(sr, { lines: [{ variant_id: S1, qty: 1 }], expected_total_paisa: 5000, payments: [{ method: "esewa", amount_paisa: 5000 }] }));
  ok("next bill S0002, no cash: no change", r2.code === "S0002" && Number(r2.change_paisa) === 0);
});

await check("a scanned batch label sells that batch first; mixed payment", async ({ q }) => {
  const { sr, early } = await counterSetup(q);
  const r = await sell(q, "manager", sale(sr, {
    lines: [{ variant_id: S2, qty: 4, batches: [{ batch_id: B2, qty: 2 }] }], expected_total_paisa: 55000,
    payments: [{ method: "cash", amount_paisa: 20000 }, { method: "khalti", amount_paisa: 35000 }], cash_received_paisa: 50000,
  }));
  ok("change only on the cash part", Number(r.change_paisa) === 30000, JSON.stringify(r));
  ok("L1 −2 (scanned), then E1 −2", (await pile(q, sr.id, S2, B2)) === 8 && (await pile(q, sr.id, S2, early)) === 1);
  ok("two payments", (await q(null, `select count(*)::int as n from public.sale_payments where sale_id = $1`, [r.id]))[0].n === 2);
});

await check("save_sale() refuses what doesn't add up", async ({ q, err }) => {
  const { wh, sr } = await counterSetup(q);
  const e = async (over, who = "manager") => (await trySell(err, who, sale(sr, over))) ?? "";
  ok("prices changed", /price_changed/.test(await e({ expected_total_paisa: 70000 })));
  ok("payments not the total", /not_paid/.test(await e({ payments: [{ method: "cash", amount_paisa: 60000 }] })));
  ok("a method twice", /bad_payments/.test(await e({ payments: [{ method: "cash", amount_paisa: 30000 }, { method: "cash", amount_paisa: 38000 }] })));
  ok("cash short", /cash_short/.test(await e({ cash_received_paisa: 50000 })));
  ok("cash received with no cash part", /bad_payments/.test(await e({ payments: [{ method: "bank", amount_paisa: 68000 }], cash_received_paisa: 70000 })));
  ok("more than the good stock (13 good, 4 expired)", /not_enough/.test(await e({ lines: [{ variant_id: S2, qty: 14 }], expected_total_paisa: 14 * 16000 })));
  ok("same size twice", /same_size_twice/.test(await e({ lines: [{ variant_id: S2, qty: 1 }, { variant_id: S2, qty: 1 }] })));
  ok("no lines", /no_items/.test(await e({ lines: [] })));
  ok("bad qty", /bad_qty/.test(await e({ lines: [{ variant_id: S2, qty: 1.5 }] })));
  ok("bad phone", /bad_customer/.test(await e({ customer_phone: "abc" })));
  ok("warehouse doesn't sell", /selling_off/.test(await e({ location_id: wh.id })));
  ok("store can't sell", /not_allowed/.test(await e({}, "store")));
  ok("accountant can't sell", /not_allowed/.test(await e({}, "accountant")));
  ok("nothing written", (await q(null, `select count(*)::int as n from public.sales`))[0].n === 0 && (await q(null, `select count(*)::int as n from public.stock_movements where kind = 'sale'`))[0].n === 0);
  ok("anon can't call it", (await q(null, `select has_function_privilege('anon', 'public.save_sale(jsonb)', 'execute') as x`))[0].x === false);
});

await check("expired stock: refused; allowed with Sell expired stock and a reason", async ({ q, err }) => {
  const { sr, old } = await counterSetup(q);
  const scanned = { lines: [{ variant_id: S2, qty: 1, batches: [{ batch_id: old, qty: 1 }] }], expected_total_paisa: 15000, payments: [{ method: "cash", amount_paisa: 15000 }] };
  ok("a scanned expired batch is refused", /expired/.test((await trySell(err, "manager", sale(sr, scanned))) ?? ""));
  ok("a reason without the permission", /no_expired/.test((await trySell(err, "manager", sale(sr, { ...scanned, lines: [{ ...scanned.lines[0], expired_reason: "Customer asked" }] }))) ?? ""));
  const r = await sell(q, "admin", sale(sr, { ...scanned, lines: [{ ...scanned.lines[0], expired_reason: "  Customer   asked " }] }));
  ok("Super Admin sells it with a reason", /^S\d{4}$/.test(r.code) && (await pile(q, sr.id, S2, old)) === 3, JSON.stringify(r));
  ok("the reason is kept", (await q(null, `select expired_reason from public.sale_items where sale_id = $1`, [r.id]))[0].expired_reason === "Customer asked");
  // Only expired stock left: "expired", not "not_enough".
  await q(null, `insert into public.stock_movements (location_id, variant_id, batch_id, qty, kind, reason) values ($1, $2, $3, -10, 'out', 'given'), ($1, $2, $4, -3, 'out', 'given')`,
    [sr.id, S2, B2, (await one(`select id from public.product_batches where batch_no = 'E1'`)).id]);
  ok("only expired left", /expired/.test((await trySell(err, "manager", sale(sr, { lines: [{ variant_id: S2, qty: 1 }], expected_total_paisa: 15000, payments: [{ method: "cash", amount_paisa: 15000 }] }))) ?? ""));
});

await check("discount and typed price need Give discounts; VAT only when both switches are on", async ({ q, err }) => {
  const { sr } = await counterSetup(q);
  ok("manager: no discount", /no_discount/.test((await trySell(err, "manager", sale(sr, { discount_paisa: 3000, expected_total_paisa: 65000, payments: [{ method: "cash", amount_paisa: 65000 }] }))) ?? ""));
  ok("manager: no typed price", /no_price_change/.test((await trySell(err, "manager", sale(sr, { lines: [{ variant_id: S2, qty: 5, typed_price_paisa: 12000 }], expected_total_paisa: 60000, payments: [{ method: "cash", amount_paisa: 60000 }] }))) ?? ""));
  ok("typed above MRP", /over_mrp/.test((await trySell(err, "admin", sale(sr, { lines: [{ variant_id: S2, qty: 1, typed_price_paisa: 17000 }], expected_total_paisa: 17000, payments: [{ method: "cash", amount_paisa: 17000 }] }))) ?? ""));
  ok("discount above subtotal", /bad_discount/.test((await trySell(err, "admin", sale(sr, { discount_paisa: 70000, expected_total_paisa: 0, payments: [] }))) ?? ""));
  const a = await sell(q, "admin", sale(sr, { discount_paisa: 3000, expected_total_paisa: 65000, payments: [{ method: "cash", amount_paisa: 65000 }] }));
  const sa = (await q(null, `select subtotal_paisa, discount_paisa, total_paisa, vat_charged, vat_paisa from public.sales where id = $1`, [a.id]))[0];
  ok("Super Admin's discount; company VAT off → none", Number(sa.discount_paisa) === 3000 && Number(sa.total_paisa) === 65000 && sa.vat_charged === false && Number(sa.vat_paisa) === 0, JSON.stringify(sa));
  const t = await sell(q, "admin", sale(sr, { lines: [{ variant_id: S2, qty: 2, typed_price_paisa: 12000 }], expected_total_paisa: 24000, payments: [{ method: "bank", amount_paisa: 24000 }] }));
  const ti = (await q(null, `select typed_price_paisa, line_paisa from public.sale_items where sale_id = $1`, [t.id]))[0];
  ok("typed price × qty", Number(ti.typed_price_paisa) === 12000 && Number(ti.line_paisa) === 24000, JSON.stringify(ti));
  await q("admin", `update public.company_settings set sales_vat_on = true where id`);
  const v = await sell(q, "manager", sale(sr, { lines: [{ variant_id: S2, qty: 1 }], expected_total_paisa: 15000, payments: [{ method: "cash", amount_paisa: 15000 }] }));
  const sv = (await q(null, `select vat_charged, vat_paisa from public.sales where id = $1`, [v.id]))[0];
  ok("both on: VAT inside Rs 150 = Rs 17.26", sv.vat_charged === true && Number(sv.vat_paisa) === 1726, JSON.stringify(sv));
  await q("admin", `update public.locations set vat_on = false where id = $1`, [sr.id]);
  const n = await sell(q, "manager", sale(sr, { lines: [{ variant_id: S2, qty: 1 }], expected_total_paisa: 15000, payments: [{ method: "cash", amount_paisa: 15000 }] }));
  ok("place switch off: no VAT", (await q(null, `select vat_charged from public.sales where id = $1`, [n.id]))[0].vat_charged === false);
});

await check("who reads which sales; counter_items()", async ({ q }) => {
  const { sr, early } = await counterSetup(q);
  await q(null, `insert into public.person_permissions (profile_id, permission_key, allowed) values ($1, 'sales.create', true)`, [U.store]);
  const mine = await sell(q, "store", sale(sr, { lines: [{ variant_id: S1, qty: 2 }], expected_total_paisa: 10000, payments: [{ method: "cash", amount_paisa: 10000 }] }));
  await sell(q, "manager", sale(sr));
  const storeSees = await q("store", `select id from public.sales`);
  ok("a seller reads only their own sale", storeSees.length === 1 && storeSees[0].id === mine.id, JSON.stringify(storeSees));
  ok("and only its items", (await q("store", `select id from public.sale_items`)).length === 1 && (await q("store", `select id from public.sale_payments`)).length === 1);
  ok("Cancel sales reads all (manager)", (await q("manager", `select id from public.sales`)).length === 2);
  ok("Super Admin reads all", (await q("admin", `select id from public.sales`)).length === 2);
  ok("accountant reads none", (await q("accountant", `select id from public.sales`)).length === 0);

  const items = await q("store", `select * from public.counter_items($1)`, [sr.id]);
  const s2 = items.find((i) => i.variant_id === S2);
  const s1 = items.find((i) => i.variant_id === S1);
  ok("priced sizes, with codes and prices", items.length === 2 && s2.variant_code && Number(s2.price_paisa) === 15000 && Number(s2.mrp_paisa) === 16000 && s2.qty_prices.length === 2, JSON.stringify(items));
  ok("loose stock at the place", Number(s1.loose_qty) === 18 && s1.batches.length === 0, JSON.stringify(s1));
  ok("batches with stock there (E1 sold out), earliest first, with seq", s2.batches.length === 2 && s2.batches[0].batch_no === "X1" && s2.batches[1].qty === 8
    && !s2.batches.some((b) => b.id === early) && s2.batches.every((b) => b.seq > 0 && /-B\d+$/.test(b.code)), JSON.stringify(s2.batches));
  ok("no cost in it", !("cost_paisa" in s2));
  ok("no Make sales: nothing", (await q("accountant", `select * from public.counter_items($1)`, [sr.id])).length === 0);
});

await check("sales are final; nobody writes them by hand", async ({ q, err }) => {
  const { sr } = await counterSetup(q);
  const r = await sell(q, "manager", sale(sr));
  const e1 = await err(null, `update public.sales set note = 'x' where id = $1`, [r.id]);
  ok("a sale can't change, even for the owner", /sale_is_final/.test(e1 ?? ""), e1);
  const e2 = await err(null, `delete from public.sale_items where sale_id = $1`, [r.id]);
  ok("items can't be deleted, even for the owner", /sale_is_final/.test(e2 ?? ""), e2);
  const e3 = await err("admin", `insert into public.sales (location_id, subtotal_paisa, total_paisa) values ($1, 0, 0)`, [sr.id]);
  ok("no sales by hand", /permission denied/.test(e3 ?? ""), e3);
  const e4 = await err("manager", `insert into public.stock_movements (location_id, variant_id, qty, kind) values ($1, $2, -1, 'sale')`, [sr.id, S1]);
  ok("no sale lines by hand", e4 !== null, e4);
  const e5 = await err(null, `insert into public.stock_movements (location_id, variant_id, qty, kind) values ($1, $2, -1, 'sale')`, [sr.id, S1]);
  ok("a sale line needs its sale item", /stock_movements_sale_check/.test(e5 ?? ""), e5);
  ok("cancelling once is the only change (for T23c)", (await err(null, `update public.sales set cancelled_at = now(), cancel_reason = 'Wrong' where id = $1`, [r.id])) === null);
  const e6 = await err(null, `update public.sales set cancelled_at = now(), cancel_reason = 'Again' where id = $1`, [r.id]);
  ok("and only once", /already_cancelled/.test(e6 ?? ""), e6);
});


// ---------------------------------------------------------------- T23c receipt, cancel_sale(), discount %, company details

const cancel = (err, who, id, reason = "Customer changed mind") => err(who, `select public.cancel_sale($1, $2)`, [id, reason]);

await check("cancel_sale(): the stock goes back to the same batches; the sale stays, marked", async ({ q, err }) => {
  const { sr, early } = await counterSetup(q);
  await q(null, `insert into public.stock_movements (location_id, variant_id, batch_id, qty, kind, reason) values ($1, $2, null, 2, 'in', null)`, [sr.id, S1]);
  const r = await sell(q, "manager", sale(sr, {
    lines: [{ variant_id: S2, qty: 5 }, { variant_id: S1, qty: 3 }], expected_total_paisa: 68000 + 15000,
    payments: [{ method: "cash", amount_paisa: 83000 }],
  }));
  const before = { e1: await pile(q, sr.id, S2, early), l1: await pile(q, sr.id, S2, B2), loose: await pile(q, sr.id, S1, null) };
  ok("sold: E1 0, L1 8, loose 19", before.e1 === 0 && before.l1 === 8 && before.loose === 19, JSON.stringify(before));
  ok("manager cancels with a reason", (await cancel(err, "manager", r.id, "  Wrong   item ")) === null);
  ok("E1 back to 3, L1 back to 10, loose back to 22", (await pile(q, sr.id, S2, early)) === 3 && (await pile(q, sr.id, S2, B2)) === 10 && (await pile(q, sr.id, S1, null)) === 22);
  const s = (await q(null, `select cancelled_at, cancelled_by, cancel_reason from public.sales where id = $1`, [r.id]))[0];
  ok("marked, with who and the tidy reason", s.cancelled_at && s.cancelled_by === U.manager && s.cancel_reason === "Wrong item", JSON.stringify(s));
  const back = await q(null, `select m.qty, m.kind, m.created_by, m.batch_id from public.stock_movements m join public.sale_items i on i.id = m.sale_item_id where i.sale_id = $1 and m.qty > 0`, [r.id]);
  ok("plus lines: kind sale, tied to the items, by the manager", back.length === 3 && back.every((l) => l.kind === "sale" && l.created_by === U.manager), JSON.stringify(back));
  const e1 = await cancel(err, "manager", r.id);
  ok("not twice", /already_cancelled/.test(e1 ?? ""), e1);
  ok("still 3 plus lines", (await q(null, `select count(*)::int as n from public.stock_movements m join public.sale_items i on i.id = m.sale_item_id where i.sale_id = $1 and m.qty > 0`, [r.id]))[0].n === 3);
  const log = await q(null, `select actor_id from public.audit_log where table_name = 'sales' and action = 'update' and row_key ->> 'id' = $1::text`, [r.id]);
  ok("the log names who cancelled", log.length === 1 && log[0].actor_id === U.manager, JSON.stringify(log));
  const list = await q("store", `select qty, sale_code from public.stock_movement_list(20, $1) where kind = 'sale' and qty > 0`, [sr.id]);
  ok("movement list shows the plus lines with the sale", list.length === 3 && list.every((l) => l.sale_code === r.code), JSON.stringify(list));
});

await check("cancel_sale() needs Cancel sales and a reason", async ({ q, err }) => {
  const { sr } = await counterSetup(q);
  await q(null, `insert into public.person_permissions (profile_id, permission_key, allowed) values ($1, 'sales.create', true)`, [U.store]);
  const r = await sell(q, "store", sale(sr, { lines: [{ variant_id: S1, qty: 2 }], expected_total_paisa: 10000, payments: [{ method: "cash", amount_paisa: 10000 }] }));
  const e1 = await cancel(err, "store", r.id);
  ok("a seller can't cancel their own sale without the permission", /not_allowed/.test(e1 ?? ""), e1);
  const e2 = await cancel(err, "accountant", r.id);
  ok("accountant can't", /not_allowed/.test(e2 ?? ""), e2);
  const e3 = await cancel(err, "manager", r.id, "   ");
  ok("an empty reason is refused", /bad_reason/.test(e3 ?? ""), e3);
  const e4 = await cancel(err, "manager", r.id, "x".repeat(301));
  ok("a long reason is refused", /bad_reason/.test(e4 ?? ""), e4);
  const e5 = await cancel(err, "manager", "00000000-0000-4000-8000-0000000000ff");
  ok("an unknown sale", /not_found/.test(e5 ?? ""), e5);
  ok("still not cancelled", (await q(null, `select cancelled_at from public.sales where id = $1`, [r.id]))[0].cancelled_at === null);
  ok("Super Admin can", (await cancel(err, "admin", r.id)) === null);
  ok("anon can't call it", (await q(null, `select has_function_privilege('anon', 'public.cancel_sale(uuid, text)', 'execute') as x`))[0].x === false);
  // Stock sold on and gone doesn't block a cancel: it only adds back.
  const r2 = await sell(q, "manager", sale(sr, { lines: [{ variant_id: S1, qty: 20 }], expected_total_paisa: 100000, payments: [{ method: "cash", amount_paisa: 100000 }] }));
  ok("the showroom's loose S1 is gone", (await pile(q, sr.id, S1, null)) === 0);
  ok("a cancel still works", (await cancel(err, "manager", r2.id)) === null && (await pile(q, sr.id, S1, null)) === 20);
});

await check("discount as a percent is kept and checked", async ({ q, err }) => {
  const { sr } = await counterSetup(q);
  const pct = (over) => sale(sr, { discount_paisa: 6800, discount_pct: 10, expected_total_paisa: 61200, payments: [{ method: "cash", amount_paisa: 61200 }], ...over });
  const r = await sell(q, "admin", pct({}));
  const s = (await q(null, `select discount_paisa, discount_pct from public.sales where id = $1`, [r.id]))[0];
  ok("10% of Rs 680 = Rs 68, kept", Number(s.discount_paisa) === 6800 && Number(s.discount_pct) === 10, JSON.stringify(s));
  const e1 = await trySell(err, "admin", pct({ discount_pct: 12 }));
  ok("a percent that isn't the amount", /bad_discount/.test(e1 ?? ""), e1);
  const e2 = await trySell(err, "admin", pct({ discount_pct: 101 }));
  ok("over 100%", /bad_discount/.test(e2 ?? ""), e2);
  const e3 = await trySell(err, "admin", pct({ discount_pct: 10.555 }));
  ok("three decimals", /bad_discount/.test(e3 ?? ""), e3);
  const e4 = await trySell(err, "admin", pct({ discount_pct: "10" }));
  ok("not a number", /bad_discount/.test(e4 ?? ""), e4);
  const half = await sell(q, "admin", sale(sr, { lines: [{ variant_id: S1, qty: 4 }], discount_paisa: 2500, discount_pct: 12.5, expected_total_paisa: 17500, payments: [{ method: "cash", amount_paisa: 17500 }] }));
  ok("12.5%", Number((await q(null, `select discount_pct from public.sales where id = $1`, [half.id]))[0].discount_pct) === 12.5);
  const rs = await sell(q, "admin", sale(sr, { lines: [{ variant_id: S1, qty: 2 }], discount_paisa: 3000, expected_total_paisa: 7000, payments: [{ method: "cash", amount_paisa: 7000 }] }));
  ok("a Rs discount keeps no percent", (await q(null, `select discount_pct from public.sales where id = $1`, [rs.id]))[0].discount_pct === null);
  const e5 = await trySell(err, "manager", pct({}));
  ok("still needs Give discounts", /no_discount/.test(e5 ?? ""), e5);
});

await check("company details: everyone reads, only Super Admin writes", async ({ q, err }) => {
  ok("Super Admin types them", (await err("admin", `update public.company_settings set company_name = 'Prem Udhyog', company_address = 'Butwal', company_phone = '071-540000', company_pan = '123456789' where id`)) === null);
  const row = (await q("store", `select company_name, company_phone, company_pan from public.company_settings`))[0];
  ok("anyone logged in reads them", row.company_name === "Prem Udhyog" && row.company_pan === "123456789", JSON.stringify(row));
  const changed = await q("manager", `update public.company_settings set company_name = 'X' where id returning id`);
  ok("a manager changes nothing", changed.length === 0);
  const e1 = await err("admin", `update public.company_settings set company_pan = '12345' where id`);
  ok("a PAN is 9 digits", e1 !== null, e1);
  const e2 = await err("admin", `update public.company_settings set company_name = '' where id`);
  ok("no empty name (null instead)", e2 !== null, e2);
});


// ---------------------------------------------------------------- T24 the sales dashboard: sales_summary(), two permissions

/** A sale written straight into the tables (as the owner), at a chosen moment. */
const rawSale = async (q, { at, by = U.manager, place, lines, discount = 0, vat = 0, pay = null, cancelled = false }) => {
  const subtotal = lines.reduce((s, l) => s + l.line, 0);
  const total = subtotal - discount;
  const s = (await q(null, `insert into public.sales (location_id, subtotal_paisa, discount_paisa, total_paisa, vat_charged, vat_paisa, sold_by, created_at, cancelled_at, cancel_reason)
    values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning id`,
    [place, subtotal, discount, total, vat > 0, vat, by, at, cancelled ? at : null, cancelled ? "Test" : null]))[0];
  for (const [i, l] of lines.entries()) {
    await q(null, `insert into public.sale_items (sale_id, variant_id, qty, price_paisa, line_paisa, sort) values ($1, $2, $3, $4, $5, $6)`,
      [s.id, l.variant, l.qty, Math.max(1, Math.round(l.line / l.qty)), l.line, i]);
  }
  for (const [method, amount] of Object.entries(pay ?? { cash: total })) {
    await q(null, `insert into public.sale_payments (sale_id, method, amount_paisa) values ($1, $2, $3)`, [s.id, method, amount]);
  }
  return s.id;
};
const summary = async (q, who, from, to = null, person = null, place = null, bucket = "day") =>
  (await q(who, `select public.sales_summary($1, $2, $3, $4, $5) as r`, [from, to, person, place, bucket]))[0].r;
const trySummary = (err, who, from, to = null, person = null, place = null, bucket = "day") =>
  err(who, `select public.sales_summary($1, $2, $3, $4, $5)`, [from, to, person, place, bucket]);
const grant = (q, who, key, allowed = true) =>
  q(null, `insert into public.person_permissions (profile_id, permission_key, allowed) values ($1, $2, $3)
    on conflict (profile_id, permission_key) do update set allowed = excluded.allowed`, [U[who], key, allowed]);

await check("the two new permissions: Phase 1, after Make sales; Manager has both", async ({ q }) => {
  const rows = await q(null, `select key, phase from public.permissions where key in ('sales.view_own', 'sales.view_all') order by sort`);
  ok("both Phase 1, own first", rows.map((r) => `${r.key}:${r.phase}`).join() === "sales.view_own:1,sales.view_all:1", JSON.stringify(rows));
  const has = async (who, key) => (await q(null, `select public.has_permission_for($1, $2) as v`, [U[who], key]))[0].v;
  ok("manager sees own and everyone's", (await has("manager", "sales.view_own")) && (await has("manager", "sales.view_all")));
  ok("storekeeper sees neither", !(await has("store", "sales.view_own")) && !(await has("store", "sales.view_all")));
  ok("Super Admin has both", (await has("admin", "sales.view_own")) && (await has("admin", "sales.view_all")));
  const roles = await q(null, `select r.name, rp.permission_key, rp.allowed from public.role_permissions rp join public.roles r on r.id = rp.role_id
    where rp.permission_key like 'sales.view_%' and rp.allowed order by r.name, rp.permission_key`);
  ok("own: Manager + Salesman; everyone's: Manager", roles.map((r) => `${r.name}:${r.permission_key}`).join() === "Manager:sales.view_all,Manager:sales.view_own,Salesman:sales.view_own", JSON.stringify(roles));
  ok("a row for every role", (await q(null, `select count(*)::int as n from public.role_permissions where permission_key like 'sales.view_%'`))[0].n === 12); // + Shop login (T56)
  ok("switch rows for everyone", (await q(null, `select count(*)::int as n from public.feature_switches where permission_key like 'sales.view_%' and is_on`))[0].n === 2);
});

await check("sales_summary(): totals, pieces, methods, top items, categories, people, places; cancelled left out", async ({ q }) => {
  const { wh, sr } = await places(q);
  const at = "2026-12-15T10:00:00+05:45";
  await rawSale(q, { at, place: sr.id, lines: [{ variant: S1, qty: 4, line: 20000 }, { variant: S2, qty: 1, line: 15000 }], discount: 5000, pay: { cash: 10000, esewa: 20000 } });
  await rawSale(q, { at, place: sr.id, lines: [{ variant: S2, qty: 5, line: 68000 }], pay: { khalti: 68000 } });
  await rawSale(q, { at, by: U.store, place: sr.id, lines: [{ variant: S1, qty: 1, line: 5000 }] });
  await rawSale(q, { at, by: U.store, place: wh.id, lines: [{ variant: S1, qty: 2, line: 10000 }], pay: { bank: 10000 } });
  await rawSale(q, { at, place: sr.id, lines: [{ variant: S2, qty: 9, line: 135000 }], cancelled: true });
  const r = await summary(q, "manager", "2026-12-15T00:00:00+05:45");
  ok("total Rs 1,13,000 (cancelled left out)", Number(r.total) === 113000, JSON.stringify(r));
  ok("4 bills, 1 cancelled", r.bills === 4 && r.cancelled === 1, `${r.bills} ${r.cancelled}`);
  ok("pieces 4 + 1 + 5 + 1 + 2 = 13", Number(r.pieces) === 13, r.pieces);
  ok("lines before discount", Number(r.lines_total) === 118000, r.lines_total);
  ok("methods add up to the total", Number(r.methods.cash) === 15000 && Number(r.methods.esewa) === 20000 && Number(r.methods.khalti) === 68000 && Number(r.methods.bank) === 10000, JSON.stringify(r.methods));
  ok("top: S2 (Rs 830, 6) then S1 (Rs 350, 7)", r.top.length === 2 && r.top[0].variant_id === S2 && Number(r.top[0].amount) === 83000 && Number(r.top[0].qty) === 6
    && r.top[1].variant_id === S1 && Number(r.top[1].qty) === 7 && r.top[0].product_name === "Harpic" && r.top[0].size === "1L", JSON.stringify(r.top));
  ok("one category with every line", r.categories.length === 1 && r.categories[0].name === "Cleaners" && Number(r.categories[0].amount) === 118000, JSON.stringify(r.categories));
  ok("people: Manager Rs 980 (2), Store Rs 150 (2)", r.people.length === 2 && r.people[0].id === U.manager && Number(r.people[0].total) === 98000 && r.people[0].bills === 2
    && r.people[0].name === "Manager" && r.people[1].id === U.store && Number(r.people[1].total) === 15000, JSON.stringify(r.people));
  ok("places: Showroom Rs 1,030, warehouse Rs 100", r.places.length === 2 && r.places[0].id === sr.id && Number(r.places[0].total) === 103000 && Number(r.places[1].total) === 10000, JSON.stringify(r.places));
  ok("no profit for a manager", r.profit === null && r.no_cost === null);
  const one = await summary(q, "manager", "2026-12-15T00:00:00+05:45", null, U.store, sr.id);
  ok("one person at one place", Number(one.total) === 5000 && one.bills === 1 && one.people === null, JSON.stringify(one));
  const none = await summary(q, "manager", "2027-01-01T00:00:00+05:45");
  ok("nothing yet: zeros and empty lists", Number(none.total) === 0 && none.bills === 0 && Number(none.pieces) === 0 && none.top.length === 0
    && Object.keys(none.methods).length === 0 && none.trend.length === 0 && none.people.length === 0, JSON.stringify(none));
});

await check("sales_summary(): period edges in Nepal time (Saturday night, a BS month's first day)", async ({ q }) => {
  const { sr } = await places(q);
  const line = (n) => [{ variant: S1, qty: 1, line: n }];
  // Sunday 2026-12-13 00:00 Nepal = 2026-12-12 18:15 UTC. Saturday 23:59:59 Nepal is the week before.
  await rawSale(q, { at: "2026-12-12T18:14:59Z", place: sr.id, lines: line(100) });
  await rawSale(q, { at: "2026-12-12T18:15:00Z", place: sr.id, lines: line(200) });
  await rawSale(q, { at: "2026-12-19T18:14:59Z", place: sr.id, lines: line(400) });
  await rawSale(q, { at: "2026-12-19T18:15:00Z", place: sr.id, lines: line(800) });
  const week = await summary(q, "manager", "2026-12-13T00:00:00+05:45", "2026-12-20T00:00:00+05:45");
  ok("this week: Sunday 00:00 to Saturday 23:59:59", Number(week.total) === 600 && week.bills === 2, JSON.stringify(week));
  const before = await summary(q, "manager", "2026-12-06T00:00:00+05:45", "2026-12-13T00:00:00+05:45");
  ok("Saturday 23:59:59 is last week", Number(before.total) === 100, before.total);
  ok("by day in Nepal time", JSON.stringify(week.trend.map((t) => [t.at, Number(t.total)])) === JSON.stringify([["2026-12-13", 200], ["2026-12-19", 400]]), JSON.stringify(week.trend));
  // Poush 1, 2083 = 2026-12-16 (a BS month's first day).
  await rawSale(q, { at: "2026-12-15T18:14:59Z", place: sr.id, lines: line(1600) });
  await rawSale(q, { at: "2026-12-15T18:15:00Z", place: sr.id, lines: line(3200) });
  const month = await summary(q, "manager", "2026-12-16T00:00:00+05:45");
  ok("this month: from the 1st, 00:00 Nepal", Number(month.total) === 3200 + 400 + 800, month.total);
  const hours = await summary(q, "manager", "2026-12-16T00:00:00+05:45", "2026-12-17T00:00:00+05:45", null, null, "hour");
  ok("by hour: 00 on the 16th", JSON.stringify(hours.trend.map((t) => [t.at, Number(t.total)])) === JSON.stringify([["2026-12-16T00", 3200]]), JSON.stringify(hours.trend));
  ok("all time", Number((await summary(q, "manager", null)).total) === 100 + 200 + 400 + 800 + 1600 + 3200);
});

await check("sales_summary(): who may see what", async ({ q, err }) => {
  const { sr } = await places(q);
  const at = "2026-12-15T10:00:00+05:45";
  await rawSale(q, { at, place: sr.id, lines: [{ variant: S1, qty: 1, line: 5000 }] });
  await rawSale(q, { at, by: U.store, place: sr.id, lines: [{ variant: S1, qty: 2, line: 10000 }] });
  const from = "2026-12-15T00:00:00+05:45";
  ok("storekeeper: not even their own", /not_allowed/.test((await trySummary(err, "store", from, null, U.store)) ?? ""));
  await grant(q, "store", "sales.view_own");
  ok("with See own sales: their own", Number((await summary(q, "store", from, null, U.store)).total) === 10000);
  ok("but not everyone's", /not_allowed/.test((await trySummary(err, "store", from)) ?? ""));
  ok("nor the manager's", /not_allowed/.test((await trySummary(err, "store", from, null, U.manager)) ?? ""));
  ok("own bills only, through RLS", (await q("store", `select count(*)::int as n from public.sales`))[0].n === 1);
  await grant(q, "store", "sales.view_all");
  ok("with See everyone's sales: everyone", Number((await summary(q, "store", from)).total) === 15000);
  ok("and the manager's", Number((await summary(q, "store", from, null, U.manager)).total) === 5000);
  ok("and reads everyone's bills", (await q("store", `select count(*)::int as n from public.sales`))[0].n === 2);
  await grant(q, "manager", "sales.view_all", false);
  ok("manager switched off: not everyone's", /not_allowed/.test((await trySummary(err, "manager", from)) ?? ""));
  ok("still their own", Number((await summary(q, "manager", from, null, U.manager)).total) === 5000);
  await q("admin", `update public.feature_switches set is_on = false where permission_key = 'sales.view_own'`);
  ok("own switched off for everyone: refused", /not_allowed/.test((await trySummary(err, "manager", from, null, U.manager)) ?? ""));
  ok("Super Admin is never switched off", Number((await summary(q, "admin", from)).total) === 15000);
  ok("accountant: nothing", /not_allowed/.test((await trySummary(err, "accountant", from, null, U.accountant)) ?? ""));
  ok("not logged in: refused", /not_allowed/.test((await trySummary(err, null, from)) ?? ""));
  ok("anon can't call it", (await q(null, `select has_function_privilege('anon', 'public.sales_summary(timestamptz, timestamptz, uuid, uuid, text)', 'execute') as x`))[0].x === false);
  ok("a bad bucket", /bad_bucket/.test((await trySummary(err, "admin", from, null, null, null, "week")) ?? ""));
});

await check("sales_summary(): profit for Super Admin only, after discount and VAT, at today's cost", async ({ q }) => {
  const { sr } = await places(q);
  await q("admin", `insert into public.product_costs (variant_id, cost_paisa) values ($1, 3000)`, [S1]);
  const at = "2026-12-15T10:00:00+05:45";
  // 2 × S1 for Rs 100, Rs 10 off: brings in Rs 90; cost Rs 60 → Rs 30.
  await rawSale(q, { at, place: sr.id, lines: [{ variant: S1, qty: 2, line: 10000 }], discount: 1000 });
  // 2 × S1 for Rs 113 with Rs 13 VAT inside: brings in Rs 100; cost Rs 60 → Rs 40.
  await rawSale(q, { at: "2026-12-16T10:00:00+05:45", place: sr.id, lines: [{ variant: S1, qty: 2, line: 11300 }], vat: 1300 });
  // S2 has no cost: left out, counted.
  await rawSale(q, { at, place: sr.id, lines: [{ variant: S2, qty: 1, line: 15000 }] });
  const r = await summary(q, "admin", "2026-12-15T00:00:00+05:45");
  ok("profit Rs 70", Number(r.profit) === 7000, JSON.stringify(r));
  ok("one line without a cost", r.no_cost === 1, r.no_cost);
  ok("profit by day", JSON.stringify(r.trend.map((t) => [t.at, Number(t.profit)])) === JSON.stringify([["2026-12-15", 3000], ["2026-12-16", 4000]]), JSON.stringify(r.trend));
  const m = await summary(q, "manager", "2026-12-15T00:00:00+05:45");
  ok("a manager gets no profit anywhere", m.profit === null && m.no_cost === null && m.trend.every((t) => t.profit === null), JSON.stringify(m.trend));
});

// ---------------------------------------------------------------- T25 alerts in the bell: stock_alerts, alerts_for(), my_alerts(), mark_alerts_read()

const alerts = async (q, who, at = new Date().toISOString(), kind = null) =>
  (await q(null, `select * from public.alerts_for($1, $2)`, [U[who], at])).filter((a) => !kind || kind.includes(a.kind));
const moveOut = (q, who, p) => q(who, `select public.move_stock($1::jsonb) as r`, [JSON.stringify({ kind: "out", reason: "given", ...p })]);

await check("a size going low at the showroom: one alert, not one per sale; it clears; a second time is a new alert", async ({ q }) => {
  const { sr } = await places(q);
  const at = { location_id: sr.id, variant_id: S1 };
  const here = async () => (await alerts(q, "manager", undefined, ["low", "out"])).filter((a) => a.location_id === sr.id && a.variant_id === S1);
  await moveIn(q, "manager", { ...at, qty: 12 });
  ok("12 on hand, level 10: no alert", (await here()).length === 0);
  await moveOut(q, "manager", { ...at, qty: 3 });
  const first = await here();
  ok("9 left: one low alert", first.length === 1 && first[0].kind === "low" && Number(first[0].on_hand) === 9 && first[0].low_stock_at === 10, JSON.stringify(first));
  ok("named and placed", first[0].product_name === "Harpic" && first[0].size === "500ml" && first[0].location_name === sr.name && first[0].product_id === prod);
  await moveOut(q, "manager", { ...at, qty: 1 });
  await moveOut(q, "manager", { ...at, qty: 2 });
  const still = await here();
  ok("two more sales: still one alert, same key, 6 left", still.length === 1 && still[0].key === first[0].key && Number(still[0].on_hand) === 6, JSON.stringify(still));
  await moveOut(q, "manager", { ...at, qty: 6 });
  const out = await here();
  ok("0 left: out of stock instead of low", out.length === 1 && out[0].kind === "out" && out[0].key.startsWith("stock:out:"), JSON.stringify(out));
  await moveIn(q, "manager", { ...at, qty: 20 });
  ok("back above its level: cleared", (await here()).length === 0);
  ok("the state row is gone too", (await q(null, `select count(*)::int as n from public.stock_alerts where location_id = $1 and variant_id = $2`, [sr.id, S1]))[0].n === 0);
  await moveOut(q, "manager", { ...at, qty: 15 });
  const again = await here();
  ok("low again later: a new alert (new key)", again.length === 1 && again[0].kind === "low" && again[0].key !== first[0].key, JSON.stringify(again));
  const wh = (await alerts(q, "manager", undefined, ["low", "out"])).filter((a) => a.variant_id === S1 && a.location_id !== sr.id);
  ok("the warehouse (never had S1) has no alert", wh.length === 0, JSON.stringify(wh));
});

await check("a transfer and a new \"Low stock at\" work the alert out again", async ({ q }) => {
  const { wh, sr } = await places(q);
  await moveIn(q, "manager", { location_id: wh.id, variant_id: S1, qty: 15 });
  await transfer(q, "manager", { from_location_id: wh.id, to_location_id: sr.id, items: [{ variant_id: S1, qty: 8 }] });
  const both = (await alerts(q, "manager", undefined, ["low", "out"])).filter((a) => a.variant_id === S1);
  ok("both places low after the transfer (7 and 8)", both.length === 2 && both.every((a) => a.kind === "low"), JSON.stringify(both));
  await q(null, `update public.product_variants set low_stock_at = 5 where id = $1`, [S1]);
  ok("level 5: both cleared", (await alerts(q, "manager", undefined, ["low", "out"])).filter((a) => a.variant_id === S1).length === 0);
  await q(null, `update public.product_variants set low_stock_at = 7 where id = $1`, [S1]);
  const one = (await alerts(q, "manager", undefined, ["low", "out"])).filter((a) => a.variant_id === S1);
  ok("level 7: only the warehouse (7 ≤ 7)", one.length === 1 && one[0].location_id === wh.id, JSON.stringify(one));
  await q(null, `update public.product_variants set low_stock_at = 0 where id = $1`, [S1]);
  ok("level 0: never low", (await alerts(q, "manager", undefined, ["low", "out"])).filter((a) => a.variant_id === S1).length === 0);
});

await check("stock alerts: who sees them; a switched-off login sees nothing", async ({ q, err }) => {
  const { sr } = await places(q);
  await moveIn(q, "manager", { location_id: sr.id, variant_id: S1, qty: 4 });
  const has = async (who) => (await alerts(q, who, undefined, ["low", "out"])).some((a) => a.variant_id === S1);
  ok("Super Admin, manager, storekeeper and accountant (See stock) see it",
    (await has("admin")) && (await has("manager")) && (await has("store")) && (await has("accountant")));
  await grant(q, "accountant", "stock.view", false);
  ok("accountant switched off: none", !(await has("accountant")));
  await grant(q, "store", "stock.view", false);
  ok("storekeeper with Move stock only: still sees it", await has("store"));
  await grant(q, "store", "stock.move", false);
  ok("storekeeper without either: none", !(await has("store")));
  await q(null, `update public.profiles set is_active = false where id = $1`, [U.manager]);
  ok("a switched-off login: nothing at all", (await alerts(q, "manager")).length === 0);
  ok("people can't read the state table", /permission|42501/.test((await err("admin", `select count(*) from public.stock_alerts`)) ?? ""));
});

await check("expiry alerts: soon from the warning day, expired after the date, only with stock, only with See expiry alerts", async ({ q }) => {
  const { wh } = await places(q);
  await moveIn(q, "manager", { location_id: wh.id, variant_id: S2, batch_id: B2, qty: 50 });
  const exp = (who, at) => alerts(q, who, at, ["soon", "expired"]);
  ok("60 days ahead (warning 30): none", (await exp("admin", "2027-05-01T12:00:00+05:45")).length === 0);
  ok("31 days ahead: none", (await exp("admin", "2027-05-30T23:59:00+05:45")).length === 0);
  const soon = await exp("admin", "2027-05-31T00:00:00+05:45");
  ok("30 days ahead: expiring soon", soon.length === 1 && soon[0].kind === "soon" && soon[0].batch_id === B2 && soon[0].key === `expiry:soon:${B2}`
    && Number(soon[0].on_hand) === 50 && soon[0].batch_no === "L1" && soon[0].size === "1L", JSON.stringify(soon));
  ok("since the warning day, 00:00 Nepal", new Date(soon[0].since).toISOString() === "2027-05-30T18:15:00.000Z", soon[0].since);
  ok("its last day is still soon", (await exp("admin", "2027-06-30T23:59:59+05:45"))[0]?.kind === "soon");
  const gone = await exp("admin", "2027-07-01T00:00:00+05:45");
  ok("the day after: expired, a new key", gone.length === 1 && gone[0].kind === "expired" && gone[0].key === `expiry:expired:${B2}`, JSON.stringify(gone));
  ok("since the day after, 00:00 Nepal", new Date(gone[0].since).toISOString() === "2027-06-30T18:15:00.000Z", gone[0].since);
  ok("a salesman-like accountant without See expiry alerts: none", (await exp("accountant", "2027-07-01T00:00:00+05:45")).length === 0);
  ok("storekeeper (See expiry alerts): sees it", (await exp("store", "2027-07-01T00:00:00+05:45")).length === 1);
  await moveOut(q, "manager", { location_id: wh.id, variant_id: S2, batch_id: B2, qty: 50 });
  ok("no stock left in the batch: gone", (await exp("admin", "2027-07-01T00:00:00+05:45")).length === 0);
});

await check("daily sales summary: next morning by default, or Prem Sir's time; 30 days; cancelled left out", async ({ q }) => {
  const { wh, sr } = await places(q);
  const at = "2026-12-15T10:00:00+05:45";
  await rawSale(q, { at, place: sr.id, lines: [{ variant: S1, qty: 4, line: 20000 }, { variant: S2, qty: 1, line: 15000 }] });
  await rawSale(q, { at: "2026-12-15T21:00:00+05:45", by: U.store, place: sr.id, lines: [{ variant: S1, qty: 2, line: 10000 }] });
  await rawSale(q, { at, place: sr.id, lines: [{ variant: S2, qty: 9, line: 135000 }], cancelled: true });
  await rawSale(q, { at, place: wh.id, lines: [{ variant: S1, qty: 1, line: 5000 }] });
  const day = (who, when) => alerts(q, who, when, ["sales"]);
  ok("the same evening: not yet", (await day("admin", "2026-12-15T23:59:59+05:45")).length === 0);
  const next = await day("admin", "2026-12-16T00:00:00+05:45");
  const s = next.find((a) => a.location_id === sr.id);
  ok("next morning: one per place that sold", next.length === 2, JSON.stringify(next));
  ok("Showroom: 2 bills, Rs 450, 7 pieces (cancelled left out)", s && s.bills === 2 && Number(s.total_paisa) === 45000 && Number(s.pieces) === 7, JSON.stringify(s));
  ok("key and day", s.key === `sales:${sr.id}:2026-12-15` && new Date(s.since).toISOString() === "2026-12-15T18:15:00.000Z", `${s.key} ${s.since}`);
  ok("no cost or profit anywhere", !Object.keys(s).some((k) => /cost|profit/.test(k)));
  ok("manager (See everyone's sales) gets the same", (await day("manager", "2026-12-16T00:00:00+05:45")).length === 2);
  const own = await day("store", "2026-12-16T00:00:00+05:45");
  ok("storekeeper without sales permissions: none", own.length === 0, JSON.stringify(own));
  await grant(q, "store", "sales.view_own");
  const mine = await day("store", "2026-12-16T00:00:00+05:45");
  ok("with See own sales: their own day only", mine.length === 1 && mine[0].key === `mysales:${sr.id}:2026-12-15` && mine[0].bills === 1 && Number(mine[0].total_paisa) === 10000, JSON.stringify(mine));
  ok("accountant: none", (await day("accountant", "2026-12-16T00:00:00+05:45")).length === 0);
  ok("still there 30 days on", (await day("admin", "2027-01-14T12:00:00+05:45")).length === 2);
  ok("gone after 30 days", (await day("admin", "2027-01-15T00:00:00+05:45")).length === 0);

  await q("manager", `update public.company_settings set sales_alert_at = '20:00' where id`);
  ok("a manager's change does nothing (Super Admin only)", (await q(null, `select sales_alert_at from public.company_settings`))[0].sales_alert_at === null);
  await q("admin", `update public.company_settings set sales_alert_at = '20:00' where id`);
  ok("the time change is logged", (await q(null, `select count(*)::int as n from public.audit_log where table_name = 'company_settings' and (new_values ->> 'sales_alert_at') = '20:00:00'`))[0].n >= 1);
  ok("at 19:59: not yet", (await day("admin", "2026-12-15T19:59:59+05:45")).length === 0);
  const eight = (await day("admin", "2026-12-15T20:00:00+05:45")).find((a) => a.location_id === sr.id);
  ok("at 20:00: today's so far (1 bill)", eight && eight.bills === 1 && Number(eight.total_paisa) === 35000, JSON.stringify(eight));
  const later = (await day("admin", "2026-12-15T22:00:00+05:45")).find((a) => a.location_id === sr.id);
  ok("a later sale is counted in, same key", later.bills === 2 && later.key === eight.key, JSON.stringify(later));
});

await check("read / unread per person; my_alerts() and mark_alerts_read() for the caller only", async ({ q, err }) => {
  const { sr } = await places(q);
  await moveIn(q, "manager", { location_id: sr.id, variant_id: S1, qty: 3 });
  const mine = await q("store", `select * from public.my_alerts()`);
  const key = mine.find((a) => a.variant_id === S1)?.key;
  ok("my_alerts(): the caller's, unread", key && mine.every((a) => a.is_read === false), JSON.stringify(mine));
  ok("mark read: 1 new", (await q("store", `select public.mark_alerts_read($1) as n`, [[key]]))[0].n === 1);
  ok("again: 0 new", (await q("store", `select public.mark_alerts_read($1) as n`, [[key, key]]))[0].n === 0);
  ok("read for the storekeeper", (await q("store", `select * from public.my_alerts()`)).find((a) => a.key === key).is_read === true);
  ok("still unread for the manager", (await q("manager", `select * from public.my_alerts()`)).find((a) => a.key === key).is_read === false);
  ok("each reads only their own rows", (await q("manager", `select count(*)::int as n from public.alert_reads`))[0].n === 0);
  ok("can't mark for someone else", /row-level|42501|permission/.test((await err("manager", `insert into public.alert_reads (profile_id, alert_key) values ($1, 'x')`, [U.store])) ?? ""));
  ok("can't change or delete a read", /permission|42501/.test((await err("store", `delete from public.alert_reads`)) ?? "")
    && /permission|42501/.test((await err("store", `update public.alert_reads set read_at = now()`)) ?? ""));
  ok("not logged in: refused", /not_allowed/.test((await err(null, `select public.mark_alerts_read(array['x'])`)) ?? ""));
  ok("alerts_for() isn't for the app", /permission|42501/.test((await err("store", `select * from public.alerts_for($1, now())`, [U.manager])) ?? ""));
  ok("nor the state refresh", /permission|42501/.test((await err("store", `select public.refresh_stock_alert($1, $2)`, [sr.id, S1])) ?? ""));
  ok("anon can't call my_alerts", (await q(null, `select has_function_privilege('anon', 'public.my_alerts()', 'execute') as x`))[0].x === false);
});

// ---------------------------------------------------------------- T14 write-offs: request_write_off(), decide_write_off(), withdraw_write_off()

let photoN = 0;
const woPhoto = async (q) => {
  const name = `test/${++photoN}.webp`;
  await q(null, `insert into storage.objects (bucket_id, name) values ('write-off-photos', $1)`, [name]);
  return name;
};
const askWO = async (q, who, p) => (await q(who, `select public.request_write_off($1::jsonb) as r`, [JSON.stringify(p)]))[0].r;
const tryWO = (err, who, p) => err(who, `select public.request_write_off($1::jsonb)`, [JSON.stringify(p)]);
const decideWO = async (q, who, id, approve, note = null) =>
  (await q(who, `select public.decide_write_off($1, $2, $3) as r`, [id, approve, note]))[0].r;
const tryDecide = (err, who, id, approve, note = null) => err(who, `select public.decide_write_off($1, $2, $3)`, [id, approve, note]);
const woRow = async (q, id) => (await q(null, `select * from public.write_offs where id = $1`, [id]))[0];

await check("write-offs: a storekeeper asks with a reason and a photo; it waits; stock doesn't move", async ({ q, err }) => {
  const { wh } = await places(q);
  await moveIn(q, "manager", { location_id: wh.id, variant_id: S1, qty: 20 });
  const base = { location_id: wh.id, variant_id: S1, qty: 4, reason: "damaged", photo_path: await woPhoto(q) };
  const r = await askWO(q, "store", base);
  ok("waiting, code WO0001", r.status === "pending" && r.code === "WO0001", JSON.stringify(r));
  ok("stock not moved", (await pile(q, wh.id, S1, null)) === 20);
  const row = await woRow(q, r.id);
  ok("who and when", row.requested_by === U.store && row.decided_at === null && row.reason === "damaged" && row.qty === 4);
  ok("no ledger line yet", (await q(null, `select count(*)::int as n from public.stock_movements where write_off_id = $1`, [r.id]))[0].n === 0);

  ok("no photo: refused", /no_photo/.test((await tryWO(err, "store", { ...base, photo_path: null })) ?? ""));
  ok("a photo that isn't in the bucket: refused", /no_photo/.test((await tryWO(err, "store", { ...base, photo_path: "made/up.webp" })) ?? ""));
  ok("a bad reason", /bad_reason/.test((await tryWO(err, "store", { ...base, reason: "sold" })) ?? ""));
  ok("no reason", /bad_reason/.test((await tryWO(err, "store", { ...base, reason: null })) ?? ""));
  ok("Other needs a note", /need_note/.test((await tryWO(err, "store", { ...base, reason: "other", note: "  " })) ?? ""));
  ok("Other with a note is fine", (await askWO(q, "store", { ...base, qty: 1, reason: "other", note: "Rats  got in" })).status === "pending");
  ok("note tidied", (await q(null, `select note from public.write_offs where reason = 'other'`))[0].note === "Rats got in");
  ok("qty 0", /bad_qty/.test((await tryWO(err, "store", { ...base, qty: 0 })) ?? ""));
  ok("qty 1.5", /bad_qty/.test((await tryWO(err, "store", { ...base, qty: 1.5 })) ?? ""));
  ok("qty as text", /bad_qty/.test((await tryWO(err, "store", { ...base, qty: "3" })) ?? ""));
  const more = await tryWO(err, "store", { ...base, qty: 16 });
  ok("more than is left after the waiting ones (20 − 5): not_enough", /not_enough/.test(more ?? ""), more);
  ok("15 more is still fine", (await askWO(q, "store", { ...base, qty: 15 })).status === "pending");
  ok("the pile is now fully spoken for", /not_enough/.test((await tryWO(err, "store", { ...base, qty: 1 })) ?? ""));
  ok("a batch of another size", /batch_mismatch/.test((await tryWO(err, "store", { ...base, batch_id: B2 })) ?? ""));
  ok("an empty pile (S2, no stock)", /not_enough/.test((await tryWO(err, "store", { ...base, variant_id: S2, batch_id: B2 })) ?? ""));
  ok("no place", /location_deleted/.test((await tryWO(err, "store", { ...base, location_id: null })) ?? ""));
  ok("accountant (no Ask for write-offs): refused", /not_allowed|42501/.test((await tryWO(err, "accountant", base)) ?? ""));
  ok("not logged in: refused", /not_allowed|42501/.test((await tryWO(err, null, base)) ?? ""));
  ok("anon can't call it", (await q(null, `select has_function_privilege('anon', 'public.request_write_off(jsonb)', 'execute') as x`))[0].x === false);
});

await check("approve: the stock goes out on one write_off line; refuse needs a note; decided only once", async ({ q, err }) => {
  const { wh } = await places(q);
  await moveIn(q, "manager", { location_id: wh.id, variant_id: S2, batch_id: B2, qty: 20 });
  const ask = async (qty) => askWO(q, "store", { location_id: wh.id, variant_id: S2, batch_id: B2, qty, reason: "expired", photo_path: await woPhoto(q) });
  const a = await ask(6);
  const d = await decideWO(q, "admin", a.id, true);
  ok("approved", d.status === "approved" && d.code === a.code, JSON.stringify(d));
  ok("14 left in the batch", (await pile(q, wh.id, S2, B2)) === 14);
  const lines = await q(null, `select * from public.stock_movements where write_off_id = $1`, [a.id]);
  ok("one line, kind write_off, −6, same batch, no reason", lines.length === 1 && lines[0].kind === "write_off" && lines[0].qty === -6
    && lines[0].batch_id === B2 && lines[0].reason === null && lines[0].created_by === U.admin, JSON.stringify(lines));
  const row = await woRow(q, a.id);
  ok("decided by Prem Sir", row.status === "approved" && row.decided_by === U.admin && row.decided_at !== null);
  ok("again: already decided", /already_decided/.test((await tryDecide(err, "admin", a.id, true)) ?? ""));
  ok("refusing it now: already decided", /already_decided/.test((await tryDecide(err, "admin", a.id, false, "No")) ?? ""));
  const list = await q("manager", `select * from public.stock_movement_list(10, $1)`, [wh.id]);
  ok("the stock list names it", list.some((m) => m.write_off_id === a.id && m.write_off_code === a.code), JSON.stringify(list.map((m) => m.write_off_code)));

  const b = await ask(3);
  ok("refuse without a note", /need_note/.test((await tryDecide(err, "admin", b.id, false, " ")) ?? ""));
  ok("refused with a note", (await decideWO(q, "admin", b.id, false, "Not  expired yet")).status === "refused");
  const rb = await woRow(q, b.id);
  ok("note kept (tidied), stock unchanged", rb.decision_note === "Not expired yet" && (await pile(q, wh.id, S2, B2)) === 14);
  ok("no line for a refused one", (await q(null, `select count(*)::int as n from public.stock_movements where write_off_id = $1`, [b.id]))[0].n === 0);
  ok("a decision of null", /bad_decision/.test((await tryDecide(err, "admin", (await ask(1)).id, null)) ?? ""));
  ok("not found", /not_found/.test((await tryDecide(err, "admin", "00000000-0000-4000-8000-0000000000ff", true)) ?? ""));
});

await check("approve is refused if the stock went since; withdraw by the one who asked", async ({ q, err }) => {
  const { wh } = await places(q);
  await moveIn(q, "manager", { location_id: wh.id, variant_id: S1, qty: 10 });
  const a = await askWO(q, "store", { location_id: wh.id, variant_id: S1, qty: 8, reason: "lost", photo_path: await woPhoto(q) });
  await moveOut(q, "manager", { location_id: wh.id, variant_id: S1, qty: 5 });
  const gone = await tryDecide(err, "admin", a.id, true);
  ok("5 left, 8 to write off: not_enough", /not_enough/.test(gone ?? ""), gone);
  ok("still waiting", (await woRow(q, a.id)).status === "pending");
  ok("someone else can't withdraw it", /not_yours/.test((await err("manager", `select public.withdraw_write_off($1)`, [a.id])) ?? ""));
  ok("not even Prem Sir", /not_yours/.test((await err("admin", `select public.withdraw_write_off($1)`, [a.id])) ?? ""));
  await q("store", `select public.withdraw_write_off($1)`, [a.id]);
  const row = await woRow(q, a.id);
  ok("withdrawn by the storekeeper", row.status === "withdrawn" && row.decided_by === U.store && row.decided_at !== null);
  ok("then it can't be approved", /already_decided/.test((await tryDecide(err, "admin", a.id, true)) ?? ""));
  ok("nor withdrawn again", /already_decided/.test((await err("store", `select public.withdraw_write_off($1)`, [a.id])) ?? ""));
  ok("a withdrawn one doesn't hold stock", (await askWO(q, "store", { location_id: wh.id, variant_id: S1, qty: 5, reason: "lost", photo_path: await woPhoto(q) })).status === "pending");
});

await check("who approves: Super Admin, or someone given Approve write-offs, never their own", async ({ q, err }) => {
  const { wh } = await places(q);
  await moveIn(q, "manager", { location_id: wh.id, variant_id: S1, qty: 30 });
  const ask = async (who, qty = 2) => askWO(q, who, { location_id: wh.id, variant_id: S1, qty, reason: "damaged", photo_path: await woPhoto(q) });
  const a = await ask("store");
  ok("a manager can't (nobody has it by default)", /not_allowed|42501/.test((await tryDecide(err, "manager", a.id, true)) ?? ""));
  ok("nor the one who asked", /not_allowed|42501/.test((await tryDecide(err, "store", a.id, true)) ?? ""));
  ok("Approve write-offs: off for every role", (await q(null, `select count(*)::int as n from public.role_permissions where permission_key = 'writeoffs.approve' and allowed`))[0].n === 0);
  await grant(q, "manager", "writeoffs.approve");
  ok("given to the manager: approves the storekeeper's", (await decideWO(q, "manager", a.id, true)).status === "approved");
  ok("decided by the manager", (await woRow(q, a.id)).decided_by === U.manager);
  const own = await ask("manager");
  ok("but not their own", /own_request/.test((await tryDecide(err, "manager", own.id, true)) ?? ""));
  ok("Prem Sir decides that one", (await decideWO(q, "admin", own.id, false, "Count again")).status === "refused");
  await q("admin", `update public.feature_switches set is_on = false where permission_key = 'writeoffs.approve'`);
  const b = await ask("store");
  ok("switched off for everyone: the manager can't", /not_allowed|42501/.test((await tryDecide(err, "manager", b.id, true)) ?? ""));
  ok("Prem Sir still can", (await decideWO(q, "admin", b.id, true)).status === "approved");
  ok("anon can't decide", (await q(null, `select has_function_privilege('anon', 'public.decide_write_off(uuid, boolean, text)', 'execute') as x`))[0].x === false);
});

await check("Prem Sir's own write-offs are approved at once", async ({ q }) => {
  const { wh } = await places(q);
  await moveIn(q, "manager", { location_id: wh.id, variant_id: S1, qty: 9 });
  const r = await askWO(q, "admin", { location_id: wh.id, variant_id: S1, qty: 9, reason: "damaged", photo_path: await woPhoto(q) });
  ok("approved straight away", r.status === "approved", JSON.stringify(r));
  const row = await woRow(q, r.id);
  ok("asked and decided by him, at once", row.requested_by === U.admin && row.decided_by === U.admin && row.decided_at !== null);
  ok("stock gone", (await pile(q, wh.id, S1, null)) === 0);
  ok("one ledger line", (await q(null, `select count(*)::int as n from public.stock_movements where write_off_id = $1`, [r.id]))[0].n === 1);
  ok("and the bell knows the size is out", (await q(null, `select state from public.stock_alerts where location_id = $1 and variant_id = $2`, [wh.id, S1]))[0]?.state === "out");
});

await check("write-offs are final: no edits, deletes or direct writes, even by the owner; logged", async ({ q, err }) => {
  const { wh } = await places(q);
  await moveIn(q, "manager", { location_id: wh.id, variant_id: S1, qty: 10 });
  const a = await askWO(q, "store", { location_id: wh.id, variant_id: S1, qty: 2, reason: "damaged", photo_path: await woPhoto(q) });
  ok("people can't update", /permission|42501/.test((await err("admin", `update public.write_offs set qty = 1`)) ?? ""));
  ok("people can't insert", /permission|42501/.test((await err("store", `insert into public.write_offs (location_id, variant_id, qty, reason, photo_path) values ($1, $2, 1, 'damaged', 'x')`, [wh.id, S1])) ?? ""));
  ok("the owner can't change the qty", /write_off_is_final/.test((await err(null, `update public.write_offs set qty = 1 where id = $1`, [a.id])) ?? ""));
  ok("nor approve and change the qty together", /write_off_is_final/.test((await err(null, `update public.write_offs set qty = 1, status = 'refused', decided_at = now(), decision_note = 'x' where id = $1`, [a.id])) ?? ""));
  ok("nor delete", /write_off_is_final/.test((await err(null, `delete from public.write_offs where id = $1`, [a.id])) ?? ""));
  ok("nor truncate", /stock_ledger_is_final|final/.test((await err(null, `truncate public.write_offs cascade`)) ?? ""));
  ok("people can't add a write_off ledger line", /row-level|42501|permission/.test((await err("manager", `insert into public.stock_movements (location_id, variant_id, qty, kind) values ($1, $2, -1, 'write_off')`, [wh.id, S1])) ?? ""));
  ok("a write_off line needs its write-off", /check/.test((await err(null, `insert into public.stock_movements (location_id, variant_id, qty, kind) values ($1, $2, -1, 'write_off')`, [wh.id, S1])) ?? ""));
  await decideWO(q, "admin", a.id, true);
  ok("a second line for the same write-off", /duplicate|unique/.test((await err(null, `insert into public.stock_movements (location_id, variant_id, qty, kind, write_off_id) values ($1, $2, -1, 'write_off', $3)`, [wh.id, S1, a.id])) ?? ""));
  const log = await q(null, `select action from public.audit_log where table_name = 'write_offs' and row_key ->> 'id' = $1 order by id`, [a.id]);
  ok("asked and approved are in the change log", log.length === 2, JSON.stringify(log));
});

await check("who reads write-offs and the piles to pick from", async ({ q }) => {
  const { wh } = await places(q);
  await moveIn(q, "manager", { location_id: wh.id, variant_id: S1, qty: 10 });
  await moveIn(q, "manager", { location_id: wh.id, variant_id: S2, batch_id: B2, qty: 5 });
  const a = await askWO(q, "store", { location_id: wh.id, variant_id: S1, qty: 3, reason: "damaged", photo_path: await woPhoto(q) });
  const list = async (who) => q(who, `select * from public.write_off_list(50)`);
  const mine = (await list("store")).find((w) => w.id === a.id);
  ok("the list names everything", mine && mine.product_name === "Harpic" && mine.size === "500ml" && mine.location_name === wh.name
    && mine.requested_by_name === "Store" && mine.status === "pending" && mine.photo_path.startsWith("test/"), JSON.stringify(mine));
  ok("manager (Ask for write-offs) sees it", (await list("manager")).length === 1);
  ok("Prem Sir sees it", (await list("admin")).length === 1);
  ok("accountant sees none", (await list("accountant")).length === 0);
  ok("nor through the table", (await q("accountant", `select count(*)::int as n from public.write_offs`))[0].n === 0);
  await grant(q, "store", "stock.adjust", false);
  ok("the storekeeper without it: still their own", (await list("store")).length === 1);
  await grant(q, "accountant", "writeoffs.approve");
  ok("accountant given Approve write-offs: sees it", (await list("accountant")).length === 1);
  ok("one by id", (await q("admin", `select * from public.write_off_list(50, $1)`, [a.id])).length === 1);

  const piles = await q("manager", `select * from public.write_off_piles($1)`, [wh.id]);
  const s1 = piles.find((p) => p.variant_id === S1);
  const s2 = piles.find((p) => p.variant_id === S2);
  ok("piles with stock: S1 (10, 3 waiting) and S2 batch L1 (5)", piles.length === 2 && Number(s1.qty) === 10 && Number(s1.waiting) === 3
    && s2.batch_id === B2 && s2.batch_no === "L1" && Number(s2.qty) === 5 && Number(s2.waiting) === 0, JSON.stringify(piles));
  ok("none for someone without Ask for write-offs", (await q("store", `select * from public.write_off_piles($1)`, [wh.id])).length === 0);
});

await check("the bell: a waiting write-off for those who approve, not their own; gone once decided", async ({ q }) => {
  const { wh } = await places(q);
  await moveIn(q, "manager", { location_id: wh.id, variant_id: S2, batch_id: B2, qty: 10 });
  const a = await askWO(q, "store", { location_id: wh.id, variant_id: S2, batch_id: B2, qty: 4, reason: "expired", photo_path: await woPhoto(q) });
  const wo = async (who) => alerts(q, who, undefined, ["writeoff"]);
  const mine = await wo("admin");
  ok("Prem Sir: one alert", mine.length === 1 && mine[0].key === `writeoff:${a.id}` && mine[0].ref_id === a.id && mine[0].ref_code === a.code
    && Number(mine[0].pieces) === 4 && mine[0].detail === "expired" && mine[0].batch_no === "L1" && mine[0].location_name === wh.name
    && mine[0].product_name === "Harpic" && mine[0].size === "1L", JSON.stringify(mine));
  ok("no cost in it", !Object.keys(mine[0]).some((k) => /cost|profit/.test(k)));
  ok("the storekeeper who asked: none", (await wo("store")).length === 0);
  ok("a manager without Approve write-offs: none", (await wo("manager")).length === 0);
  await grant(q, "manager", "writeoffs.approve");
  ok("given it: one", (await wo("manager")).length === 1);
  const own = await askWO(q, "manager", { location_id: wh.id, variant_id: S2, batch_id: B2, qty: 1, reason: "damaged", photo_path: await woPhoto(q) });
  ok("never their own", (await wo("manager")).every((x) => x.ref_id !== own.id));
  ok("Prem Sir sees both", (await wo("admin")).length === 2);
  ok("in my_alerts() too", (await q("admin", `select * from public.my_alerts() where kind = 'writeoff'`)).length === 2);
  await decideWO(q, "admin", a.id, true);
  ok("decided: gone from the bell", (await wo("admin")).every((x) => x.ref_id !== a.id));
});

// ---------------------------------------------------------------- T18 stock counts: start_count(), count_line(), send_count(), decide_count()

const startCount = async (q, who, p) => (await q(who, `select public.start_count($1::jsonb) as r`, [JSON.stringify(p)]))[0].r;
const tryStart = (err, who, p) => err(who, `select public.start_count($1::jsonb)`, [JSON.stringify(p)]);
const countIt = async (q, who, p) => (await q(who, `select public.count_line($1::jsonb) as r`, [JSON.stringify(p)]))[0].r;
const tryCount = (err, who, p) => err(who, `select public.count_line($1::jsonb)`, [JSON.stringify(p)]);
const sendCount = async (q, who, id) => (await q(who, `select public.send_count($1) as r`, [id]))[0].r;
const decideCount = async (q, who, id, approve, note = null) =>
  (await q(who, `select public.decide_count($1, $2, $3) as r`, [id, approve, note]))[0].r;
const tryDecideCount = (err, who, id, approve, note = null) => err(who, `select public.decide_count($1, $2, $3)`, [id, approve, note]);
const countRow = async (q, id) => (await q(null, `select * from public.stock_counts where id = $1`, [id]))[0];
const lineRows = async (q, id) => q(null, `select * from public.stock_count_lines where count_id = $1 and removed_at is null order by counted_at`, [id]);
const adjustLines = async (q, id) =>
  q(null, `select m.* from public.stock_movements m join public.stock_count_lines l on l.id = m.count_line_id where l.count_id = $1 order by m.created_at`, [id]);

await check("counts: start one, a scan adds 1, a typed number replaces it, the books' number is taken when counted", async ({ q, err }) => {
  const { wh, sr } = await places(q);
  await moveIn(q, "manager", { location_id: wh.id, variant_id: S1, qty: 20 });
  await moveIn(q, "manager", { location_id: wh.id, variant_id: S2, batch_id: B2, qty: 10 });
  const c = await startCount(q, "store", { location_id: wh.id, note: "  Shelf  A " });
  ok("code SC0001", c.code === "SC0001", JSON.stringify(c));
  const row = await countRow(q, c.id);
  ok("open, started by the storekeeper, note tidied", row.status === "open" && row.started_by === U.store && row.note === "Shelf A"
    && row.location_id === wh.id && row.category_id === null && row.sent_at === null && row.decided_at === null, JSON.stringify(row));

  const a = await countIt(q, "store", { count_id: c.id, variant_id: S1, add: 1 });
  ok("first scan: 1", a.counted_qty === 1, JSON.stringify(a));
  ok("second scan: 2, same line", (await countIt(q, "store", { count_id: c.id, variant_id: S1, add: 1 })).line_id === a.line_id);
  ok("typed 18 replaces it", (await countIt(q, "store", { count_id: c.id, variant_id: S1, set: 18 })).counted_qty === 18);
  ok("a box of 2 more", (await countIt(q, "store", { count_id: c.id, variant_id: S1, add: 2 })).counted_qty === 20);
  ok("typed 18 again", (await countIt(q, "store", { count_id: c.id, variant_id: S1, set: 18 })).counted_qty === 18);
  let lines = await lineRows(q, c.id);
  ok("one line: counted 18, books 20, difference −2, by the storekeeper", lines.length === 1 && lines[0].counted_qty === 18
    && Number(lines[0].system_qty) === 20 && Number(lines[0].difference) === -2 && lines[0].counted_by === U.store && lines[0].batch_id === null, JSON.stringify(lines));

  await countIt(q, "store", { count_id: c.id, variant_id: S2, batch_id: B2, add: 1 });
  lines = await lineRows(q, c.id);
  const b2 = lines.find((l) => l.batch_id === B2);
  ok("the batch is its own line, books 10", lines.length === 2 && b2.counted_qty === 1 && Number(b2.system_qty) === 10);

  // Sold (here: given out) after it was counted: the books' number follows the latest count of that line.
  await moveOut(q, "manager", { location_id: wh.id, variant_id: S1, qty: 3 });
  ok("books not changed until it is counted again", Number((await lineRows(q, c.id)).find((l) => l.variant_id === S1).system_qty) === 20);
  await countIt(q, "store", { count_id: c.id, variant_id: S1, add: 1 });
  const s1 = (await lineRows(q, c.id)).find((l) => l.variant_id === S1);
  ok("counted again: 19 vs 17 now", s1.counted_qty === 19 && Number(s1.system_qty) === 17 && Number(s1.difference) === 2, JSON.stringify(s1));
  ok("typed 0 = counted none", (await countIt(q, "store", { count_id: c.id, variant_id: S1, set: 0 })).counted_qty === 0);

  const base = { count_id: c.id, variant_id: S1 };
  ok("add 0", /bad_qty/.test((await tryCount(err, "store", { ...base, add: 0 })) ?? ""));
  ok("add 1.5", /bad_qty/.test((await tryCount(err, "store", { ...base, add: 1.5 })) ?? ""));
  ok("add as text", /bad_qty/.test((await tryCount(err, "store", { ...base, add: "1" })) ?? ""));
  ok("set −1", /bad_qty/.test((await tryCount(err, "store", { ...base, set: -1 })) ?? ""));
  ok("set over a million", /bad_qty/.test((await tryCount(err, "store", { ...base, set: 1000001 })) ?? ""));
  ok("add and set together", /bad_qty/.test((await tryCount(err, "store", { ...base, add: 1, set: 2 })) ?? ""));
  ok("neither", /bad_qty/.test((await tryCount(err, "store", base)) ?? ""));
  await countIt(q, "store", { ...base, set: 1000000 });
  ok("a scan past a million", /bad_qty/.test((await tryCount(err, "store", { ...base, add: 1 })) ?? ""));
  ok("the dated size with no batch (no loose stock): batch_needed", /batch_needed/.test((await tryCount(err, "store", { count_id: c.id, variant_id: S2, add: 1 })) ?? ""));
  ok("a batch of another size", /batch_mismatch/.test((await tryCount(err, "store", { ...base, batch_id: B2, add: 1 })) ?? ""));
  ok("no such count", /not_found/.test((await tryCount(err, "store", { ...base, count_id: "00000000-0000-4000-8000-0000000000ff", add: 1 })) ?? ""));
  ok("accountant (no Count stock): refused", /not_allowed|42501/.test((await tryCount(err, "accountant", { ...base, add: 1 })) ?? ""));
  ok("not logged in: refused", /not_allowed|42501/.test((await tryCount(err, null, { ...base, add: 1 })) ?? ""));
  ok("anon can't call it", (await q(null, `select has_function_privilege('anon', 'public.count_line(jsonb)', 'execute') as x`))[0].x === false);

  ok("start: no place", /location_deleted/.test((await tryStart(err, "store", {})) ?? ""));
  ok("start: accountant refused", /not_allowed|42501/.test((await tryStart(err, "accountant", { location_id: wh.id })) ?? ""));
  ok("start: a long note", /bad_note/.test((await tryStart(err, "store", { location_id: wh.id, note: "x".repeat(301) })) ?? ""));
  const gone = (await q(null, `insert into public.categories (name, deleted_at) values ('Gone', now()) returning id`))[0].id;
  ok("start: a deleted category", /category_deleted/.test((await tryStart(err, "store", { location_id: wh.id, category_id: gone })) ?? ""));
  ok("the Showroom can be counted too", /^SC\d{4}$/.test((await startCount(q, "manager", { location_id: sr.id })).code));
});

await check("counts: a category's items only; a deleted size or batch; a pile is in one count at a time", async ({ q, err }) => {
  const { wh, sr } = await places(q);
  await moveIn(q, "manager", { location_id: wh.id, variant_id: S1, qty: 5 });
  const food = (await q(null, `insert into public.categories (name) values ('Food') returning id`))[0].id;
  const noodles = (await q(null, `insert into public.products (name, category_id) values ('Noodles', $1) returning id`, [food]))[0].id;
  const N1 = (await q(null, `insert into public.product_variants (product_id, size, unit) values ($1, '70g', 'packet') returning id`, [noodles]))[0].id;
  const c = await startCount(q, "store", { location_id: wh.id, category_id: cat });
  ok("a Cleaners count takes Harpic", (await countIt(q, "store", { count_id: c.id, variant_id: S1, add: 1 })).counted_qty === 1);
  ok("but not Noodles", /other_category/.test((await tryCount(err, "store", { count_id: c.id, variant_id: N1, add: 1 })) ?? ""));
  const any = await startCount(q, "manager", { location_id: sr.id });
  ok("a count of everything takes Noodles", (await countIt(q, "manager", { count_id: any.id, variant_id: N1, add: 1 })).counted_qty === 1);

  const N2 = (await q(null, `insert into public.product_variants (product_id, size, unit) values ($1, '120g', 'packet') returning id`, [noodles]))[0].id;
  await q(null, `update public.product_variants set deleted_at = now() where id = $1`, [N2]);
  ok("a deleted size", /size_deleted/.test((await tryCount(err, "manager", { count_id: any.id, variant_id: N2, add: 1 })) ?? ""));
  const old = (await q(null, `insert into public.product_batches (variant_id, batch_no) values ($1, 'OLD') returning id`, [S2]))[0].id;
  await q(null, `update public.product_batches set deleted_at = now() where id = $1`, [old]);
  ok("a deleted batch", /batch_deleted/.test((await tryCount(err, "manager", { count_id: any.id, variant_id: S2, batch_id: old, add: 1 })) ?? ""));

  const other = await startCount(q, "manager", { location_id: wh.id });
  const twice = await tryCount(err, "manager", { count_id: other.id, variant_id: S1, add: 1 });
  ok("the same pile in another open count at the same place: in_other_count", /in_other_count/.test(twice ?? ""), twice);
  ok("the other pile of that size is free", (await countIt(q, "manager", { count_id: other.id, variant_id: S2, batch_id: B2, add: 1 })).counted_qty === 1);
  ok("the same size at the Showroom is a different pile", (await countIt(q, "manager", { count_id: any.id, variant_id: S1, add: 1 })).counted_qty === 1);
  await q("store", `select public.cancel_count($1)`, [c.id]);
  ok("once the first is cancelled, the pile is free", (await countIt(q, "manager", { count_id: other.id, variant_id: S1, add: 1 })).counted_qty === 1);

  // A size that had loose stock before it got a dated batch: that loose pile can still be counted.
  const S3 = (await q(null, `insert into public.product_variants (product_id, size, unit) values ($1, '250ml', 'bottle') returning id`, [prod]))[0].id;
  await moveIn(q, "manager", { location_id: wh.id, variant_id: S3, qty: 4 });
  const B3 = (await q(null, `insert into public.product_batches (variant_id, batch_no, expires_on) values ($1, 'Q1', '2027-01-31') returning id`, [S3]))[0].id;
  ok("loose stock of a now-dated size: countable", (await countIt(q, "manager", { count_id: other.id, variant_id: S3, add: 1 })).counted_qty === 1);
  ok("and its batch", (await countIt(q, "manager", { count_id: other.id, variant_id: S3, batch_id: B3, add: 1 })).counted_qty === 1);
});

await check("send: Prem Sir's go through at once; a count with no differences closes at once; staff counts wait; removed lines", async ({ q, err }) => {
  const { wh } = await places(q);
  await moveIn(q, "manager", { location_id: wh.id, variant_id: S1, qty: 20 });
  await moveIn(q, "manager", { location_id: wh.id, variant_id: S2, batch_id: B2, qty: 10 });

  const empty = await startCount(q, "store", { location_id: wh.id });
  ok("nothing counted: no_lines", /no_lines/.test((await err("store", `select public.send_count($1)`, [empty.id])) ?? ""));
  await q("store", `select public.cancel_count($1)`, [empty.id]);

  const same = await startCount(q, "store", { location_id: wh.id });
  await countIt(q, "store", { count_id: same.id, variant_id: S1, set: 20 });
  const wrong = await countIt(q, "store", { count_id: same.id, variant_id: S2, batch_id: B2, set: 3 });
  await q("store", `select public.remove_count_line($1)`, [wrong.line_id]);
  ok("a removed line is kept, marked", (await q(null, `select removed_by from public.stock_count_lines where id = $1`, [wrong.line_id]))[0].removed_by === U.store);
  ok("it leaves the count", (await lineRows(q, same.id)).length === 1);
  ok("removed twice: not_found", /not_found/.test((await err("store", `select public.remove_count_line($1)`, [wrong.line_id])) ?? ""));
  ok("the owner can't bring it back", /stock_count_is_final/.test((await err(null, `update public.stock_count_lines set removed_at = null where id = $1`, [wrong.line_id])) ?? ""));
  ok("counting that pile again makes a new line", (await countIt(q, "store", { count_id: same.id, variant_id: S2, batch_id: B2, set: 10 })).line_id !== wrong.line_id);
  const r1 = await sendCount(q, "store", same.id);
  ok("all match: closed at once, nothing to approve", r1.status === "approved" && r1.differences === 0, JSON.stringify(r1));
  const row1 = await countRow(q, same.id);
  ok("sent and closed by the storekeeper", row1.sent_by === U.store && row1.decided_by === U.store && row1.decided_at !== null);
  ok("no ledger lines", (await adjustLines(q, same.id)).length === 0);

  const staff = await startCount(q, "store", { location_id: wh.id });
  await countIt(q, "store", { count_id: staff.id, variant_id: S1, set: 18 });
  const r2 = await sendCount(q, "store", staff.id);
  ok("a difference: it waits", r2.status === "waiting" && r2.differences === 1, JSON.stringify(r2));
  ok("stock not moved", (await pile(q, wh.id, S1, null)) === 20);
  ok("lines can't change now", /not_open/.test((await tryCount(err, "store", { count_id: staff.id, variant_id: S1, add: 1 })) ?? ""));
  ok("nor be removed", /not_open/.test((await err("store", `select public.remove_count_line($1)`, [(await lineRows(q, staff.id))[0].id])) ?? ""));
  ok("sent twice: not_open", /not_open/.test((await err("store", `select public.send_count($1)`, [staff.id])) ?? ""));
  ok("not even the owner adds a line", /not_open/.test((await err(null, `insert into public.stock_count_lines (count_id, variant_id, counted_qty, system_qty, counted_at) values ($1, $2, 1, 0, now())`, [staff.id, S2])) ?? ""));
  await q("admin", `select public.decide_count($1, false, 'Count again')`, [staff.id]);

  const mine = await startCount(q, "admin", { location_id: wh.id });
  await countIt(q, "admin", { count_id: mine.id, variant_id: S1, set: 17 });
  await countIt(q, "admin", { count_id: mine.id, variant_id: S2, batch_id: B2, set: 11 });
  const r3 = await sendCount(q, "admin", mine.id);
  ok("Prem Sir's: approved at once", r3.status === "approved" && r3.differences === 2, JSON.stringify(r3));
  ok("S1 now 17, B2 now 11", (await pile(q, wh.id, S1, null)) === 17 && (await pile(q, wh.id, S2, B2)) === 11);
  const lines = await adjustLines(q, mine.id);
  ok("two adjust lines: −3 and +1, no reason, by him", lines.length === 2 && lines.every((m) => m.kind === "adjust" && m.reason === null && m.created_by === U.admin)
    && lines.map((m) => m.qty).sort((x, y) => x - y).join() === "-3,1", JSON.stringify(lines.map((m) => m.qty)));
  ok("accountant can't send", /not_allowed|42501/.test((await err("accountant", `select public.send_count($1)`, [mine.id])) ?? ""));
});

await check("approve: one adjust line per difference, added to what is there now; refuse needs a note; decided once", async ({ q, err }) => {
  const { wh } = await places(q);
  await moveIn(q, "manager", { location_id: wh.id, variant_id: S1, qty: 20 });
  await moveIn(q, "manager", { location_id: wh.id, variant_id: S2, batch_id: B2, qty: 10 });
  const c = await startCount(q, "store", { location_id: wh.id });
  await countIt(q, "store", { count_id: c.id, variant_id: S1, set: 18 }); // 2 missing
  await countIt(q, "store", { count_id: c.id, variant_id: S2, batch_id: B2, set: 12 }); // 2 extra
  await sendCount(q, "store", c.id);
  await moveOut(q, "manager", { location_id: wh.id, variant_id: S1, qty: 5 }); // sold after the count: 15 left
  const d = await decideCount(q, "admin", c.id, true);
  ok("approved", d.status === "approved" && d.code === c.code, JSON.stringify(d));
  ok("S1: 15 − 2 = 13 (the sale isn't counted as missing)", (await pile(q, wh.id, S1, null)) === 13);
  ok("B2: 10 + 2 = 12", (await pile(q, wh.id, S2, B2)) === 12);
  const lines = await adjustLines(q, c.id);
  ok("two adjust lines pointing at their count lines, by Prem Sir", lines.length === 2 && lines.every((m) => m.kind === "adjust" && m.count_line_id && m.created_by === U.admin));
  const row = await countRow(q, c.id);
  ok("decided by Prem Sir", row.status === "approved" && row.decided_by === U.admin && row.decided_at !== null);
  ok("again: not_waiting", /not_waiting/.test((await tryDecideCount(err, "admin", c.id, true)) ?? ""));
  const list = await q("manager", `select * from public.stock_movement_list(20, $1)`, [wh.id]);
  ok("the stock list names the count", list.filter((m) => m.count_id === c.id && m.count_code === c.code && m.kind === "adjust").length === 2,
    JSON.stringify(list.map((m) => [m.kind, m.count_code])));
  const shown = await q("store", `select * from public.stock_count_lines($1)`, [c.id]);
  ok("its lines say adjusted", shown.length === 2 && shown.every((l) => l.adjusted));

  const b = await startCount(q, "store", { location_id: wh.id });
  await countIt(q, "store", { count_id: b.id, variant_id: S1, set: 1 });
  await sendCount(q, "store", b.id);
  ok("refuse without a note", /need_note/.test((await tryDecideCount(err, "admin", b.id, false, " ")) ?? ""));
  ok("a decision of null", /bad_decision/.test((await tryDecideCount(err, "admin", b.id, null)) ?? ""));
  ok("refused with a note", (await decideCount(q, "admin", b.id, false, "Shelf  B   missed")).status === "refused");
  const rb = await countRow(q, b.id);
  ok("note tidied, stock unchanged, no lines", rb.decision_note === "Shelf B missed" && (await pile(q, wh.id, S1, null)) === 13 && (await adjustLines(q, b.id)).length === 0);
  ok("an open count can't be decided", /not_waiting/.test((await tryDecideCount(err, "admin", (await startCount(q, "store", { location_id: wh.id })).id, true)) ?? ""));
  ok("not found", /not_found/.test((await tryDecideCount(err, "admin", "00000000-0000-4000-8000-0000000000ff", true)) ?? ""));

  // Counted 13 → 3 (10 missing), then 12 more went out: approving would go below zero.
  const g = await startCount(q, "store", { location_id: wh.id });
  await countIt(q, "store", { count_id: g.id, variant_id: S1, set: 3 });
  await sendCount(q, "store", g.id);
  await moveOut(q, "manager", { location_id: wh.id, variant_id: S1, qty: 12 });
  const gone = await tryDecideCount(err, "admin", g.id, true);
  ok("1 left, −10 to adjust: not_enough", /not_enough/.test(gone ?? ""), gone);
  ok("still waiting", (await countRow(q, g.id)).status === "waiting");
});

await check("who approves counts: Super Admin, or Approve write-offs, never on a count they started, sent or counted", async ({ q, err }) => {
  const { wh } = await places(q);
  await moveIn(q, "manager", { location_id: wh.id, variant_id: S1, qty: 30 });
  await moveIn(q, "manager", { location_id: wh.id, variant_id: S2, batch_id: B2, qty: 30 });
  let n = 100;
  const waiting = async (starter, counter, sender, variant = S1, batch = null) => {
    const c = await startCount(q, starter, { location_id: wh.id });
    await countIt(q, counter, { count_id: c.id, variant_id: variant, batch_id: batch, set: ++n }); // always differs
    await sendCount(q, sender, c.id);
    return c;
  };
  const a = await waiting("store", "store", "store");
  ok("a manager can't (nobody has it by default)", /not_allowed|42501/.test((await tryDecideCount(err, "manager", a.id, true)) ?? ""));
  ok("nor the storekeeper", /not_allowed|42501/.test((await tryDecideCount(err, "store", a.id, true)) ?? ""));
  await grant(q, "manager", "writeoffs.approve");
  ok("given Approve write-offs: the manager approves the storekeeper's", (await decideCount(q, "manager", a.id, true)).status === "approved");
  ok("decided by the manager", (await countRow(q, a.id)).decided_by === U.manager);

  const counted = await waiting("store", "manager", "store", S2, B2);
  ok("not one they counted a line of", /own_count/.test((await tryDecideCount(err, "manager", counted.id, true)) ?? ""));
  ok("Prem Sir decides that one", (await decideCount(q, "admin", counted.id, true)).status === "approved");
  const started = await waiting("manager", "store", "store");
  ok("nor one they started", /own_count/.test((await tryDecideCount(err, "manager", started.id, true)) ?? ""));
  await decideCount(q, "admin", started.id, false, "No");
  const sent = await waiting("store", "store", "manager", S2, B2);
  ok("nor one they sent", /own_count/.test((await tryDecideCount(err, "manager", sent.id, true)) ?? ""));
  await decideCount(q, "admin", sent.id, false, "No");

  await q("admin", `update public.feature_switches set is_on = false where permission_key = 'writeoffs.approve'`);
  const b = await waiting("store", "store", "store");
  ok("switched off for everyone: the manager can't", /not_allowed|42501/.test((await tryDecideCount(err, "manager", b.id, true)) ?? ""));
  ok("Prem Sir still can", (await decideCount(q, "admin", b.id, true)).status === "approved");
  ok("anon can't decide", (await q(null, `select has_function_privilege('anon', 'public.decide_count(uuid, boolean, text)', 'execute') as x`))[0].x === false);
});

await check("take back to fix, and cancel", async ({ q, err }) => {
  const { wh } = await places(q);
  await moveIn(q, "manager", { location_id: wh.id, variant_id: S1, qty: 10 });
  const c = await startCount(q, "store", { location_id: wh.id });
  await countIt(q, "store", { count_id: c.id, variant_id: S1, set: 8 });
  await sendCount(q, "store", c.id);
  ok("someone else can't take it back", /not_yours/.test((await err("manager", `select public.take_back_count($1)`, [c.id])) ?? ""));
  ok("not even Prem Sir", /not_yours/.test((await err("admin", `select public.take_back_count($1)`, [c.id])) ?? ""));
  await q("store", `select public.take_back_count($1)`, [c.id]);
  const row = await countRow(q, c.id);
  ok("open again, not sent", row.status === "open" && row.sent_by === null && row.sent_at === null);
  ok("lines kept and changeable", (await countIt(q, "store", { count_id: c.id, variant_id: S1, set: 10 })).counted_qty === 10);
  ok("taken back twice: not_waiting", /not_waiting/.test((await err("store", `select public.take_back_count($1)`, [c.id])) ?? ""));
  ok("then sent again: no difference now, closed", (await sendCount(q, "store", c.id)).status === "approved");

  const d = await startCount(q, "store", { location_id: wh.id });
  await countIt(q, "store", { count_id: d.id, variant_id: S1, set: 1 });
  ok("the manager can't cancel the storekeeper's", /not_yours/.test((await err("manager", `select public.cancel_count($1)`, [d.id])) ?? ""));
  await sendCount(q, "store", d.id);
  ok("a waiting one can't be cancelled", /not_open/.test((await err("store", `select public.cancel_count($1)`, [d.id])) ?? ""));
  await q("store", `select public.take_back_count($1)`, [d.id]);
  await q("store", `select public.cancel_count($1)`, [d.id]);
  const rd = await countRow(q, d.id);
  ok("cancelled by the storekeeper, nothing moved", rd.status === "cancelled" && rd.decided_by === U.store && rd.sent_at === null && (await pile(q, wh.id, S1, null)) === 10);
  ok("cancelled twice: not_open", /not_open/.test((await err("store", `select public.cancel_count($1)`, [d.id])) ?? ""));
  ok("its lines can't change", /not_open/.test((await tryCount(err, "store", { count_id: d.id, variant_id: S1, add: 1 })) ?? ""));
  const e = await startCount(q, "store", { location_id: wh.id });
  await q("admin", `select public.cancel_count($1)`, [e.id]);
  ok("Prem Sir cancels anyone's open count", (await countRow(q, e.id)).status === "cancelled");
});

await check("counts are final: no direct writes, edits or deletes, even by the owner; logged", async ({ q, err }) => {
  const { wh, sr } = await places(q);
  await moveIn(q, "manager", { location_id: wh.id, variant_id: S1, qty: 10 });
  const c = await startCount(q, "store", { location_id: wh.id });
  const l = await countIt(q, "store", { count_id: c.id, variant_id: S1, set: 9 });
  ok("people can't insert counts", /permission|42501/.test((await err("store", `insert into public.stock_counts (location_id) values ($1)`, [wh.id])) ?? ""));
  ok("people can't update counts", /permission|42501/.test((await err("admin", `update public.stock_counts set status = 'approved'`)) ?? ""));
  ok("people can't update lines", /permission|42501/.test((await err("admin", `update public.stock_count_lines set counted_qty = 1`)) ?? ""));
  ok("the owner can't move the count", /stock_count_is_final/.test((await err(null, `update public.stock_counts set location_id = $2 where id = $1`, [c.id, sr.id])) ?? ""));
  ok("nor delete it", /stock_count_is_final/.test((await err(null, `delete from public.stock_counts where id = $1`, [c.id])) ?? ""));
  ok("nor delete a line", /stock_count_is_final/.test((await err(null, `delete from public.stock_count_lines where id = $1`, [l.line_id])) ?? ""));
  ok("nor move a line to another pile", /stock_count_is_final/.test((await err(null, `update public.stock_count_lines set variant_id = $2 where id = $1`, [l.line_id, S2])) ?? ""));
  ok("nor truncate", /final/.test((await err(null, `truncate public.stock_count_lines cascade`)) ?? ""));
  await sendCount(q, "store", c.id);
  await decideCount(q, "admin", c.id, true);
  ok("a closed count can't change status", /already_decided/.test((await err(null, `update public.stock_counts set status = 'refused', decision_note = 'x' where id = $1`, [c.id])) ?? ""));
  ok("people can't add an adjust ledger line", /row-level|42501|permission/.test((await err("manager", `insert into public.stock_movements (location_id, variant_id, qty, kind) values ($1, $2, -1, 'adjust')`, [wh.id, S1])) ?? ""));
  ok("an adjust line needs its count line", /check/.test((await err(null, `insert into public.stock_movements (location_id, variant_id, qty, kind) values ($1, $2, -1, 'adjust')`, [wh.id, S1])) ?? ""));
  ok("a second line for the same count line", /duplicate|unique/.test((await err(null, `insert into public.stock_movements (location_id, variant_id, qty, kind, count_line_id) values ($1, $2, -1, 'adjust', $3)`, [wh.id, S1, l.line_id])) ?? ""));
  const log = await q(null, `select action from public.audit_log where table_name = 'stock_counts' and row_key ->> 'id' = $1 order by id`, [c.id]);
  ok("started, sent and approved are in the change log", log.length === 3, JSON.stringify(log));
  ok("the line is in it too", (await q(null, `select count(*)::int as n from public.audit_log where table_name = 'stock_count_lines' and row_key ->> 'id' = $1`, [l.line_id]))[0].n === 1);
});

await check("who reads counts, their lines, what wasn't counted and the items to scan", async ({ q }) => {
  const { wh } = await places(q);
  await moveIn(q, "manager", { location_id: wh.id, variant_id: S1, qty: 10 });
  await moveIn(q, "manager", { location_id: wh.id, variant_id: S2, batch_id: B2, qty: 5 });
  const c = await startCount(q, "store", { location_id: wh.id, category_id: cat });
  await countIt(q, "store", { count_id: c.id, variant_id: S1, set: 12 });
  const list = async (who) => q(who, `select * from public.stock_count_list(50)`);
  const mine = (await list("store")).find((x) => x.id === c.id);
  ok("the list names it and adds it up", mine && mine.code === c.code && mine.location_name === wh.name && mine.category_name === "Cleaners"
    && mine.started_by_name === "Store" && mine.lines === 1 && Number(mine.pieces) === 12 && mine.differences === 1
    && Number(mine.extra) === 2 && Number(mine.missing) === 0, JSON.stringify(mine));
  ok("with a preview of what was counted", mine.preview.length === 1 && mine.preview[0].product_name === "Harpic" && mine.preview[0].size === "500ml" && mine.preview[0].qty === 12, JSON.stringify(mine.preview));
  ok("the manager (Count stock) sees it", (await list("manager")).length === 1);
  ok("Prem Sir sees it", (await list("admin")).length === 1);
  ok("the accountant sees none", (await list("accountant")).length === 0);
  ok("nor through the tables", (await q("accountant", `select count(*)::int as n from public.stock_count_lines`))[0].n === 0);
  await grant(q, "accountant", "writeoffs.approve");
  ok("given Approve write-offs: sees it", (await list("accountant")).length === 1);
  await grant(q, "store", "stock.count", false);
  ok("the storekeeper without Count stock: still the one they started", (await list("store")).length === 1);
  ok("and its lines", (await q("store", `select * from public.stock_count_lines($1)`, [c.id])).length === 1);
  await grant(q, "store", "stock.count", true);
  ok("one by id", (await q("admin", `select * from public.stock_count_list(50, $1)`, [c.id])).length === 1);

  const lines = await q("manager", `select * from public.stock_count_lines($1)`, [c.id]);
  ok("lines with names, counted, books, difference, who", lines.length === 1 && lines[0].product_name === "Harpic" && lines[0].counted_qty === 12
    && Number(lines[0].system_qty) === 10 && Number(lines[0].difference) === 2 && lines[0].counted_by_name === "Store" && lines[0].adjusted === false, JSON.stringify(lines));

  const missing = await q("manager", `select * from public.stock_count_missing($1)`, [c.id]);
  ok("not counted yet: the 1L batch L1 with 5", missing.length === 1 && missing[0].variant_id === S2 && missing[0].batch_no === "L1" && Number(missing[0].qty) === 5, JSON.stringify(missing));
  ok("the accountant (Approve write-offs) sees it too", (await q("accountant", `select * from public.stock_count_missing($1)`, [c.id])).length === 1);
  await grant(q, "accountant", "writeoffs.approve", false);
  ok("without Count stock or approve: none", (await q("accountant", `select * from public.stock_count_missing($1)`, [c.id])).length === 0);
  await countIt(q, "store", { count_id: c.id, variant_id: S2, batch_id: B2, set: 5 });
  ok("counted: none missing", (await q("manager", `select * from public.stock_count_missing($1)`, [c.id])).length === 0);

  const items = await q("store", `select * from public.count_items($1)`, [c.id]);
  const s1 = items.find((i) => i.variant_id === S1);
  const s2 = items.find((i) => i.variant_id === S2);
  ok("items to scan: both Harpic sizes", items.length === 2 && s1 && s2, JSON.stringify(items.map((i) => i.size)));
  ok("with batches and codes, no quantities", s2.batches.length === 1 && s2.batches[0].batch_no === "L1" && /-B1$/.test(s2.batches[0].code)
    && !Object.keys(s2).some((k) => /qty|on_hand|stock/.test(k)), JSON.stringify(s2));
  ok("loose stock: fine for the size with no batches, not for the dated one", s1.loose_ok === true && s2.loose_ok === false);
  ok("none for the accountant", (await q("accountant", `select * from public.count_items($1)`, [c.id])).length === 0);
  const food = (await q(null, `insert into public.categories (name) values ('Food') returning id`))[0].id;
  const noodles = (await q(null, `insert into public.products (name, category_id) values ('Noodles', $1) returning id`, [food]))[0].id;
  await q(null, `insert into public.product_variants (product_id, size, unit) values ($1, '70g', 'packet')`, [noodles]);
  ok("a Cleaners count lists only Cleaners", (await q("store", `select * from public.count_items($1)`, [c.id])).length === 2);
  const all = await startCount(q, "manager", { location_id: wh.id });
  ok("a count of everything lists Noodles too", (await q("manager", `select * from public.count_items($1)`, [all.id])).length === 3);

  await sendCount(q, "store", c.id);
  await decideCount(q, "admin", c.id, true);
  ok("closed: the not-counted list is empty", (await q("manager", `select * from public.stock_count_missing($1)`, [c.id])).length === 0);
});

await check("the bell: a waiting count for those who approve, never their own; gone once decided or taken back", async ({ q }) => {
  const { wh } = await places(q);
  await moveIn(q, "manager", { location_id: wh.id, variant_id: S1, qty: 10 });
  await moveIn(q, "manager", { location_id: wh.id, variant_id: S2, batch_id: B2, qty: 10 });
  const c = await startCount(q, "store", { location_id: wh.id, category_id: cat });
  await countIt(q, "store", { count_id: c.id, variant_id: S1, set: 9 });
  await countIt(q, "store", { count_id: c.id, variant_id: S2, batch_id: B2, set: 10 });
  const bell = async (who) => alerts(q, who, undefined, ["count"]);
  ok("open: nothing yet", (await bell("admin")).length === 0);
  await sendCount(q, "store", c.id);
  const mine = await bell("admin");
  ok("Prem Sir: one alert, 1 difference", mine.length === 1 && mine[0].key === `count:${c.id}` && mine[0].ref_id === c.id && mine[0].ref_code === c.code
    && Number(mine[0].pieces) === 1 && mine[0].detail === "Cleaners" && mine[0].location_name === wh.name, JSON.stringify(mine));
  ok("no cost in it", !Object.keys(mine[0]).some((k) => /cost|profit/.test(k)));
  ok("the storekeeper who counted: none", (await bell("store")).length === 0);
  ok("a manager without Approve write-offs: none", (await bell("manager")).length === 0);
  await grant(q, "manager", "writeoffs.approve");
  ok("given it: one", (await bell("manager")).length === 1);
  await q("store", `select public.take_back_count($1)`, [c.id]);
  ok("taken back: gone", (await bell("admin")).length === 0);
  await countIt(q, "manager", { count_id: c.id, variant_id: S1, set: 8 });
  await sendCount(q, "store", c.id);
  ok("the manager counted a line: not in their bell", (await bell("manager")).length === 0);
  ok("but in Prem Sir's", (await bell("admin")).length === 1);
  ok("in my_alerts() too", (await q("admin", `select * from public.my_alerts() where kind = 'count'`)).length === 1);
  await decideCount(q, "admin", c.id, true);
  ok("decided: gone", (await bell("admin")).length === 0);
  ok("and the stock alert follows the count (S1 at 8, low)", (await q(null, `select state from public.stock_alerts where location_id = $1 and variant_id = $2`, [wh.id, S1]))[0]?.state === "low");
});

// ---------------------------------------------------------------- T19 price list: price_list_items(), public_price_list(), price_link(), set_price_link()

// A Salesman (has "See and download the price list" from the role). The storekeeper doesn't.
U.sales = "00000000-0000-4000-8000-000000000005";
await db.query(`insert into auth.users (id, email) values ($1, 'sales@t.test')`, [U.sales]);
await db.query(`insert into public.profiles (id, full_name, email, role_id) values ($1, 'Sales', 'sales@t.test', $2)`, [U.sales, await role("Salesman")]);

/** Harpic 500ml (S1) gets an MRP and a price, with a brand and photos; 1L (S2) only an MRP. */
const pricedList = async (q) => {
  const brand = (await q(null, `insert into public.brands (name) values ('Reckitt') returning id`))[0].id;
  await q(null, `update public.products set brand_id = $2, photo_path = 'products/harpic.jpg' where id = $1`, [prod, brand]);
  await q(null, `update public.categories set photo_path = 'categories/cleaners.jpg' where id = $1`, [cat]);
  await q("admin", `update public.product_variants set mrp_paisa = 30000, price_paisa = 28000, qty_prices = '[{"qty": 2, "price": 54000}]' where id = $1`, [S1]);
  await q("admin", `update public.product_variants set mrp_paisa = 50000 where id = $1`, [S2]);
  return brand;
};
const items = (q, who) => q(who, `select * from public.price_list_items()`);
const publicList = (q, who, token) => q(who, `select * from public.public_price_list($1)`, [token]);
const setLink = async (q, who, on, fresh = false) => (await q(who, `select public.set_price_link($1, $2) as t`, [on, fresh]))[0].t;
const linkToken = async (q) => (await q(null, `select token from public.price_list_link`))[0].token;

await check("price list: priced sizes for those with See the price list; never cost; unpriced and deleted sizes left out", async ({ q }) => {
  const brand = await pricedList(q);
  await q("admin", `insert into public.product_costs (variant_id, cost_paisa) values ($1, 20000)`, [S1]);
  const rows = await items(q, "sales");
  ok("the Salesman: one row, the priced 500ml", rows.length === 1 && rows[0].variant_id === S1, JSON.stringify(rows));
  const r = rows[0];
  ok("with its size, unit, pack, MRP, price and deals", r.size === "500ml" && r.unit === "bottle" && r.pack_size === 1
    && Number(r.mrp_paisa) === 30000 && Number(r.price_paisa) === 28000 && r.qty_prices.length === 1 && r.qty_prices[0].qty === 2
    && /^P\d{4}-\d+$/.test(r.variant_code), JSON.stringify(r));
  ok("with product, category and brand", r.product_id === prod && r.product_name === "Harpic" && /^P\d{4}$/.test(r.product_code)
    && r.product_photo === "products/harpic.jpg" && r.category_id === cat && r.category_name === "Cleaners"
    && r.category_photo === "categories/cleaners.jpg" && r.category_sort === 100 && r.brand_id === brand && r.brand_name === "Reckitt", JSON.stringify(r));
  ok("no cost, stock, supplier or commission in the row", !Object.keys(r).some((k) => /cost|on_hand|stock|qty$|supplier|commission|profit/.test(k)), Object.keys(r).join());
  const shape = (await q(null, `select pg_get_function_result('public.price_list_items()'::regprocedure) as a,
    pg_get_function_result('public.public_price_list(text)'::regprocedure) as b`))[0];
  ok("no such column in either reader", ![shape.a, shape.b].some((s) => /cost|on_hand|supplier|commission|profit/.test(s)), JSON.stringify(shape));
  ok("both readers have the same columns", shape.a === shape.b, JSON.stringify(shape));
  ok("the accountant (has it too): one row", (await items(q, "accountant")).length === 1);
  ok("Super Admin: one row", (await items(q, "admin")).length === 1);
  ok("the storekeeper (no See the price list): none", (await items(q, "store")).length === 0);
  await grant(q, "sales", "pricelist.view", false);
  ok("switched off for the Salesman: none", (await items(q, "sales")).length === 0);

  // A size with no price, a deleted size, a size of a deleted product.
  await grant(q, "sales", "pricelist.view", true);
  const S3 = (await q(null, `insert into public.product_variants (product_id, size, unit) values ($1, '250ml', 'bottle') returning id`, [prod]))[0].id;
  await q("admin", `update public.product_variants set mrp_paisa = 20000, price_paisa = 19000 where id = $1`, [S3]);
  ok("a second priced size shows", (await items(q, "sales")).length === 2);
  await q(null, `update public.product_variants set deleted_at = now() where id = $1`, [S3]);
  ok("deleted: gone", (await items(q, "sales")).map((x) => x.variant_id).join() === S1);
  const other = (await q(null, `insert into public.products (name, category_id) values ('Lizol', $1) returning id`, [cat]))[0].id;
  const L1 = (await q(null, `insert into public.product_variants (product_id, size, unit) values ($1, '1L', 'bottle') returning id`, [other]))[0].id;
  await q("admin", `update public.product_variants set mrp_paisa = 40000, price_paisa = 36000 where id = $1`, [L1]);
  ok("Lizol shows", (await items(q, "sales")).some((x) => x.variant_id === L1));
  await q(null, `update public.products set deleted_at = now() where id = $1`, [other]);
  ok("its product deleted: its size is gone", !(await items(q, "sales")).some((x) => x.variant_id === L1));
  ok("anon can't call price_list_items", (await q(null, `select has_function_privilege('anon', 'public.price_list_items()', 'execute') as x`))[0].x === false);
});

await check("price list: ordered by category sort, category name, product name, size order", async ({ q }) => {
  await pricedList(q);
  const food = (await q(null, `insert into public.categories (name, sort) values ('Food', 10) returning id`))[0].id;
  const apple = (await q(null, `insert into public.categories (name, sort) values ('Apples', 100) returning id`))[0].id;
  const add = async (name, category, sizes) => {
    const p = (await q(null, `insert into public.products (name, category_id) values ($1, $2) returning id`, [name, category]))[0].id;
    for (const [size, sort] of sizes) {
      const v = (await q(null, `insert into public.product_variants (product_id, size, unit, sort) values ($1, $2, 'packet', $3) returning id`, [p, size, sort]))[0].id;
      await q("admin", `update public.product_variants set mrp_paisa = 2000, price_paisa = 2000 where id = $1`, [v]);
    }
  };
  await add("Wai Wai", food, [["120g", 2], ["70g", 1]]);
  await add("Aloo", food, [["1kg", 0]]);
  await add("Fuji", apple, [["1kg", 0]]);
  const rows = await items(q, "sales");
  ok("Food (10) first, then Apples, then Cleaners (both 100, by name); products by name; sizes by sort",
    rows.map((r) => `${r.category_name}/${r.product_name}/${r.size}`).join() === "Food/Aloo/1kg,Food/Wai Wai/70g,Food/Wai Wai/120g,Apples/Fuji/1kg,Cleaners/Harpic/500ml",
    rows.map((r) => `${r.category_name}/${r.product_name}/${r.size}`).join());
});

await check("the public link: off at first; a wrong or switched-off token shows nothing; Prem Sir switches it on", async ({ q, err }) => {
  await pricedList(q);
  const token = await linkToken(q);
  ok("one row, a 64-character token, off", /^[0-9a-f]{64}$/.test(token)
    && (await q(null, `select count(*)::int as n from public.price_list_link`))[0].n === 1
    && (await q(null, `select is_on from public.price_list_link`))[0].is_on === false, token);
  ok("a wrong token: none (anon)", (await publicList(q, "anon", "wrong")).length === 0);
  ok("an empty token: none", (await publicList(q, "anon", "")).length === 0);
  ok("a null token: none", (await publicList(q, "anon", null)).length === 0);
  ok("the real token while off: none", (await publicList(q, "anon", token)).length === 0);
  ok("its company header while off: none", (await q("anon", `select * from public.public_price_company($1)`, [token])).length === 0);

  ok("switched on by Prem Sir, same token back", (await setLink(q, "admin", true)) === token);
  const rows = await publicList(q, "anon", token);
  ok("on: the priced row for anyone", rows.length === 1 && rows[0].variant_id === S1 && Number(rows[0].price_paisa) === 28000, JSON.stringify(rows));
  ok("no cost or stock in it", !Object.keys(rows[0]).some((k) => /cost|on_hand|stock|supplier|commission|profit/.test(k)));
  ok("logged-in people can open it too", (await publicList(q, "store", token)).length === 1);
  ok("a wrong token is still none", (await publicList(q, "anon", "wrong")).length === 0);
  ok("a token in capitals is not the token", (await publicList(q, "anon", token.toUpperCase())).length === 0);

  ok("switched off: none again", (await setLink(q, "admin", false)) === token && (await publicList(q, "anon", token)).length === 0);
  ok("anon may call the public readers", (await q(null, `select has_function_privilege('anon', 'public.public_price_list(text)', 'execute') as a,
    has_function_privilege('anon', 'public.public_price_company(text)', 'execute') as b`)).every((r) => r.a && r.b));
  ok("anon may not call the staff ones", (await q(null, `select has_function_privilege('anon', 'public.price_link()', 'execute') as a,
    has_function_privilege('anon', 'public.set_price_link(boolean, boolean)', 'execute') as b`)).every((r) => !r.a && !r.b));
  ok("anon can't switch it on", /42501|permission denied|not_allowed/.test((await err("anon", `select public.set_price_link(true)`)) ?? ""));
});

await check("a new link: the old token stops at once, the new one works", async ({ q }) => {
  await pricedList(q);
  const old = await setLink(q, "admin", true);
  const fresh = await setLink(q, "admin", true, true);
  ok("a new 64-character token", /^[0-9a-f]{64}$/.test(fresh) && fresh !== old, fresh);
  ok("stored", (await linkToken(q)) === fresh);
  ok("the old one: none", (await publicList(q, "anon", old)).length === 0);
  ok("the new one: rows", (await publicList(q, "anon", fresh)).length === 1);
  const off = await setLink(q, "admin", false, true);
  ok("a new token while switching off: stays off", off !== fresh && (await publicList(q, "anon", off)).length === 0
    && (await publicList(q, "anon", fresh)).length === 0);
});

await check("only Prem Sir changes the link; staff see it only while it is on", async ({ q, err }) => {
  await pricedList(q);
  // The manager with every switch on.
  await q(null, `insert into public.person_permissions (profile_id, permission_key, allowed)
    select $1, key, true from public.permissions where not super_admin_only
    on conflict (profile_id, permission_key) do update set allowed = true`, [U.manager]);
  const e = await err("manager", `select public.set_price_link(true)`);
  ok("a manager with every permission: refused", /not_allowed|42501/.test(e ?? ""), e);
  ok("a new token by the manager: refused", /not_allowed|42501/.test((await err("manager", `select public.set_price_link(false, true)`)) ?? ""));
  ok("the Salesman: refused", /not_allowed|42501/.test((await err("sales", `select public.set_price_link(true)`)) ?? ""));
  ok("still off", (await q(null, `select is_on from public.price_list_link`))[0].is_on === false);

  const token = await linkToken(q);
  let link = await q("sales", `select * from public.price_link()`);
  ok("the Salesman while off: the row, no token", link.length === 1 && link[0].is_on === false && link[0].token === null, JSON.stringify(link));
  link = await q("admin", `select * from public.price_link()`);
  ok("Prem Sir while off: the token", link.length === 1 && link[0].is_on === false && link[0].token === token);
  await setLink(q, "admin", true);
  link = await q("sales", `select * from public.price_link()`);
  ok("the Salesman while on: the token", link.length === 1 && link[0].is_on === true && link[0].token === token, JSON.stringify(link));
  ok("the storekeeper (no See the price list): none", (await q("store", `select * from public.price_link()`)).length === 0);

  for (const who of ["sales", "admin", "anon"]) {
    const read = await err(who, `select * from public.price_list_link`);
    ok(`${who}: reading the table directly is refused`, /42501|permission denied/.test(read ?? ""), read);
    const write = await err(who, `update public.price_list_link set is_on = true`);
    ok(`${who}: changing the table directly is refused`, /42501|permission denied/.test(write ?? ""), write);
  }
});

await check("the company header for the public link; changes are logged for Prem Sir", async ({ q }) => {
  await q("admin", `update public.company_settings set company_name = 'Prem Traders', company_address = 'Kathmandu', company_phone = '01-4000000', company_pan = '123456789'`);
  const token = await setLink(q, "admin", true);
  const head = await q("anon", `select * from public.public_price_company($1)`, [token]);
  ok("name, address and phone (no PAN)", head.length === 1 && head[0].name === "Prem Traders" && head[0].address === "Kathmandu"
    && head[0].phone === "01-4000000" && Object.keys(head[0]).join() === "name,address,phone", JSON.stringify(head));
  ok("a wrong token: none", (await q("anon", `select * from public.public_price_company($1)`, ["wrong"])).length === 0);

  const before = (await q(null, `select count(*)::int as n from public.audit_log where table_name = 'price_list_link'`))[0].n;
  await setLink(q, "admin", false, true);
  const log = await q(null, `select actor_id, action, row_key, old_values, new_values, super_admin_only from public.audit_log
    where table_name = 'price_list_link' order by id desc limit 1`);
  ok("one more log row", (await q(null, `select count(*)::int as n from public.audit_log where table_name = 'price_list_link'`))[0].n === before + 1);
  ok("by Prem Sir: switched off and a new token, Super Admin only", log[0].actor_id === U.admin && log[0].action === "update"
    && log[0].row_key.id === true && log[0].old_values.is_on === true && log[0].new_values.is_on === false
    && typeof log[0].new_values.token === "string" && log[0].super_admin_only === true, JSON.stringify(log));
  const row = (await q(null, `select updated_by, updated_at from public.price_list_link`))[0];
  ok("updated by Prem Sir", row.updated_by === U.admin && row.updated_at !== null);
  ok("the Salesman (records.view off) can't read it in the log", (await q("sales", `select 1 from public.audit_log where table_name = 'price_list_link'`)).length === 0);
});

// ---------------------------------------------------------------- T20 the dashboard: profit_by_product()

const productProfit = async (q, who, from, to = null, place = null, limit = 5) =>
  (await q(who, `select public.profit_by_product($1, $2, $3, $4) as r`, [from, to, place, limit]))[0].r;

await check("profit_by_product(): per product after discount and VAT, at today's cost; no-cost lines left out", async ({ q }) => {
  const { wh, sr } = await places(q);
  const soap = (await q(null, `insert into public.products (name, category_id) values ('Lux', $1) returning id`, [cat]))[0].id;
  const S3 = (await q(null, `insert into public.product_variants (product_id, size, unit) values ($1, '100g', 'piece') returning id`, [soap]))[0].id;
  await q("admin", `insert into public.product_costs (variant_id, cost_paisa) values ($1, 3000), ($2, 9000)`, [S1, S3]);
  const at = "2026-12-15T10:00:00+05:45";
  // Harpic 500ml: 2 for Rs 100, Rs 10 off → Rs 90 in, cost Rs 60 → Rs 30.
  await rawSale(q, { at, place: sr.id, lines: [{ variant: S1, qty: 2, line: 10000 }], discount: 1000 });
  // Harpic 500ml: 2 for Rs 113 with Rs 13 VAT → Rs 100 in, cost Rs 60 → Rs 40. Harpic 1L has no cost: left out.
  await rawSale(q, { at, place: sr.id, lines: [{ variant: S1, qty: 2, line: 11300 }, { variant: S2, qty: 1, line: 15000 }], vat: 1300 });
  // Lux: 1 for Rs 80, cost Rs 90 → a Rs 10 loss, at the warehouse.
  await rawSale(q, { at, place: wh.id, lines: [{ variant: S3, qty: 1, line: 8000 }] });
  // Cancelled: left out.
  await rawSale(q, { at, place: sr.id, lines: [{ variant: S1, qty: 9, line: 90000 }], cancelled: true });
  const r = await productProfit(q, "admin", "2026-12-15T00:00:00+05:45");
  // The 2nd bill brings in Rs 250 for Rs 263 of lines: Harpic 500ml's share is 11300 × 25000 / 26300.
  const share = Math.round(11300 * 25000 / 26300);
  ok("cost of the costed lines", Number(r.cost) === 6000 + 6000 + 9000, JSON.stringify(r));
  ok("sales of the costed lines", Number(r.sales) === 9000 + share + 8000, r.sales);
  ok("profit overall", Number(r.profit) === 3000 + (share - 6000) - 1000, r.profit);
  ok("one line without a cost", Number(r.no_cost) === 1, r.no_cost);
  ok("Harpic first, Lux last with a loss", r.top.length === 2 && r.top[0].product_id === prod && r.top[0].product_name === "Harpic"
    && Number(r.top[0].qty) === 4 && Number(r.top[0].cost) === 12000 && r.top[1].product_id === soap && Number(r.top[1].profit) === -1000, JSON.stringify(r.top));
  const showroom = await productProfit(q, "admin", "2026-12-15T00:00:00+05:45", null, sr.id);
  ok("one place: the warehouse's Lux left out", showroom.top.length === 1 && showroom.top[0].product_id === prod, JSON.stringify(showroom.top));
  ok("limit 1", (await productProfit(q, "admin", null, null, null, 1)).top.length === 1);
  const none = await productProfit(q, "admin", "2027-01-01T00:00:00+05:45");
  ok("nothing yet: zeros", Number(none.sales) === 0 && Number(none.cost) === 0 && Number(none.profit) === 0 && Number(none.no_cost) === 0 && none.top.length === 0, JSON.stringify(none));
});

await check("profit_by_product(): Super Admin only", async ({ q, err }) => {
  for (const who of ["manager", "store", "accountant", "sales"]) {
    const e = await err(who, `select public.profit_by_product(null, null, null, 5)`);
    ok(`${who}: refused`, /not_allowed/.test(e ?? ""), e);
  }
  await grant(q, "manager", "sales.view_all");
  ok("not even with See everyone's sales", /not_allowed/.test((await err("manager", `select public.profit_by_product(null)`)) ?? ""));
  ok("not logged in: refused", /not_allowed/.test((await err(null, `select public.profit_by_product(null)`)) ?? ""));
  ok("anon can't call it", (await q(null, `select has_function_privilege('anon', 'public.profit_by_product(timestamptz, timestamptz, uuid, integer)', 'execute') as x`))[0].x === false);
  ok("a bad limit", /bad_limit/.test((await err("admin", `select public.profit_by_product(null, null, null, 0)`)) ?? ""));
  ok("too many", /bad_limit/.test((await err("admin", `select public.profit_by_product(null, null, null, 51)`)) ?? ""));
});

// ---------------------------------------------------------------- T21 display: lang, calendar, set_my_display()

await check("display: new profile defaults to English and BS dates", async ({ q }) => {
  const r = (await q(null, `select lang, calendar from public.profiles where id = $1`, [U.store]))[0];
  ok("lang en, calendar bs", r.lang === "en" && r.calendar === "bs", JSON.stringify(r));
});

await check("set_my_display(): own language and dates, each alone", async ({ q }) => {
  await q("store", `select public.set_my_display('ne', null)`);
  let r = (await q(null, `select lang, calendar from public.profiles where id = $1`, [U.store]))[0];
  ok("lang ne, calendar unchanged", r.lang === "ne" && r.calendar === "bs", JSON.stringify(r));
  await q("store", `select public.set_my_display(null, 'ad')`);
  r = (await q(null, `select lang, calendar from public.profiles where id = $1`, [U.store]))[0];
  ok("calendar ad, lang unchanged", r.lang === "ne" && r.calendar === "ad", JSON.stringify(r));
});

await check("set_my_display(): bad values, switched-off, anon", async ({ q, err }) => {
  ok("bad lang", (await err("store", `select public.set_my_display('hi', null)`)) !== null);
  ok("bad calendar", (await err("store", `select public.set_my_display(null, 'xx')`)) !== null);
  await q(null, `update public.profiles set is_active = false where id = $1`, [U.store]);
  const e = await err("store", `select public.set_my_display('ne', null)`);
  ok("switched-off: Not logged in", /Not logged in/.test(e ?? ""), e);
  ok("anon: refused", (await err("anon", `select public.set_my_display('ne', null)`)) !== null);
  ok("anon has no execute", (await q(null, `select has_function_privilege('anon', 'public.set_my_display(text, text)', 'execute') as x`))[0].x === false);
});

await check("set_my_display(): never touches another profile; no direct update", async ({ q, err }) => {
  const before = JSON.stringify((await q(null, `select * from public.profiles where id = $1`, [U.admin]))[0]);
  await q("store", `select public.set_my_display('ne', 'ad')`);
  ok("Super Admin's row unchanged", JSON.stringify((await q(null, `select * from public.profiles where id = $1`, [U.admin]))[0]) === before);
  await err("store", `update public.profiles set is_active = false where id = $1`, [U.store]);
  await err("store", `update public.profiles set lang = 'en' where id = $1`, [U.store]);
  ok("is_active: not changed", (await q(null, `select is_active from public.profiles where id = $1`, [U.store]))[0].is_active === true);
  ok("lang: not changed directly", (await q(null, `select lang from public.profiles where id = $1`, [U.store]))[0].lang === "ne");
});

await check("set_my_display(): logged with who and old/new calendar", async ({ q }) => {
  await q("store", `select public.set_my_display(null, 'ad')`);
  const log = await q(null, `select actor_id, row_key, old_values, new_values from public.audit_log where table_name = 'profiles' and action = 'update' order by id desc limit 1`);
  ok("by the person, own row, bs to ad", log[0].actor_id === U.store && log[0].row_key.id === U.store
    && log[0].old_values.calendar === "bs" && log[0].new_values.calendar === "ad", JSON.stringify(log));
});

// ---------------------------------------------------------------- One company stock (after T22)

const oneStock = () => db.exec(readFileSync(join(dir, "20261212100000_one_company_stock.sql"), "utf8"));

await check("one company stock: the Showroom's stock moves once, batches kept, and it is sold at once", async ({ q }) => {
  const { wh, sr, early, old } = await counterSetup(q);
  await moveIn(q, "store", { location_id: wh.id, variant_id: S1, qty: 45 });
  await q("admin", `update public.locations set vat_on = false where id = $1`, [sr.id]);
  const total = async () => Number((await q(null, `select sum(qty) as s from public.stock_movements`))[0].s);
  const before = await total();
  await oneStock();
  ok("no stock lost or doubled", (await total()) === before);
  ok("the Showroom is empty", (await q(null, `select 1 from public.stock_movements where location_id = $1 group by variant_id, batch_id having sum(qty) <> 0`, [sr.id])).length === 0);
  ok("every pile is at Company, same batches", (await pile(q, wh.id, S1, null)) === 65 && (await pile(q, wh.id, S2, B2)) === 10
    && (await pile(q, wh.id, S2, early)) === 3 && (await pile(q, wh.id, S2, old)) === 4);
  const slips = await q(null, `select (select count(*)::int from public.stock_transfer_items i where i.transfer_id = t.id) as n from public.stock_transfers t`);
  ok("on one slip", slips.length === 1 && slips[0].n === 4, JSON.stringify(slips));
  const live = await q("accountant", `select name, is_default, selling_on, vat_on from public.locations where deleted_at is null`);
  ok("one place: Company, sells, the Showroom's VAT switch", live.length === 1 && live[0].name === "Company" && live[0].is_default && live[0].selling_on && live[0].vat_on === false, JSON.stringify(live));
  const r = await sell(q, "manager", sale(wh, { lines: [{ variant_id: S1, qty: 65 }], expected_total_paisa: 325000, payments: [{ method: "cash", amount_paisa: 325000 }] }));
  ok("all of it can be sold", Number(r.total_paisa) === 325000 && (await pile(q, wh.id, S1, null)) === 0);
});

await check("one company stock: an old Showroom bill keeps its place and is cancelled into Company", async ({ q }) => {
  const { wh, sr, early } = await counterSetup(q);
  const r = await sell(q, "manager", sale(sr));
  await oneStock();
  await q("manager", `select public.cancel_sale($1, 'Returned')`, [r.id]);
  ok("back in Company, same batches", (await pile(q, wh.id, S2, early)) === 3 && (await pile(q, wh.id, S2, B2)) === 10);
  ok("nothing at the Showroom", (await pile(q, sr.id, S2, early)) === 0 && (await pile(q, sr.id, S2, B2)) === 0);
  const s = (await q(null, `select location_id, cancelled_at from public.sales where id = $1`, [r.id]))[0];
  ok("the bill still says Showroom", s.location_id === sr.id && s.cancelled_at !== null);
});

await check("one company stock: an empty Showroom makes no slip; an open count stops it all", async ({ q, err }) => {
  const { wh, sr } = await places(q);
  await db.exec("savepoint before_count");
  await startCount(q, "manager", { location_id: sr.id });
  await db.exec("savepoint open_count");
  let message = "";
  await oneStock().catch((e) => { message = e.message; });
  await db.exec("rollback to savepoint open_count");
  ok("stops and says why", /stock count open/.test(message), message);
  ok("nothing changed", (await q(null, `select name from public.locations where id = $1`, [wh.id]))[0].name === "Main warehouse");
  await db.exec("rollback to savepoint before_count");
  await oneStock();
  ok("no slip", (await q(null, `select count(*)::int as n from public.stock_transfers`))[0].n === 0);
  ok("the Showroom takes no more stock", /location_deleted/.test((await err("store", `select public.move_stock($1::jsonb)`, [JSON.stringify({ kind: "in", location_id: sr.id, variant_id: S1, qty: 1 })])) ?? ""));
});

// ---------------------------------------------------------------- T27 shops and showrooms

const saveShop = async (q, who, p) => (await q(who, `select public.save_shop($1::jsonb) as id`, [JSON.stringify(p)]))[0].id;
const trySave = (err, who, p) => err(who, `select public.save_shop($1::jsonb)`, [JSON.stringify(p)]);
const switchShop = (q, who, id, on) => q(who, `select public.set_shop_active($1, $2)`, [id, on]);
const trySwitch = (err, who, id, on) => err(who, `select public.set_shop_active($1, $2)`, [id, on]);
const shopRow = async (q, id) => (await q(null, `select * from public.shops where id = $1`, [id]))[0];
const placeOf = async (q, id) => (await q(null, `select l.* from public.locations l join public.shops s on s.location_id = l.id where s.id = $1`, [id]))[0];
const makeAgent = async (q) => q(null, `update public.profiles set role_id = (select id from public.roles where name = 'Agent') where id = $1`, [U.accountant]);
const SR = { kind: "showroom", name: "Baneshwor Showroom" };
const EX = { kind: "external", name: "Sharma Kirana", contact_name: "Hari Sharma", phone: "9841000000" };

await check("shops: a showroom gets a place, an external shop doesn't", async ({ q }) => {
  const before = (await q(null, `select count(*)::int as n from public.locations`))[0].n;
  const ex = await saveShop(q, "manager", EX);
  ok("external: no place", (await shopRow(q, ex)).location_id === null
    && (await q(null, `select count(*)::int as n from public.locations`))[0].n === before);
  const sr = await saveShop(q, "admin", SR);
  const place = await placeOf(q, sr);
  ok("showroom: a place that sells", place.kind === "showroom" && place.name === SR.name && place.selling_on && !place.is_default);
  await saveShop(q, "admin", { ...SR, id: sr, name: "Koteshwor Showroom" });
  ok("renamed in both", (await placeOf(q, sr)).name === "Koteshwor Showroom" && (await shopRow(q, sr)).name === "Koteshwor Showroom");
  ok("same place", (await placeOf(q, sr)).id === place.id);
});

await check("shops: every box is saved, tidied, and can be changed or emptied", async ({ q }) => {
  const id = await saveShop(q, "manager", { ...EX, name: "  Sharma   Kirana ", phone: " 9841000000 ", address: " Koteshwor,  Kathmandu", pan_vat: "600000000", lat: 27.7172, lng: 85.324, note: "Closed Saturdays" });
  let s = await shopRow(q, id);
  ok("saved and tidied", s.name === "Sharma Kirana" && s.phone === "9841000000" && s.address === "Koteshwor, Kathmandu" && s.pan_vat === "600000000"
    && Number(s.lat) === 27.7172 && Number(s.lng) === 85.324 && s.note === "Closed Saturdays" && s.is_active && s.created_by === U.manager, JSON.stringify(s));
  await saveShop(q, "manager", { ...EX, id, contact_name: "Sita Sharma", address: "" });
  s = await shopRow(q, id);
  ok("changed and emptied", s.contact_name === "Sita Sharma" && s.address === null && s.pan_vat === null && s.lat === null && s.note === null, JSON.stringify(s));
});

await check("shops: an external shop can't reach the stock numbers", async ({ q, err }) => {
  const { wh } = await places(q);
  await moveIn(q, "store", { location_id: wh.id, variant_id: S1, qty: 5 });
  const ex = await saveShop(q, "admin", EX);
  ok("stock unchanged", (await onHand(q, S1)) === 5);
  const e = await err("store", `select public.transfer_stock($1::jsonb)`, [JSON.stringify({ from_location_id: wh.id, to_location_id: ex, items: [{ variant_id: S1, qty: 1 }] })]);
  ok("a slip can't go to it", /location_deleted/.test(e ?? ""), e);
  ok("not even the owner can give it a place", (await err(null, `update public.shops set location_id = $2 where id = $1`, [ex, wh.id])) !== null);
});

await check("shops: who may add, change and see them", async ({ q, err }) => {
  const ex = await saveShop(q, "manager", EX);
  const sr = await saveShop(q, "admin", SR);
  ok("storekeeper can't save", /not_allowed/.test((await trySave(err, "store", { ...EX, name: "Other" })) ?? ""));
  ok("storekeeper reads none", (await q("store", `select id from public.shops`)).length === 0);
  ok("the public can't save", (await trySave(err, "anon", { ...EX, name: "Other" })) !== null);
  ok("the public can't read", (await err("anon", `select id from public.shops`)) !== null);
  ok("manager reads both", (await q("manager", `select id from public.shops`)).length === 2);
  ok("manager can't add a showroom", /not_allowed/.test((await trySave(err, "manager", { ...SR, name: "Other" })) ?? ""));
  ok("manager can't change a showroom", /not_allowed/.test((await trySave(err, "manager", { ...SR, id: sr, name: "Other" })) ?? ""));
  ok("manager changes an external shop", (await saveShop(q, "manager", { ...EX, id: ex, name: "Sharma Store" })) === ex);
  for (const id of [ex, sr]) ok("manager can't switch off", /not_allowed/.test((await trySwitch(err, "manager", id, false)) ?? ""));
  ok("the public can't switch", (await trySwitch(err, "anon", ex, false)) !== null);
  await switchShop(q, "admin", ex, false);
  ok("manager can't switch on", /not_allowed/.test((await trySwitch(err, "manager", ex, true)) ?? ""));
  await makeAgent(q);
  ok("an agent: yes since step B (T45)", (await q("accountant", `select public.has_permission('shops.manage') as v`))[0].v === true);
  ok("the permission is in use now", (await q(null, `select phase from public.permissions where key = 'shops.manage'`))[0].phase === 1);
  for (const sql of [`insert into public.shops (kind, name) values ('showroom', 'X')`, `update public.shops set is_active = false`, `update public.shops set name = 'X'`, `delete from public.shops`]) {
    ok(`only through the functions: ${sql}`, /permission denied/.test((await err("admin", sql)) ?? ""));
  }
});

await check("shops: bad values", async ({ q, err }) => {
  const bad = { "no phone": { phone: "" }, "no owner": { contact_name: " " }, "short PAN": { pan_vat: "12345" }, "map numbers the wrong way round": { lat: 85.324, lng: 27.7172 },
    "half a map spot": { lat: 27.7172 }, "words for a map spot": { lat: "Baneshwor", lng: "x" }, "no name": { name: " " }, "long name": { name: "x".repeat(61) }, "bad phone": { phone: "abc" },
    "unknown type": { kind: "shop" }, "no type": { kind: null }, "long note": { note: "x".repeat(301) } };
  for (const [name, over] of Object.entries(bad)) {
    const e = await trySave(err, "admin", { ...EX, ...over });
    ok(name, /bad_shop/.test(e ?? ""), e);
  }
  ok("a showroom needs only its name", (await trySave(err, "admin", SR)) === null);
  ok("a shop that isn't there", /shop_gone/.test((await trySave(err, "admin", { ...EX, id: U.admin })) ?? ""));
  ok("switching one that isn't there", /shop_gone/.test((await trySwitch(err, "admin", U.admin, false)) ?? ""));
  const ex = await saveShop(q, "admin", EX);
  ok("the type is fixed", /kind_fixed/.test((await trySave(err, "admin", { ...EX, id: ex, kind: "showroom" })) ?? ""));
});

await check("shops: names are never used twice", async ({ q, err }) => {
  const taken = async (name, p) => ok(name, /name_taken/.test((await trySave(err, "admin", p)) ?? ""));
  await q(null, `update public.locations set name = 'Company' where is_default`);
  const ex = await saveShop(q, "admin", EX);
  await taken("company, in any case", { ...EX, name: "comPANY" });
  await taken("another case", { ...EX, name: "SHARMA kirana" });
  await taken("as a showroom", { ...SR, name: "Sharma Kirana" });
  await switchShop(q, "admin", ex, false);
  await taken("also when the first is off", { ...EX, name: "Sharma Kirana" });
  const sr = await saveShop(q, "admin", SR);
  await taken("renaming onto another", { ...SR, id: sr, name: "Sharma Kirana" });
  ok("saving under its own name", (await trySave(err, "admin", { ...SR, id: sr, phone: "9841000001" })) === null);
});

await check("shops: a showroom with stock can't be switched off; an empty one can, and on again", async ({ q, err }) => {
  const { wh } = await places(q);
  const sr = await saveShop(q, "admin", SR);
  const place = (await placeOf(q, sr)).id;
  await moveIn(q, "store", { location_id: wh.id, variant_id: S1, qty: 20 });
  await transfer(q, "store", { from_location_id: wh.id, to_location_id: place, items: [{ variant_id: S1, qty: 5 }] });
  let detail = null;
  await db.exec("savepoint off");
  await switchShop(q, "admin", sr, false).catch((e) => { detail = `${e.message} ${e.detail}`; });
  await db.exec("rollback to savepoint off");
  await db.exec("reset role");
  ok("has_stock, and how many", detail === "has_stock 5", detail);
  await transfer(q, "store", { from_location_id: place, to_location_id: wh.id, items: [{ variant_id: S1, qty: 5 }] });
  await switchShop(q, "admin", sr, false);
  ok("off in both", (await shopRow(q, sr)).is_active === false && (await placeOf(q, sr)).deleted_at !== null);
  const e = await err("store", `select public.transfer_stock($1::jsonb)`, [JSON.stringify({ from_location_id: wh.id, to_location_id: place, items: [{ variant_id: S1, qty: 1 }] })]);
  ok("takes no more stock", /location_deleted/.test(e ?? ""), e);
  await switchShop(q, "admin", sr, false);
  await saveShop(q, "admin", { ...SR, id: sr, name: "Koteshwor Showroom" });
  ok("renaming doesn't switch it on", (await placeOf(q, sr)).deleted_at !== null);
  await switchShop(q, "admin", sr, true);
  const back = await placeOf(q, sr);
  ok("on again: the same place, with its new name", (await shopRow(q, sr)).is_active && back.deleted_at === null && back.id === place && back.name === "Koteshwor Showroom");
  await transfer(q, "store", { from_location_id: wh.id, to_location_id: place, items: [{ variant_id: S1, qty: 1 }] });
  ok("takes stock again", (await pile(q, place, S1, null)) === 1);
});

await check("shops: a waiting write-off or an unfinished count keeps a showroom on", async ({ q, err }) => {
  const { wh } = await places(q);
  const sr = await saveShop(q, "admin", SR);
  const place = (await placeOf(q, sr)).id;
  const count = await startCount(q, "manager", { location_id: place });
  ok("an open count", /count_open/.test((await trySwitch(err, "admin", sr, false)) ?? ""));
  await countIt(q, "manager", { count_id: count.id, variant_id: S1, add: 1 });
  await sendCount(q, "manager", count.id);
  ok("a waiting count", (await countRow(q, count.id)).status === "waiting" && /count_open/.test((await trySwitch(err, "admin", sr, false)) ?? ""));
  await decideCount(q, "admin", count.id, false, "Wrong place");
  await moveIn(q, "store", { location_id: place, variant_id: S1, qty: 2 });
  const wo = await askWO(q, "store", { location_id: place, variant_id: S1, qty: 2, reason: "damaged", photo_path: await woPhoto(q) });
  // The pieces can't leave while they wait to be written off, so the write-off is named first.
  ok("a waiting write-off", /write_off_waiting/.test((await trySwitch(err, "admin", sr, false)) ?? ""));
  await decideWO(q, "admin", wo.id, true);
  ok("then it can go off", (await trySwitch(err, "admin", sr, false)) === null && wh.id !== place);
});

await check("shops: an old bill keeps its showroom, and cancelling it puts the items in Company", async ({ q }) => {
  const { wh } = await places(q);
  await q("admin", `update public.product_variants set price_paisa = 5000, mrp_paisa = 6000 where id = $1`, [S1]);
  const sr = await saveShop(q, "admin", SR);
  const place = (await placeOf(q, sr)).id;
  await moveIn(q, "store", { location_id: wh.id, variant_id: S1, qty: 20 });
  await transfer(q, "store", { from_location_id: wh.id, to_location_id: place, items: [{ variant_id: S1, qty: 20 }] });
  const r = await sell(q, "manager", { location_id: place, expected_total_paisa: 5000, lines: [{ variant_id: S1, qty: 1 }], payments: [{ method: "cash", amount_paisa: 5000 }] });
  ok("19 left at the showroom", (await pile(q, place, S1, null)) === 19 && (await onHand(q, S1)) === 19);
  await transfer(q, "store", { from_location_id: place, to_location_id: wh.id, items: [{ variant_id: S1, qty: 19 }] });
  await switchShop(q, "admin", sr, false);
  await q("manager", `select public.cancel_sale($1, 'Returned')`, [r.id]);
  ok("back in Company", (await pile(q, wh.id, S1, null)) === 20 && (await pile(q, place, S1, null)) === 0);
  const s = (await q("manager", `select l.name from public.sales s join public.locations l on l.id = s.location_id where s.id = $1`, [r.id]))[0];
  ok("the bill still names the showroom", s?.name === SR.name, JSON.stringify(s));
});

await check("shops: an external shop goes off and on at once; nothing else changes", async ({ q }) => {
  const ex = await saveShop(q, "admin", EX);
  const before = await q(null, `select * from public.locations order by id`);
  await switchShop(q, "admin", ex, false);
  ok("off", (await shopRow(q, ex)).is_active === false);
  await switchShop(q, "admin", ex, true);
  ok("on", (await shopRow(q, ex)).is_active === true);
  ok("places untouched", JSON.stringify(await q(null, `select * from public.locations order by id`)) === JSON.stringify(before));
});

await check("shops: photo and papers", async ({ q, err }) => {
  const ex = await saveShop(q, "admin", EX);
  const sr = await saveShop(q, "admin", SR);
  const file = (shop, n = 1) => `${shop}/${n}.webp`;
  const addDoc = `insert into public.shop_documents (shop_id, name, path) values ($1, $2, $3) returning id, name, created_by`;
  const photo = `update public.shops set photo_path = $2 where id = $1 returning id`;
  ok("manager sets a shop's photo", (await q("manager", photo, [ex, file(ex)])).length === 1);
  ok("manager can't set a showroom's", (await q("manager", photo, [sr, file(sr)])).length === 0);
  ok("Super Admin sets a showroom's", (await q("admin", photo, [sr, file(sr)])).length === 1);
  ok("never another shop's file", (await err("admin", photo, [ex, file(sr)])) !== null);

  const doc = (await q("manager", addDoc, [ex, "  PAN   card ", file(ex, 2)]))[0];
  ok("added, tidied, with who", doc.name === "PAN card" && doc.created_by === U.manager, JSON.stringify(doc));
  ok("a paper of another shop's file", (await err("admin", addDoc, [ex, "PAN card", file(sr, 2)])) !== null);
  ok("no name", (await err("admin", addDoc, [ex, " ", file(ex, 3)])) !== null);
  ok("manager can't add one to a showroom", /row-level security/.test((await err("manager", addDoc, [sr, "Rent", file(sr, 2)])) ?? ""));
  ok("storekeeper can't add", /row-level security/.test((await err("store", addDoc, [ex, "PAN", file(ex, 3)])) ?? ""));
  ok("storekeeper reads none", (await q("store", `select id from public.shop_documents`)).length === 0);
  ok("the public reads none", (await err("anon", `select id from public.shop_documents`)) !== null);

  for (let n = 3; n <= 11; n++) await q("manager", addDoc, [ex, `Paper ${n}`, file(ex, n)]);
  ok("an 11th is refused", /too_many_documents/.test((await err("manager", addDoc, [ex, "Paper 12", file(ex, 12)])) ?? ""));
  ok("another shop has its own 10", (await err("admin", addDoc, [sr, "Rent", file(sr, 2)])) === null);

  const remove = `update public.shop_documents set deleted_at = now() where id = $1 returning id`;
  ok("removed", (await q("manager", remove, [doc.id])).length === 1);
  const gone = (await q("admin", `select * from public.deleted_items where table_name = 'shop_documents'`))[0];
  ok("waits in Deleted items", gone?.row_id === doc.id && gone.label === "Sharma Kirana › PAN card" && gone.deleted_by === U.manager, JSON.stringify(gone));
  await q("manager", addDoc, [ex, "Paper 12", file(ex, 12)]);
  const restore = `update public.shop_documents set deleted_at = null where id = $1 returning id`;
  ok("not restored over 10", /too_many_documents/.test((await err("admin", restore, [doc.id])) ?? ""));
  await q("manager", `update public.shop_documents set deleted_at = now() where name = 'Paper 3'`);
  ok("restored", (await q("admin", restore, [doc.id])).length === 1);
  ok("never really deleted", /permission denied/.test((await err("admin", `delete from public.shop_documents`)) ?? ""));
  const bucket = (await q(null, `select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'shop-files'`))[0];
  ok("files are private, 1 MB, pictures only", bucket?.public === false && Number(bucket.file_size_limit) === 1048576 && bucket.allowed_mime_types.length === 3, JSON.stringify(bucket));
});

await check("shops: the change log says who", async ({ q }) => {
  const sr = await saveShop(q, "admin", SR);
  await switchShop(q, "admin", sr, false);
  const log = await q(null, `select actor_id, action, new_values from public.audit_log where table_name = 'shops' order by id`);
  ok("added and switched off by him", log.length === 2 && log.every((l) => l.actor_id === U.admin) && log[0].action === "insert"
    && log[1].action === "update" && log[1].new_values.is_active === false, JSON.stringify(log));
});

// ---------------------------------------------------------------- T32 shop prices and credit

const setCredit = `select public.set_shop_credit($1, $2, $3, $4)`;
const setPct = `select public.set_shop_pct($1, $2)`;
const setNormal = `select public.set_normal_shop_pct($1)`;
const normalPct = async (q) => Number((await q(null, `select shop_pct from public.company_settings`))[0].shop_pct);
const sizeRow = async (q, id) => (await q(null, `select * from public.product_variants where id = $1`, [id]))[0];

await check("shop prices: the same answers as shopPrice() in the app", async ({ q }) => {
  const price = async (...a) => { const v = (await q("admin", `select public.shop_price($1, $2, $3, $4) as p`, a))[0].p; return v === null ? null : Number(v); };
  ok("typed wins", (await price(20000, 15500, 28, 25)) === 15500);
  ok("the shop's own", (await price(20000, null, 28, 25)) === 14400);
  ok("the normal one", (await price(20000, null, null, 25)) === 15000);
  ok("paisa kept", (await price(19900, null, null, 25)) === 14925);
  ok("0% is the shop's own", (await price(20000, null, 0, 25)) === 20000);
  ok("no MRP, no typed price", (await price(null, null, 28, 25)) === null);
  ok("no MRP, typed", (await price(null, 9000, null, 25)) === 9000);
  ok("half a paisa goes up", (await price(4950, null, null, 25)) === 3713 && (await price(10000, null, 28.35, 25)) === 7165);
});

await check("shop prices: the two new permissions, and who has them", async ({ q }) => {
  const has = async (who, key) => (await q(null, `select public.has_permission_for($1, $2) as v`, [U[who], key]))[0].v;
  const roles = async (key) => (await q(null, `select r.name from public.role_permissions rp join public.roles r on r.id = rp.role_id
    where rp.permission_key = $1 and rp.allowed order by r.name`, [key])).map((r) => r.name).join();
  ok("Sell to shops: Manager, and the Agent since T45", (await roles("shops.sell")) === "Agent,Manager", await roles("shops.sell"));
  ok("Manage shop credit: nobody", (await roles("shops.credit")) === "", await roles("shops.credit"));
  ok("Collect cash: the Agent again since T45", (await roles("cash.collect")) === "Accountant,Agent,Manager", await roles("cash.collect"));
  ok("a row for every role", (await q(null, `select count(*)::int as n from public.role_permissions where permission_key in ('shops.sell', 'shops.credit')`))[0].n === 12); // + Shop login (T56)
  ok("switch rows for everyone", (await q(null, `select count(*)::int as n from public.feature_switches where permission_key in ('shops.sell', 'shops.credit') and is_on`))[0].n === 2);
  ok("manager sells to shops, no credit", (await has("manager", "shops.sell")) && !(await has("manager", "shops.credit")));
  ok("accountant collects cash", await has("accountant", "cash.collect"));
  ok("Super Admin has both", (await has("admin", "shops.sell")) && (await has("admin", "shops.credit")));
  await makeAgent(q);
  for (const [key, yes] of [["shops.sell", true], ["shops.credit", false], ["cash.collect", true]]) ok(`an agent (T45): ${key} ${yes}`, (await has("accountant", key)) === yes);
});

await check("shop prices: who may set them", async ({ q, err }) => {
  const ex = await saveShop(q, "admin", EX);
  ok("25% to start with", (await normalPct(q)) === 25);
  for (const who of ["manager", "store"]) {
    ok(`${who}: no credit`, /^42501.*not_allowed/.test((await err(who, setCredit, [ex, true, 2000000, 30])) ?? ""));
    ok(`${who}: no percentage`, /^42501.*not_allowed/.test((await err(who, setPct, [ex, 28])) ?? ""));
    ok(`${who}: no normal percentage`, /^42501.*not_allowed/.test((await err(who, setNormal, [20])) ?? ""));
  }
  for (const [sql, args] of [[setCredit, [ex, true, 2000000, 30]], [setPct, [ex, 28]], [setNormal, [20]]]) {
    ok("the public: nothing", /permission denied/.test((await err("anon", sql, args)) ?? ""));
  }
  ok("not around the functions", /permission denied/.test((await err("admin", `update public.shops set price_pct = 50`)) ?? "")
    && /permission denied/.test((await err("admin", `update public.company_settings set shop_pct = 50 where id`)) ?? ""));

  await grant(q, "manager", "prices.edit");
  ok("Change prices: percentages", (await err("manager", setPct, [ex, 28.5])) === null && (await err("manager", setNormal, [20])) === null);
  ok("but still no credit", /not_allowed/.test((await err("manager", setCredit, [ex, true, 2000000, 30])) ?? ""));
  await grant(q, "manager", "shops.credit");
  ok("Manage shop credit: credit", (await err("manager", setCredit, [ex, true, 2000000, 30])) === null);
  let s = await shopRow(q, ex);
  ok("saved", Number(s.price_pct) === 28.5 && (await normalPct(q)) === 20 && s.credit_on && Number(s.credit_limit_paisa) === 2000000 && s.credit_days === 30, JSON.stringify(s));

  await q("admin", setCredit, [ex, false, null, null]);
  s = await shopRow(q, ex);
  ok("off keeps the limit and days", !s.credit_on && Number(s.credit_limit_paisa) === 2000000 && s.credit_days === 30, JSON.stringify(s));
  await q("admin", setPct, [ex, null]);
  ok("back to the normal percentage", (await shopRow(q, ex)).price_pct === null);
  await q("admin", setPct, [ex, 0]);
  ok("0% is its own", Number((await shopRow(q, ex)).price_pct) === 0);
  await saveShop(q, "admin", { ...EX, id: ex, name: "Sharma Store" });
  s = await shopRow(q, ex);
  ok("editing the shop keeps them", Number(s.price_pct) === 0 && s.price_pct !== null && Number(s.credit_limit_paisa) === 2000000, JSON.stringify(s));
});

await check("shop prices: bad values", async ({ q, err }) => {
  const ex = await saveShop(q, "admin", EX);
  const sr = await saveShop(q, "admin", SR);
  for (const pct of [100, -1, 25.555, "NaN"]) {
    ok(`shop ${pct}%`, /bad_pct/.test((await err("admin", setPct, [ex, pct])) ?? ""));
    ok(`normal ${pct}%`, /bad_pct/.test((await err("admin", setNormal, [pct])) ?? ""));
  }
  ok("no normal percentage", /bad_pct/.test((await err("admin", setNormal, [null])) ?? ""));
  ok("99.99% is the most", (await err("admin", setPct, [ex, 99.99])) === null);
  for (const [name, limit, days] of [["limit 0", 0, 30], ["no limit", null, 30], ["0 days", 2000000, 0], ["366 days", 2000000, 366], ["no days", 2000000, null], ["a huge limit", 100000000001, 30]]) {
    ok(`credit: ${name}`, /bad_credit/.test((await err("admin", setCredit, [ex, true, limit, days])) ?? ""));
  }
  ok("credit: neither on nor off", /bad_credit/.test((await err("admin", setCredit, [ex, null, 2000000, 30])) ?? ""));
  ok("365 days is the most", (await err("admin", setCredit, [ex, true, 1, 365])) === null);
  ok("a showroom: no percentage", /not_external/.test((await err("admin", setPct, [sr, 28])) ?? ""));
  ok("a showroom: no credit", /not_external/.test((await err("admin", setCredit, [sr, true, 2000000, 30])) ?? ""));
  ok("a shop that isn't there", /shop_gone/.test((await err("admin", setPct, [U.admin, 28])) ?? "") && /shop_gone/.test((await err("admin", setCredit, [U.admin, false, null, null])) ?? ""));
  ok("not even the owner gives a showroom credit", /^23514/.test((await err(null, `update public.shops set credit_days = 30 where id = $1`, [sr])) ?? ""));
});

await check("shop prices: the rupee price on a size", async ({ q, err }) => {
  const set = `update public.product_variants set shop_price_paisa = $2 where id = $1`;
  ok("needs Change prices", /prices_not_allowed/.test((await err("manager", set, [S1, 9000])) ?? ""));
  ok("no MRP: allowed", (await err("admin", set, [S1, 9000])) === null);
  await q("admin", `update public.product_variants set mrp_paisa = 20000, price_paisa = 18000, shop_price_paisa = null where id = $1`, [S1]);
  ok("above MRP: refused", /^23514/.test((await err("admin", set, [S1, 20001])) ?? ""));
  ok("0: refused", /^23514/.test((await err("admin", set, [S1, 0])) ?? ""));
  ok("the same as MRP: allowed", (await err("admin", set, [S1, 20000])) === null);

  const form = (over = {}) => JSON.stringify({ id: prod, name: "Harpic", category_id: cat, variants: [
    { id: S1, size: "500ml", unit: "bottle", pack_size: 1, mrp_paisa: 20000, price_paisa: 18000, qty_prices: [], barcode: null, ...over },
    { id: S2, size: "1L", unit: "bottle", pack_size: 1, mrp_paisa: null, price_paisa: null, qty_prices: [], barcode: null }] });
  const saveP = (who, json) => q(who, `select public.save_product($1::jsonb) as r`, [json]);
  const typed = async () => { const v = (await sizeRow(q, S1)).shop_price_paisa; return v === null ? null : Number(v); };
  await saveP("admin", form({ shop_price_paisa: 15500 }));
  ok("saved with the product", (await typed()) === 15500);
  await saveP("admin", form());
  ok("a form without the box keeps it", (await typed()) === 15500);
  await saveP("manager", form({ shop_price_paisa: 100 }));
  ok("without Change prices it stays", (await typed()) === 15500);
  await saveP("admin", form({ shop_price_paisa: null }));
  ok("emptied", (await typed()) === null);
  const id = (await saveP("admin", JSON.stringify({ name: "Lizol", category_id: cat, variants: [{ size: "1L", unit: "bottle", shop_price_paisa: 7000 }] })))[0].r.id;
  const made = (await q(null, `select shop_price_paisa, mrp_paisa from public.product_variants where product_id = $1`, [id]))[0];
  ok("a new size, with no MRP", Number(made.shop_price_paisa) === 7000 && made.mrp_paisa === null, JSON.stringify(made));
});

await check("shop prices: who reads the shops", async ({ q }) => {
  const ex = await saveShop(q, "admin", EX);
  await saveShop(q, "admin", SR);
  await q("admin", `insert into public.shop_documents (shop_id, name, path) values ($1, 'PAN card', $2)`, [ex, `${ex}/1.webp`]);
  const ids = async (who) => (await q(who, `select id from public.shops`)).map((r) => r.id);
  ok("accountant: the external shop only", (await ids("accountant")).join() === ex);
  ok("accountant: none of its papers", (await q("accountant", `select id from public.shop_documents`)).length === 0);
  ok("accountant can't change its photo", (await q("accountant", `update public.shops set photo_path = $2 where id = $1 returning id`, [ex, `${ex}/2.webp`])).length === 0);
  ok("storekeeper: none", (await ids("store")).length === 0);
  for (const key of ["shops.sell", "cash.collect", "shops.credit", "sales.cancel", "sales.view_all"]) {
    await grant(q, "store", key);
    ok(`${key} opens the external shop`, (await ids("store")).join() === ex);
    await grant(q, "store", key, false);
  }
  ok("closed again", (await ids("store")).length === 0);
});

await check("shop prices: the change log says who", async ({ q }) => {
  const ex = await saveShop(q, "manager", EX);
  await q("admin", setNormal, [22]);
  await q("admin", setPct, [ex, 28]);
  await q("admin", setCredit, [ex, true, 2000000, 30]);
  await q("admin", `update public.product_variants set shop_price_paisa = 9000 where id = $1`, [S1]);
  const log = await q(null, `select table_name, new_values from public.audit_log where actor_id = $1 and action = 'update' order by id`, [U.admin]);
  ok("four lines by him", log.map((l) => l.table_name).join() === "company_settings,shops,shops,product_variants", JSON.stringify(log));
  ok("with the values", Number(log[0]?.new_values.shop_pct) === 22 && Number(log[1]?.new_values.price_pct) === 28
    && log[2]?.new_values.credit_on === true && Number(log[2]?.new_values.credit_limit_paisa) === 2000000 && log[2]?.new_values.credit_days === 30
    && Number(log[3]?.new_values.shop_price_paisa) === 9000, JSON.stringify(log));
});

// ---------------------------------------------------------------- T33 shop bills, payments and balances

const newId = () => globalThis.crypto.randomUUID();
const todayIs = async (q) => (await q(null, `select public.nepal_today()::text as d`))[0].d;
/** "Sharma Kirana" with credit (Rs 20,000, 30 days); S2 with MRP Rs 200; 40 pieces in the default place. */
const shopSetup = async (q, over = {}) => {
  const shop = await saveShop(q, "admin", { ...EX, ...over });
  await q("admin", setCredit, [shop, true, 2000000, 30]);
  await q("admin", `update public.product_variants set mrp_paisa = 20000 where id = $1`, [S2]);
  const place = (await q(null, `select public.default_location() as id`))[0].id;
  await moveIn(q, "store", { location_id: place, variant_id: S2, batch_id: B2, qty: 40 });
  return { shop, place };
};
const billJson = (shop, { qty, total, pay = [], account = 0, variant = S2, ...rest }) => ({
  id: newId(), shop_id: shop, lines: [{ variant_id: variant, qty }], payments: pay,
  expected_total_paisa: total, expected_account_paisa: account, ...rest,
});
const saveBillSql = `select public.save_shop_bill($1::jsonb) as r`;
const shopBill = async (q, who, shop, o) => (await q(who, saveBillSql, [JSON.stringify(billJson(shop, o))]))[0].r;
const tryBill = (err, who, shop, o) => err(who, saveBillSql, [JSON.stringify(billJson(shop, o))]);
const payJson = async (q, shop, paisa, over) => ({ id: newId(), shop_id: shop, paid_on: await todayIs(q), amount_paisa: paisa, method: "cash", ...over });
const payShop = async (q, who, shop, paisa, over = {}) =>
  (await q(who, `select public.save_shop_payment($1::jsonb) as r`, [JSON.stringify(await payJson(q, shop, paisa, over))]))[0].r;
const tryPay = async (err, q, who, shop, paisa, over = {}) =>
  err(who, `select public.save_shop_payment($1::jsonb)`, [JSON.stringify(await payJson(q, shop, paisa, over))]);
const giveBack = async (q, who, shop, paisa, over = {}) =>
  (await q(who, `select public.give_money_back($1::jsonb) as r`, [JSON.stringify(await payJson(q, shop, paisa, over))]))[0].r;
const tryGiveBack = async (err, q, who, shop, paisa, over = {}) =>
  err(who, `select public.give_money_back($1::jsonb)`, [JSON.stringify(await payJson(q, shop, paisa, over))]);
const cancelPay = `select public.cancel_shop_payment($1, $2)`;
const saleRow = async (q, id) => (await q(null, `select * from public.sales where id = $1`, [id]))[0];
const itemRows = async (q, id) => q(null, `select * from public.sale_items where sale_id = $1 order by sort`, [id]);
const stockAt = async (q, place, variant) =>
  Number((await q(null, `select coalesce(sum(qty), 0) as s from public.stock_movements where location_id = $1 and variant_id = $2`, [place, variant]))[0].s);
const balance = async (q, shop) => {
  const r = (await q("admin", `select * from public.shop_balances($1)`, [shop]))[0];
  return { owes: Number(r?.owes_paisa), late: Number(r?.late_paisa), account: Number(r?.account_paisa) };
};
const billBalance = async (q, saleId) => (await q("admin", `select * from public.shop_bill_balances() where sale_id = $1`, [saleId]))[0];
const owed = async (q, saleId) => Number((await billBalance(q, saleId))?.still_owed_paisa);
/** The error's message and detail ("over_limit 1"), or null if it worked. */
const errDetail = async (who, sql, params) => {
  let out = null;
  await db.exec("savepoint detail");
  const { q } = makeQ();
  await q(who, sql, params).catch((e) => { out = `${e.message} ${e.detail ?? ""}`.trim(); });
  await db.exec("rollback to savepoint detail");
  await db.exec("reset role");
  return out;
};
/** Moves a bill's "pay by" date to days ago (bills are final, so with the guard off for a moment). */
const dueDaysAgo = (q, id, days) => db.exec(`
  alter table public.sales disable trigger sales_final;
  update public.sales set due_on = public.nepal_today() - ${Number(days)} where id = '${id}';
  alter table public.sales enable trigger sales_final;`);

await check("shop bill: 10 Harpic, part cash, part baki", async ({ q }) => {
  const { shop, place } = await shopSetup(q);
  const b = await shopBill(q, "manager", shop, { qty: 10, total: 150000, pay: [{ method: "cash", amount_paisa: 50000 }], delivered_by: "  Ram,   driver " });
  const s = await saleRow(q, b.id);
  ok("answers id, code and total", b.code === s.code && Number(b.total_paisa) === 150000, JSON.stringify(b));
  ok("total at the shop's price", Number(s.total_paisa) === 150000 && s.customer_name === "Sharma Kirana" && !s.vat_charged, JSON.stringify(s));
  ok("the bill's shop columns", s.shop_id === shop && s.customer_phone === "9841000000" && s.credit_days === 30 && Number(s.from_account_paisa) === 0
    && s.delivered_by === "Ram, driver" && s.over_limit_by === null && s.agent_id === null && s.sold_by === U.manager && s.location_id === place, JSON.stringify(s));
  const due = (await q(null, `select (public.nepal_today() + 30)::text as d, $1::date::text as got`, [s.due_on]))[0];
  ok("pay by: 30 days from today", due.d === due.got, JSON.stringify(due));
  const items = await itemRows(q, b.id);
  ok("item: MRP and where the price came from", items.length === 1 && Number(items[0].price_paisa) === 15000 && Number(items[0].mrp_paisa) === 20000
    && items[0].price_from === "normal" && Number(items[0].line_paisa) === 150000 && items[0].typed_price_paisa === null, JSON.stringify(items));
  ok("stock left Company", (await stockAt(q, place, S2)) === 30);
  const pays = await q(null, `select * from public.shop_payments where shop_id = $1`, [shop]);
  ok("paid now: a payment tied to the bill", pays.length === 1 && pays[0].sale_id === b.id && pays[0].kind === "payment"
    && Number(pays[0].amount_paisa) === 50000 && pays[0].created_by === U.manager, JSON.stringify(pays));
  ok("no counter payment", (await q(null, `select 1 from public.sale_payments where sale_id = $1`, [b.id])).length === 0);
  ok("owes the rest", (await balance(q, shop)).owes === 100000);
  await payShop(q, "manager", shop, 60000);
  ok("a later payment lowers it", (await balance(q, shop)).owes === 40000);
  const log = await q(null, `select table_name from public.audit_log where actor_id = $1 and action = 'insert' and table_name in ('sales', 'sale_items', 'shop_payments') order by id`, [U.manager]);
  ok("logged with who", log.map((l) => l.table_name).join() === "sales,sale_items,shop_payments,shop_payments", JSON.stringify(log));
});

await check("oldest bill first; a cancelled bill's money stays", async ({ q }) => {
  const { shop, place } = await shopSetup(q);
  const a = await shopBill(q, "manager", shop, { qty: 2, total: 30000 });
  const b = await shopBill(q, "manager", shop, { qty: 4, total: 60000, pay: [{ method: "cash", amount_paisa: 20000 }] });
  await payShop(q, "manager", shop, 40000);
  ok("30,000 to the first, 10,000 to the second", (await owed(q, a.id)) === 0 && (await owed(q, b.id)) === 30000);
  await q("manager", `select public.cancel_sale($1, 'Got 1, not 2')`, [a.id]);
  ok("the goods go back to Company", (await stockAt(q, place, S2)) === 36);
  ok("its money moves to the other bill", (await owed(q, b.id)) === 0 && (await balance(q, shop)).account === 0);
  ok("a cancelled bill has no balance", (await billBalance(q, a.id)) === undefined);
  await q("manager", `select public.cancel_sale($1, 'All wrong')`, [b.id]);
  ok("then waits on the account", (await balance(q, shop)).account === 60000 && (await balance(q, shop)).owes === 0);
  const c = await shopBill(q, "manager", shop, { qty: 5, total: 75000, account: 60000 });
  ok("the next bill uses it", (await owed(q, c.id)) === 15000 && Number((await saleRow(q, c.id)).from_account_paisa) === 60000);
  ok("and the account is empty", (await balance(q, shop)).account === 0 && (await balance(q, shop)).owes === 15000);
});

await check("shop bill: saved twice makes one; the same for a payment", async ({ q, err }) => {
  const { shop, place } = await shopSetup(q);
  const p = JSON.stringify(billJson(shop, { qty: 2, total: 30000, pay: [{ method: "cash", amount_paisa: 10000 }] }));
  const r1 = (await q("manager", saveBillSql, [p]))[0].r;
  const r2 = (await q("manager", saveBillSql, [p]))[0].r;
  ok("the same answer", r1.id === r2.id && r1.code === r2.code && Number(r2.total_paisa) === 30000, JSON.stringify([r1, r2]));
  ok("one bill", (await q(null, `select 1 from public.sales where shop_id = $1`, [shop])).length === 1);
  ok("one set of stock lines", (await stockAt(q, place, S2)) === 38);
  ok("one payment", (await q(null, `select 1 from public.shop_payments where shop_id = $1`, [shop])).length === 1);
  const pay = JSON.stringify(await payJson(q, shop, 5000, {}));
  const p1 = (await q("manager", `select public.save_shop_payment($1::jsonb) as r`, [pay]))[0].r;
  const p2 = (await q("manager", `select public.save_shop_payment($1::jsonb) as r`, [pay]))[0].r;
  ok("a payment: the same id", p1 === p2 && (await q(null, `select 1 from public.shop_payments where shop_id = $1`, [shop])).length === 2);
  ok("owed once", (await balance(q, shop)).owes === 15000);

  const other = await saveShop(q, "admin", { ...EX, name: "Gupta Store", phone: "9851000000" });
  await q("admin", setCredit, [other, true, 2000000, 30]);
  const moved = JSON.parse(p);
  moved.shop_id = other;
  ok("the same bill id for another shop", /^42501.*not_allowed/.test((await err("manager", saveBillSql, [JSON.stringify(moved)])) ?? ""));
  const movedPay = { ...JSON.parse(pay), shop_id: other };
  ok("the same payment id for another shop", /^42501.*not_allowed/.test((await err("manager", `select public.save_shop_payment($1::jsonb)`, [JSON.stringify(movedPay)])) ?? ""));
  ok("a payment id used as money given back", /^42501.*not_allowed/.test((await err("manager", `select public.give_money_back($1::jsonb)`, [pay])) ?? ""));
});

await check("shop bill: a bounced cheque makes its bills owed again, with their own pay-by dates", async ({ q }) => {
  const { shop } = await shopSetup(q);
  const a = await shopBill(q, "manager", shop, { qty: 2, total: 30000 });
  await q("admin", setCredit, [shop, true, 2000000, 10]);
  const b = await shopBill(q, "manager", shop, { qty: 2, total: 30000 });
  const cheque = await payShop(q, "accountant", shop, 60000, { method: "cheque", reference: " NIC  123456 " });
  ok("the cheque's number, tidied", (await q(null, `select reference from public.shop_payments where id = $1`, [cheque]))[0].reference === "NIC 123456");
  ok("it paid both", (await owed(q, a.id)) === 0 && (await owed(q, b.id)) === 0);
  await q("manager", cancelPay, [cheque, "  Bounced  "]);
  const p = (await q(null, `select * from public.shop_payments where id = $1`, [cheque]))[0];
  ok("cancelled, with who and why", p.cancelled_at !== null && p.cancelled_by === U.manager && p.cancel_reason === "Bounced", JSON.stringify(p));
  ok("both owe in full again", (await owed(q, a.id)) === 30000 && (await owed(q, b.id)) === 30000);
  const dates = await q(null, `select (s.due_on - public.nepal_today()) as days from public.sales s where s.id in ($1, $2) order by s.code`, [a.id, b.id]);
  ok("each keeps its own days", dates.map((d) => d.days).join() === "30,10", JSON.stringify(dates));
});

await check("shop bill: credit and the limit", async ({ q, err }) => {
  const { shop } = await shopSetup(q);
  await q("admin", setCredit, [shop, false, null, null]);
  ok("credit off, with baki", /no_credit/.test((await tryBill(err, "manager", shop, { qty: 1, total: 15000 })) ?? ""));
  ok("credit off, ticked: still no", /no_credit/.test((await tryBill(err, "admin", shop, { qty: 1, total: 15000, allow_over_limit: true })) ?? ""));
  const paid = await shopBill(q, "manager", shop, { qty: 1, total: 15000, pay: [{ method: "esewa", amount_paisa: 15000 }] });
  const ps = await saleRow(q, paid.id);
  ok("credit off but paid in full: saved, due today", ps.credit_days === 0 && (await q(null, `select ($1::date = public.nepal_today()) as t`, [ps.due_on]))[0].t, JSON.stringify(ps));

  await q("admin", setCredit, [shop, true, 30000, 30]);
  ok("limit exactly reached", (await tryBill(err, "manager", shop, { qty: 2, total: 30000 })) === null);
  const over = billJson(shop, { qty: 1, total: 15000, pay: [{ method: "cash", amount_paisa: 14999 }] });
  ok("1 paisa over, and by how much", (await errDetail("manager", saveBillSql, [JSON.stringify(over)])) === "over_limit 1");
  ok("ticked by someone without Manage shop credit", /no_over_limit/.test((await err("manager", saveBillSql, [JSON.stringify({ ...over, allow_over_limit: true })])) ?? ""));
  const allowed = (await q("admin", saveBillSql, [JSON.stringify({ ...over, allow_over_limit: true })]))[0].r;
  ok("ticked by Super Admin: saved, with who", (await saleRow(q, allowed.id)).over_limit_by === U.admin);
  await grant(q, "manager", "shops.credit");
  const byManager = (await q("manager", saveBillSql, [JSON.stringify({ ...over, id: newId(), allow_over_limit: true })]))[0].r;
  ok("and by a manager given Manage shop credit", (await saleRow(q, byManager.id)).over_limit_by === U.manager);
  const unneeded = await shopBill(q, "admin", shop, { qty: 1, total: 15000, pay: [{ method: "cash", amount_paisa: 15000 }], allow_over_limit: true });
  ok("a tick that wasn't needed", (await saleRow(q, unneeded.id)).over_limit_by === null);
});

await check("shop bill: late on the right day; the shop's days don't move it", async ({ q }) => {
  const { shop } = await shopSetup(q);
  const a = await shopBill(q, "manager", shop, { qty: 2, total: 30000 });
  await dueDaysAgo(q, a.id, 0);
  let bb = await billBalance(q, a.id);
  ok("pay by today: not late", bb.late_days === 0 && (await balance(q, shop)).late === 0, JSON.stringify(bb));
  await dueDaysAgo(q, a.id, 1);
  bb = await billBalance(q, a.id);
  ok("pay by yesterday: 1 day late", bb.late_days === 1 && (await balance(q, shop)).late === 30000, JSON.stringify(bb));
  await q("admin", setCredit, [shop, true, 2000000, 60]);
  bb = await billBalance(q, a.id);
  ok("changing the shop's days changes neither", bb.late_days === 1 && (await balance(q, shop)).late === 30000, JSON.stringify(bb));
  const b = await shopBill(q, "manager", shop, { qty: 1, total: 15000 });
  ok("a late shop's new bill is saved", (await owed(q, b.id)) === 15000 && (await balance(q, shop)).owes === 45000 && (await balance(q, shop)).late === 30000);
  await payShop(q, "manager", shop, 30000);
  ok("paid: not late any more", (await billBalance(q, a.id)).late_days === 0 && (await balance(q, shop)).late === 0);
});

await check("shop bill: every refusal", async ({ q, err }) => {
  const { shop, place } = await shopSetup(q);
  const sr = await saveShop(q, "admin", SR);
  ok("a showroom: no bill", /not_external/.test((await tryBill(err, "admin", sr, { qty: 1, total: 15000 })) ?? ""));
  ok("a showroom: no payment", /not_external/.test((await tryPay(err, q, "admin", sr, 100)) ?? ""));
  ok("a shop that isn't there", /shop_gone/.test((await tryBill(err, "admin", U.admin, { qty: 1, total: 15000 })) ?? "")
    && /shop_gone/.test((await tryPay(err, q, "admin", U.admin, 100)) ?? ""));

  ok("no shop price", /no_shop_price/.test((await tryBill(err, "manager", shop, { qty: 1, total: 15000, variant: S1 })) ?? ""));
  await q("admin", `update public.product_variants set mrp_paisa = 20000 where id = $1`, [S1]);
  const old = (await one(`insert into public.product_batches (variant_id, batch_no, expires_on) values ($1, 'X9', '2026-01-01') returning id`, [S1])).id;
  await moveIn(q, "store", { location_id: place, variant_id: S1, batch_id: old, qty: 5 });
  ok("only expired stock", /expired/.test((await tryBill(err, "manager", shop, { qty: 1, total: 15000, variant: S1 })) ?? ""));
  ok("41 of 40", /not_enough/.test((await tryBill(err, "manager", shop, { qty: 41, total: 615000 })) ?? ""));
  ok("an old total", /price_changed/.test((await tryBill(err, "manager", shop, { qty: 1, total: 16000 })) ?? ""));
  ok("old account money", /account_changed/.test((await tryBill(err, "manager", shop, { qty: 1, total: 15000, account: 100 })) ?? ""));
  ok("paid more than is left", /overpaid/.test((await tryBill(err, "manager", shop, { qty: 1, total: 15000, pay: [{ method: "cash", amount_paisa: 15001 }] })) ?? ""));
  ok("a bad way to pay", /bad_payments/.test((await tryBill(err, "manager", shop, { qty: 1, total: 15000, pay: [{ method: "card", amount_paisa: 100 }] })) ?? ""));
  ok("no items", /no_items/.test((await tryBill(err, "manager", shop, { qty: 1, total: 0, lines: [] })) ?? ""));

  const a = await shopBill(q, "manager", shop, { qty: 2, total: 30000 });
  ok("a payment over what is owed, and what is owed",
    (await errDetail("manager", `select public.save_shop_payment($1::jsonb)`, [JSON.stringify(await payJson(q, shop, 30001, {}))])) === "over_owed 30000");
  const tomorrow = (await q(null, `select (public.nepal_today() + 1)::text as d`))[0].d;
  ok("tomorrow's date", /future_date/.test((await tryPay(err, q, "manager", shop, 100, { paid_on: tomorrow })) ?? ""));
  ok("a bad amount", /bad_amount/.test((await tryPay(err, q, "manager", shop, 0)) ?? ""));

  await switchShop(q, "admin", shop, false);
  ok("a switched-off shop: no bill", /shop_off/.test((await tryBill(err, "manager", shop, { qty: 1, total: 15000 })) ?? ""));
  const pay = await payShop(q, "manager", shop, 30000);
  ok("but its payment is taken", (await balance(q, shop)).owes === 0);
  await switchShop(q, "admin", shop, true);

  await q("manager", `select public.cancel_sale($1, 'Wrong shop')`, [a.id]);
  ok("we owe the shop", (await balance(q, shop)).account === 30000);
  ok("giving back more than the account", /over_account/.test((await tryGiveBack(err, q, "manager", shop, 30001)) ?? ""));
  const back = await giveBack(q, "manager", shop, 10000);
  ok("given back", (await balance(q, shop)).account === 20000);
  ok("its payment can't be cancelled now", /given_back/.test((await err("manager", cancelPay, [pay, "Typed twice"])) ?? ""));
  await q("manager", cancelPay, [back, "Not given yet"]);
  ok("cancel the give-back first, then the payment", (await err("manager", cancelPay, [pay, "Typed twice"])) === null && (await balance(q, shop)).account === 0);
  ok("no reason", /bad_reason/.test((await err("manager", cancelPay, [back, "  "])) ?? ""));
  ok("a payment that isn't there", /not_found/.test((await err("manager", cancelPay, [U.admin, "x"])) ?? ""));
});

await check("shop bill: who may do what, and who reads it", async ({ q, err }) => {
  const { shop } = await shopSetup(q);
  const a = await shopBill(q, "manager", shop, { qty: 2, total: 30000 });
  const pay = await payShop(q, "manager", shop, 1000);
  for (const who of ["store", "anon"]) {
    const no = (e) => /not_allowed|permission denied/.test(e ?? "");
    ok(`${who}: no bill`, no(await tryBill(err, who, shop, { qty: 1, total: 15000 })));
    ok(`${who}: no payment`, no(await tryPay(err, q, who, shop, 100)));
    ok(`${who}: no money back`, no(await tryGiveBack(err, q, who, shop, 100)));
    ok(`${who}: no cancel`, no(await err(who, cancelPay, [pay, "x"])));
  }
  ok("store: no items to bill", (await q("store", `select * from public.shop_bill_items($1)`, [shop])).length === 0);
  ok("store: no balances", (await q("store", `select * from public.shop_balances()`)).length === 0 && (await q("store", `select * from public.shop_bill_balances()`)).length === 0);
  ok("store reads no shop payments", (await q("store", `select * from public.shop_payments`)).length === 0);
  ok("store reads no shop bills", (await q("store", `select * from public.sales where shop_id is not null`)).length === 0);

  ok("accountant takes a payment", (await tryPay(err, q, "accountant", shop, 1000)) === null);
  ok("accountant: no bill", /^42501.*not_allowed/.test((await tryBill(err, "accountant", shop, { qty: 1, total: 15000 })) ?? ""));
  ok("accountant: no cancel", /^42501.*not_allowed/.test((await err("accountant", cancelPay, [pay, "x"])) ?? ""));
  ok("accountant: no money back", /^42501.*not_allowed/.test((await tryGiveBack(err, q, "accountant", shop, 100)) ?? ""));
  ok("accountant reads the shop's bill, its items and payments", (await q("accountant", `select 1 from public.sales where id = $1`, [a.id])).length === 1
    && (await q("accountant", `select 1 from public.sale_items where sale_id = $1`, [a.id])).length === 1
    && (await q("accountant", `select 1 from public.shop_payments where shop_id = $1`, [shop])).length === 2);
  ok("accountant reads balances", (await q("accountant", `select * from public.shop_balances($1)`, [shop])).length === 1);

  await grant(q, "store", "sales.create");
  ok("only Make sales: no shop bill", /^42501.*not_allowed/.test((await tryBill(err, "store", shop, { qty: 1, total: 15000 })) ?? ""));
  await grant(q, "manager", "shops.sell", false);
  ok("a manager without Sell to shops", /^42501.*not_allowed/.test((await tryBill(err, "manager", shop, { qty: 1, total: 15000 })) ?? ""));
  ok("nobody writes the table", /permission denied/.test((await err("admin", `insert into public.shop_payments (shop_id, kind, paid_on, amount_paisa, method) values ($1, 'payment', now(), 1, 'cash')`, [shop])) ?? ""));
});

await check("shop bill items: the shop's price, at the default place, sizes with no counter price too", async ({ q }) => {
  const { shop } = await shopSetup(q);
  const rows = async (who = "manager") => q(who, `select * from public.shop_bill_items($1)`, [shop]);
  const s2 = async () => (await rows()).find((r) => r.variant_id === S2);
  let r = await s2();
  ok("the normal percentage", Number(r.price_paisa) === 15000 && r.price_from === "normal" && Number(r.mrp_paisa) === 20000
    && JSON.stringify(r.qty_prices) === "[]" && r.batches.length === 1 && r.batches[0].qty === 40 && r.product_name === "Harpic", JSON.stringify(r));
  await q("admin", setPct, [shop, 28]);
  r = await s2();
  ok("the shop's own", Number(r.price_paisa) === 14400 && r.price_from === "shop", JSON.stringify(r));
  await q("admin", `update public.product_variants set shop_price_paisa = 15500 where id = $1`, [S2]);
  r = await s2();
  ok("the rupee price", Number(r.price_paisa) === 15500 && r.price_from === "typed", JSON.stringify(r));
  const s1 = (await rows()).find((x) => x.variant_id === S1);
  ok("a size with no price at all is listed, with none", s1 && s1.price_paisa === null && s1.price_from === null, JSON.stringify(s1));
  const sold = await shopBill(q, "manager", shop, { qty: 2, total: 31000 });
  const it = (await itemRows(q, sold.id))[0];
  ok("the bill used the rupee price", Number(it.price_paisa) === 15500 && it.price_from === "typed", JSON.stringify(it));
});

await check("shop bill: old bills stay as they were", async ({ q }) => {
  const { shop } = await shopSetup(q);
  const b = await shopBill(q, "manager", shop, { qty: 2, total: 30000 });
  const before = JSON.stringify([await saleRow(q, b.id), await itemRows(q, b.id)]);
  await q("admin", `update public.product_variants set mrp_paisa = 30000 where id = $1`, [S2]);
  await q("admin", setNormal, [30]);
  await q("admin", setPct, [shop, 28]);
  await q("admin", setCredit, [shop, true, 5000000, 60]);
  await saveShop(q, "admin", { ...EX, id: shop, name: "Sharma Store", phone: "9851111111" });
  ok("row and items the same", JSON.stringify([await saleRow(q, b.id), await itemRows(q, b.id)]) === before);
});

await check("shop payments are final; cancelled once", async ({ q, err }) => {
  const { shop } = await shopSetup(q);
  await shopBill(q, "manager", shop, { qty: 2, total: 30000 });
  const pay = await payShop(q, "manager", shop, 1000, { note: " Paid at  the door " });
  ok("note tidied", (await q(null, `select note from public.shop_payments where id = $1`, [pay]))[0].note === "Paid at the door");
  ok("not edited, even by the owner", /shop_payment_is_final/.test((await err(null, `update public.shop_payments set amount_paisa = 1 where id = $1`, [pay])) ?? ""));
  ok("not deleted, even by the owner", /shop_payment_is_final/.test((await err(null, `delete from public.shop_payments where id = $1`, [pay])) ?? ""));
  ok("not emptied", /truncate|ledger|final/i.test((await err(null, `truncate public.shop_payments cascade`)) ?? ""));
  await q("manager", cancelPay, [pay, "Wrong"]);
  ok("cancelled twice", /already_cancelled/.test((await err("manager", cancelPay, [pay, "Again"])) ?? ""));
  const log = await q(null, `select action, actor_id from public.audit_log where table_name = 'shop_payments' order by id`);
  ok("logged: added and cancelled, with who", log.map((l) => `${l.action}:${l.actor_id === U.manager}`).join() === "insert:true,update:true", JSON.stringify(log));
});

await check("the counter: a plain sale leaves every new column empty", async ({ q }) => {
  const { sr } = await counterSetup(q);
  const r = await sell(q, "manager", sale(sr));
  const s = await saleRow(q, r.id);
  const cols = ["shop_id", "agent_id", "credit_days", "due_on", "over_limit_by", "delivered_by", "from_account_paisa", "customer_address", "customer_pan"];
  ok("sale", cols.every((c) => c in s && s[c] === null), JSON.stringify(s));
  const it = (await itemRows(q, r.id))[0];
  ok("item", "mrp_paisa" in it && it.mrp_paisa === null && it.price_from === null, JSON.stringify(it));
  ok("not in the shop balances", (await q("admin", `select * from public.shop_bill_balances() where sale_id = $1`, [r.id])).length === 0);
});

// ---------------------------------------------------------------- T38 sold and received: sales_summary().received, the bell's received_paisa

const dayStart = (d) => `${d}T00:00:00+05:45`;
const daysAgo = async (q, n) => (await q(null, `select (public.nepal_today() - $1::int)::text as d`, [n]))[0].d;

await check("sold on the day, received on the day the money comes", async ({ q }) => {
  const { shop } = await shopSetup(q);
  const todayStart = dayStart(await todayIs(q));
  const yesterday = await daysAgo(q, 1);
  const b = await shopBill(q, "admin", shop, { qty: 10, total: 150000, pay: [{ method: "cash", amount_paisa: 50000 }] });
  await payShop(q, "admin", shop, 60000, { method: "cheque", paid_on: yesterday });
  const s = await summary(q, "admin", todayStart);
  ok("sold today", Number(s.total) === 150000, JSON.stringify(s));
  ok("received today", Number(s.received) === 50000 && Number(s.methods.cash) === 50000 && !s.methods.cheque, JSON.stringify(s));
  const y = await summary(q, "admin", dayStart(yesterday), todayStart);
  ok("yesterday: the cheque, nothing sold", Number(y.total) === 0 && Number(y.received) === 60000 && Number(y.methods.cheque) === 60000, JSON.stringify(y));
  await q("admin", `select public.cancel_sale($1, 'Wrong')`, [b.id]);
  const after = await summary(q, "admin", todayStart);
  ok("cancelled: not sold, but the money did come in", Number(after.total) === 0 && Number(after.received) === 50000, JSON.stringify(after));
});

await check("received: counter sales as before; a cancelled one counts in neither", async ({ q }) => {
  const { sr } = await places(q);
  const todayStart = dayStart(await todayIs(q));
  const at = new Date().toISOString();
  await rawSale(q, { at, place: sr.id, lines: [{ variant: S1, qty: 2, line: 30000 }], pay: { cash: 10000, esewa: 20000 } });
  await rawSale(q, { at, place: sr.id, lines: [{ variant: S1, qty: 1, line: 9000 }], cancelled: true });
  const s = await summary(q, "admin", todayStart);
  ok("sold and received the same", Number(s.total) === 30000 && Number(s.received) === 30000, JSON.stringify(s));
  ok("by way", Number(s.methods.cash) === 10000 && Number(s.methods.esewa) === 20000, JSON.stringify(s.methods));
});

await check("received: money given back lowers it, and its way; a cancelled payment isn't counted", async ({ q }) => {
  const { shop } = await shopSetup(q);
  const todayStart = dayStart(await todayIs(q));
  const b = await shopBill(q, "admin", shop, { qty: 2, total: 30000, pay: [{ method: "cash", amount_paisa: 30000 }] });
  await q("admin", `select public.cancel_sale($1, 'Wrong')`, [b.id]);
  await giveBack(q, "admin", shop, 10000, { method: "esewa" });
  let s = await summary(q, "admin", todayStart);
  ok("30,000 in, 10,000 back", Number(s.received) === 20000 && Number(s.methods.cash) === 30000 && Number(s.methods.esewa) === -10000, JSON.stringify(s));
  await shopBill(q, "admin", shop, { qty: 4, total: 60000, account: 20000 });
  const pay = await payShop(q, "admin", shop, 5000, { method: "bank" });
  s = await summary(q, "admin", todayStart);
  ok("a later payment counts", Number(s.received) === 25000 && Number(s.methods.bank) === 5000, JSON.stringify(s));
  await q("admin", cancelPay, [pay, "Bounced"]);
  s = await summary(q, "admin", todayStart);
  ok("cancelled: not counted", Number(s.received) === 20000 && !s.methods.bank, JSON.stringify(s));
  ok("received is the sum of the ways", Number(s.received) === Object.values(s.methods).reduce((a, n) => a + Number(n), 0), JSON.stringify(s));
});

await check("received: shops' money only under the default place, and under who took it", async ({ q }) => {
  const { shop, place } = await shopSetup(q);
  const { sr } = await places(q);
  const todayStart = dayStart(await todayIs(q));
  await shopBill(q, "admin", shop, { qty: 2, total: 30000 });
  await payShop(q, "manager", shop, 10000);
  ok("the default place", Number((await summary(q, "admin", todayStart, null, null, place)).received) === 10000);
  ok("another place: none", Number((await summary(q, "admin", todayStart, null, null, sr.id)).received) === 0);
  ok("the manager took it", Number((await summary(q, "admin", todayStart, null, U.manager)).received) === 10000);
  const mine = await summary(q, "admin", todayStart, null, U.admin);
  ok("not the admin, who made the bill", Number(mine.received) === 0 && Number(mine.total) === 30000, JSON.stringify(mine));
});

await check("received: a shop bill's profit counts on its day", async ({ q }) => {
  const { shop } = await shopSetup(q);
  const todayStart = dayStart(await todayIs(q));
  await q("admin", `insert into public.product_costs (variant_id, cost_paisa) values ($1, 10000)`, [S2]);
  await shopBill(q, "admin", shop, { qty: 2, total: 30000 });
  const s = await summary(q, "admin", todayStart);
  ok("profit 2 × (150 − 100)", Number(s.profit) === 10000 && Number(s.received) === 0, JSON.stringify(s));
});

await check("the bell: sold and received; a day with only a payment gets one for the default place", async ({ q }) => {
  const { shop, place } = await shopSetup(q);
  const today = await todayIs(q);
  const yesterday = await daysAgo(q, 1);
  const tomorrow = (await q(null, `select (public.nepal_today() + 1)::text as d`))[0].d;
  await shopBill(q, "admin", shop, { qty: 4, total: 60000, pay: [{ method: "cash", amount_paisa: 20000 }] });
  await payShop(q, "manager", shop, 5000, { paid_on: yesterday });
  const day = async (who) => alerts(q, who, dayStart(tomorrow), ["sales"]);
  const all = await day("admin");
  const t = all.find((a) => a.key.endsWith(today));
  const y = all.find((a) => a.key.endsWith(yesterday));
  ok("today: sold 600, received 200", t && Number(t.total_paisa) === 60000 && Number(t.received_paisa) === 20000 && t.location_id === place, JSON.stringify(all));
  ok("yesterday: no bill, received 50", y && y.bills === 0 && Number(y.total_paisa) === 0 && Number(y.received_paisa) === 5000 && y.location_id === place, JSON.stringify(all));
  await grant(q, "store", "sales.view_own");
  ok("See own sales: none of it (store took none)", (await day("store")).length === 0);
  await grant(q, "manager", "sales.view_all", false);
  const own = await day("manager");
  ok("the manager's own: only the payment he took", own.length === 1 && own[0].key === `mysales:${place}:${yesterday}` && Number(own[0].received_paisa) === 5000, JSON.stringify(own));
});

await check("stock_movement_list for one product (T41)", async ({ q }) => {
  const { wh, sr } = await places(q);
  const other = (await q(null, `insert into public.products (name, category_id) values ('Vim', $1) returning id`, [cat]))[0].id;
  const O1 = (await q(null, `insert into public.product_variants (product_id, size, unit) values ($1, '200g', 'bottle') returning id`, [other]))[0].id;
  await moveIn(q, "store", { variant_id: S1, qty: 8 });
  await moveIn(q, "store", { variant_id: S2, batch_id: B2, qty: 5 });
  await moveIn(q, "store", { variant_id: O1, qty: 3 });
  await transfer(q, "store", { from_location_id: wh.id, to_location_id: sr.id, items: [{ variant_id: S1, batch_id: null, qty: 2 }] });
  const mine = await q("store", `select product_id from public.stock_movement_list(50, null, $1)`, [prod]);
  ok("only Harpic's lines, both sizes", mine.length === 4 && mine.every((r) => r.product_id === prod), JSON.stringify(mine));
  const here = await q("store", `select location_id, product_id from public.stock_movement_list(50, $1, $2)`, [sr.id, prod]);
  ok("one place and one product", here.length === 1 && here[0].location_id === sr.id && here[0].product_id === prod, JSON.stringify(here));
  ok("the other product alone", (await q("store", `select id from public.stock_movement_list(50, null, $1)`, [other])).length === 1);
  ok("without a product: every line, as before", (await q("store", `select id from public.stock_movement_list(50)`)).length === 5);
  ok("two arguments still work", (await q("store", `select id from public.stock_movement_list(50, $1)`, [wh.id])).length === 4);
  await grant(q, "store", "stock.view", false);
  await grant(q, "store", "stock.move", false);
  ok("no See stock or Move stock: nothing", (await q("store", `select id from public.stock_movement_list(50, null, $1)`, [prod])).length === 0);
  ok("anon can't call it", (await q(null, `select has_function_privilege('anon', 'public.stock_movement_list(integer, uuid, uuid)', 'execute') as v`))[0].v === false);
});


// ---------------------------------------------------------------- T45 agents, their bags and their shops

U.ram = "00000000-0000-4000-8000-000000000045";
U.shyam = "00000000-0000-4000-8000-000000000046";
const setAgentSql = `select public.set_agent($1, $2) as id`;
const setShopAgentSql = `select public.set_shop_agent($1, $2)`;
/**
 * Agents Ram and Shyam (Agent role, each switched on), Sharma Kirana (Ram's,
 * credit Rs 20,000), Gita Store (Shyam's), Hari Store (no agent), 40 Harpic 1L
 * in Company and 20 of them in Ram's bag.
 */
const agentsSetup = async (q) => {
  for (const [who, name] of [["ram", "Ram Thapa"], ["shyam", "Shyam KC"]]) {
    await q(null, `insert into auth.users (id, email) values ($1, $2)`, [U[who], `${who}@t.test`]);
    await q(null, `insert into public.profiles (id, full_name, email, role_id) values ($1, $2, $3, $4)`, [U[who], name, `${who}@t.test`, await role("Agent")]);
  }
  const ramBag = (await q("admin", setAgentSql, [U.ram, true]))[0].id;
  const shyamBag = (await q("admin", setAgentSql, [U.shyam, true]))[0].id;
  const { shop: sharma, place } = await shopSetup(q);
  const gita = await saveShop(q, "admin", { ...EX, name: "Gita Store", phone: "9841000001" });
  const hari = await saveShop(q, "admin", { ...EX, name: "Hari Store", phone: "9841000002" });
  await q("admin", setCredit, [gita, true, 2000000, 30]);
  await q("admin", setCredit, [hari, true, 2000000, 30]);
  await q("admin", setShopAgentSql, [sharma, U.ram]);
  await q("admin", setShopAgentSql, [gita, U.shyam]);
  await transfer(q, "store", { from_location_id: place, to_location_id: ramBag, items: [{ variant_id: S2, batch_id: B2, qty: 20 }] });
  return { ramBag, shyamBag, sharma, gita, hari, place };
};

await check("agents: switching someone on makes his bag; once; only Super Admin", async ({ q, err }) => {
  const { ramBag, shyamBag } = await agentsSetup(q);
  const bag = (await q(null, `select * from public.locations where id = $1`, [ramBag]))[0];
  ok("Ram Thapa's bag, a bag, his, never selling", bag?.name === "Ram Thapa's bag" && bag.kind === "bag" && bag.agent_id === U.ram
    && bag.selling_on === false && bag.deleted_at === null, JSON.stringify(bag));
  ok("on again: the same bag", (await q("admin", setAgentSql, [U.ram, true]))[0].id === ramBag);
  ok("two agents, two bags", ramBag !== shyamBag);
  ok("my_bag: Ram's", (await q("ram", `select public.my_bag() as b`))[0].b === ramBag);
  ok("my_bag: none for the Manager", (await q("manager", `select public.my_bag() as b`))[0].b === null);
  ok("a Manager can't make an agent", (await err("manager", setAgentSql, [U.store, true]))?.includes("not_allowed"));
  ok("Super Admin can't be an agent", (await err("admin", setAgentSql, [U.admin, true]))?.includes("not_allowed"));
  ok("a bag never sells at the counter", (await err("admin", `update public.locations set selling_on = true where id = $1`, [ramBag])) !== null);
  ok("only bags have an agent", (await err(null, `update public.locations set agent_id = $1 where is_default`, [U.ram])) !== null);
  const log = await q(null, `select 1 from public.audit_log where table_name = 'locations' and row_key ->> 'id' = $1::text and action = 'insert' and actor_id = $2`, [ramBag, U.admin]);
  ok("the change log says who made the bag", log.length === 1);
});

await check("agents: Ram sees only his own shops, their bills, payments and papers", async ({ q }) => {
  const { sharma, gita, hari } = await agentsSetup(q);
  const own = await shopBill(q, "ram", sharma, { qty: 2, total: 30000, pay: [{ method: "cash", amount_paisa: 10000 }] });
  const g = await shopBill(q, "manager", gita, { qty: 2, total: 30000, pay: [{ method: "cash", amount_paisa: 10000 }] });
  await shopBill(q, "manager", hari, { qty: 1, total: 15000 });
  await q("admin", `insert into public.shop_documents (shop_id, name, path) values ($1, 'PAN', $2)`, [gita, `${gita}/1.webp`]);
  await q("admin", `insert into public.shop_documents (shop_id, name, path) values ($1, 'PAN', $2)`, [sharma, `${sharma}/1.webp`]);
  const shops = await q("ram", `select id from public.shops`);
  ok("shops: only Sharma", shops.length === 1 && shops[0].id === sharma, JSON.stringify(shops));
  const bills = await q("ram", `select id from public.sales where shop_id is not null`);
  ok("shop bills: only his", bills.length === 1 && bills[0].id === own.id, JSON.stringify(bills));
  ok("Gita's bill's items: none", (await q("ram", `select 1 from public.sale_items where sale_id = $1`, [g.id])).length === 0);
  const pays = await q("ram", `select shop_id from public.shop_payments`);
  ok("payments: only Sharma's", pays.length === 1 && pays[0].shop_id === sharma, JSON.stringify(pays));
  const bal = await q("ram", `select shop_id from public.shop_balances()`);
  ok("shop_balances: only Sharma", bal.length === 1 && bal[0].shop_id === sharma, JSON.stringify(bal));
  ok("shop_balances(Gita): nothing", (await q("ram", `select 1 from public.shop_balances($1)`, [gita])).length === 0);
  const bb = await q("ram", `select shop_id from public.shop_bill_balances()`);
  ok("shop_bill_balances: only Sharma's", bb.length === 1 && bb[0].shop_id === sharma, JSON.stringify(bb));
  ok("shop_bill_items(Gita): nothing", (await q("ram", `select 1 from public.shop_bill_items($1)`, [gita])).length === 0);
  const docs = await q("ram", `select shop_id from public.shop_documents`);
  ok("papers: only Sharma's", docs.length === 1 && docs[0].shop_id === sharma, JSON.stringify(docs));
  ok("can't add a paper to Gita", (await q("ram", `select public.may_edit_shop($1) as v`, [gita]))[0].v === false
    && (await q("ram", `select public.may_edit_shop($1) as v`, [sharma]))[0].v === true);
  ok("may_see_shop", (await q("ram", `select public.may_see_shop($1) as a, public.may_see_shop($2) as b, public.may_see_shop($3) as c`, [sharma, gita, hari]))
    .every((r) => r.a === true && r.b === false && r.c === false));
  // The office, as before.
  ok("the Manager reads all three shops", (await q("manager", `select id from public.shops where id in ($1, $2, $3)`, [sharma, gita, hari])).length === 3);
  ok("the Manager reads all three bills", (await q("manager", `select id from public.sales where shop_id is not null`)).length === 3);
  ok("the Manager's balances: all three", (await q("manager", `select shop_id from public.shop_balances() where shop_id in ($1, $2, $3)`, [sharma, gita, hari])).length === 3);
  ok("may_see_shop: true for the office", (await q("manager", `select public.may_see_shop($1) as v`, [gita]))[0].v === true);
});

await check("agents: Ram sees only his bag's stock", async ({ q, err }) => {
  const { ramBag, place } = await agentsSetup(q);
  await grant(q, "ram", "stock.view");
  const lines = await q("ram", `select location_id from public.stock_movements`);
  ok("stock lines: only his bag", lines.length === 1 && lines[0].location_id === ramBag, JSON.stringify(lines));
  const list = await q("ram", `select location_id from public.stock_movement_list(50)`);
  ok("stock_movement_list: only his bag", list.length === 1 && list[0].location_id === ramBag, JSON.stringify(list));
  ok("stock_movement_list at Company: nothing", (await q("ram", `select 1 from public.stock_movement_list(50, $1)`, [place])).length === 0);
  const sizes = await q("ram", `select on_hand from public.stock_sizes($1) where variant_id = $2`, [place, S2]);
  ok("stock_sizes at Company: his bag's numbers", sizes.length === 1 && Number(sizes[0].on_hand) === 20, JSON.stringify(sizes));
  const all = await q("ram", `select on_hand from public.stock_sizes(null, true) where variant_id = $1`, [S2]);
  ok("stock_sizes everywhere: his bag's numbers", Number(all[0]?.on_hand) === 20, JSON.stringify(all));
  const piles = await q("ram", `select qty from public.stock_piles($1) where variant_id = $2 and batch_id = $3`, [place, S2, B2]);
  ok("stock_piles at Company: his bag's", Number(piles[0]?.qty) === 20, JSON.stringify(piles));
  const seen = await q("ram", `select id from public.locations`);
  ok("places: only his bag", seen.length === 1 && seen[0].id === ramBag, JSON.stringify(seen));
  ok("transfer slips: only his bag's", (await q("ram", `select 1 from public.stock_transfers where $1 not in (from_location_id, to_location_id)`, [ramBag])).length === 0
    && (await q("ram", `select 1 from public.stock_transfers`)).length === 1);
  await grant(q, "ram", "stock.view", false);
  ok("without See stock: still his bag", (await q("ram", `select 1 from public.stock_movements`)).length === 1);
  // The office, as before.
  ok("the Storekeeper sees both places' lines", (await q("store", `select distinct location_id from public.stock_movements`)).length === 2);
  ok("the Storekeeper's stock_sizes at Company: 20", Number((await q("store", `select on_hand from public.stock_sizes($1) where variant_id = $2`, [place, S2]))[0].on_hand) === 20);
  ok("everyone else reads every place", (await q("manager", `select 1 from public.locations where id in ($1, $2)`, [place, ramBag])).length === 2);
  // He moves nothing himself, whatever his switches.
  await grant(q, "ram", "stock.move");
  ok("no transfer slip", (await err("ram", `select public.transfer_stock($1::jsonb)`, [JSON.stringify({ from_location_id: ramBag, to_location_id: place, items: [{ variant_id: S2, batch_id: B2, qty: 1 }] })]))?.includes("not_allowed"));
  ok("no stock in", (await err("ram", `select public.move_stock($1::jsonb)`, [JSON.stringify({ kind: "in", location_id: ramBag, variant_id: S1, qty: 1 })]))?.includes("not_allowed"));
  await grant(q, "ram", "sales.create");
  ok("no counter sale at his bag", (await trySell(err, "ram", sale({ id: ramBag }, { lines: [{ variant_id: S2, qty: 1 }] })))?.includes("selling_off"));
});

await check("agents: a bill from his bag", async ({ q, err }) => {
  const { ramBag, sharma, gita, place } = await agentsSetup(q);
  ok("not for Gita", (await tryBill(err, "ram", gita, { qty: 1, total: 15000 }))?.includes("not_allowed"));
  const items = await q("ram", `select loose_qty, batches from public.shop_bill_items($1) where variant_id = $2`, [sharma, S2]);
  ok("his items come from his bag", items.length === 1 && items[0].batches.length === 1 && items[0].batches[0].qty === 20, JSON.stringify(items));
  const b = await shopBill(q, "ram", sharma, { qty: 10, total: 150000, pay: [{ method: "cash", amount_paisa: 50000 }], delivered_by: "Someone" });
  const s = await saleRow(q, b.id);
  ok("from his bag, with him as the agent", s.location_id === ramBag && s.agent_id === U.ram && s.sold_by === U.ram && s.delivered_by === null, JSON.stringify(s));
  ok("the bag has 10", (await stockAt(q, ramBag, S2)) === 10);
  ok("Company unchanged", (await stockAt(q, place, S2)) === 20);
  ok("11 more: not in his bag", (await tryBill(err, "ram", sharma, { qty: 11, total: 165000 }))?.includes("not_enough"));
  ok("the bag still has 10", (await stockAt(q, ramBag, S2)) === 10);
  const pay = (await q(null, `select created_by from public.shop_payments where sale_id = $1`, [b.id]))[0];
  ok("the payment says he took it", pay?.created_by === U.ram);
  // The office's bill for his shop: from Company, no agent.
  const m = await saleRow(q, (await shopBill(q, "manager", sharma, { qty: 1, total: 15000 })).id);
  ok("the office's bill: Company, no agent", m.location_id === place && m.agent_id === null, JSON.stringify(m));
  ok("the office's items: Company's", Number((await q("manager", `select batches from public.shop_bill_items($1) where variant_id = $2`, [sharma, S2]))[0].batches[0].qty) === 19);
});

await check("agents: over the limit he is stopped, allowance or not", async ({ q }) => {
  const { sharma } = await agentsSetup(q);
  await q("admin", setCredit, [sharma, true, 100000, 30]);
  await grant(q, "ram", "shops.credit");
  const e = await errDetail("ram", saveBillSql, [JSON.stringify(billJson(sharma, { qty: 10, total: 150000, allow_over_limit: true }))]);
  ok("over_limit", e?.startsWith("over_limit"), e);
  ok("the office still may", (await shopBill(q, "manager", sharma, { qty: 1, total: 15000 })) !== null);
});

await check("agents: he never cancels, gives back, or changes a shop's money rules", async ({ q, err }) => {
  const { sharma } = await agentsSetup(q);
  for (const k of ["sales.cancel", "prices.edit", "shops.credit"]) await grant(q, "ram", k);
  const b = await shopBill(q, "ram", sharma, { qty: 2, total: 30000, pay: [{ method: "cash", amount_paisa: 10000 }] });
  const payId = (await q(null, `select id from public.shop_payments where sale_id = $1`, [b.id]))[0].id;
  ok("cancel_sale", (await err("ram", `select public.cancel_sale($1, 'x')`, [b.id]))?.includes("not_allowed"));
  ok("cancel_shop_payment", (await err("ram", cancelPay, [payId, "x"]))?.includes("not_allowed"));
  await payShop(q, "manager", sharma, 20000);
  await q("manager", `select public.cancel_sale($1, 'x')`, [b.id]);
  ok("give_money_back", (await tryGiveBack(err, q, "ram", sharma, 100))?.includes("not_allowed"));
  ok("set_shop_active", (await trySwitch(err, "ram", sharma, false))?.includes("not_allowed"));
  ok("set_shop_pct", (await err("ram", setPct, [sharma, 10]))?.includes("not_allowed"));
  ok("set_shop_credit", (await err("ram", setCredit, [sharma, false, null, null]))?.includes("not_allowed"));
  ok("set_shop_agent", (await err("ram", setShopAgentSql, [sharma, null]))?.includes("not_allowed"));
  ok("set_agent", (await err("ram", setAgentSql, [U.ram, false]))?.includes("not_allowed"));
});

await check("agents: he adds shops, and edits only his own", async ({ q, err }) => {
  const { sharma, gita } = await agentsSetup(q);
  const mine = await saveShop(q, "ram", { ...EX, name: "E2E New", phone: "9841000009" });
  const row = (await q(null, `select agent_id, credit_on from public.shops where id = $1`, [mine]))[0];
  ok("a new shop is his, credit off", row.agent_id === U.ram && row.credit_on === false, JSON.stringify(row));
  ok("he sees it", (await q("ram", `select 1 from public.shops where id = $1`, [mine])).length === 1);
  ok("he edits his own", (await saveShop(q, "ram", { ...EX, id: sharma, note: "Blue door" })) === sharma);
  ok("not Gita", (await trySave(err, "ram", { ...EX, id: gita, name: "Gita Store", phone: "9841000001" }))?.includes("not_allowed"));
  ok("no showroom", (await trySave(err, "ram", { kind: "showroom", name: "E2E Room" }))?.includes("not_allowed"));
  const office = await saveShop(q, "manager", { ...EX, name: "E2E Office", phone: "9841000008" });
  ok("the office's new shop has no agent", (await q(null, `select agent_id from public.shops where id = $1`, [office]))[0].agent_id === null);
});

await check("agents: a shop's agent changes while it owes", async ({ q, err }) => {
  const { sharma, gita } = await agentsSetup(q);
  const old = await shopBill(q, "ram", sharma, { qty: 4, total: 60000 });
  await q("manager", setShopAgentSql, [sharma, U.shyam]);
  ok("Shyam sees Sharma", (await q("shyam", `select 1 from public.shops where id = $1`, [sharma])).length === 1);
  ok("and its baki", Number((await q("shyam", `select owes_paisa from public.shop_balances($1)`, [sharma]))[0]?.owes_paisa) === 60000);
  const bill = (await q("shyam", `select agent_id from public.sales where id = $1`, [old.id]))[0];
  ok("and Ram's old bill, still Ram's", bill?.agent_id === U.ram, JSON.stringify(bill));
  ok("Ram no longer sees Sharma", (await q("ram", `select 1 from public.shops where id = $1`, [sharma])).length === 0);
  ok("nor its bill", (await q("ram", `select 1 from public.sales where id = $1`, [old.id])).length === 0);
  ok("Ram can't take its money", (await tryPay(err, q, "ram", sharma, 100))?.includes("not_allowed"));
  ok("Shyam can", (await payShop(q, "shyam", sharma, 100)) !== null);
  ok("Ram can't bill it", (await tryBill(err, "ram", sharma, { qty: 1, total: 15000 }))?.includes("not_allowed"));
  ok("a showroom never has an agent", (await err("admin", setShopAgentSql, [(await q(null, `select id from public.shops where kind = 'showroom' limit 1`))[0]?.id ?? (await saveShop(q, "admin", { kind: "showroom", name: "E2E Room" })), U.ram]))?.includes("not_external"));
  ok("only an agent", (await err("manager", setShopAgentSql, [gita, U.store]))?.includes("not_an_agent"));
  await q("manager", setShopAgentSql, [gita, null]);
  ok("no agent", (await q(null, `select agent_id from public.shops where id = $1`, [gita]))[0].agent_id === null);
  ok("someone without Add and edit shops can't", (await err("store", setShopAgentSql, [gita, U.ram]))?.includes("not_allowed"));
  const log = await q(null, `select new_values from public.audit_log where table_name = 'shops' and row_key ->> 'id' = $1::text and action = 'update' and actor_id = $2`, [sharma, U.manager]);
  ok("the change log says who", log.some((l) => l.new_values.agent_id === U.shyam), JSON.stringify(log));
});

await check("agents: switching an agent off", async ({ q, err }) => {
  const { ramBag, sharma, place } = await agentsSetup(q);
  ok("goods in the bag", (await err("admin", setAgentSql, [U.ram, false]))?.includes("bag_not_empty"));
  await transfer(q, "store", { from_location_id: ramBag, to_location_id: place, items: [{ variant_id: S2, batch_id: B2, qty: 20 }] });
  ok("he still has a shop", (await err("admin", setAgentSql, [U.ram, false]))?.includes("has_shops"));
  await q("admin", setShopAgentSql, [sharma, null]);
  ok("empty, no shops: off", (await q("admin", setAgentSql, [U.ram, false]))[0].id === ramBag);
  ok("the bag is switched off, not deleted", (await q(null, `select deleted_at from public.locations where id = $1`, [ramBag]))[0].deleted_at !== null);
  ok("not an agent any more", (await q("ram", `select public.my_bag() as b`))[0].b === null);
  ok("a shop can't get him now", (await err("admin", setShopAgentSql, [sharma, U.ram]))?.includes("not_an_agent"));
  ok("on again: the same bag back", (await q("admin", setAgentSql, [U.ram, true]))[0].id === ramBag
    && (await q(null, `select deleted_at from public.locations where id = $1`, [ramBag]))[0].deleted_at === null);
});

await check("agents: a switched-off login sees nothing", async ({ q }) => {
  const { sharma } = await agentsSetup(q);
  await shopBill(q, "ram", sharma, { qty: 1, total: 15000 });
  await q(null, `update public.profiles set is_active = false where id = $1`, [U.ram]);
  ok("no shops", (await q("ram", `select 1 from public.shops`)).length === 0);
  ok("no bills, not even his own", (await q("ram", `select 1 from public.sales`)).length === 0);
  ok("no payments", (await q("ram", `select 1 from public.shop_payments`)).length === 0);
  ok("no stock", (await q("ram", `select 1 from public.stock_movements`)).length === 0);
});

await check("agents: the Agent role's switches", async ({ q }) => {
  const rows = await q(null, `select rp.permission_key as k, rp.allowed as a from public.role_permissions rp join public.roles r on r.id = rp.role_id
    where r.name = 'Agent' and rp.permission_key in ('shops.sell', 'cash.collect', 'shops.manage', 'sales.create')`);
  const on = Object.fromEntries(rows.map((r) => [r.k, r.a]));
  ok("sell to shops, collect cash, add and edit shops on; the counter off",
    on["shops.sell"] === true && on["cash.collect"] === true && on["shops.manage"] === true && on["sales.create"] === false, JSON.stringify(on));
  const others = await q(null, `select r.name, rp.permission_key, rp.allowed from public.role_permissions rp join public.roles r on r.id = rp.role_id
    where r.name = 'Manager' and rp.permission_key in ('shops.sell', 'sales.create')`);
  ok("the Manager's untouched", others.every((r) => r.allowed === true), JSON.stringify(others));
});

// ---------------------------------------------------------------- T50 agent money: commission, hand-overs, warnings

const handover = (q, who, p) => q(who, `select public.save_handover($1::jsonb) as r`, [JSON.stringify({ id: newId(), ...p })]);
const tryHandover = (err, who, p) => err(who, `select public.save_handover($1::jsonb)`, [JSON.stringify({ id: newId(), ...p })]);
const confirmSql = `select public.confirm_handover($1, $2, $3) as r`;
const agentBal = async (q, who, agent) => (await q(who, `select * from public.agent_balances($1)`, [U[agent]]))[0];
const num = (v) => (v === null || v === undefined ? null : Number(v));
/** T45's agents; Ram at 25%; Ram bills Sharma Kirana 10 Harpic 1L (MRP Rs 200, Rs 150 each) and takes Rs 500 cash with it. */
const moneySetup = async (q) => {
  const a = await agentsSetup(q);
  await q("admin", `select public.set_agent_commission($1, $2)`, [U.ram, 25]);
  const r = await shopBill(q, "ram", a.sharma, { qty: 10, total: 150000, pay: [{ method: "cash", amount_paisa: 50000 }] });
  const sale = r.id ?? r.sale_id;
  const pay = (await q(null, `select id from public.shop_payments where sale_id = $1`, [sale]))[0].id;
  return { ...a, sale, pay };
};

await check("agent money: an agent's bill fixes commission per line", async ({ q, err }) => {
  const { sharma, sale, place } = await moneySetup(q);
  ok("10 × Rs 200 × 25% = Rs 500", num((await itemRows(q, sale))[0]?.commission_paisa) === 50000, JSON.stringify(await itemRows(q, sale)));
  await q("admin", `select public.set_agent_commission($1, $2)`, [U.ram, 10]);
  ok("a later % change leaves the old line", num((await itemRows(q, sale))[0]?.commission_paisa) === 50000);
  const office = await shopBill(q, "admin", sharma, { qty: 1, total: 15000 });
  ok("an office bill has none", (await itemRows(q, office.id ?? office.sale_id))[0]?.commission_paisa === null);
  await q("admin", `select public.set_agent_commission($1, $2)`, [U.ram, null]);
  await q("admin", `update public.products set commission_pct = 5 where id = $1`, [prod]);
  const own = await shopBill(q, "ram", sharma, { qty: 2, total: 30000 });
  ok("his % empty: the product's 5%", num((await itemRows(q, own.id ?? own.sale_id))[0]?.commission_paisa) === 2000);
  await q("admin", `update public.products set commission_pct = null where id = $1`, [prod]);
  await q("admin", `update public.product_variants set shop_price_paisa = 15000, mrp_paisa = null where id = $1`, [S2]);
  const bare = await shopBill(q, "ram", sharma, { qty: 1, total: 15000 });
  ok("no MRP: 0", num((await itemRows(q, bare.id ?? bare.sale_id))[0]?.commission_paisa) === 0);
  ok("only Super Admin sets the %", (await err("manager", `select public.set_agent_commission($1, $2)`, [U.ram, 20]))?.includes("not_allowed"));
  ok("not over 100", (await err("admin", `select public.set_agent_commission($1, $2)`, [U.ram, 101]))?.includes("bad_pct"));
  ok("only for an agent", (await err("admin", `select public.set_agent_commission($1, $2)`, [U.store, 10]))?.includes("not_agent"));
  void place;
});

await check("agent money: earned follows what is paid; cash is his own cash", async ({ q }) => {
  const { sharma, pay } = await moneySetup(q);
  let b = await agentBal(q, "ram", "ram");
  ok("Rs 500 of Rs 1,500 paid: earned 166.66, cash 500, holds 333.34",
    num(b?.earned_paisa) === 16666 && num(b?.cash_paisa) === 50000 && num(b?.holds_paisa) === 33334, JSON.stringify(b));
  await payShop(q, "manager", sharma, 100000, { method: "esewa" });
  b = await agentBal(q, "ram", "ram");
  ok("the office's eSewa pays the rest: he earns it all, cash unchanged, holds 0",
    num(b?.earned_paisa) === 50000 && num(b?.cash_paisa) === 50000 && num(b?.holds_paisa) === 0, JSON.stringify(b));
  await q("manager", cancelPay, [pay, "mistake"]);
  b = await agentBal(q, "ram", "ram");
  ok("his Rs 500 cancelled: earned 333.33, cash 0, the company owes him 333.33",
    num(b?.earned_paisa) === 33333 && num(b?.cash_paisa) === 0 && num(b?.holds_paisa) === -33333, JSON.stringify(b));
  const bills = await q("ram", `select * from public.agent_bills($1)`, [U.ram]);
  ok("agent_bills: his bill with commission and earned", bills.length === 1 && num(bills[0].commission_paisa) === 50000 && num(bills[0].earned_paisa) === 33333, JSON.stringify(bills));
});

await check("agent money: hand-over to the office", async ({ q, err }) => {
  await moneySetup(q);
  const id = newId();
  const r = (await q("ram", `select public.save_handover($1::jsonb) as r`, [JSON.stringify({ id, direction: "to_office", amount_paisa: 33334 })]))[0].r;
  ok("waiting", r?.status === "waiting");
  ok("holds unchanged while waiting", num((await agentBal(q, "ram", "ram")).holds_paisa) === 33334);
  await q("ram", `select public.save_handover($1::jsonb) as r`, [JSON.stringify({ id, direction: "to_office", amount_paisa: 33334 })]);
  ok("the same id twice: one row", (await q(null, `select 1 from public.agent_handovers where agent_id = $1`, [U.ram])).length === 1);
  ok("a second waiting one: refused", (await tryHandover(err, "ram", { direction: "to_office", amount_paisa: 100 }))?.includes("already_waiting"));
  ok("he can't confirm his own", (await err("ram", confirmSql, [id, 33334, null]))?.includes("not_allowed"));
  ok("a Storekeeper can't confirm", (await err("store", confirmSql, [id, 33334, null]))?.includes("not_allowed"));
  const c = (await q("manager", confirmSql, [id, 30000, "Rs 50 short"]))[0].r;
  ok("confirmed: should 333.34 saved, counted 300", num(c?.should_paisa) === 33334 && num(c?.counted_paisa) === 30000, JSON.stringify(c));
  ok("he still holds 33.34", num((await agentBal(q, "ram", "ram")).holds_paisa) === 3334);
  ok("confirm again: not_waiting", (await err("manager", confirmSql, [id, 30000, null]))?.includes("not_waiting"));
  ok("a confirmed one can't be edited", (await err("manager", `update public.agent_handovers set counted_paisa = 1 where id = $1`, [id])) !== null);
  const w = newId();
  await q("ram", `select public.save_handover($1::jsonb)`, [JSON.stringify({ id: w, direction: "to_office", amount_paisa: 3334 })]);
  ok("the Manager can't withdraw Ram's", (await err("manager", `select public.withdraw_handover($1)`, [w]))?.includes("not_allowed"));
  await q("ram", `select public.withdraw_handover($1)`, [w]);
  ok("withdrawn, holds unchanged", (await q(null, `select status from public.agent_handovers where id = $1`, [w]))[0].status === "withdrawn"
    && num((await agentBal(q, "ram", "ram")).holds_paisa) === 3334);
  ok("the Manager can't start a hand-over to the office", (await tryHandover(err, "manager", { direction: "to_office", agent_id: U.ram, amount_paisa: 100 }))?.includes("not_allowed"));
});

await check("agent money: paying the agent", async ({ q, err }) => {
  const { sharma, pay } = await moneySetup(q);
  await payShop(q, "manager", sharma, 100000, { method: "esewa" });
  await q("manager", cancelPay, [pay, "mistake"]);
  ok("more than owed: refused", (await tryHandover(err, "manager", { direction: "to_agent", agent_id: U.ram, amount_paisa: 40000 }))?.includes("over_owed"));
  ok("Ram can't pay himself", (await tryHandover(err, "ram", { direction: "to_agent", agent_id: U.ram, amount_paisa: 100 }))?.includes("not_allowed"));
  const id = (await handover(q, "manager", { direction: "to_agent", agent_id: U.ram, amount_paisa: 33333 }))[0].r.id;
  ok("the Manager can't confirm what he paid", (await err("manager", confirmSql, [id, 33333, null]))?.includes("not_allowed"));
  await q("ram", confirmSql, [id, 33333, null]);
  ok("Ram confirms: holds 0", num((await agentBal(q, "ram", "ram")).holds_paisa) === 0);
  ok("nobody owes: nothing more to pay", (await tryHandover(err, "manager", { direction: "to_agent", agent_id: U.ram, amount_paisa: 1 }))?.includes("over_owed"));
});

await check("agent money: who sees what; amounts", async ({ q, err }) => {
  await moneySetup(q);
  await handover(q, "ram", { direction: "to_office", amount_paisa: 1000 });
  ok("Shyam can't read Ram's balance", (await q("shyam", `select * from public.agent_balances($1)`, [U.ram])).length === 0);
  ok("Shyam's own list: only him", (await q("shyam", `select agent_id from public.agent_balances()`)).every((r) => r.agent_id === U.shyam));
  ok("Shyam sees no hand-over of Ram's", (await q("shyam", `select 1 from public.agent_handovers`)).length === 0);
  ok("Shyam sees no bill of Ram's", (await q("shyam", `select * from public.agent_bills($1)`, [U.ram])).length === 0);
  ok("the Storekeeper sees none", (await q("store", `select 1 from public.agent_balances()`)).length === 0
    && (await q("store", `select 1 from public.agent_handovers`)).length === 0);
  ok("the Accountant sees both agents", (await q("accountant", `select 1 from public.agent_balances()`)).length === 2);
  ok("nobody writes the table directly", (await err("manager", `insert into public.agent_handovers (agent_id, direction, sent_paisa) values ($1, 'to_office', 1)`, [U.ram])) !== null);
  for (const bad of [0, -1, 100000000001]) {
    ok(`amount ${bad}: bad_amount`, (await tryHandover(err, "shyam", { direction: "to_office", amount_paisa: bad }))?.includes("bad_amount"));
  }
  ok("anon can't call them", (await q(null, `select has_function_privilege('anon', 'public.agent_balances(uuid)', 'execute') as v`))[0].v === false);
});

await check("agent money: warnings in the bell", async ({ q }) => {
  await moneySetup(q);
  const soon = (days) => new Date(Date.now() + days * 86400000).toISOString();
  ok("2 days: no holding warning", (await alerts(q, "manager", soon(2), ["holding"])).length === 0);
  const h = await alerts(q, "manager", soon(4), ["holding"]);
  ok("4 days: Ram holds 333.34", h.length === 1 && h[0].ref_id === U.ram && num(h[0].total_paisa) === 33334 && h[0].bills === 4, JSON.stringify(h));
  ok("never to Ram himself", (await alerts(q, "ram", soon(4), ["holding", "handover"])).length === 0);
  const id = (await handover(q, "ram", { direction: "to_office", amount_paisa: 33334 }))[0].r.id;
  await q("manager", confirmSql, [id, 33334, null]);
  ok("counted = sent = should: no mismatch", (await alerts(q, "manager", soon(0.01), ["handover"])).length === 0);
  ok("after a full hand-over: no holding", (await alerts(q, "manager", soon(4), ["holding"])).length === 0);
  await payShop(q, "ram", (await q(null, `select id from public.shops where name = 'Sharma Kirana'`))[0].id, 10000);
  const short = (await handover(q, "ram", { direction: "to_office", amount_paisa: 7500 }))[0].r.id;
  await q("manager", confirmSql, [short, 7000, null]);
  const m = await alerts(q, "manager", soon(0.01), ["handover"]);
  ok("counted < sent: one mismatch, to the Manager", m.length === 1 && m[0].ref_id === short && num(m[0].total_paisa) === 7500 && num(m[0].received_paisa) === 7000, JSON.stringify(m));
  ok("the Storekeeper gets none", (await alerts(q, "store", soon(0.01), ["handover"])).length === 0);
  const over = (await handover(q, "ram", { direction: "to_office", amount_paisa: 90000 }))[0].r.id;
  await q("manager", confirmSql, [over, 90000, null]);
  ok("sent more than he held: a mismatch too", (await alerts(q, "manager", soon(0.01), ["handover"])).some((a) => a.ref_id === over));
  await q("admin", `update public.company_settings set agent_cash_days = 10 where id`);
  ok("the days setting: only Super Admin", (await q(null, `select agent_cash_days from public.company_settings where id`))[0].agent_cash_days === 10);
});

await check("agent money: profit subtracts commission", async ({ q }) => {
  await moneySetup(q);
  await q(null, `insert into public.product_costs (variant_id, cost_paisa) values ($1, 10000)`, [S2]);
  const p = (await q("admin", `select public.profit_by_product(now() - interval '1 day') as r`))[0].r;
  ok("Rs 1,500 − cost Rs 1,000 − commission Rs 500 = 0", num(p.profit) === 0 && num(p.commission) === 50000 && num(p.sales) === 150000, JSON.stringify(p));
});

// ---------------------------------------------------------------- T56 shop logins: role 'shop', my_shop(), myshop_*()

U.sharmaShop = "00000000-0000-4000-8000-000000000056";
U.gitaShop = "00000000-0000-4000-8000-000000000057";
const shopRole = async (q) => (await q(null, `select id from public.roles where is_shop`))[0].id;
const addShopLogin = async (q, who, shop) => {
  const email = `${who.toLowerCase()}@t.test`;
  await q(null, `insert into auth.users (id, email) values ($1, $2)`, [U[who], email]);
  await q(null, `insert into public.profiles (id, full_name, email, role, shop_id, role_id) values ($1, $2, $3, 'shop', $4, $5)`,
    [U[who], who, email, shop, await shopRole(q)]);
};
/** T50's money setup (Ram bills Sharma Rs 1,500, Rs 500 cash), an office bill for Gita, and a login for each shop. */
const shopLoginSetup = async (q) => {
  const m = await moneySetup(q);
  const g = await shopBill(q, "admin", m.gita, { qty: 1, total: 15000 });
  await addShopLogin(q, "sharmaShop", m.sharma);
  await addShopLogin(q, "gitaShop", m.gita);
  return { ...m, gitaSale: g.id ?? g.sale_id };
};
const answerSql = `select public.myshop_answer($1, $2, $3) as r`;

await check("shop logins: who they are; fixed to their shop", async ({ q, err }) => {
  const { sharma, gita } = await shopLoginSetup(q);
  ok("my_shop: Sharma", (await q("sharmaShop", `select public.my_shop() as s`))[0].s === sharma);
  ok("my_shop: none for the Manager", (await q("manager", `select public.my_shop() as s`))[0].s === null);
  ok("not an active office user", (await q("sharmaShop", `select public.is_active_user() as v`))[0].v === false);
  const keys = (await q("sharmaShop", `select * from public.my_permissions() as k`)).map((r) => r.k).join();
  ok("exactly the four shop switches", keys === "myshop.bills,myshop.payments,myshop.pricelist,myshop.answer", keys);
  ok("a shop login needs a shop", (await err(null, `insert into public.profiles (id, full_name, email, role) values ($1, 'x', 'x@t.test', 'shop')`, [U.gitaShop])) !== null);
  ok("staff can't have a shop", (await err(null, `update public.profiles set shop_id = $1 where id = $2`, [sharma, U.store])) !== null);
  ok("can't move to another shop", (await err(null, `update public.profiles set shop_id = $1 where id = $2`, [gita, U.sharmaShop]))?.includes("shop_login_fixed"));
  ok("can't become staff", (await err(null, `update public.profiles set role = 'staff', shop_id = null where id = $1`, [U.sharmaShop])) !== null);
  ok("staff can't become a shop", (await err(null, `update public.profiles set role = 'shop', shop_id = $1 where id = $2`, [sharma, U.store])) !== null);
  ok("Super Admin can't set the role from the page", (await err("admin", `update public.profiles set role = 'staff' where id = $1`, [U.sharmaShop])) !== null);
  ok("Super Admin can't make a role a shop role", (await err("admin", `insert into public.roles (name, is_shop) values ('Shop 2', true)`)) !== null);
});

await check("shop logins: an office switch never reaches a shop; a shop switch never reaches staff", async ({ q }) => {
  await shopLoginSetup(q);
  const has = async (who, key) => (await q(null, `select public.has_permission_for($1, $2) as v`, [U[who], key]))[0].v;
  await q("admin", `insert into public.person_permissions (profile_id, permission_key, allowed) values ($1, 'stock.view', true), ($1, 'shops.manage', true)`, [U.sharmaShop]);
  await q("admin", `update public.role_permissions set allowed = true where role_id = $1 and permission_key in ('sales.view_all', 'pricelist.view')`, [await shopRole(q)]);
  for (const key of ["stock.view", "shops.manage", "sales.view_all", "pricelist.view", "cost.view"]) ok(`shop: ${key} stays off`, (await has("sharmaShop", key)) === false);
  await q("admin", `insert into public.person_permissions (profile_id, permission_key, allowed) values ($1, 'myshop.bills', true)`, [U.manager]);
  ok("Manager switched on myshop.bills: still no", (await has("manager", "myshop.bills")) === false);
  ok("the Manager's role: no row turned on", (await q(null, `select 1 from public.role_permissions where permission_key like 'myshop.%' and allowed and role_id <> $1`, [await shopRole(q)])).length === 0);
  await q("admin", `insert into public.person_permissions (profile_id, permission_key, allowed) values ($1, 'myshop.payments', false)`, [U.sharmaShop]);
  ok("one login's payments off: none", (await q("sharmaShop", `select * from public.myshop_payments()`)).length === 0);
  ok("the other login's still on", (await q("gitaShop", `select * from public.myshop_payments()`)).length >= 0 && (await has("gitaShop", "myshop.payments")));
  await q("admin", `update public.feature_switches set is_on = false where permission_key = 'myshop.bills'`);
  ok("global switch off: no bills", (await q("sharmaShop", `select * from public.myshop_bills()`)).length === 0);
});

await check("shop logins: shut out of every office table and function", async ({ q, err }) => {
  const { sharma, gita, sale } = await shopLoginSetup(q);
  await q("ram", `select public.save_handover($1::jsonb)`, [JSON.stringify({ id: newId(), direction: "to_office", amount_paisa: 1000 })]);
  await q("sharmaShop", answerSql, [sale, false, "2 missing"]);
  const tables = (await q(null, `select table_name as t from information_schema.tables where table_schema = 'public' order by 1`)).map((r) => r.t);
  ok("many tables and views to try", tables.length > 40, String(tables.length));
  for (const t of tables) {
    let n = -1;
    const e = await err("sharmaShop", `select 1 from public.${t}`);
    if (!e) n = (await q("sharmaShop", `select count(*)::int as n from public.${t}`))[0].n;
    const want = t === "profiles" ? 1 : 0;
    ok(`table ${t}: nothing (or refused)`, e !== null || n === want, `${n} rows`);
  }
  ok("its own profile only", (await q("sharmaShop", `select id from public.profiles`))[0]?.id === U.sharmaShop);
  for (const sql of [
    `select * from public.shop_balances()`, `select * from public.shop_bill_balances()`, `select * from public.agent_balances()`,
    `select * from public.agent_bills('${U.ram}')`, `select * from public.price_list_items()`, `select * from public.my_alerts()`,
    `select * from public.stock_piles(null)`, `select * from public.price_link()`, `select * from public.write_off_list()`,
    `select * from public.stock_count_list()`, `select * from public.stock_movement_list()`, `select * from public.shop_bill_items('${sharma}')`,
    `select * from public.counter_items()`, `select * from public.expiry_batches()`, `select public.find_by_code('S0001')`,
  ]) {
    const e = await err("sharmaShop", sql);
    const rows = e ? [] : await q("sharmaShop", sql);
    ok(`nothing from: ${sql}`, e !== null || rows.length === 0 || rows.every((r) => Object.values(r).every((v) => v === null)), JSON.stringify(rows).slice(0, 200));
  }
  for (const sql of [
    `select public.sales_summary(now() - interval '1 day')`, `select public.profit_by_product(now() - interval '1 day')`,
    `select public.set_shop_active('${gita}', false)`, `select public.set_shop_agent('${sharma}', null)`,
    `select public.save_shop($$${JSON.stringify({ ...EX, name: "Fake" })}$$::jsonb)`, `select public.cancel_sale('${sale}', 'no')`,
    `select public.confirm_handover((select id from public.agent_handovers limit 1), 1, null)`,
  ]) ok(`refused: ${sql.slice(0, 60)}`, (await err("sharmaShop", sql)) !== null);
  ok("can't make a bill", (await tryBill(err, "sharmaShop", sharma, { qty: 1, total: 15000 })) !== null);
  ok("can't pay itself", (await tryPay(err, q, "sharmaShop", sharma, 100)) !== null);
  ok("can't write an answer directly", (await err("sharmaShop", `insert into public.shop_bill_answers (sale_id, shop_id, answer, answered_by) values ($1, $2, 'received', $3)`, [sale, sharma, U.sharmaShop])) !== null);
  ok("can't change its name", (await err("sharmaShop", `update public.profiles set full_name = 'x' where id = $1 returning id`, [U.sharmaShop])) !== null
    || (await q(null, `select full_name from public.profiles where id = $1`, [U.sharmaShop]))[0].full_name === "sharmaShop");
  ok("not logged in: nothing", (await err("anon", `select public.myshop_home()`)) !== null);
});

await check("shop logins: its own bills, payments and home, nothing more", async ({ q }) => {
  const { sharma, sale, gitaSale } = await shopLoginSetup(q);
  const home = (await q("sharmaShop", `select public.myshop_home() as h`))[0].h;
  ok("home: Sharma owes Rs 1,000, none late, 1 waiting", home?.shop_id === sharma && num(home.owes_paisa) === 100000
    && num(home.late_paisa) === 0 && num(home.waiting) === 1, JSON.stringify(home));
  const bills = await q("sharmaShop", `select * from public.myshop_bills()`);
  ok("one bill: its own", bills.length === 1 && bills[0].id === sale && num(bills[0].still_owed_paisa) === 100000, JSON.stringify(bills));
  ok("Gita's bill: null for Sharma", (await q("sharmaShop", `select public.myshop_bill($1) as b`, [gitaSale]))[0].b === null);
  ok("Gita sees Gita's", (await q("gitaShop", `select id from public.myshop_bills()`)).map((r) => r.id).join() === gitaSale);
  const b = (await q("sharmaShop", `select public.myshop_bill($1) as b`, [sale]))[0].b;
  ok("the bill: a Harpic line of 10, one Rs 500 payment", b?.items?.[0]?.product_name === "Harpic" && b.items[0].qty === 10
    && b.payments.length === 1 && num(b.payments[0].amount_paisa) === 50000, JSON.stringify(b));
  const text = JSON.stringify(b);
  for (const word of ["commission", "cost", "agent", "sold_by", "over_limit", "variant_id"]) ok(`no ${word} in the bill`, !text.includes(word));
  const pays = await q("sharmaShop", `select * from public.myshop_payments()`);
  ok("payments: its Rs 500 only", pays.length === 1 && num(pays[0].amount_paisa) === 50000, JSON.stringify(pays));
  ok("price list off: no token", (await q("sharmaShop", `select public.myshop_price_token() as t`))[0].t === null);
  const token = await setLink(q, "admin", true);
  ok("price list on: the token", (await q("sharmaShop", `select public.myshop_price_token() as t`))[0].t === token);
  await q("admin", `insert into public.person_permissions (profile_id, permission_key, allowed) values ($1, 'myshop.pricelist', false)`, [U.sharmaShop]);
  ok("its switch off: no token", (await q("sharmaShop", `select public.myshop_price_token() as t`))[0].t === null);
});

await check("shop logins: I received it / something is wrong; the bell", async ({ q, err }) => {
  const { sale, gitaSale, sharma } = await shopLoginSetup(q);
  ok("another shop's bill: not_found", (await err("sharmaShop", answerSql, [gitaSale, true, null]))?.includes("not_found"));
  ok("wrong without a note: bad_note", (await err("sharmaShop", answerSql, [sale, false, "  "]))?.includes("bad_note"));
  ok("a note too long: bad_note", (await err("sharmaShop", answerSql, [sale, false, "x".repeat(301)]))?.includes("bad_note"));
  ok("staff can't answer", (await err("manager", answerSql, [sale, true, null]))?.includes("not_allowed"));
  const r = (await q("sharmaShop", answerSql, [sale, false, " 2   bottles missing "]))[0].r;
  ok("answered: problem", r?.answer === "problem");
  ok("the note tidied", (await q(null, `select note from public.shop_bill_answers where sale_id = $1`, [sale]))[0].note === "2 bottles missing");
  ok("twice: already_answered", (await err("sharmaShop", answerSql, [sale, true, null]))?.includes("already_answered"));
  ok("final: can't change", (await err(null, `update public.shop_bill_answers set answer = 'received' where sale_id = $1`, [sale]))?.includes("answer_is_final"));
  const soon = new Date(Date.now() + 60000).toISOString();
  const m = await alerts(q, "manager", soon, ["shopnote"]);
  ok("the Manager's bell: Sharma Kirana, the note", m.length === 1 && m[0].ref_id === sale && m[0].location_name === "Sharma Kirana" && m[0].detail === "2 bottles missing", JSON.stringify(m));
  ok("Ram (Sharma's agent) too", (await alerts(q, "ram", soon, ["shopnote"])).length === 1);
  ok("not Shyam", (await alerts(q, "shyam", soon, ["shopnote"])).length === 0);
  ok("not the Storekeeper", (await alerts(q, "store", soon, ["shopnote"])).length === 0);
  ok("not the shop itself", (await alerts(q, "sharmaShop", soon)).length === 0);
  ok("the office reads it", (await q("manager", `select answer from public.shop_bill_answers`)).length === 1);
  ok("Shyam doesn't", (await q("shyam", `select 1 from public.shop_bill_answers`)).length === 0);
  ok("Gita: I received it", (await q("gitaShop", answerSql, [gitaSale, true, "ignored"]))[0].r.answer === "received"
    && (await q(null, `select note from public.shop_bill_answers where sale_id = $1`, [gitaSale]))[0].note === null);
  ok("received rings nobody", (await alerts(q, "manager", soon, ["shopnote"])).length === 1);
  const c = await shopBill(q, "admin", sharma, { qty: 1, total: 15000 });
  await q("admin", `select public.cancel_sale($1, 'mistake')`, [c.id ?? c.sale_id]);
  ok("a cancelled bill: cancelled", (await err("sharmaShop", answerSql, [c.id ?? c.sale_id, true, null]))?.includes("cancelled"));
});

await check("shop logins: shop or login switched off = nothing", async ({ q, err }) => {
  const { sharma, sale } = await shopLoginSetup(q);
  await switchShop(q, "admin", sharma, false);
  ok("shop off: my_shop null", (await q("sharmaShop", `select public.my_shop() as s`))[0].s === null);
  ok("shop off: no switches", (await q("sharmaShop", `select * from public.my_permissions()`)).length === 0);
  ok("shop off: no home, no bills", (await q("sharmaShop", `select public.myshop_home() as h`))[0].h === null
    && (await q("sharmaShop", `select * from public.myshop_bills()`)).length === 0);
  ok("shop off: can't answer", (await err("sharmaShop", answerSql, [sale, true, null]))?.includes("not_allowed"));
  ok("Gita's login unaffected", (await q("gitaShop", `select public.my_shop() as s`))[0].s !== null);
  await switchShop(q, "admin", sharma, true);
  ok("shop on again: back", (await q("sharmaShop", `select public.my_shop() as s`))[0].s === sharma);
  await q("admin", `update public.profiles set is_active = false where id = $1`, [U.sharmaShop]);
  ok("login off: nothing", (await q("sharmaShop", `select public.my_shop() as s`))[0].s === null
    && (await q("sharmaShop", `select * from public.myshop_bills()`)).length === 0);
});

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
