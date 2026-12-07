-- T5: office staff. One profile per login, holding the person's name, phone,
-- email, photo, role and whether their login is switched on.
--
--   * The role lives here now, not in the login token's app_metadata (T4).
--     Only the server (secret key) can set it; the page can't.
--   * Super Admin sees and edits every profile. Everyone else sees only their own.
--   * Switching a login off sets is_active = false. The server also bans the
--     login in Supabase Auth and ends its sessions (end_user_sessions below), and
--     every page checks is_active, so an open session ends at the next click.
--   * Profiles are never deleted (spec: nothing is ever really deleted).
--   * A Super Admin's login can't be switched off, so he can never lock himself out.

create table public.profiles (
  id                   uuid primary key references auth.users (id) on delete restrict,
  full_name            text not null check (btrim(full_name) <> '' and length(full_name) <= 100),
  email                text not null unique check (email = lower(btrim(email)) and email <> ''),
  phone                text check (phone is null or phone ~ '^\+?[0-9][0-9 -]{5,18}[0-9]$'),
  photo_path           text,
  role                 text not null default 'staff' check (role in ('super_admin', 'staff')),
  is_active            boolean not null default true,
  must_change_password boolean not null default false,
  switched_off_at      timestamptz,
  switched_off_by      uuid references public.profiles (id),
  created_at           timestamptz not null default now(),
  created_by           uuid references public.profiles (id),
  updated_at           timestamptz not null default now(),
  constraint super_admin_stays_on check (role <> 'super_admin' or is_active)
);

comment on table public.profiles is
  'One row per login: name, phone, email, photo, role and on/off (T5). Never deleted.';


-- Is the logged-in person an active Super Admin? Used by RLS here and later.
create function public.is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'super_admin' and p.is_active
  );
$$;

-- Is the logged-in person's login switched on? T6's has_permission() builds on it.
create function public.is_active_user()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_active);
$$;

revoke execute on function public.is_super_admin() from public, anon;
revoke execute on function public.is_active_user() from public, anon;
grant execute on function public.is_super_admin() to authenticated, service_role;
grant execute on function public.is_active_user() to authenticated, service_role;


-- Keeps updated_at current.
create function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger profiles_touch_updated_at
before update on public.profiles
for each row execute function public.touch_updated_at();


-- Who may do what. New profiles are made only by the server, together with the
-- login (secret key), so there is no insert policy. There is no delete at all.
alter table public.profiles enable row level security;

revoke all on table public.profiles from anon, authenticated;
grant select on table public.profiles to authenticated;
-- Super Admin edits these from the Staff page. Role, email and the password flag
-- change only through the server.
grant update (full_name, phone, photo_path, is_active, switched_off_at, switched_off_by)
  on table public.profiles to authenticated;

create policy "Own profile, or every profile for Super Admin"
on public.profiles for select to authenticated
using (id = (select auth.uid()) or (select public.is_super_admin()));

create policy "Super Admin edits profiles"
on public.profiles for update to authenticated
using ((select public.is_super_admin()))
with check ((select public.is_super_admin()));


-- Profiles for the logins made before T5 (so far only the test Super Admin).
insert into public.profiles (id, full_name, email, role)
select
  u.id,
  coalesce(nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''), split_part(u.email, '@', 1)),
  lower(u.email),
  case when u.raw_app_meta_data ->> 'role' = 'super_admin' then 'super_admin' else 'staff' end
from auth.users u
where u.email is not null
on conflict (id) do nothing;


-- The login lock (T4) now reads the role from profiles.
create or replace function public.login_is_super_admin(p_email text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.email = lower(btrim(p_email)) and p.role = 'super_admin'
  );
$$;


-- Ends every session of a login, on every device (used when switching it off).
-- Its refresh tokens go with the sessions. Server only.
create function public.end_user_sessions(p_user uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  delete from auth.sessions s where s.user_id = p_user;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke execute on function public.end_user_sessions(uuid) from public, anon, authenticated;
grant execute on function public.end_user_sessions(uuid) to service_role;


-- Staff photos: private, small, images only. The server uploads them and hands
-- out short-lived links, so there are no storage policies for the public keys.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('staff-photos', 'staff-photos', false, 524288, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;
