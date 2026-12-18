-- Migration 0001: Subscriptions, Billing Customers, Webhook Idempotency, Trials, Usage Counters, Rate Limits
-- Preserves initial supabase/schema.sql history without editing it.

-- 1. Migrate profiles plan check constraint ('free', 'pro', 'team') + trial fields
update public.profiles
set plan = 'team'
where plan = 'business';

alter table public.profiles
  drop constraint if exists profiles_plan_check;

alter table public.profiles
  add constraint profiles_plan_check check (plan in ('free', 'pro', 'team'));

alter table public.profiles
  add column if not exists trial_started_at timestamptz,
  add column if not exists trial_ends_at timestamptz,
  add column if not exists trial_used boolean not null default false,
  add column if not exists updated_at timestamptz not null default now();

-- 2. Billing Customers (provider mapping only; zero card details ever touch ALVEIL)
create table if not exists public.billing_customers (
  user_id uuid primary key references auth.users(id) on delete cascade,
  provider text not null check (provider in ('paddle', 'polar')),
  provider_customer_id text not null unique,
  email text check (email is null or char_length(email) <= 320),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.billing_customers enable row level security;

drop policy if exists "billing_customers_select_own" on public.billing_customers;
create policy "billing_customers_select_own"
  on public.billing_customers
  for select
  to authenticated
  using (auth.uid() = user_id);

revoke insert, update, delete on public.billing_customers from anon, authenticated;

-- 3. Subscriptions (authoritative server billing state synced by verified webhooks/reconciliation)
create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('paddle', 'polar')),
  provider_subscription_id text not null unique,
  plan text not null check (plan in ('free', 'pro', 'team')),
  billing_interval text not null check (billing_interval in ('monthly', 'annual')),
  status text not null check (status in ('trialing', 'active', 'past_due', 'canceled', 'paused', 'expired')),
  seat_quantity int not null default 1 check (seat_quantity between 1 and 100),
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  last_event_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists subscriptions_user_id_idx on public.subscriptions (user_id);

alter table public.subscriptions enable row level security;

drop policy if exists "subscriptions_select_own" on public.subscriptions;
create policy "subscriptions_select_own"
  on public.subscriptions
  for select
  to authenticated
  using (auth.uid() = user_id);

revoke insert, update, delete on public.subscriptions from anon, authenticated;

-- 4. Billing Webhook Events (idempotency log keyed by provider event_id; service_role only)
create table if not exists public.billing_events (
  event_id text primary key,
  provider text not null check (provider in ('paddle', 'polar')),
  event_type text not null,
  occurred_at timestamptz not null,
  subscription_id text,
  payload_hash text not null,
  status text not null check (status in ('processed', 'ignored_stale', 'failed')),
  processed_at timestamptz not null default now()
);

alter table public.billing_events enable row level security;
revoke all on public.billing_events from anon, authenticated;

-- 5. Usage Counters (strictly integer counters per month; never filenames, headers, or row contents)
create table if not exists public.usage_counters (
  user_id uuid not null references auth.users(id) on delete cascade,
  month_key text not null check (month_key ~ '^\d{4}-\d{2}$'),
  rows_processed bigint not null default 0 check (rows_processed >= 0),
  operations_run int not null default 0 check (operations_run >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, month_key)
);

alter table public.usage_counters enable row level security;

drop policy if exists "usage_counters_own_select" on public.usage_counters;
create policy "usage_counters_own_select"
  on public.usage_counters
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "usage_counters_own_upsert" on public.usage_counters;
create policy "usage_counters_own_upsert"
  on public.usage_counters
  for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "usage_counters_own_update" on public.usage_counters;
create policy "usage_counters_own_update"
  on public.usage_counters
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 6. Server Rate Limits (service_role only; protects invitation & checkout routes)
create table if not exists public.rate_limits (
  scope_key text primary key,
  window_start timestamptz not null default now(),
  request_count int not null default 1 check (request_count >= 0)
);

alter table public.rate_limits enable row level security;
revoke all on public.rate_limits from anon, authenticated;
