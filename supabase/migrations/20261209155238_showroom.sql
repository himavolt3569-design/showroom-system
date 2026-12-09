-- T23a: the showroom as a place of its own, stock transfers, and the switches
-- the counter (T23b) needs. Developer's answers, 2026-12-09 (tasks/todo.md T23):
--
--   * A second place, "Showroom" (kind showroom). Prem Sir hasn't said yet
--     whether the showroom has its own stock (client question 3); until he
--     does, it does: goods go warehouse → showroom on a transfer slip.
--   * Transfer slips (code TR0001…, never restart): from a place, to another,
--     one or more piles (size + batch, or "no batch"). Each item is two ledger
--     lines of kind "transfer": − at the "from" place, + at the "to" place,
--     same batch. Needs "Move stock"; refused with not_enough like a stock
--     out. Slips are final, like the ledger: a mistake is fixed by sending the
--     goods back on a new slip.
--   * Each place has a selling switch (selling_on: it sells at the counter)
--     and a VAT switch (vat_on). The company has a VAT-on-sales switch
--     (company_settings.sales_vat_on, default off). VAT is charged only where
--     both are on (T23b). Super Admin changes them all.
--   * Stock out gets the reason "Sold", only at a place that doesn't sell at
--     the counter ("use_counter" otherwise). "Sent to showroom" is now a
--     transfer, so new stock outs can't use it ("use_transfer"); old lines keep it.
--   * The counter's permissions move to Phase 1: "Make sales", "Cancel sales",
--     "Give discounts", and a new one, "Sell expired stock" (nobody by default).
--   * Places can be read by anyone logged in (the counter and Settings need
--     their names); still no new places from the app.


-- ------------------------------------------------------------ Permissions

update public.permissions set phase = 1 where key in ('sales.create', 'sales.cancel', 'discounts.give');

insert into public.permissions (key, group_key, sort, phase) values ('sales.expired', 'sales', 185, 1);
insert into public.feature_switches (permission_key) values ('sales.expired');
insert into public.role_permissions (role_id, permission_key, allowed)
select r.id, 'sales.expired', false from public.roles r;


-- ------------------------------------------------------------ Switches

alter table public.company_settings add column sales_vat_on boolean not null default false;
comment on column public.company_settings.sales_vat_on is 'VAT on sales is in use; each place then has its own switch (T23).';
grant update (sales_vat_on) on public.company_settings to authenticated;

alter table public.locations
  add column selling_on boolean not null default false,
  add column vat_on     boolean not null default true;

comment on column public.locations.selling_on is 'This place sells at the counter (T23). Off: staff take sold goods out by hand with the reason "Sold".';
comment on column public.locations.vat_on is 'This place charges VAT on sales, while company_settings.sales_vat_on is on (T23).';

insert into public.locations (name, kind, selling_on) values ('Showroom', 'showroom', true);

grant update (selling_on, vat_on) on public.locations to authenticated;

drop policy "See or move stock: read places" on public.locations;
create policy "Everyone logged in: read places"
on public.locations for select to authenticated using ((select public.is_active_user()));
create policy "Super Admin only: switch places"
on public.locations for update to authenticated
using ((select public.is_super_admin())) with check ((select public.is_super_admin()));


-- ------------------------------------------------------------ Transfer slips

create sequence public.stock_transfer_code_seq;

create table public.stock_transfers (
  id               uuid primary key default gen_random_uuid(),
  code             text not null unique default ('TR' || lpad(nextval('public.stock_transfer_code_seq')::text, 4, '0')),
  from_location_id uuid not null references public.locations (id),
  to_location_id   uuid not null references public.locations (id),
  note             text check (char_length(note) between 1 and 300),
  created_at       timestamptz not null default now(),
  created_by       uuid references public.profiles (id),
  check (from_location_id <> to_location_id)
);

comment on table public.stock_transfers is 'Transfer slips (T23): stock sent from one place to another. Final, like the ledger.';

create index stock_transfers_at_idx on public.stock_transfers (created_at desc);

create table public.stock_transfer_items (
  id          uuid primary key default gen_random_uuid(),
  transfer_id uuid not null references public.stock_transfers (id),
  variant_id  uuid not null references public.product_variants (id),
  batch_id    uuid references public.product_batches (id),
  qty         integer not null check (qty between 1 and 1000000),
  sort        integer not null default 0
);

create index stock_transfer_items_transfer_idx on public.stock_transfer_items (transfer_id, sort);

create trigger stock_transfers_audit after insert or update or delete on public.stock_transfers
for each row execute function public.audit_row('all', 'id');
create trigger stock_transfer_items_audit after insert or update or delete on public.stock_transfer_items
for each row execute function public.audit_row('all', 'id');

-- Never changed or removed, by anyone (the ledger's own rule).
create trigger stock_transfers_final before update or delete on public.stock_transfers
for each row execute function public.stock_ledger_is_final();
create trigger stock_transfer_items_final before update or delete on public.stock_transfer_items
for each row execute function public.stock_ledger_is_final();
create trigger stock_transfers_no_truncate before truncate on public.stock_transfers
for each statement execute function public.stock_ledger_is_final();
create trigger stock_transfer_items_no_truncate before truncate on public.stock_transfer_items
for each statement execute function public.stock_ledger_is_final();

-- Read with "See stock" or "Move stock"; written only by transfer_stock().
alter table public.stock_transfers enable row level security;
alter table public.stock_transfer_items enable row level security;
revoke all on public.stock_transfers, public.stock_transfer_items from anon, authenticated;
grant select on public.stock_transfers, public.stock_transfer_items to authenticated;

create policy "See or move stock: read transfers"
on public.stock_transfers for select to authenticated
using ((select public.has_permission('stock.view')) or (select public.has_permission('stock.move')));
create policy "See or move stock: read transfer items"
on public.stock_transfer_items for select to authenticated
using ((select public.has_permission('stock.view')) or (select public.has_permission('stock.move')));


-- ------------------------------------------------------------ The stock ledger

-- A new kind of line's link: "transfer" lines point at their slip item.
alter table public.stock_movements
  add column transfer_item_id uuid references public.stock_transfer_items (id);
alter table public.stock_movements add constraint stock_movements_transfer_check
  check ((kind = 'transfer') = (transfer_item_id is not null) and (kind <> 'transfer' or reason is null));

create index stock_movements_transfer_idx on public.stock_movements (transfer_item_id) where transfer_item_id is not null;

comment on column public.stock_movements.transfer_item_id is 'For kind "transfer": the transfer slip item this line came from (T23).';

-- The new reason "Sold".
alter table public.stock_movements drop constraint stock_movements_reason_check;
alter table public.stock_movements add constraint stock_movements_reason_check
  check (reason in ('showroom', 'given', 'sold', 'other'));

-- stock_movement_check() (T15): plus the reasons' rules. Otherwise the same.
create or replace function public.stock_movement_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_variant public.product_variants;
  v_batch public.product_batches;
  v_have bigint;
begin
  new.note := nullif(regexp_replace(btrim(coalesce(new.note, '')), '\s+', ' ', 'g'), '');
  new.created_at := clock_timestamp();
  new.created_by := public.audit_actor();

  -- Lock the size: lines for it are added one at a time, and it can't be
  -- deleted while one is being added.
  select * into v_variant from public.product_variants v where v.id = new.variant_id for no key update;
  if not found or v_variant.deleted_at is not null
     or exists (select 1 from public.products p where p.id = v_variant.product_id and p.deleted_at is not null) then
    raise exception 'size_deleted';
  end if;

  if not exists (select 1 from public.locations l where l.id = new.location_id and l.deleted_at is null) then
    raise exception 'location_deleted';
  end if;

  -- "Sent to showroom" is a transfer now (T23); "Sold" by hand only where the
  -- counter isn't used.
  if new.reason = 'showroom' then
    raise exception 'use_transfer';
  end if;
  if new.reason = 'sold' and exists (select 1 from public.locations l where l.id = new.location_id and l.selling_on) then
    raise exception 'use_counter';
  end if;

  if new.batch_id is not null then
    select * into v_batch from public.product_batches b where b.id = new.batch_id;
    if not found or v_batch.variant_id <> new.variant_id then
      raise exception 'batch_mismatch';
    end if;
    if v_batch.deleted_at is not null and new.qty > 0 then
      raise exception 'batch_deleted';
    end if;
  elsif new.kind in ('in', 'purchase') and new.qty > 0 and exists (
    select 1 from public.product_batches b
    where b.variant_id = new.variant_id and b.deleted_at is null and b.expires_on is not null
  ) then
    raise exception 'batch_needed';
  end if;

  if new.qty < 0 then
    select coalesce(sum(m.qty), 0) into v_have
    from public.stock_movements m
    where m.location_id = new.location_id and m.variant_id = new.variant_id
      and m.batch_id is not distinct from new.batch_id;
    if v_have + new.qty < 0 then
      raise exception 'not_enough' using detail = v_have::text;
    end if;
  end if;

  return new;
end;
$$;


-- ------------------------------------------------------------ Writing

-- Send stock from one place to another, in one go.
-- p: {"from_location_id", "to_location_id", "note"?,
--     "items": [{"variant_id", "batch_id"? (null = the pile with no batch), "qty"}]}
-- Returns {"id", "code"}.
create function public.transfer_stock(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_from uuid := nullif(p ->> 'from_location_id', '')::uuid;
  v_to uuid := nullif(p ->> 'to_location_id', '')::uuid;
  v_items jsonb := p -> 'items';
  v_item jsonb;
  v_need record;
  v_have bigint;
  v_id uuid;
  v_code text;
  v_item_id uuid;
  v_variant uuid;
  v_batch uuid;
  v_qty integer;
  v_sort integer := 0;
begin
  if not public.has_permission('stock.move') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if v_from is null or v_to is null then
    raise exception 'no_place';
  end if;
  if v_from = v_to then
    raise exception 'same_place';
  end if;
  if (select count(*) from public.locations l where l.id in (v_from, v_to) and l.deleted_at is null) <> 2 then
    raise exception 'location_deleted';
  end if;

  if jsonb_typeof(v_items) <> 'array' or jsonb_array_length(v_items) = 0 then
    raise exception 'no_items';
  end if;
  if jsonb_array_length(v_items) > 100 then
    raise exception 'too_many_items';
  end if;
  for v_item in select * from jsonb_array_elements(v_items) loop
    if nullif(v_item ->> 'variant_id', '') is null then
      raise exception 'no_size';
    end if;
    if jsonb_typeof(v_item -> 'qty') <> 'number' or (v_item ->> 'qty') !~ '^\d+$'
       or (v_item ->> 'qty')::bigint not between 1 and 1000000 then
      raise exception 'bad_qty';
    end if;
  end loop;

  -- Enough in each pile, with every row of one pile added up, before a slip
  -- number is used. The ledger checks again, line by line, with the size locked.
  for v_need in
    select (i ->> 'variant_id')::uuid as variant_id, nullif(i ->> 'batch_id', '')::uuid as batch_id, sum((i ->> 'qty')::integer) as qty
    from jsonb_array_elements(v_items) i
    group by 1, 2
  loop
    select coalesce(sum(m.qty), 0) into v_have
    from public.stock_movements m
    where m.location_id = v_from and m.variant_id = v_need.variant_id and m.batch_id is not distinct from v_need.batch_id;
    if v_have < v_need.qty then
      raise exception 'not_enough' using detail = v_have::text;
    end if;
  end loop;

  insert into public.stock_transfers (from_location_id, to_location_id, note, created_by)
  values (v_from, v_to, nullif(regexp_replace(btrim(coalesce(p ->> 'note', '')), '\s+', ' ', 'g'), ''), public.audit_actor())
  returning id, code into v_id, v_code;

  for v_item in select * from jsonb_array_elements(v_items) loop
    v_variant := (v_item ->> 'variant_id')::uuid;
    v_batch := nullif(v_item ->> 'batch_id', '')::uuid;
    v_qty := (v_item ->> 'qty')::integer;

    insert into public.stock_transfer_items (transfer_id, variant_id, batch_id, qty, sort)
    values (v_id, v_variant, v_batch, v_qty, v_sort)
    returning id into v_item_id;

    -- stock_movement_check() refuses a deleted size, a batch of another size
    -- and anything below zero.
    insert into public.stock_movements (location_id, variant_id, batch_id, qty, kind, transfer_item_id)
    values (v_from, v_variant, v_batch, -v_qty, 'transfer', v_item_id),
           (v_to, v_variant, v_batch, v_qty, 'transfer', v_item_id);

    v_sort := v_sort + 1;
  end loop;

  return jsonb_build_object('id', v_id, 'code', v_code);
end;
$$;

revoke execute on function public.transfer_stock(jsonb) from public, anon;
grant execute on function public.transfer_stock(jsonb) to authenticated;


-- ------------------------------------------------------------ Reading

-- stock_sizes() (T13), now also for every place added up (p_all), for the
-- Products and Categories pages. Without a place: the Main warehouse, as before.
drop function public.stock_sizes(uuid);
create function public.stock_sizes(p_location uuid default null, p_all boolean default false)
returns table (
  variant_id uuid, variant_code text, size text, unit text, pack_size integer, low_stock_at integer, price_paisa bigint,
  product_id uuid, product_code text, product_name text, photo_path text, category_id uuid, category_name text,
  on_hand bigint, dated_batches boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select v.id, v.code, v.size, v.unit, v.pack_size, v.low_stock_at, v.price_paisa,
         p.id, p.code, p.name, p.photo_path, c.id, c.name,
         coalesce((select sum(m.qty) from public.stock_movements m
                   where m.variant_id = v.id
                     and (coalesce(p_all, false) or m.location_id = coalesce(p_location, public.default_location()))), 0)::bigint,
         exists (select 1 from public.product_batches b where b.variant_id = v.id and b.deleted_at is null and b.expires_on is not null)
  from public.product_variants v
  join public.products p on p.id = v.product_id and p.deleted_at is null
  join public.categories c on c.id = p.category_id
  where v.deleted_at is null
    and (public.has_permission('stock.view') or public.has_permission('stock.move'))
  order by p.name, v.sort;
$$;

revoke execute on function public.stock_sizes(uuid, boolean) from public, anon;
grant execute on function public.stock_sizes(uuid, boolean) to authenticated;

-- Recent lines (T15), now for one place or all, with the transfer slip and the
-- place at its other end.
drop function public.stock_movement_list(integer);
create function public.stock_movement_list(p_limit integer default 50, p_location uuid default null)
returns table (
  id uuid, created_at timestamptz, kind text, reason text, note text, qty integer,
  location_id uuid, location_name text, variant_id uuid, variant_code text, size text, unit text,
  product_id uuid, product_code text, product_name text, batch_no text, created_by_name text,
  bill_id uuid, bill_code text, transfer_id uuid, transfer_code text, other_place text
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
              when m.location_id = t.from_location_id then tl.name else fl.name end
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
  where (public.has_permission('stock.view') or public.has_permission('stock.move'))
    and (p_location is null or m.location_id = p_location)
  order by m.created_at desc, m.id
  limit least(greatest(coalesce(p_limit, 50), 1), 500);
$$;

revoke execute on function public.stock_movement_list(integer, uuid) from public, anon;
grant execute on function public.stock_movement_list(integer, uuid) to authenticated;

-- Transfer slips, newest first (or one slip with p_id), with names.
create function public.stock_transfer_list(p_limit integer default 50, p_id uuid default null)
returns table (
  id uuid, code text, created_at timestamptz, from_id uuid, from_name text, to_id uuid, to_name text,
  note text, item_count integer, qty_total bigint, created_by_name text
)
language sql
stable
security definer
set search_path = ''
as $$
  select t.id, t.code, t.created_at, f.id, f.name, tl.id, tl.name, t.note,
         (select count(*)::integer from public.stock_transfer_items i where i.transfer_id = t.id),
         (select coalesce(sum(i.qty), 0)::bigint from public.stock_transfer_items i where i.transfer_id = t.id),
         pr.full_name
  from public.stock_transfers t
  join public.locations f on f.id = t.from_location_id
  join public.locations tl on tl.id = t.to_location_id
  left join public.profiles pr on pr.id = t.created_by
  where (public.has_permission('stock.view') or public.has_permission('stock.move'))
    and (p_id is null or t.id = p_id)
  order by t.created_at desc, t.code desc
  limit least(greatest(coalesce(p_limit, 50), 1), 500);
$$;

revoke execute on function public.stock_transfer_list(integer, uuid) from public, anon;
grant execute on function public.stock_transfer_list(integer, uuid) to authenticated;

-- One slip's items, with product names (so "See stock" alone is enough).
create function public.stock_transfer_lines(p_id uuid)
returns table (
  item_id uuid, variant_id uuid, variant_code text, size text, unit text,
  product_id uuid, product_code text, product_name text, photo_path text, expiry_warn_days integer,
  batch_id uuid, batch_no text, batch_code text, expires_on date, qty integer
)
language sql
stable
security definer
set search_path = ''
as $$
  select i.id, v.id, v.code, v.size, v.unit, p.id, p.code, p.name, p.photo_path, p.expiry_warn_days,
         b.id, b.batch_no, b.code, b.expires_on, i.qty
  from public.stock_transfer_items i
  join public.product_variants v on v.id = i.variant_id
  join public.products p on p.id = v.product_id
  left join public.product_batches b on b.id = i.batch_id
  where i.transfer_id = p_id
    and (public.has_permission('stock.view') or public.has_permission('stock.move'))
  order by i.sort;
$$;

revoke execute on function public.stock_transfer_lines(uuid) from public, anon;
grant execute on function public.stock_transfer_lines(uuid) to authenticated;
