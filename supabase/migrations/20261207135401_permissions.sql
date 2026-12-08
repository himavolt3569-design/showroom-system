-- T6: permissions in 3 layers (spec section 2, W8).
--
--   1. Global switch (feature_switches): a permission off for everyone except
--      Super Admin.
--   2. Role (roles + role_permissions): the default switches for Manager,
--      Storekeeper, Accountant, Salesman, Agent... Super Admin adds and renames
--      roles himself (developer, 2026-12-07).
--   3. Per person (person_permissions): on or off for one person, whatever their
--      role says (Manager A ≠ Manager B). null = follow the role.
--
-- has_permission(key) puts them together, in this order:
--   login off → no · Super Admin → yes · Super Admin-only permission (cost,
--   profit) → no · global switch off → no · person's own switch → that ·
--   otherwise → the role's switch.
-- RLS and the server both call it, so a hidden button can't be bypassed.
-- Nothing here is deleted: switches are turned on and off by updating rows.

-- The permissions that exist. Labels are in the app (src/messages/*.json).
create table public.permissions (
  key              text primary key check (key ~ '^[a-z]+(\.[a-z_]+)+$'),
  group_key        text not null,
  sort             integer not null,
  phase            smallint not null default 1 check (phase in (1, 2, 3)),
  super_admin_only boolean not null default false
);

comment on table public.permissions is 'Every permission key (T6). Labels live in the app.';

insert into public.permissions (key, group_key, sort, phase, super_admin_only) values
  ('products.view',     'products', 10, 1, false),
  ('products.edit',     'products', 20, 1, false),
  ('prices.edit',       'products', 30, 1, false),
  ('stock.view',        'stock',    40, 1, false),
  ('stock.move',        'stock',    50, 1, false),
  ('stock.adjust',      'stock',    60, 1, false),
  ('stock.count',       'stock',    70, 1, false),
  ('writeoffs.approve', 'stock',    80, 1, false),
  ('expiry.view',       'stock',    90, 1, false),
  ('barcodes.print',    'stock',   100, 1, false),
  ('pricelist.view',    'reports', 110, 1, false),
  ('reports.view',      'reports', 120, 1, false),
  ('records.view',      'reports', 130, 1, false),
  ('purchase.manage',   'purchase',140, 1, false),
  ('staff.view',        'people',  150, 1, false),
  ('sales.create',      'sales',   160, 2, false),
  ('sales.cancel',      'sales',   170, 2, false),
  ('discounts.give',    'sales',   180, 2, false),
  ('shops.manage',      'sales',   190, 2, false),
  ('cash.collect',      'sales',   200, 2, false),
  -- Never for staff, even if switched on by mistake (spec Q18, Q78).
  ('cost.view',         'money',   210, 1, true),
  ('profit.view',       'money',   220, 1, true);


-- Layer 1: on/off for everyone except Super Admin. One row per permission.
create table public.feature_switches (
  permission_key text primary key references public.permissions (key),
  is_on          boolean not null default true,
  updated_at     timestamptz not null default now(),
  updated_by     uuid references public.profiles (id) default auth.uid()
);

insert into public.feature_switches (permission_key) select key from public.permissions;


-- Layer 2: roles and their default switches.
create table public.roles (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (btrim(name) <> '' and length(name) <= 40),
  sort       integer not null default 100,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles (id) default auth.uid(),
  updated_at timestamptz not null default now()
);

create unique index roles_name_key on public.roles (lower(btrim(name)));

create table public.role_permissions (
  role_id        uuid not null references public.roles (id),
  permission_key text not null references public.permissions (key),
  allowed        boolean not null,
  updated_at     timestamptz not null default now(),
  updated_by     uuid references public.profiles (id) default auth.uid(),
  primary key (role_id, permission_key)
);

-- The starting roles (developer, 2026-12-07) and what each can do by default.
insert into public.roles (name, sort) values
  ('Manager', 10), ('Storekeeper', 20), ('Accountant', 30), ('Salesman', 40), ('Agent', 50);

insert into public.role_permissions (role_id, permission_key, allowed)
select r.id, p.key, p.key = any (case r.name
    when 'Manager' then array['products.view', 'products.edit', 'stock.view', 'stock.move', 'stock.adjust',
      'stock.count', 'expiry.view', 'barcodes.print', 'pricelist.view', 'reports.view', 'purchase.manage',
      'staff.view', 'sales.create', 'sales.cancel', 'shops.manage', 'cash.collect']
    when 'Storekeeper' then array['products.view', 'stock.view', 'stock.move', 'stock.adjust', 'stock.count',
      'expiry.view', 'barcodes.print']
    when 'Accountant' then array['products.view', 'stock.view', 'pricelist.view', 'reports.view',
      'purchase.manage', 'cash.collect']
    when 'Salesman' then array['products.view', 'stock.view', 'expiry.view', 'pricelist.view', 'sales.create']
    when 'Agent' then array['products.view', 'pricelist.view', 'sales.create', 'shops.manage', 'cash.collect']
  end)
from public.roles r
cross join public.permissions p
where not p.super_admin_only;


-- Each staff member has one role. Super Admin needs none.
alter table public.profiles add column role_id uuid references public.roles (id);


-- Layer 3: one person's own switches. null = follow their role.
create table public.person_permissions (
  profile_id     uuid not null references public.profiles (id),
  permission_key text not null references public.permissions (key),
  allowed        boolean,
  updated_at     timestamptz not null default now(),
  updated_by     uuid references public.profiles (id) default auth.uid(),
  primary key (profile_id, permission_key)
);


-- Stamps when and by whom a switch was last changed (the app can't set these itself).
create function public.stamp_updated()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;

create trigger feature_switches_stamp before update on public.feature_switches
for each row execute function public.stamp_updated();
create trigger role_permissions_stamp before update on public.role_permissions
for each row execute function public.stamp_updated();
create trigger person_permissions_stamp before update on public.person_permissions
for each row execute function public.stamp_updated();
create trigger roles_touch before update on public.roles
for each row execute function public.touch_updated_at();


-- The one check. For any person; the server and tests use it with the secret key.
create function public.has_permission_for(p_user uuid, p_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when perm.key is null then false                -- no such permission (a typo)
    when p.id is null or not p.is_active then false -- no login, or switched off
    when p.role = 'super_admin' then true
    when perm.super_admin_only then false
    when not coalesce(fs.is_on, true) then false
    when pp.allowed is not null then pp.allowed
    else coalesce(rp.allowed, false)
  end
  from (select 1) as one
  left join public.permissions perm on perm.key = p_key
  left join public.profiles p on p.id = p_user
  left join public.feature_switches fs on fs.permission_key = p_key
  left join public.person_permissions pp on pp.profile_id = p_user and pp.permission_key = p_key
  left join public.role_permissions rp on rp.role_id = p.role_id and rp.permission_key = p_key;
$$;

-- For the logged-in person (RLS and the app).
create function public.has_permission(p_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.has_permission_for(auth.uid(), p_key);
$$;

-- Everything the logged-in person may do, in one call (the app reads it once per page).
create function public.my_permissions()
returns setof text
language sql
stable
security definer
set search_path = ''
as $$
  select perm.key from public.permissions perm
  where public.has_permission_for(auth.uid(), perm.key)
  order by perm.sort;
$$;

revoke execute on function public.has_permission_for(uuid, text) from public, anon, authenticated;
revoke execute on function public.has_permission(text) from public, anon;
revoke execute on function public.my_permissions() from public, anon;
grant execute on function public.has_permission_for(uuid, text) to service_role;
grant execute on function public.has_permission(text) to authenticated, service_role;
grant execute on function public.my_permissions() to authenticated, service_role;


-- Who may read and change what. Super Admin changes everything, as himself
-- (so T7's log knows who did it). Nobody deletes.
alter table public.permissions enable row level security;
alter table public.feature_switches enable row level security;
alter table public.roles enable row level security;
alter table public.role_permissions enable row level security;
alter table public.person_permissions enable row level security;

revoke all on public.permissions, public.feature_switches, public.roles, public.role_permissions,
  public.person_permissions from anon, authenticated;

grant select on public.permissions, public.feature_switches, public.roles, public.role_permissions
  to authenticated;
grant select on public.person_permissions to authenticated;
grant update (is_on) on public.feature_switches to authenticated;
grant insert (name, sort) , update (name, sort) on public.roles to authenticated;
grant insert (role_id, permission_key, allowed), update (allowed) on public.role_permissions to authenticated;
grant insert (profile_id, permission_key, allowed), update (allowed) on public.person_permissions to authenticated;
grant update (role_id) on public.profiles to authenticated;

create policy "Logged-in people read the permission list"
on public.permissions for select to authenticated using ((select public.is_active_user()));

create policy "Logged-in people read the global switches"
on public.feature_switches for select to authenticated using ((select public.is_active_user()));
create policy "Super Admin changes the global switches"
on public.feature_switches for update to authenticated
using ((select public.is_super_admin())) with check ((select public.is_super_admin()));

create policy "Logged-in people read the roles"
on public.roles for select to authenticated using ((select public.is_active_user()));
create policy "Super Admin adds roles"
on public.roles for insert to authenticated with check ((select public.is_super_admin()));
create policy "Super Admin renames roles"
on public.roles for update to authenticated
using ((select public.is_super_admin())) with check ((select public.is_super_admin()));

create policy "Logged-in people read the role switches"
on public.role_permissions for select to authenticated using ((select public.is_active_user()));
create policy "Super Admin sets role switches"
on public.role_permissions for insert to authenticated with check ((select public.is_super_admin()));
create policy "Super Admin changes role switches"
on public.role_permissions for update to authenticated
using ((select public.is_super_admin())) with check ((select public.is_super_admin()));

create policy "Own switches, or everyone's for Super Admin"
on public.person_permissions for select to authenticated
using (profile_id = (select auth.uid()) or (select public.is_super_admin()));
create policy "Super Admin sets a person's switches"
on public.person_permissions for insert to authenticated with check ((select public.is_super_admin()));
create policy "Super Admin changes a person's switches"
on public.person_permissions for update to authenticated
using ((select public.is_super_admin())) with check ((select public.is_super_admin()));

-- Staff with "See staff" may read the staff list (not change it).
drop policy "Own profile, or every profile for Super Admin" on public.profiles;
create policy "Own profile, or every profile for Super Admin or staff.view"
on public.profiles for select to authenticated
using (
  id = (select auth.uid())
  or (select public.is_super_admin())
  or (select public.has_permission('staff.view'))
);
