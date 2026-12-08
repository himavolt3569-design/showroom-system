-- T8: categories, sub-categories and brands (spec section 1, Q10, W1).
--
--   * Names are typed freely (a type-or-pick box, not a fixed list). The same
--     name in other letter case or with extra spaces is the same thing:
--     "harpic", " HARPIC " and "Harpic" are one brand. Spaces are tidied on
--     save, and names are unique among live rows, ignoring letter case.
--   * pick_or_add_*() returns the live row with that name, or adds it. The
--     product form (T9) and the Categories pages use them.
--   * Main categories (is_main) show as big photo tiles; the rest are in the
--     searchable list (100+ categories, designs/REVIEW.md).
--   * T7 rules: nothing is really deleted (deleted_at / deleted_by), every change
--     is logged (audit_row), deleted rows show in Deleted items.
--   * Who may do what (T6): read with "See products" (products.view), add,
--     rename and delete with "Add and edit products" (products.edit).
--   * A category with live sub-categories can't be deleted; a sub-category
--     can't be live under a deleted category. (T9 adds: nor with products.)

-- Tidies a name: no spaces at the ends, one space between words.
create function public.tidy_name()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.name := regexp_replace(btrim(new.name), '\s+', ' ', 'g');
  return new;
end;
$$;

revoke execute on function public.tidy_name() from public, anon, authenticated;


create table public.categories (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(name) between 1 and 60),
  is_main    boolean not null default false,
  sort       integer not null default 100,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles (id) default auth.uid(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid references public.profiles (id)
);

comment on table public.categories is 'Product categories (T8). is_main = shown as a big tile.';

create unique index categories_name_key on public.categories (lower(name)) where deleted_at is null;

create table public.sub_categories (
  id          uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.categories (id),
  name        text not null check (char_length(name) between 1 and 60),
  created_at  timestamptz not null default now(),
  created_by  uuid references public.profiles (id) default auth.uid(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz,
  deleted_by  uuid references public.profiles (id)
);

comment on table public.sub_categories is 'Sub-categories, one level under a category (T8).';

create unique index sub_categories_name_key on public.sub_categories (category_id, lower(name)) where deleted_at is null;

create table public.brands (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(name) between 1 and 60),
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles (id) default auth.uid(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid references public.profiles (id)
);

comment on table public.brands is 'Brands, his own and other companies'' (T8).';

create unique index brands_name_key on public.brands (lower(name)) where deleted_at is null;


-- Tidy names, keep updated_at, stamp deletes, log every change.
create trigger categories_tidy before insert or update of name on public.categories
for each row execute function public.tidy_name();
create trigger sub_categories_tidy before insert or update of name on public.sub_categories
for each row execute function public.tidy_name();
create trigger brands_tidy before insert or update of name on public.brands
for each row execute function public.tidy_name();

create trigger categories_touch before update on public.categories
for each row execute function public.touch_updated_at();
create trigger sub_categories_touch before update on public.sub_categories
for each row execute function public.touch_updated_at();
create trigger brands_touch before update on public.brands
for each row execute function public.touch_updated_at();

create trigger categories_stamp_deleted before update of deleted_at on public.categories
for each row execute function public.stamp_deleted();
create trigger sub_categories_stamp_deleted before update of deleted_at on public.sub_categories
for each row execute function public.stamp_deleted();
create trigger brands_stamp_deleted before update of deleted_at on public.brands
for each row execute function public.stamp_deleted();

create trigger categories_audit after insert or update or delete on public.categories
for each row execute function public.audit_row('all', 'id');
create trigger sub_categories_audit after insert or update or delete on public.sub_categories
for each row execute function public.audit_row('all', 'id');
create trigger brands_audit after insert or update or delete on public.brands
for each row execute function public.audit_row('all', 'id');


-- A category with live sub-categories can't be deleted.
create function public.category_delete_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.deleted_at is not null and old.deleted_at is null
     and exists (select 1 from public.sub_categories s where s.category_id = new.id and s.deleted_at is null) then
    raise exception 'category_in_use' using hint = 'Delete or move its sub-categories first';
  end if;
  return new;
end;
$$;

revoke execute on function public.category_delete_check() from public, anon, authenticated;

create trigger categories_delete_check before update of deleted_at on public.categories
for each row execute function public.category_delete_check();

-- A live sub-category needs a live category (also when one is restored).
create function public.sub_category_parent_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.deleted_at is null
     and exists (select 1 from public.categories c where c.id = new.category_id and c.deleted_at is not null) then
    raise exception 'category_deleted';
  end if;
  return new;
end;
$$;

revoke execute on function public.sub_category_parent_check() from public, anon, authenticated;

create trigger sub_categories_parent_check before insert or update of deleted_at, category_id on public.sub_categories
for each row execute function public.sub_category_parent_check();


-- Type or pick: the live row with this name (any letter case), or a new one.
-- Run with the caller's own rights, so RLS decides who may add.
-- Returns {"id", "name", "added"}.
create function public.pick_or_add_category(p_name text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_name text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v_row public.categories;
begin
  if v_name = '' or char_length(v_name) > 60 then
    raise exception 'bad_name';
  end if;
  select * into v_row from public.categories c where lower(c.name) = lower(v_name) and c.deleted_at is null;
  if found then
    return jsonb_build_object('id', v_row.id, 'name', v_row.name, 'added', false);
  end if;
  begin
    -- The first 10 categories become tiles; after that, Super Admin picks.
    insert into public.categories (name, is_main)
    values (v_name, (select count(*) < 10 from public.categories c where c.is_main and c.deleted_at is null))
    returning * into v_row;
    return jsonb_build_object('id', v_row.id, 'name', v_row.name, 'added', true);
  exception when unique_violation then
    -- Someone added the same name at the same moment: use theirs.
    select * into v_row from public.categories c where lower(c.name) = lower(v_name) and c.deleted_at is null;
    return jsonb_build_object('id', v_row.id, 'name', v_row.name, 'added', false);
  end;
end;
$$;

create function public.pick_or_add_sub_category(p_category uuid, p_name text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_name text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v_row public.sub_categories;
begin
  if v_name = '' or char_length(v_name) > 60 then
    raise exception 'bad_name';
  end if;
  select * into v_row from public.sub_categories s
  where s.category_id = p_category and lower(s.name) = lower(v_name) and s.deleted_at is null;
  if found then
    return jsonb_build_object('id', v_row.id, 'name', v_row.name, 'added', false);
  end if;
  begin
    insert into public.sub_categories (category_id, name) values (p_category, v_name) returning * into v_row;
    return jsonb_build_object('id', v_row.id, 'name', v_row.name, 'added', true);
  exception when unique_violation then
    select * into v_row from public.sub_categories s
    where s.category_id = p_category and lower(s.name) = lower(v_name) and s.deleted_at is null;
    return jsonb_build_object('id', v_row.id, 'name', v_row.name, 'added', false);
  end;
end;
$$;

create function public.pick_or_add_brand(p_name text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_name text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v_row public.brands;
begin
  if v_name = '' or char_length(v_name) > 60 then
    raise exception 'bad_name';
  end if;
  select * into v_row from public.brands b where lower(b.name) = lower(v_name) and b.deleted_at is null;
  if found then
    return jsonb_build_object('id', v_row.id, 'name', v_row.name, 'added', false);
  end if;
  begin
    insert into public.brands (name) values (v_name) returning * into v_row;
    return jsonb_build_object('id', v_row.id, 'name', v_row.name, 'added', true);
  exception when unique_violation then
    select * into v_row from public.brands b where lower(b.name) = lower(v_name) and b.deleted_at is null;
    return jsonb_build_object('id', v_row.id, 'name', v_row.name, 'added', false);
  end;
end;
$$;

revoke execute on function public.pick_or_add_category(text) from public, anon;
revoke execute on function public.pick_or_add_sub_category(uuid, text) from public, anon;
revoke execute on function public.pick_or_add_brand(text) from public, anon;
grant execute on function public.pick_or_add_category(text) to authenticated;
grant execute on function public.pick_or_add_sub_category(uuid, text) to authenticated;
grant execute on function public.pick_or_add_brand(text) to authenticated;


-- Who may read and change what.
alter table public.categories enable row level security;
alter table public.sub_categories enable row level security;
alter table public.brands enable row level security;

revoke all on public.categories, public.sub_categories, public.brands from anon, authenticated;
grant select on public.categories, public.sub_categories, public.brands to authenticated;
grant insert (name, is_main, sort), update (name, is_main, sort, deleted_at) on public.categories to authenticated;
grant insert (category_id, name), update (name, deleted_at) on public.sub_categories to authenticated;
grant insert (name), update (name, deleted_at) on public.brands to authenticated;

create policy "See products: read categories"
on public.categories for select to authenticated
using ((select public.has_permission('products.view')) or (select public.has_permission('products.edit')));
create policy "Edit products: add categories"
on public.categories for insert to authenticated
with check ((select public.has_permission('products.edit')));
create policy "Edit products: change categories"
on public.categories for update to authenticated
using ((select public.has_permission('products.edit'))) with check ((select public.has_permission('products.edit')));

create policy "See products: read sub-categories"
on public.sub_categories for select to authenticated
using ((select public.has_permission('products.view')) or (select public.has_permission('products.edit')));
create policy "Edit products: add sub-categories"
on public.sub_categories for insert to authenticated
with check ((select public.has_permission('products.edit')));
create policy "Edit products: change sub-categories"
on public.sub_categories for update to authenticated
using ((select public.has_permission('products.edit'))) with check ((select public.has_permission('products.edit')));

create policy "See products: read brands"
on public.brands for select to authenticated
using ((select public.has_permission('products.view')) or (select public.has_permission('products.edit')));
create policy "Edit products: add brands"
on public.brands for insert to authenticated
with check ((select public.has_permission('products.edit')));
create policy "Edit products: change brands"
on public.brands for update to authenticated
using ((select public.has_permission('products.edit'))) with check ((select public.has_permission('products.edit')));


-- Deleted items: the new tables join the list.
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
where b.deleted_at is not null;
