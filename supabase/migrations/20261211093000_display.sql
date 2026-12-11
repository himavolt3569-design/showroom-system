-- T21: each person chooses English or Nepali, and BS or AD dates. Saved on
-- their own profile so it follows them to any phone or computer.
--
-- No new grants or policies on profiles: staff can't update their own row
-- directly (so they can't switch themselves back on, or change their role).
-- set_my_display() changes only these two columns, only on the caller's row.
-- The profiles_audit trigger logs it.

alter table public.profiles
  add column lang text not null default 'en' check (lang in ('en', 'ne')),
  add column calendar text not null default 'bs' check (calendar in ('bs', 'ad'));

-- A null leaves that setting as it is.
create function public.set_my_display(
  p_lang text default null,
  p_calendar text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles
  set lang = coalesce(p_lang, lang),
      calendar = coalesce(p_calendar, calendar)
  where id = auth.uid() and is_active;

  if not found then
    raise exception 'Not logged in';
  end if;
end;
$$;

revoke execute on function public.set_my_display(text, text) from public, anon;
grant execute on function public.set_my_display(text, text) to authenticated;
