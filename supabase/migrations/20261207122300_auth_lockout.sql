-- T4: lock a login after 5 wrong passwords in a row (spec Q58).
--
-- Supabase Auth has no lockout of its own, so the login Server Action counts the
-- wrong tries here, by email:
--   * 5 wrong tries in a row lock the login. A locked login is refused, even with
--     the right password.
--   * Super Admin unlocks a staff login (a button comes with the staff page in T5;
--     until then, scripts/unlock-login.mts).
--   * A Super Admin's own lock clears by itself after 15 minutes, because nobody
--     above him can unlock it (developer, 2026-12-07).
--   * The right password clears the count.
--   * Emails with no login are counted the same way, so the replies never show
--     which emails exist.
-- Only the server (secret key) can read or change any of this.

create table public.login_lockouts (
  email          text primary key check (email = lower(btrim(email)) and email <> ''),
  failed_count   integer not null default 0 check (failed_count >= 0),
  last_failed_at timestamptz,
  locked_at      timestamptz,
  unlocked_at    timestamptz,
  unlocked_by    uuid references auth.users (id) on delete set null
);

comment on table public.login_lockouts is
  'Wrong login tries per email. 5 in a row lock the login (T4). Server only.';

alter table public.login_lockouts enable row level security;
-- No policies, and no table rights for the public API keys.
revoke all on table public.login_lockouts from anon, authenticated;


-- Is this email a Super Admin's login? (T5 moves roles into a profiles table.)
create function public.login_is_super_admin(p_email text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from auth.users u
    where lower(u.email) = lower(btrim(p_email))
      and u.raw_app_meta_data ->> 'role' = 'super_admin'
  );
$$;


-- Called before the password is checked. Clears a Super Admin's lock once its
-- 15 minutes are over. minutes_left is only set for a Super Admin's lock.
create function public.login_lock_status(p_email text)
returns table (locked boolean, minutes_left integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email     text := lower(btrim(p_email));
  v_locked_at timestamptz;
  v_until     timestamptz;
begin
  select l.locked_at into v_locked_at
  from public.login_lockouts l
  where l.email = v_email;

  if v_locked_at is null then
    return query select false, null::integer;
    return;
  end if;

  if public.login_is_super_admin(v_email) then
    v_until := v_locked_at + interval '15 minutes';
    if now() >= v_until then
      update public.login_lockouts
      set failed_count = 0, locked_at = null, unlocked_at = now(), unlocked_by = null
      where email = v_email;
      return query select false, null::integer;
      return;
    end if;
    return query select true, ceil(extract(epoch from v_until - now()) / 60)::integer;
    return;
  end if;

  return query select true, null::integer;
end;
$$;


-- Called after a wrong password. The 5th wrong try in a row locks the login.
create function public.login_failed(p_email text)
returns table (locked boolean, tries_left integer, minutes_left integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email     text := lower(btrim(p_email));
  v_count     integer;
  v_locked_at timestamptz;
begin
  insert into public.login_lockouts as l (email, failed_count, last_failed_at)
  values (v_email, 1, now())
  on conflict (email) do update
    set failed_count   = l.failed_count + 1,
        last_failed_at = now(),
        locked_at      = case
                           when l.locked_at is null and l.failed_count + 1 >= 5 then now()
                           else l.locked_at
                         end
  returning l.failed_count, l.locked_at into v_count, v_locked_at;

  return query select
    v_locked_at is not null,
    greatest(5 - v_count, 0),
    case when v_locked_at is not null and public.login_is_super_admin(v_email)
         then ceil(extract(epoch from v_locked_at + interval '15 minutes' - now()) / 60)::integer
    end;
end;
$$;


-- Called after the right password. Returns false if the login got locked in the
-- meantime (a wrong try sent at the same moment); the login is then refused.
create function public.login_succeeded(p_email text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email  text := lower(btrim(p_email));
  v_locked boolean;
begin
  select s.locked into v_locked from public.login_lock_status(v_email) s;
  if v_locked then
    return false;
  end if;

  update public.login_lockouts
  set failed_count = 0
  where email = v_email and failed_count <> 0;
  return true;
end;
$$;


-- Super Admin (or the unlock script) unlocks a login. Returns false if there was
-- nothing to unlock.
create function public.unlock_login(p_email text, p_unlocked_by uuid default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.login_lockouts
  set failed_count = 0, locked_at = null, unlocked_at = now(), unlocked_by = p_unlocked_by
  where email = lower(btrim(p_email))
    and (locked_at is not null or failed_count > 0);
  return found;
end;
$$;


-- Only the server may call these.
revoke execute on function public.login_is_super_admin(text) from public, anon, authenticated;
revoke execute on function public.login_lock_status(text)    from public, anon, authenticated;
revoke execute on function public.login_failed(text)         from public, anon, authenticated;
revoke execute on function public.login_succeeded(text)      from public, anon, authenticated;
revoke execute on function public.unlock_login(text, uuid)   from public, anon, authenticated;

grant execute on function public.login_is_super_admin(text) to service_role;
grant execute on function public.login_lock_status(text)    to service_role;
grant execute on function public.login_failed(text)         to service_role;
grant execute on function public.login_succeeded(text)      to service_role;
grant execute on function public.unlock_login(text, uuid)   to service_role;
