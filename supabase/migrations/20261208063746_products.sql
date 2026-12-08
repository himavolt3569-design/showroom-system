-- T9: products and their sizes (spec section 1 Q11, Q12, Q14; client 2026-12-08).
--
--   * A product (Harpic Toilet Cleaner) has one or more sizes (500ml, 1L), each
--     with its own unit, pack size, MRP, selling price, quantity prices and the
--     barcode the maker printed on it. Cost price is T11, in its own table.
--   * Codes are made by the database: products P0001, P0002…; sizes P0001-1,
--     P0001-2… (our own code, for our barcode labels in T16).
--   * Money is whole paisa (Rs 150 = 15000).
--   * Price by quantity (client question 11, default answer): optional set
--     prices per size, e.g. [{"qty": 2, "price": 28000}, {"qty": 3, "price": 40000}].
--     The counter picks the cheapest mix (bestPrice in src/lib/product-rules.ts).
--     A set never costs more than MRP × qty.
--   * Prices (MRP, selling price, quantity prices, commission %) need "Change
--     prices" (prices.edit). Without it, a person with "Add and edit products"
--     can add products and sizes; the prices stay empty until someone sets them.
--   * T7 rules: nothing is really deleted, every change is logged, deleted rows
--     show in Deleted items. T8's delete rules grow: a category, sub-category
--     or brand with live products can't be deleted.

create sequence public.product_code_seq;

create table public.products (
  id              uuid primary key default gen_random_uuid(),
  code            text not null unique default ('P' || lpad(nextval('public.product_code_seq')::text, 4, '0')),
  name            text not null check (char_length(name) between 1 and 100),
  category_id     uuid not null references public.categories (id),
  sub_category_id uuid references public.sub_categories (id),
  brand_id        uuid references public.brands (id),
  description     text check (char_length(description) <= 1000),
  -- Default agent commission, % of MRP (spec section 3). Null = not set.
  commission_pct  numeric(5, 2) check (commission_pct between 0 and 100),
  created_at      timestamptz not null default now(),
  created_by      uuid references public.profiles (id) default auth.uid(),
  updated_at      timestamptz not null default now(),
  deleted_at      timestamptz,
  deleted_by      uuid references public.profiles (id)
);

comment on table public.products is 'Products (T9). Sizes and prices are in product_variants.';

create index products_category_idx on public.products (category_id) where deleted_at is null;
create index products_sub_category_idx on public.products (sub_category_id) where deleted_at is null;
create index products_brand_idx on public.products (brand_id) where deleted_at is null;

create table public.product_variants (
  id          uuid primary key default gen_random_uuid(),
  product_id  uuid not null references public.products (id),
  ordinal     integer not null,
  code        text not null unique,
  -- "500ml", "1L", "Family pack". Null = the product comes in one size.
  size        text check (char_length(size) between 1 and 40),
  -- How it is sold. pack_size = pieces inside one unit (a carton of 24).
  unit        text not null default 'piece'
              check (unit in ('piece', 'bottle', 'packet', 'box', 'carton', 'dozen', 'kg', 'g', 'litre', 'ml', 'metre')),
  pack_size   integer not null default 1 check (pack_size between 1 and 10000),
  mrp_paisa   bigint check (mrp_paisa > 0 and mrp_paisa <= 100000000000),
  price_paisa bigint check (price_paisa > 0),
  qty_prices  jsonb not null default '[]',
  -- The barcode already printed on the item by its maker (client question 10).
  barcode     text check (barcode ~ '^[0-9A-Za-z-]{4,40}$'),
  sort        integer not null default 0,
  created_at  timestamptz not null default now(),
  created_by  uuid references public.profiles (id) default auth.uid(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz,
  deleted_by  uuid references public.profiles (id),
  unique (product_id, ordinal),
  -- A selling price needs an MRP, and is never above it (Q50).
  check (price_paisa is null or (mrp_paisa is not null and price_paisa <= mrp_paisa))
);

comment on table public.product_variants is 'Sizes of a product, each with its own unit, prices and barcode (T9).';
comment on column public.product_variants.qty_prices is 'Set prices: [{"qty": 2, "price": 28000}], qty 2–1000, price in paisa, at most MRP × qty.';

create unique index product_variants_size_key on public.product_variants (product_id, lower(coalesce(size, '')))
  where deleted_at is null;
create unique index product_variants_barcode_key on public.product_variants (barcode)
  where deleted_at is null and barcode is not null;


-- Tidy names, keep updated_at, stamp deletes, log every change.
create trigger products_tidy before insert or update of name on public.products
for each row execute function public.tidy_name();

create function public.tidy_size()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.size := nullif(regexp_replace(btrim(coalesce(new.size, '')), '\s+', ' ', 'g'), '');
  new.barcode := nullif(btrim(coalesce(new.barcode, '')), '');
  if new.unit = 'dozen' then
    new.pack_size := 12;
  end if;
  return new;
end;
$$;

revoke execute on function public.tidy_size() from public, anon, authenticated;

create trigger product_variants_tidy before insert or update on public.product_variants
for each row execute function public.tidy_size();

create trigger products_touch before update on public.products
for each row execute function public.touch_updated_at();
create trigger product_variants_touch before update on public.product_variants
for each row execute function public.touch_updated_at();

create trigger products_stamp_deleted before update of deleted_at on public.products
for each row execute function public.stamp_deleted();
create trigger product_variants_stamp_deleted before update of deleted_at on public.product_variants
for each row execute function public.stamp_deleted();

create trigger products_audit after insert or update or delete on public.products
for each row execute function public.audit_row('all', 'id');
create trigger product_variants_audit after insert or update or delete on public.product_variants
for each row execute function public.audit_row('all', 'id');


-- Prices need "Change prices", whoever sends them (the secret key may too).
create function public.may_set_prices()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(auth.jwt() ->> 'role', '') = 'service_role' or public.has_permission('prices.edit');
$$;

revoke execute on function public.may_set_prices() from public, anon;
grant execute on function public.may_set_prices() to authenticated, service_role;


-- A live product needs a live category, and its sub-category and brand must be
-- live too; the sub-category must belong to its category. Commission % is a
-- price.
create function public.product_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.deleted_at is null then
    if exists (select 1 from public.categories c where c.id = new.category_id and c.deleted_at is not null) then
      raise exception 'category_deleted';
    end if;
    if new.sub_category_id is not null and not exists (
      select 1 from public.sub_categories s
      where s.id = new.sub_category_id and s.category_id = new.category_id and s.deleted_at is null
    ) then
      raise exception 'sub_category_mismatch';
    end if;
    if exists (select 1 from public.brands b where b.id = new.brand_id and b.deleted_at is not null) then
      raise exception 'brand_deleted';
    end if;
  end if;
  if new.commission_pct is distinct from (case when tg_op = 'UPDATE' then old.commission_pct end)
     and not public.may_set_prices() then
    raise exception 'prices_not_allowed';
  end if;
  return new;
end;
$$;

revoke execute on function public.product_check() from public, anon, authenticated;

create trigger products_check before insert or update on public.products
for each row execute function public.product_check();


-- A size: gets its code, belongs to a live product, and its quantity prices
-- make sense. Only people allowed to change prices may set them.
create function public.variant_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_product public.products;
  v_item jsonb;
  v_qty integer;
  v_price bigint;
begin
  if tg_op = 'INSERT' then
    -- Lock the product, so two sizes added at once get different numbers.
    select * into v_product from public.products p where p.id = new.product_id for update;
    new.ordinal := coalesce((select max(v.ordinal) from public.product_variants v where v.product_id = new.product_id), 0) + 1;
    new.code := v_product.code || '-' || new.ordinal;
  elsif new.product_id <> old.product_id then
    raise exception 'bad_size';
  else
    select * into v_product from public.products p where p.id = new.product_id;
  end if;

  if new.deleted_at is null and v_product.deleted_at is not null then
    raise exception 'product_deleted';
  end if;

  if (tg_op = 'INSERT' and (new.mrp_paisa is not null or new.price_paisa is not null or new.qty_prices <> '[]'))
     or (tg_op = 'UPDATE' and (new.mrp_paisa is distinct from old.mrp_paisa or new.price_paisa is distinct from old.price_paisa
                               or new.qty_prices is distinct from old.qty_prices)) then
    if not public.may_set_prices() then
      raise exception 'prices_not_allowed';
    end if;
  end if;

  if jsonb_typeof(new.qty_prices) <> 'array' or jsonb_array_length(new.qty_prices) > 10 then
    raise exception 'bad_qty_prices';
  end if;
  if jsonb_array_length(new.qty_prices) > 0 and new.price_paisa is null then
    raise exception 'bad_qty_prices';
  end if;
  for v_item in select * from jsonb_array_elements(new.qty_prices) loop
    if jsonb_typeof(v_item -> 'qty') <> 'number' or jsonb_typeof(v_item -> 'price') <> 'number'
       or (v_item ->> 'qty') !~ '^\d+$' or (v_item ->> 'price') !~ '^\d+$' then
      raise exception 'bad_qty_prices';
    end if;
    v_qty := (v_item ->> 'qty')::integer;
    v_price := (v_item ->> 'price')::bigint;
    if v_qty < 2 or v_qty > 1000 or v_price <= 0 or v_price > v_qty * new.mrp_paisa then
      raise exception 'bad_qty_prices';
    end if;
  end loop;
  if (select count(distinct e ->> 'qty') from jsonb_array_elements(new.qty_prices) e) <> jsonb_array_length(new.qty_prices) then
    raise exception 'bad_qty_prices';
  end if;

  return new;
end;
$$;

revoke execute on function public.variant_check() from public, anon, authenticated;

-- Runs after tidy_size (triggers run in name order: _check < _tidy, so name it _zcheck).
create trigger product_variants_zcheck before insert or update on public.product_variants
for each row execute function public.variant_check();


-- T8's delete rules grow: nothing with live products can be deleted.
create or replace function public.category_delete_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.deleted_at is not null and old.deleted_at is null
     and (exists (select 1 from public.sub_categories s where s.category_id = new.id and s.deleted_at is null)
          or exists (select 1 from public.products p where p.category_id = new.id and p.deleted_at is null)) then
    raise exception 'category_in_use' using hint = 'Delete or move its sub-categories and products first';
  end if;
  return new;
end;
$$;

create function public.sub_category_delete_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.deleted_at is not null and old.deleted_at is null
     and exists (select 1 from public.products p where p.sub_category_id = new.id and p.deleted_at is null) then
    raise exception 'sub_category_in_use' using hint = 'Move or delete its products first';
  end if;
  return new;
end;
$$;

create function public.brand_delete_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.deleted_at is not null and old.deleted_at is null
     and exists (select 1 from public.products p where p.brand_id = new.id and p.deleted_at is null) then
    raise exception 'brand_in_use' using hint = 'Move or delete its products first';
  end if;
  return new;
end;
$$;

revoke execute on function public.sub_category_delete_check() from public, anon, authenticated;
revoke execute on function public.brand_delete_check() from public, anon, authenticated;

create trigger sub_categories_delete_check before update of deleted_at on public.sub_categories
for each row execute function public.sub_category_delete_check();
create trigger brands_delete_check before update of deleted_at on public.brands
for each row execute function public.brand_delete_check();


-- Saves a product and all its sizes in one go, as the caller (RLS and the
-- change log see them). p:
--   {"id"?, "name", "category_id", "sub_category_id"?, "brand_id"?, "description"?,
--    "commission_pct"?, "variants": [{"id"?, "size"?, "unit", "pack_size",
--    "mrp_paisa"?, "price_paisa"?, "qty_prices", "barcode"?}]}
-- Sizes left out of "variants" are deleted (to Deleted items). Without "Change
-- prices", prices and commission are left as they are (empty for new ones).
-- Returns {"id", "code"}.
create function public.save_product(p jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_prices boolean := public.may_set_prices();
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_code text;
  v_variant jsonb;
  v_kept uuid[] := '{}';
  v_vid uuid;
  v_sort integer := 0;
begin
  if jsonb_typeof(p -> 'variants') <> 'array' or jsonb_array_length(p -> 'variants') = 0 then
    raise exception 'no_sizes';
  end if;
  if jsonb_array_length(p -> 'variants') > 30 then
    raise exception 'bad_size';
  end if;

  if v_id is null then
    insert into public.products (name, category_id, sub_category_id, brand_id, description, commission_pct)
    values (p ->> 'name', (p ->> 'category_id')::uuid, nullif(p ->> 'sub_category_id', '')::uuid,
            nullif(p ->> 'brand_id', '')::uuid, nullif(btrim(p ->> 'description'), ''),
            case when v_prices then (p ->> 'commission_pct')::numeric end)
    returning id, code into v_id, v_code;
  else
    update public.products set
      name = p ->> 'name',
      category_id = (p ->> 'category_id')::uuid,
      sub_category_id = nullif(p ->> 'sub_category_id', '')::uuid,
      brand_id = nullif(p ->> 'brand_id', '')::uuid,
      description = nullif(btrim(p ->> 'description'), ''),
      commission_pct = case when v_prices then (p ->> 'commission_pct')::numeric else commission_pct end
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
              v_variant ->> 'barcode', v_sort);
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
    v_sort := v_sort + 1;
  end loop;

  return jsonb_build_object('id', v_id, 'code', v_code);
end;
$$;

revoke execute on function public.save_product(jsonb) from public, anon;
grant execute on function public.save_product(jsonb) to authenticated;


-- Who may read and change what (as for categories).
alter table public.products enable row level security;
alter table public.product_variants enable row level security;

revoke all on public.products, public.product_variants from anon, authenticated;
grant select on public.products, public.product_variants to authenticated;
grant usage on sequence public.product_code_seq to authenticated;
grant insert (name, category_id, sub_category_id, brand_id, description, commission_pct),
      update (name, category_id, sub_category_id, brand_id, description, commission_pct, deleted_at)
  on public.products to authenticated;
grant insert (product_id, size, unit, pack_size, mrp_paisa, price_paisa, qty_prices, barcode, sort),
      update (size, unit, pack_size, mrp_paisa, price_paisa, qty_prices, barcode, sort, deleted_at)
  on public.product_variants to authenticated;

create policy "See products: read products"
on public.products for select to authenticated
using ((select public.has_permission('products.view')) or (select public.has_permission('products.edit')));
create policy "Edit products: add products"
on public.products for insert to authenticated
with check ((select public.has_permission('products.edit')));
create policy "Edit products: change products"
on public.products for update to authenticated
using ((select public.has_permission('products.edit'))) with check ((select public.has_permission('products.edit')));

create policy "See products: read sizes"
on public.product_variants for select to authenticated
using ((select public.has_permission('products.view')) or (select public.has_permission('products.edit')));
create policy "Edit products: add sizes"
on public.product_variants for insert to authenticated
with check ((select public.has_permission('products.edit')));
create policy "Edit products: change sizes"
on public.product_variants for update to authenticated
using ((select public.has_permission('products.edit'))) with check ((select public.has_permission('products.edit')));


-- Deleted items: products and sizes join the list.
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
where v.deleted_at is not null;
