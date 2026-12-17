-- T45: agents, their bags and their shops (Phase 2, step B). Design:
-- docs/superpowers/specs/2026-12-17-agents-design.md
--
--   * An agent = a person with a live bag: a place of kind 'bag' with his
--     agent_id. Never decided from the role's name. Super Admin switches it on
--     and off with set_agent(); the bag is switched off, never deleted.
--   * A shop has at most one agent (external shops only), set with
--     set_shop_agent(). An agent's new shop is his at once.
--   * One rule for what an agent sees: may_see_shop() (his own shops only) is
--     added to every read of shops, their papers, bills and payments, and
--     my_bag() narrows stock reads to his bag. For everyone else both are
--     true, so the office's rules are exactly what they were.
--   * His bill takes its goods from his bag and names him as the agent. He
--     never cancels, gives money back, allows over the limit, moves stock or
--     changes a shop's agent, %, credit or on/off: triggers refuse it, so every
--     way in is covered, whatever his switches say.
--   * Copied functions say where they were copied from; only the lines about
--     agents changed.


-- ------------------------------------------------------------ Bags and shop agents

alter table public.locations drop constraint locations_kind_check;
alter table public.locations
  add constraint locations_kind_check check (kind in ('warehouse', 'showroom', 'shop', 'bag')),
  -- The agent whose bag it is. One bag per person, switched back on when he is again.
  add column agent_id uuid references public.profiles (id),
  add constraint locations_bag_check check ((kind = 'bag') = (agent_id is not null) and (kind <> 'bag' or not selling_on));

create unique index locations_one_bag on public.locations (agent_id) where agent_id is not null;

comment on column public.locations.agent_id is 'For a bag (T45): the agent who carries it.';

alter table public.shops
  add column agent_id uuid references public.profiles (id),
  add constraint shops_agent_check check (kind = 'external' or agent_id is null);

create index shops_agent_idx on public.shops (agent_id) where agent_id is not null;

comment on column public.shops.agent_id is 'The shop''s agent now (T45). Old bills keep the agent who made them, in sales.agent_id.';


-- ------------------------------------------------------------ Who is an agent

-- A person's live bag, or null: not an agent.
create function public.bag_of(p_user uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select l.id from public.locations l where l.agent_id = p_user and l.kind = 'bag' and l.deleted_at is null;
$$;

revoke execute on function public.bag_of(uuid) from public, anon, authenticated;

create function public.my_bag()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select public.bag_of(auth.uid());
$$;

-- Everyone but an agent: true. An agent (while his login is on): only his own shops.
create function public.may_see_shop(p_shop uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.my_bag() is null
    or (public.is_active_user() and exists (select 1 from public.shops s where s.id = p_shop and s.agent_id = auth.uid()));
$$;

-- Stock: "See stock" or "Move stock", as before; an agent always reads his own bag (only).
create function public.may_read_stock()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case when public.my_bag() is null then public.has_permission('stock.view') or public.has_permission('stock.move')
              else public.is_active_user() end;
$$;

revoke execute on function public.my_bag() from public, anon;
revoke execute on function public.may_see_shop(uuid) from public, anon;
revoke execute on function public.may_read_stock() from public, anon;
grant execute on function public.my_bag() to authenticated, service_role;
grant execute on function public.may_see_shop(uuid) to authenticated, service_role;
grant execute on function public.may_read_stock() to authenticated, service_role;


-- ------------------------------------------------------------ Switching agents on and off

-- Super Admin. On: makes his bag, "<name>'s bag" (or switches the old one back
-- on). Off: only with an empty bag and no shops. Returns the bag's id.
create function public.set_agent(p_profile uuid, p_on boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_person public.profiles;
  v_bag public.locations;
begin
  if not public.is_super_admin() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  select * into v_person from public.profiles p where p.id = p_profile for update;
  if not found or p_on is null then
    raise exception 'not_found';
  end if;
  if v_person.role = 'super_admin' then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  select * into v_bag from public.locations l where l.agent_id = p_profile for update;

  if p_on then
    if v_bag.id is null then
      insert into public.locations (name, kind, agent_id)
      values (left(v_person.full_name, 54) || '''s bag', 'bag', p_profile)
      returning * into v_bag;
    elsif v_bag.deleted_at is not null then
      update public.locations set deleted_at = null where id = v_bag.id;
    end if;
    return v_bag.id;
  end if;

  if v_bag.id is null or v_bag.deleted_at is not null then
    return v_bag.id;
  end if;
  -- Nothing may come into the bag while we look (stock_movement_check then finds it gone).
  lock table public.stock_movements in share row exclusive mode;
  if exists (select 1 from public.stock_movements m where m.location_id = v_bag.id
             group by m.variant_id, m.batch_id having sum(m.qty) <> 0) then
    raise exception 'bag_not_empty';
  end if;
  if exists (select 1 from public.shops s where s.agent_id = p_profile) then
    raise exception 'has_shops';
  end if;
  update public.locations set deleted_at = now() where id = v_bag.id;
  return v_bag.id;
exception
  when unique_violation then
    raise exception 'name_taken';
end;
$$;

-- "Add and edit shops", not an agent. p_agent null = no agent (the office serves it).
create function public.set_shop_agent(p_shop uuid, p_agent uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind text;
begin
  if not public.has_permission('shops.manage') or public.my_bag() is not null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  select s.kind into v_kind from public.shops s where s.id = p_shop for update;
  if not found then
    raise exception 'shop_gone';
  end if;
  if v_kind <> 'external' then
    raise exception 'not_external';
  end if;
  -- shops_agent_rules() refuses a person with no bag.
  update public.shops set agent_id = p_agent where id = p_shop and agent_id is distinct from p_agent;
end;
$$;

revoke execute on function public.set_agent(uuid, boolean) from public, anon;
revoke execute on function public.set_shop_agent(uuid, uuid) from public, anon;
grant execute on function public.set_agent(uuid, boolean) to authenticated, service_role;
grant execute on function public.set_shop_agent(uuid, uuid) to authenticated, service_role;


-- ------------------------------------------------------------ What an agent may never do

-- Shops: a shop's agent must be an agent. An agent's new shop is his; he
-- changes only his own shops' details, never their agent, %, credit or on/off.
create function public.shops_agent_rules()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.my_bag() is not null then
    if tg_op = 'INSERT' then
      new.agent_id := auth.uid();
    elsif old.agent_id is distinct from auth.uid()
       or (to_jsonb(new) - array['name', 'contact_name', 'phone', 'address', 'pan_vat', 'lat', 'lng', 'note', 'photo_path', 'updated_at'])
          <> (to_jsonb(old) - array['name', 'contact_name', 'phone', 'address', 'pan_vat', 'lat', 'lng', 'note', 'photo_path', 'updated_at']) then
      raise exception 'not_allowed' using errcode = '42501';
    end if;
  end if;
  if new.agent_id is not null and (tg_op = 'INSERT' or new.agent_id is distinct from old.agent_id)
     and public.bag_of(new.agent_id) is null then
    raise exception 'not_an_agent';
  end if;
  return new;
end;
$$;

revoke execute on function public.shops_agent_rules() from public, anon, authenticated;

create trigger shops_agent_rules before insert or update on public.shops
for each row execute function public.shops_agent_rules();

-- Bills: an agent never cancels one (or changes it).
-- Shops' money: he only takes payments, on his own shops; never cancels or gives back.
-- Stock: his only lines are his own bills, out of his own bag.
create function public.agent_may_not()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.my_bag() is null then
    return new;
  end if;
  if tg_table_name = 'sales' or tg_op = 'UPDATE' then
    raise exception 'not_allowed' using errcode = '42501';
  elsif tg_table_name = 'shop_payments' then
    if new.kind <> 'payment' or not public.may_see_shop(new.shop_id) then
      raise exception 'not_allowed' using errcode = '42501';
    end if;
  elsif new.kind <> 'sale' or new.location_id is distinct from public.my_bag() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke execute on function public.agent_may_not() from public, anon, authenticated;

create trigger sales_agent before update on public.sales
for each row execute function public.agent_may_not();
create trigger shop_payments_agent before insert or update on public.shop_payments
for each row execute function public.agent_may_not();
create trigger stock_movements_agent before insert on public.stock_movements
for each row execute function public.agent_may_not();


-- ------------------------------------------------------------ Reading: only his shops

drop policy "Add and edit shops: read shops" on public.shops;
create policy "Add and edit shops: read shops"
on public.shops for select to authenticated
using ((select public.has_permission('shops.manage')) and ((select public.my_bag()) is null or public.may_see_shop(id)));

drop policy "Shops' money: read external shops" on public.shops;
create policy "Shops' money: read external shops"
on public.shops for select to authenticated
using (kind = 'external' and (select public.may_see_shop_money()) and ((select public.my_bag()) is null or public.may_see_shop(id)));

drop policy "Add and edit shops: read documents" on public.shop_documents;
create policy "Add and edit shops: read documents"
on public.shop_documents for select to authenticated
using ((select public.has_permission('shops.manage')) and ((select public.my_bag()) is null or public.may_see_shop(shop_id)));

drop policy "Shops' money: read shop bills" on public.sales;
create policy "Shops' money: read shop bills"
on public.sales for select to authenticated
using (shop_id is not null and (select public.may_see_shop_money()) and ((select public.my_bag()) is null or public.may_see_shop(shop_id)));

-- An agent reads only his own counter sales (none: he has no counter) and his shops' bills.
drop policy "Own sales, or Cancel sales / See everyone's sales: read sales" on public.sales;
create policy "Own sales, or Cancel sales / See everyone's sales: read sales"
on public.sales for select to authenticated
using (
  (
    sold_by = (select auth.uid())
    or ((select public.my_bag()) is null and (
      (select public.has_permission('sales.cancel'))
      or (select public.has_permission('sales.view_all'))
      or (select public.is_super_admin())))
  )
  and (shop_id is null or ((select public.my_bag()) is null or public.may_see_shop(shop_id)))
);

drop policy "Shops' money: read payments" on public.shop_payments;
create policy "Shops' money: read payments"
on public.shop_payments for select to authenticated
using ((select public.may_see_shop_money()) and ((select public.my_bag()) is null or public.may_see_shop(shop_id)));

-- Photos and papers: as in 20261213062010_shops.sql, plus his own shops only.
create or replace function public.may_edit_shop(p_shop uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.has_permission('shops.manage') and public.may_see_shop(p_shop)
    and exists (select 1 from public.shops s where s.id = p_shop and (s.kind = 'external' or public.is_super_admin()));
$$;


-- ------------------------------------------------------------ Reading: only his bag

drop policy "See or move stock: read stock lines" on public.stock_movements;
create policy "See or move stock: read stock lines"
on public.stock_movements for select to authenticated
using ((select public.may_read_stock()) and ((select public.my_bag()) is null or location_id = (select public.my_bag())));

drop policy "See or move stock: read transfers" on public.stock_transfers;
create policy "See or move stock: read transfers"
on public.stock_transfers for select to authenticated
using ((select public.may_read_stock())
       and ((select public.my_bag()) is null or (select public.my_bag()) in (from_location_id, to_location_id)));

drop policy "See or move stock: read transfer items" on public.stock_transfer_items;
create policy "See or move stock: read transfer items"
on public.stock_transfer_items for select to authenticated
using (exists (select 1 from public.stock_transfers t where t.id = transfer_id));

drop policy "Everyone logged in: read places" on public.locations;
create policy "Everyone logged in: read places"
on public.locations for select to authenticated
using ((select public.is_active_user()) and ((select public.my_bag()) is null or id = (select public.my_bag())));


-- ------------------------------------------------------------ Copied functions

-- As in 20261215055339_shop_bills.sql, plus may_see_shop().
create or replace function public.shop_bill_balances(p_shop uuid default null)
returns table (sale_id uuid, shop_id uuid, still_owed_paisa bigint, due_on date, late_days integer)
language sql
stable
security definer
set search_path = ''
as $$
  select r.sale_id, r.shop_id, r.still_owed, r.due_on,
         case when r.still_owed > 0 and public.nepal_today() > r.due_on then public.nepal_today() - r.due_on else 0 end
  from public.shop_bill_rows(p_shop) r
  where public.may_see_shop_money() and public.may_see_shop(r.shop_id);
$$;


create or replace function public.shop_balances(p_shop uuid default null)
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
  where sh.kind = 'external' and (p_shop is null or sh.id = p_shop) and public.may_see_shop_money() and public.may_see_shop(sh.id)
  group by sh.id;
$$;


-- As in 20261215055339_shop_bills.sql; for an agent: his shops only, his bag's goods.
create or replace function public.shop_bill_items(p_shop uuid)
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
    select coalesce(public.my_bag(), public.default_location()) as place,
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
    and public.has_permission('shops.sell') and public.may_see_shop(p_shop)
  order by p.name, v.sort;
$$;


-- As in 20261215055339_shop_bills.sql. For an agent: only his own shops, the
-- goods from his bag, him as the bill's agent, no "Goods taken by", and never
-- over the limit. The office's bills are unchanged: Company, no agent.
create or replace function public.save_shop_bill(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := coalesce(nullif(p ->> 'id', '')::uuid, gen_random_uuid());
  v_shop public.shops;
  v_found public.sales;
  v_bag uuid := public.my_bag();
  v_place uuid := coalesce(v_bag, public.default_location());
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
  if v_bag is not null and v_shop.agent_id is distinct from auth.uid() then
    raise exception 'not_allowed' using errcode = '42501';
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
      if v_bag is not null or not coalesce(p -> 'allow_over_limit' = 'true'::jsonb, false) then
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
                            shop_id, credit_days, due_on, over_limit_by, delivered_by, from_account_paisa, agent_id)
  values (v_id, v_place, v_total, 0, v_total, false, 0,
          0, v_shop.name, v_shop.phone, v_shop.address, v_shop.pan_vat, v_note, public.audit_actor(),
          v_shop.id, case when v_shop.credit_on then v_shop.credit_days else 0 end,
          v_today + case when v_shop.credit_on then v_shop.credit_days else 0 end,
          v_over_by, case when v_bag is null then v_delivered end, v_from_account,
          case when v_bag is not null then auth.uid() end)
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


-- Stock reads, as in their latest migrations: an agent's numbers are his bag's,
-- whatever place he asks for. Everyone else: as before (may_read_stock()).
create or replace function public.stock_sizes(p_location uuid default null, p_all boolean default false)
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
                   where m.variant_id = v.id
                     and case when public.my_bag() is not null then m.location_id = public.my_bag()
                              else coalesce(p_all, false) or m.location_id = coalesce(p_location, public.default_location()) end), 0)::bigint,
         exists (select 1 from public.product_batches b where b.variant_id = v.id and b.deleted_at is null and b.expires_on is not null)
  from public.product_variants v
  join public.products p on p.id = v.product_id and p.deleted_at is null
  join public.categories c on c.id = p.category_id
  where v.deleted_at is null
    and public.may_read_stock()
  order by p.name, v.sort;
$$;


create or replace function public.stock_piles(p_location uuid default null)
returns table (variant_id uuid, batch_id uuid, batch_no text, batch_code text, expires_on date, qty bigint)
language sql
stable
security definer
set search_path = ''
as $$
  with here as (
    select m.variant_id, m.batch_id, sum(m.qty)::bigint as qty
    from public.stock_movements m
    where m.location_id = coalesce(public.my_bag(), p_location, public.default_location())
    group by m.variant_id, m.batch_id
  )
  select b.variant_id, b.id, b.batch_no, b.code, b.expires_on, coalesce(h.qty, 0)
  from public.product_batches b
  join public.product_variants v on v.id = b.variant_id and v.deleted_at is null
  join public.products p on p.id = v.product_id and p.deleted_at is null
  left join here h on h.variant_id = b.variant_id and h.batch_id = b.id
  where b.deleted_at is null
    and public.may_read_stock()
  union all
  select h.variant_id, null, null, null, null, h.qty
  from here h
  join public.product_variants v on v.id = h.variant_id and v.deleted_at is null
  join public.products p on p.id = v.product_id and p.deleted_at is null
  where h.batch_id is null and h.qty <> 0
    and public.may_read_stock();
$$;


create or replace function public.stock_movement_list(p_limit integer default 50, p_location uuid default null, p_product uuid default null)
returns table (
  id uuid, created_at timestamptz, kind text, reason text, note text, qty integer,
  location_id uuid, location_name text, variant_id uuid, variant_code text, size text, unit text,
  product_id uuid, product_code text, product_name text, batch_no text, created_by_name text,
  bill_id uuid, bill_code text, transfer_id uuid, transfer_code text, other_place text,
  sale_id uuid, sale_code text, write_off_id uuid, write_off_code text,
  count_id uuid, count_code text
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
         s.id, s.code,
         wo.id, wo.code,
         sc.id, sc.code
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
  left join public.write_offs wo on wo.id = m.write_off_id
  left join public.stock_count_lines cl on cl.id = m.count_line_id
  left join public.stock_counts sc on sc.id = cl.count_id
  where public.may_read_stock()
    and (public.my_bag() is null or m.location_id = public.my_bag())
    and (p_location is null or m.location_id = p_location)
    and (p_product is null or p.id = p_product)
  order by m.created_at desc, m.id
  limit least(greatest(coalesce(p_limit, 50), 1), 500);
$$;


-- As in 20261215135452_received.sql; an agent never sees everyone's sales.
create or replace function public.sales_summary(
  p_from timestamptz,
  p_to timestamptz default null,
  p_person uuid default null,
  p_location uuid default null,
  p_bucket text default 'day'
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_all boolean := public.my_bag() is null and (public.is_super_admin() or public.has_permission('sales.view_all'));
  v_own boolean;
  v_admin boolean := public.is_super_admin();
  v_result jsonb;
begin
  if v_me is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  v_own := v_all or public.has_permission('sales.view_own');
  if (p_person is null and not v_all)
     or (p_person = v_me and not v_own)
     or (p_person is distinct from v_me and p_person is not null and not v_all) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_bucket is null or p_bucket not in ('hour', 'day') then
    raise exception 'bad_bucket';
  end if;

  with picked as (
    select s.*
    from public.sales s
    where (p_from is null or s.created_at >= p_from)
      and (p_to is null or s.created_at < p_to)
      and (p_person is null or s.sold_by = p_person)
      and (p_location is null or s.location_id = p_location)
  ),
  kept as (
    select * from picked where cancelled_at is null
  ),
  items as (
    select i.sale_id, i.variant_id, i.qty, i.line_paisa,
           v.product_id, v.size, v.unit, p.name as product_name, p.category_id,
           -- The line's share of what the bill brought in, after discount and VAT.
           case when k.subtotal_paisa > 0
             then i.line_paisa::numeric * (k.total_paisa - k.vat_paisa) / k.subtotal_paisa
             else 0 end as net,
           c.cost_paisa
    from kept k
    join public.sale_items i on i.sale_id = k.id
    join public.product_variants v on v.id = i.variant_id
    join public.products p on p.id = v.product_id
    left join public.product_costs c on c.variant_id = i.variant_id
  ),
  -- Money received: counter sales' payments on the sale's day, and shops'
  -- payments on the day they were paid (at the moment they were entered, when
  -- that was the same day). Money given back counts minus; cancelled payments
  -- don't count. Shops' money is under the default place and whoever took it.
  money as (
    select pay.method, pay.amount_paisa as amount
    from kept k join public.sale_payments pay on pay.sale_id = k.id
    where k.shop_id is null
    union all
    select sp.method, case when sp.kind = 'payment' then sp.amount_paisa else -sp.amount_paisa end
    from public.shop_payments sp
    cross join lateral (
      select case when sp.paid_on = (sp.created_at at time zone 'Asia/Kathmandu')::date then sp.created_at
                  else sp.paid_on::timestamp at time zone 'Asia/Kathmandu' end as at
    ) w
    where sp.cancelled_at is null
      and (p_from is null or w.at >= p_from)
      and (p_to is null or w.at < p_to)
      and (p_person is null or sp.created_by = p_person)
      and (p_location is null or p_location = public.default_location())
  ),
  sale_profit as (
    select sale_id, sum(net - cost_paisa * qty) as profit
    from items
    where cost_paisa is not null
    group by sale_id
  )
  select jsonb_build_object(
    'total', coalesce((select sum(total_paisa) from kept), 0),
    'bills', (select count(*) from kept),
    'cancelled', (select count(*) from picked where cancelled_at is not null),
    'pieces', coalesce((select sum(qty) from items), 0),
    'lines_total', coalesce((select sum(line_paisa) from items), 0),
    'profit', case when v_admin then coalesce((select round(sum(profit)) from sale_profit), 0) end,
    'no_cost', case when v_admin then (select count(*) from items where cost_paisa is null) end,
    'received', coalesce((select sum(amount) from money), 0),
    'methods', coalesce((
      select jsonb_object_agg(method, amount)
      from (select method, sum(amount) as amount from money group by method) m
    ), '{}'::jsonb),
    'top', coalesce((
      select jsonb_agg(t order by t.amount desc, t.qty desc, t.product_name, t.size)
      from (
        select variant_id, product_id, product_name, size, unit, sum(qty) as qty, sum(line_paisa) as amount
        from items
        group by variant_id, product_id, product_name, size, unit
        order by sum(line_paisa) desc, sum(qty) desc, product_name, size
        limit 5
      ) t
    ), '[]'::jsonb),
    'categories', coalesce((
      select jsonb_agg(c order by c.amount desc, c.name)
      from (
        select it.category_id as id, cat.name, sum(it.line_paisa) as amount
        from items it
        left join public.categories cat on cat.id = it.category_id
        group by it.category_id, cat.name
      ) c
    ), '[]'::jsonb),
    'people', case when p_person is null then coalesce((
      select jsonb_agg(pp order by pp.total desc, pp.name)
      from (
        select k.sold_by as id, pr.full_name as name, sum(k.total_paisa) as total, count(*) as bills
        from kept k
        left join public.profiles pr on pr.id = k.sold_by
        group by k.sold_by, pr.full_name
      ) pp
    ), '[]'::jsonb) end,
    'places', coalesce((
      select jsonb_agg(pl order by pl.total desc, pl.name)
      from (
        select k.location_id as id, l.name, sum(k.total_paisa) as total, count(*) as bills
        from kept k
        join public.locations l on l.id = k.location_id
        group by k.location_id, l.name
      ) pl
    ), '[]'::jsonb),
    'trend', coalesce((
      select jsonb_agg(tr order by tr.at)
      from (
        select to_char(
                 case when p_bucket = 'hour'
                   then date_trunc('hour', (k.created_at at time zone 'UTC') + interval '5 hours 45 minutes')
                   else date_trunc('day', (k.created_at at time zone 'UTC') + interval '5 hours 45 minutes') end,
                 case when p_bucket = 'hour' then 'YYYY-MM-DD"T"HH24' else 'YYYY-MM-DD' end) as at,
               sum(k.total_paisa) as total,
               case when v_admin then coalesce(round(sum(sp.profit)), 0) end as profit
        from kept k
        left join sale_profit sp on sp.sale_id = k.id
        group by 1
      ) tr
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;


-- The bell, as in 20261215135452_received.sql. An agent: stock and expiry of
-- his bag only, his own sales only, nothing to approve.
create or replace function public.alerts_for(p_user uuid, p_now timestamptz)
returns table (
  key text, kind text, since timestamptz, is_read boolean,
  location_id uuid, location_name text,
  variant_id uuid, product_id uuid, product_name text, size text, unit text,
  on_hand bigint, low_stock_at integer,
  batch_id uuid, batch_no text, expires_on date,
  day date, bills integer, total_paisa bigint, pieces bigint,
  ref_id uuid, ref_code text, detail text, received_paisa bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select
      public.bag_of(p_user) as bag,
      public.has_permission_for(p_user, 'stock.view') or public.has_permission_for(p_user, 'stock.move') as stock,
      public.has_permission_for(p_user, 'expiry.view') as expiry,
      public.bag_of(p_user) is null and public.has_permission_for(p_user, 'sales.view_all') as sales_all,
      public.has_permission_for(p_user, 'sales.view_own') as sales_own,
      public.bag_of(p_user) is null and public.has_permission_for(p_user, 'writeoffs.approve') as approve,
      (p_now at time zone 'Asia/Kathmandu')::date as today,
      (select cs.sales_alert_at from public.company_settings cs where cs.id) as alert_at
  ),
  stock as (
    select 'stock:' || a.state || ':' || a.location_id || ':' || a.variant_id || ':'
             || floor(extract(epoch from a.since) * 1000000)::bigint as key,
           a.state as kind, a.since,
           l.id as location_id, l.name as location_name,
           v.id as variant_id, p.id as product_id, p.name as product_name, v.size, v.unit,
           (select coalesce(sum(m.qty), 0) from public.stock_movements m
            where m.location_id = a.location_id and m.variant_id = a.variant_id)::bigint as on_hand,
           v.low_stock_at,
           null::uuid as batch_id, null::text as batch_no, null::date as expires_on,
           null::date as day, null::integer as bills, null::bigint as total_paisa, null::bigint as pieces,
           null::uuid as ref_id, null::text as ref_code, null::text as detail, null::bigint as received_paisa
    from public.stock_alerts a
    join public.locations l on l.id = a.location_id and l.deleted_at is null
    join public.product_variants v on v.id = a.variant_id and v.deleted_at is null
    join public.products p on p.id = v.product_id and p.deleted_at is null
    where (select me.stock from me)
      and ((select me.bag from me) is null or a.location_id = (select me.bag from me))
  ),
  batches as (
    select b.id, b.batch_no, b.expires_on, v.id as variant_id, v.size, v.unit,
           p.id as product_id, p.name as product_name, p.expiry_warn_days,
           (select coalesce(sum(m.qty), 0) from public.stock_movements m
            where m.batch_id = b.id and ((select me.bag from me) is null or m.location_id = (select me.bag from me)))::bigint as on_hand
    from public.product_batches b
    join public.product_variants v on v.id = b.variant_id and v.deleted_at is null
    join public.products p on p.id = v.product_id and p.deleted_at is null
    where b.deleted_at is null and b.expires_on is not null
      and (select me.expiry from me)
      and b.expires_on - (select me.today from me) <= p.expiry_warn_days
  ),
  expiry as (
    select 'expiry:' || k.kind || ':' || x.id as key,
           k.kind,
           (case when k.kind = 'expired' then x.expires_on + 1 else x.expires_on - x.expiry_warn_days end)::timestamp
             at time zone 'Asia/Kathmandu' as since,
           null::uuid as location_id, null::text as location_name,
           x.variant_id, x.product_id, x.product_name, x.size, x.unit,
           x.on_hand, null::integer as low_stock_at,
           x.id as batch_id, x.batch_no, x.expires_on,
           null::date as day, null::integer as bills, null::bigint as total_paisa, null::bigint as pieces,
           null::uuid as ref_id, null::text as ref_code, null::text as detail, null::bigint as received_paisa
    from batches x
    cross join lateral (
      select case when x.expires_on < (select me.today from me) then 'expired' else 'soon' end as kind
    ) k
    where x.on_hand > 0
  ),
  sold as (
    select s.location_id, (s.created_at at time zone 'Asia/Kathmandu')::date as day, 1 as bill, s.total_paisa,
           (select coalesce(sum(i.qty), 0) from public.sale_items i where i.sale_id = s.id) as pieces,
           (select coalesce(sum(pay.amount_paisa), 0) from public.sale_payments pay where pay.sale_id = s.id) as received
    from public.sales s, me
    where s.cancelled_at is null
      and s.created_at >= ((me.today - 31)::timestamp at time zone 'Asia/Kathmandu')
      and s.created_at <= p_now
      and (me.sales_all or (me.sales_own and s.sold_by = p_user))
    union all
    -- Shops' money (T38), on the day it was paid, under the default place.
    select public.default_location(), sp.paid_on, 0, 0, 0,
           case when sp.kind = 'payment' then sp.amount_paisa else -sp.amount_paisa end
    from public.shop_payments sp, me
    where sp.cancelled_at is null
      and sp.paid_on >= me.today - 31
      and sp.created_at <= p_now
      and (me.sales_all or (me.sales_own and sp.created_by = p_user))
  ),
  sales_days as (
    select d.location_id, d.day, sum(d.bill)::integer as bills, sum(d.total_paisa)::bigint as total_paisa,
           sum(d.pieces)::bigint as pieces, sum(d.received)::bigint as received,
           (d.day::timestamp + coalesce(me.alert_at::interval, interval '1 day')) at time zone 'Asia/Kathmandu' as since
    from sold d, me
    group by d.location_id, d.day, me.alert_at
  ),
  sales as (
    select case when me.sales_all then 'sales:' else 'mysales:' end || d.location_id || ':' || d.day as key,
           'sales'::text as kind, d.since,
           l.id as location_id, l.name as location_name,
           null::uuid as variant_id, null::uuid as product_id, null::text as product_name, null::text as size, null::text as unit,
           null::bigint as on_hand, null::integer as low_stock_at,
           null::uuid as batch_id, null::text as batch_no, null::date as expires_on,
           d.day, d.bills, d.total_paisa, d.pieces,
           null::uuid as ref_id, null::text as ref_code, null::text as detail, d.received as received_paisa
    from sales_days d
    cross join me
    join public.locations l on l.id = d.location_id
    where d.since <= p_now and d.day >= me.today - 30
  ),
  writeoffs as (
    select 'writeoff:' || w.id as key,
           'writeoff'::text as kind, w.requested_at as since,
           l.id as location_id, l.name as location_name,
           v.id as variant_id, p.id as product_id, p.name as product_name, v.size, v.unit,
           null::bigint as on_hand, null::integer as low_stock_at,
           b.id as batch_id, b.batch_no, b.expires_on,
           null::date as day, null::integer as bills, null::bigint as total_paisa, w.qty::bigint as pieces,
           w.id as ref_id, w.code as ref_code, w.reason as detail, null::bigint as received_paisa
    from public.write_offs w
    join public.locations l on l.id = w.location_id
    join public.product_variants v on v.id = w.variant_id
    join public.products p on p.id = v.product_id
    left join public.product_batches b on b.id = w.batch_id
    where w.status = 'pending'
      and (select me.approve from me)
      and w.requested_by is distinct from p_user
      and w.requested_at <= p_now
  ),
  counts as (
    select 'count:' || c.id as key,
           'count'::text as kind, c.sent_at as since,
           l.id as location_id, l.name as location_name,
           null::uuid as variant_id, null::uuid as product_id, null::text as product_name, null::text as size, null::text as unit,
           null::bigint as on_hand, null::integer as low_stock_at,
           null::uuid as batch_id, null::text as batch_no, null::date as expires_on,
           null::date as day, null::integer as bills, null::bigint as total_paisa,
           (select count(*) from public.stock_count_lines cl
            where cl.count_id = c.id and cl.removed_at is null and cl.difference <> 0)::bigint as pieces,
           c.id as ref_id, c.code as ref_code, cat.name as detail, null::bigint as received_paisa
    from public.stock_counts c
    join public.locations l on l.id = c.location_id
    left join public.categories cat on cat.id = c.category_id
    where c.status = 'waiting'
      and (select me.approve from me)
      and c.started_by is distinct from p_user
      and c.sent_by is distinct from p_user
      and not exists (select 1 from public.stock_count_lines cl
                      where cl.count_id = c.id and cl.removed_at is null and cl.counted_by = p_user)
      and c.sent_at <= p_now
  ),
  everything as (
    select * from stock
    union all select * from expiry
    union all select * from sales
    union all select * from writeoffs
    union all select * from counts
  )
  select e.key, e.kind, e.since,
         exists (select 1 from public.alert_reads r where r.profile_id = p_user and r.alert_key = e.key),
         e.location_id, e.location_name,
         e.variant_id, e.product_id, e.product_name, e.size, e.unit,
         e.on_hand, e.low_stock_at,
         e.batch_id, e.batch_no, e.expires_on,
         e.day, e.bills, e.total_paisa, e.pieces,
         e.ref_id, e.ref_code, e.detail, e.received_paisa
  from everything e
  order by e.since desc, e.key;
$$;


-- ------------------------------------------------------------ The Agent role

-- Sells to shops and takes their money from his bag; no counter.
update public.role_permissions rp
set allowed = rp.permission_key in ('shops.sell', 'cash.collect', 'shops.manage')
from public.roles r
where r.id = rp.role_id and r.name = 'Agent' and rp.permission_key in ('shops.sell', 'cash.collect', 'shops.manage', 'sales.create');
