-- T8 (developer's request, 2026-12-08): a photo for each category.
--
--   * Found online: free photos (CC0 or public domain) from Openverse, mostly
--     StockSnap. The app copies the small version into our own storage, so it
--     never depends on that site later, and keeps where it came from in
--     photo_credit (title, creator, licence, link).
--   * Or uploaded from the device (made small in the browser first).
--   * Public bucket: category photos are not private, and public links load
--     fast and can be cached (later, offline). Only the server uploads, after
--     checking "Add and edit products", so there are no storage policies for
--     the public keys. Old photo files are kept, never overwritten.

alter table public.categories
  add column photo_path text,
  add column photo_credit jsonb;

comment on column public.categories.photo_path is 'File in the category-photos bucket, or null.';
comment on column public.categories.photo_credit is 'Where an online photo came from: {title, creator, license, source, url}. null for uploads.';

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('category-photos', 'category-photos', true, 1048576, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;
