-- One company stock (client question 3, answered 2026-12-12): products belong
-- to the company, which sends goods out to shops and showrooms (Phase 2). Until
-- he has one there is a single place, so what is in stock can be sold at once.
-- Design: docs/superpowers/specs/2026-12-12-one-company-stock-design.md
--
--   * "Main warehouse" becomes "Company" and sells at the counter.
--   * The Showroom's stock moves there on one normal transfer slip, then the
--     Showroom is retired (soft-deleted: old bills and slips keep its name).
--   * Cancelling a bill from a retired place puts its items back into Company.

do $$
declare
  v_company uuid := public.default_location();
  v_showroom public.locations;
  v_slip uuid;
  v_item uuid;
  v_pile record;
  v_sort integer := 0;
begin
  select * into v_showroom from public.locations l where l.kind = 'showroom' and l.deleted_at is null;
  if v_company is null or v_showroom.id is null then
    raise exception 'Expected the Main warehouse and the Showroom.';
  end if;

  -- Both would be stuck at a retired place. Nothing is changed: finish them, then run this again.
  if exists (select 1 from public.write_offs w where w.location_id = v_showroom.id and w.status = 'pending')
     or exists (select 1 from public.stock_counts c where c.location_id = v_showroom.id and c.status in ('open', 'waiting')) then
    raise exception 'The Showroom has a write-off waiting or a stock count open. Finish it first.';
  end if;

  -- The app never deletes a size or batch that has stock, so only live ones can hold any.
  for v_pile in
    select m.variant_id, m.batch_id, sum(m.qty)::integer as qty
    from public.stock_movements m
    join public.product_variants v on v.id = m.variant_id and v.deleted_at is null
    join public.products p on p.id = v.product_id and p.deleted_at is null
    where m.location_id = v_showroom.id
    group by m.variant_id, m.batch_id
    having sum(m.qty) > 0
    order by m.variant_id, m.batch_id
  loop
    if v_slip is null then
      insert into public.stock_transfers (from_location_id, to_location_id, note)
      values (v_showroom.id, v_company, 'One company stock: the Showroom is no longer counted apart')
      returning id into v_slip;
    end if;
    insert into public.stock_transfer_items (transfer_id, variant_id, batch_id, qty, sort)
    values (v_slip, v_pile.variant_id, v_pile.batch_id, v_pile.qty, v_sort)
    returning id into v_item;
    insert into public.stock_movements (location_id, variant_id, batch_id, qty, kind, transfer_item_id)
    values (v_showroom.id, v_pile.variant_id, v_pile.batch_id, -v_pile.qty, 'transfer', v_item),
           (v_company, v_pile.variant_id, v_pile.batch_id, v_pile.qty, 'transfer', v_item);
    v_sort := v_sort + 1;
  end loop;

  update public.locations set name = 'Company', selling_on = true, vat_on = v_showroom.vat_on where id = v_company;
  update public.locations set deleted_at = now() where id = v_showroom.id;
end;
$$;


-- cancel_sale() (T23c): a bill from a retired place goes back into Company.
-- Otherwise the same.
create or replace function public.cancel_sale(p_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sale public.sales;
  v_reason text := nullif(regexp_replace(btrim(coalesce(p_reason, '')), '\s+', ' ', 'g'), '');
begin
  if not public.has_permission('sales.cancel') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if v_reason is null or char_length(v_reason) > 300 then
    raise exception 'bad_reason';
  end if;

  select * into v_sale from public.sales s where s.id = p_id for update;
  if not found then
    raise exception 'not_found';
  end if;
  if v_sale.cancelled_at is not null then
    raise exception 'already_cancelled';
  end if;

  update public.sales
  set cancelled_at = now(), cancelled_by = public.audit_actor(), cancel_reason = v_reason
  where id = p_id;

  insert into public.stock_movements (location_id, variant_id, batch_id, qty, kind, sale_item_id)
  select case when l.deleted_at is null then l.id else public.default_location() end,
         m.variant_id, m.batch_id, -sum(m.qty)::integer, 'sale', m.sale_item_id
  from public.stock_movements m
  join public.sale_items i on i.id = m.sale_item_id
  join public.locations l on l.id = m.location_id
  where i.sale_id = p_id and m.kind = 'sale'
  group by l.id, m.variant_id, m.batch_id, m.sale_item_id, i.sort
  having sum(m.qty) < 0
  order by i.sort, m.batch_id nulls last;
end;
$$;
