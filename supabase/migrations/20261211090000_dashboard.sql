-- T20: the Super Admin dashboard (`/`). Developer's answers, 2026-12-11:
--
--   * Prem Sir sees all of it; staff see only the boxes their permissions
--     allow, never cost, profit or stock value.
--   * Profit per product is a "Top products by profit" box, Rs and % on cost,
--     plus overall profit in a number card.
--
-- Everything else the dashboard shows is already readable (sales_summary(),
-- stock, expiry, write-offs, counts). This adds the one thing that isn't:
-- profit per product, for Super Admin only.


-- ------------------------------------------------------------ Profit per product

-- Sales from p_from (inclusive) to p_to (exclusive; null = no end) at one
-- place (null = all), cancelled ones left out. Worked out as sales_summary()
-- does: each line's share of the bill after discount and VAT, less today's
-- cost × quantity (sales don't keep the cost they were sold at). Lines whose
-- size has no cost are left out of every figure and counted in no_cost.
--
--   sales / cost / profit: those lines added up (paisa), for profit % on cost
--   top: the p_limit products with the most profit (a loss is a minus profit)
create function public.profit_by_product(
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
           c.cost_paisa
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
           round(sum(net - cost_paisa * qty)) as profit
    from costed
    group by product_id, product_name
  )
  select jsonb_build_object(
    'sales', coalesce((select round(sum(net)) from costed), 0),
    'cost', coalesce((select sum(cost_paisa * qty) from costed), 0),
    'profit', coalesce((select round(sum(net - cost_paisa * qty)) from costed), 0),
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

revoke execute on function public.profit_by_product(timestamptz, timestamptz, uuid, integer) from public, anon;
grant execute on function public.profit_by_product(timestamptz, timestamptz, uuid, integer) to authenticated;

comment on function public.profit_by_product(timestamptz, timestamptz, uuid, integer) is
  'The dashboard''s profit per product (T20), at today''s cost, after discount and VAT. Super Admin only.';
