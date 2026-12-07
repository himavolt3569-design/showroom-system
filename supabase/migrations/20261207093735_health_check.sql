-- T2: lets the server check that the database answers. Returns the database clock.
-- Only the server (secret key) may call it; the public API keys may not.

create or replace function public.health_check()
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select now();
$$;

revoke execute on function public.health_check() from public, anon, authenticated;
grant execute on function public.health_check() to service_role;
