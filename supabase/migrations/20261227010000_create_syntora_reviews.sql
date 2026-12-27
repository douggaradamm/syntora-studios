create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  display_name text not null default 'Client anonyme'
    check (char_length(display_name) between 1 and 80),
  rating smallint not null check (rating between 1 and 5),
  comment text not null
    check (char_length(btrim(comment)) between 10 and 1200),
  status text not null default 'pending'
    check (status in ('pending', 'published', 'rejected')),
  created_at timestamptz not null default now()
);

create index if not exists reviews_status_created_at_idx
  on public.reviews (status, created_at desc);

alter table public.reviews enable row level security;
grant usage on schema public to anon, authenticated;
grant insert, select on public.reviews to anon, authenticated;
grant update, delete on public.reviews to authenticated;

drop policy if exists "Public can submit pending reviews" on public.reviews;
create policy "Public can submit pending reviews" on public.reviews
  for insert to anon, authenticated
  with check (status = 'pending');

drop policy if exists "Public can read published reviews" on public.reviews;
create policy "Public can read published reviews" on public.reviews
  for select to anon, authenticated
  using (status = 'published');

drop policy if exists "Admins can manage reviews" on public.reviews;
create policy "Admins can manage reviews" on public.reviews
  for all to authenticated
  using ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
  with check ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');
