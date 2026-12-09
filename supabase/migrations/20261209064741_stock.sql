-- T13: warehouse stock in and stock out, as a ledger (spec section 5: "every
-- in, out, transfer, sale, return and write-off is one line. Lines are never
-- edited. Stock on hand at any location = sum of its movements").
--
--   * locations: places that hold stock. One warehouse now ("Main warehouse"),
--     ready for more warehouses, own showrooms and shops later (Phase 2).
--   * stock_movements: the ledger. Insert only: nobody may change or delete a
--     line, not even with the secret key. A mistake is fixed with a new line.
--     qty is signed: + in, − out. Counted in the size's own unit (bottle,
--     carton…), whole numbers (developer, 2026-12-09).
--   * Stock on hand = the sum of the lines per place, size and batch ("no
--     batch" is a pile of its own). It never goes below zero: a stock out
--     larger than the pile is refused ("not_enough"). The size is locked while
--     a line is added, so two stock outs at once can't both pass.
--   * Stock in: a size that has batches with an expiry date must name one
--     ("batch_needed"); otherwise a batch is optional. move_stock() can add a
--     new batch and the stock in one go.
--   * Stock out reasons: "Sent to showroom", "Given out", "Other" (with a note).
--     Damaged and expired goods are write-offs (T14).
--   * Each size gets "Low stock at" (default 10): at or below it the size is
--     low; 0 on hand is out of stock.
--   * Read with "See stock" or "Move stock"; add lines with "Move stock".
--   * Delete rules grow: a size, product or batch that still has stock can't
--     be deleted (developer's T9 note).
--   * T7 rules: every line is in the change log.

-- Places that hold stock.
create table public.locations (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 1 and 60),
  kind        text not null default 'warehouse' check (kind in ('warehouse', 'showroom', 'shop')),
  -- The place the Stock page opens on (one only).
  is_default  boolean not null default false,
  created_at  timestamptz not null default now(),
  created_by  uuid references public.profiles (id) default auth.uid(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz,
  deleted_by  uuid references public.profiles (id)
);

comment on table public.locations is 'Places that hold stock: warehouses now; own showrooms and shops later (T13).';

create unique index locations_name_key on public.locations (lower(name)) where deleted_at is null;
create unique index locations_one_default on public.locations (is_default) where is_default and deleted_at is null;

create trigger locations_tidy before insert or update of name on public.locations
for each row execute function public.tidy_name();
create trigger locations_touch before update on public.locations
for each row execute function public.touch_updated_at();
create trigger locations_stamp_deleted before update of deleted_at on public.locations
for each row execute function public.stamp_deleted();
create trigger locations_audit after insert or update or delete on public.locations
for each row execute function public.audit_row('all', 'id');

-- Read only for now: places are added by the migration; a Settings page for
-- them comes with showrooms and shops (Phase 2).
alter table public.locations enable row level security;
revoke all on public.locations from anon, authenticated;
grant select on public.locations to authenticated;

create policy "See or move stock: read places"
on public.locations for select to authenticated
using ((select public.has_permission('stock.view')) or (select public.has_permission('stock.move')));

insert into public.locations (name, kind, is_default) values ('Main warehouse', 'warehouse', true);


-- "Low stock at" per size.
alter table public.product_variants
  add column low_stock_at integer not null default 10 check (low_stock_at between 0 and 1000000);

comment on column public.product_variants.low_stock_at is 'At or below this many on hand the size shows as low on stock (T13).';

grant insert (low_stock_at), update (low_stock_at) on public.product_variants to authenticated;


-- The ledger.
create table public.stock_movements (
  id          uuid primary key default gen_random_uuid(),
  location_id uuid not null references public.locations (id),
  variant_id  uuid not null references public.product_variants (id),
  batch_id    uuid references public.product_batches (id),
  qty         integer not null check (qty <> 0 and qty between -1000000 and 1000000),
  kind        text not null check (kind in ('in', 'out', 'transfer', 'sale', 'return', 'adjust', 'write_off')),
  reason      text check (reason in ('showroom', 'given', 'other')),
  note        text check (char_length(note) <= 300),
  created_at  timestamptz not null default now(),
  created_by  uuid references public.profiles (id),
  check (kind <> 'in' or (qty > 0 and reason is null)),
  check (kind <> 'out' or (qty < 0 and reason is not null)),
  check (reason is distinct from 'other' or note is not null)
);

comment on table public.stock_movements is 'The stock ledger (T13): one line per in or out, never changed. On hand = sum of qty.';

create index stock_movements_pile_idx on public.stock_movements (location_id, variant_id, batch_id);
create index stock_movements_variant_idx on public.stock_movements (variant_id);
create index stock_movements_batch_idx on public.stock_movements (batch_id) where batch_id is not null;
create index stock_movements_at_idx on public.stock_movements (created_at desc);


-- A new line: a live place, a live size of a live product, a batch of that
-- size, a batch when the size has dated ones, and never below zero.
create function public.stock_movement_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_variant public.product_variants;
  v_batch public.product_batches;
  v_have bigint;
begin
  new.note := nullif(regexp_replace(btrim(coalesce(new.note, '')), '\s+', ' ', 'g'), '');
  new.created_at := clock_timestamp();
  new.created_by := public.audit_actor();

  -- Lock the size: lines for it are added one at a time, and it can't be
  -- deleted while one is being added.
  select * into v_variant from public.product_variants v where v.id = new.variant_id for no key update;
  if not found or v_variant.deleted_at is not null
     or exists (select 1 from public.products p where p.id = v_variant.product_id and p.deleted_at is not null) then
    raise exception 'size_deleted';
  end if;

  if not exists (select 1 from public.locations l where l.id = new.location_id and l.deleted_at is null) then
    raise exception 'location_deleted';
  end if;

  if new.batch_id is not null then
    select * into v_batch from public.product_batches b where b.id = new.batch_id;
    if not found or v_batch.variant_id <> new.variant_id then
      raise exception 'batch_mismatch';
    end if;
    if v_batch.deleted_at is not null and new.qty > 0 then
      raise exception 'batch_deleted';
    end if;
  elsif new.kind = 'in' and exists (
    select 1 from public.product_batches b
    where b.variant_id = new.variant_id and b.deleted_at is null and b.expires_on is not null
  ) then
    raise exception 'batch_needed';
  end if;

  if new.qty < 0 then
    select coalesce(sum(m.qty), 0) into v_have
    from public.stock_movements m
    where m.location_id = new.location_id and m.variant_id = new.variant_id
      and m.batch_id is not distinct from new.batch_id;
    if v_have + new.qty < 0 then
      raise exception 'not_enough' using detail = v_have::text;
    end if;
  end if;

  return new;
end;
$$;

revoke execute on function public.stock_movement_check() from public, anon, authenticated;

create trigger stock_movements_check before insert on public.stock_movements
for each row execute function public.stock_movement_check();
create trigger stock_movements_audit after insert or update or delete on public.stock_movements
for each row execute function public.audit_row('all', 'id');

-- Lines are never changed or removed, by anyone.
create function public.stock_ledger_is_final()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'ledger_is_final' using hint = 'Stock lines are never changed. Add a new line to correct one.';
end;
$$;

revoke execute on function public.stock_ledger_is_final() from public, anon, authenticated;

create trigger stock_movements_final before update or delete on public.stock_movements
for each row execute function public.stock_ledger_is_final();
create trigger stock_movements_no_truncate before truncate on public.stock_movements
for each statement execute function public.stock_ledger_is_final();

alter table public.stock_movements enable row level security;
revoke all on public.stock_movements from anon, authenticated;
grant select on public.stock_movements to authenticated;
grant insert (location_id, variant_id, batch_id, qty, kind, reason, note) on public.stock_movements to authenticated;

create policy "See or move stock: read stock lines"
on public.stock_movements for select to authenticated
using ((select public.has_permission('stock.view')) or (select public.has_permission('stock.move')));
-- Stock in and out only; the other kinds come with their own tasks (T14, Phase 2).
create policy "Move stock: add stock in and out"
on public.stock_movements for insert to authenticated
with check ((select public.has_permission('stock.move')) and kind in ('in', 'out'));


-- Stock on hand per place, size and batch (piles that aren't empty). RLS on
-- the lines applies.
create view public.stock_on_hand
with (security_invoker = true)
as
select m.location_id, m.variant_id, m.batch_id, sum(m.qty)::bigint as qty
from public.stock_movements m
group by m.location_id, m.variant_id, m.batch_id
having sum(m.qty) <> 0;

grant select on public.stock_on_hand to authenticated;


-- The default place (Main warehouse) when none is given.
create function public.default_location()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select l.id from public.locations l where l.is_default and l.deleted_at is null limit 1;
$$;

revoke execute on function public.default_location() from public, anon;
grant execute on function public.default_location() to authenticated;


-- Stock in or out in one go, as the caller (RLS and the change log see them).
-- p: {"location_id"?, "variant_id", "kind": "in"|"out", "qty": positive whole
--     number, "batch_id"?, "new_batch"?: {"batch_no", "expires_on"?,
--     "warranty_months"?} (stock in only), "reason"? (stock out), "note"?}
-- Returns {"id", "batch_id"}.
create function public.move_stock(p jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_kind text := p ->> 'kind';
  v_qty integer;
  v_batch uuid := nullif(p ->> 'batch_id', '')::uuid;
  v_id uuid;
begin
  if v_kind not in ('in', 'out') then
    raise exception 'bad_kind';
  end if;
  if jsonb_typeof(p -> 'qty') <> 'number' or (p ->> 'qty') !~ '^\d+$' then
    raise exception 'bad_qty';
  end if;
  v_qty := (p ->> 'qty')::integer;
  if v_qty < 1 or v_qty > 1000000 then
    raise exception 'bad_qty';
  end if;

  if jsonb_typeof(p -> 'new_batch') = 'object' then
    if v_kind <> 'in' or v_batch is not null then
      raise exception 'bad_batch';
    end if;
    insert into public.product_batches (variant_id, batch_no, expires_on, warranty_months)
    values ((p ->> 'variant_id')::uuid, p -> 'new_batch' ->> 'batch_no',
            nullif(p -> 'new_batch' ->> 'expires_on', '')::date,
            nullif(p -> 'new_batch' ->> 'warranty_months', '')::integer)
    returning id into v_batch;
  end if;

  insert into public.stock_movements (location_id, variant_id, batch_id, qty, kind, reason, note)
  values (coalesce(nullif(p ->> 'location_id', '')::uuid, public.default_location()),
          (p ->> 'variant_id')::uuid, v_batch,
          case when v_kind = 'in' then v_qty else -v_qty end, v_kind,
          case when v_kind = 'out' then p ->> 'reason' end, p ->> 'note')
  returning id into v_id;

  return jsonb_build_object('id', v_id, 'batch_id', v_batch);
end;
$$;

revoke execute on function public.move_stock(jsonb) from public, anon;
grant execute on function public.move_stock(jsonb) to authenticated;


-- The Stock page: every live size of a live product with its stock at one
-- place (default: Main warehouse). A function, so "See stock" or "Move stock"
-- alone is enough (they don't need "See products" for the names).
create function public.stock_sizes(p_location uuid default null)
returns table (
  variant_id uuid, variant_code text, size text, unit text, pack_size integer, low_stock_at integer, price_paisa bigint,
  product_id uuid, product_code text, product_name text, photo_path text, category_id uuid, category_name text,
  on_hand bigint, dated_batches boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select v.id, v.code, v.size, v.unit, v.pack_size, v.low_stock_at, v.price_paisa,
         p.id, p.code, p.name, p.photo_path, c.id, c.name,
         coalesce((select sum(m.qty) from public.stock_movements m
                   where m.variant_id = v.id and m.location_id = coalesce(p_location, public.default_location())), 0)::bigint,
         exists (select 1 from public.product_batches b where b.variant_id = v.id and b.deleted_at is null and b.expires_on is not null)
  from public.product_variants v
  join public.products p on p.id = v.product_id and p.deleted_at is null
  join public.categories c on c.id = p.category_id
  where v.deleted_at is null
    and (public.has_permission('stock.view') or public.has_permission('stock.move'))
  order by p.name, v.sort;
$$;

revoke execute on function public.stock_sizes(uuid) from public, anon;
grant execute on function public.stock_sizes(uuid) to authenticated;

-- Piles at one place: every live batch of a live size (with 0 if empty, so
-- stock in can pick it), and the "no batch" pile where it isn't empty.
create function public.stock_piles(p_location uuid default null)
returns table (variant_id uuid, batch_id uuid, batch_no text, batch_code text, expires_on date, qty bigint)
language sql
stable
security definer
set search_path = ''
as $$
  with here as (
    select m.variant_id, m.batch_id, sum(m.qty)::bigint as qty
    from public.stock_movements m
    where m.location_id = coalesce(p_location, public.default_location())
    group by m.variant_id, m.batch_id
  )
  select b.variant_id, b.id, b.batch_no, b.code, b.expires_on, coalesce(h.qty, 0)
  from public.product_batches b
  join public.product_variants v on v.id = b.variant_id and v.deleted_at is null
  join public.products p on p.id = v.product_id and p.deleted_at is null
  left join here h on h.variant_id = b.variant_id and h.batch_id = b.id
  where b.deleted_at is null
    and (public.has_permission('stock.view') or public.has_permission('stock.move'))
  union all
  select h.variant_id, null, null, null, null, h.qty
  from here h
  join public.product_variants v on v.id = h.variant_id and v.deleted_at is null
  join public.products p on p.id = v.product_id and p.deleted_at is null
  where h.batch_id is null and h.qty <> 0
    and (public.has_permission('stock.view') or public.has_permission('stock.move'));
$$;

revoke execute on function public.stock_piles(uuid) from public, anon;
grant execute on function public.stock_piles(uuid) to authenticated;

-- Recent lines, newest first, with names (and who added them).
create function public.stock_movement_list(p_limit integer default 50)
returns table (
  id uuid, created_at timestamptz, kind text, reason text, note text, qty integer,
  location_id uuid, location_name text, variant_id uuid, variant_code text, size text, unit text,
  product_id uuid, product_code text, product_name text, batch_no text, created_by_name text
)
language sql
stable
security definer
set search_path = ''
as $$
  select m.id, m.created_at, m.kind, m.reason, m.note, m.qty,
         l.id, l.name, v.id, v.code, v.size, v.unit,
         p.id, p.code, p.name, b.batch_no, pr.full_name
  from public.stock_movements m
  join public.locations l on l.id = m.location_id
  join public.product_variants v on v.id = m.variant_id
  join public.products p on p.id = v.product_id
  left join public.product_batches b on b.id = m.batch_id
  left join public.profiles pr on pr.id = m.created_by
  where public.has_permission('stock.view') or public.has_permission('stock.move')
  order by m.created_at desc, m.id
  limit least(greatest(coalesce(p_limit, 50), 1), 500);
$$;

revoke execute on function public.stock_movement_list(integer) from public, anon;
grant execute on function public.stock_movement_list(integer) to authenticated;


-- Delete rules: nothing that still has stock (anywhere) can be deleted.
create function public.stock_delete_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.deleted_at is null or old.deleted_at is not null then
    return new;
  end if;
  if tg_table_name = 'product_variants' then
    -- Lock as stock lines do, so stock can't arrive while the size is deleted.
    perform 1 from public.product_variants v where v.id = new.id for no key update;
    if exists (select 1 from public.stock_movements m where m.variant_id = new.id
               group by m.location_id, m.batch_id having sum(m.qty) <> 0) then
      raise exception 'size_has_stock';
    end if;
  elsif tg_table_name = 'products' then
    perform 1 from public.product_variants v where v.product_id = new.id and v.deleted_at is null for no key update;
    if exists (select 1 from public.stock_movements m
               join public.product_variants v on v.id = m.variant_id
               where v.product_id = new.id and v.deleted_at is null
               group by m.location_id, m.variant_id, m.batch_id having sum(m.qty) <> 0) then
      raise exception 'product_has_stock';
    end if;
  elsif tg_table_name = 'product_batches' then
    perform 1 from public.product_variants v where v.id = new.variant_id for no key update;
    if exists (select 1 from public.stock_movements m where m.batch_id = new.id
               group by m.location_id having sum(m.qty) <> 0) then
      raise exception 'batch_has_stock';
    end if;
  end if;
  return new;
end;
$$;

revoke execute on function public.stock_delete_check() from public, anon, authenticated;

create trigger product_variants_stock_check before update of deleted_at on public.product_variants
for each row execute function public.stock_delete_check();
create trigger products_stock_check before update of deleted_at on public.products
for each row execute function public.stock_delete_check();
create trigger product_batches_stock_check before update of deleted_at on public.product_batches
for each row execute function public.stock_delete_check();


-- save_product() (T12) also saves "Low stock at". Same as before, plus: a size
-- with "low_stock_at" gets it; without the key, a new size gets the default
-- (10) and a saved one keeps its own. Removing a size that has stock is
-- refused by the trigger above ("size_has_stock").
create or replace function public.save_product(p jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_prices boolean := public.may_set_prices();
  v_costs boolean := public.is_super_admin();
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_code text;
  v_variant jsonb;
  v_kept uuid[] := '{}';
  v_vid uuid;
  v_cost bigint;
  v_sort integer := 0;
begin
  if jsonb_typeof(p -> 'variants') <> 'array' or jsonb_array_length(p -> 'variants') = 0 then
    raise exception 'no_sizes';
  end if;
  if jsonb_array_length(p -> 'variants') > 30 then
    raise exception 'bad_size';
  end if;

  if v_id is null then
    insert into public.products (name, category_id, sub_category_id, brand_id, description, commission_pct, expiry_warn_days)
    values (p ->> 'name', (p ->> 'category_id')::uuid, nullif(p ->> 'sub_category_id', '')::uuid,
            nullif(p ->> 'brand_id', '')::uuid, nullif(btrim(p ->> 'description'), ''),
            case when v_prices then (p ->> 'commission_pct')::numeric end,
            coalesce((p ->> 'expiry_warn_days')::integer, 30))
    returning id, code into v_id, v_code;
  else
    update public.products set
      name = p ->> 'name',
      category_id = (p ->> 'category_id')::uuid,
      sub_category_id = nullif(p ->> 'sub_category_id', '')::uuid,
      brand_id = nullif(p ->> 'brand_id', '')::uuid,
      description = nullif(btrim(p ->> 'description'), ''),
      commission_pct = case when v_prices then (p ->> 'commission_pct')::numeric else commission_pct end,
      expiry_warn_days = case when p ? 'expiry_warn_days' then (p ->> 'expiry_warn_days')::integer else expiry_warn_days end
    where id = v_id and deleted_at is null
    returning code into v_code;
    if not found then
      raise exception 'not_found';
    end if;

    -- Sizes that were taken off the form go first, so their names are free.
    select coalesce(array_agg((v ->> 'id')::uuid), '{}') into v_kept
    from jsonb_array_elements(p -> 'variants') v
    where nullif(v ->> 'id', '') is not null;

    update public.product_variants set deleted_at = now()
    where product_id = v_id and deleted_at is null and id <> all (v_kept);
  end if;

  for v_variant in select * from jsonb_array_elements(p -> 'variants') loop
    v_vid := nullif(v_variant ->> 'id', '')::uuid;
    if v_vid is null then
      insert into public.product_variants (product_id, size, unit, pack_size, mrp_paisa, price_paisa, qty_prices, barcode, sort, low_stock_at)
      values (v_id, v_variant ->> 'size', coalesce(v_variant ->> 'unit', 'piece'),
              coalesce((v_variant ->> 'pack_size')::integer, 1),
              case when v_prices then (v_variant ->> 'mrp_paisa')::bigint end,
              case when v_prices then (v_variant ->> 'price_paisa')::bigint end,
              case when v_prices then coalesce(v_variant -> 'qty_prices', '[]') else '[]' end,
              v_variant ->> 'barcode', v_sort,
              coalesce((v_variant ->> 'low_stock_at')::integer, 10))
      returning id into v_vid;
    else
      update public.product_variants set
        size = v_variant ->> 'size',
        unit = coalesce(v_variant ->> 'unit', 'piece'),
        pack_size = coalesce((v_variant ->> 'pack_size')::integer, 1),
        mrp_paisa = case when v_prices then (v_variant ->> 'mrp_paisa')::bigint else mrp_paisa end,
        price_paisa = case when v_prices then (v_variant ->> 'price_paisa')::bigint else price_paisa end,
        qty_prices = case when v_prices then coalesce(v_variant -> 'qty_prices', '[]') else qty_prices end,
        barcode = v_variant ->> 'barcode',
        sort = v_sort,
        low_stock_at = case when v_variant ? 'low_stock_at' then (v_variant ->> 'low_stock_at')::integer else low_stock_at end
      where id = v_vid and product_id = v_id and deleted_at is null;
      if not found then
        raise exception 'not_found';
      end if;
    end if;

    -- Prem Sir's cost for this size (T11).
    if v_costs and v_variant ? 'cost_paisa' then
      v_cost := (v_variant ->> 'cost_paisa')::bigint;
      if v_cost is null then
        update public.product_costs set cost_paisa = null
        where variant_id = v_vid and cost_paisa is not null;
      else
        insert into public.product_costs (variant_id, cost_paisa)
        values (v_vid, v_cost)
        on conflict (variant_id) do update set cost_paisa = excluded.cost_paisa
        where public.product_costs.cost_paisa is distinct from excluded.cost_paisa;
      end if;
    end if;

    v_sort := v_sort + 1;
  end loop;

  return jsonb_build_object('id', v_id, 'code', v_code);
end;
$$;
