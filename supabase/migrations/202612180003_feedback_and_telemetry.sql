-- Migration 0003: In-app Feedback & Opt-in Allowlisted Telemetry
-- Privacy invariant: no spreadsheet filenames, column headers, keys, or cell values permitted.

create table if not exists public.feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  message text not null check (char_length(trim(message)) between 1 and 2000),
  page text not null check (char_length(page) between 1 and 120),
  app_version text not null check (char_length(app_version) between 1 and 40),
  created_at timestamptz not null default now()
);

alter table public.feedback enable row level security;

drop policy if exists "feedback_insert_only" on public.feedback;
create policy "feedback_insert_only"
  on public.feedback
  for insert
  to anon, authenticated
  with check (user_id is null or user_id = auth.uid());

revoke select, update, delete on public.feedback from anon, authenticated;

create table if not exists public.telemetry_events (
  id uuid primary key default gen_random_uuid(),
  event_name text not null check (
    event_name in (
      'file_added',
      'operation_run',
      'workflow_saved',
      'report_exported',
      'upgrade_viewed',
      'checkout_started'
    )
  ),
  props jsonb not null default '{}'::jsonb check (pg_column_size(props) <= 1024),
  created_at timestamptz not null default now()
);

alter table public.telemetry_events enable row level security;
revoke all on public.telemetry_events from anon, authenticated;
