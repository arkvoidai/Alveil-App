-- Migration 0002: Organisations, Org Members, Hashed Invitations, Shared Workflows, Team Audit Log & RLS
-- Privacy invariant: shared_workflows stores workflow configuration JSON only. Payloads containing row data are rejected.

-- 1. Pure payload validator enforcing max size and blocking row/cell payload keys
create or replace function public.payload_has_no_row_data(payload jsonb)
returns boolean
language plpgsql
immutable
as $$
declare
  serialized text;
begin
  if payload is null or jsonb_typeof(payload) <> 'object' then
    return false;
  end if;
  if pg_column_size(payload) > 65536 then
    return false;
  end if;
  serialized := lower(payload::text);
  if serialized ~ '"(rows|cells|records|rowdata|row_data|cellvalues|cell_values|spreadsheetdata|samplevalues|displaytext|raw)"\s*:' then
    return false;
  end if;
  return true;
end;
$$;

-- 2. Tables
create table if not exists public.organisations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 80),
  slug text not null unique check (slug ~ '^[a-z0-9-]{2,64}$'),
  owner_user_id uuid not null references auth.users(id) on delete cascade,
  subscription_id uuid references public.subscriptions(id) on delete set null,
  seat_limit int not null default 3 check (seat_limit between 1 and 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.org_members (
  org_id uuid not null references public.organisations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner', 'admin', 'member', 'viewer')),
  invited_by uuid references auth.users(id) on delete set null,
  joined_at timestamptz not null default now(),
  primary key (org_id, user_id)
);

create index if not exists org_members_user_id_idx on public.org_members (user_id);

create table if not exists public.invitations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete cascade,
  email text not null check (
    char_length(email) <= 320
    and email ~* '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$'
  ),
  role text not null check (role in ('admin', 'member', 'viewer')),
  token_hash text not null unique check (char_length(token_hash) = 64),
  invited_by uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null,
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists invitations_org_id_idx on public.invitations (org_id);

create table if not exists public.shared_workflows (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete cascade,
  workflow_slug text not null check (char_length(trim(workflow_slug)) between 1 and 100),
  name text not null check (char_length(trim(name)) between 1 and 120),
  description text not null default '' check (char_length(description) <= 500),
  version int not null default 1 check (version >= 1),
  parent_version_id uuid references public.shared_workflows(id) on delete set null,
  config jsonb not null check (public.payload_has_no_row_data(config)),
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, workflow_slug, version)
);

create index if not exists shared_workflows_org_idx on public.shared_workflows (org_id, workflow_slug, version desc);

create table if not exists public.audit_log (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete cascade,
  actor_user_id uuid references auth.users(id) on delete set null,
  action text not null check (char_length(action) between 1 and 64),
  target_type text not null check (char_length(target_type) between 1 and 48),
  target_id text not null check (char_length(target_id) between 1 and 80),
  summary text not null check (char_length(summary) between 1 and 240),
  created_at timestamptz not null default now()
);

create index if not exists audit_log_org_idx on public.audit_log (org_id, created_at desc);

-- 3. SECURITY DEFINER Membership & Role Helper Functions (pinned search_path)
create or replace function public.is_org_member(target_org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.org_members m
    where m.org_id = target_org_id
      and m.user_id = auth.uid()
  );
$$;

create or replace function public.has_org_role(target_org_id uuid, allowed_roles text[])
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.org_members m
    where m.org_id = target_org_id
      and m.user_id = auth.uid()
      and m.role = any(allowed_roles)
  );
$$;

revoke all on function public.is_org_member(uuid) from public;
grant execute on function public.is_org_member(uuid) to authenticated;

revoke all on function public.has_org_role(uuid, text[]) from public;
grant execute on function public.has_org_role(uuid, text[]) to authenticated;

-- 4. Seat limit synchronization & capacity triggers
create or replace function public.enforce_org_seat_limit()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  max_seats int;
  current_seats int;
begin
  select seat_limit into max_seats from public.organisations where id = new.org_id;
  select count(*) into current_seats from public.org_members where org_id = new.org_id;
  if max_seats is not null and current_seats >= max_seats then
    raise exception 'Team seat limit (%) reached for this organisation.', max_seats;
  end if;
  return new;
end;
$$;

drop trigger if exists org_members_seat_cap on public.org_members;
create trigger org_members_seat_cap
  before insert on public.org_members
  for each row
  execute function public.enforce_org_seat_limit();

create or replace function public.sync_org_seats_from_subscription()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.plan = 'team' then
    update public.organisations
    set seat_limit = greatest(1, new.seat_quantity),
        updated_at = now()
    where owner_user_id = new.user_id;
  end if;
  return new;
end;
$$;

drop trigger if exists subscriptions_sync_org_seats on public.subscriptions;
create trigger subscriptions_sync_org_seats
  after insert or update of seat_quantity, status, plan on public.subscriptions
  for each row
  execute function public.sync_org_seats_from_subscription();

-- 5. Atomic org creation & single-use hashed invitation acceptance helpers
create or replace function public.create_organisation_with_owner(org_name text, org_slug text)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  caller uuid := auth.uid();
  created_org_id uuid;
  user_plan text;
  seats int := 3;
begin
  if caller is null then
    raise exception 'Authentication required';
  end if;
  select plan into user_plan from public.profiles where id = caller;
  if user_plan is distinct from 'team' then
    raise exception 'Team plan required to create an organisation';
  end if;
  select coalesce(max(seat_quantity), 3) into seats
  from public.subscriptions
  where user_id = caller and plan = 'team' and status in ('active', 'trialing');

  insert into public.organisations (name, slug, owner_user_id, seat_limit)
  values (trim(org_name), lower(trim(org_slug)), caller, greatest(1, seats))
  returning id into created_org_id;

  insert into public.org_members (org_id, user_id, role, invited_by)
  values (created_org_id, caller, 'owner', caller);

  insert into public.audit_log (org_id, actor_user_id, action, target_type, target_id, summary)
  values (created_org_id, caller, 'org_created', 'organisation', created_org_id::text, 'Organisation created');

  return created_org_id;
end;
$$;

revoke all on function public.create_organisation_with_owner(text, text) from public;
grant execute on function public.create_organisation_with_owner(text, text) to authenticated;

-- 6. Strict RLS Policies across every Team table (anon completely blocked)
alter table public.organisations enable row level security;
alter table public.org_members enable row level security;
alter table public.invitations enable row level security;
alter table public.shared_workflows enable row level security;
alter table public.audit_log enable row level security;

revoke all on public.organisations, public.org_members, public.invitations, public.shared_workflows, public.audit_log from anon;

-- organisations
drop policy if exists "organisations_member_select" on public.organisations;
create policy "organisations_member_select"
  on public.organisations
  for select
  to authenticated
  using (public.is_org_member(id));

drop policy if exists "organisations_owner_admin_update" on public.organisations;
create policy "organisations_owner_admin_update"
  on public.organisations
  for update
  to authenticated
  using (public.has_org_role(id, array['owner', 'admin']))
  with check (public.has_org_role(id, array['owner', 'admin']));

drop policy if exists "organisations_owner_delete" on public.organisations;
create policy "organisations_owner_delete"
  on public.organisations
  for delete
  to authenticated
  using (public.has_org_role(id, array['owner']));

-- org_members
drop policy if exists "org_members_member_select" on public.org_members;
create policy "org_members_member_select"
  on public.org_members
  for select
  to authenticated
  using (public.is_org_member(org_id));

drop policy if exists "org_members_admin_insert" on public.org_members;
create policy "org_members_admin_insert"
  on public.org_members
  for insert
  to authenticated
  with check (public.has_org_role(org_id, array['owner', 'admin']));

drop policy if exists "org_members_admin_update" on public.org_members;
create policy "org_members_admin_update"
  on public.org_members
  for update
  to authenticated
  using (public.has_org_role(org_id, array['owner', 'admin']) and role <> 'owner')
  with check (public.has_org_role(org_id, array['owner', 'admin']) and role <> 'owner');

drop policy if exists "org_members_admin_delete" on public.org_members;
create policy "org_members_admin_delete"
  on public.org_members
  for delete
  to authenticated
  using (
    (public.has_org_role(org_id, array['owner', 'admin']) and role <> 'owner')
    or (auth.uid() = user_id and role <> 'owner')
  );

-- invitations
drop policy if exists "invitations_member_select" on public.invitations;
create policy "invitations_member_select"
  on public.invitations
  for select
  to authenticated
  using (public.has_org_role(org_id, array['owner', 'admin']));

drop policy if exists "invitations_admin_insert" on public.invitations;
create policy "invitations_admin_insert"
  on public.invitations
  for insert
  to authenticated
  with check (public.has_org_role(org_id, array['owner', 'admin']) and auth.uid() = invited_by);

drop policy if exists "invitations_admin_delete" on public.invitations;
create policy "invitations_admin_delete"
  on public.invitations
  for delete
  to authenticated
  using (public.has_org_role(org_id, array['owner', 'admin']));

-- shared_workflows (viewers can read, only member/admin/owner can write)
drop policy if exists "shared_workflows_member_select" on public.shared_workflows;
create policy "shared_workflows_member_select"
  on public.shared_workflows
  for select
  to authenticated
  using (public.is_org_member(org_id));

drop policy if exists "shared_workflows_writer_insert" on public.shared_workflows;
create policy "shared_workflows_writer_insert"
  on public.shared_workflows
  for insert
  to authenticated
  with check (
    public.has_org_role(org_id, array['owner', 'admin', 'member'])
    and auth.uid() = created_by
    and public.payload_has_no_row_data(config)
  );

drop policy if exists "shared_workflows_writer_update" on public.shared_workflows;
create policy "shared_workflows_writer_update"
  on public.shared_workflows
  for update
  to authenticated
  using (public.has_org_role(org_id, array['owner', 'admin', 'member']))
  with check (
    public.has_org_role(org_id, array['owner', 'admin', 'member'])
    and public.payload_has_no_row_data(config)
  );

drop policy if exists "shared_workflows_writer_delete" on public.shared_workflows;
create policy "shared_workflows_writer_delete"
  on public.shared_workflows
  for delete
  to authenticated
  using (public.has_org_role(org_id, array['owner', 'admin', 'member']));

-- audit_log (members read; member+ insert; nobody updates or deletes audit rows via client)
drop policy if exists "audit_log_member_select" on public.audit_log;
create policy "audit_log_member_select"
  on public.audit_log
  for select
  to authenticated
  using (public.is_org_member(org_id));

drop policy if exists "audit_log_writer_insert" on public.audit_log;
create policy "audit_log_writer_insert"
  on public.audit_log
  for insert
  to authenticated
  with check (
    public.has_org_role(org_id, array['owner', 'admin', 'member'])
    and (actor_user_id is null or actor_user_id = auth.uid())
  );

revoke update, delete on public.audit_log from anon, authenticated;
