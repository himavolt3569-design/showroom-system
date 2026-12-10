-- T14: write-offs. Damaged, expired or lost stock leaves the books only after
-- Prem Sir (or someone he gives "Approve write-offs") says yes. Developer's
-- answers, 2026-12-10 (tasks/todo.md T14):
--
--   * Reasons: Damaged, Expired, Lost / stolen, Other ("Other" needs a note).
--   * A photo for every write-off, whatever the reason (private bucket
--     write-off-photos; the request refuses a photo that isn't there).
--   * Asked by someone with "Ask for adjustments and write-offs" (stock.adjust);
--     it waits. Prem Sir's own are approved at once (still logged).
--   * Approved by Super Admin, or by a person given "Approve write-offs"
--     (writeoffs.approve, nobody by default). Nobody approves their own.
--     Only then does stock move: one ledger line of kind "write_off", minus,
--     pointing at the write-off. Refused (not_enough) if the stock is gone.
--   * The person who asked can withdraw it while it waits.
--   * Count corrections ("adjust") come with T18, not here.
--   * A waiting write-off is an alert in the approvers' bell: "writeoff:<id>".
--   * The loss in Rs (at Prem Sir's cost) is worked out by the app from
--     product_costs, which only he can read: nothing here carries cost.
--   * Write-offs are records, like bills: never edited or deleted, no soft
--     delete. The only change is the one decision (or withdrawal), once.


-- ------------------------------------------------------------ The photo bucket

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('write-off-photos', 'write-off-photos', false, 1048576, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;


-- ------------------------------------------------------------ Write-offs

create sequence public.write_off_code_seq;

create table public.write_offs (
  id            uuid primary key default gen_random_uuid(),
  code          text not null unique default ('WO' || lpad(nextval('public.write_off_code_seq')::text, 4, '0')),
  location_id   uuid not null references public.locations (id),
  variant_id    uuid not null references public.product_variants (id),
  -- null = the pile with no batch.
  batch_id      uuid references public.product_batches (id),
  qty           integer not null check (qty between 1 and 1000000),
  reason        text not null check (reason in ('damaged', 'expired', 'lost', 'other')),
  note          text check (char_length(note) between 1 and 300),
  -- File in the private write-off-photos bucket.
  photo_path    text not null check (char_length(photo_path) between 1 and 200),
  status        text not null default 'pending' check (status in ('pending', 'approved', 'refused', 'withdrawn')),
  requested_by  uuid references public.profiles (id),
  requested_at  timestamptz not null default now(),
  decided_by    uuid references public.profiles (id),
  decided_at    timestamptz,
  decision_note text check (char_length(decision_note) between 1 and 300),
  check (reason <> 'other' or note is not null),
  check ((status = 'pending') = (decided_at is null)),
  check (status <> 'refused' or decision_note is not null)
);

comment on table public.write_offs is
  'Write-offs (T14): stock taken off the books for a reason, with a photo, once approved. Never edited: decided once.';

create index write_offs_status_idx on public.write_offs (status, requested_at desc);
create index write_offs_pile_idx on public.write_offs (location_id, variant_id, batch_id) where status = 'pending';

create trigger write_offs_audit after insert or update or delete on public.write_offs
for each row execute function public.audit_row('all', 'id');

-- The only change ever allowed: a waiting write-off is decided (or withdrawn)
-- once: status, decided_by, decided_at, decision_note. Even for the owner.
create function public.write_off_is_final()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if old.status <> 'pending' then
      raise exception 'already_decided';
    end if;
    if new.status <> 'pending'
       and (to_jsonb(new) - array['status', 'decided_by', 'decided_at', 'decision_note'])
           = (to_jsonb(old) - array['status', 'decided_by', 'decided_at', 'decision_note']) then
      return new;
    end if;
  end if;
  raise exception 'write_off_is_final' using hint = 'Write-offs are never changed. Ask for a new one.';
end;
$$;

revoke execute on function public.write_off_is_final() from public, anon, authenticated;

create trigger write_offs_final before update or delete on public.write_offs
for each row execute function public.write_off_is_final();
create trigger write_offs_no_truncate before truncate on public.write_offs
for each statement execute function public.stock_ledger_is_final();

-- Who sees write-offs: those who ask for them, those who approve them, and
-- Super Admin (has_permission() is always true for him). Anyone sees their own.
create function public.may_see_write_offs()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.has_permission('stock.adjust') or public.has_permission('writeoffs.approve');
$$;

revoke execute on function public.may_see_write_offs() from public, anon;
grant execute on function public.may_see_write_offs() to authenticated;

alter table public.write_offs enable row level security;
revoke all on public.write_offs from anon, authenticated;
grant select on public.write_offs to authenticated;

create policy "Write-off people, or the one who asked: read write-offs"
on public.write_offs for select to authenticated
using ((select public.may_see_write_offs()) or ((select public.is_active_user()) and requested_by = (select auth.uid())));


-- ------------------------------------------------------------ The stock ledger

-- "write_off" lines point at their write-off; one line each.
alter table public.stock_movements
  add column write_off_id uuid references public.write_offs (id);
alter table public.stock_movements add constraint stock_movements_write_off_check
  check ((kind = 'write_off') = (write_off_id is not null) and (kind <> 'write_off' or (reason is null and qty < 0)));

create unique index stock_movements_write_off_key on public.stock_movements (write_off_id) where write_off_id is not null;

comment on column public.stock_movements.write_off_id is 'For kind "write_off": the approved write-off this line came from (T14).';


-- ------------------------------------------------------------ Writing

-- Adds the ledger line of an approved write-off. stock_movement_check()
-- refuses a deleted size or place and anything below zero (not_enough).
create function public.post_write_off(p_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.stock_movements (location_id, variant_id, batch_id, qty, kind, write_off_id)
  select w.location_id, w.variant_id, w.batch_id, -w.qty, 'write_off', w.id
  from public.write_offs w
  where w.id = p_id and w.status = 'approved';
$$;

revoke execute on function public.post_write_off(uuid) from public, anon, authenticated;

-- Ask for a write-off. Super Admin's own are approved at once.
-- p: {"location_id", "variant_id", "batch_id"? (null = the pile with no batch),
--     "qty", "reason": "damaged"|"expired"|"lost"|"other", "note"?, "photo_path"}
-- Returns {"id", "code", "status"}.
create function public.request_write_off(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_location uuid := nullif(p ->> 'location_id', '')::uuid;
  v_variant uuid := nullif(p ->> 'variant_id', '')::uuid;
  v_batch uuid := nullif(p ->> 'batch_id', '')::uuid;
  v_reason text := p ->> 'reason';
  v_note text := nullif(regexp_replace(btrim(coalesce(p ->> 'note', '')), '\s+', ' ', 'g'), '');
  v_photo text := nullif(btrim(coalesce(p ->> 'photo_path', '')), '');
  v_qty integer;
  v_have bigint;
  v_waiting bigint;
  v_admin boolean := public.is_super_admin();
  v_row public.write_offs;
begin
  if not public.has_permission('stock.adjust') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;

  if v_location is null or not exists (select 1 from public.locations l where l.id = v_location and l.deleted_at is null) then
    raise exception 'location_deleted';
  end if;
  if v_variant is null or not exists (
    select 1 from public.product_variants v join public.products pr on pr.id = v.product_id
    where v.id = v_variant and v.deleted_at is null and pr.deleted_at is null
  ) then
    raise exception 'size_deleted';
  end if;
  if v_batch is not null and not exists (select 1 from public.product_batches b where b.id = v_batch and b.variant_id = v_variant) then
    raise exception 'batch_mismatch';
  end if;

  if jsonb_typeof(p -> 'qty') <> 'number' or (p ->> 'qty') !~ '^\d+$' or (p ->> 'qty')::bigint not between 1 and 1000000 then
    raise exception 'bad_qty';
  end if;
  v_qty := (p ->> 'qty')::integer;

  if v_reason is null or v_reason not in ('damaged', 'expired', 'lost', 'other') then
    raise exception 'bad_reason';
  end if;
  if v_reason = 'other' and v_note is null then
    raise exception 'need_note';
  end if;
  if char_length(v_note) > 300 then
    raise exception 'bad_note';
  end if;

  -- The photo must be in the bucket already (the app uploads it first).
  if v_photo is null or char_length(v_photo) > 200
     or not exists (select 1 from storage.objects o where o.bucket_id = 'write-off-photos' and o.name = v_photo) then
    raise exception 'no_photo';
  end if;

  -- Enough in the pile now, less what is already waiting to be written off from it.
  perform 1 from public.product_variants v where v.id = v_variant for no key update;
  select coalesce(sum(m.qty), 0) into v_have
  from public.stock_movements m
  where m.location_id = v_location and m.variant_id = v_variant and m.batch_id is not distinct from v_batch;
  select coalesce(sum(w.qty), 0) into v_waiting
  from public.write_offs w
  where w.status = 'pending' and w.location_id = v_location and w.variant_id = v_variant and w.batch_id is not distinct from v_batch;
  if v_have - v_waiting < v_qty then
    raise exception 'not_enough' using detail = greatest(v_have - v_waiting, 0)::text;
  end if;

  insert into public.write_offs (location_id, variant_id, batch_id, qty, reason, note, photo_path, status,
                                 requested_by, decided_by, decided_at)
  values (v_location, v_variant, v_batch, v_qty, v_reason, v_note, v_photo,
          case when v_admin then 'approved' else 'pending' end,
          public.audit_actor(),
          case when v_admin then public.audit_actor() end,
          case when v_admin then now() end)
  returning * into v_row;

  if v_admin then
    perform public.post_write_off(v_row.id);
  end if;

  return jsonb_build_object('id', v_row.id, 'code', v_row.code, 'status', v_row.status);
end;
$$;

revoke execute on function public.request_write_off(jsonb) from public, anon;
grant execute on function public.request_write_off(jsonb) to authenticated;

-- Approve (stock goes out now) or refuse (a note says why) a waiting write-off.
create function public.decide_write_off(p_id uuid, p_approve boolean, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.write_offs;
  v_note text := nullif(regexp_replace(btrim(coalesce(p_note, '')), '\s+', ' ', 'g'), '');
begin
  if not public.has_permission('writeoffs.approve') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_approve is null then
    raise exception 'bad_decision';
  end if;
  if char_length(v_note) > 300 then
    raise exception 'bad_note';
  end if;
  if not p_approve and v_note is null then
    raise exception 'need_note';
  end if;

  select * into v_row from public.write_offs w where w.id = p_id for update;
  if not found then
    raise exception 'not_found';
  end if;
  if v_row.status <> 'pending' then
    raise exception 'already_decided';
  end if;
  if v_row.requested_by = auth.uid() and not public.is_super_admin() then
    raise exception 'own_request';
  end if;

  update public.write_offs
  set status = case when p_approve then 'approved' else 'refused' end,
      decided_by = public.audit_actor(), decided_at = now(), decision_note = v_note
  where id = p_id;

  if p_approve then
    perform public.post_write_off(p_id);
  end if;

  return jsonb_build_object('id', v_row.id, 'code', v_row.code, 'status', case when p_approve then 'approved' else 'refused' end);
end;
$$;

revoke execute on function public.decide_write_off(uuid, boolean, text) from public, anon;
grant execute on function public.decide_write_off(uuid, boolean, text) to authenticated;

-- The person who asked takes it back while it waits.
create function public.withdraw_write_off(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.write_offs;
begin
  if not public.is_active_user() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  select * into v_row from public.write_offs w where w.id = p_id for update;
  if not found then
    raise exception 'not_found';
  end if;
  if v_row.requested_by is distinct from auth.uid() then
    raise exception 'not_yours';
  end if;
  if v_row.status <> 'pending' then
    raise exception 'already_decided';
  end if;
  update public.write_offs
  set status = 'withdrawn', decided_by = public.audit_actor(), decided_at = now()
  where id = p_id;
end;
$$;

revoke execute on function public.withdraw_write_off(uuid) from public, anon;
grant execute on function public.withdraw_write_off(uuid) to authenticated;


-- ------------------------------------------------------------ Reading

-- What can be written off at a place: every pile with stock, with names (so
-- "Ask for write-offs" alone is enough) and what already waits on it.
create function public.write_off_piles(p_location uuid)
returns table (
  variant_id uuid, variant_code text, size text, unit text,
  product_id uuid, product_code text, product_name text,
  batch_id uuid, batch_no text, batch_code text, expires_on date,
  qty bigint, waiting bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  select v.id, v.code, v.size, v.unit, p.id, p.code, p.name,
         b.id, b.batch_no, b.code, b.expires_on,
         s.qty,
         (select coalesce(sum(w.qty), 0) from public.write_offs w
          where w.status = 'pending' and w.location_id = p_location and w.variant_id = v.id
            and w.batch_id is not distinct from s.batch_id)::bigint
  from (
    select m.variant_id, m.batch_id, sum(m.qty)::bigint as qty
    from public.stock_movements m
    where m.location_id = p_location
    group by m.variant_id, m.batch_id
    having sum(m.qty) > 0
  ) s
  join public.product_variants v on v.id = s.variant_id and v.deleted_at is null
  join public.products p on p.id = v.product_id and p.deleted_at is null
  left join public.product_batches b on b.id = s.batch_id
  where public.has_permission('stock.adjust')
  order by p.name, v.sort, b.expires_on nulls last, b.batch_no nulls first;
$$;

revoke execute on function public.write_off_piles(uuid) from public, anon;
grant execute on function public.write_off_piles(uuid) to authenticated;

-- Write-offs, waiting ones first, then newest (or one with p_id), with names.
create function public.write_off_list(p_limit integer default 200, p_id uuid default null)
returns table (
  id uuid, code text, status text, reason text, note text, qty integer, photo_path text,
  location_id uuid, location_name text,
  variant_id uuid, variant_code text, size text, unit text,
  product_id uuid, product_code text, product_name text,
  batch_id uuid, batch_no text, batch_code text, expires_on date,
  requested_by uuid, requested_by_name text, requested_at timestamptz,
  decided_by uuid, decided_by_name text, decided_at timestamptz, decision_note text
)
language sql
stable
security definer
set search_path = ''
as $$
  select w.id, w.code, w.status, w.reason, w.note, w.qty, w.photo_path,
         l.id, l.name, v.id, v.code, v.size, v.unit, p.id, p.code, p.name,
         b.id, b.batch_no, b.code, b.expires_on,
         w.requested_by, rq.full_name, w.requested_at,
         w.decided_by, dc.full_name, w.decided_at, w.decision_note
  from public.write_offs w
  join public.locations l on l.id = w.location_id
  join public.product_variants v on v.id = w.variant_id
  join public.products p on p.id = v.product_id
  left join public.product_batches b on b.id = w.batch_id
  left join public.profiles rq on rq.id = w.requested_by
  left join public.profiles dc on dc.id = w.decided_by
  where public.is_active_user()
    and (public.may_see_write_offs() or w.requested_by = auth.uid())
    and (p_id is null or w.id = p_id)
  order by (w.status = 'pending') desc, w.requested_at desc, w.code desc
  limit least(greatest(coalesce(p_limit, 200), 1), 1000);
$$;

revoke execute on function public.write_off_list(integer, uuid) from public, anon;
grant execute on function public.write_off_list(integer, uuid) to authenticated;

-- Recent lines (T23b), now also naming the write-off a "write_off" line came from.
drop function public.stock_movement_list(integer, uuid);
create function public.stock_movement_list(p_limit integer default 50, p_location uuid default null)
returns table (
  id uuid, created_at timestamptz, kind text, reason text, note text, qty integer,
  location_id uuid, location_name text, variant_id uuid, variant_code text, size text, unit text,
  product_id uuid, product_code text, product_name text, batch_no text, created_by_name text,
  bill_id uuid, bill_code text, transfer_id uuid, transfer_code text, other_place text,
  sale_id uuid, sale_code text, write_off_id uuid, write_off_code text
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
         wo.id, wo.code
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
  where (public.has_permission('stock.view') or public.has_permission('stock.move'))
    and (p_location is null or m.location_id = p_location)
  order by m.created_at desc, m.id
  limit least(greatest(coalesce(p_limit, 50), 1), 500);
$$;

revoke execute on function public.stock_movement_list(integer, uuid) from public, anon;
grant execute on function public.stock_movement_list(integer, uuid) to authenticated;


-- ------------------------------------------------------------ The bell

-- alerts_for() (T25) plus waiting write-offs for those who may approve them
-- (never their own), and three columns for them: ref_id / ref_code (the
-- write-off) and detail (its reason); pieces = its quantity. Otherwise the same.
drop function public.my_alerts();
drop function public.alerts_for(uuid, timestamptz);

create function public.alerts_for(p_user uuid, p_now timestamptz)
returns table (
  key text, kind text, since timestamptz, is_read boolean,
  location_id uuid, location_name text,
  variant_id uuid, product_id uuid, product_name text, size text, unit text,
  on_hand bigint, low_stock_at integer,
  batch_id uuid, batch_no text, expires_on date,
  day date, bills integer, total_paisa bigint, pieces bigint,
  ref_id uuid, ref_code text, detail text
)
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select
      public.has_permission_for(p_user, 'stock.view') or public.has_permission_for(p_user, 'stock.move') as stock,
      public.has_permission_for(p_user, 'expiry.view') as expiry,
      public.has_permission_for(p_user, 'sales.view_all') as sales_all,
      public.has_permission_for(p_user, 'sales.view_own') as sales_own,
      public.has_permission_for(p_user, 'writeoffs.approve') as approve,
      (p_now at time zone 'Asia/Kathmandu')::date as today,
      (select cs.sales_alert_at from public.company_settings cs where cs.id) as alert_at
  ),
  stock as (
    select 'stock:' || a.state || ':' || a.location_id || ':' || a.variant_id || ':'
             || floor(extract(epoch from a.since) * 1000000)::bigint as key,
           a.state as kind, a.since,
           l.id as location_id, l.name as location_name,
           v.id as variant_id, p.id as product_id, p.name as product_name, v.size, v.unit,
           (select coalesce(sum(m.qty), 0) from public.stock_movements m
            where m.location_id = a.location_id and m.variant_id = a.variant_id)::bigint as on_hand,
           v.low_stock_at,
           null::uuid as batch_id, null::text as batch_no, null::date as expires_on,
           null::date as day, null::integer as bills, null::bigint as total_paisa, null::bigint as pieces,
           null::uuid as ref_id, null::text as ref_code, null::text as detail
    from public.stock_alerts a
    join public.locations l on l.id = a.location_id and l.deleted_at is null
    join public.product_variants v on v.id = a.variant_id and v.deleted_at is null
    join public.products p on p.id = v.product_id and p.deleted_at is null
    where (select me.stock from me)
  ),
  batches as (
    select b.id, b.batch_no, b.expires_on, v.id as variant_id, v.size, v.unit,
           p.id as product_id, p.name as product_name, p.expiry_warn_days,
           (select coalesce(sum(m.qty), 0) from public.stock_movements m where m.batch_id = b.id)::bigint as on_hand
    from public.product_batches b
    join public.product_variants v on v.id = b.variant_id and v.deleted_at is null
    join public.products p on p.id = v.product_id and p.deleted_at is null
    where b.deleted_at is null and b.expires_on is not null
      and (select me.expiry from me)
      and b.expires_on - (select me.today from me) <= p.expiry_warn_days
  ),
  expiry as (
    select 'expiry:' || k.kind || ':' || x.id as key,
           k.kind,
           (case when k.kind = 'expired' then x.expires_on + 1 else x.expires_on - x.expiry_warn_days end)::timestamp
             at time zone 'Asia/Kathmandu' as since,
           null::uuid as location_id, null::text as location_name,
           x.variant_id, x.product_id, x.product_name, x.size, x.unit,
           x.on_hand, null::integer as low_stock_at,
           x.id as batch_id, x.batch_no, x.expires_on,
           null::date as day, null::integer as bills, null::bigint as total_paisa, null::bigint as pieces,
           null::uuid as ref_id, null::text as ref_code, null::text as detail
    from batches x
    cross join lateral (
      select case when x.expires_on < (select me.today from me) then 'expired' else 'soon' end as kind
    ) k
    where x.on_hand > 0
  ),
  sold as (
    select s.location_id, (s.created_at at time zone 'Asia/Kathmandu')::date as day, s.total_paisa,
           (select coalesce(sum(i.qty), 0) from public.sale_items i where i.sale_id = s.id) as pieces
    from public.sales s, me
    where s.cancelled_at is null
      and s.created_at >= ((me.today - 31)::timestamp at time zone 'Asia/Kathmandu')
      and s.created_at <= p_now
      and (me.sales_all or (me.sales_own and s.sold_by = p_user))
  ),
  sales_days as (
    select d.location_id, d.day, count(*)::integer as bills, sum(d.total_paisa)::bigint as total_paisa,
           sum(d.pieces)::bigint as pieces,
           (d.day::timestamp + coalesce(me.alert_at::interval, interval '1 day')) at time zone 'Asia/Kathmandu' as since
    from sold d, me
    group by d.location_id, d.day, me.alert_at
  ),
  sales as (
    select case when me.sales_all then 'sales:' else 'mysales:' end || d.location_id || ':' || d.day as key,
           'sales'::text as kind, d.since,
           l.id as location_id, l.name as location_name,
           null::uuid as variant_id, null::uuid as product_id, null::text as product_name, null::text as size, null::text as unit,
           null::bigint as on_hand, null::integer as low_stock_at,
           null::uuid as batch_id, null::text as batch_no, null::date as expires_on,
           d.day, d.bills, d.total_paisa, d.pieces,
           null::uuid as ref_id, null::text as ref_code, null::text as detail
    from sales_days d
    cross join me
    join public.locations l on l.id = d.location_id
    where d.since <= p_now and d.day >= me.today - 30
  ),
  writeoffs as (
    select 'writeoff:' || w.id as key,
           'writeoff'::text as kind, w.requested_at as since,
           l.id as location_id, l.name as location_name,
           v.id as variant_id, p.id as product_id, p.name as product_name, v.size, v.unit,
           null::bigint as on_hand, null::integer as low_stock_at,
           b.id as batch_id, b.batch_no, b.expires_on,
           null::date as day, null::integer as bills, null::bigint as total_paisa, w.qty::bigint as pieces,
           w.id as ref_id, w.code as ref_code, w.reason as detail
    from public.write_offs w
    join public.locations l on l.id = w.location_id
    join public.product_variants v on v.id = w.variant_id
    join public.products p on p.id = v.product_id
    left join public.product_batches b on b.id = w.batch_id
    where w.status = 'pending'
      and (select me.approve from me)
      and w.requested_by is distinct from p_user
      and w.requested_at <= p_now
  ),
  everything as (
    select * from stock
    union all select * from expiry
    union all select * from sales
    union all select * from writeoffs
  )
  select e.key, e.kind, e.since,
         exists (select 1 from public.alert_reads r where r.profile_id = p_user and r.alert_key = e.key),
         e.location_id, e.location_name,
         e.variant_id, e.product_id, e.product_name, e.size, e.unit,
         e.on_hand, e.low_stock_at,
         e.batch_id, e.batch_no, e.expires_on,
         e.day, e.bills, e.total_paisa, e.pieces,
         e.ref_id, e.ref_code, e.detail
  from everything e
  order by e.since desc, e.key;
$$;

revoke execute on function public.alerts_for(uuid, timestamptz) from public, anon, authenticated;

create function public.my_alerts()
returns table (
  key text, kind text, since timestamptz, is_read boolean,
  location_id uuid, location_name text,
  variant_id uuid, product_id uuid, product_name text, size text, unit text,
  on_hand bigint, low_stock_at integer,
  batch_id uuid, batch_no text, expires_on date,
  day date, bills integer, total_paisa bigint, pieces bigint,
  ref_id uuid, ref_code text, detail text
)
language sql
stable
security definer
set search_path = ''
as $$
  select * from public.alerts_for(auth.uid(), now()) where auth.uid() is not null;
$$;

revoke execute on function public.my_alerts() from public, anon;
grant execute on function public.my_alerts() to authenticated;

comment on function public.my_alerts() is
  'The bell (T25, T14): low/out stock, expiring/expired batches with stock, daily sales summaries, write-offs to approve, each for those who may see it.';
