create table if not exists public.leads (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  business_name text,
  email text not null,
  phone text,
  category text,
  service text,
  budget text,
  description text,
  status text not null default 'new'
    check (status in ('new', 'contacted', 'negotiating', 'won', 'lost')),
  created_at timestamptz not null default now(),
  notes text not null default ''
);

create index if not exists leads_created_at_desc_idx
  on public.leads (created_at desc);

create table if not exists public.pricing (
  plan text primary key check (plan in ('starter', 'business', 'premium')),
  price text not null
);

alter table public.leads enable row level security;
alter table public.pricing enable row level security;

grant usage on schema public to anon, authenticated;
grant insert on public.leads to anon, authenticated;
grant select, update, delete on public.leads to authenticated;
grant select on public.pricing to anon, authenticated;
grant insert, update, delete on public.pricing to authenticated;

drop policy if exists "Public can submit a lead" on public.leads;
create policy "Public can submit a lead" on public.leads
  for insert to anon, authenticated with check (true);

drop policy if exists "Admins can manage leads" on public.leads;
create policy "Admins can manage leads" on public.leads
  for all to authenticated
  using ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
  with check ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

drop policy if exists "Public can read pricing" on public.pricing;
create policy "Public can read pricing" on public.pricing
  for select to anon, authenticated using (true);

drop policy if exists "Admins can manage pricing" on public.pricing;
create policy "Admins can manage pricing" on public.pricing
  for all to authenticated
  using ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
  with check ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

insert into public.pricing (plan, price)
values
  ('starter', '1 500 – 2 000 MAD'),
  ('business', '2 500 – 4 000 MAD'),
  ('premium', 'À partir de 5 000 MAD')
on conflict (plan) do nothing;
