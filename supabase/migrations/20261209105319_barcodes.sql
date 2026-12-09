-- T16: barcode labels (spec "Barcodes", Q13; "Printing", Q69; client
-- questions 4 and 10; developer's answers 2026-12-09 in tasks/todo.md).
--
--   * Printer switches on company_settings: A4 sheets, 58mm and 80mm roll
--     printers. A4 and 80mm start on (client question 4). Super Admin changes
--     them on Settings → General. They only hide choices on the print pages
--     (labels now, receipts in T23); they don't guard any data.
--   * Our codes are printed on stickers, so they must never change or come
--     back: products P0001 (a sequence), sizes P0001-1 and batches P0001-1-B1
--     (the highest number so far + 1, counting deleted rows too). From here a
--     code can't be changed, not even by the owner, and these rows can't be
--     really deleted (they never were: people soft-delete them), so a number
--     is never handed out twice. Batches already refused a new code (T12).
--   * label_items(): what can be labelled, for "Print barcodes": every live
--     batch (its label carries the batch code, so a scan shows its expiry), and
--     every live size with no batches or with stock that has no batch (the size
--     code). With the selling price and MRP (never cost) and what is on hand at
--     the warehouse (the default count). Needs "Print barcodes" only: a
--     storekeeper may print labels without "See stock".


-- ------------------------------------------------------------ Printer switches

alter table public.company_settings
  add column print_a4_on boolean not null default true,
  add column print_58_on boolean not null default false,
  add column print_80_on boolean not null default true;

comment on column public.company_settings.print_a4_on is 'An A4 printer is in use: label sheets (T16), later A4 bills.';
comment on column public.company_settings.print_58_on is 'A 58mm roll printer is in use: labels (T16) and receipts (T23).';
comment on column public.company_settings.print_80_on is 'An 80mm roll printer is in use: labels (T16) and receipts (T23).';

-- Update policy (Super Admin only) and the change log are already on the table (T15).
grant update (print_a4_on, print_58_on, print_80_on) on public.company_settings to authenticated;


-- ------------------------------------------------------------ Codes are final

create function public.code_is_final()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    -- Nothing here is ever really deleted: soft delete keeps the code taken.
    raise exception 'never_deleted';
  end if;
  if new.code is distinct from old.code then
    raise exception 'code_is_final';
  end if;
  if tg_table_name = 'product_variants' then
    -- The next size's number comes from the highest one so far.
    if new.ordinal is distinct from old.ordinal then
      raise exception 'code_is_final';
    end if;
  end if;
  return new;
end;
$$;

create trigger products_code_final before update or delete on public.products
for each row execute function public.code_is_final();
create trigger product_variants_code_final before update or delete on public.product_variants
for each row execute function public.code_is_final();
-- Batches: batch_check() already refuses a new code or number; this adds the delete rule.
create trigger product_batches_code_final before delete on public.product_batches
for each row execute function public.code_is_final();


-- ------------------------------------------------------------ What can be labelled

create function public.label_items(p_location uuid default null)
returns table (
  variant_id uuid, batch_id uuid, code text,
  product_id uuid, product_code text, product_name text, size text, unit text,
  mrp_paisa bigint, price_paisa bigint, batch_no text, expires_on date, on_hand bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  with here as (
    select m.variant_id, m.batch_id, sum(m.qty)::bigint as qty
    from public.stock_movements m
    where m.location_id = coalesce(p_location, public.default_location())
    group by m.variant_id, m.batch_id
  )
  select v.id, b.id, b.code, p.id, p.code, p.name, v.size, v.unit, v.mrp_paisa, v.price_paisa,
         b.batch_no, b.expires_on, coalesce(h.qty, 0)
  from public.product_batches b
  join public.product_variants v on v.id = b.variant_id and v.deleted_at is null
  join public.products p on p.id = v.product_id and p.deleted_at is null
  left join here h on h.variant_id = b.variant_id and h.batch_id = b.id
  where b.deleted_at is null
    and public.has_permission('barcodes.print')
  union all
  select v.id, null, v.code, p.id, p.code, p.name, v.size, v.unit, v.mrp_paisa, v.price_paisa,
         null, null, coalesce(h.qty, 0)
  from public.product_variants v
  join public.products p on p.id = v.product_id and p.deleted_at is null
  left join here h on h.variant_id = v.id and h.batch_id is null
  where v.deleted_at is null
    and public.has_permission('barcodes.print')
    and (coalesce(h.qty, 0) > 0
         or not exists (select 1 from public.product_batches b where b.variant_id = v.id and b.deleted_at is null));
$$;

revoke execute on function public.label_items(uuid) from public, anon;
grant execute on function public.label_items(uuid) to authenticated;
