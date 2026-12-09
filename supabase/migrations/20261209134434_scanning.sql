-- T17: scan with a phone camera or USB scanner to find a product.
--
--   * find_by_code(code, place): what a scanned code is. In this order: our
--     batch code (P0001-1-B1) → our size code (P0001-1) → the maker's barcode
--     (product_variants.barcode; a 12-digit UPC-A also matches its 13-digit
--     EAN-13 twin "0…" and the other way round) → our product code (P0001).
--     The code is tidied first (spaces and control characters dropped, upper
--     case). Anyone logged in may scan (developer, 2026-12-09): they see name,
--     size, prices (never cost), batches and expiry. Stock on hand only with
--     "See stock" or "Move stock". A code that belongs to a deleted row says
--     so ("deleted") instead of showing the item.
--   * set_maker_barcode(size, barcode): "Add this barcode to a size" for a
--     maker's barcode that matched nothing. Needs "Add and edit products";
--     only for a size with no barcode yet; our own codes are refused.


-- ------------------------------------------------------------ Lookup

create function public.find_by_code(p_code text, p_location uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  c text := upper(regexp_replace(coalesce(p_code, ''), '[[:space:][:cntrl:]]', '', 'g'));
  twins text[];
  loc uuid := coalesce(p_location, public.default_location());
  see_stock boolean;
  v_match text;
  v_product uuid;
  v_variant uuid;
  v_batch uuid;
  v_live boolean;
begin
  if not public.is_active_user() then
    return null;
  end if;
  if c !~ '^[0-9A-Z-]{4,40}$' then
    return jsonb_build_object('match', null, 'code', c);
  end if;

  twins := array[c];
  if c ~ '^[0-9]{12}$' then
    twins := twins || ('0' || c);
  elsif c ~ '^0[0-9]{12}$' then
    twins := twins || substr(c, 2);
  end if;

  -- 1. Our batch code.
  select b.id, b.variant_id, v.product_id, (b.deleted_at is null and v.deleted_at is null and p.deleted_at is null)
    into v_batch, v_variant, v_product, v_live
  from public.product_batches b
  join public.product_variants v on v.id = b.variant_id
  join public.products p on p.id = v.product_id
  where b.code = c;
  if found then
    v_match := 'batch';
  else
    -- 2. Our size code.
    select v.id, v.product_id, (v.deleted_at is null and p.deleted_at is null)
      into v_variant, v_product, v_live
    from public.product_variants v
    join public.products p on p.id = v.product_id
    where v.code = c;
    if found then
      v_match := 'size';
    else
      -- 3. The maker's barcode: a live size first.
      select v.id, v.product_id, (v.deleted_at is null and p.deleted_at is null)
        into v_variant, v_product, v_live
      from public.product_variants v
      join public.products p on p.id = v.product_id
      where upper(v.barcode) = any (twins)
      order by (v.deleted_at is null and p.deleted_at is null) desc, v.deleted_at desc nulls first
      limit 1;
      if found then
        v_match := 'maker';
      else
        -- 4. Our product code.
        select p.id, p.deleted_at is null into v_product, v_live
        from public.products p
        where p.code = c;
        if found then
          v_match := 'product';
        end if;
      end if;
    end if;
  end if;

  if v_match is null then
    return jsonb_build_object('match', null, 'code', c);
  end if;
  if not v_live then
    return jsonb_build_object('match', 'deleted', 'code', c,
      'product_name', (select p.name from public.products p where p.id = v_product));
  end if;

  see_stock := public.has_permission('stock.view') or public.has_permission('stock.move');

  return jsonb_build_object(
    'match', v_match,
    'code', c,
    'variant_id', v_variant,
    'batch_id', v_batch,
    'see_stock', see_stock,
    'product', (
      select jsonb_build_object('id', p.id, 'code', p.code, 'name', p.name, 'photo_path', p.photo_path,
                                'expiry_warn_days', p.expiry_warn_days)
      from public.products p where p.id = v_product
    ),
    'sizes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', v.id, 'code', v.code, 'size', v.size, 'unit', v.unit, 'pack_size', v.pack_size,
        'mrp_paisa', v.mrp_paisa, 'price_paisa', v.price_paisa, 'qty_prices', v.qty_prices, 'barcode', v.barcode,
        'on_hand', case when see_stock then (
          select coalesce(sum(m.qty), 0) from public.stock_movements m where m.variant_id = v.id and m.location_id = loc
        ) end,
        -- The earliest expiry that is still on the shelf here.
        'next_expiry', (
          select min(b.expires_on) from public.product_batches b
          where b.variant_id = v.id and b.deleted_at is null and b.expires_on is not null
            and (select coalesce(sum(m.qty), 0) from public.stock_movements m where m.batch_id = b.id and m.location_id = loc) > 0
        ),
        'batches', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', b.id, 'code', b.code, 'batch_no', b.batch_no, 'expires_on', b.expires_on, 'warranty_months', b.warranty_months,
            'qty', case when see_stock then (
              select coalesce(sum(m.qty), 0) from public.stock_movements m where m.batch_id = b.id and m.location_id = loc
            ) end
          ) order by b.expires_on nulls last, b.batch_no)
          from public.product_batches b
          where b.variant_id = v.id and b.deleted_at is null
        ), '[]'::jsonb)
      ) order by v.sort, v.ordinal)
      from public.product_variants v
      where v.product_id = v_product and v.deleted_at is null
        and (v_match = 'product' or v.id = v_variant)
    ), '[]'::jsonb)
  );
end;
$$;

revoke execute on function public.find_by_code(text, uuid) from public, anon;
grant execute on function public.find_by_code(text, uuid) to authenticated;


-- ------------------------------------------------------------ Add a maker's barcode to a size

create function public.set_maker_barcode(p_variant uuid, p_barcode text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  c text := upper(regexp_replace(coalesce(p_barcode, ''), '[[:space:][:cntrl:]]', '', 'g'));
  v public.product_variants;
begin
  if not public.has_permission('products.edit') then
    raise exception 'not_allowed';
  end if;
  if c !~ '^[0-9A-Z-]{4,40}$' then
    raise exception 'bad_barcode';
  end if;
  if c ~ '^P[0-9]{4,}(-[0-9]+(-B[0-9]+)?)?$' then
    raise exception 'our_code';
  end if;

  select vv.* into v
  from public.product_variants vv
  join public.products p on p.id = vv.product_id and p.deleted_at is null
  where vv.id = p_variant and vv.deleted_at is null
  for update of vv;
  if not found then
    raise exception 'size_deleted';
  end if;
  if v.barcode is not null then
    raise exception 'has_barcode';
  end if;
  if exists (select 1 from public.product_variants o where o.deleted_at is null and upper(o.barcode) = c) then
    raise exception 'barcode_taken';
  end if;

  update public.product_variants set barcode = c where id = p_variant;
  return c;
end;
$$;

revoke execute on function public.set_maker_barcode(uuid, text) from public, anon;
grant execute on function public.set_maker_barcode(uuid, text) to authenticated;
