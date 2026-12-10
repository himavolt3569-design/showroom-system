-- T18: scan-to-count stock. Someone with "Count stock" (stock.count) starts a
-- count at one place, scans or types what is on the shelf, reviews counted vs
-- the books, and sends it. Once approved, each difference becomes one ledger
-- line of kind "adjust". Developer's answers, 2026-12-10 (tasks/todo.md T18):
--
--   * A count covers one place, optionally one category. Only what was
--     counted is compared; piles with stock that weren't counted are listed
--     on the review (stock_count_missing()) and left alone.
--   * Differences wait for approval, like write-offs: Super Admin or "Approve
--     write-offs" (writeoffs.approve), never on a count of their own (started,
--     sent or counted a line of it). Prem Sir's own go through at once. A
--     count with no differences closes at once (nothing to approve).
--   * Blind count: the count screen never shows the books' number; the review
--     does. (The app decides what it shows; the table has both.)
--   * Several people count into one count at once; each line remembers who
--     counted it last and when.
--   * Per pile: a batch label counts that batch; a size with no batches is one
--     pile; the pile with no batch can be counted only where the ledger
--     allows stock without a batch, or where that pile still has stock.
--   * The books' number for a line is taken each time the line is counted, so
--     things sold after it was counted don't show up as missing. The
--     adjustment is counted − that number, added to whatever is there when it
--     is approved.
--   * Each scan adds 1; a typed number replaces the line's count (0 = none).
--   * Prem Sir's Rs value of the differences is worked out by the app from
--     product_costs (his only): nothing here carries cost.
--   * Counts are records, like bills: never deleted, no soft delete. Lines are
--     working data while the count is open (a removed line is kept, marked
--     removed) and are final once it is sent.


-- ------------------------------------------------------------ Counts

create sequence public.stock_count_code_seq;

create table public.stock_counts (
  id            uuid primary key default gen_random_uuid(),
  code          text not null unique default ('SC' || lpad(nextval('public.stock_count_code_seq')::text, 4, '0')),
  location_id   uuid not null references public.locations (id),
  -- null = any item at the place.
  category_id   uuid references public.categories (id),
  note          text check (char_length(note) between 1 and 300),
  status        text not null default 'open' check (status in ('open', 'waiting', 'approved', 'refused', 'cancelled')),
  started_by    uuid references public.profiles (id),
  started_at    timestamptz not null default now(),
  sent_by       uuid references public.profiles (id),
  sent_at       timestamptz,
  decided_by    uuid references public.profiles (id),
  decided_at    timestamptz,
  decision_note text check (char_length(decision_note) between 1 and 300),
  check ((status in ('open', 'cancelled')) = (sent_at is null)),
  check ((status in ('open', 'waiting')) = (decided_at is null)),
  check (status <> 'refused' or decision_note is not null)
);

comment on table public.stock_counts is
  'Stock counts (T18): counted vs the books at one place; differences become "adjust" ledger lines once approved. Never deleted.';

create index stock_counts_status_idx on public.stock_counts (status, started_at desc);

create trigger stock_counts_audit after insert or update or delete on public.stock_counts
for each row execute function public.audit_row('all', 'id');

-- Only the status and who/when moved it change, and only until the count is
-- closed (approved, refused or cancelled). Never deleted. Even for the owner.
create function public.stock_count_is_final()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if old.status not in ('open', 'waiting') then
      raise exception 'already_decided';
    end if;
    if (to_jsonb(new) - array['status', 'sent_by', 'sent_at', 'decided_by', 'decided_at', 'decision_note'])
       = (to_jsonb(old) - array['status', 'sent_by', 'sent_at', 'decided_by', 'decided_at', 'decision_note']) then
      return new;
    end if;
  end if;
  raise exception 'stock_count_is_final' using hint = 'A stock count is never deleted; only its status changes, until it is closed.';
end;
$$;

revoke execute on function public.stock_count_is_final() from public, anon, authenticated;

create trigger stock_counts_final before update or delete on public.stock_counts
for each row execute function public.stock_count_is_final();
create trigger stock_counts_no_truncate before truncate on public.stock_counts
for each statement execute function public.stock_ledger_is_final();


-- ------------------------------------------------------------ Count lines

create table public.stock_count_lines (
  id          uuid primary key default gen_random_uuid(),
  count_id    uuid not null references public.stock_counts (id),
  variant_id  uuid not null references public.product_variants (id),
  -- null = the pile with no batch.
  batch_id    uuid references public.product_batches (id),
  counted_qty integer not null check (counted_qty between 0 and 1000000),
  -- What the books said for this pile at the place when it was last counted.
  system_qty  bigint not null,
  difference  bigint generated always as (counted_qty - system_qty) stored,
  counted_by  uuid references public.profiles (id),
  counted_at  timestamptz not null,
  -- Taken off the count while it was open (kept, never deleted).
  removed_by  uuid references public.profiles (id),
  removed_at  timestamptz
);

comment on table public.stock_count_lines is
  'One pile (place + size + batch) counted in a stock count (T18). Changes only while the count is open.';

-- One live line per pile per count ("no batch" is a pile of its own).
create unique index stock_count_lines_pile_key on public.stock_count_lines (count_id, variant_id, batch_id) nulls not distinct
  where removed_at is null;
create index stock_count_lines_open_pile_idx on public.stock_count_lines (variant_id, batch_id) where removed_at is null;

create trigger stock_count_lines_audit after insert or update or delete on public.stock_count_lines
for each row execute function public.audit_row('all', 'id');

-- Lines change only while their count is open; the pile they count never
-- changes; a removed line stays removed; nothing is deleted. Even for the owner.
create function public.stock_count_line_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'stock_count_is_final' using hint = 'Count lines are never deleted; they are marked removed.';
  end if;
  if tg_op = 'UPDATE' then
    if (new.count_id, new.variant_id, new.batch_id) is distinct from (old.count_id, old.variant_id, old.batch_id)
       or old.removed_at is not null then
      raise exception 'stock_count_is_final' using hint = 'A count line keeps its pile; a removed line stays removed.';
    end if;
  end if;
  if not exists (select 1 from public.stock_counts c where c.id = new.count_id and c.status = 'open') then
    raise exception 'not_open';
  end if;
  return new;
end;
$$;

revoke execute on function public.stock_count_line_check() from public, anon, authenticated;

create trigger stock_count_lines_check before insert or update or delete on public.stock_count_lines
for each row execute function public.stock_count_line_check();
create trigger stock_count_lines_no_truncate before truncate on public.stock_count_lines
for each statement execute function public.stock_ledger_is_final();


-- ------------------------------------------------------------ Who reads them

-- Those who count, those who approve, and Super Admin (has_permission() is
-- always true for him). Anyone reads a count they started.
create function public.may_see_counts()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.has_permission('stock.count') or public.has_permission('writeoffs.approve');
$$;

revoke execute on function public.may_see_counts() from public, anon;
grant execute on function public.may_see_counts() to authenticated;

alter table public.stock_counts enable row level security;
revoke all on public.stock_counts from anon, authenticated;
grant select on public.stock_counts to authenticated;

create policy "Count people, or the one who started it: read counts"
on public.stock_counts for select to authenticated
using ((select public.may_see_counts()) or ((select public.is_active_user()) and started_by = (select auth.uid())));

alter table public.stock_count_lines enable row level security;
revoke all on public.stock_count_lines from anon, authenticated;
grant select on public.stock_count_lines to authenticated;

create policy "Count lines follow their count"
on public.stock_count_lines for select to authenticated
using (exists (select 1 from public.stock_counts c where c.id = count_id));


-- ------------------------------------------------------------ The stock ledger

-- "adjust" lines come only from an approved count, one line per count line.
alter table public.stock_movements
  add column count_line_id uuid references public.stock_count_lines (id);
alter table public.stock_movements add constraint stock_movements_count_check
  check ((kind = 'adjust') = (count_line_id is not null) and (kind <> 'adjust' or reason is null));

create unique index stock_movements_count_line_key on public.stock_movements (count_line_id) where count_line_id is not null;

comment on column public.stock_movements.count_line_id is 'For kind "adjust": the counted pile of an approved stock count this line came from (T18).';


-- ------------------------------------------------------------ Writing

-- Start a count. p: {"location_id", "category_id"? (null = any item), "note"?}
-- Returns {"id", "code"}.
create function public.start_count(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_location uuid := nullif(p ->> 'location_id', '')::uuid;
  v_category uuid := nullif(p ->> 'category_id', '')::uuid;
  v_note text := nullif(regexp_replace(btrim(coalesce(p ->> 'note', '')), '\s+', ' ', 'g'), '');
  v_row public.stock_counts;
begin
  if not public.has_permission('stock.count') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if v_location is null or not exists (select 1 from public.locations l where l.id = v_location and l.deleted_at is null) then
    raise exception 'location_deleted';
  end if;
  if v_category is not null and not exists (select 1 from public.categories c where c.id = v_category and c.deleted_at is null) then
    raise exception 'category_deleted';
  end if;
  if char_length(v_note) > 300 then
    raise exception 'bad_note';
  end if;

  insert into public.stock_counts (location_id, category_id, note, started_by)
  values (v_location, v_category, v_note, public.audit_actor())
  returning * into v_row;

  return jsonb_build_object('id', v_row.id, 'code', v_row.code);
end;
$$;

revoke execute on function public.start_count(jsonb) from public, anon;
grant execute on function public.start_count(jsonb) to authenticated;

-- Count a pile: "add" (a scan adds 1) or "set" (a typed number replaces it).
-- p: {"count_id", "variant_id", "batch_id"? (null = the pile with no batch),
--     "add": 1–1,000,000 | "set": 0–1,000,000}
-- Returns {"line_id", "counted_qty"}. The books' number is taken now.
create function public.count_line(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count uuid := nullif(p ->> 'count_id', '')::uuid;
  v_variant uuid := nullif(p ->> 'variant_id', '')::uuid;
  v_batch uuid := nullif(p ->> 'batch_id', '')::uuid;
  v_add bigint;
  v_set bigint;
  v_row public.stock_counts;
  v_b public.product_batches;
  v_line public.stock_count_lines;
  v_system bigint;
  v_qty bigint;
  v_other text;
begin
  if not public.has_permission('stock.count') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;

  if (p ? 'add') = (p ? 'set') then
    raise exception 'bad_qty';
  end if;
  if p ? 'add' then
    if jsonb_typeof(p -> 'add') <> 'number' or (p ->> 'add') !~ '^\d+$' or (p ->> 'add')::numeric not between 1 and 1000000 then
      raise exception 'bad_qty';
    end if;
    v_add := (p ->> 'add')::bigint;
  else
    if jsonb_typeof(p -> 'set') <> 'number' or (p ->> 'set') !~ '^\d+$' or (p ->> 'set')::numeric not between 0 and 1000000 then
      raise exception 'bad_qty';
    end if;
    v_set := (p ->> 'set')::bigint;
  end if;

  -- One change at a time per count (several phones may scan into it).
  select * into v_row from public.stock_counts c where c.id = v_count for update;
  if not found then
    raise exception 'not_found';
  end if;
  if v_row.status <> 'open' then
    raise exception 'not_open';
  end if;

  if v_variant is null or not exists (
    select 1 from public.product_variants v join public.products pr on pr.id = v.product_id
    where v.id = v_variant and v.deleted_at is null and pr.deleted_at is null
  ) then
    raise exception 'size_deleted';
  end if;
  if v_row.category_id is not null and not exists (
    select 1 from public.product_variants v join public.products pr on pr.id = v.product_id
    where v.id = v_variant and pr.category_id = v_row.category_id
  ) then
    raise exception 'other_category';
  end if;
  if v_batch is not null then
    select * into v_b from public.product_batches b where b.id = v_batch;
    if not found or v_b.variant_id <> v_variant then
      raise exception 'batch_mismatch';
    end if;
    if v_b.deleted_at is not null then
      raise exception 'batch_deleted';
    end if;
  end if;

  -- Lock the size as the ledger does, so the books' number is the latest.
  perform 1 from public.product_variants v where v.id = v_variant for no key update;
  select coalesce(sum(m.qty), 0) into v_system
  from public.stock_movements m
  where m.location_id = v_row.location_id and m.variant_id = v_variant and m.batch_id is not distinct from v_batch;

  -- Stock with no batch, where the size has dated batches, only if that pile still has some.
  if v_batch is null and v_system <= 0 and exists (
    select 1 from public.product_batches b where b.variant_id = v_variant and b.deleted_at is null and b.expires_on is not null
  ) then
    raise exception 'batch_needed';
  end if;

  -- A pile is in one count at a time (else both would correct it).
  select c.code into v_other
  from public.stock_count_lines l
  join public.stock_counts c on c.id = l.count_id
  where l.removed_at is null and c.id <> v_count and c.status in ('open', 'waiting')
    and c.location_id = v_row.location_id and l.variant_id = v_variant and l.batch_id is not distinct from v_batch
  limit 1;
  if v_other is not null then
    raise exception 'in_other_count' using detail = v_other;
  end if;

  select * into v_line from public.stock_count_lines l
  where l.count_id = v_count and l.variant_id = v_variant and l.batch_id is not distinct from v_batch and l.removed_at is null;
  v_qty := coalesce(v_set, coalesce(v_line.counted_qty, 0) + v_add);
  if v_qty > 1000000 then
    raise exception 'bad_qty';
  end if;

  if v_line.id is null then
    insert into public.stock_count_lines (count_id, variant_id, batch_id, counted_qty, system_qty, counted_by, counted_at)
    values (v_count, v_variant, v_batch, v_qty, v_system, public.audit_actor(), clock_timestamp())
    returning * into v_line;
  else
    update public.stock_count_lines
    set counted_qty = v_qty, system_qty = v_system, counted_by = public.audit_actor(), counted_at = clock_timestamp()
    where id = v_line.id
    returning * into v_line;
  end if;

  return jsonb_build_object('line_id', v_line.id, 'counted_qty', v_line.counted_qty);
end;
$$;

revoke execute on function public.count_line(jsonb) from public, anon;
grant execute on function public.count_line(jsonb) to authenticated;

-- Take a line off an open count (a wrong scan). It is kept, marked removed.
create function public.remove_count_line(p_line uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count uuid;
  v_status text;
begin
  if not public.has_permission('stock.count') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  select l.count_id into v_count from public.stock_count_lines l where l.id = p_line and l.removed_at is null;
  if not found then
    raise exception 'not_found';
  end if;
  select c.status into v_status from public.stock_counts c where c.id = v_count for update;
  if v_status <> 'open' then
    raise exception 'not_open';
  end if;
  update public.stock_count_lines
  set removed_at = clock_timestamp(), removed_by = public.audit_actor()
  where id = p_line and removed_at is null;
  if not found then
    raise exception 'not_found';
  end if;
end;
$$;

revoke execute on function public.remove_count_line(uuid) from public, anon;
grant execute on function public.remove_count_line(uuid) to authenticated;

-- Adds the "adjust" ledger lines of an approved count: one per counted pile
-- with a difference. stock_movement_check() refuses a deleted size or place,
-- stock into a deleted batch and anything below zero (not_enough).
create function public.post_count(p_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.stock_movements (location_id, variant_id, batch_id, qty, kind, count_line_id)
  select c.location_id, l.variant_id, l.batch_id, l.difference::integer, 'adjust', l.id
  from public.stock_counts c
  join public.stock_count_lines l on l.count_id = c.id
  where c.id = p_id and c.status = 'approved' and l.removed_at is null and l.difference <> 0
  order by l.counted_at, l.id;
$$;

revoke execute on function public.post_count(uuid) from public, anon, authenticated;

-- Send an open count for approval. Prem Sir's own, and a count with no
-- differences, are approved at once. Returns {"id", "code", "status", "differences"}.
create function public.send_count(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.stock_counts;
  v_lines integer;
  v_diffs integer;
  v_now boolean;
begin
  if not public.has_permission('stock.count') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  select * into v_row from public.stock_counts c where c.id = p_id for update;
  if not found then
    raise exception 'not_found';
  end if;
  if v_row.status <> 'open' then
    raise exception 'not_open';
  end if;
  select count(*), count(*) filter (where l.difference <> 0) into v_lines, v_diffs
  from public.stock_count_lines l
  where l.count_id = p_id and l.removed_at is null;
  if v_lines = 0 then
    raise exception 'no_lines';
  end if;

  v_now := public.is_super_admin() or v_diffs = 0;
  update public.stock_counts
  set status = case when v_now then 'approved' else 'waiting' end,
      sent_by = public.audit_actor(), sent_at = now(),
      decided_by = case when v_now then public.audit_actor() end,
      decided_at = case when v_now then now() end
  where id = p_id;
  if v_now then
    perform public.post_count(p_id);
  end if;

  return jsonb_build_object('id', v_row.id, 'code', v_row.code,
                            'status', case when v_now then 'approved' else 'waiting' end, 'differences', v_diffs);
end;
$$;

revoke execute on function public.send_count(uuid) from public, anon;
grant execute on function public.send_count(uuid) to authenticated;

-- Approve (the stock is corrected now) or refuse (a note says why) a waiting
-- count. Never one's own: started, sent or counted a line of it.
create function public.decide_count(p_id uuid, p_approve boolean, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.stock_counts;
  v_me uuid := auth.uid();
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

  select * into v_row from public.stock_counts c where c.id = p_id for update;
  if not found then
    raise exception 'not_found';
  end if;
  if v_row.status <> 'waiting' then
    raise exception 'not_waiting';
  end if;
  if not public.is_super_admin() and (
    v_row.started_by = v_me or v_row.sent_by = v_me
    or exists (select 1 from public.stock_count_lines l where l.count_id = p_id and l.removed_at is null and l.counted_by = v_me)
  ) then
    raise exception 'own_count';
  end if;

  update public.stock_counts
  set status = case when p_approve then 'approved' else 'refused' end,
      decided_by = public.audit_actor(), decided_at = now(), decision_note = v_note
  where id = p_id;

  if p_approve then
    perform public.post_count(p_id);
  end if;

  return jsonb_build_object('id', v_row.id, 'code', v_row.code, 'status', case when p_approve then 'approved' else 'refused' end);
end;
$$;

revoke execute on function public.decide_count(uuid, boolean, text) from public, anon;
grant execute on function public.decide_count(uuid, boolean, text) to authenticated;

-- The person who sent it takes it back to fix it: open again, lines kept.
create function public.take_back_count(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.stock_counts;
begin
  if not public.has_permission('stock.count') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  select * into v_row from public.stock_counts c where c.id = p_id for update;
  if not found then
    raise exception 'not_found';
  end if;
  if v_row.status <> 'waiting' then
    raise exception 'not_waiting';
  end if;
  if v_row.sent_by is distinct from auth.uid() then
    raise exception 'not_yours';
  end if;
  update public.stock_counts set status = 'open', sent_by = null, sent_at = null where id = p_id;
end;
$$;

revoke execute on function public.take_back_count(uuid) from public, anon;
grant execute on function public.take_back_count(uuid) to authenticated;

-- Cancel an open count: the person who started it, or Super Admin. Nothing moves.
create function public.cancel_count(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.stock_counts;
begin
  if not public.has_permission('stock.count') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  select * into v_row from public.stock_counts c where c.id = p_id for update;
  if not found then
    raise exception 'not_found';
  end if;
  if v_row.started_by is distinct from auth.uid() and not public.is_super_admin() then
    raise exception 'not_yours';
  end if;
  if v_row.status <> 'open' then
    raise exception 'not_open';
  end if;
  update public.stock_counts set status = 'cancelled', decided_by = public.audit_actor(), decided_at = now() where id = p_id;
end;
$$;

revoke execute on function public.cancel_count(uuid) from public, anon;
grant execute on function public.cancel_count(uuid) to authenticated;


-- ------------------------------------------------------------ Reading

-- Counts the person may read: open and waiting first, then newest started (or
-- one with p_id), with names and what was counted. "preview": the first
-- three lines (newest counted first) for the list's pictures and names.
create function public.stock_count_list(p_limit integer default 200, p_id uuid default null)
returns table (
  id uuid, code text, status text, note text,
  location_id uuid, location_name text, category_id uuid, category_name text,
  started_by uuid, started_by_name text, started_at timestamptz,
  sent_by uuid, sent_by_name text, sent_at timestamptz,
  decided_by uuid, decided_by_name text, decided_at timestamptz, decision_note text,
  lines integer, pieces bigint, differences integer, extra bigint, missing bigint, preview jsonb
)
language sql
stable
security definer
set search_path = ''
as $$
  select c.id, c.code, c.status, c.note,
         l.id, l.name, cat.id, cat.name,
         c.started_by, st.full_name, c.started_at,
         c.sent_by, se.full_name, c.sent_at,
         c.decided_by, dc.full_name, c.decided_at, c.decision_note,
         coalesce(s.lines, 0), coalesce(s.pieces, 0), coalesce(s.differences, 0),
         coalesce(s.extra, 0), coalesce(s.missing, 0),
         coalesce((
           select jsonb_agg(jsonb_build_object(
                    'product_id', x.product_id, 'product_name', x.product_name, 'size', x.size,
                    'unit', x.unit, 'qty', x.counted_qty) order by x.counted_at desc)
           from (
             select pr.id as product_id, pr.name as product_name, v.size, v.unit, cl.counted_qty, cl.counted_at
             from public.stock_count_lines cl
             join public.product_variants v on v.id = cl.variant_id
             join public.products pr on pr.id = v.product_id
             where cl.count_id = c.id and cl.removed_at is null
             order by cl.counted_at desc, cl.id
             limit 3
           ) x
         ), '[]'::jsonb)
  from public.stock_counts c
  join public.locations l on l.id = c.location_id
  left join public.categories cat on cat.id = c.category_id
  left join public.profiles st on st.id = c.started_by
  left join public.profiles se on se.id = c.sent_by
  left join public.profiles dc on dc.id = c.decided_by
  left join lateral (
    select count(*)::integer as lines, sum(cl.counted_qty)::bigint as pieces,
           (count(*) filter (where cl.difference <> 0))::integer as differences,
           sum(greatest(cl.difference, 0))::bigint as extra,
           sum(greatest(-cl.difference, 0))::bigint as missing
    from public.stock_count_lines cl
    where cl.count_id = c.id and cl.removed_at is null
  ) s on true
  where public.is_active_user()
    and (public.may_see_counts() or c.started_by = auth.uid())
    and (p_id is null or c.id = p_id)
  order by (c.status in ('open', 'waiting')) desc, c.started_at desc, c.code desc
  limit least(greatest(coalesce(p_limit, 200), 1), 1000);
$$;

revoke execute on function public.stock_count_list(integer, uuid) from public, anon;
grant execute on function public.stock_count_list(integer, uuid) to authenticated;

-- The live lines of a count the person may read, newest counted first, with
-- names; "adjusted" = its ledger line is in (approved counts with a difference).
create function public.stock_count_lines(p_count uuid)
returns table (
  id uuid, variant_id uuid, variant_code text, size text, unit text,
  product_id uuid, product_code text, product_name text,
  batch_id uuid, batch_no text, batch_code text, expires_on date,
  counted_qty integer, system_qty bigint, difference bigint,
  counted_by uuid, counted_by_name text, counted_at timestamptz, adjusted boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select cl.id, v.id, v.code, v.size, v.unit, pr.id, pr.code, pr.name,
         b.id, b.batch_no, b.code, b.expires_on,
         cl.counted_qty, cl.system_qty, cl.difference,
         cl.counted_by, cb.full_name, cl.counted_at,
         exists (select 1 from public.stock_movements m where m.count_line_id = cl.id)
  from public.stock_count_lines cl
  join public.stock_counts c on c.id = cl.count_id
  join public.product_variants v on v.id = cl.variant_id
  join public.products pr on pr.id = v.product_id
  left join public.product_batches b on b.id = cl.batch_id
  left join public.profiles cb on cb.id = cl.counted_by
  where cl.count_id = p_count and cl.removed_at is null
    and public.is_active_user()
    and (public.may_see_counts() or c.started_by = auth.uid())
  order by cl.counted_at desc, cl.id;
$$;

revoke execute on function public.stock_count_lines(uuid) from public, anon;
grant execute on function public.stock_count_lines(uuid) to authenticated;

-- What wasn't counted (yet): piles with stock now at the count's place (in its
-- category) with no line in it. Only while the count is open or waiting.
create function public.stock_count_missing(p_count uuid)
returns table (
  variant_id uuid, variant_code text, size text, unit text,
  product_id uuid, product_code text, product_name text,
  batch_id uuid, batch_no text, batch_code text, expires_on date, qty bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  select v.id, v.code, v.size, v.unit, pr.id, pr.code, pr.name,
         b.id, b.batch_no, b.code, b.expires_on, s.qty
  from public.stock_counts c
  join lateral (
    select m.variant_id, m.batch_id, sum(m.qty)::bigint as qty
    from public.stock_movements m
    where m.location_id = c.location_id
    group by m.variant_id, m.batch_id
    having sum(m.qty) > 0
  ) s on true
  join public.product_variants v on v.id = s.variant_id and v.deleted_at is null
  join public.products pr on pr.id = v.product_id and pr.deleted_at is null
  left join public.product_batches b on b.id = s.batch_id
  where c.id = p_count and c.status in ('open', 'waiting')
    and (c.category_id is null or pr.category_id = c.category_id)
    and not exists (
      select 1 from public.stock_count_lines cl
      where cl.count_id = c.id and cl.removed_at is null
        and cl.variant_id = s.variant_id and cl.batch_id is not distinct from s.batch_id
    )
    and public.may_see_counts()
  order by pr.name, v.sort, b.expires_on nulls last, b.batch_no nulls first;
$$;

revoke execute on function public.stock_count_missing(uuid) from public, anon;
grant execute on function public.stock_count_missing(uuid) to authenticated;

-- What can be counted in a count (the scan screen, loaded once): every live
-- size in its category (or all), its codes and live batches. No quantities:
-- the count is blind. "loose_ok": the pile with no batch may be counted.
create function public.count_items(p_count uuid)
returns table (
  variant_id uuid, variant_code text, barcode text, size text, unit text, sort integer,
  product_id uuid, product_code text, product_name text, batches jsonb, loose_ok boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select v.id, v.code, v.barcode, v.size, v.unit, v.sort,
         pr.id, pr.code, pr.name,
         coalesce((
           select jsonb_agg(jsonb_build_object('id', b.id, 'code', b.code, 'batch_no', b.batch_no, 'expires_on', b.expires_on)
                            order by b.expires_on nulls last, b.code)
           from public.product_batches b
           where b.variant_id = v.id and b.deleted_at is null
         ), '[]'::jsonb),
         not exists (select 1 from public.product_batches b
                     where b.variant_id = v.id and b.deleted_at is null and b.expires_on is not null)
           or coalesce((select sum(m.qty) from public.stock_movements m
                        where m.location_id = c.location_id and m.variant_id = v.id and m.batch_id is null), 0) > 0
  from public.stock_counts c
  join public.products pr on pr.deleted_at is null and (c.category_id is null or pr.category_id = c.category_id)
  join public.product_variants v on v.product_id = pr.id and v.deleted_at is null
  where c.id = p_count
    and public.has_permission('stock.count')
  order by pr.name, v.sort;
$$;

revoke execute on function public.count_items(uuid) from public, anon;
grant execute on function public.count_items(uuid) to authenticated;

-- Recent lines (T14), now also naming the count an "adjust" line came from.
drop function public.stock_movement_list(integer, uuid);
create function public.stock_movement_list(p_limit integer default 50, p_location uuid default null)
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
  order by m.created_at desc, m.id
  limit least(greatest(coalesce(p_limit, 50), 1), 500);
$$;

revoke execute on function public.stock_movement_list(integer, uuid) from public, anon;
grant execute on function public.stock_movement_list(integer, uuid) to authenticated;


-- ------------------------------------------------------------ The bell

-- alerts_for() (T14) plus waiting counts for those who may approve them (never
-- their own: started, sent or counted a line of it). ref_id / ref_code = the
-- count, pieces = how many piles differ, detail = its category (null = all).
-- Otherwise the same.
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
  counts as (
    select 'count:' || c.id as key,
           'count'::text as kind, c.sent_at as since,
           l.id as location_id, l.name as location_name,
           null::uuid as variant_id, null::uuid as product_id, null::text as product_name, null::text as size, null::text as unit,
           null::bigint as on_hand, null::integer as low_stock_at,
           null::uuid as batch_id, null::text as batch_no, null::date as expires_on,
           null::date as day, null::integer as bills, null::bigint as total_paisa,
           (select count(*) from public.stock_count_lines cl
            where cl.count_id = c.id and cl.removed_at is null and cl.difference <> 0)::bigint as pieces,
           c.id as ref_id, c.code as ref_code, cat.name as detail
    from public.stock_counts c
    join public.locations l on l.id = c.location_id
    left join public.categories cat on cat.id = c.category_id
    where c.status = 'waiting'
      and (select me.approve from me)
      and c.started_by is distinct from p_user
      and c.sent_by is distinct from p_user
      and not exists (select 1 from public.stock_count_lines cl
                      where cl.count_id = c.id and cl.removed_at is null and cl.counted_by = p_user)
      and c.sent_at <= p_now
  ),
  everything as (
    select * from stock
    union all select * from expiry
    union all select * from sales
    union all select * from writeoffs
    union all select * from counts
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
  'The bell (T25, T14, T18): low/out stock, expiring/expired batches with stock, daily sales summaries, write-offs and counts to approve, each for those who may see it.';
