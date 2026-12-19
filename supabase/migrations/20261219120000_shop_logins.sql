-- T56: shop logins (Phase 2, step D). Design:
-- docs/superpowers/specs/2026-12-19-shop-logins-design.md
--
--   * A shop login is a profile with role 'shop' and the external shop it
--     belongs to (shop_id). Only the server makes it (secret key), as for staff.
--   * Shut out of the office by two rules: is_active_user() is false for it,
--     and has_permission_for() gives it only the four myshop.* switches (and
--     those only while its shop is on). Nobody else ever gets myshop.*. So every
--     table and function that already exists stays shut to it.
--   * Its own data only through the myshop_* functions below. They find the
--     shop from the login itself (my_shop()), never from what the page sends,
--     and return only what a shop may see: no cost, commission, agent or staff.
--   * Its answer to a bill ("I received it" / "Something is wrong") is a
--     record: one per bill, final. "Something is wrong" rings the office's
--     bell (kind 'shopnote') and the shop's agent's.


-- ------------------------------------------------------------ Shop logins

alter table public.profiles drop constraint profiles_role_check;
alter table public.profiles
  add constraint profiles_role_check check (role in ('super_admin', 'staff', 'shop')),
  add column shop_id uuid references public.shops (id),
  add constraint profiles_shop_check check ((role = 'shop') = (shop_id is not null));

create index profiles_shop_idx on public.profiles (shop_id) where shop_id is not null;

comment on column public.profiles.shop_id is 'For a shop login (T56): the external shop it belongs to.';

-- A shop login belongs to an external shop, for good.
create function public.profile_shop_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and (new.shop_id is distinct from old.shop_id or new.role is distinct from old.role)
     and (old.role = 'shop' or new.role = 'shop') then
    raise exception 'shop_login_fixed';
  end if;
  if new.role = 'shop' and not exists (select 1 from public.shops s where s.id = new.shop_id and s.kind = 'external') then
    raise exception 'not_external';
  end if;
  return new;
end;
$$;

revoke execute on function public.profile_shop_check() from public, anon, authenticated;

create trigger profiles_shop_check before insert or update of role, shop_id on public.profiles
for each row execute function public.profile_shop_check();


-- ------------------------------------------------------------ Who is who

-- As in 20261207132734_profiles.sql: an office login only. A shop login is never "active staff".
create or replace function public.is_active_user()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_active and p.role <> 'shop');
$$;

-- The logged-in shop login's shop, while both the login and the shop are on. Else null.
create function public.my_shop()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.shop_id
  from public.profiles p
  join public.shops s on s.id = p.shop_id
  where p.id = auth.uid() and p.role = 'shop' and p.is_active and s.is_active and s.kind = 'external';
$$;

revoke execute on function public.my_shop() from public, anon;
grant execute on function public.my_shop() to authenticated, service_role;

-- As in 20261207135401_permissions.sql, plus the shop line.
create or replace function public.has_permission_for(p_user uuid, p_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when perm.key is null then false                -- no such permission (a typo)
    when p.id is null or not p.is_active then false -- no login, or switched off
    when p.role = 'super_admin' then true
    when perm.super_admin_only then false
    -- A shop login: only myshop.*, only while its shop is on. Staff: never myshop.*.
    when (p.role = 'shop') <> (perm.key like 'myshop.%') then false
    when p.role = 'shop' and not exists (select 1 from public.shops s
                                         where s.id = p.shop_id and s.is_active and s.kind = 'external') then false
    when not coalesce(fs.is_on, true) then false
    when pp.allowed is not null then pp.allowed
    else coalesce(rp.allowed, false)
  end
  from (select 1) as one
  left join public.permissions perm on perm.key = p_key
  left join public.profiles p on p.id = p_user
  left join public.feature_switches fs on fs.permission_key = p_key
  left join public.person_permissions pp on pp.profile_id = p_user and pp.permission_key = p_key
  left join public.role_permissions rp on rp.role_id = p.role_id and rp.permission_key = p_key;
$$;


-- ------------------------------------------------------------ The Shop role and its switches

insert into public.permissions (key, group_key, sort, phase) values
  ('myshop.bills',     'myshop', 300, 2),
  ('myshop.payments',  'myshop', 310, 2),
  ('myshop.pricelist', 'myshop', 320, 2),
  ('myshop.answer',    'myshop', 330, 2);
insert into public.feature_switches (permission_key)
values ('myshop.bills'), ('myshop.payments'), ('myshop.pricelist'), ('myshop.answer');

-- The role a new shop login gets (the server picks it by is_shop, so renaming it is fine).
-- A plain insert: if a role "Shop login" already exists the migration stops, nothing is overwritten.
alter table public.roles add column is_shop boolean not null default false;
create unique index roles_one_shop on public.roles (is_shop) where is_shop;
insert into public.roles (name, sort, is_shop) values ('Shop login', 60, true);

-- The shop role: the four shop switches on, every office one off. Other roles: the shop ones off.
insert into public.role_permissions (role_id, permission_key, allowed)
select r.id, p.key, case when r.is_shop then p.key like 'myshop.%' else false end
from public.roles r
cross join public.permissions p
where not p.super_admin_only and (r.is_shop or p.key like 'myshop.%')
on conflict do nothing;


-- ------------------------------------------------------------ The shop's answer to a bill

create table public.shop_bill_answers (
  sale_id     uuid primary key references public.sales (id),
  shop_id     uuid not null references public.shops (id),
  answer      text not null check (answer in ('received', 'problem')),
  note        text check (char_length(note) between 1 and 300),
  answered_by uuid not null references public.profiles (id),
  answered_at timestamptz not null default now(),
  check ((answer = 'problem') = (note is not null))
);

comment on table public.shop_bill_answers is
  'A shop''s answer to its bill (T56): received, or something is wrong with a note. One per bill, final.';

create index shop_bill_answers_problem_idx on public.shop_bill_answers (answered_at) where answer = 'problem';

create trigger shop_bill_answers_audit after insert or update or delete on public.shop_bill_answers
for each row execute function public.audit_row('all', 'sale_id');

create function public.shop_answer_is_final()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'answer_is_final' using hint = 'A shop''s answer is never changed.';
end;
$$;

revoke execute on function public.shop_answer_is_final() from public, anon, authenticated;

create trigger shop_bill_answers_final before update or delete on public.shop_bill_answers
for each row execute function public.shop_answer_is_final();
create trigger shop_bill_answers_no_truncate before truncate on public.shop_bill_answers
for each statement execute function public.shop_answer_is_final();

-- The office reads them as it reads the bills. Written only by myshop_answer().
alter table public.shop_bill_answers enable row level security;
revoke all on public.shop_bill_answers from anon, authenticated;
grant select on public.shop_bill_answers to authenticated;

create policy shop_bill_answers_read on public.shop_bill_answers for select to authenticated
using ((select public.may_see_shop_money()) and public.may_see_shop(shop_id));


-- ------------------------------------------------------------ What a shop login reads

-- Home: who it is, what it owes, the late part, money on its account.
create function public.myshop_home()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'shop_id', s.id, 'name', s.name, 'contact_name', s.contact_name,
    'credit_on', s.credit_on, 'credit_days', s.credit_days, 'credit_limit_paisa', s.credit_limit_paisa,
    'owes_paisa', coalesce((select sum(r.still_owed) from public.shop_bill_rows(s.id) r), 0),
    'late_paisa', coalesce((select sum(r.still_owed) from public.shop_bill_rows(s.id) r
                            where public.nepal_today() > r.due_on), 0),
    'account_paisa', greatest(coalesce((select max(pl.pool_paisa) from public.shop_pools(s.id) pl), 0)
                              - coalesce((select sum(r.before_pool) from public.shop_bill_rows(s.id) r), 0), 0),
    'waiting', (select count(*) from public.sales b
                where b.shop_id = s.id and b.cancelled_at is null
                  and not exists (select 1 from public.shop_bill_answers a where a.sale_id = b.id))
  )
  from public.shops s
  where s.id = public.my_shop();
$$;

-- Its bills, newest first. Needs "See bills".
create function public.myshop_bills()
returns table (
  id uuid, code text, created_at timestamptz, total_paisa bigint, due_on date,
  still_owed_paisa bigint, late_days integer, items integer, cancelled_at timestamptz,
  answer text, answered_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select b.id, b.code, b.created_at, b.total_paisa, b.due_on,
         coalesce(r.still_owed, 0)::bigint,
         case when coalesce(r.still_owed, 0) > 0 and public.nepal_today() > r.due_on then public.nepal_today() - r.due_on else 0 end,
         (select count(*) from public.sale_items i where i.sale_id = b.id)::integer,
         b.cancelled_at, a.answer, a.answered_at
  from public.sales b
  left join public.shop_bill_rows(public.my_shop()) r on r.sale_id = b.id
  left join public.shop_bill_answers a on a.sale_id = b.id
  where b.shop_id = public.my_shop() and public.has_permission('myshop.bills')
  order by b.created_at desc;
$$;

-- One of its bills with its lines and payments, or null. Needs "See bills".
create function public.myshop_bill(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', b.id, 'code', b.code, 'created_at', b.created_at,
    'subtotal_paisa', b.subtotal_paisa, 'discount_paisa', b.discount_paisa, 'total_paisa', b.total_paisa,
    'vat_charged', b.vat_charged, 'vat_paisa', b.vat_paisa, 'from_account_paisa', b.from_account_paisa,
    'credit_days', b.credit_days, 'due_on', b.due_on, 'delivered_by', b.delivered_by,
    'customer_name', b.customer_name, 'customer_address', b.customer_address, 'customer_pan', b.customer_pan,
    'cancelled_at', b.cancelled_at, 'cancel_reason', b.cancel_reason,
    'still_owed_paisa', coalesce((select r.still_owed from public.shop_bill_rows(b.shop_id) r where r.sale_id = b.id), 0),
    'answer', a.answer, 'note', a.note, 'answered_at', a.answered_at,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
               'product_name', p.name, 'size', v.size, 'unit', v.unit, 'qty', i.qty,
               'price_paisa', i.price_paisa, 'mrp_paisa', i.mrp_paisa, 'line_paisa', i.line_paisa)
             order by i.sort)
      from public.sale_items i
      join public.product_variants v on v.id = i.variant_id
      join public.products p on p.id = v.product_id
      where i.sale_id = b.id), '[]'::jsonb),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object('paid_on', sp.paid_on, 'amount_paisa', sp.amount_paisa, 'method', sp.method)
             order by sp.created_at)
      from public.shop_payments sp
      where sp.sale_id = b.id and sp.cancelled_at is null), '[]'::jsonb)
  )
  from public.sales b
  left join public.shop_bill_answers a on a.sale_id = b.id
  where b.id = p_id and b.shop_id = public.my_shop() and public.has_permission('myshop.bills');
$$;

-- Its payments (and money given back), newest first. Needs "See payments".
create function public.myshop_payments()
returns table (
  id uuid, kind text, paid_on date, amount_paisa bigint, method text, reference text,
  bill_code text, created_at timestamptz, cancelled_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select sp.id, sp.kind, sp.paid_on, sp.amount_paisa, sp.method, sp.reference,
         b.code, sp.created_at, sp.cancelled_at
  from public.shop_payments sp
  left join public.sales b on b.id = sp.sale_id
  where sp.shop_id = public.my_shop() and public.has_permission('myshop.payments')
  order by sp.paid_on desc, sp.created_at desc;
$$;

-- The shared price list's token, only while the list is switched on. Needs "See price list".
create function public.myshop_price_token()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select l.token from public.price_list_link l
  where l.is_on and public.my_shop() is not null and public.has_permission('myshop.pricelist');
$$;

-- "I received it" (p_ok) or "Something is wrong" (with a note), once per bill.
create function public.myshop_answer(p_sale uuid, p_ok boolean, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop uuid := public.my_shop();
  v_note text := nullif(regexp_replace(btrim(coalesce(p_note, '')), '\s+', ' ', 'g'), '');
  v_bill public.sales;
  v_row public.shop_bill_answers;
begin
  if v_shop is null or not public.has_permission('myshop.answer') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  select * into v_bill from public.sales b where b.id = p_sale and b.shop_id = v_shop for update;
  if not found then
    raise exception 'not_found';
  end if;
  if v_bill.cancelled_at is not null then
    raise exception 'cancelled';
  end if;
  if p_ok is null or (not p_ok and (v_note is null or char_length(v_note) > 300)) then
    raise exception 'bad_note';
  end if;
  select * into v_row from public.shop_bill_answers a where a.sale_id = p_sale;
  if found then
    raise exception 'already_answered';
  end if;
  insert into public.shop_bill_answers (sale_id, shop_id, answer, note, answered_by)
  values (p_sale, v_shop, case when p_ok then 'received' else 'problem' end, case when p_ok then null else v_note end, auth.uid())
  returning * into v_row;
  return jsonb_build_object('answer', v_row.answer, 'answered_at', v_row.answered_at);
end;
$$;

revoke execute on function public.myshop_home() from public, anon;
revoke execute on function public.myshop_bills() from public, anon;
revoke execute on function public.myshop_bill(uuid) from public, anon;
revoke execute on function public.myshop_payments() from public, anon;
revoke execute on function public.myshop_price_token() from public, anon;
revoke execute on function public.myshop_answer(uuid, boolean, text) from public, anon;
grant execute on function public.myshop_home() to authenticated;
grant execute on function public.myshop_bills() to authenticated;
grant execute on function public.myshop_bill(uuid) to authenticated;
grant execute on function public.myshop_payments() to authenticated;
grant execute on function public.myshop_price_token() to authenticated;
grant execute on function public.myshop_answer(uuid, boolean, text) to authenticated;


-- ------------------------------------------------------------ The bell: a shop says something is wrong

-- As in 20261218120000_agent_money.sql, plus shopnotes (the shop's name in
-- location_name, its note in detail, the bill in ref_id / ref_code).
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
      public.bag_of(p_user) is null and public.has_permission_for(p_user, 'shops.manage') as shop_notes,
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
  -- T56: a shop says something is wrong with its bill. To the office, and to the shop's agent.
  shopnotes as (
    select 'shopnote:' || a.sale_id as key,
           'shopnote'::text as kind, a.answered_at as since,
           null::uuid as location_id, sh.name as location_name,
           null::uuid as variant_id, null::uuid as product_id, null::text as product_name, null::text as size, null::text as unit,
           null::bigint as on_hand, null::integer as low_stock_at,
           null::uuid as batch_id, null::text as batch_no, null::date as expires_on,
           null::date as day, null::integer as bills, b.total_paisa, null::bigint as pieces,
           b.id as ref_id, b.code as ref_code, a.note as detail, null::bigint as received_paisa
    from public.shop_bill_answers a
    join public.sales b on b.id = a.sale_id
    join public.shops sh on sh.id = a.shop_id
    where a.answer = 'problem'
      and ((select me.shop_notes from me) or (sh.agent_id = p_user and public.has_permission_for(p_user, 'shops.manage')))
      and a.answered_at <= p_now and a.answered_at > p_now - interval '30 days'
  ),
  everything as (
    select * from stock
    union all select * from expiry
    union all select * from sales
    union all select * from writeoffs
    union all select * from counts
    union all select * from handovers
    union all select * from holding
    union all select * from shopnotes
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
