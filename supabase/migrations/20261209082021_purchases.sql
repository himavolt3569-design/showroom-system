-- T15: suppliers and purchase bills, behind a company setting (spec "Suppliers
-- and purchase bills are a setting that can be switched on or off", Q17, Q20;
-- client question 8; developer's answers 2026-12-09 in tasks/todo.md).
--
--   * company_settings: one row of company-wide rules, shown on Settings →
--     General. The first rule is suppliers_on (default off). Super Admin
--     changes it; everyone logged in reads it. With it off, nothing about
--     suppliers works for anyone, Prem Sir included: may_purchase() is
--     "Manage purchases" AND the switch, and every policy and function here
--     uses it. (feature_switches can't do this: it never switches Super Admin off.)
--   * suppliers: name (the only required field), phone, address, PAN/VAT
--     number, contact person, photo (private bucket). T9 pattern: soft delete,
--     change log, Deleted items. A supplier with a balance can't be deleted.
--   * purchase_bills + purchase_bill_items: a bill from a supplier (their bill
--     number, unique per supplier among bills that aren't cancelled; the bill
--     date in AD, never after Nepal's today), items with a size, a batch (or a
--     new one), qty and unit cost, an optional discount and optional 13% VAT
--     on (items − discount). Totals are worked out here.
--   * Saving a bill adds one stock line per item, of the new kind "purchase",
--     pointing at its item (stock_movements.purchase_item_id), with the stock
--     in rules (a size with dated batches needs a batch).
--   * Bills are never edited (developer): a wrong bill is cancelled, which adds
--     the same lines minus. Refused if that stock is gone (never below zero).
--   * supplier_payments: what Prem Sir paid a supplier. Balance = bills −
--     payments (supplier_balances). A wrong payment is cancelled too.
--   * Bills, items and payments are written only by the functions below
--     (security definer), never by people directly, and never changed except
--     to cancel them, not even by the owner.
--   * Unit costs on bills are cost prices, seen by everyone with "Manage
--     purchases" (developer). They never reach product_costs (Prem Sir's own
--     cost, T11): he copies one there himself if he wants it.
--   * Money is whole paisa (Rs 150 = 15000).


-- ------------------------------------------------------------ Company settings

create table public.company_settings (
  id           boolean primary key default true check (id),
  suppliers_on boolean not null default false,
  updated_at   timestamptz not null default now()
);

comment on table public.company_settings is 'Company-wide rules, one row (T15). Super Admin changes them on Settings → General.';
comment on column public.company_settings.suppliers_on is 'Suppliers, purchase bills and supplier payments are in use (T15).';

insert into public.company_settings (id) values (true);

create trigger company_settings_touch before update on public.company_settings
for each row execute function public.touch_updated_at();
create trigger company_settings_audit after insert or update or delete on public.company_settings
for each row execute function public.audit_row('all', 'id');

alter table public.company_settings enable row level security;
revoke all on public.company_settings from anon, authenticated;
grant select on public.company_settings to authenticated;
grant update (suppliers_on) on public.company_settings to authenticated;

create policy "Everyone logged in: read company settings"
on public.company_settings for select to authenticated using ((select public.is_active_user()));
create policy "Super Admin only: change company settings"
on public.company_settings for update to authenticated
using ((select public.is_super_admin())) with check ((select public.is_super_admin()));

-- Suppliers and purchase bills are switched on.
create function public.purchases_on()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select s.suppliers_on from public.company_settings s where s.id), false);
$$;

-- "Manage purchases", and switched on.
create function public.may_purchase()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.purchases_on() and public.has_permission('purchase.manage');
$$;

revoke execute on function public.purchases_on() from public, anon;
revoke execute on function public.may_purchase() from public, anon;
grant execute on function public.purchases_on() to authenticated, service_role;
grant execute on function public.may_purchase() to authenticated, service_role;


-- ------------------------------------------------------------ Suppliers

create table public.suppliers (
  id           uuid primary key default gen_random_uuid(),
  name         text not null check (char_length(name) between 1 and 100),
  phone        text check (phone ~ '^\+?[0-9][0-9 -]{5,18}[0-9]$'),
  address      text check (char_length(address) between 1 and 200),
  -- Nepal's PAN and VAT numbers are 9 digits.
  pan_vat      text check (pan_vat ~ '^[0-9]{9}$'),
  contact_name text check (char_length(contact_name) between 1 and 100),
  -- File in the private supplier-photos bucket (a person's photo).
  photo_path   text check (photo_path ~ '^[0-9a-f-]{36}/[0-9]{1,20}\.(webp|jpg|png)$'),
  created_at   timestamptz not null default now(),
  created_by   uuid references public.profiles (id) default auth.uid(),
  updated_at   timestamptz not null default now(),
  deleted_at   timestamptz,
  deleted_by   uuid references public.profiles (id)
);

comment on table public.suppliers is 'People and companies Prem Sir buys from (T15). Only the name is required.';

create unique index suppliers_name_key on public.suppliers (lower(name)) where deleted_at is null;

create function public.tidy_supplier()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.name := regexp_replace(btrim(new.name), '\s+', ' ', 'g');
  new.phone := nullif(btrim(coalesce(new.phone, '')), '');
  new.address := nullif(regexp_replace(btrim(coalesce(new.address, '')), '\s+', ' ', 'g'), '');
  new.pan_vat := nullif(btrim(coalesce(new.pan_vat, '')), '');
  new.contact_name := nullif(regexp_replace(btrim(coalesce(new.contact_name, '')), '\s+', ' ', 'g'), '');
  return new;
end;
$$;

revoke execute on function public.tidy_supplier() from public, anon, authenticated;

create trigger suppliers_tidy before insert or update on public.suppliers
for each row execute function public.tidy_supplier();
create trigger suppliers_touch before update on public.suppliers
for each row execute function public.touch_updated_at();
create trigger suppliers_stamp_deleted before update of deleted_at on public.suppliers
for each row execute function public.stamp_deleted();
create trigger suppliers_audit after insert or update or delete on public.suppliers
for each row execute function public.audit_row('all', 'id');

alter table public.suppliers enable row level security;
revoke all on public.suppliers from anon, authenticated;
grant select on public.suppliers to authenticated;
grant insert (name, phone, address, pan_vat, contact_name, photo_path),
      update (name, phone, address, pan_vat, contact_name, photo_path, deleted_at)
  on public.suppliers to authenticated;

create policy "Manage purchases: read suppliers"
on public.suppliers for select to authenticated using ((select public.may_purchase()));
create policy "Manage purchases: add suppliers"
on public.suppliers for insert to authenticated with check ((select public.may_purchase()));
create policy "Manage purchases: change suppliers"
on public.suppliers for update to authenticated
using ((select public.may_purchase())) with check ((select public.may_purchase()));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('supplier-photos', 'supplier-photos', false, 524288, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;


-- ------------------------------------------------------------ Purchase bills

create sequence public.purchase_bill_code_seq;

create table public.purchase_bills (
  id             uuid primary key default gen_random_uuid(),
  -- Our own number for the bill.
  code           text not null unique default ('PB' || lpad(nextval('public.purchase_bill_code_seq')::text, 4, '0')),
  supplier_id    uuid not null references public.suppliers (id),
  -- The supplier's bill number, as printed on their bill.
  bill_no        text not null check (char_length(bill_no) between 1 and 40),
  bill_date      date not null check (bill_date >= date '2000-01-01'),
  location_id    uuid not null references public.locations (id),
  subtotal_paisa bigint not null check (subtotal_paisa > 0 and subtotal_paisa <= 100000000000),
  discount_paisa bigint not null default 0 check (discount_paisa >= 0 and discount_paisa <= subtotal_paisa),
  with_vat       boolean not null default false,
  vat_paisa      bigint not null default 0 check (vat_paisa >= 0 and (with_vat or vat_paisa = 0)),
  total_paisa    bigint not null,
  note           text check (char_length(note) between 1 and 300),
  created_at     timestamptz not null default now(),
  created_by     uuid references public.profiles (id),
  cancelled_at   timestamptz,
  cancelled_by   uuid references public.profiles (id),
  cancel_reason  text check (char_length(cancel_reason) between 1 and 300),
  check (total_paisa = subtotal_paisa - discount_paisa + vat_paisa),
  check ((cancelled_at is null) = (cancel_reason is null))
);

comment on table public.purchase_bills is 'Bills from suppliers (T15). Never edited: cancelled and entered again.';

create unique index purchase_bills_no_key on public.purchase_bills (supplier_id, lower(bill_no)) where cancelled_at is null;
create index purchase_bills_supplier_idx on public.purchase_bills (supplier_id);
create index purchase_bills_date_idx on public.purchase_bills (bill_date desc, created_at desc);

create table public.purchase_bill_items (
  id              uuid primary key default gen_random_uuid(),
  bill_id         uuid not null references public.purchase_bills (id),
  variant_id      uuid not null references public.product_variants (id),
  batch_id        uuid references public.product_batches (id),
  qty             integer not null check (qty between 1 and 1000000),
  unit_cost_paisa bigint not null check (unit_cost_paisa > 0 and unit_cost_paisa <= 100000000000),
  line_paisa      bigint generated always as (qty::bigint * unit_cost_paisa) stored,
  sort            integer not null default 0
);

comment on table public.purchase_bill_items is 'What a purchase bill brought in: size, batch, qty, unit cost (T15).';

create index purchase_bill_items_bill_idx on public.purchase_bill_items (bill_id, sort);
create index purchase_bill_items_variant_idx on public.purchase_bill_items (variant_id);

create trigger purchase_bills_audit after insert or update or delete on public.purchase_bills
for each row execute function public.audit_row('all', 'id');
create trigger purchase_bill_items_audit after insert or update or delete on public.purchase_bill_items
for each row execute function public.audit_row('all', 'id');


-- ------------------------------------------------------------ Supplier payments

create table public.supplier_payments (
  id            uuid primary key default gen_random_uuid(),
  supplier_id   uuid not null references public.suppliers (id),
  paid_on       date not null check (paid_on >= date '2000-01-01'),
  amount_paisa  bigint not null check (amount_paisa > 0 and amount_paisa <= 100000000000),
  -- wallet = eSewa, Khalti and the like.
  method        text not null check (method in ('cash', 'bank', 'cheque', 'wallet')),
  -- Cheque number, bank or wallet reference.
  reference     text check (char_length(reference) between 1 and 60),
  note          text check (char_length(note) between 1 and 300),
  created_at    timestamptz not null default now(),
  created_by    uuid references public.profiles (id),
  cancelled_at  timestamptz,
  cancelled_by  uuid references public.profiles (id),
  cancel_reason text check (char_length(cancel_reason) between 1 and 300),
  check ((cancelled_at is null) = (cancel_reason is null))
);

comment on table public.supplier_payments is 'Money paid to suppliers (T15). Never edited: cancelled and entered again.';

create index supplier_payments_supplier_idx on public.supplier_payments (supplier_id, paid_on desc);

create trigger supplier_payments_audit after insert or update or delete on public.supplier_payments
for each row execute function public.audit_row('all', 'id');


-- Bills, items and payments are final: the only change ever allowed is
-- cancelling a bill or payment once (cancelled_at, cancelled_by, cancel_reason).
create function public.purchase_is_final()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Nested, so cancelled_at is only read on the tables that have it.
  if tg_op = 'UPDATE' and tg_table_name in ('purchase_bills', 'supplier_payments') then
    if old.cancelled_at is not null then
      raise exception 'already_cancelled';
    end if;
    if new.cancelled_at is not null
       and (to_jsonb(new) - array['cancelled_at', 'cancelled_by', 'cancel_reason'])
           = (to_jsonb(old) - array['cancelled_at', 'cancelled_by', 'cancel_reason']) then
      return new;
    end if;
  end if;
  raise exception 'purchase_is_final' using hint = 'Bills and payments are never changed. Cancel one and enter it again.';
end;
$$;

revoke execute on function public.purchase_is_final() from public, anon, authenticated;

create trigger purchase_bills_final before update or delete on public.purchase_bills
for each row execute function public.purchase_is_final();
create trigger purchase_bill_items_final before update or delete on public.purchase_bill_items
for each row execute function public.purchase_is_final();
create trigger supplier_payments_final before update or delete on public.supplier_payments
for each row execute function public.purchase_is_final();
create trigger purchase_bills_no_truncate before truncate on public.purchase_bills
for each statement execute function public.stock_ledger_is_final();
create trigger purchase_bill_items_no_truncate before truncate on public.purchase_bill_items
for each statement execute function public.stock_ledger_is_final();
create trigger supplier_payments_no_truncate before truncate on public.supplier_payments
for each statement execute function public.stock_ledger_is_final();

-- Read with "Manage purchases" (switched on). Written only by the functions below.
alter table public.purchase_bills enable row level security;
alter table public.purchase_bill_items enable row level security;
alter table public.supplier_payments enable row level security;
revoke all on public.purchase_bills, public.purchase_bill_items, public.supplier_payments from anon, authenticated;
grant select on public.purchase_bills, public.purchase_bill_items, public.supplier_payments to authenticated;

create policy "Manage purchases: read bills"
on public.purchase_bills for select to authenticated using ((select public.may_purchase()));
create policy "Manage purchases: read bill items"
on public.purchase_bill_items for select to authenticated using ((select public.may_purchase()));
create policy "Manage purchases: read payments"
on public.supplier_payments for select to authenticated using ((select public.may_purchase()));


-- What Prem Sir owes each supplier: bills − payments, cancelled ones left out.
-- Minus = paid in advance. RLS on the tables applies.
create view public.supplier_balances
with (security_invoker = true)
as
select s.id as supplier_id,
       coalesce((select sum(b.total_paisa) from public.purchase_bills b
                 where b.supplier_id = s.id and b.cancelled_at is null), 0)::bigint as billed_paisa,
       coalesce((select sum(p.amount_paisa) from public.supplier_payments p
                 where p.supplier_id = s.id and p.cancelled_at is null), 0)::bigint as paid_paisa,
       (coalesce((select sum(b.total_paisa) from public.purchase_bills b
                  where b.supplier_id = s.id and b.cancelled_at is null), 0)
        - coalesce((select sum(p.amount_paisa) from public.supplier_payments p
                    where p.supplier_id = s.id and p.cancelled_at is null), 0))::bigint as balance_paisa
from public.suppliers s;

grant select on public.supplier_balances to authenticated;


-- A supplier who still owes or is owed money can't be deleted.
create function public.supplier_delete_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.deleted_at is not null and old.deleted_at is null
     and coalesce((select sum(b.total_paisa) from public.purchase_bills b
                   where b.supplier_id = new.id and b.cancelled_at is null), 0)
      <> coalesce((select sum(p.amount_paisa) from public.supplier_payments p
                   where p.supplier_id = new.id and p.cancelled_at is null), 0) then
    raise exception 'supplier_has_balance';
  end if;
  return new;
end;
$$;

revoke execute on function public.supplier_delete_check() from public, anon, authenticated;

create trigger suppliers_delete_check before update of deleted_at on public.suppliers
for each row execute function public.supplier_delete_check();


-- ------------------------------------------------------------ The stock ledger

-- A new kind of line, "purchase", pointing at the bill item it came from.
-- + when the bill is saved, − when it is cancelled.
alter table public.stock_movements
  add column purchase_item_id uuid references public.purchase_bill_items (id);

alter table public.stock_movements drop constraint stock_movements_kind_check;
alter table public.stock_movements add constraint stock_movements_kind_check
  check (kind in ('in', 'out', 'purchase', 'transfer', 'sale', 'return', 'adjust', 'write_off'));
alter table public.stock_movements add constraint stock_movements_purchase_check
  check ((kind = 'purchase') = (purchase_item_id is not null) and (kind <> 'purchase' or reason is null));

create index stock_movements_purchase_idx on public.stock_movements (purchase_item_id) where purchase_item_id is not null;

comment on column public.stock_movements.purchase_item_id is 'For kind "purchase": the purchase bill item this line came from (T15).';

-- stock_movement_check() (T13): purchase lines in follow the stock in rules
-- (a size with dated batches needs a batch). Otherwise the same.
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

-- Recent lines (T13), now with the purchase bill a line came from.
drop function public.stock_movement_list(integer);
create function public.stock_movement_list(p_limit integer default 50)
returns table (
  id uuid, created_at timestamptz, kind text, reason text, note text, qty integer,
  location_id uuid, location_name text, variant_id uuid, variant_code text, size text, unit text,
  product_id uuid, product_code text, product_name text, batch_no text, created_by_name text,
  bill_id uuid, bill_code text
)
language sql
stable
security definer
set search_path = ''
as $$
  select m.id, m.created_at, m.kind, m.reason, m.note, m.qty,
         l.id, l.name, v.id, v.code, v.size, v.unit,
         p.id, p.code, p.name, b.batch_no, pr.full_name,
         pb.id, pb.code
  from public.stock_movements m
  join public.locations l on l.id = m.location_id
  join public.product_variants v on v.id = m.variant_id
  join public.products p on p.id = v.product_id
  left join public.product_batches b on b.id = m.batch_id
  left join public.profiles pr on pr.id = m.created_by
  left join public.purchase_bill_items pi on pi.id = m.purchase_item_id
  left join public.purchase_bills pb on pb.id = pi.bill_id
  where public.has_permission('stock.view') or public.has_permission('stock.move')
  order by m.created_at desc, m.id
  limit least(greatest(coalesce(p_limit, 50), 1), 500);
$$;

revoke execute on function public.stock_movement_list(integer) from public, anon;
grant execute on function public.stock_movement_list(integer) to authenticated;


-- ------------------------------------------------------------ Writing

-- Nepal's today (bills and payments can't be dated after it).
create function public.nepal_today()
returns date
language sql
stable
set search_path = ''
as $$
  select (now() at time zone 'Asia/Kathmandu')::date;
$$;

revoke execute on function public.nepal_today() from public, anon;
grant execute on function public.nepal_today() to authenticated, service_role;

-- A live supplier, locked so it can't be deleted while a bill or payment is added.
create function public.live_supplier(p_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1 from public.suppliers s where s.id = p_id and s.deleted_at is null for no key update;
  if not found then
    raise exception 'supplier_deleted';
  end if;
  return p_id;
end;
$$;

revoke execute on function public.live_supplier(uuid) from public, anon, authenticated;

-- "Manage purchases" and switched on, or stop.
create function public.must_purchase()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.purchases_on() then
    raise exception 'purchases_off';
  end if;
  if not public.has_permission('purchase.manage') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
end;
$$;

revoke execute on function public.must_purchase() from public, anon, authenticated;


-- Save a purchase bill and add its stock, in one go.
-- p: {"supplier_id", "bill_no", "bill_date": "YYYY-MM-DD", "discount_paisa"?,
--     "with_vat"?, "note"?, "location_id"?,
--     "items": [{"variant_id", "batch_id"?, "new_batch"?: {"batch_no",
--                "expires_on"?, "warranty_months"?}, "qty", "unit_cost_paisa"}]}
-- Returns {"id", "code"}.
create function public.save_purchase_bill(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item jsonb;
  v_items jsonb := p -> 'items';
  v_supplier uuid;
  v_date date;
  v_discount bigint := 0;
  v_vat boolean := coalesce((p ->> 'with_vat')::boolean, false);
  v_subtotal bigint := 0;
  v_vat_paisa bigint := 0;
  v_location uuid := coalesce(nullif(p ->> 'location_id', '')::uuid, public.default_location());
  v_bill uuid;
  v_code text;
  v_batch uuid;
  v_item_id uuid;
  v_sort integer := 0;
begin
  perform public.must_purchase();

  if jsonb_typeof(v_items) <> 'array' or jsonb_array_length(v_items) = 0 then
    raise exception 'no_items';
  end if;
  if jsonb_array_length(v_items) > 100 then
    raise exception 'too_many_items';
  end if;

  v_supplier := public.live_supplier((p ->> 'supplier_id')::uuid);

  v_date := (p ->> 'bill_date')::date;
  if v_date is null or v_date > public.nepal_today() then
    raise exception 'bad_date';
  end if;

  if p ? 'discount_paisa' and jsonb_typeof(p -> 'discount_paisa') <> 'null' then
    if jsonb_typeof(p -> 'discount_paisa') <> 'number' or (p ->> 'discount_paisa') !~ '^\d+$' then
      raise exception 'bad_discount';
    end if;
    v_discount := (p ->> 'discount_paisa')::bigint;
  end if;

  -- Check every item and add them up first.
  for v_item in select * from jsonb_array_elements(v_items) loop
    if jsonb_typeof(v_item -> 'qty') <> 'number' or (v_item ->> 'qty') !~ '^\d+$'
       or (v_item ->> 'qty')::bigint not between 1 and 1000000 then
      raise exception 'bad_qty';
    end if;
    if jsonb_typeof(v_item -> 'unit_cost_paisa') <> 'number' or (v_item ->> 'unit_cost_paisa') !~ '^\d+$'
       or (v_item ->> 'unit_cost_paisa')::bigint not between 1 and 100000000000 then
      raise exception 'bad_cost';
    end if;
    v_subtotal := v_subtotal + (v_item ->> 'qty')::bigint * (v_item ->> 'unit_cost_paisa')::bigint;
  end loop;

  if v_subtotal > 100000000000 then
    raise exception 'bad_cost';
  end if;
  if v_discount > v_subtotal then
    raise exception 'bad_discount';
  end if;
  if v_vat then
    -- 13% of (items − discount), to the nearest paisa (src/lib/purchase-rules.ts vatOn).
    v_vat_paisa := ((v_subtotal - v_discount) * 13 + 50) / 100;
  end if;

  insert into public.purchase_bills (supplier_id, bill_no, bill_date, location_id, subtotal_paisa, discount_paisa,
                                     with_vat, vat_paisa, total_paisa, note, created_by)
  values (v_supplier, regexp_replace(btrim(coalesce(p ->> 'bill_no', '')), '\s+', ' ', 'g'), v_date, v_location,
          v_subtotal, v_discount, v_vat, v_vat_paisa, v_subtotal - v_discount + v_vat_paisa,
          nullif(regexp_replace(btrim(coalesce(p ->> 'note', '')), '\s+', ' ', 'g'), ''), public.audit_actor())
  returning id, code into v_bill, v_code;

  for v_item in select * from jsonb_array_elements(v_items) loop
    v_batch := nullif(v_item ->> 'batch_id', '')::uuid;
    if jsonb_typeof(v_item -> 'new_batch') = 'object' then
      if v_batch is not null then
        raise exception 'bad_batch';
      end if;
      insert into public.product_batches (variant_id, batch_no, expires_on, warranty_months)
      values ((v_item ->> 'variant_id')::uuid, v_item -> 'new_batch' ->> 'batch_no',
              nullif(v_item -> 'new_batch' ->> 'expires_on', '')::date,
              nullif(v_item -> 'new_batch' ->> 'warranty_months', '')::integer)
      returning id into v_batch;
    end if;

    insert into public.purchase_bill_items (bill_id, variant_id, batch_id, qty, unit_cost_paisa, sort)
    values (v_bill, (v_item ->> 'variant_id')::uuid, v_batch, (v_item ->> 'qty')::integer,
            (v_item ->> 'unit_cost_paisa')::bigint, v_sort)
    returning id into v_item_id;

    -- stock_movement_check() refuses a deleted size, a batch of another size,
    -- and a missing batch for a size with dated batches.
    insert into public.stock_movements (location_id, variant_id, batch_id, qty, kind, purchase_item_id)
    values (v_location, (v_item ->> 'variant_id')::uuid, v_batch, (v_item ->> 'qty')::integer, 'purchase', v_item_id);

    v_sort := v_sort + 1;
  end loop;

  return jsonb_build_object('id', v_bill, 'code', v_code);
end;
$$;

revoke execute on function public.save_purchase_bill(jsonb) from public, anon;
grant execute on function public.save_purchase_bill(jsonb) to authenticated;


-- Cancel a bill: its stock goes back out (refused if it is gone: "not_enough").
create function public.cancel_purchase_bill(p_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_bill public.purchase_bills;
  v_reason text := nullif(regexp_replace(btrim(coalesce(p_reason, '')), '\s+', ' ', 'g'), '');
begin
  perform public.must_purchase();
  if v_reason is null or char_length(v_reason) > 300 then
    raise exception 'bad_reason';
  end if;

  select * into v_bill from public.purchase_bills b where b.id = p_id for update;
  if not found then
    raise exception 'not_found';
  end if;
  if v_bill.cancelled_at is not null then
    raise exception 'already_cancelled';
  end if;

  update public.purchase_bills
  set cancelled_at = now(), cancelled_by = public.audit_actor(), cancel_reason = v_reason
  where id = p_id;

  insert into public.stock_movements (location_id, variant_id, batch_id, qty, kind, purchase_item_id)
  select v_bill.location_id, i.variant_id, i.batch_id, -i.qty, 'purchase', i.id
  from public.purchase_bill_items i
  where i.bill_id = p_id
  order by i.sort;
end;
$$;

revoke execute on function public.cancel_purchase_bill(uuid, text) from public, anon;
grant execute on function public.cancel_purchase_bill(uuid, text) to authenticated;


-- Record a payment to a supplier.
-- p: {"supplier_id", "paid_on": "YYYY-MM-DD", "amount_paisa", "method", "reference"?, "note"?}
create function public.save_supplier_payment(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_date date := (p ->> 'paid_on')::date;
  v_id uuid;
begin
  perform public.must_purchase();
  if v_date is null or v_date > public.nepal_today() then
    raise exception 'bad_date';
  end if;
  if jsonb_typeof(p -> 'amount_paisa') <> 'number' or (p ->> 'amount_paisa') !~ '^\d+$' then
    raise exception 'bad_amount';
  end if;

  insert into public.supplier_payments (supplier_id, paid_on, amount_paisa, method, reference, note, created_by)
  values (public.live_supplier((p ->> 'supplier_id')::uuid), v_date, (p ->> 'amount_paisa')::bigint, p ->> 'method',
          nullif(regexp_replace(btrim(coalesce(p ->> 'reference', '')), '\s+', ' ', 'g'), ''),
          nullif(regexp_replace(btrim(coalesce(p ->> 'note', '')), '\s+', ' ', 'g'), ''),
          public.audit_actor())
  returning id into v_id;
  return v_id;
end;
$$;

revoke execute on function public.save_supplier_payment(jsonb) from public, anon;
grant execute on function public.save_supplier_payment(jsonb) to authenticated;

create function public.cancel_supplier_payment(p_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text := nullif(regexp_replace(btrim(coalesce(p_reason, '')), '\s+', ' ', 'g'), '');
begin
  perform public.must_purchase();
  if v_reason is null or char_length(v_reason) > 300 then
    raise exception 'bad_reason';
  end if;
  perform 1 from public.supplier_payments s where s.id = p_id;
  if not found then
    raise exception 'not_found';
  end if;
  -- purchase_is_final() refuses a payment that is already cancelled.
  update public.supplier_payments
  set cancelled_at = now(), cancelled_by = public.audit_actor(), cancel_reason = v_reason
  where id = p_id;
end;
$$;

revoke execute on function public.cancel_supplier_payment(uuid, text) from public, anon;
grant execute on function public.cancel_supplier_payment(uuid, text) to authenticated;


-- ------------------------------------------------------------ Reading

-- Sizes and batches for the bill form, with names ("Manage purchases" alone is
-- enough; it needn't include "See products" or "See stock").
create function public.purchase_sizes()
returns table (
  variant_id uuid, variant_code text, size text, unit text,
  product_id uuid, product_code text, product_name text, photo_path text, dated_batches boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select v.id, v.code, v.size, v.unit, p.id, p.code, p.name, p.photo_path,
         exists (select 1 from public.product_batches b where b.variant_id = v.id and b.deleted_at is null and b.expires_on is not null)
  from public.product_variants v
  join public.products p on p.id = v.product_id and p.deleted_at is null
  where v.deleted_at is null and public.may_purchase()
  order by p.name, v.sort;
$$;

create function public.purchase_batches()
returns table (batch_id uuid, variant_id uuid, batch_no text, batch_code text, expires_on date)
language sql
stable
security definer
set search_path = ''
as $$
  select b.id, b.variant_id, b.batch_no, b.code, b.expires_on
  from public.product_batches b
  join public.product_variants v on v.id = b.variant_id and v.deleted_at is null
  join public.products p on p.id = v.product_id and p.deleted_at is null
  where b.deleted_at is null and public.may_purchase()
  order by b.variant_id, b.ordinal;
$$;

-- A bill's items with their names.
create function public.purchase_bill_lines(p_bill uuid)
returns table (
  item_id uuid, variant_id uuid, variant_code text, size text, unit text,
  product_id uuid, product_code text, product_name text,
  batch_no text, batch_code text, expires_on date, qty integer, unit_cost_paisa bigint, line_paisa bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  select i.id, v.id, v.code, v.size, v.unit, p.id, p.code, p.name,
         b.batch_no, b.code, b.expires_on, i.qty, i.unit_cost_paisa, i.line_paisa
  from public.purchase_bill_items i
  join public.product_variants v on v.id = i.variant_id
  join public.products p on p.id = v.product_id
  left join public.product_batches b on b.id = i.batch_id
  where i.bill_id = p_bill and public.may_purchase()
  order by i.sort;
$$;

revoke execute on function public.purchase_sizes() from public, anon;
revoke execute on function public.purchase_batches() from public, anon;
revoke execute on function public.purchase_bill_lines(uuid) from public, anon;
grant execute on function public.purchase_sizes() to authenticated;
grant execute on function public.purchase_batches() to authenticated;
grant execute on function public.purchase_bill_lines(uuid) to authenticated;


-- ------------------------------------------------------------ Deleted items

-- Suppliers join the list (latest before this: 20261209052242_batches.sql).
create or replace view public.deleted_items
with (security_invoker = true)
as
select 'roles'::text as table_name, r.id as row_id, r.name as label, r.deleted_at, r.deleted_by
from public.roles r
where r.deleted_at is not null
union all
select 'categories', c.id, c.name, c.deleted_at, c.deleted_by
from public.categories c
where c.deleted_at is not null
union all
select 'sub_categories', s.id, c.name || ' › ' || s.name, s.deleted_at, s.deleted_by
from public.sub_categories s
join public.categories c on c.id = s.category_id
where s.deleted_at is not null
union all
select 'brands', b.id, b.name, b.deleted_at, b.deleted_by
from public.brands b
where b.deleted_at is not null
union all
select 'products', p.id, p.code || ' · ' || p.name, p.deleted_at, p.deleted_by
from public.products p
where p.deleted_at is not null
union all
select 'product_variants', v.id, p.name || ' › ' || coalesce(v.size, v.code), v.deleted_at, v.deleted_by
from public.product_variants v
join public.products p on p.id = v.product_id
where v.deleted_at is not null
union all
select 'product_batches', b.id, p.name || ' › ' || coalesce(v.size, v.code) || ' · ' || b.batch_no, b.deleted_at, b.deleted_by
from public.product_batches b
join public.product_variants v on v.id = b.variant_id
join public.products p on p.id = v.product_id
where b.deleted_at is not null
union all
select 'suppliers', s.id, s.name, s.deleted_at, s.deleted_by
from public.suppliers s
where s.deleted_at is not null;
