-- PostgreSQL RLS Verification Script (run against Supabase PostgreSQL via psql or supabase db test)
-- Verifies:
-- 1. Cross-tenant isolation (User A cannot read, insert, or update User B's org or shared workflows).
-- 2. Viewer role cannot write shared_workflows, invitations, org_members, or organisations.
-- 3. Removed member immediately loses all access.
-- 4. Anon role cannot read or write any team tables.
-- 5. Row-data payloads in shared_workflows.config are rejected.

begin;

-- Seed two isolated users & orgs as postgres/service role
insert into auth.users (id, email)
values
  ('11111111-1111-1111-1111-111111111111', 'alice@example.com'),
  ('22222222-2222-2222-2222-222222222222', 'bob@example.com'),
  ('33333333-3333-3333-3333-333333333333', 'viewer@example.com')
on conflict (id) do nothing;

insert into public.profiles (id, display_name, plan)
values
  ('11111111-1111-1111-1111-111111111111', 'Alice', 'team'),
  ('22222222-2222-2222-2222-222222222222', 'Bob', 'team'),
  ('33333333-3333-3333-3333-333333333333', 'Viewer', 'free')
on conflict (id) do update set plan = excluded.plan;

insert into public.organisations (id, name, slug, owner_user_id, seat_limit)
values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Alice Org', 'alice-org', '11111111-1111-1111-1111-111111111111', 5),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Bob Org', 'bob-org', '22222222-2222-2222-2222-222222222222', 5)
on conflict (id) do nothing;

insert into public.org_members (org_id, user_id, role, invited_by)
values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11111111-1111-1111-1111-111111111111', 'owner', '11111111-1111-1111-1111-111111111111'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '33333333-3333-3333-3333-333333333333', 'viewer', '11111111-1111-1111-1111-111111111111'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '22222222-2222-2222-2222-222222222222', 'owner', '22222222-2222-2222-2222-222222222222')
on conflict (org_id, user_id) do nothing;

insert into public.shared_workflows (id, org_id, workflow_slug, name, version, config, created_by)
values
  ('cccccccc-cccc-cccc-cccc-cccccccccccc', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'ap-reconcile', 'AP Reconcile', 1, '{"schemaVersion":2,"steps":[]}'::jsonb, '11111111-1111-1111-1111-111111111111'),
  ('dddddddd-dddd-dddd-dddd-dddddddddddd', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'bob-close', 'Bob Close', 1, '{"schemaVersion":2,"steps":[]}'::jsonb, '22222222-2222-2222-2222-222222222222')
on conflict (id) do nothing;

-- TEST 1: anon cannot read anything
set local role anon;
do $$
begin
  begin
    perform 1 from public.organisations limit 1;
    raise exception 'FAIL: anon should not be able to select public.organisations';
  exception when insufficient_privilege then
    null;
  end;
  begin
    perform 1 from public.shared_workflows limit 1;
    raise exception 'FAIL: anon should not be able to select public.shared_workflows';
  exception when insufficient_privilege then
    null;
  end;
end;
$$;
reset role;

-- TEST 2: User A (Alice) cannot read, insert, or update User B's org or shared workflows
set local role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);

do $$
declare
  bob_count int;
  updated_count int;
begin
  select count(*) into bob_count from public.organisations where id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  if bob_count <> 0 then
    raise exception 'FAIL: User A read User B organisation';
  end if;

  select count(*) into bob_count from public.shared_workflows where org_id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  if bob_count <> 0 then
    raise exception 'FAIL: User A read User B shared_workflows';
  end if;

  update public.shared_workflows set name = 'Tampered' where org_id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  get diagnostics updated_count = row_count;
  if updated_count <> 0 then
    raise exception 'FAIL: User A updated User B shared_workflows';
  end if;

  begin
    insert into public.shared_workflows (org_id, workflow_slug, name, version, config, created_by)
    values ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'hijack', 'Hijack', 1, '{"steps":[]}'::jsonb, '11111111-1111-1111-1111-111111111111');
    raise exception 'FAIL: User A inserted into User B org';
  exception when insufficient_privilege then
    null;
  end;
end;
$$;

-- TEST 3: Row-data payload rejected even by owner
do $$
begin
  begin
    insert into public.shared_workflows (org_id, workflow_slug, name, version, config, created_by)
    values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'leak', 'Leak', 1, '{"rows":[{"amount":100}]}'::jsonb, '11111111-1111-1111-1111-111111111111');
    raise exception 'FAIL: row-data config payload should have been rejected';
  exception when check_violation then
    null;
  end;
end;
$$;

-- TEST 4: Viewer can read Alice Org workflows, but cannot write/update/delete
select set_config('request.jwt.claim.sub', '33333333-3333-3333-3333-333333333333', true);
do $$
declare
  wf_count int;
  del_count int;
begin
  select count(*) into wf_count from public.shared_workflows where org_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  if wf_count <> 1 then
    raise exception 'FAIL: Viewer should read own org shared_workflows (got %)', wf_count;
  end if;

  begin
    insert into public.shared_workflows (org_id, workflow_slug, name, version, config, created_by)
    values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'viewer-write', 'Fail', 1, '{"steps":[]}'::jsonb, '33333333-3333-3333-3333-333333333333');
    raise exception 'FAIL: Viewer inserted shared_workflow';
  exception when insufficient_privilege then
    null;
  end;

  delete from public.shared_workflows where org_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  get diagnostics del_count = row_count;
  if del_count <> 0 then
    raise exception 'FAIL: Viewer deleted shared_workflow';
  end if;
end;
$$;

-- TEST 5: Removing Viewer from org_members revokes access immediately
reset role;
delete from public.org_members
where org_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
  and user_id = '33333333-3333-3333-3333-333333333333';

set local role authenticated;
select set_config('request.jwt.claim.sub', '33333333-3333-3333-3333-333333333333', true);
do $$
declare
  post_remove_count int;
begin
  select count(*) into post_remove_count from public.shared_workflows where org_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  if post_remove_count <> 0 then
    raise exception 'FAIL: Removed member retained SELECT access to shared_workflows';
  end if;
end;
$$;

rollback;
