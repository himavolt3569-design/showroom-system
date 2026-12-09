-- T23b: the counter. Selling at a place that sells (locations.selling_on),
-- saved as one sale. Developer's answers, 2026-12-09 (tasks/todo.md T23):
--
--   * Bill numbers S0001…, never restart. Sales are final: never changed;
--     T23c adds cancelling the whole sale (sales.cancel + a reason).
--   * The database works every price out itself (best_price(), the same rule
--     as bestPrice() in src/lib/product-rules.ts): it never trusts totals from
--     the browser. The browser sends what it showed (expected_total_paisa) and
--     the sale is refused with price_changed when the prices have changed.
--   * Which batch: a scanned batch label sells that batch; the rest goes
--     first-expiring first, splitting across batches; expired batches are
--     skipped. Selling expired stock needs "Sell expired stock" and a reason.
--   * One Rs discount for the whole bill, and a typed price on a line, only
--     with "Give discounts".
--   * Payment by cash, eSewa, Khalti and bank, or a mix; only recorded. Cash
--     received may be more than the cash part: the change is saved.
--   * VAT is inside the prices; only where the company switch and the place's
--     switch are both on, the bill keeps the VAT inside: total × 13/113.
--   * An optional customer name and phone; empty = walk-in.
--   * Each item is one or more ledger lines of the kind "sale" (one per pile),
--     minus at the place, tied to the sale item.
--   * A seller reads their own sales; "Cancel sales" and Super Admin read all.


-- ------------------------------------------------------------ Price by quantity

-- The cheapest mix of the size's set prices (T9): Harpic 1 = Rs 150, 2 = Rs 280,
-- 3 = Rs 400 → 5 = 3 + 2 = Rs 680. On a tie, the bigger set. Never more than
-- MRP × qty. Same answers as bestPrice() in the app (tested on both sides).
-- Returns {"total": paisa, "parts": [{"qty", "count", "price"}]}, biggest set first.
create function public.best_price(p_qty integer, p_unit bigint, p_sets jsonb, p_mrp bigint)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  o_qty integer[] := array[1];
  o_price bigint[] := array[p_unit];
  v_set jsonb;
  v_cost bigint[];
  v_pick integer[];
  v_count integer[];
  v_n integer;
  v_i integer;
  v_total bigint;
begin
  if p_qty is null or p_qty < 0 or p_unit is null or p_unit <= 0 then
    raise exception 'bad_price';
  end if;
  if p_qty = 0 then
    return jsonb_build_object('total', 0, 'parts', '[]'::jsonb);
  end if;

  for v_set in select * from jsonb_array_elements(coalesce(p_sets, '[]'::jsonb)) loop
    if (v_set ->> 'qty')::integer > 1 and (v_set ->> 'qty')::integer <= p_qty and (v_set ->> 'price')::bigint > 0 then
      o_qty := o_qty || (v_set ->> 'qty')::integer;
      o_price := o_price || (v_set ->> 'price')::bigint;
    end if;
  end loop;

  v_cost := array_fill(null::bigint, array[p_qty + 1], array[0]);
  v_pick := array_fill(null::integer, array[p_qty + 1], array[0]);
  v_cost[0] := 0;
  for v_n in 1 .. p_qty loop
    for v_i in 1 .. array_length(o_qty, 1) loop
      if o_qty[v_i] <= v_n and v_cost[v_n - o_qty[v_i]] is not null then
        v_total := v_cost[v_n - o_qty[v_i]] + o_price[v_i];
        if v_cost[v_n] is null or v_total < v_cost[v_n] or (v_total = v_cost[v_n] and o_qty[v_i] > o_qty[v_pick[v_n]]) then
          v_cost[v_n] := v_total;
          v_pick[v_n] := v_i;
        end if;
      end if;
    end loop;
  end loop;

  if p_mrp is not null and p_mrp > 0 and v_cost[p_qty] > p_mrp * p_qty then
    return jsonb_build_object('total', p_mrp * p_qty,
      'parts', jsonb_build_array(jsonb_build_object('qty', 1, 'count', p_qty, 'price', p_mrp)));
  end if;

  v_count := array_fill(0, array[array_length(o_qty, 1)]);
  v_n := p_qty;
  while v_n > 0 loop
    v_count[v_pick[v_n]] := v_count[v_pick[v_n]] + 1;
    v_n := v_n - o_qty[v_pick[v_n]];
  end loop;

  return jsonb_build_object('total', v_cost[p_qty], 'parts', (
    select jsonb_agg(jsonb_build_object('qty', u.q, 'count', u.c, 'price', u.p) order by u.q desc)
    from unnest(o_qty, o_price, v_count) as u(q, p, c)
    where u.c > 0
  ));
end;
$$;

revoke execute on function public.best_price(integer, bigint, jsonb, bigint) from public, anon;
grant execute on function public.best_price(integer, bigint, jsonb, bigint) to authenticated, service_role;


-- ------------------------------------------------------------ Sales

create sequence public.sale_code_seq;

create table public.sales (
  id                  uuid primary key default gen_random_uuid(),
  code                text not null unique default ('S' || lpad(nextval('public.sale_code_seq')::text, 4, '0')),
  location_id         uuid not null references public.locations (id),
  subtotal_paisa      bigint not null check (subtotal_paisa >= 0 and subtotal_paisa <= 100000000000),
  discount_paisa      bigint not null default 0 check (discount_paisa >= 0 and discount_paisa <= subtotal_paisa),
  total_paisa         bigint not null,
  vat_charged         boolean not null default false,
  -- The VAT inside the total (prices include VAT).
  vat_paisa           bigint not null default 0 check (vat_paisa >= 0 and (vat_charged or vat_paisa = 0)),
  cash_received_paisa bigint check (cash_received_paisa >= 0),
  change_paisa        bigint not null default 0 check (change_paisa >= 0),
  customer_name       text check (char_length(customer_name) between 1 and 80),
  customer_phone      text check (customer_phone ~ '^\+?[0-9][0-9 -]{4,18}[0-9]$'),
  note                text check (char_length(note) between 1 and 300),
  sold_by             uuid references public.profiles (id),
  created_at          timestamptz not null default now(),
  cancelled_at        timestamptz,
  cancelled_by        uuid references public.profiles (id),
  cancel_reason       text check (char_length(cancel_reason) between 1 and 300),
  check (total_paisa = subtotal_paisa - discount_paisa),
  check ((cancelled_at is null) = (cancel_reason is null))
);

comment on table public.sales is 'Counter sales (T23). Never edited: a whole sale is cancelled with a reason (T23c).';

create index sales_at_idx on public.sales (created_at desc);
create index sales_sold_by_idx on public.sales (sold_by, created_at desc);
create index sales_location_idx on public.sales (location_id, created_at desc);

create table public.sale_items (
  id                uuid primary key default gen_random_uuid(),
  sale_id           uuid not null references public.sales (id),
  variant_id        uuid not null references public.product_variants (id),
  qty               integer not null check (qty between 1 and 10000),
  -- The size's selling price at the moment of the sale.
  price_paisa       bigint not null check (price_paisa > 0),
  -- A price typed by someone with "Give discounts", for each piece.
  typed_price_paisa bigint check (typed_price_paisa > 0),
  -- How the line was priced: [{"qty", "count", "price"}] (quantity prices).
  sets_used         jsonb not null default '[]',
  line_paisa        bigint not null check (line_paisa >= 0),
  -- Why expired stock was sold (needs "Sell expired stock").
  expired_reason    text check (char_length(expired_reason) between 1 and 300),
  sort              integer not null default 0
);

comment on table public.sale_items is 'What a sale sold, one line per size (T23). Its batches are in the ledger (stock_movements.sale_item_id).';

create index sale_items_sale_idx on public.sale_items (sale_id, sort);
create index sale_items_variant_idx on public.sale_items (variant_id);

create table public.sale_payments (
  id           uuid primary key default gen_random_uuid(),
  sale_id      uuid not null references public.sales (id),
  method       text not null check (method in ('cash', 'esewa', 'khalti', 'bank')),
  amount_paisa bigint not null check (amount_paisa > 0 and amount_paisa <= 100000000000),
  unique (sale_id, method)
);

comment on table public.sale_payments is 'How a sale was paid: one row per method; several = mixed (T23). Only recorded.';

create trigger sales_audit after insert or update or delete on public.sales
for each row execute function public.audit_row('all', 'id');
create trigger sale_items_audit after insert or update or delete on public.sale_items
for each row execute function public.audit_row('all', 'id');
create trigger sale_payments_audit after insert or update or delete on public.sale_payments
for each row execute function public.audit_row('all', 'id');

-- Sales, their items and payments are final: the only change ever allowed is
-- cancelling a sale once (cancelled_at, cancelled_by, cancel_reason), in T23c.
create function public.sale_is_final()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and tg_table_name = 'sales' then
    if old.cancelled_at is not null then
      raise exception 'already_cancelled';
    end if;
    if new.cancelled_at is not null
       and (to_jsonb(new) - array['cancelled_at', 'cancelled_by', 'cancel_reason'])
           = (to_jsonb(old) - array['cancelled_at', 'cancelled_by', 'cancel_reason']) then
      return new;
    end if;
  end if;
  raise exception 'sale_is_final' using hint = 'Sales are never changed. Cancel the whole sale instead.';
end;
$$;

revoke execute on function public.sale_is_final() from public, anon, authenticated;

create trigger sales_final before update or delete on public.sales
for each row execute function public.sale_is_final();
create trigger sale_items_final before update or delete on public.sale_items
for each row execute function public.sale_is_final();
create trigger sale_payments_final before update or delete on public.sale_payments
for each row execute function public.sale_is_final();
create trigger sales_no_truncate before truncate on public.sales
for each statement execute function public.stock_ledger_is_final();
create trigger sale_items_no_truncate before truncate on public.sale_items
for each statement execute function public.stock_ledger_is_final();
create trigger sale_payments_no_truncate before truncate on public.sale_payments
for each statement execute function public.stock_ledger_is_final();

-- A seller reads their own sales (T24 builds on it); "Cancel sales" and Super
-- Admin read all. Written only by save_sale().
alter table public.sales enable row level security;
alter table public.sale_items enable row level security;
alter table public.sale_payments enable row level security;
revoke all on public.sales, public.sale_items, public.sale_payments from anon, authenticated;
grant select on public.sales, public.sale_items, public.sale_payments to authenticated;

create policy "Own sales, or Cancel sales: read sales"
on public.sales for select to authenticated
using (sold_by = (select auth.uid()) or (select public.has_permission('sales.cancel')) or (select public.is_super_admin()));
create policy "Readable sales: read their items"
on public.sale_items for select to authenticated
using (exists (select 1 from public.sales s where s.id = sale_id));
create policy "Readable sales: read their payments"
on public.sale_payments for select to authenticated
using (exists (select 1 from public.sales s where s.id = sale_id));


-- ------------------------------------------------------------ The stock ledger

-- "sale" lines point at their sale item.
alter table public.stock_movements
  add column sale_item_id uuid references public.sale_items (id);
alter table public.stock_movements add constraint stock_movements_sale_check
  check ((kind = 'sale') = (sale_item_id is not null) and (kind <> 'sale' or reason is null));

create index stock_movements_sale_idx on public.stock_movements (sale_item_id) where sale_item_id is not null;

comment on column public.stock_movements.sale_item_id is 'For kind "sale": the sale item this line came from (T23).';


-- ------------------------------------------------------------ The counter's items

-- Everything the counter needs to sell at a place, loaded once when it opens,
-- so a scan is matched in the browser at once: every live size with a price,
-- its codes, prices (never cost), and its stock there: batches with what they
-- hold (and their expiry), plus stock with no batch. Needs "Make sales".
create function public.counter_items(p_location uuid)
returns table (
  variant_id uuid, variant_code text, barcode text, size text, unit text, sort integer,
  product_id uuid, product_code text, product_name text, expiry_warn_days integer,
  price_paisa bigint, mrp_paisa bigint, qty_prices jsonb,
  loose_qty bigint, batches jsonb
)
language sql
stable
security definer
set search_path = ''
as $$
  select v.id, v.code, v.barcode, v.size, v.unit, v.sort,
         p.id, p.code, p.name, p.expiry_warn_days,
         v.price_paisa, v.mrp_paisa, v.qty_prices,
         coalesce((select sum(m.qty) from public.stock_movements m
                   where m.location_id = p_location and m.variant_id = v.id and m.batch_id is null), 0)::bigint,
         coalesce((
           select jsonb_agg(jsonb_build_object(
                    'id', b.id, 'code', b.code, 'batch_no', b.batch_no, 'expires_on', b.expires_on,
                    'qty', s.qty, 'seq', coalesce(substring(b.code from '-B(\d+)$')::integer, 0))
                  order by b.expires_on nulls last, b.code)
           from public.product_batches b
           join lateral (select sum(m.qty) as qty from public.stock_movements m
                         where m.location_id = p_location and m.batch_id = b.id) s on s.qty > 0
           where b.variant_id = v.id
         ), '[]'::jsonb)
  from public.product_variants v
  join public.products p on p.id = v.product_id and p.deleted_at is null
  where v.deleted_at is null
    and v.price_paisa is not null
    and public.has_permission('sales.create')
  order by p.name, v.sort;
$$;

revoke execute on function public.counter_items(uuid) from public, anon;
grant execute on function public.counter_items(uuid) to authenticated;


-- ------------------------------------------------------------ Saving a sale

-- Sell at the counter, in one go: the sale, its items, its payments and the
-- "sale" ledger lines. Works out every price, total and batch itself.
-- p: {"location_id", "discount_paisa"?, "expected_total_paisa",
--     "customer_name"?, "customer_phone"?, "note"?,
--     "lines": [{"variant_id", "qty", "typed_price_paisa"?, "expired_reason"?,
--                "batches"?: [{"batch_id", "qty"}]  (scanned batch labels, sold first)}],
--     "payments": [{"method", "amount_paisa"}], "cash_received_paisa"?}
-- Returns {"id", "code", "total_paisa", "change_paisa"}.
create function public.save_sale(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_place public.locations;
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
  v_typed bigint;
  v_reason text;
  v_allow boolean;
  v_price jsonb;
  v_line_total bigint;
  v_subtotal bigint := 0;
  v_discount bigint;
  v_total bigint;
  v_vat_on boolean;
  v_pay jsonb;
  v_paid bigint := 0;
  v_cash bigint := 0;
  v_received bigint;
  v_change bigint;
  v_name text := nullif(regexp_replace(btrim(coalesce(p ->> 'customer_name', '')), '\s+', ' ', 'g'), '');
  v_phone text := nullif(regexp_replace(btrim(coalesce(p ->> 'customer_phone', '')), '\s+', ' ', 'g'), '');
  v_note text := nullif(regexp_replace(btrim(coalesce(p ->> 'note', '')), '\s+', ' ', 'g'), '');
  v_id uuid;
  v_code text;
  v_item_id uuid;
  v_plan jsonb;
  v_sort integer := 0;
begin
  if not public.has_permission('sales.create') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;

  select * into v_place from public.locations l where l.id = nullif(p ->> 'location_id', '')::uuid and l.deleted_at is null;
  if not found then
    raise exception 'location_deleted';
  end if;
  if not v_place.selling_on then
    raise exception 'selling_off';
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

  -- Pass 1: check every line, price it and pick its piles, before a bill
  -- number is used. Each size is locked, so its stock can't change meanwhile.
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
    if v_variant.price_paisa is null then
      raise exception 'no_price';
    end if;

    -- A typed price: only with "Give discounts", never above MRP.
    v_typed := null;
    if v_line ? 'typed_price_paisa' and jsonb_typeof(v_line -> 'typed_price_paisa') <> 'null' then
      if jsonb_typeof(v_line -> 'typed_price_paisa') <> 'number' or (v_line ->> 'typed_price_paisa') !~ '^\d+$'
         or (v_line ->> 'typed_price_paisa')::bigint not between 1 and 100000000000 then
        raise exception 'bad_price';
      end if;
      if not public.has_permission('discounts.give') then
        raise exception 'no_price_change' using errcode = '42501';
      end if;
      v_typed := (v_line ->> 'typed_price_paisa')::bigint;
      if v_variant.mrp_paisa is not null and v_typed > v_variant.mrp_paisa then
        raise exception 'over_mrp';
      end if;
      v_price := jsonb_build_object('total', v_typed * v_qty,
        'parts', jsonb_build_array(jsonb_build_object('qty', 1, 'count', v_qty, 'price', v_typed)));
    else
      v_price := public.best_price(v_qty, v_variant.price_paisa, v_variant.qty_prices, v_variant.mrp_paisa);
    end if;
    v_line_total := (v_price ->> 'total')::bigint;

    -- Expired stock: only with "Sell expired stock" and a reason.
    v_reason := nullif(regexp_replace(btrim(coalesce(v_line ->> 'expired_reason', '')), '\s+', ' ', 'g'), '');
    if v_reason is not null and char_length(v_reason) > 300 then
      raise exception 'bad_reason';
    end if;
    if v_reason is not null and not public.has_permission('sales.expired') then
      raise exception 'no_expired' using errcode = '42501';
    end if;
    v_allow := v_reason is not null;

    -- Piles: the scanned batches first, then first-expiring first, then
    -- undated batches (oldest first), then stock with no batch.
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
      if v_pile.expires_on is not null and v_pile.expires_on < v_today and not v_allow then
        raise exception 'expired';
      end if;
      v_n := least((v_pin ->> 'qty')::integer, v_need);
      select coalesce(sum(m.qty), 0) - coalesce((v_taken ->> v_pile.id::text)::bigint, 0) into v_left
      from public.stock_movements m
      where m.location_id = v_place.id and m.variant_id = v_variant.id and m.batch_id = v_pile.id;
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
      where m.location_id = v_place.id and m.variant_id = v_variant.id
      group by m.batch_id, b.expires_on, b.code
      having sum(m.qty) > 0
      order by (m.batch_id is null), b.expires_on nulls last, coalesce(substring(b.code from '-B(\d+)$')::integer, 0)
    loop
      exit when v_need = 0;
      continue when not v_allow and v_pile.expires_on is not null and v_pile.expires_on < v_today;
      v_left := v_pile.qty - coalesce((v_taken ->> coalesce(v_pile.batch_id::text, 'none'))::bigint, 0);
      v_n := least(v_left, v_need)::integer;
      if v_n > 0 then
        v_taken := jsonb_set(v_taken, array[coalesce(v_pile.batch_id::text, 'none')],
          to_jsonb(coalesce((v_taken ->> coalesce(v_pile.batch_id::text, 'none'))::bigint, 0) + v_n));
        -- The same pile twice (scanned, then first-expiring) adds to its pick.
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
             coalesce(sum(s.qty) filter (where v_allow or s.expires_on is null or s.expires_on >= v_today), 0)
      into v_all, v_usable
      from (
        select sum(m.qty) as qty, b.expires_on
        from public.stock_movements m
        left join public.product_batches b on b.id = m.batch_id
        where m.location_id = v_place.id and m.variant_id = v_variant.id
        group by m.batch_id, b.expires_on
        having sum(m.qty) > 0
      ) s;
      if v_usable = 0 and v_all > 0 then
        raise exception 'expired';
      end if;
      raise exception 'not_enough' using detail = v_usable::text;
    end if;

    v_subtotal := v_subtotal + v_line_total;
    v_plans := v_plans || jsonb_build_array(jsonb_build_object(
      'variant_id', v_variant.id, 'qty', v_qty, 'price', v_variant.price_paisa, 'typed', v_typed,
      'sets', v_price -> 'parts', 'line', v_line_total, 'reason', v_reason, 'picks', v_picks));
  end loop;

  -- The bill: one Rs discount, only with "Give discounts".
  if p ? 'discount_paisa' and jsonb_typeof(p -> 'discount_paisa') <> 'null'
     and (jsonb_typeof(p -> 'discount_paisa') <> 'number' or (p ->> 'discount_paisa') !~ '^\d+$') then
    raise exception 'bad_discount';
  end if;
  v_discount := coalesce((p ->> 'discount_paisa')::bigint, 0);
  if v_discount > 0 and not public.has_permission('discounts.give') then
    raise exception 'no_discount' using errcode = '42501';
  end if;
  if v_discount > v_subtotal then
    raise exception 'bad_discount';
  end if;
  v_total := v_subtotal - v_discount;
  if jsonb_typeof(p -> 'expected_total_paisa') <> 'number' or (p ->> 'expected_total_paisa')::numeric <> v_total then
    raise exception 'price_changed' using detail = v_total::text;
  end if;

  -- Payments: one part per method, adding up to the total.
  if jsonb_typeof(coalesce(p -> 'payments', '[]'::jsonb)) <> 'array' then
    raise exception 'bad_payments';
  end if;
  for v_pay in select * from jsonb_array_elements(coalesce(p -> 'payments', '[]'::jsonb)) loop
    if coalesce(v_pay ->> 'method', '') not in ('cash', 'esewa', 'khalti', 'bank')
       or jsonb_typeof(v_pay -> 'amount_paisa') <> 'number' or (v_pay ->> 'amount_paisa') !~ '^\d+$'
       or (v_pay ->> 'amount_paisa')::bigint < 1 then
      raise exception 'bad_payments';
    end if;
    v_paid := v_paid + (v_pay ->> 'amount_paisa')::bigint;
    if v_pay ->> 'method' = 'cash' then
      v_cash := (v_pay ->> 'amount_paisa')::bigint;
    end if;
  end loop;
  if (select count(distinct e ->> 'method') from jsonb_array_elements(coalesce(p -> 'payments', '[]'::jsonb)) e)
     <> jsonb_array_length(coalesce(p -> 'payments', '[]'::jsonb)) then
    raise exception 'bad_payments';
  end if;
  if v_paid <> v_total then
    raise exception 'not_paid' using detail = (v_total - v_paid)::text;
  end if;

  v_received := null;
  if p ? 'cash_received_paisa' and jsonb_typeof(p -> 'cash_received_paisa') <> 'null' then
    if jsonb_typeof(p -> 'cash_received_paisa') <> 'number' or (p ->> 'cash_received_paisa') !~ '^\d+$' or v_cash = 0 then
      raise exception 'bad_payments';
    end if;
    v_received := (p ->> 'cash_received_paisa')::bigint;
    if v_received < v_cash then
      raise exception 'cash_short' using detail = (v_cash - v_received)::text;
    end if;
  end if;
  v_change := coalesce(v_received, v_cash) - v_cash;

  if v_name is not null and char_length(v_name) > 80 then
    raise exception 'bad_customer';
  end if;
  if v_phone is not null and (v_phone !~ '^\+?[0-9][0-9 -]{4,18}[0-9]$' or char_length(regexp_replace(v_phone, '\D', '', 'g')) < 6) then
    raise exception 'bad_customer';
  end if;
  if v_note is not null and char_length(v_note) > 300 then
    raise exception 'bad_note';
  end if;

  v_vat_on := v_place.vat_on and coalesce((select s.sales_vat_on from public.company_settings s limit 1), false);

  -- Pass 2: write it all.
  insert into public.sales (location_id, subtotal_paisa, discount_paisa, total_paisa, vat_charged, vat_paisa,
                            cash_received_paisa, change_paisa, customer_name, customer_phone, note, sold_by)
  values (v_place.id, v_subtotal, v_discount, v_total, v_vat_on,
          case when v_vat_on then round(v_total * 13 / 113.0)::bigint else 0 end,
          v_received, v_change, v_name, v_phone, v_note, public.audit_actor())
  returning id, code into v_id, v_code;

  for v_plan in select * from jsonb_array_elements(v_plans) loop
    insert into public.sale_items (sale_id, variant_id, qty, price_paisa, typed_price_paisa, sets_used, line_paisa, expired_reason, sort)
    values (v_id, (v_plan ->> 'variant_id')::uuid, (v_plan ->> 'qty')::integer, (v_plan ->> 'price')::bigint,
            (v_plan ->> 'typed')::bigint, v_plan -> 'sets', (v_plan ->> 'line')::bigint, v_plan ->> 'reason', v_sort)
    returning id into v_item_id;

    -- stock_movement_check() checks each pile again, with the size locked.
    for v_pick in select * from jsonb_array_elements(v_plan -> 'picks') loop
      insert into public.stock_movements (location_id, variant_id, batch_id, qty, kind, sale_item_id)
      values (v_place.id, (v_plan ->> 'variant_id')::uuid, nullif(v_pick ->> 'batch_id', '')::uuid,
              -(v_pick ->> 'qty')::integer, 'sale', v_item_id);
    end loop;
    v_sort := v_sort + 1;
  end loop;

  insert into public.sale_payments (sale_id, method, amount_paisa)
  select v_id, e ->> 'method', (e ->> 'amount_paisa')::bigint
  from jsonb_array_elements(coalesce(p -> 'payments', '[]'::jsonb)) e;

  return jsonb_build_object('id', v_id, 'code', v_code, 'total_paisa', v_total, 'change_paisa', v_change);
end;
$$;

revoke execute on function public.save_sale(jsonb) from public, anon;
grant execute on function public.save_sale(jsonb) to authenticated;


-- ------------------------------------------------------------ Reading the ledger

-- Recent lines (T23a), now also naming the sale a "sale" line came from.
drop function public.stock_movement_list(integer, uuid);
create function public.stock_movement_list(p_limit integer default 50, p_location uuid default null)
returns table (
  id uuid, created_at timestamptz, kind text, reason text, note text, qty integer,
  location_id uuid, location_name text, variant_id uuid, variant_code text, size text, unit text,
  product_id uuid, product_code text, product_name text, batch_no text, created_by_name text,
  bill_id uuid, bill_code text, transfer_id uuid, transfer_code text, other_place text,
  sale_id uuid, sale_code text
)
language sql
stable
security definer
set search_path = ''
as $$
  select m.id, m.created_at, m.kind, m.reason, m.note, m.qty,
         l.id, l.name, v.id, v.code, v.size, v.unit,
         p.id, p.code, p.name, b.batch_no, pr.full_name,
         pb.id, pb.code,
         t.id, t.code,
         case when t.id is null then null
              when m.location_id = t.from_location_id then tl.name else fl.name end,
         s.id, s.code
  from public.stock_movements m
  join public.locations l on l.id = m.location_id
  join public.product_variants v on v.id = m.variant_id
  join public.products p on p.id = v.product_id
  left join public.product_batches b on b.id = m.batch_id
  left join public.profiles pr on pr.id = m.created_by
  left join public.purchase_bill_items pi on pi.id = m.purchase_item_id
  left join public.purchase_bills pb on pb.id = pi.bill_id
  left join public.stock_transfer_items ti on ti.id = m.transfer_item_id
  left join public.stock_transfers t on t.id = ti.transfer_id
  left join public.locations fl on fl.id = t.from_location_id
  left join public.locations tl on tl.id = t.to_location_id
  left join public.sale_items si on si.id = m.sale_item_id
  left join public.sales s on s.id = si.sale_id
  where (public.has_permission('stock.view') or public.has_permission('stock.move'))
    and (p_location is null or m.location_id = p_location)
  order by m.created_at desc, m.id
  limit least(greatest(coalesce(p_limit, 50), 1), 500);
$$;

revoke execute on function public.stock_movement_list(integer, uuid) from public, anon;
grant execute on function public.stock_movement_list(integer, uuid) to authenticated;
