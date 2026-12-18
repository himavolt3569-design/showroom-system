-- T50: agent money (Phase 2, step C). Design:
-- docs/superpowers/specs/2026-12-18-agent-money-design.md
--
--   * An agent's bill fixes his commission on each line (sale_items.commission_paisa):
--     MRP × qty × (his % → the product's % → 0). Office bills: null.
--   * What he has earned is worked out, never saved: the paid part of each of his
--     bills (step A's shop_bill_rows) × that bill's commission, rounded down.
--   * His number: cash he took − commission earned − confirmed hand-overs to the
--     office + confirmed payments to him. Only hand-overs are saved
--     (agent_handovers, a record: final once decided, written only by functions).
--   * Two bell alerts (a hand-over that doesn't match, cash held too long) and
--     profit minus commission.


-- ------------------------------------------------------------ Columns and settings

alter table public.sale_items add column commission_paisa bigint check (commission_paisa >= 0);
comment on column public.sale_items.commission_paisa is 'The agent''s commission on this line, fixed when his bill was made (T50). Null: not an agent''s bill.';

alter table public.profiles add column commission_pct numeric(5, 2) check (commission_pct between 0 and 100);
comment on column public.profiles.commission_pct is 'An agent''s own commission, % of MRP (T50). Null: each product''s own %.';

alter table public.company_settings add column agent_cash_days integer not null default 3 check (agent_cash_days between 1 and 60);
comment on column public.company_settings.agent_cash_days is 'Warn when an agent holds cash with no hand-over for more than this many days (T50).';
grant update (agent_cash_days) on public.company_settings to authenticated;


-- ------------------------------------------------------------ Permissions

insert into public.permissions (key, group_key, sort, phase) values
  ('cash.view_agents',    'sales', 210, 1),
  ('cash.confirm_handover', 'sales', 211, 1);
insert into public.feature_switches (permission_key) values ('cash.view_agents'), ('cash.confirm_handover');
insert into public.role_permissions (role_id, permission_key, allowed)
select r.id, k.key,
       (k.key = 'cash.view_agents' and r.name in ('Manager', 'Accountant')) or (k.key = 'cash.confirm_handover' and r.name = 'Manager')
from public.roles r
cross join (values ('cash.view_agents'), ('cash.confirm_handover')) as k (key);


-- ------------------------------------------------------------ Hand-overs

create table public.agent_handovers (
  id            uuid primary key default gen_random_uuid(),
  agent_id      uuid not null references public.profiles (id),
  direction     text not null check (direction in ('to_office', 'to_agent')),
  sent_paisa    bigint not null check (sent_paisa > 0 and sent_paisa <= 100000000000),
  counted_paisa bigint check (counted_paisa >= 0 and counted_paisa <= 100000000000),
  -- What he should have handed over when it was confirmed (his number, before it).
  should_paisa  bigint,
  note          text check (char_length(note) between 1 and 300),
  status        text not null default 'waiting' check (status in ('waiting', 'confirmed', 'withdrawn')),
  created_by    uuid references public.profiles (id) default public.audit_actor(),
  created_at    timestamptz not null default now(),
  decided_by    uuid references public.profiles (id),
  decided_at    timestamptz,
  check ((status = 'confirmed') = (counted_paisa is not null)),
  check ((status = 'waiting') = (decided_at is null))
);

comment on table public.agent_handovers is 'Cash an agent hands to the office, or the office pays him (T50). A record: written only by save_handover, withdraw_handover and confirm_handover; final once decided.';

create unique index agent_handovers_one_waiting on public.agent_handovers (agent_id, direction) where status = 'waiting';
create index agent_handovers_agent_idx on public.agent_handovers (agent_id, created_at desc);

create trigger agent_handovers_audit after insert or update or delete on public.agent_handovers
for each row execute function public.audit_row('all', 'id');

-- An agent sees only his own money; everyone else needs "See agent money".
create function public.may_see_agent_money(p_agent uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_agent = auth.uid() or public.has_permission('cash.view_agents');
$$;

revoke execute on function public.may_see_agent_money(uuid) from public, anon;
grant execute on function public.may_see_agent_money(uuid) to authenticated;

alter table public.agent_handovers enable row level security;
revoke all on public.agent_handovers from anon, authenticated;
grant select on public.agent_handovers to authenticated;
create policy agent_handovers_read on public.agent_handovers for select to authenticated
using ((select public.may_see_agent_money(agent_id)));


-- ------------------------------------------------------------ The worked-out numbers

-- Every live bill an agent made: its commission and what it has earned so far.
create function public.agent_bills_all()
returns table (sale_id uuid, agent_id uuid, code text, shop_name text, total_paisa bigint,
               commission_paisa bigint, earned_paisa bigint, last_paid_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.agent_id, s.code, sh.name, s.total_paisa, c.commission,
         case when s.total_paisa > 0
           then floor(c.commission::numeric * (s.total_paisa - r.still_owed) / s.total_paisa)::bigint else 0 end,
         case when r.still_owed < s.total_paisa then
           (select max(p.created_at) from public.shop_payments p
            where p.shop_id = s.shop_id and p.kind = 'payment' and p.cancelled_at is null) end
  from public.sales s
  join public.shop_bill_rows(null) r on r.sale_id = s.id
  join public.shops sh on sh.id = s.shop_id
  cross join lateral (select coalesce(sum(i.commission_paisa), 0)::bigint as commission
                      from public.sale_items i where i.sale_id = s.id) c
  where s.agent_id is not null and s.cancelled_at is null;
$$;

revoke execute on function public.agent_bills_all() from public, anon, authenticated;

-- One row per agent (a person with a live bag): his number and its parts.
create function public.agent_money_all()
returns table (agent_id uuid, name text, cash_paisa bigint, earned_paisa bigint, to_office_paisa bigint,
               to_agent_paisa bigint, holds_paisa bigint, last_handover_at timestamptz, first_cash_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  with agents as (
    select l.agent_id, pr.full_name as name
    from public.locations l join public.profiles pr on pr.id = l.agent_id
    where l.kind = 'bag' and l.deleted_at is null
  ),
  parts as (
    select a.agent_id, a.name,
           (select coalesce(sum(p.amount_paisa), 0) from public.shop_payments p
            where p.created_by = a.agent_id and p.kind = 'payment' and p.method = 'cash' and p.cancelled_at is null)::bigint as cash,
           (select coalesce(sum(b.earned_paisa), 0) from public.agent_bills_all() b where b.agent_id = a.agent_id)::bigint as earned,
           (select coalesce(sum(h.counted_paisa), 0) from public.agent_handovers h
            where h.agent_id = a.agent_id and h.status = 'confirmed' and h.direction = 'to_office')::bigint as to_office,
           (select coalesce(sum(h.counted_paisa), 0) from public.agent_handovers h
            where h.agent_id = a.agent_id and h.status = 'confirmed' and h.direction = 'to_agent')::bigint as to_agent,
           (select max(h.decided_at) from public.agent_handovers h
            where h.agent_id = a.agent_id and h.status = 'confirmed' and h.direction = 'to_office') as last_handover,
           (select min(p.created_at) from public.shop_payments p
            where p.created_by = a.agent_id and p.kind = 'payment' and p.method = 'cash' and p.cancelled_at is null) as first_cash
    from agents a
  )
  select agent_id, name, cash, earned, to_office, to_agent, cash - earned - to_office + to_agent, last_handover, first_cash
  from parts;
$$;

revoke execute on function public.agent_money_all() from public, anon, authenticated;

create function public.agent_bills(p_agent uuid default null, p_sale uuid default null)
returns table (sale_id uuid, agent_id uuid, code text, shop_name text, total_paisa bigint,
               commission_paisa bigint, earned_paisa bigint, last_paid_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select * from public.agent_bills_all() b
  where (p_agent is null or b.agent_id = p_agent) and (p_sale is null or b.sale_id = p_sale)
    and public.may_see_agent_money(b.agent_id);
$$;

create function public.agent_balances(p_agent uuid default null)
returns table (agent_id uuid, name text, cash_paisa bigint, earned_paisa bigint, to_office_paisa bigint,
               to_agent_paisa bigint, holds_paisa bigint, last_handover_at timestamptz, first_cash_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select * from public.agent_money_all() m
  where (p_agent is null or m.agent_id = p_agent) and public.may_see_agent_money(m.agent_id)
  order by m.name;
$$;

revoke execute on function public.agent_bills(uuid, uuid) from public, anon;
revoke execute on function public.agent_balances(uuid) from public, anon;
grant execute on function public.agent_bills(uuid, uuid) to authenticated;
grant execute on function public.agent_balances(uuid) to authenticated;


-- ------------------------------------------------------------ Writing

-- Super Admin sets an agent's own % (null: each product's own %).
create function public.set_agent_commission(p_profile uuid, p_pct numeric)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_super_admin() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_pct is not null and (p_pct < 0 or p_pct > 100) then
    raise exception 'bad_pct';
  end if;
  if public.bag_of(p_profile) is null then
    raise exception 'not_agent';
  end if;
  update public.profiles set commission_pct = p_pct where id = p_profile;
end;
$$;

revoke execute on function public.set_agent_commission(uuid, numeric) from public, anon;
grant execute on function public.set_agent_commission(uuid, numeric) to authenticated;

-- An amount in paisa from the screen: a whole number above 0, at most Rs 1,00,00,00,000.
create function public.handover_amount(p_text text)
returns bigint
language plpgsql
immutable
set search_path = ''
as $$
declare
  v bigint;
begin
  begin
    v := p_text::bigint;
  exception when others then
    raise exception 'bad_amount';
  end;
  if v is null or v <= 0 or v > 100000000000 then
    raise exception 'bad_amount';
  end if;
  return v;
end;
$$;

revoke execute on function public.handover_amount(text) from public, anon, authenticated;

-- Starts a hand-over: to the office (the agent himself) or to the agent (the office,
-- "Confirm cash hand-overs", never more than the company owes him). Saving the same
-- id twice makes one. {id, direction, agent_id?, amount_paisa, note?} → {id, status}
create function public.save_handover(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := coalesce(nullif(p ->> 'id', '')::uuid, gen_random_uuid());
  v_dir text := p ->> 'direction';
  v_found public.agent_handovers;
  v_agent uuid;
  v_amount bigint;
  v_note text := nullif(regexp_replace(btrim(coalesce(p ->> 'note', '')), '\s+', ' ', 'g'), '');
  v_holds bigint;
begin
  select * into v_found from public.agent_handovers where id = v_id;
  if found then
    if v_found.created_by is distinct from auth.uid() then
      raise exception 'not_allowed' using errcode = '42501';
    end if;
    return jsonb_build_object('id', v_found.id, 'status', v_found.status);
  end if;
  if v_dir = 'to_office' then
    if public.my_bag() is null then
      raise exception 'not_allowed' using errcode = '42501';
    end if;
    v_agent := auth.uid();
  elsif v_dir = 'to_agent' then
    v_agent := nullif(p ->> 'agent_id', '')::uuid;
    if not public.has_permission('cash.confirm_handover') or v_agent is not distinct from auth.uid() then
      raise exception 'not_allowed' using errcode = '42501';
    end if;
    if v_agent is null or public.bag_of(v_agent) is null then
      raise exception 'not_agent';
    end if;
  else
    raise exception 'bad_direction';
  end if;
  v_amount := public.handover_amount(p ->> 'amount_paisa');
  if v_note is not null and char_length(v_note) > 300 then
    raise exception 'bad_note';
  end if;

  -- One at a time per agent: two phones can't both start or confirm.
  perform 1 from public.profiles where id = v_agent for update;
  if exists (select 1 from public.agent_handovers h where h.agent_id = v_agent and h.direction = v_dir and h.status = 'waiting') then
    raise exception 'already_waiting';
  end if;
  if v_dir = 'to_agent' then
    select m.holds_paisa into v_holds from public.agent_money_all() m where m.agent_id = v_agent;
    if v_amount > -coalesce(v_holds, 0) then
      raise exception 'over_owed';
    end if;
  end if;

  insert into public.agent_handovers (id, agent_id, direction, sent_paisa, note)
  values (v_id, v_agent, v_dir, v_amount, v_note);
  return jsonb_build_object('id', v_id, 'status', 'waiting');
end;
$$;

-- Whoever started a waiting hand-over may take it back.
create function public.withdraw_handover(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.agent_handovers;
begin
  select * into v from public.agent_handovers where id = p_id for update;
  if not found or v.created_by is distinct from auth.uid() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if v.status <> 'waiting' then
    raise exception 'not_waiting';
  end if;
  update public.agent_handovers set status = 'withdrawn', decided_by = auth.uid(), decided_at = now() where id = p_id;
end;
$$;

-- The other side confirms with what was counted, saving what he should have
-- handed over at that moment. Final. → {id, should_paisa, counted_paisa}
create function public.confirm_handover(p_id uuid, p_counted bigint, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.agent_handovers;
  v_holds bigint;
  v_note text := nullif(regexp_replace(btrim(coalesce(p_note, '')), '\s+', ' ', 'g'), '');
begin
  select * into v from public.agent_handovers where id = p_id;
  if not found
     or (v.direction = 'to_office' and (not public.has_permission('cash.confirm_handover') or v.agent_id = auth.uid()))
     or (v.direction = 'to_agent' and v.agent_id is distinct from auth.uid()) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_counted is null or p_counted < 0 or p_counted > 100000000000 then
    raise exception 'bad_amount';
  end if;
  if v_note is not null and char_length(v_note) > 300 then
    raise exception 'bad_note';
  end if;
  perform 1 from public.profiles where id = v.agent_id for update;
  select * into v from public.agent_handovers where id = p_id for update;
  if v.status <> 'waiting' then
    raise exception 'not_waiting';
  end if;
  select m.holds_paisa into v_holds from public.agent_money_all() m where m.agent_id = v.agent_id;
  update public.agent_handovers
  set status = 'confirmed', counted_paisa = p_counted, should_paisa = coalesce(v_holds, 0),
      note = coalesce(v_note, note), decided_by = auth.uid(), decided_at = now()
  where id = p_id;
  return jsonb_build_object('id', p_id, 'should_paisa', coalesce(v_holds, 0), 'counted_paisa', p_counted);
end;
$$;

revoke execute on function public.save_handover(jsonb) from public, anon;
revoke execute on function public.withdraw_handover(uuid) from public, anon;
revoke execute on function public.confirm_handover(uuid, bigint, text) from public, anon;
grant execute on function public.save_handover(jsonb) to authenticated;
grant execute on function public.withdraw_handover(uuid) to authenticated;
grant execute on function public.confirm_handover(uuid, bigint, text) to authenticated;


-- ------------------------------------------------------------ An agent's bill fixes his commission (T45's body, one change)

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
    insert into public.sale_items (sale_id, variant_id, qty, price_paisa, sets_used, line_paisa, mrp_paisa, price_from, sort, commission_paisa)
    values (v_id, (v_plan ->> 'variant_id')::uuid, (v_plan ->> 'qty')::integer, (v_plan ->> 'price')::bigint,
            jsonb_build_array(jsonb_build_object('qty', 1, 'count', (v_plan ->> 'qty')::integer, 'price', (v_plan ->> 'price')::bigint)),
            (v_plan ->> 'price')::bigint * (v_plan ->> 'qty')::integer, (v_plan ->> 'mrp')::bigint, v_plan ->> 'from', v_sort,
            -- T50: an agent's bill fixes his commission: MRP × qty × (his % → the product's % → 0).
            case when v_bag is not null then round(coalesce((v_plan ->> 'mrp')::bigint, 0) * (v_plan ->> 'qty')::integer
              * coalesce((select pr.commission_pct from public.profiles pr where pr.id = auth.uid()),
                         (select p2.commission_pct from public.product_variants v2 join public.products p2 on p2.id = v2.product_id
                          where v2.id = (v_plan ->> 'variant_id')::uuid), 0) / 100)::bigint end)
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

-- ------------------------------------------------------------ The bell: two new kinds (T45's body plus handovers and holding)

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
      public.bag_of(p_user) is null and public.has_permission_for(p_user, 'cash.view_agents') as agent_money,
      (select cs.agent_cash_days from public.company_settings cs where cs.id) as cash_days,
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
  -- T50: a confirmed hand-over to the office that doesn't match.
  handovers as (
    select 'handover:' || h.id as key,
           'handover'::text as kind, h.decided_at as since,
           null::uuid as location_id, null::text as location_name,
           null::uuid as variant_id, null::uuid as product_id, null::text as product_name, null::text as size, null::text as unit,
           null::bigint as on_hand, null::integer as low_stock_at,
           null::uuid as batch_id, null::text as batch_no, null::date as expires_on,
           null::date as day, null::integer as bills, h.sent_paisa as total_paisa, h.should_paisa as pieces,
           h.id as ref_id, null::text as ref_code, pr.full_name as detail, h.counted_paisa as received_paisa
    from public.agent_handovers h
    join public.profiles pr on pr.id = h.agent_id
    where h.status = 'confirmed' and h.direction = 'to_office'
      and (h.counted_paisa <> h.sent_paisa or h.sent_paisa > h.should_paisa)
      and (select me.agent_money from me)
      and h.agent_id is distinct from p_user
      and h.decided_at <= p_now
  ),
  -- T50: an agent holding cash with no hand-over for more than the set days.
  holding as (
    select 'holding:' || a.agent_id || ':' || floor(extract(epoch from a.since) * 1000000)::bigint as key,
           'holding'::text as kind, a.since + make_interval(days => (select me.cash_days from me)) as since,
           null::uuid as location_id, null::text as location_name,
           null::uuid as variant_id, null::uuid as product_id, null::text as product_name, null::text as size, null::text as unit,
           null::bigint as on_hand, null::integer as low_stock_at,
           null::uuid as batch_id, null::text as batch_no, null::date as expires_on,
           null::date as day, floor(extract(epoch from p_now - a.since) / 86400)::integer as bills,
           a.holds_paisa as total_paisa, null::bigint as pieces,
           a.agent_id as ref_id, null::text as ref_code, a.name as detail, null::bigint as received_paisa
    from (select m.*, coalesce(m.last_handover_at, m.first_cash_at) as since from public.agent_money_all() m) a
    where a.holds_paisa > 0 and a.since is not null
      and (select me.agent_money from me)
      and a.agent_id is distinct from p_user
      and p_now - a.since > make_interval(days => (select me.cash_days from me))
  ),
  everything as (
    select * from stock
    union all select * from expiry
    union all select * from sales
    union all select * from writeoffs
    union all select * from counts
    union all select * from handovers
    union all select * from holding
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

-- ------------------------------------------------------------ Profit minus commission

create or replace function public.profit_by_product(
  p_from timestamptz,
  p_to timestamptz default null,
  p_location uuid default null,
  p_limit integer default 5
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if auth.uid() is null or not public.is_super_admin() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 50 then
    raise exception 'bad_limit';
  end if;

  with kept as (
    select s.id, s.subtotal_paisa, s.total_paisa, s.vat_paisa
    from public.sales s
    where s.cancelled_at is null
      and (p_from is null or s.created_at >= p_from)
      and (p_to is null or s.created_at < p_to)
      and (p_location is null or s.location_id = p_location)
  ),
  items as (
    select v.product_id, p.name as product_name, i.qty,
           case when k.subtotal_paisa > 0
             then i.line_paisa::numeric * (k.total_paisa - k.vat_paisa) / k.subtotal_paisa
             else 0 end as net,
           c.cost_paisa, coalesce(i.commission_paisa, 0) as commission
    from kept k
    join public.sale_items i on i.sale_id = k.id
    join public.product_variants v on v.id = i.variant_id
    join public.products p on p.id = v.product_id
    left join public.product_costs c on c.variant_id = i.variant_id
  ),
  costed as (
    select * from items where cost_paisa is not null
  ),
  per_product as (
    select product_id, product_name, sum(qty) as qty,
           round(sum(net)) as sales,
           sum(cost_paisa * qty) as cost,
           round(sum(net - cost_paisa * qty - commission)) as profit
    from costed
    group by product_id, product_name
  )
  select jsonb_build_object(
    'sales', coalesce((select round(sum(net)) from costed), 0),
    'cost', coalesce((select sum(cost_paisa * qty) from costed), 0),
    'profit', coalesce((select round(sum(net - cost_paisa * qty - commission)) from costed), 0),
    'commission', coalesce((select sum(commission) from items), 0),
    'no_cost', (select count(*) from items where cost_paisa is null),
    'top', coalesce((
      select jsonb_agg(t order by t.profit desc, t.product_name)
      from (
        select * from per_product
        order by profit desc, product_name
        limit p_limit
      ) t
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;
