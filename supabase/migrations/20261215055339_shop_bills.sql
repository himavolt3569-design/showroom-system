-- T33: shop bills, payments and balances (Phase 2, step A). Design:
-- docs/superpowers/specs/2026-12-14-selling-to-shops-design.md
--
--   * A shop bill is a row in sales with a shop_id, so stock, profit, best
--     sellers and cancel_sale() work as they are. save_sale() is not changed.
--   * Goods leave the default place ("Company") at the shop's price
--     (shop_price(), T32). Expired goods are never sold to a shop.
--   * Shops' money is in shop_payments: paid with a bill, paid later, or given
--     back. Which bill a payment pays is worked out, never saved:
--       1. A payment made with a bill pays that bill, while the bill is live.
--       2. The rest is the pool: payments with no bill or a cancelled bill,
--          minus money given back (cancelled ones left out).
--       3. The pool pays live bills oldest first; what is left is the account.
--       4. A bill is late when it still owes after its "pay by" date.
--   * Saving twice makes one: the screen sends each bill's and payment's id.
--   * Lock order everywhere: the shop, then sizes, then sales.


-- ------------------------------------------------------------ Bills: new columns

alter table public.sales
  add column shop_id            uuid references public.shops (id),
  -- Step B (agents). Always empty until then.
  add column agent_id           uuid references public.profiles (id),
  -- The shop's credit days when the bill was made (0 = credit off: pay today).
  add column credit_days        integer check (credit_days between 0 and 365),
  add column due_on             date,
  -- Who allowed the bill over the shop's limit ("Manage shop credit").
  add column over_limit_by      uuid references public.profiles (id),
  -- "Goods taken by" on the Delivery Slip.
  add column delivered_by       text check (char_length(delivered_by) between 1 and 80),
  -- Money already on the shop's account that this bill used, for the paper.
  add column from_account_paisa bigint check (from_account_paisa >= 0),
  add column customer_address   text check (char_length(customer_address) between 1 and 200),
  add column customer_pan       text check (customer_pan ~ '^[0-9]{9}$'),
  add constraint sales_shop_check check (
    (shop_id is null) = (credit_days is null) and (shop_id is null) = (due_on is null)
    and (shop_id is null) = (from_account_paisa is null)
    and (shop_id is not null or (agent_id is null and over_limit_by is null and delivered_by is null
                                 and customer_address is null and customer_pan is null))),
  add constraint sales_from_account_check check (from_account_paisa <= total_paisa);

comment on column public.sales.shop_id is 'A bill for an external shop (T33). Null = a counter sale.';

create index sales_shop_idx on public.sales (shop_id, created_at) where shop_id is not null;

alter table public.sale_items
  add column mrp_paisa  bigint check (mrp_paisa > 0),
  add column price_from text check (price_from in ('typed', 'shop', 'normal'));

comment on column public.sale_items.price_from is 'Shop bills (T33): the rupee price on the size, the shop''s %, or the normal %.';

-- Anyone who works with shops' money reads every shop bill; items follow.
create policy "Shops' money: read shop bills"
on public.sales for select to authenticated
using (shop_id is not null and (select public.may_see_shop_money()));


-- ------------------------------------------------------------ Shops' money

create table public.shop_payments (
  id            uuid primary key default gen_random_uuid(),
  shop_id       uuid not null references public.shops (id),
  kind          text not null check (kind in ('payment', 'given_back')),
  -- The bill it was paid with. Null = paid later (or given back).
  sale_id       uuid references public.sales (id),
  paid_on       date not null check (paid_on >= date '2000-01-01'),
  amount_paisa  bigint not null check (amount_paisa > 0 and amount_paisa <= 100000000000),
  method        text not null check (method in ('cash', 'cheque', 'bank', 'esewa', 'khalti')),
  -- Cheque number, bank or wallet reference.
  reference     text check (char_length(reference) between 1 and 60),
  note          text check (char_length(note) between 1 and 300),
  created_at    timestamptz not null default now(),
  created_by    uuid references public.profiles (id),
  cancelled_at  timestamptz,
  cancelled_by  uuid references public.profiles (id),
  cancel_reason text check (char_length(cancel_reason) between 1 and 300),
  check ((cancelled_at is null) = (cancel_reason is null)),
  check (kind = 'payment' or sale_id is null)
);

comment on table public.shop_payments is 'Money from external shops, and money given back (T33). Never edited: cancelled once, with a reason.';

create index shop_payments_shop_idx on public.shop_payments (shop_id, paid_on desc);
create index shop_payments_sale_idx on public.shop_payments (sale_id) where sale_id is not null;

create trigger shop_payments_audit after insert or update or delete on public.shop_payments
for each row execute function public.audit_row('all', 'id');

-- Final: the only change ever allowed is cancelling once.
create function public.shop_payment_is_final()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if old.cancelled_at is not null then
      raise exception 'already_cancelled';
    end if;
    if new.cancelled_at is not null
       and (to_jsonb(new) - array['cancelled_at', 'cancelled_by', 'cancel_reason'])
           = (to_jsonb(old) - array['cancelled_at', 'cancelled_by', 'cancel_reason']) then
      return new;
    end if;
  end if;
  raise exception 'shop_payment_is_final' using hint = 'Payments are never changed. Cancel one and enter it again.';
end;
$$;

revoke execute on function public.shop_payment_is_final() from public, anon, authenticated;

create trigger shop_payments_final before update or delete on public.shop_payments
for each row execute function public.shop_payment_is_final();
create trigger shop_payments_no_truncate before truncate on public.shop_payments
for each statement execute function public.stock_ledger_is_final();

-- Read by anyone who works with shops' money. Written only by the functions below.
alter table public.shop_payments enable row level security;
revoke all on public.shop_payments from anon, authenticated;
grant select on public.shop_payments to authenticated;

create policy "Shops' money: read payments"
on public.shop_payments for select to authenticated
using ((select public.may_see_shop_money()));


-- ------------------------------------------------------------ Balances (the one rule)

-- Each shop's pool: payments with no live bill, minus money given back.
create function public.shop_pools(p_shop uuid)
returns table (shop_id uuid, pool_paisa bigint)
language sql
stable
set search_path = ''
as $$
  select p.shop_id, sum(case when p.kind = 'payment' then p.amount_paisa else -p.amount_paisa end)::bigint
  from public.shop_payments p
  left join public.sales s on s.id = p.sale_id
  where p.cancelled_at is null and (p_shop is null or p.shop_id = p_shop)
    and (p.kind = 'given_back' or p.sale_id is null or s.cancelled_at is not null)
  group by p.shop_id;
$$;

-- Each live bill: what its own payments left (before_pool), and what is
-- still owed once the pool has paid the bills oldest first.
create function public.shop_bill_rows(p_shop uuid)
returns table (sale_id uuid, shop_id uuid, due_on date, before_pool bigint, still_owed bigint)
language sql
stable
set search_path = ''
as $$
  with b as (
    select s.id, s.shop_id, s.due_on, s.created_at, s.code,
           greatest(s.total_paisa - coalesce((
             select sum(p.amount_paisa) from public.shop_payments p
             where p.sale_id = s.id and p.kind = 'payment' and p.cancelled_at is null), 0), 0)::bigint as before_pool
    from public.sales s
    where s.shop_id is not null and s.cancelled_at is null and (p_shop is null or s.shop_id = p_shop)
  ), c as (
    select b.*, greatest(coalesce(pl.pool_paisa, 0), 0) as pool,
           sum(b.before_pool) over (partition by b.shop_id order by b.created_at, char_length(b.code), b.code) - b.before_pool as ahead
    from b
    left join public.shop_pools(p_shop) pl on pl.shop_id = b.shop_id
  )
  select c.id, c.shop_id, c.due_on, c.before_pool,
         (c.before_pool - least(c.before_pool, greatest(c.pool - c.ahead, 0)))::bigint
  from c;
$$;

revoke execute on function public.shop_pools(uuid) from public, anon, authenticated;
revoke execute on function public.shop_bill_rows(uuid) from public, anon, authenticated;

create function public.shop_bill_balances(p_shop uuid default null)
returns table (sale_id uuid, shop_id uuid, still_owed_paisa bigint, due_on date, late_days integer)
language sql
stable
security definer
set search_path = ''
as $$
  select r.sale_id, r.shop_id, r.still_owed, r.due_on,
         case when r.still_owed > 0 and public.nepal_today() > r.due_on then public.nepal_today() - r.due_on else 0 end
  from public.shop_bill_rows(p_shop) r
  where public.may_see_shop_money();
$$;

create function public.shop_balances(p_shop uuid default null)
returns table (shop_id uuid, owes_paisa bigint, late_paisa bigint, account_paisa bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select sh.id,
         coalesce(sum(r.still_owed), 0)::bigint,
         coalesce(sum(r.still_owed) filter (where public.nepal_today() > r.due_on), 0)::bigint,
         greatest(coalesce(max(pl.pool_paisa), 0) - coalesce(sum(r.before_pool), 0), 0)::bigint
  from public.shops sh
  left join public.shop_bill_rows(p_shop) r on r.shop_id = sh.id
  left join public.shop_pools(p_shop) pl on pl.shop_id = sh.id
  where sh.kind = 'external' and (p_shop is null or sh.id = p_shop) and public.may_see_shop_money()
  group by sh.id;
$$;

revoke execute on function public.shop_bill_balances(uuid) from public, anon;
revoke execute on function public.shop_balances(uuid) from public, anon;
grant execute on function public.shop_bill_balances(uuid) to authenticated;
grant execute on function public.shop_balances(uuid) to authenticated;


-- ------------------------------------------------------------ Items for a shop bill

-- counter_items() at the default place, at the shop's price (null = none),
-- and also sizes with no counter price. Needs "Sell to shops".
create function public.shop_bill_items(p_shop uuid)
returns table (
  variant_id uuid, variant_code text, barcode text, size text, unit text, sort integer,
  product_id uuid, product_code text, product_name text, expiry_warn_days integer,
  price_paisa bigint, mrp_paisa bigint, qty_prices jsonb,
  loose_qty bigint, batches jsonb, price_from text
)
language sql
stable
security definer
set search_path = ''
as $$
  with k as (
    select public.default_location() as place,
           (select sh.price_pct from public.shops sh where sh.id = p_shop and sh.kind = 'external') as pct,
           (select c.shop_pct from public.company_settings c limit 1) as normal
  )
  select v.id, v.code, v.barcode, v.size, v.unit, v.sort,
         p.id, p.code, p.name, p.expiry_warn_days,
         public.shop_price(v.mrp_paisa, v.shop_price_paisa, k.pct, k.normal), v.mrp_paisa, '[]'::jsonb,
         coalesce((select sum(m.qty) from public.stock_movements m
                   where m.location_id = k.place and m.variant_id = v.id and m.batch_id is null), 0)::bigint,
         coalesce((
           select jsonb_agg(jsonb_build_object(
                    'id', b.id, 'code', b.code, 'batch_no', b.batch_no, 'expires_on', b.expires_on,
                    'qty', s.qty, 'seq', coalesce(substring(b.code from '-B(\d+)$')::integer, 0))
                  order by b.expires_on nulls last, b.code)
           from public.product_batches b
           join lateral (select sum(m.qty) as qty from public.stock_movements m
                         where m.location_id = k.place and m.batch_id = b.id) s on s.qty > 0
           where b.variant_id = v.id
         ), '[]'::jsonb),
         case when v.shop_price_paisa is not null then 'typed'
              when v.mrp_paisa is null then null
              when k.pct is not null then 'shop'
              else 'normal' end
  from k
  cross join public.product_variants v
  join public.products p on p.id = v.product_id and p.deleted_at is null
  where v.deleted_at is null
    and public.has_permission('shops.sell')
  order by p.name, v.sort;
$$;

revoke execute on function public.shop_bill_items(uuid) from public, anon;
grant execute on function public.shop_bill_items(uuid) to authenticated;


-- ------------------------------------------------------------ Saving a shop bill

-- p: {"id", "shop_id", "lines": [{"variant_id", "qty", "batches"?: [{"batch_id", "qty"}]}],
--     "payments": [{"method", "amount_paisa", "reference"?}],
--     "expected_total_paisa", "expected_account_paisa",
--     "delivered_by"?, "note"?, "allow_over_limit"?}
-- Returns {"id", "code", "total_paisa"}. The same id again returns the first bill.
create function public.save_shop_bill(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := coalesce(nullif(p ->> 'id', '')::uuid, gen_random_uuid());
  v_shop public.shops;
  v_found public.sales;
  v_place uuid := public.default_location();
  v_normal numeric := (select c.shop_pct from public.company_settings c limit 1);
  v_today date := public.nepal_today();
  v_lines jsonb := p -> 'lines';
  v_line jsonb;
  v_pin jsonb;
  v_pile record;
  v_variant public.product_variants;
  v_plans jsonb := '[]'::jsonb;
  v_picks jsonb;
  v_pick jsonb;
  v_taken jsonb;
  v_qty integer;
  v_need integer;
  v_n integer;
  v_left bigint;
  v_usable bigint;
  v_all bigint;
  v_unit bigint;
  v_from text;
  v_total bigint := 0;
  v_bal record;
  v_from_account bigint;
  v_pay jsonb;
  v_ref text;
  v_paid bigint := 0;
  v_baki bigint;
  v_over bigint;
  v_over_by uuid;
  v_delivered text := nullif(regexp_replace(btrim(coalesce(p ->> 'delivered_by', '')), '\s+', ' ', 'g'), '');
  v_note text := nullif(regexp_replace(btrim(coalesce(p ->> 'note', '')), '\s+', ' ', 'g'), '');
  v_code text;
  v_item_id uuid;
  v_plan jsonb;
  v_sort integer := 0;
begin
  if not public.has_permission('shops.sell') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;

  -- The shop first: two bills for one shop wait for each other, so together
  -- they can't pass its limit.
  select * into v_shop from public.shops s where s.id = nullif(p ->> 'shop_id', '')::uuid for update;
  if not found then
    raise exception 'shop_gone';
  end if;
  if v_shop.kind <> 'external' then
    raise exception 'not_external';
  end if;

  -- Saved already (Save pressed again after the internet dropped).
  select * into v_found from public.sales s where s.id = v_id;
  if found then
    if v_found.shop_id is distinct from v_shop.id then
      raise exception 'not_allowed' using errcode = '42501';
    end if;
    return jsonb_build_object('id', v_found.id, 'code', v_found.code, 'total_paisa', v_found.total_paisa);
  end if;

  if not v_shop.is_active then
    raise exception 'shop_off';
  end if;
  if v_place is null then
    raise exception 'location_deleted';
  end if;

  if jsonb_typeof(v_lines) <> 'array' or jsonb_array_length(v_lines) = 0 then
    raise exception 'no_items';
  end if;
  if jsonb_array_length(v_lines) > 100 then
    raise exception 'too_many_items';
  end if;
  if (select count(distinct l ->> 'variant_id') from jsonb_array_elements(v_lines) l) <> jsonb_array_length(v_lines) then
    raise exception 'same_size_twice';
  end if;

  -- Pass 1: check, price and pick every line, each size locked.
  for v_line in select * from jsonb_array_elements(v_lines) loop
    if jsonb_typeof(v_line -> 'qty') <> 'number' or (v_line ->> 'qty') !~ '^\d+$'
       or (v_line ->> 'qty')::bigint not between 1 and 10000 then
      raise exception 'bad_qty';
    end if;
    v_qty := (v_line ->> 'qty')::integer;

    select * into v_variant from public.product_variants v
    where v.id = nullif(v_line ->> 'variant_id', '')::uuid
    for no key update;
    if not found or v_variant.deleted_at is not null
       or exists (select 1 from public.products pr where pr.id = v_variant.product_id and pr.deleted_at is not null) then
      raise exception 'size_deleted';
    end if;

    v_unit := public.shop_price(v_variant.mrp_paisa, v_variant.shop_price_paisa, v_shop.price_pct, v_normal);
    if v_unit is null then
      raise exception 'no_shop_price';
    end if;
    v_from := case when v_variant.shop_price_paisa is not null then 'typed'
                   when v_shop.price_pct is not null then 'shop' else 'normal' end;

    -- Piles, as save_sale() picks them, never expired ones: the scanned
    -- batches first, then first-expiring first, then undated, then no batch.
    v_picks := '[]'::jsonb;
    v_taken := '{}'::jsonb;
    v_need := v_qty;
    for v_pin in select * from jsonb_array_elements(coalesce(v_line -> 'batches', '[]'::jsonb)) loop
      if jsonb_typeof(v_pin -> 'qty') <> 'number' or (v_pin ->> 'qty') !~ '^\d+$' or (v_pin ->> 'qty')::bigint < 1 then
        raise exception 'bad_qty';
      end if;
      select b.id, b.expires_on into v_pile
      from public.product_batches b
      where b.id = nullif(v_pin ->> 'batch_id', '')::uuid and b.variant_id = v_variant.id;
      if not found then
        raise exception 'batch_mismatch';
      end if;
      if v_pile.expires_on is not null and v_pile.expires_on < v_today then
        raise exception 'expired';
      end if;
      v_n := least((v_pin ->> 'qty')::integer, v_need);
      select coalesce(sum(m.qty), 0) - coalesce((v_taken ->> v_pile.id::text)::bigint, 0) into v_left
      from public.stock_movements m
      where m.location_id = v_place and m.variant_id = v_variant.id and m.batch_id = v_pile.id;
      if v_left < v_n then
        raise exception 'not_enough' using detail = greatest(v_left, 0)::text;
      end if;
      if v_n > 0 then
        v_taken := jsonb_set(v_taken, array[v_pile.id::text], to_jsonb(coalesce((v_taken ->> v_pile.id::text)::bigint, 0) + v_n));
        v_picks := v_picks || jsonb_build_array(jsonb_build_object('batch_id', v_pile.id, 'qty', v_n));
        v_need := v_need - v_n;
      end if;
    end loop;

    for v_pile in
      select m.batch_id, sum(m.qty) as qty, b.expires_on
      from public.stock_movements m
      left join public.product_batches b on b.id = m.batch_id
      where m.location_id = v_place and m.variant_id = v_variant.id
      group by m.batch_id, b.expires_on, b.code
      having sum(m.qty) > 0
      order by (m.batch_id is null), b.expires_on nulls last, coalesce(substring(b.code from '-B(\d+)$')::integer, 0)
    loop
      exit when v_need = 0;
      continue when v_pile.expires_on is not null and v_pile.expires_on < v_today;
      v_left := v_pile.qty - coalesce((v_taken ->> coalesce(v_pile.batch_id::text, 'none'))::bigint, 0);
      v_n := least(v_left, v_need)::integer;
      if v_n > 0 then
        v_taken := jsonb_set(v_taken, array[coalesce(v_pile.batch_id::text, 'none')],
          to_jsonb(coalesce((v_taken ->> coalesce(v_pile.batch_id::text, 'none'))::bigint, 0) + v_n));
        if exists (select 1 from jsonb_array_elements(v_picks) e where e ->> 'batch_id' is not distinct from v_pile.batch_id::text) then
          select jsonb_agg(case when e ->> 'batch_id' is not distinct from v_pile.batch_id::text
                                then jsonb_set(e, '{qty}', to_jsonb((e ->> 'qty')::integer + v_n)) else e end)
          into v_picks from jsonb_array_elements(v_picks) e;
        else
          v_picks := v_picks || jsonb_build_array(jsonb_build_object('batch_id', v_pile.batch_id, 'qty', v_n));
        end if;
        v_need := v_need - v_n;
      end if;
    end loop;

    if v_need > 0 then
      select coalesce(sum(s.qty), 0),
             coalesce(sum(s.qty) filter (where s.expires_on is null or s.expires_on >= v_today), 0)
      into v_all, v_usable
      from (
        select sum(m.qty) as qty, b.expires_on
        from public.stock_movements m
        left join public.product_batches b on b.id = m.batch_id
        where m.location_id = v_place and m.variant_id = v_variant.id
        group by m.batch_id, b.expires_on
        having sum(m.qty) > 0
      ) s;
      if v_usable = 0 and v_all > 0 then
        raise exception 'expired';
      end if;
      raise exception 'not_enough' using detail = v_usable::text;
    end if;

    v_total := v_total + v_unit * v_qty;
    v_plans := v_plans || jsonb_build_array(jsonb_build_object(
      'variant_id', v_variant.id, 'qty', v_qty, 'price', v_unit, 'mrp', v_variant.mrp_paisa, 'from', v_from, 'picks', v_picks));
  end loop;

  if jsonb_typeof(p -> 'expected_total_paisa') is distinct from 'number' or (p ->> 'expected_total_paisa')::numeric <> v_total then
    raise exception 'price_changed' using detail = v_total::text;
  end if;

  -- Money already on the shop's account goes to this bill first.
  select * into v_bal from public.shop_balances(v_shop.id);
  if jsonb_typeof(p -> 'expected_account_paisa') is distinct from 'number'
     or (p ->> 'expected_account_paisa')::numeric <> v_bal.account_paisa then
    raise exception 'account_changed' using detail = v_bal.account_paisa::text;
  end if;
  v_from_account := least(v_bal.account_paisa, v_total);

  -- Paid now: one part per way, never more than is left to pay.
  if jsonb_typeof(coalesce(p -> 'payments', '[]'::jsonb)) <> 'array' then
    raise exception 'bad_payments';
  end if;
  for v_pay in select * from jsonb_array_elements(coalesce(p -> 'payments', '[]'::jsonb)) loop
    v_ref := nullif(regexp_replace(btrim(coalesce(v_pay ->> 'reference', '')), '\s+', ' ', 'g'), '');
    if coalesce(v_pay ->> 'method', '') not in ('cash', 'cheque', 'bank', 'esewa', 'khalti')
       or jsonb_typeof(v_pay -> 'amount_paisa') <> 'number' or (v_pay ->> 'amount_paisa') !~ '^\d+$'
       or (v_pay ->> 'amount_paisa')::bigint not between 1 and 100000000000
       or char_length(v_ref) > 60 then
      raise exception 'bad_payments';
    end if;
    v_paid := v_paid + (v_pay ->> 'amount_paisa')::bigint;
  end loop;
  if (select count(distinct e ->> 'method') from jsonb_array_elements(coalesce(p -> 'payments', '[]'::jsonb)) e)
     <> jsonb_array_length(coalesce(p -> 'payments', '[]'::jsonb)) then
    raise exception 'bad_payments';
  end if;
  if v_paid > v_total - v_from_account then
    raise exception 'overpaid' using detail = (v_total - v_from_account)::text;
  end if;

  -- Baki needs credit, and stays under the limit unless someone with
  -- "Manage shop credit" allows it. A bill paid in full is always allowed.
  v_baki := v_total - v_from_account - v_paid;
  if v_baki > 0 then
    if not v_shop.credit_on then
      raise exception 'no_credit';
    end if;
    v_over := v_bal.owes_paisa + v_baki - v_shop.credit_limit_paisa;
    if v_over > 0 then
      if not coalesce(p -> 'allow_over_limit' = 'true'::jsonb, false) then
        raise exception 'over_limit' using detail = v_over::text;
      end if;
      if not public.has_permission('shops.credit') then
        raise exception 'no_over_limit' using errcode = '42501';
      end if;
      v_over_by := public.audit_actor();
    end if;
  end if;

  if v_delivered is not null and char_length(v_delivered) > 80 then
    raise exception 'bad_delivered_by';
  end if;
  if v_note is not null and char_length(v_note) > 300 then
    raise exception 'bad_note';
  end if;

  -- Pass 2: write it all. The shop's details are copied as they are today.
  insert into public.sales (id, location_id, subtotal_paisa, discount_paisa, total_paisa, vat_charged, vat_paisa,
                            change_paisa, customer_name, customer_phone, customer_address, customer_pan, note, sold_by,
                            shop_id, credit_days, due_on, over_limit_by, delivered_by, from_account_paisa)
  values (v_id, v_place, v_total, 0, v_total, false, 0,
          0, v_shop.name, v_shop.phone, v_shop.address, v_shop.pan_vat, v_note, public.audit_actor(),
          v_shop.id, case when v_shop.credit_on then v_shop.credit_days else 0 end,
          v_today + case when v_shop.credit_on then v_shop.credit_days else 0 end,
          v_over_by, v_delivered, v_from_account)
  returning code into v_code;

  for v_plan in select * from jsonb_array_elements(v_plans) loop
    insert into public.sale_items (sale_id, variant_id, qty, price_paisa, sets_used, line_paisa, mrp_paisa, price_from, sort)
    values (v_id, (v_plan ->> 'variant_id')::uuid, (v_plan ->> 'qty')::integer, (v_plan ->> 'price')::bigint,
            jsonb_build_array(jsonb_build_object('qty', 1, 'count', (v_plan ->> 'qty')::integer, 'price', (v_plan ->> 'price')::bigint)),
            (v_plan ->> 'price')::bigint * (v_plan ->> 'qty')::integer, (v_plan ->> 'mrp')::bigint, v_plan ->> 'from', v_sort)
    returning id into v_item_id;

    for v_pick in select * from jsonb_array_elements(v_plan -> 'picks') loop
      insert into public.stock_movements (location_id, variant_id, batch_id, qty, kind, sale_item_id)
      values (v_place, (v_plan ->> 'variant_id')::uuid, nullif(v_pick ->> 'batch_id', '')::uuid,
              -(v_pick ->> 'qty')::integer, 'sale', v_item_id);
    end loop;
    v_sort := v_sort + 1;
  end loop;

  insert into public.shop_payments (shop_id, kind, sale_id, paid_on, amount_paisa, method, reference, created_by)
  select v_shop.id, 'payment', v_id, v_today, (e ->> 'amount_paisa')::bigint, e ->> 'method',
         nullif(regexp_replace(btrim(coalesce(e ->> 'reference', '')), '\s+', ' ', 'g'), ''), public.audit_actor()
  from jsonb_array_elements(coalesce(p -> 'payments', '[]'::jsonb)) e;

  return jsonb_build_object('id', v_id, 'code', v_code, 'total_paisa', v_total);
end;
$$;

revoke execute on function public.save_shop_bill(jsonb) from public, anon;
grant execute on function public.save_shop_bill(jsonb) to authenticated;


-- ------------------------------------------------------------ Payments and money given back

-- Both, after the caller's permission is checked.
-- p: {"id", "shop_id", "paid_on": "YYYY-MM-DD", "amount_paisa", "method", "reference"?, "note"?}
create function public.take_shop_money(p jsonb, p_kind text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := coalesce(nullif(p ->> 'id', '')::uuid, gen_random_uuid());
  v_shop public.shops;
  v_found public.shop_payments;
  v_date date;
  v_amount bigint;
  v_bal record;
  v_ref text := nullif(regexp_replace(btrim(coalesce(p ->> 'reference', '')), '\s+', ' ', 'g'), '');
  v_note text := nullif(regexp_replace(btrim(coalesce(p ->> 'note', '')), '\s+', ' ', 'g'), '');
begin
  -- A switched-off shop's money is still taken.
  select * into v_shop from public.shops s where s.id = nullif(p ->> 'shop_id', '')::uuid for update;
  if not found then
    raise exception 'shop_gone';
  end if;
  if v_shop.kind <> 'external' then
    raise exception 'not_external';
  end if;

  select * into v_found from public.shop_payments sp where sp.id = v_id;
  if found then
    if v_found.shop_id <> v_shop.id or v_found.kind <> p_kind then
      raise exception 'not_allowed' using errcode = '42501';
    end if;
    return v_id;
  end if;

  if jsonb_typeof(p -> 'paid_on') is distinct from 'string' or (p ->> 'paid_on') !~ '^\d{4}-\d{2}-\d{2}$' then
    raise exception 'bad_date';
  end if;
  v_date := (p ->> 'paid_on')::date;
  if v_date > public.nepal_today() then
    raise exception 'future_date';
  end if;
  if jsonb_typeof(p -> 'amount_paisa') is distinct from 'number' or (p ->> 'amount_paisa') !~ '^\d+$'
     or (p ->> 'amount_paisa')::bigint not between 1 and 100000000000 then
    raise exception 'bad_amount';
  end if;
  v_amount := (p ->> 'amount_paisa')::bigint;
  if coalesce(p ->> 'method', '') not in ('cash', 'cheque', 'bank', 'esewa', 'khalti') then
    raise exception 'bad_method';
  end if;
  if char_length(v_ref) > 60 then
    raise exception 'bad_reference';
  end if;
  if char_length(v_note) > 300 then
    raise exception 'bad_note';
  end if;

  select * into v_bal from public.shop_balances(v_shop.id);
  if p_kind = 'payment' and v_amount > v_bal.owes_paisa then
    raise exception 'over_owed' using detail = v_bal.owes_paisa::text;
  end if;
  if p_kind = 'given_back' and v_amount > v_bal.account_paisa then
    raise exception 'over_account' using detail = v_bal.account_paisa::text;
  end if;

  insert into public.shop_payments (id, shop_id, kind, paid_on, amount_paisa, method, reference, note, created_by)
  values (v_id, v_shop.id, p_kind, v_date, v_amount, p ->> 'method', v_ref, v_note, public.audit_actor());
  return v_id;
end;
$$;

revoke execute on function public.take_shop_money(jsonb, text) from public, anon, authenticated;

-- A payment taken later: pays the oldest bills first. Needs "Collect cash".
create function public.save_shop_payment(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.has_permission('cash.collect') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return public.take_shop_money(p, 'payment');
end;
$$;

-- Money we owe the shop, paid back to it. Needs "Cancel sales".
create function public.give_money_back(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.has_permission('sales.cancel') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return public.take_shop_money(p, 'given_back');
end;
$$;

-- Cancel a payment (a bounced cheque, a mistake) or money given back, once.
-- A payment whose money was given back waits until the give-back is cancelled.
create function public.cancel_shop_payment(p_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text := nullif(regexp_replace(btrim(coalesce(p_reason, '')), '\s+', ' ', 'g'), '');
  v_shop uuid;
  v_pay public.shop_payments;
begin
  if not public.has_permission('sales.cancel') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if v_reason is null or char_length(v_reason) > 300 then
    raise exception 'bad_reason';
  end if;
  select sp.shop_id into v_shop from public.shop_payments sp where sp.id = p_id;
  if not found then
    raise exception 'not_found';
  end if;
  perform 1 from public.shops s where s.id = v_shop for update;
  select * into v_pay from public.shop_payments sp where sp.id = p_id;
  if v_pay.cancelled_at is not null then
    raise exception 'already_cancelled';
  end if;

  if v_pay.kind = 'payment'
     and (v_pay.sale_id is null or exists (select 1 from public.sales s where s.id = v_pay.sale_id and s.cancelled_at is not null))
     and coalesce((select pl.pool_paisa from public.shop_pools(v_shop) pl), 0) - v_pay.amount_paisa < 0 then
    raise exception 'given_back';
  end if;

  update public.shop_payments
  set cancelled_at = now(), cancelled_by = public.audit_actor(), cancel_reason = v_reason
  where id = p_id;
end;
$$;

revoke execute on function public.save_shop_payment(jsonb) from public, anon;
revoke execute on function public.give_money_back(jsonb) from public, anon;
revoke execute on function public.cancel_shop_payment(uuid, text) from public, anon;
grant execute on function public.save_shop_payment(jsonb) to authenticated;
grant execute on function public.give_money_back(jsonb) to authenticated;
grant execute on function public.cancel_shop_payment(uuid, text) to authenticated;


-- ------------------------------------------------------------ cancel_sale(): the shop first

-- As in 20261212100000_one_company_stock.sql, but a shop bill locks its shop
-- before the sale (the lock order of save_shop_bill()).
create or replace function public.cancel_sale(p_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sale public.sales;
  v_shop uuid;
  v_reason text := nullif(regexp_replace(btrim(coalesce(p_reason, '')), '\s+', ' ', 'g'), '');
begin
  if not public.has_permission('sales.cancel') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if v_reason is null or char_length(v_reason) > 300 then
    raise exception 'bad_reason';
  end if;

  select s.shop_id into v_shop from public.sales s where s.id = p_id;
  if v_shop is not null then
    perform 1 from public.shops sh where sh.id = v_shop for update;
  end if;

  select * into v_sale from public.sales s where s.id = p_id for update;
  if not found then
    raise exception 'not_found';
  end if;
  if v_sale.cancelled_at is not null then
    raise exception 'already_cancelled';
  end if;

  update public.sales
  set cancelled_at = now(), cancelled_by = public.audit_actor(), cancel_reason = v_reason
  where id = p_id;

  insert into public.stock_movements (location_id, variant_id, batch_id, qty, kind, sale_item_id)
  select case when l.deleted_at is null then l.id else public.default_location() end,
         m.variant_id, m.batch_id, -sum(m.qty)::integer, 'sale', m.sale_item_id
  from public.stock_movements m
  join public.sale_items i on i.id = m.sale_item_id
  join public.locations l on l.id = m.location_id
  where i.sale_id = p_id and m.kind = 'sale'
  group by l.id, m.variant_id, m.batch_id, m.sale_item_id, i.sort
  having sum(m.qty) < 0
  order by i.sort, m.batch_id nulls last;
end;
$$;
