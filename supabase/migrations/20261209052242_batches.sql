-- T12: batches with expiry and warranty, and expiry warnings (spec Q14, Q15;
-- "Variant → Batch (expiry, own barcode)"; "Expiry warnings go to Super Admin
-- and the shop").
--
--   * A batch belongs to one size: the maker's batch/lot number (unique per size
--     among live batches), an optional expiry date, an optional warranty in
--     months, and our own code made by the database: P0001-1-B1, P0001-1-B2…
--     (for our barcode labels in T16; scanning it shows the expiry, T17).
--   * A batch is usable up to and including its expiry date. "Expiring soon"
--     uses the product's warning days (products.expiry_warn_days, default 30).
--     The rules are in src/lib/expiry.ts; today is always Nepal's date.
--   * No stock yet: quantities come with the stock ledger (T13).
--   * Read with "See products", "Add and edit products", "See expiry alerts" or
--     "See stock"; add, change and delete with "Add and edit products" or "Move
--     stock" (the storekeeper receives goods with a batch number).
--   * T7 rules: nothing is really deleted, every change is logged, deleted
--     batches show in Deleted items.

-- How many days before expiry a product's batches show as "Expiring soon".
alter table public.products
  add column expiry_warn_days integer not null default 30 check (expiry_warn_days between 1 and 365);

comment on column public.products.expiry_warn_days is 'Batches show as "Expiring soon" this many days before they expire (T12).';


create table public.product_batches (
  id              uuid primary key default gen_random_uuid(),
  variant_id      uuid not null references public.product_variants (id),
  ordinal         integer not null,
  code            text not null unique,
  batch_no        text not null check (char_length(batch_no) between 1 and 40),
  expires_on      date check (expires_on between date '1900-01-01' and date '2200-12-31'),
  warranty_months integer check (warranty_months between 1 and 240),
  created_at      timestamptz not null default now(),
  created_by      uuid references public.profiles (id) default auth.uid(),
  updated_at      timestamptz not null default now(),
  deleted_at      timestamptz,
  deleted_by      uuid references public.profiles (id),
  unique (variant_id, ordinal)
);

comment on table public.product_batches is 'Batches of a size: batch number, expiry, warranty and our own code (T12).';

create unique index product_batches_no_key on public.product_batches (variant_id, lower(batch_no))
  where deleted_at is null;
create index product_batches_expiry_idx on public.product_batches (expires_on)
  where deleted_at is null and expires_on is not null;


-- A batch: tidy number, gets its code, belongs to a live size of a live product.
create function public.batch_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_variant public.product_variants;
  v_product_deleted timestamptz;
begin
  new.batch_no := regexp_replace(btrim(coalesce(new.batch_no, '')), '\s+', ' ', 'g');

  if tg_op = 'INSERT' then
    -- Lock the size, so two batches added at once get different numbers.
    select * into v_variant from public.product_variants v where v.id = new.variant_id for update;
    new.ordinal := coalesce((select max(b.ordinal) from public.product_batches b where b.variant_id = new.variant_id), 0) + 1;
    new.code := v_variant.code || '-B' || new.ordinal;
  elsif new.variant_id <> old.variant_id or new.code <> old.code or new.ordinal <> old.ordinal then
    raise exception 'bad_batch';
  else
    select * into v_variant from public.product_variants v where v.id = new.variant_id;
  end if;

  if new.deleted_at is null then
    select p.deleted_at into v_product_deleted from public.products p where p.id = v_variant.product_id;
    if v_variant.deleted_at is not null or v_product_deleted is not null then
      raise exception 'size_deleted';
    end if;
  end if;
  return new;
end;
$$;

revoke execute on function public.batch_check() from public, anon, authenticated;

create trigger product_batches_check before insert or update on public.product_batches
for each row execute function public.batch_check();
create trigger product_batches_touch before update on public.product_batches
for each row execute function public.touch_updated_at();
create trigger product_batches_stamp_deleted before update of deleted_at on public.product_batches
for each row execute function public.stamp_deleted();
create trigger product_batches_audit after insert or update or delete on public.product_batches
for each row execute function public.audit_row('all', 'id');


-- Who may read and change batches. Nothing is really deleted: no delete grant.
alter table public.product_batches enable row level security;

revoke all on public.product_batches from anon, authenticated;
grant select on public.product_batches to authenticated;
grant insert (variant_id, batch_no, expires_on, warranty_months),
      update (batch_no, expires_on, warranty_months, deleted_at)
  on public.product_batches to authenticated;

create policy "See products, expiry or stock: read batches"
on public.product_batches for select to authenticated
using ((select public.has_permission('products.view')) or (select public.has_permission('products.edit'))
       or (select public.has_permission('expiry.view')) or (select public.has_permission('stock.view')));
create policy "Edit products or move stock: add batches"
on public.product_batches for insert to authenticated
with check ((select public.has_permission('products.edit')) or (select public.has_permission('stock.move')));
create policy "Edit products or move stock: change batches"
on public.product_batches for update to authenticated
using ((select public.has_permission('products.edit')) or (select public.has_permission('stock.move')))
with check ((select public.has_permission('products.edit')) or (select public.has_permission('stock.move')));


-- The Expiry Alerts page: every live batch with an expiry date, with its size
-- and product. A function, so "See expiry alerts" alone is enough (it doesn't
-- need "See products" to read the product names). The page works out Expired /
-- Expiring soon / OK with src/lib/expiry.ts.
create function public.expiry_batches()
returns table (
  id uuid, code text, batch_no text, expires_on date, warranty_months integer,
  variant_id uuid, variant_code text, size text,
  product_id uuid, product_code text, product_name text, photo_path text, warn_days integer
)
language sql
stable
security definer
set search_path = ''
as $$
  select b.id, b.code, b.batch_no, b.expires_on, b.warranty_months,
         v.id, v.code, v.size,
         p.id, p.code, p.name, p.photo_path, p.expiry_warn_days
  from public.product_batches b
  join public.product_variants v on v.id = b.variant_id and v.deleted_at is null
  join public.products p on p.id = v.product_id and p.deleted_at is null
  where b.deleted_at is null and b.expires_on is not null
    and public.has_permission('expiry.view')
  order by b.expires_on, p.name, v.sort, b.ordinal;
$$;

revoke execute on function public.expiry_batches() from public, anon;
grant execute on function public.expiry_batches() to authenticated;


-- save_product() (T11) also saves the warning days. Same as before, plus: a
-- product with "expiry_warn_days" gets it; without the key, a new product gets
-- the default (30) and a saved one keeps its own.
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
      insert into public.product_variants (product_id, size, unit, pack_size, mrp_paisa, price_paisa, qty_prices, barcode, sort)
      values (v_id, v_variant ->> 'size', coalesce(v_variant ->> 'unit', 'piece'),
              coalesce((v_variant ->> 'pack_size')::integer, 1),
              case when v_prices then (v_variant ->> 'mrp_paisa')::bigint end,
              case when v_prices then (v_variant ->> 'price_paisa')::bigint end,
              case when v_prices then coalesce(v_variant -> 'qty_prices', '[]') else '[]' end,
              v_variant ->> 'barcode', v_sort)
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
        sort = v_sort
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

grant update (expiry_warn_days) on public.products to authenticated;
grant insert (expiry_warn_days) on public.products to authenticated;


-- Deleted items: batches join the list.
create or replace view public.deleted_items
with (security_invoker = true)
as
select 'roles'::text as table_name, r.id as row_id, r.name as label, r.deleted_at, r.deleted_by
from public.roles r
where r.deleted_at is not null
union all
select 'categories', c.id, c.name, c.deleted_at, c.deleted_by
from public.categories c
where c.deleted_at is not null
union all
select 'sub_categories', s.id, c.name || ' › ' || s.name, s.deleted_at, s.deleted_by
from public.sub_categories s
join public.categories c on c.id = s.category_id
where s.deleted_at is not null
union all
select 'brands', b.id, b.name, b.deleted_at, b.deleted_by
from public.brands b
where b.deleted_at is not null
union all
select 'products', p.id, p.code || ' · ' || p.name, p.deleted_at, p.deleted_by
from public.products p
where p.deleted_at is not null
union all
select 'product_variants', v.id, p.name || ' › ' || coalesce(v.size, v.code), v.deleted_at, v.deleted_by
from public.product_variants v
join public.products p on p.id = v.product_id
where v.deleted_at is not null
union all
select 'product_batches', b.id, p.name || ' › ' || coalesce(v.size, v.code) || ' · ' || b.batch_no, b.deleted_at, b.deleted_by
from public.product_batches b
join public.product_variants v on v.id = b.variant_id
join public.products p on p.id = v.product_id
where b.deleted_at is not null;
