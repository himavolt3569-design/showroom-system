-- T24: the sales dashboard ("My sales"). Developer's answers, 2026-12-10
-- (tasks/todo.md T24):
--
--   * It sits at the top of the Sales page, copying the Sales Dashboard mockup.
--   * Two new permissions: "See own sales" (sales.view_own: Manager and
--     Salesman by default) and "See everyone's sales" (sales.view_all: Manager
--     by default). Super Admin sees everything, as always.
--   * Cancelled sales are left out of every total, on the day they were sold
--     (they only show as a count).
--
-- The totals are worked out here, not by loading bills into the app:
-- sales_summary(from, to, person, place, bucket).


-- ------------------------------------------------------------ Permissions

insert into public.permissions (key, group_key, sort, phase) values
  ('sales.view_own', 'sales', 164, 1),
  ('sales.view_all', 'sales', 166, 1);
insert into public.feature_switches (permission_key) values ('sales.view_own'), ('sales.view_all');
insert into public.role_permissions (role_id, permission_key, allowed)
select r.id, k.key, case k.key
    when 'sales.view_own' then r.name in ('Manager', 'Salesman')
    else r.name = 'Manager'
  end
from public.roles r
cross join (values ('sales.view_own'), ('sales.view_all')) as k (key);


-- ------------------------------------------------------------ Reading bills

-- "See everyone's sales" also reads everyone's bills (the dashboard links to
-- them). A seller still reads their own bills (receipts), as before.
drop policy "Own sales, or Cancel sales: read sales" on public.sales;
create policy "Own sales, or Cancel sales / See everyone's sales: read sales"
on public.sales for select to authenticated
using (
  sold_by = (select auth.uid())
  or (select public.has_permission('sales.cancel'))
  or (select public.has_permission('sales.view_all'))
  or (select public.is_super_admin())
);


-- ------------------------------------------------------------ The summary

-- Everything the dashboard shows for sales made from p_from (inclusive) to
-- p_to (exclusive; null = no end), by one person (null = everyone) at one
-- place (null = all). Cancelled sales are left out, and counted.
--
--   p_person null    → needs "See everyone's sales" (or Super Admin)
--   p_person = me    → needs "See own sales" (or the above)
--   p_person = other → needs "See everyone's sales" (or Super Admin)
--
-- Profit is for Super Admin only: each line's share of the bill after
-- discount and VAT, less today's cost (sales don't keep the cost they were
-- sold at). Lines whose size has no cost are left out of it and counted.
--
-- The trend is grouped by Nepal's clock (UTC+5:45, no summer time): by hour
-- (p_bucket 'hour', for "today") or by day.
create function public.sales_summary(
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
    'methods', coalesce((
      select jsonb_object_agg(method, amount)
      from (
        select pay.method, sum(pay.amount_paisa) as amount
        from kept k join public.sale_payments pay on pay.sale_id = k.id
        group by pay.method
      ) m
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

revoke execute on function public.sales_summary(timestamptz, timestamptz, uuid, uuid, text) from public, anon;
grant execute on function public.sales_summary(timestamptz, timestamptz, uuid, uuid, text) to authenticated;

comment on function public.sales_summary(timestamptz, timestamptz, uuid, uuid, text) is
  'The sales dashboard''s totals (T24): own sales with "See own sales", anyone''s with "See everyone''s sales". Cancelled sales left out.';
