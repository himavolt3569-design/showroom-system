-- T7: every change is recorded, and nothing is really deleted (spec Q57).
--
--   * audit_log: one row per change, written by one trigger (audit_row) on every
--     business table: who, when, which table and row, and old → new for the
--     fields that changed. Nobody can change or delete it, not even the server.
--   * Who: the logged-in person (auth.uid()). Work the server does with the
--     secret key (creating staff, the password flag) names the person who asked
--     for it in the request header x-pasalpal-actor; it is trusted only from the
--     secret key. Scripts and migrations have no actor (null = "System").
--   * Deleting = setting deleted_at (and deleted_by). The row stays, shows under
--     Settings → Records → Deleted items, and Super Admin can restore it.
--     Roles are the first table with it.
--
-- For every new table from T8 on:
--   1. add  deleted_at timestamptz, deleted_by uuid references public.profiles (id)
--      and the trigger  before update ... execute function public.stamp_deleted();
--   2. add  after insert or update or delete ... execute function public.audit_row('all', 'id');
--      ('super_admin' instead of 'all' for tables only he may see, such as costs);
--   3. add the table to the deleted_items view if it can be deleted.

create table public.audit_log (
  id               bigint generated always as identity primary key,
  at               timestamptz not null default now(),
  actor_id         uuid references public.profiles (id),
  table_name       text not null,
  row_key          jsonb not null,
  action           text not null check (action in ('insert', 'update', 'delete', 'restore')),
  old_values       jsonb,
  new_values       jsonb,
  super_admin_only boolean not null default false
);

comment on table public.audit_log is
  'Every change to a business table (T7): who, when, old → new. Append-only.';

create index audit_log_at_idx on public.audit_log (at desc);
create index audit_log_actor_idx on public.audit_log (actor_id, at desc);
create index audit_log_row_idx on public.audit_log (table_name, row_key);


-- Who is making this change.
create function public.audit_actor()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_header text;
begin
  if auth.uid() is not null then
    return auth.uid();
  end if;
  -- The server, with the secret key, says whom it is working for.
  if coalesce(auth.jwt() ->> 'role', '') = 'service_role' then
    v_header := nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-pasalpal-actor';
    if v_header ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      return (select p.id from public.profiles p where p.id = v_header::uuid);
    end if;
  end if;
  return null;
end;
$$;

revoke execute on function public.audit_actor() from public, anon, authenticated;


-- The one audit trigger. Arguments: who may read the entries ('all' or
-- 'super_admin'), then the row's key columns (e.g. 'id', or 'role_id',
-- 'permission_key').
create function public.audit_row()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb;
  v_new jsonb;
  v_key jsonb := '{}';
  v_from jsonb := '{}';
  v_to jsonb := '{}';
  v_action text;
  v_col text;
  -- Stamps that change with every edit, and deleted_by (the actor says it).
  v_skip constant text[] := array['updated_at', 'updated_by', 'deleted_by'];
begin
  if tg_op in ('UPDATE', 'DELETE') then v_old := to_jsonb(old); end if;
  if tg_op in ('INSERT', 'UPDATE') then v_new := to_jsonb(new); end if;

  for i in 1 .. tg_nargs - 1 loop
    v_key := v_key || jsonb_build_object(tg_argv[i], coalesce(v_new, v_old) -> tg_argv[i]);
  end loop;

  if tg_op = 'INSERT' then
    v_action := 'insert';
    v_to := v_new - v_skip;
  elsif tg_op = 'DELETE' then
    -- A real delete. Business tables don't allow it; recorded in case one slips through.
    v_action := 'delete';
    v_from := v_old - v_skip;
  else
    for v_col in select jsonb_object_keys(v_new) loop
      if v_col <> all (v_skip) and (v_new -> v_col) is distinct from (v_old -> v_col) then
        v_from := v_from || jsonb_build_object(v_col, v_old -> v_col);
        v_to := v_to || jsonb_build_object(v_col, v_new -> v_col);
      end if;
    end loop;
    if v_to = '{}' then
      return null; -- nothing really changed
    end if;
    v_action := case
      when v_old ->> 'deleted_at' is null and v_new ->> 'deleted_at' is not null then 'delete'
      when v_old ->> 'deleted_at' is not null and v_new ->> 'deleted_at' is null then 'restore'
      else 'update'
    end;
  end if;

  insert into public.audit_log (actor_id, table_name, row_key, action, old_values, new_values, super_admin_only)
  values (public.audit_actor(), tg_table_name, v_key, v_action,
          nullif(v_from, '{}'), nullif(v_to, '{}'), tg_argv[0] = 'super_admin');
  return null;
end;
$$;

revoke execute on function public.audit_row() from public, anon, authenticated;


-- The log can't be changed or emptied, by anyone.
create function public.audit_log_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'The change log can''t be changed or deleted';
end;
$$;

create trigger audit_log_no_change before update or delete on public.audit_log
for each row execute function public.audit_log_append_only();
create trigger audit_log_no_truncate before truncate on public.audit_log
for each statement execute function public.audit_log_append_only();

alter table public.audit_log enable row level security;
revoke all on table public.audit_log from anon, authenticated, service_role;
grant select on table public.audit_log to authenticated, service_role;

create policy "Super Admin reads the log; staff with records.view read the shared part"
on public.audit_log for select to authenticated
using (
  (select public.is_super_admin())
  or (not super_admin_only and (select public.has_permission('records.view')))
);


-- Record the tables made so far.
create trigger profiles_audit after insert or update or delete on public.profiles
for each row execute function public.audit_row('all', 'id');
create trigger roles_audit after insert or update or delete on public.roles
for each row execute function public.audit_row('all', 'id');
create trigger role_permissions_audit after insert or update or delete on public.role_permissions
for each row execute function public.audit_row('all', 'role_id', 'permission_key');
create trigger person_permissions_audit after insert or update or delete on public.person_permissions
for each row execute function public.audit_row('all', 'profile_id', 'permission_key');
create trigger feature_switches_audit after insert or update or delete on public.feature_switches
for each row execute function public.audit_row('all', 'permission_key');


-- Deleting and restoring: the database stamps when and who, whatever the app sends.
create function public.stamp_deleted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.deleted_at is distinct from old.deleted_at then
    if new.deleted_at is not null then
      new.deleted_at := now();
      new.deleted_by := public.audit_actor();
    else
      new.deleted_by := null;
    end if;
  end if;
  return new;
end;
$$;

revoke execute on function public.stamp_deleted() from public, anon, authenticated;


-- Roles can be deleted, but only when nobody has that role.
alter table public.roles
  add column deleted_at timestamptz,
  add column deleted_by uuid references public.profiles (id);

-- A deleted role's name is free for a new role.
drop index public.roles_name_key;
create unique index roles_name_key on public.roles (lower(btrim(name))) where deleted_at is null;

create function public.role_delete_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.deleted_at is not null and old.deleted_at is null
     and exists (select 1 from public.profiles p where p.role_id = new.id) then
    raise exception 'role_in_use' using hint = 'Move its staff to another role first';
  end if;
  return new;
end;
$$;

revoke execute on function public.role_delete_check() from public, anon, authenticated;

create trigger roles_delete_check before update of deleted_at on public.roles
for each row execute function public.role_delete_check();
create trigger roles_stamp_deleted before update of deleted_at on public.roles
for each row execute function public.stamp_deleted();

grant update (deleted_at) on public.roles to authenticated;

-- Nobody can be given a deleted role.
create function public.profile_role_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.role_id is not null
     and exists (select 1 from public.roles r where r.id = new.role_id and r.deleted_at is not null) then
    raise exception 'role_deleted';
  end if;
  return new;
end;
$$;

revoke execute on function public.profile_role_check() from public, anon, authenticated;

create trigger profiles_role_check before insert or update of role_id on public.profiles
for each row execute function public.profile_role_check();


-- Everything deleted, from every table, for the Deleted items tab. Reads with
-- the reader's own rights (RLS of each table applies).
create view public.deleted_items
with (security_invoker = true)
as
select 'roles'::text as table_name, r.id as row_id, r.name as label, r.deleted_at, r.deleted_by
from public.roles r
where r.deleted_at is not null;

revoke all on public.deleted_items from anon, authenticated;
grant select on public.deleted_items to authenticated;
