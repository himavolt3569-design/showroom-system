-- T25: alerts in the bell. Developer's answers, 2026-12-10 (tasks/todo.md T25):
--
--   * Four kinds in Phase 1: low stock and out of stock at a place (every
--     place: warehouse and showroom), batches expiring soon or expired that
--     still have stock, and a daily sales summary.
--   * Low, out and expiry alerts are states, not events: they vanish by
--     themselves once fixed. A size going low shows one alert (not one per
--     sale); if it goes low again later, that is a new alert.
--   * Daily sales summaries stay in the bell for 30 days. Prem Sir chooses
--     when a day's summary appears (company_settings.sales_alert_at): empty =
--     the next morning, or a time of day (e.g. 20:00), after which today's
--     summary shows (and counts later sales too). No scheduled job: the bell
--     works it out when it is read.
--   * Who sees what: stock alerts with "See stock" or "Move stock"; expiry
--     alerts with "See expiry alerts"; each place's day with "See everyone's
--     sales" (and Super Admin); a seller with only "See own sales" gets a
--     summary of their own day. Never cost or profit.
--   * Read/unread per person (alert_reads), "Mark all read".
--
-- stock_alerts keeps, per place and size, whether it is low or out and since
-- when, so "since" is the moment it went low. It is kept by triggers on the
-- ledger and on "Low stock at"; nobody writes it by hand. Neither table is in
-- the change log: both are worked out from logged rows (the ledger, the
-- sizes), and reading an alert changes nothing in the business.


-- ------------------------------------------------------------ The summary time

alter table public.company_settings add column sales_alert_at time;
comment on column public.company_settings.sales_alert_at is
  'When a day''s sales summary appears in the bell (T25): empty = the next morning; else this time of day, Nepal time.';
grant update (sales_alert_at) on public.company_settings to authenticated;


-- ------------------------------------------------------------ Low and out of stock

create table public.stock_alerts (
  location_id uuid not null references public.locations (id),
  variant_id  uuid not null references public.product_variants (id),
  state       text not null check (state in ('low', 'out')),
  since       timestamptz not null,
  primary key (location_id, variant_id)
);

comment on table public.stock_alerts is
  'Sizes low or out of stock at a place, and since when (T25). Kept by triggers; read through my_alerts().';

create index stock_alerts_variant_idx on public.stock_alerts (variant_id);

alter table public.stock_alerts enable row level security;
revoke all on public.stock_alerts from anon, authenticated;

-- Works out one place's size again: out (0 or less), low (at or below its
-- "Low stock at"), or fine (the row goes). "since" changes only when the state does.
create function public.refresh_stock_alert(p_location uuid, p_variant uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_on_hand bigint;
  v_level integer;
  v_state text;
begin
  select coalesce(sum(m.qty), 0) into v_on_hand
  from public.stock_movements m
  where m.location_id = p_location and m.variant_id = p_variant;
  select v.low_stock_at into v_level from public.product_variants v where v.id = p_variant;

  v_state := case when v_on_hand <= 0 then 'out' when v_on_hand <= coalesce(v_level, 0) then 'low' end;

  if v_state is null then
    delete from public.stock_alerts a where a.location_id = p_location and a.variant_id = p_variant;
  else
    insert into public.stock_alerts as a (location_id, variant_id, state, since)
    values (p_location, p_variant, v_state, clock_timestamp())
    on conflict (location_id, variant_id) do update
      set state = excluded.state, since = excluded.since
      where a.state <> excluded.state;
  end if;
end;
$$;

revoke execute on function public.refresh_stock_alert(uuid, uuid) from public, anon, authenticated;

create function public.stock_alert_after_move()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.refresh_stock_alert(new.location_id, new.variant_id);
  return null;
end;
$$;

revoke execute on function public.stock_alert_after_move() from public, anon, authenticated;

create trigger stock_movements_alert after insert on public.stock_movements
for each row execute function public.stock_alert_after_move();

-- A new "Low stock at": every place that has had this size works it out again.
create function public.stock_alert_after_level()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_location uuid;
begin
  for v_location in
    select distinct m.location_id from public.stock_movements m where m.variant_id = new.id
  loop
    perform public.refresh_stock_alert(v_location, new.id);
  end loop;
  return null;
end;
$$;

revoke execute on function public.stock_alert_after_level() from public, anon, authenticated;

create trigger product_variants_alert after update of low_stock_at on public.product_variants
for each row when (old.low_stock_at is distinct from new.low_stock_at)
execute function public.stock_alert_after_level();

-- What is low or out today, since the last line at that place.
insert into public.stock_alerts (location_id, variant_id, state, since)
select h.location_id, h.variant_id, case when h.qty <= 0 then 'out' else 'low' end, h.last_at
from (
  select m.location_id, m.variant_id, sum(m.qty) as qty, max(m.created_at) as last_at
  from public.stock_movements m
  group by m.location_id, m.variant_id
) h
join public.product_variants v on v.id = h.variant_id
where h.qty <= v.low_stock_at or h.qty <= 0;


-- ------------------------------------------------------------ Read / unread

create table public.alert_reads (
  profile_id uuid not null default auth.uid() references public.profiles (id),
  alert_key  text not null check (char_length(alert_key) between 1 and 200),
  read_at    timestamptz not null default now(),
  primary key (profile_id, alert_key)
);

comment on table public.alert_reads is 'Which alerts each person has read (T25). Own rows only.';

alter table public.alert_reads enable row level security;
revoke all on public.alert_reads from anon, authenticated;
grant select, insert (alert_key) on public.alert_reads to authenticated;

create policy "Own rows: read alert reads"
on public.alert_reads for select to authenticated
using (profile_id = (select auth.uid()));
create policy "Own rows: mark alerts read"
on public.alert_reads for insert to authenticated
with check (profile_id = (select auth.uid()) and (select public.is_active_user()));

-- Marks alerts read for the caller (already read ones are left as they are).
create function public.mark_alerts_read(p_keys text[])
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_count integer;
begin
  if auth.uid() is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_keys is null or cardinality(p_keys) > 1000 then
    raise exception 'bad_keys';
  end if;
  insert into public.alert_reads (alert_key)
  select distinct k from unnest(p_keys) as k where k is not null
  on conflict (profile_id, alert_key) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke execute on function public.mark_alerts_read(text[]) from public, anon;
grant execute on function public.mark_alerts_read(text[]) to authenticated;


-- ------------------------------------------------------------ The alerts

-- Every alert one person may see at one moment, newest first. Keys:
--   stock:<low|out>:<place>:<size>:<since, µs>   (a new key each time it goes low again)
--   expiry:<soon|expired>:<batch>
--   sales:<place>:<day>       (a place's whole day)
--   mysales:<place>:<day>     (a seller's own day)
-- Not for the app: my_alerts() calls it for the caller, now. The checks call it
-- with a chosen moment.
create function public.alerts_for(p_user uuid, p_now timestamptz)
returns table (
  key text, kind text, since timestamptz, is_read boolean,
  location_id uuid, location_name text,
  variant_id uuid, product_id uuid, product_name text, size text, unit text,
  on_hand bigint, low_stock_at integer,
  batch_id uuid, batch_no text, expires_on date,
  day date, bills integer, total_paisa bigint, pieces bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select
      public.has_permission_for(p_user, 'stock.view') or public.has_permission_for(p_user, 'stock.move') as stock,
      public.has_permission_for(p_user, 'expiry.view') as expiry,
      public.has_permission_for(p_user, 'sales.view_all') as sales_all,
      public.has_permission_for(p_user, 'sales.view_own') as sales_own,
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
           null::date as day, null::integer as bills, null::bigint as total_paisa, null::bigint as pieces
    from public.stock_alerts a
    join public.locations l on l.id = a.location_id and l.deleted_at is null
    join public.product_variants v on v.id = a.variant_id and v.deleted_at is null
    join public.products p on p.id = v.product_id and p.deleted_at is null
    where (select me.stock from me)
  ),
  batches as (
    select b.id, b.batch_no, b.expires_on, v.id as variant_id, v.size, v.unit,
           p.id as product_id, p.name as product_name, p.expiry_warn_days,
           (select coalesce(sum(m.qty), 0) from public.stock_movements m where m.batch_id = b.id)::bigint as on_hand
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
           null::date as day, null::integer as bills, null::bigint as total_paisa, null::bigint as pieces
    from batches x
    cross join lateral (
      select case when x.expires_on < (select me.today from me) then 'expired' else 'soon' end as kind
    ) k
    where x.on_hand > 0
  ),
  sold as (
    select s.location_id, (s.created_at at time zone 'Asia/Kathmandu')::date as day, s.total_paisa,
           (select coalesce(sum(i.qty), 0) from public.sale_items i where i.sale_id = s.id) as pieces
    from public.sales s, me
    where s.cancelled_at is null
      and s.created_at >= ((me.today - 31)::timestamp at time zone 'Asia/Kathmandu')
      and s.created_at <= p_now
      and (me.sales_all or (me.sales_own and s.sold_by = p_user))
  ),
  sales_days as (
    select d.location_id, d.day, count(*)::integer as bills, sum(d.total_paisa)::bigint as total_paisa,
           sum(d.pieces)::bigint as pieces,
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
           d.day, d.bills, d.total_paisa, d.pieces
    from sales_days d
    cross join me
    join public.locations l on l.id = d.location_id
    where d.since <= p_now and d.day >= me.today - 30
  ),
  everything as (
    select * from stock
    union all select * from expiry
    union all select * from sales
  )
  select e.key, e.kind, e.since,
         exists (select 1 from public.alert_reads r where r.profile_id = p_user and r.alert_key = e.key),
         e.location_id, e.location_name,
         e.variant_id, e.product_id, e.product_name, e.size, e.unit,
         e.on_hand, e.low_stock_at,
         e.batch_id, e.batch_no, e.expires_on,
         e.day, e.bills, e.total_paisa, e.pieces
  from everything e
  order by e.since desc, e.key;
$$;

revoke execute on function public.alerts_for(uuid, timestamptz) from public, anon, authenticated;

-- The bell: the caller's alerts, now.
create function public.my_alerts()
returns table (
  key text, kind text, since timestamptz, is_read boolean,
  location_id uuid, location_name text,
  variant_id uuid, product_id uuid, product_name text, size text, unit text,
  on_hand bigint, low_stock_at integer,
  batch_id uuid, batch_no text, expires_on date,
  day date, bills integer, total_paisa bigint, pieces bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  select * from public.alerts_for(auth.uid(), now()) where auth.uid() is not null;
$$;

revoke execute on function public.my_alerts() from public, anon;
grant execute on function public.my_alerts() to authenticated;

comment on function public.my_alerts() is
  'The bell (T25): low/out stock, expiring/expired batches with stock, daily sales summaries, each for those who may see it.';
