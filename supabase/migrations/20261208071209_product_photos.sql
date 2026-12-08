-- Product photos (developer's request, 2026-12-08), like category photos (T8):
--
--   * Found online (free CC0 / public-domain photos from Openverse, copied into
--     our own storage, with where it came from in photo_credit), or uploaded
--     from the device (made small in the browser first).
--   * Public bucket: product photos are not private, and public links load fast
--     and can be cached (later, offline). Only the server uploads, after
--     checking "Add and edit products", so there are no storage policies for
--     the public keys. Old photo files are kept, never overwritten.

alter table public.products
  add column photo_path text,
  add column photo_credit jsonb;

comment on column public.products.photo_path is 'File in the product-photos bucket, or null.';
comment on column public.products.photo_credit is 'Where an online photo came from: {title, creator, license, source, url}. null for uploads.';

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-photos', 'product-photos', true, 1048576, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;
