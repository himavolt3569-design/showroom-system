-- T41 (Everything opens): a product's stock moves. stock_movement_list gets an
-- optional product; every call without it returns exactly what it did before.
-- Read-only: no table changes.

drop function public.stock_movement_list(integer, uuid);
create function public.stock_movement_list(p_limit integer default 50, p_location uuid default null, p_product uuid default null)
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
  where (public.has_permission('stock.view') or public.has_permission('stock.move'))
    and (p_location is null or m.location_id = p_location)
    and (p_product is null or p.id = p_product)
  order by m.created_at desc, m.id
  limit least(greatest(coalesce(p_limit, 50), 1), 500);
$$;

revoke execute on function public.stock_movement_list(integer, uuid, uuid) from public, anon;
grant execute on function public.stock_movement_list(integer, uuid, uuid) to authenticated;
