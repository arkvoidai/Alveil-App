-- ALVEIL Supabase Schema
-- Privacy invariant: ALVEIL NEVER stores spreadsheet contents or cell values in Supabase.
-- Only waitlist entries, user plan profiles, and rule/mapping recipe configurations are persisted.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- 1. Waitlist
-- ---------------------------------------------------------------------------
create table if not exists public.waitlist (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (
    char_length(email) <= 320
    and email ~* '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$'
  ),
  interest text not null check (
    interest in ('finance', 'operations', 'analyst', 'freelancer', 'team', 'other')
  ),
  note text check (note is null or char_length(note) <= 500),
  source text check (source is null or char_length(source) <= 64),
  created_at timestamptz not null default now()
);

alter table public.waitlist enable row level security;

-- Clients may only INSERT; nobody can SELECT, UPDATE, or DELETE waitlist rows from the client.
drop policy if exists "waitlist_insert_only" on public.waitlist;
create policy "waitlist_insert_only"
  on public.waitlist
  for insert
  to anon, authenticated
  with check (true);

revoke select, update, delete on public.waitlist from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Profiles & Entitlements
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text check (display_name is null or char_length(display_name) <= 120),
  plan text not null default 'free' check (plan in ('free', 'pro', 'business')),
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

-- Users can read only their own profile row; plan cannot be updated from the client.
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
  on public.profiles
  for select
  to authenticated
  using (auth.uid() = id);

revoke insert, update, delete on public.profiles from anon, authenticated;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    nullif(trim(coalesce(new.raw_user_meta_data ->> 'display_name', '')), '')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row
  execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- 3. Saved Recipes (configuration metadata only, never spreadsheet row data)
-- ---------------------------------------------------------------------------
create table if not exists public.recipes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  kind text not null check (kind in ('cleaning', 'validation', 'mapping')),
  version int not null default 1 check (version >= 1),
  payload jsonb not null check (pg_column_size(payload) <= 65536),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists recipes_user_id_idx on public.recipes (user_id);

alter table public.recipes enable row level security;

drop policy if exists "recipes_own_select" on public.recipes;
create policy "recipes_own_select"
  on public.recipes
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "recipes_own_insert" on public.recipes;
create policy "recipes_own_insert"
  on public.recipes
  for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "recipes_own_update" on public.recipes;
create policy "recipes_own_update"
  on public.recipes
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "recipes_own_delete" on public.recipes;
create policy "recipes_own_delete"
  on public.recipes
  for delete
  to authenticated
  using (auth.uid() = user_id);

create or replace function public.touch_recipes_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists recipes_set_updated_at on public.recipes;
create trigger recipes_set_updated_at
  before update on public.recipes
  for each row
  execute function public.touch_recipes_updated_at();
