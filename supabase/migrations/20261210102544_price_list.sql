-- T19: the price list. Staff and agents hand today's selling prices to
-- customers and shops: on screen, as a PDF or an Excel file, and as one public
-- link that always shows today's prices. Developer's answers, 2026-12-10
-- (docs/superpowers/specs/2026-12-10-price-list-design.md, section 5):
--
--   * It is a list for outsiders: selling prices only. Never cost, profit,
--     stock on hand, suppliers or commission, not even for Prem Sir. The
--     readers below return the same fixed columns, and none of those.
--   * Each row is one size with a selling price, of a live product (deleted_at
--     is null on both). Sizes with no selling price are left out: the counter
--     can't sell them either. With its MRP and quantity deals, so the page can
--     show the discount and "2 for Rs 540"; grouped under category headings
--     (category sort, then name), then product name, then size order.
--   * Logged in: Reports → Price list, for "See and download the price list"
--     (pricelist.view): price_list_items().
--   * The public link: one link for the whole list, always today's prices,
--     opened without a login: public_price_list(token), and the company's
--     name, address and phone for its header: public_price_company(token).
--     A wrong or switched-off token gets nothing (no hint whether it existed).
--   * Only Prem Sir (Super Admin) switches the link on or off or makes a new
--     one (the old one stops at once): set_price_link(). Anyone with
--     pricelist.view can copy or share it while it is on: price_link() gives
--     them the token only then.
--   * The link lives in a tiny one-row table (builder's choice), read and
--     changed only through these functions; nobody reads the table directly.
--     The token is 64 hex characters from two random UUIDs (244 random bits),
--     which works on Supabase and PGlite alike. Off until Prem Sir switches it
--     on. Changes are in the change log, for Prem Sir only (it holds the
--     token). It is a setting, not a record: never deleted, not in Deleted items.


-- ------------------------------------------------------------ The link

create table public.price_list_link (
  id         boolean primary key default true check (id),
  token      text not null,
  is_on      boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) default auth.uid()
);

comment on table public.price_list_link is
  'The public price list link, one row (T19). Only Super Admin changes it, through set_price_link().';
comment on column public.price_list_link.token is 'The secret in the public address. A new one stops the old address at once.';
comment on column public.price_list_link.is_on is 'The public address works (T19). Off at first.';

insert into public.price_list_link (token)
values (replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''));

create trigger price_list_link_touch before update on public.price_list_link
for each row execute function public.touch_updated_at();
create trigger price_list_link_audit after insert or update or delete on public.price_list_link
for each row execute function public.audit_row('super_admin', 'id');

-- Read and changed only through the functions below.
alter table public.price_list_link enable row level security;
revoke all on public.price_list_link from anon, authenticated;


-- ------------------------------------------------------------ The rows

-- What every reader returns, when p_show (each reader below passes its own
-- check). Nobody calls it directly.
create function public.price_list_rows(p_show boolean)
returns table (
  variant_id uuid, variant_code text, size text, unit text, pack_size integer,
  mrp_paisa bigint, price_paisa bigint, qty_prices jsonb,
  product_id uuid, product_code text, product_name text, product_photo text,
  category_id uuid, category_name text, category_photo text, category_sort integer,
  brand_id uuid, brand_name text
)
language sql
stable
security definer
set search_path = ''
as $$
  select v.id, v.code, v.size, v.unit, v.pack_size,
         v.mrp_paisa, v.price_paisa, v.qty_prices,
         p.id, p.code, p.name, p.photo_path,
         c.id, c.name, c.photo_path, c.sort,
         b.id, b.name
  from public.product_variants v
  join public.products p on p.id = v.product_id and p.deleted_at is null
  join public.categories c on c.id = p.category_id and c.deleted_at is null
  left join public.brands b on b.id = p.brand_id and b.deleted_at is null
  where p_show
    and v.deleted_at is null
    and v.price_paisa is not null
  order by c.sort, c.name, c.id, p.name, p.code, v.sort, v.ordinal;
$$;

revoke execute on function public.price_list_rows(boolean) from public, anon, authenticated;


-- Logged in, with "See and download the price list".
create function public.price_list_items()
returns table (
  variant_id uuid, variant_code text, size text, unit text, pack_size integer,
  mrp_paisa bigint, price_paisa bigint, qty_prices jsonb,
  product_id uuid, product_code text, product_name text, product_photo text,
  category_id uuid, category_name text, category_photo text, category_sort integer,
  brand_id uuid, brand_name text
)
language sql
stable
security definer
set search_path = ''
as $$
  select * from public.price_list_rows(public.has_permission('pricelist.view'));
$$;

revoke execute on function public.price_list_items() from public, anon;
grant execute on function public.price_list_items() to authenticated;


-- Anyone, logged in or not, with the live token.
create function public.public_price_list(p_token text)
returns table (
  variant_id uuid, variant_code text, size text, unit text, pack_size integer,
  mrp_paisa bigint, price_paisa bigint, qty_prices jsonb,
  product_id uuid, product_code text, product_name text, product_photo text,
  category_id uuid, category_name text, category_photo text, category_sort integer,
  brand_id uuid, brand_name text
)
language sql
stable
security definer
set search_path = ''
as $$
  select * from public.price_list_rows(
    exists (select 1 from public.price_list_link l where l.is_on and l.token = p_token));
$$;

revoke execute on function public.public_price_list(text) from public;
grant execute on function public.public_price_list(text) to anon, authenticated;


-- The public page's header: the company's name, address and phone (no PAN).
create function public.public_price_company(p_token text)
returns table (name text, address text, phone text)
language sql
stable
security definer
set search_path = ''
as $$
  select s.company_name, s.company_address, s.company_phone
  from public.company_settings s
  where s.id
    and exists (select 1 from public.price_list_link l where l.is_on and l.token = p_token);
$$;

revoke execute on function public.public_price_company(text) from public;
grant execute on function public.public_price_company(text) to anon, authenticated;


-- ------------------------------------------------------------ Seeing and changing the link

-- For those who see the price list: is the link on, and (while it is on) its
-- token to copy or share. Prem Sir always gets the token.
create function public.price_link()
returns table (token text, is_on boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select case when l.is_on or public.is_super_admin() then l.token end, l.is_on
  from public.price_list_link l
  where public.has_permission('pricelist.view');
$$;

revoke execute on function public.price_link() from public, anon;
grant execute on function public.price_link() to authenticated;


-- Prem Sir only: switch the link on or off, and (p_new_token) replace the
-- token so the old address stops at once. Returns the token now in use.
create function public.set_price_link(p_on boolean, p_new_token boolean default false)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token text;
begin
  if not public.is_super_admin() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_on is null then
    raise exception 'bad_value';
  end if;

  update public.price_list_link l
  set is_on = p_on,
      token = case when coalesce(p_new_token, false)
                   then replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
                   else l.token end,
      updated_by = auth.uid()
  where l.id
  returning l.token into v_token;

  return v_token;
end;
$$;

revoke execute on function public.set_price_link(boolean, boolean) from public, anon;
grant execute on function public.set_price_link(boolean, boolean) to authenticated;
