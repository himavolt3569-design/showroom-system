-- T32: shop prices and credit (Phase 2, step A). Design:
-- docs/superpowers/specs/2026-12-14-selling-to-shops-design.md
--
--   * What a shop pays, first match wins: the rupee price typed on the size,
--     MRP minus the shop's own percentage, MRP minus the normal one (25%).
--   * Credit is off for every shop until it is switched on with a limit and days.
--   * Percentages and rupee prices need "Change prices"; credit needs the new
--     "Manage shop credit". Only the functions below write them.
--   * "Sell to shops" is new too, and "Collect cash" is in use from here. Agents
--     lose it until step B.
--   * People who work with shops' money can read external shops, not their papers.

alter table public.company_settings
  add column shop_pct numeric(5, 2) not null default 25 check (shop_pct >= 0 and shop_pct < 100);
comment on column public.company_settings.shop_pct is 'What external shops pay: MRP minus this % (T32), unless the shop or the size has its own.';

alter table public.shops
  add column price_pct          numeric(5, 2) check (price_pct >= 0 and price_pct < 100),
  add column credit_on          boolean not null default false,
  add column credit_limit_paisa bigint check (credit_limit_paisa between 1 and 100000000000),
  add column credit_days        integer check (credit_days between 1 and 365),
  add constraint shops_credit_check check (not credit_on or (credit_limit_paisa is not null and credit_days is not null)),
  add constraint shops_money_external_check check (
    kind = 'external' or (price_pct is null and not credit_on and credit_limit_paisa is null and credit_days is null));
comment on column public.shops.price_pct is 'This shop''s own % off MRP (T32). Null = the normal one.';
comment on column public.shops.credit_limit_paisa is 'The most it may owe (T32). Kept, like credit_days, while credit is off.';

alter table public.product_variants
  add column shop_price_paisa bigint check (shop_price_paisa > 0 and shop_price_paisa <= 100000000000),
  add constraint product_variants_shop_price_check check (mrp_paisa is null or shop_price_paisa is null or shop_price_paisa <= mrp_paisa);
comment on column public.product_variants.shop_price_paisa is 'Rupee price for every external shop (T32). Null = MRP minus a percentage.';
grant insert (shop_price_paisa), update (shop_price_paisa) on public.product_variants to authenticated;


-- What a shop pays for one piece. Null = no shop price (no MRP and none typed).
-- The app has the same rule: shopPrice() in src/lib/shop-bill-rules.ts.
create function public.shop_price(p_mrp bigint, p_typed bigint, p_shop_pct numeric, p_normal_pct numeric)
returns bigint
language sql
immutable
set search_path = ''
as $$
  select coalesce(p_typed, round(p_mrp * (100 - coalesce(p_shop_pct, p_normal_pct)) / 100)::bigint);
$$;

revoke execute on function public.shop_price(bigint, bigint, numeric, numeric) from public, anon;
grant execute on function public.shop_price(bigint, bigint, numeric, numeric) to authenticated, service_role;


-- ------------------------------------------------------------ Permissions

insert into public.permissions (key, group_key, sort, phase) values
  ('shops.sell',   'sales', 194, 1),
  ('shops.credit', 'sales', 196, 1);
insert into public.feature_switches (permission_key) values ('shops.sell'), ('shops.credit');
insert into public.role_permissions (role_id, permission_key, allowed)
select r.id, k.key, k.key = 'shops.sell' and r.name = 'Manager'
from public.roles r
cross join (values ('shops.sell'), ('shops.credit')) as k (key);

update public.permissions set phase = 1 where key = 'cash.collect';
update public.role_permissions rp set allowed = false
from public.roles r
where r.id = rp.role_id and r.name = 'Agent' and rp.permission_key = 'cash.collect';


-- ------------------------------------------------------------ Reading

-- Anyone who bills shops, takes or cancels their money, or sees every sale.
create function public.may_see_shop_money()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.has_permission('shops.sell') or public.has_permission('cash.collect') or public.has_permission('shops.credit')
    or public.has_permission('sales.cancel') or public.has_permission('sales.view_all');
$$;

revoke execute on function public.may_see_shop_money() from public, anon;
grant execute on function public.may_see_shop_money() to authenticated, service_role;

create policy "Shops' money: read external shops"
on public.shops for select to authenticated
using (kind = 'external' and (select public.may_see_shop_money()));


-- ------------------------------------------------------------ Setting percentages and credit

create function public.set_normal_shop_pct(p_pct numeric)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.has_permission('prices.edit') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_pct is null or p_pct < 0 or p_pct >= 100 or p_pct <> round(p_pct, 2) then
    raise exception 'bad_pct';
  end if;
  update public.company_settings set shop_pct = p_pct where id;
end;
$$;

-- null = back to the normal percentage.
create function public.set_shop_pct(p_shop uuid, p_pct numeric)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind text;
begin
  if not public.has_permission('prices.edit') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  select s.kind into v_kind from public.shops s where s.id = p_shop;
  if not found then
    raise exception 'shop_gone';
  end if;
  if v_kind <> 'external' then
    raise exception 'not_external';
  end if;
  if p_pct < 0 or p_pct >= 100 or p_pct <> round(p_pct, 2) then
    raise exception 'bad_pct';
  end if;
  update public.shops set price_pct = p_pct where id = p_shop;
end;
$$;

-- Switching off keeps the limit and days for next time.
create function public.set_shop_credit(p_shop uuid, p_on boolean, p_limit_paisa bigint, p_days integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind text;
begin
  if not public.has_permission('shops.credit') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  select s.kind into v_kind from public.shops s where s.id = p_shop;
  if not found then
    raise exception 'shop_gone';
  end if;
  if v_kind <> 'external' then
    raise exception 'not_external';
  end if;
  if p_on is null or (p_on and (p_limit_paisa is null or p_limit_paisa not between 1 and 100000000000
                                or p_days is null or p_days not between 1 and 365)) then
    raise exception 'bad_credit';
  end if;
  if p_on then
    update public.shops set credit_on = true, credit_limit_paisa = p_limit_paisa, credit_days = p_days where id = p_shop;
  else
    update public.shops set credit_on = false where id = p_shop;
  end if;
end;
$$;

revoke execute on function public.set_normal_shop_pct(numeric) from public, anon;
revoke execute on function public.set_shop_pct(uuid, numeric) from public, anon;
revoke execute on function public.set_shop_credit(uuid, boolean, bigint, integer) from public, anon;
grant execute on function public.set_normal_shop_pct(numeric) to authenticated, service_role;
grant execute on function public.set_shop_pct(uuid, numeric) to authenticated, service_role;
grant execute on function public.set_shop_credit(uuid, boolean, bigint, integer) to authenticated, service_role;


-- ------------------------------------------------------------ The rupee price on a size

-- variant_check() (T9), the same, plus: the shop price needs "Change prices" too.
create or replace function public.variant_check()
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

  if (tg_op = 'INSERT' and (new.mrp_paisa is not null or new.price_paisa is not null or new.qty_prices <> '[]'
                               or new.shop_price_paisa is not null))
     or (tg_op = 'UPDATE' and (new.mrp_paisa is distinct from old.mrp_paisa or new.price_paisa is distinct from old.price_paisa
                               or new.qty_prices is distinct from old.qty_prices or new.shop_price_paisa is distinct from old.shop_price_paisa)) then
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


-- save_product() (T13), the same, plus "shop_price_paisa": only with "Change
-- prices", and a form that doesn't send it keeps the saved one.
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
      insert into public.product_variants (product_id, size, unit, pack_size, mrp_paisa, price_paisa, qty_prices, barcode, sort, low_stock_at, shop_price_paisa)
      values (v_id, v_variant ->> 'size', coalesce(v_variant ->> 'unit', 'piece'),
              coalesce((v_variant ->> 'pack_size')::integer, 1),
              case when v_prices then (v_variant ->> 'mrp_paisa')::bigint end,
              case when v_prices then (v_variant ->> 'price_paisa')::bigint end,
              case when v_prices then coalesce(v_variant -> 'qty_prices', '[]') else '[]' end,
              v_variant ->> 'barcode', v_sort,
              coalesce((v_variant ->> 'low_stock_at')::integer, 10),
              case when v_prices then (v_variant ->> 'shop_price_paisa')::bigint end)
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
        low_stock_at = case when v_variant ? 'low_stock_at' then (v_variant ->> 'low_stock_at')::integer else low_stock_at end,
        shop_price_paisa = case when v_prices and v_variant ? 'shop_price_paisa' then (v_variant ->> 'shop_price_paisa')::bigint else shop_price_paisa end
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
