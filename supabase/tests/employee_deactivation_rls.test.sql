begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(12);

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
  created_at, updated_at
) values
  ('00000000-0000-0000-0000-000000000000',
   'a1000000-0000-0000-0000-000000000001', 'authenticated', 'authenticated',
   'deactivation-admin@example.test', '', now(),
   '{"provider":"email","providers":["email"]}',
   '{"full_name":"Deactivation Admin","username":"deactivation_admin"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000',
   'a1000000-0000-0000-0000-000000000002', 'authenticated', 'authenticated',
   'deactivation-employee@example.test', '', now(),
   '{"provider":"email","providers":["email"]}',
   '{"full_name":"Deactivation Employee","username":"deactivation_employee"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000',
   'a1000000-0000-0000-0000-000000000003', 'authenticated', 'authenticated',
   'deactivation-other-admin@example.test', '', now(),
   '{"provider":"email","providers":["email"]}',
   '{"full_name":"Other Admin","username":"deactivation_other"}', now(), now());

insert into public.organizations (id, name) values
  ('a2000000-0000-0000-0000-000000000001', 'Deactivation One'),
  ('a2000000-0000-0000-0000-000000000002', 'Deactivation Two');
insert into public.organization_memberships (
  id, organization_id, profile_id, role, status, approved_at
) values
  ('a3000000-0000-0000-0000-000000000001',
   'a2000000-0000-0000-0000-000000000001',
   'a1000000-0000-0000-0000-000000000001', 'super_admin', 'approved', now()),
  ('a3000000-0000-0000-0000-000000000002',
   'a2000000-0000-0000-0000-000000000001',
   'a1000000-0000-0000-0000-000000000002', 'employee', 'approved', now()),
  ('a3000000-0000-0000-0000-000000000003',
   'a2000000-0000-0000-0000-000000000002',
   'a1000000-0000-0000-0000-000000000003', 'super_admin', 'approved', now());
insert into public.projects (
  id, organization_id, name, site_name, location, start_date
) values
  ('a4000000-0000-0000-0000-000000000001',
   'a2000000-0000-0000-0000-000000000001', 'Deactivation Site', 'Site', 'Pune', current_date);
insert into public.project_memberships (
  id, organization_id, project_id, profile_id, status
) values
  ('a5000000-0000-0000-0000-000000000001',
   'a2000000-0000-0000-0000-000000000001',
   'a4000000-0000-0000-0000-000000000001',
   'a1000000-0000-0000-0000-000000000002', 'active');

select ok(
  not has_function_privilege('anon', 'public.deactivate_employee_membership(uuid)', 'EXECUTE'),
  'anonymous clients cannot invoke deactivation'
);
select ok(
  has_function_privilege('authenticated', 'public.deactivate_employee_membership(uuid)', 'EXECUTE'),
  'authenticated clients can invoke the guarded RPC'
);
select ok(
  not has_table_privilege('authenticated', 'public.organization_memberships', 'UPDATE'),
  'browser clients cannot directly reactivate Employee company memberships'
);

select set_config('request.jwt.claim.sub', 'a1000000-0000-0000-0000-000000000002', true);
set local role authenticated;
select throws_ok(
  $$select public.deactivate_employee_membership('a3000000-0000-0000-0000-000000000002')$$,
  '42501', 'Only a company Super Admin can deactivate employees.',
  'an Employee cannot deactivate their own membership'
);
reset role;

select set_config('request.jwt.claim.sub', 'a1000000-0000-0000-0000-000000000003', true);
set local role authenticated;
select throws_ok(
  $$select public.deactivate_employee_membership('a3000000-0000-0000-0000-000000000002')$$,
  '42501', 'Only a company Super Admin can deactivate employees.',
  'another company Super Admin cannot deactivate the Employee'
);
reset role;

select set_config('request.jwt.claim.sub', 'a1000000-0000-0000-0000-000000000001', true);
set local role authenticated;
select lives_ok(
  $$select public.deactivate_employee_membership('a3000000-0000-0000-0000-000000000002')$$,
  'the company Super Admin can deactivate the Employee'
);
select throws_ok(
  $$select public.deactivate_employee_membership('a3000000-0000-0000-0000-000000000002')$$,
  '22023', 'Only an approved Employee can be deactivated.',
  'repeat deactivation does not silently change retained history'
);
reset role;

select is(
  (select status::text from public.organization_memberships
   where id = 'a3000000-0000-0000-0000-000000000002'),
  'inactive', 'the company membership is inactive'
);
select is(
  (select status::text from public.project_memberships
   where id = 'a5000000-0000-0000-0000-000000000001'),
  'revoked', 'the Employee project assignment is revoked in the same transaction'
);
select is(
  (select count(*) from public.audit_events
   where table_name = 'organization_memberships'
     and record_id = 'a3000000-0000-0000-0000-000000000002'
     and action = 'update'
     and actor_id = 'a1000000-0000-0000-0000-000000000001'),
  1::bigint, 'the company deactivation audit attributes the Admin'
);
select is(
  (select count(*) from public.audit_events
   where table_name = 'project_memberships'
     and record_id = 'a5000000-0000-0000-0000-000000000001'
     and action = 'update'
     and actor_id = 'a1000000-0000-0000-0000-000000000001'),
  1::bigint, 'the project revocation audit attributes the Admin'
);

select set_config('request.jwt.claim.sub', 'a1000000-0000-0000-0000-000000000002', true);
set local role authenticated;
select is(
  (select count(*) from public.projects
   where id = 'a4000000-0000-0000-0000-000000000001'),
  0::bigint, 'the deactivated Employee cannot read the former project'
);
reset role;

select * from finish();
rollback;
