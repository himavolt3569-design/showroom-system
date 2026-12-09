-- T11: cost price, for Prem Sir only (spec "Who uses it", Q18, Q78; plan.md).
--
--   * What he paid for one unit of a size (bought Rs 50, sells at Rs 70). The
--     profit maths (Rs and % on cost) is src/lib/profit.ts.
--   * Its own table, never a column on products or product_variants, so no
--     other query, view or permission can show it. Only Super Admin may read or
--     change it (is_super_admin()); no permission key opens it, and no role or
--     per-person switch can.
--   * One row per size. Clearing a cost sets it to null; the row stays, and the
--     change log keeps every old value. Its log lines are Super Admin-only
--     (audit_row('super_admin', …)). It is not in Deleted items: a cost goes
--     with its size, which is deleted and restored on its own.
--   * Saved with the product, in one go, by save_product() below: Prem Sir's
--     form sends "cost_paisa" per size; for anyone else it is ignored.
--   * Money is whole paisa (Rs 50 = 5000).

create table public.product_costs (
  variant_id uuid primary key references public.product_variants (id),
  cost_paisa bigint check (cost_paisa > 0 and cost_paisa <= 100000000000),
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles (id) default auth.uid(),
  updated_at timestamptz not null default now()
);

comment on table public.product_costs is
  'Cost price per size (T11). Super Admin only: RLS, grants and Super Admin-only log lines.';
comment on column public.product_costs.cost_paisa is 'What one unit of the size cost him, in paisa. Null = not known.';

create trigger product_costs_touch before update on public.product_costs
for each row execute function public.touch_updated_at();

create trigger product_costs_audit after insert or update or delete on public.product_costs
for each row execute function public.audit_row('super_admin', 'variant_id');


-- Only Super Admin. Nothing is really deleted, so there is no delete at all.
alter table public.product_costs enable row level security;

revoke all on public.product_costs from anon, authenticated;
grant select on public.product_costs to authenticated;
grant insert (variant_id, cost_paisa), update (cost_paisa) on public.product_costs to authenticated;

create policy "Super Admin only: read costs"
on public.product_costs for select to authenticated
using ((select public.is_super_admin()));
create policy "Super Admin only: add costs"
on public.product_costs for insert to authenticated
with check ((select public.is_super_admin()));
create policy "Super Admin only: change costs"
on public.product_costs for update to authenticated
using ((select public.is_super_admin())) with check ((select public.is_super_admin()));


-- save_product() (T9) also saves Prem Sir's costs. Same as before, plus: for
-- Super Admin, a size with "cost_paisa" in it gets that cost (null clears it);
-- a size without the key keeps its cost. For anyone else "cost_paisa" is
-- ignored, so the function never reads or writes a cost for them.
create or replace function public.save_product(p jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_prices boolean := public.may_set_prices();
  v_costs boolean := public.is_super_admin();
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_code text;
  v_variant jsonb;
  v_kept uuid[] := '{}';
  v_vid uuid;
  v_cost bigint;
  v_sort integer := 0;
begin
  if jsonb_typeof(p -> 'variants') <> 'array' or jsonb_array_length(p -> 'variants') = 0 then
    raise exception 'no_sizes';
  end if;
  if jsonb_array_length(p -> 'variants') > 30 then
    raise exception 'bad_size';
  end if;

  if v_id is null then
    insert into public.products (name, category_id, sub_category_id, brand_id, description, commission_pct)
    values (p ->> 'name', (p ->> 'category_id')::uuid, nullif(p ->> 'sub_category_id', '')::uuid,
            nullif(p ->> 'brand_id', '')::uuid, nullif(btrim(p ->> 'description'), ''),
            case when v_prices then (p ->> 'commission_pct')::numeric end)
    returning id, code into v_id, v_code;
  else
    update public.products set
      name = p ->> 'name',
      category_id = (p ->> 'category_id')::uuid,
      sub_category_id = nullif(p ->> 'sub_category_id', '')::uuid,
      brand_id = nullif(p ->> 'brand_id', '')::uuid,
      description = nullif(btrim(p ->> 'description'), ''),
      commission_pct = case when v_prices then (p ->> 'commission_pct')::numeric else commission_pct end
    where id = v_id and deleted_at is null
    returning code into v_code;
    if not found then
      raise exception 'not_found';
    end if;

    -- Sizes that were taken off the form go first, so their names are free.
    select coalesce(array_agg((v ->> 'id')::uuid), '{}') into v_kept
    from jsonb_array_elements(p -> 'variants') v
    where nullif(v ->> 'id', '') is not null;

    update public.product_variants set deleted_at = now()
    where product_id = v_id and deleted_at is null and id <> all (v_kept);
  end if;

  for v_variant in select * from jsonb_array_elements(p -> 'variants') loop
    v_vid := nullif(v_variant ->> 'id', '')::uuid;
    if v_vid is null then
      insert into public.product_variants (product_id, size, unit, pack_size, mrp_paisa, price_paisa, qty_prices, barcode, sort)
      values (v_id, v_variant ->> 'size', coalesce(v_variant ->> 'unit', 'piece'),
              coalesce((v_variant ->> 'pack_size')::integer, 1),
              case when v_prices then (v_variant ->> 'mrp_paisa')::bigint end,
              case when v_prices then (v_variant ->> 'price_paisa')::bigint end,
              case when v_prices then coalesce(v_variant -> 'qty_prices', '[]') else '[]' end,
              v_variant ->> 'barcode', v_sort)
      returning id into v_vid;
    else
      update public.product_variants set
        size = v_variant ->> 'size',
        unit = coalesce(v_variant ->> 'unit', 'piece'),
        pack_size = coalesce((v_variant ->> 'pack_size')::integer, 1),
        mrp_paisa = case when v_prices then (v_variant ->> 'mrp_paisa')::bigint else mrp_paisa end,
        price_paisa = case when v_prices then (v_variant ->> 'price_paisa')::bigint else price_paisa end,
        qty_prices = case when v_prices then coalesce(v_variant -> 'qty_prices', '[]') else qty_prices end,
        barcode = v_variant ->> 'barcode',
        sort = v_sort
      where id = v_vid and product_id = v_id and deleted_at is null;
      if not found then
        raise exception 'not_found';
      end if;
    end if;

    -- Prem Sir's cost for this size (T11).
    if v_costs and v_variant ? 'cost_paisa' then
      v_cost := (v_variant ->> 'cost_paisa')::bigint;
      if v_cost is null then
        update public.product_costs set cost_paisa = null
        where variant_id = v_vid and cost_paisa is not null;
      else
        insert into public.product_costs (variant_id, cost_paisa)
        values (v_vid, v_cost)
        on conflict (variant_id) do update set cost_paisa = excluded.cost_paisa
        where public.product_costs.cost_paisa is distinct from excluded.cost_paisa;
      end if;
    end if;

    v_sort := v_sort + 1;
  end loop;

  return jsonb_build_object('id', v_id, 'code', v_code);
end;
$$;
