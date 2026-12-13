-- T27: shops and showrooms (Phase 2, part 1). Design:
-- docs/superpowers/specs/2026-12-12-shops-and-showrooms-design.md
--
--   * shops: one list of both kinds. An own showroom also gets a place in
--     locations, so every page that reads places works as it is. An external
--     shop never has one, so its goods can't reach the stock numbers.
--   * save_shop() and set_shop_active() are the only way to write one (besides
--     its photo). They keep the showroom's name and on/off the same in both rows.
--   * Nothing is deleted: a branch is switched off, a showroom only when it is
--     empty with no write-off waiting and no count unfinished.
--   * shop_documents: photos of papers, up to 10 a shop. Removing one is a soft
--     delete (Deleted items).
--   * "Add and edit shops" is in use from here. Own showrooms and switching on
--     or off are Super Admin's. Agents lose it until part 5, when they get
--     their own shops only.

create table public.shops (
  id           uuid primary key default gen_random_uuid(),
  kind         text not null check (kind in ('showroom', 'external')),
  name         text not null check (char_length(name) between 1 and 60),
  -- The owner of an external shop, the manager of a showroom.
  contact_name text check (char_length(contact_name) between 1 and 100),
  phone        text check (phone ~ '^\+?[0-9][0-9 -]{5,18}[0-9]$'),
  address      text check (char_length(address) between 1 and 200),
  pan_vat      text check (pan_vat ~ '^[0-9]{9}$'),
  -- The map spot: inside Nepal, so numbers typed the wrong way round are refused.
  lat          numeric(9, 6) check (lat between 26 and 31),
  lng          numeric(9, 6) check (lng between 80 and 89),
  note         text check (char_length(note) between 1 and 300),
  -- File in the private shop-files bucket, in this shop's own folder.
  photo_path   text check (photo_path ~ '^[0-9a-f-]{36}/[0-9]{1,20}\.(webp|jpg|png)$'),
  is_active    boolean not null default true,
  location_id  uuid unique references public.locations (id),
  created_at   timestamptz not null default now(),
  created_by   uuid references public.profiles (id) default auth.uid(),
  updated_at   timestamptz not null default now(),
  check ((kind = 'showroom') = (location_id is not null)),
  check (kind <> 'external' or (contact_name is not null and phone is not null)),
  check ((lat is null) = (lng is null)),
  check (photo_path like id::text || '/%')
);

comment on table public.shops is 'Branches (T27): own showrooms, which also have a place in locations, and external shops, which never do.';

-- Never used twice, also when one is off: old bills name them.
create unique index shops_name_key on public.shops (lower(name));

create function public.tidy_shop()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.name := regexp_replace(btrim(new.name), '\s+', ' ', 'g');
  new.contact_name := nullif(regexp_replace(btrim(coalesce(new.contact_name, '')), '\s+', ' ', 'g'), '');
  new.phone := nullif(btrim(coalesce(new.phone, '')), '');
  new.address := nullif(regexp_replace(btrim(coalesce(new.address, '')), '\s+', ' ', 'g'), '');
  new.pan_vat := nullif(btrim(coalesce(new.pan_vat, '')), '');
  new.note := nullif(regexp_replace(btrim(coalesce(new.note, '')), '\s+', ' ', 'g'), '');
  return new;
end;
$$;

revoke execute on function public.tidy_shop() from public, anon, authenticated;

create trigger shops_tidy before insert or update on public.shops
for each row execute function public.tidy_shop();
create trigger shops_touch before update on public.shops
for each row execute function public.touch_updated_at();
create trigger shops_audit after insert or update or delete on public.shops
for each row execute function public.audit_row('all', 'id');


-- "Add and edit shops"; a showroom only for Super Admin.
create function public.may_edit_shop(p_shop uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.has_permission('shops.manage')
    and exists (select 1 from public.shops s where s.id = p_shop and (s.kind = 'external' or public.is_super_admin()));
$$;

revoke execute on function public.may_edit_shop(uuid) from public, anon;
grant execute on function public.may_edit_shop(uuid) to authenticated, service_role;

alter table public.shops enable row level security;
revoke all on public.shops from anon, authenticated;
grant select on public.shops to authenticated;
grant update (photo_path) on public.shops to authenticated;

create policy "Add and edit shops: read shops"
on public.shops for select to authenticated using ((select public.has_permission('shops.manage')));
create policy "Add and edit shops: change the photo"
on public.shops for update to authenticated
using (public.may_edit_shop(id)) with check (public.may_edit_shop(id));


-- ------------------------------------------------------------ Documents

create table public.shop_documents (
  id         uuid primary key default gen_random_uuid(),
  shop_id    uuid not null references public.shops (id),
  name       text not null check (char_length(name) between 1 and 60),
  path       text not null check (path ~ '^[0-9a-f-]{36}/[0-9]{1,20}\.(webp|jpg|png)$'),
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles (id) default auth.uid(),
  deleted_at timestamptz,
  deleted_by uuid references public.profiles (id),
  check (path like shop_id::text || '/%')
);

comment on table public.shop_documents is 'Photos of a branch''s papers (T27), at most 10 live ones each.';

create index shop_documents_shop_idx on public.shop_documents (shop_id, created_at);

create function public.shop_document_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.deleted_at is null then
    -- One at a time per shop, so two people can't both add the 10th.
    perform 1 from public.shops s where s.id = new.shop_id for no key update;
    if (select count(*) from public.shop_documents d
        where d.shop_id = new.shop_id and d.deleted_at is null and d.id <> new.id) >= 10 then
      raise exception 'too_many_documents';
    end if;
  end if;
  return new;
end;
$$;

revoke execute on function public.shop_document_check() from public, anon, authenticated;

create trigger shop_documents_tidy before insert or update of name on public.shop_documents
for each row execute function public.tidy_name();
create trigger shop_documents_check before insert or update of deleted_at on public.shop_documents
for each row execute function public.shop_document_check();
create trigger shop_documents_stamp_deleted before update of deleted_at on public.shop_documents
for each row execute function public.stamp_deleted();
create trigger shop_documents_audit after insert or update or delete on public.shop_documents
for each row execute function public.audit_row('all', 'id');

alter table public.shop_documents enable row level security;
revoke all on public.shop_documents from anon, authenticated;
grant select on public.shop_documents to authenticated;
grant insert (shop_id, name, path), update (deleted_at) on public.shop_documents to authenticated;

create policy "Add and edit shops: read documents"
on public.shop_documents for select to authenticated using ((select public.has_permission('shops.manage')));
create policy "Add and edit shops: add documents"
on public.shop_documents for insert to authenticated with check (public.may_edit_shop(shop_id));
create policy "Add and edit shops: remove documents"
on public.shop_documents for update to authenticated
using (public.may_edit_shop(shop_id)) with check (public.may_edit_shop(shop_id));

-- Photos and papers. 1 MB, not the 512 KB of other photos: a paper must stay readable.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('shop-files', 'shop-files', false, 1048576, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;


-- ------------------------------------------------------------ Writing

-- Add a branch (no "id") or change one. Returns its id.
-- p: {"id"?, "kind", "name", "contact_name", "phone", "address", "pan_vat", "lat", "lng", "note"}
create function public.save_shop(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind text := p ->> 'kind';
  v_name text := regexp_replace(btrim(coalesce(p ->> 'name', '')), '\s+', ' ', 'g');
  v_old public.shops;
  v_id uuid;
  v_place uuid;
begin
  if not public.has_permission('shops.manage') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;

  if nullif(p ->> 'id', '') is not null then
    select * into v_old from public.shops s where s.id = (p ->> 'id')::uuid for update;
    if not found then
      raise exception 'shop_gone';
    end if;
  end if;
  if (v_kind = 'showroom' or v_old.kind = 'showroom') and not public.is_super_admin() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if v_old.id is not null and v_kind is distinct from v_old.kind then
    raise exception 'kind_fixed';
  end if;
  -- Other branches' names are kept apart by shops_name_key.
  if exists (select 1 from public.locations l
             where l.deleted_at is null and lower(l.name) = lower(v_name) and l.id is distinct from v_old.location_id) then
    raise exception 'name_taken';
  end if;

  if v_old.id is null then
    if v_kind = 'showroom' then
      insert into public.locations (name, kind, selling_on) values (v_name, 'showroom', true) returning id into v_place;
    end if;
    insert into public.shops (kind, name, contact_name, phone, address, pan_vat, lat, lng, note, location_id)
    values (v_kind, v_name, p ->> 'contact_name', p ->> 'phone', p ->> 'address', p ->> 'pan_vat',
            (p ->> 'lat')::numeric, (p ->> 'lng')::numeric, p ->> 'note', v_place)
    returning id into v_id;
  else
    v_id := v_old.id;
    update public.shops
    set name = v_name, contact_name = p ->> 'contact_name', phone = p ->> 'phone', address = p ->> 'address',
        pan_vat = p ->> 'pan_vat', lat = (p ->> 'lat')::numeric, lng = (p ->> 'lng')::numeric, note = p ->> 'note'
    where id = v_id;
    update public.locations set name = v_name where id = v_old.location_id and name <> v_name;
  end if;
  return v_id;
exception
  when unique_violation then
    raise exception 'name_taken';
  when check_violation or not_null_violation or invalid_text_representation or numeric_value_out_of_range then
    raise exception 'bad_shop' using detail = sqlerrm;
end;
$$;

-- Switch a branch off or on (Super Admin). A showroom's place goes with it.
create function public.set_shop_active(p_id uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop public.shops;
  v_have bigint;
begin
  if not public.is_super_admin() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  select * into v_shop from public.shops s where s.id = p_id for update;
  if not found then
    raise exception 'shop_gone';
  end if;
  if v_shop.is_active = p_on then
    return;
  end if;

  if v_shop.location_id is not null and not p_on then
    -- Nothing may be added while we look. A slip or sale that waits here then
    -- finds the place gone (stock_movement_check). Counts and write-offs come
    -- first because approving one locks them in that order too.
    lock table public.stock_counts, public.write_offs, public.stock_movements in share row exclusive mode;
    if exists (select 1 from public.stock_counts c where c.location_id = v_shop.location_id and c.status in ('open', 'waiting')) then
      raise exception 'count_open';
    end if;
    -- Before the stock: pieces waiting to be written off can't be sent back.
    if exists (select 1 from public.write_offs w where w.location_id = v_shop.location_id and w.status = 'pending') then
      raise exception 'write_off_waiting';
    end if;
    select coalesce(sum(m.qty), 0) into v_have from public.stock_movements m where m.location_id = v_shop.location_id;
    if v_have <> 0 then
      raise exception 'has_stock' using detail = v_have::text;
    end if;
  end if;

  update public.locations set deleted_at = case when p_on then null else now() end where id = v_shop.location_id;
  update public.shops set is_active = p_on where id = p_id;
end;
$$;

revoke execute on function public.save_shop(jsonb) from public, anon;
revoke execute on function public.set_shop_active(uuid, boolean) from public, anon;
grant execute on function public.save_shop(jsonb) to authenticated, service_role;
grant execute on function public.set_shop_active(uuid, boolean) to authenticated, service_role;


-- ------------------------------------------------------------ Permissions

update public.permissions set phase = 1 where key = 'shops.manage';
update public.role_permissions rp set allowed = false
from public.roles r
where r.id = rp.role_id and r.name = 'Agent' and rp.permission_key = 'shops.manage';


-- ------------------------------------------------------------ Deleted items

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
where s.deleted_at is not null
union all
select 'shop_documents', d.id, s.name || ' › ' || d.name, d.deleted_at, d.deleted_by
from public.shop_documents d
join public.shops s on s.id = d.shop_id
where d.deleted_at is not null;
