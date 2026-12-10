-- T23c: the receipt, the sales list and cancelling a sale. Developer's answers,
-- 2026-12-10 (tasks/todo.md T23, points 13–16):
--
--   * The receipt's top: the company's name, address, phone and PAN, typed by
--     Super Admin on Settings → General (company_settings), read by everyone.
--     Until he types them the receipt says "PasalPal" and shows no address.
--   * A discount typed as a percent is kept too (sales.discount_pct), so the
--     receipt says "Discount (10%)". save_sale() checks that the percent of
--     the subtotal, rounded to the paisa, is the Rs discount.
--   * Cancel: the whole sale only, with "Cancel sales" and a reason
--     (cancel_sale()). The stock goes back at once to the same place and the
--     same batches, as "sale" lines plus; the sale stays, marked cancelled.
--     Never refused for stock: it only adds back.


-- ------------------------------------------------------------ Company details

alter table public.company_settings
  add column company_name    text check (char_length(company_name) between 1 and 80),
  add column company_address text check (char_length(company_address) between 1 and 160),
  add column company_phone   text check (char_length(company_phone) between 1 and 60),
  add column company_pan     text check (company_pan ~ '^[0-9]{9}$');

comment on column public.company_settings.company_name is 'Printed at the top of receipts (T23c). Empty = "PasalPal".';
comment on column public.company_settings.company_address is 'Printed on receipts (T23c).';
comment on column public.company_settings.company_phone is 'Printed on receipts and shown in the side menu (T23c).';
comment on column public.company_settings.company_pan is 'The company''s 9-digit PAN / VAT number, printed on receipts (T23c).';

-- RLS already lets only Super Admin update the row.
grant update (company_name, company_address, company_phone, company_pan) on public.company_settings to authenticated;


-- ------------------------------------------------------------ Discount as a percent

alter table public.sales
  add column discount_pct numeric(5, 2) check (discount_pct > 0 and discount_pct <= 100);

comment on column public.sales.discount_pct is 'The percent typed for the discount (T23c), null when it was typed in Rs. discount_paisa is the amount.';


-- ------------------------------------------------------------ Cancelling a sale

-- Cancel a whole sale with a reason: mark it, then put every piece back where
-- it came from (the opposite of its own "sale" lines: same place, size and
-- batch, plus, tied to the same sale item). Needs "Cancel sales".
create function public.cancel_sale(p_id uuid, p_reason text)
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
  select m.location_id, m.variant_id, m.batch_id, -sum(m.qty)::integer, 'sale', m.sale_item_id
  from public.stock_movements m
  join public.sale_items i on i.id = m.sale_item_id
  where i.sale_id = p_id and m.kind = 'sale'
  group by m.location_id, m.variant_id, m.batch_id, m.sale_item_id, i.sort
  having sum(m.qty) < 0
  order by i.sort, m.batch_id nulls last;
end;
$$;

revoke execute on function public.cancel_sale(uuid, text) from public, anon;
grant execute on function public.cancel_sale(uuid, text) to authenticated;


-- ------------------------------------------------------------ Saving a sale (now with the percent)

-- Sell at the counter, in one go: the sale, its items, its payments and the
-- "sale" ledger lines. Works out every price, total and batch itself.
-- p: {"location_id", "discount_paisa"?, "discount_pct"?, "expected_total_paisa",
--     "customer_name"?, "customer_phone"?, "note"?,
--     "lines": [{"variant_id", "qty", "typed_price_paisa"?, "expired_reason"?,
--                "batches"?: [{"batch_id", "qty"}]  (scanned batch labels, sold first)}],
--     "payments": [{"method", "amount_paisa"}], "cash_received_paisa"?}
-- Returns {"id", "code", "total_paisa", "change_paisa"}.
create or replace function public.save_sale(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_place public.locations;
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
  v_typed bigint;
  v_reason text;
  v_allow boolean;
  v_price jsonb;
  v_line_total bigint;
  v_subtotal bigint := 0;
  v_discount bigint;
  v_pct numeric;
  v_total bigint;
  v_vat_on boolean;
  v_pay jsonb;
  v_paid bigint := 0;
  v_cash bigint := 0;
  v_received bigint;
  v_change bigint;
  v_name text := nullif(regexp_replace(btrim(coalesce(p ->> 'customer_name', '')), '\s+', ' ', 'g'), '');
  v_phone text := nullif(regexp_replace(btrim(coalesce(p ->> 'customer_phone', '')), '\s+', ' ', 'g'), '');
  v_note text := nullif(regexp_replace(btrim(coalesce(p ->> 'note', '')), '\s+', ' ', 'g'), '');
  v_id uuid;
  v_code text;
  v_item_id uuid;
  v_plan jsonb;
  v_sort integer := 0;
begin
  if not public.has_permission('sales.create') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;

  select * into v_place from public.locations l where l.id = nullif(p ->> 'location_id', '')::uuid and l.deleted_at is null;
  if not found then
    raise exception 'location_deleted';
  end if;
  if not v_place.selling_on then
    raise exception 'selling_off';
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

  -- Pass 1: check every line, price it and pick its piles, before a bill
  -- number is used. Each size is locked, so its stock can't change meanwhile.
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
    if v_variant.price_paisa is null then
      raise exception 'no_price';
    end if;

    -- A typed price: only with "Give discounts", never above MRP.
    v_typed := null;
    if v_line ? 'typed_price_paisa' and jsonb_typeof(v_line -> 'typed_price_paisa') <> 'null' then
      if jsonb_typeof(v_line -> 'typed_price_paisa') <> 'number' or (v_line ->> 'typed_price_paisa') !~ '^\d+$'
         or (v_line ->> 'typed_price_paisa')::bigint not between 1 and 100000000000 then
        raise exception 'bad_price';
      end if;
      if not public.has_permission('discounts.give') then
        raise exception 'no_price_change' using errcode = '42501';
      end if;
      v_typed := (v_line ->> 'typed_price_paisa')::bigint;
      if v_variant.mrp_paisa is not null and v_typed > v_variant.mrp_paisa then
        raise exception 'over_mrp';
      end if;
      v_price := jsonb_build_object('total', v_typed * v_qty,
        'parts', jsonb_build_array(jsonb_build_object('qty', 1, 'count', v_qty, 'price', v_typed)));
    else
      v_price := public.best_price(v_qty, v_variant.price_paisa, v_variant.qty_prices, v_variant.mrp_paisa);
    end if;
    v_line_total := (v_price ->> 'total')::bigint;

    -- Expired stock: only with "Sell expired stock" and a reason.
    v_reason := nullif(regexp_replace(btrim(coalesce(v_line ->> 'expired_reason', '')), '\s+', ' ', 'g'), '');
    if v_reason is not null and char_length(v_reason) > 300 then
      raise exception 'bad_reason';
    end if;
    if v_reason is not null and not public.has_permission('sales.expired') then
      raise exception 'no_expired' using errcode = '42501';
    end if;
    v_allow := v_reason is not null;

    -- Piles: the scanned batches first, then first-expiring first, then
    -- undated batches (oldest first), then stock with no batch.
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
      if v_pile.expires_on is not null and v_pile.expires_on < v_today and not v_allow then
        raise exception 'expired';
      end if;
      v_n := least((v_pin ->> 'qty')::integer, v_need);
      select coalesce(sum(m.qty), 0) - coalesce((v_taken ->> v_pile.id::text)::bigint, 0) into v_left
      from public.stock_movements m
      where m.location_id = v_place.id and m.variant_id = v_variant.id and m.batch_id = v_pile.id;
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
      where m.location_id = v_place.id and m.variant_id = v_variant.id
      group by m.batch_id, b.expires_on, b.code
      having sum(m.qty) > 0
      order by (m.batch_id is null), b.expires_on nulls last, coalesce(substring(b.code from '-B(\d+)$')::integer, 0)
    loop
      exit when v_need = 0;
      continue when not v_allow and v_pile.expires_on is not null and v_pile.expires_on < v_today;
      v_left := v_pile.qty - coalesce((v_taken ->> coalesce(v_pile.batch_id::text, 'none'))::bigint, 0);
      v_n := least(v_left, v_need)::integer;
      if v_n > 0 then
        v_taken := jsonb_set(v_taken, array[coalesce(v_pile.batch_id::text, 'none')],
          to_jsonb(coalesce((v_taken ->> coalesce(v_pile.batch_id::text, 'none'))::bigint, 0) + v_n));
        -- The same pile twice (scanned, then first-expiring) adds to its pick.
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
             coalesce(sum(s.qty) filter (where v_allow or s.expires_on is null or s.expires_on >= v_today), 0)
      into v_all, v_usable
      from (
        select sum(m.qty) as qty, b.expires_on
        from public.stock_movements m
        left join public.product_batches b on b.id = m.batch_id
        where m.location_id = v_place.id and m.variant_id = v_variant.id
        group by m.batch_id, b.expires_on
        having sum(m.qty) > 0
      ) s;
      if v_usable = 0 and v_all > 0 then
        raise exception 'expired';
      end if;
      raise exception 'not_enough' using detail = v_usable::text;
    end if;

    v_subtotal := v_subtotal + v_line_total;
    v_plans := v_plans || jsonb_build_array(jsonb_build_object(
      'variant_id', v_variant.id, 'qty', v_qty, 'price', v_variant.price_paisa, 'typed', v_typed,
      'sets', v_price -> 'parts', 'line', v_line_total, 'reason', v_reason, 'picks', v_picks));
  end loop;

  -- The bill: one Rs discount, only with "Give discounts".
  if p ? 'discount_paisa' and jsonb_typeof(p -> 'discount_paisa') <> 'null'
     and (jsonb_typeof(p -> 'discount_paisa') <> 'number' or (p ->> 'discount_paisa') !~ '^\d+$') then
    raise exception 'bad_discount';
  end if;
  v_discount := coalesce((p ->> 'discount_paisa')::bigint, 0);
  if v_discount > 0 and not public.has_permission('discounts.give') then
    raise exception 'no_discount' using errcode = '42501';
  end if;
  if v_discount > v_subtotal then
    raise exception 'bad_discount';
  end if;
  v_total := v_subtotal - v_discount;
  if jsonb_typeof(p -> 'expected_total_paisa') <> 'number' or (p ->> 'expected_total_paisa')::numeric <> v_total then
    raise exception 'price_changed' using detail = v_total::text;
  end if;

  -- A discount typed as a percent (T23c): that percent of the subtotal,
  -- rounded to the paisa, must be the Rs discount.
  v_pct := null;
  if p ? 'discount_pct' and jsonb_typeof(p -> 'discount_pct') <> 'null' then
    if jsonb_typeof(p -> 'discount_pct') <> 'number' or (p ->> 'discount_pct') !~ '^\d{1,3}(\.\d{1,2})?$'
       or (p ->> 'discount_pct')::numeric not between 0.01 and 100 then
      raise exception 'bad_discount';
    end if;
    v_pct := (p ->> 'discount_pct')::numeric;
    if round(v_subtotal * v_pct / 100) <> v_discount then
      raise exception 'bad_discount';
    end if;
    if v_discount = 0 then
      v_pct := null;
    end if;
  end if;

  -- Payments: one part per method, adding up to the total.
  if jsonb_typeof(coalesce(p -> 'payments', '[]'::jsonb)) <> 'array' then
    raise exception 'bad_payments';
  end if;
  for v_pay in select * from jsonb_array_elements(coalesce(p -> 'payments', '[]'::jsonb)) loop
    if coalesce(v_pay ->> 'method', '') not in ('cash', 'esewa', 'khalti', 'bank')
       or jsonb_typeof(v_pay -> 'amount_paisa') <> 'number' or (v_pay ->> 'amount_paisa') !~ '^\d+$'
       or (v_pay ->> 'amount_paisa')::bigint < 1 then
      raise exception 'bad_payments';
    end if;
    v_paid := v_paid + (v_pay ->> 'amount_paisa')::bigint;
    if v_pay ->> 'method' = 'cash' then
      v_cash := (v_pay ->> 'amount_paisa')::bigint;
    end if;
  end loop;
  if (select count(distinct e ->> 'method') from jsonb_array_elements(coalesce(p -> 'payments', '[]'::jsonb)) e)
     <> jsonb_array_length(coalesce(p -> 'payments', '[]'::jsonb)) then
    raise exception 'bad_payments';
  end if;
  if v_paid <> v_total then
    raise exception 'not_paid' using detail = (v_total - v_paid)::text;
  end if;

  v_received := null;
  if p ? 'cash_received_paisa' and jsonb_typeof(p -> 'cash_received_paisa') <> 'null' then
    if jsonb_typeof(p -> 'cash_received_paisa') <> 'number' or (p ->> 'cash_received_paisa') !~ '^\d+$' or v_cash = 0 then
      raise exception 'bad_payments';
    end if;
    v_received := (p ->> 'cash_received_paisa')::bigint;
    if v_received < v_cash then
      raise exception 'cash_short' using detail = (v_cash - v_received)::text;
    end if;
  end if;
  v_change := coalesce(v_received, v_cash) - v_cash;

  if v_name is not null and char_length(v_name) > 80 then
    raise exception 'bad_customer';
  end if;
  if v_phone is not null and (v_phone !~ '^\+?[0-9][0-9 -]{4,18}[0-9]$' or char_length(regexp_replace(v_phone, '\D', '', 'g')) < 6) then
    raise exception 'bad_customer';
  end if;
  if v_note is not null and char_length(v_note) > 300 then
    raise exception 'bad_note';
  end if;

  v_vat_on := v_place.vat_on and coalesce((select s.sales_vat_on from public.company_settings s limit 1), false);

  -- Pass 2: write it all.
  insert into public.sales (location_id, subtotal_paisa, discount_paisa, discount_pct, total_paisa, vat_charged, vat_paisa,
                            cash_received_paisa, change_paisa, customer_name, customer_phone, note, sold_by)
  values (v_place.id, v_subtotal, v_discount, v_pct, v_total, v_vat_on,
          case when v_vat_on then round(v_total * 13 / 113.0)::bigint else 0 end,
          v_received, v_change, v_name, v_phone, v_note, public.audit_actor())
  returning id, code into v_id, v_code;

  for v_plan in select * from jsonb_array_elements(v_plans) loop
    insert into public.sale_items (sale_id, variant_id, qty, price_paisa, typed_price_paisa, sets_used, line_paisa, expired_reason, sort)
    values (v_id, (v_plan ->> 'variant_id')::uuid, (v_plan ->> 'qty')::integer, (v_plan ->> 'price')::bigint,
            (v_plan ->> 'typed')::bigint, v_plan -> 'sets', (v_plan ->> 'line')::bigint, v_plan ->> 'reason', v_sort)
    returning id into v_item_id;

    -- stock_movement_check() checks each pile again, with the size locked.
    for v_pick in select * from jsonb_array_elements(v_plan -> 'picks') loop
      insert into public.stock_movements (location_id, variant_id, batch_id, qty, kind, sale_item_id)
      values (v_place.id, (v_plan ->> 'variant_id')::uuid, nullif(v_pick ->> 'batch_id', '')::uuid,
              -(v_pick ->> 'qty')::integer, 'sale', v_item_id);
    end loop;
    v_sort := v_sort + 1;
  end loop;

  insert into public.sale_payments (sale_id, method, amount_paisa)
  select v_id, e ->> 'method', (e ->> 'amount_paisa')::bigint
  from jsonb_array_elements(coalesce(p -> 'payments', '[]'::jsonb)) e;

  return jsonb_build_object('id', v_id, 'code', v_code, 'total_paisa', v_total, 'change_paisa', v_change);
end;
$$;
