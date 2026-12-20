-- FLIPRADAR — Fase 1 schema
-- Run in Supabase SQL Editor. Enable Email OTP in Authentication settings.

create extension if not exists pgcrypto;

create table if not exists public.searches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  keywords text not null,
  category text not null default 'Gaming',
  brand text,
  model text,
  min_price numeric(12,2) not null default 0 check (min_price >= 0),
  max_price numeric(12,2) not null default 0 check (max_price >= 0),
  min_net_profit numeric(12,2) not null default 0 check (min_net_profit >= 0),
  min_roi numeric(8,2) not null default 0 check (min_roi >= 0),
  include_terms text[] not null default '{}',
  exclude_terms text[] not null default '{}',
  conditions text[] not null default '{}',
  only_new_listings boolean not null default false,
  sort_by text not null default 'relevance' check (sort_by in ('relevance','price_asc','price_desc','newest','profit')),
  is_active boolean not null default true,
  notify_enabled boolean not null default true,
  last_run_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists searches_user_active_idx on public.searches(user_id, is_active);
create index if not exists searches_created_idx on public.searches(created_at desc);

alter table public.searches enable row level security;

drop policy if exists "Users can view own searches" on public.searches;
create policy "Users can view own searches" on public.searches
  for select using (auth.uid() = user_id);

drop policy if exists "Users can create own searches" on public.searches;
create policy "Users can create own searches" on public.searches
  for insert with check (auth.uid() = user_id);

drop policy if exists "Users can update own searches" on public.searches;
create policy "Users can update own searches" on public.searches
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Users can delete own searches" on public.searches;
create policy "Users can delete own searches" on public.searches
  for delete using (auth.uid() = user_id);

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists searches_updated_at on public.searches;
create trigger searches_updated_at before update on public.searches
for each row execute function public.set_updated_at();

-- No listings or market prices are seeded: real-data tables will be introduced
-- with the approved marketplace source integration in Phase 2.
