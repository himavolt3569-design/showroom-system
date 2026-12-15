-- T38: sold and received are two numbers (Phase 2, step A). Design:
-- docs/superpowers/specs/2026-12-14-selling-to-shops-design.md
--
--   * Sold: bills made in the period (counter and shop), as before.
--   * Received: money that came in during the period, by way: counter sales'
--     payments, and shops' payments on the day they were paid. Money given
--     back lowers it; cancelled payments don't count. A cancelled shop bill
--     isn't sold, but its money did come in (until it is given back).
--   * sales_summary() gains 'received'; 'methods' now adds up to it.
--   * The bell's daily summary gains received_paisa; a day with shops' money
--     but no bill gets one, under the default place.


-- ------------------------------------------------------------ The summary

-- As in 20261210062506_sales_dashboard.sql, with money received.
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
  v_all boolean := public.is_super_admin() or public.has_permission('sales.view_all');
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

comment on function public.sales_summary(timestamptz, timestamptz, uuid, uuid, text) is
  'The sales dashboard''s totals (T24, T38): sold and received. Own sales with "See own sales", anyone''s with "See everyone''s sales". Cancelled sales left out.';


-- ------------------------------------------------------------ The bell

-- As in 20261210090149_stock_counts.sql, with received_paisa on the daily
-- sales summary (null on the others).
drop function public.my_alerts();
drop function public.alerts_for(uuid, timestamptz);

create function public.alerts_for(p_user uuid, p_now timestamptz)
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
      public.has_permission_for(p_user, 'stock.view') or public.has_permission_for(p_user, 'stock.move') as stock,
      public.has_permission_for(p_user, 'expiry.view') as expiry,
      public.has_permission_for(p_user, 'sales.view_all') as sales_all,
      public.has_permission_for(p_user, 'sales.view_own') as sales_own,
      public.has_permission_for(p_user, 'writeoffs.approve') as approve,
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

revoke execute on function public.alerts_for(uuid, timestamptz) from public, anon, authenticated;

create function public.my_alerts()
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
  select * from public.alerts_for(auth.uid(), now()) where auth.uid() is not null;
$$;

revoke execute on function public.my_alerts() from public, anon;
grant execute on function public.my_alerts() to authenticated;

comment on function public.my_alerts() is
  'The bell (T25, T14, T18, T38): low/out stock, expiring/expired batches with stock, daily sold and received, write-offs and counts to approve, each for those who may see it.';
