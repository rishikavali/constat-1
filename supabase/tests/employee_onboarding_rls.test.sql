begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(42);

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
  created_at, updated_at
) values
  ('00000000-0000-0000-0000-000000000000',
   '91000000-0000-0000-0000-000000000001', 'authenticated', 'authenticated',
   'onboarding-owner-alpha@example.test', '', now(),
   '{"provider":"email","providers":["email"]}',
   '{"full_name":"Alpha Owner","username":"onboard_alpha_owner"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000',
   '91000000-0000-0000-0000-000000000002', 'authenticated', 'authenticated',
   'onboarding-owner-bravo@example.test', '', now(),
   '{"provider":"email","providers":["email"]}',
   '{"full_name":"Bravo Owner","username":"onboard_bravo_owner"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000',
   '91000000-0000-0000-0000-000000000003', 'authenticated', 'authenticated',
   'onboarding-employee@example.test', '', now(),
   '{"provider":"email","providers":["email"]}',
   '{"full_name":"New Employee","username":"onboard_employee"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000',
   '91000000-0000-0000-0000-000000000004', 'authenticated', 'authenticated',
   'wrong-email@example.test', '', now(),
   '{"provider":"email","providers":["email"]}',
   '{"full_name":"Wrong Email","username":"onboard_wrong"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000',
   '91000000-0000-0000-0000-000000000005', 'authenticated', 'authenticated',
   'unconfirmed@example.test', '', null,
   '{"provider":"email","providers":["email"]}',
   '{"full_name":"Unconfirmed","username":"onboard_unconfirmed"}', now(), now());

insert into public.organizations (id, name, created_by) values
  ('92000000-0000-0000-0000-000000000001', 'Onboarding Alpha',
   '91000000-0000-0000-0000-000000000001'),
  ('92000000-0000-0000-0000-000000000002', 'Onboarding Bravo',
   '91000000-0000-0000-0000-000000000002');
insert into public.organization_memberships (
  organization_id, profile_id, role, status, approved_at, approved_by
) values
  ('92000000-0000-0000-0000-000000000001',
   '91000000-0000-0000-0000-000000000001', 'super_admin', 'approved', now(),
   '91000000-0000-0000-0000-000000000001'),
  ('92000000-0000-0000-0000-000000000002',
   '91000000-0000-0000-0000-000000000002', 'super_admin', 'approved', now(),
   '91000000-0000-0000-0000-000000000002');
insert into public.projects (
  id, organization_id, name, site_name, location, start_date
) values
  ('93000000-0000-0000-0000-000000000001',
   '92000000-0000-0000-0000-000000000001', 'Alpha North', 'North', 'Pune', current_date),
  ('93000000-0000-0000-0000-000000000002',
   '92000000-0000-0000-0000-000000000001', 'Alpha South', 'South', 'Pune', current_date),
  ('93000000-0000-0000-0000-000000000003',
   '92000000-0000-0000-0000-000000000002', 'Bravo', 'Bravo', 'Pune', current_date);

select ok(
  not has_table_privilege('anon', 'public.employee_invitations', 'SELECT'),
  'anonymous users cannot read invitations'
);
select ok(
  not has_function_privilege('anon', 'public.accept_employee_invitation(uuid)', 'EXECUTE'),
  'anonymous users cannot accept invitations'
);
select ok(
  not has_function_privilege('anon', 'public.create_employee_invitation(uuid, text)', 'EXECUTE'),
  'anonymous users cannot issue invitations'
);
select ok(
  not has_function_privilege('anon', 'public.approve_employee_membership(uuid, uuid[])', 'EXECUTE'),
  'anonymous users cannot approve Employees'
);
select ok(
  has_function_privilege('authenticated', 'public.create_employee_invitation(uuid, text)', 'EXECUTE'),
  'authenticated users can invoke the guarded invitation RPC'
);
select ok(
  has_function_privilege('authenticated', 'public.accept_employee_invitation(uuid)', 'EXECUTE'),
  'authenticated users can invoke the guarded claim RPC'
);
select ok(
  has_function_privilege('authenticated', 'public.approve_employee_membership(uuid, uuid[])', 'EXECUTE'),
  'authenticated users can invoke the guarded approval RPC'
);
select ok(
  not has_table_privilege('authenticated', 'public.employee_invitations', 'INSERT'),
  'authenticated clients cannot directly issue invitations'
);
select ok(
  not has_table_privilege('authenticated', 'public.organization_memberships', 'INSERT'),
  'authenticated clients cannot directly create company memberships'
);

select set_config('request.jwt.claim.sub', '91000000-0000-0000-0000-000000000001', true);
set local role authenticated;
do $$
begin
  perform set_config('test.employee_invitation',
    public.create_employee_invitation(
      '92000000-0000-0000-0000-000000000001',
      '  ONBOARDING-EMPLOYEE@example.test  '
    )::text, true);
end;
$$;
select is(
  public.create_employee_invitation(
    '92000000-0000-0000-0000-000000000001',
    'onboarding-employee@example.test'
  ),
  current_setting('test.employee_invitation')::uuid,
  'a duplicate pending invitation returns the same code without a second row'
);
select throws_ok(
  $$select public.create_employee_invitation(
    '92000000-0000-0000-0000-000000000002', 'other@example.test')$$,
  '42501',
  'Only a company Super Admin can invite employees.',
  'an owner cannot invite into another company'
);
reset role;
select is(
  (select count(*) from public.employee_invitations
   where organization_id = '92000000-0000-0000-0000-000000000001'
     and invitee_email = 'onboarding-employee@example.test'),
  1::bigint,
  'duplicate invites create only one pending row'
);
select is(
  (select actor_id from public.audit_events
   where table_name = 'employee_invitations'
     and record_id = current_setting('test.employee_invitation')::uuid
     and action = 'insert'),
  '91000000-0000-0000-0000-000000000001'::uuid,
  'invitation creation is audited as the issuing Super Admin'
);

select set_config('request.jwt.claim.sub', '91000000-0000-0000-0000-000000000002', true);
set local role authenticated;
select is(
  (select count(*) from public.employee_invitations
   where id = current_setting('test.employee_invitation')::uuid),
  0::bigint,
  'another company Super Admin cannot read this invitation'
);
reset role;

select set_config('request.jwt.claim.sub', '91000000-0000-0000-0000-000000000004', true);
set local role authenticated;
select is(
  (select count(*) from public.employee_invitations
   where id = current_setting('test.employee_invitation')::uuid),
  0::bigint,
  'an unapproved user cannot read the invitation table'
);
select throws_ok(
  $$select public.accept_employee_invitation(
    current_setting('test.employee_invitation')::uuid)$$,
  '22023', 'This invitation is invalid or expired.',
  'a verified user with the wrong email cannot claim the invitation'
);
select throws_ok(
  $$select public.create_employee_invitation(
    '92000000-0000-0000-0000-000000000001', 'wrong-email@example.test')$$,
  '42501', 'Only a company Super Admin can invite employees.',
  'an Employee cannot issue invitations'
);
reset role;

select set_config('request.jwt.claim.sub', '91000000-0000-0000-0000-000000000001', true);
set local role authenticated;
do $$
begin
  perform set_config('test.unconfirmed_invitation',
    public.create_employee_invitation(
      '92000000-0000-0000-0000-000000000001',
      'unconfirmed@example.test'
    )::text, true);
end;
$$;
reset role;
select set_config('request.jwt.claim.sub', '91000000-0000-0000-0000-000000000005', true);
set local role authenticated;
select throws_ok(
  $$select public.accept_employee_invitation(
    current_setting('test.unconfirmed_invitation')::uuid)$$,
  '42501', 'Confirm your email before accepting an invitation.',
  'an unconfirmed Auth identity cannot accept its email invitation'
);
reset role;

update public.employee_invitations
set expires_at = now() - interval '1 minute'
where id = current_setting('test.unconfirmed_invitation')::uuid;
select set_config('request.jwt.claim.sub', '91000000-0000-0000-0000-000000000001', true);
set local role authenticated;
do $$
begin
  perform set_config('test.renewed_invitation',
    public.create_employee_invitation(
      '92000000-0000-0000-0000-000000000001',
      'unconfirmed@example.test'
    )::text, true);
end;
$$;
reset role;
select isnt(
  current_setting('test.renewed_invitation'),
  current_setting('test.unconfirmed_invitation'),
  'an expired invitation can be reissued with a new code'
);
select is(
  (select status from public.employee_invitations
   where id = current_setting('test.unconfirmed_invitation')::uuid),
  'expired',
  'reissuing marks the earlier invitation expired'
);
update auth.users set email_confirmed_at = now()
where id = '91000000-0000-0000-0000-000000000005';
select set_config('request.jwt.claim.sub', '91000000-0000-0000-0000-000000000005', true);
set local role authenticated;
select throws_ok(
  $$select public.accept_employee_invitation(
    current_setting('test.unconfirmed_invitation')::uuid)$$,
  '22023', 'This invitation is invalid or expired.',
  'even a confirmed user cannot claim an expired code'
);
reset role;

select set_config('request.jwt.claim.sub', '91000000-0000-0000-0000-000000000003', true);
set local role authenticated;
select lives_ok(
  $$select public.accept_employee_invitation(
    current_setting('test.employee_invitation')::uuid)$$,
  'the verified invitee can request pending Employee access'
);
select throws_ok(
  $$select public.accept_employee_invitation(
    current_setting('test.employee_invitation')::uuid)$$,
  '22023', 'This invitation is invalid or expired.',
  'a claimed code cannot be accepted twice'
);
select throws_ok(
  $$select public.create_organization_with_owner('Unauthorized company')$$,
  '42501', 'permission denied for function create_organization_with_owner',
  'a pending Employee cannot create a second owner company'
);
reset role;
select is(
  (select role::text || ':' || status::text from public.organization_memberships
   where profile_id = '91000000-0000-0000-0000-000000000003'),
  'employee:pending',
  'acceptance creates only a pending Employee membership'
);
select is(
  (select count(*) from public.project_memberships
   where profile_id = '91000000-0000-0000-0000-000000000003'),
  0::bigint,
  'acceptance grants no project access'
);
select is(
  (select actor_id from public.audit_events
   where table_name = 'organization_memberships'
     and record_id = (select id from public.organization_memberships
       where profile_id = '91000000-0000-0000-0000-000000000003')
     and action = 'insert'),
  '91000000-0000-0000-0000-000000000003'::uuid,
  'pending membership creation is attributed to the verified invitee'
);
select set_config('test.member_id',
  (select id from public.organization_memberships
   where profile_id = '91000000-0000-0000-0000-000000000003')::text, true);

select set_config('request.jwt.claim.sub', '91000000-0000-0000-0000-000000000003', true);
set local role authenticated;
select throws_ok(
  $$select public.approve_employee_membership(
    current_setting('test.member_id')::uuid,
    array['93000000-0000-0000-0000-000000000001']::uuid[])$$,
  '42501', 'Only a company Super Admin can approve employees.',
  'the pending Employee cannot approve their own request'
);
reset role;

select set_config('request.jwt.claim.sub', '91000000-0000-0000-0000-000000000002', true);
set local role authenticated;
select throws_ok(
  $$select public.approve_employee_membership(
    current_setting('test.member_id')::uuid,
    array['93000000-0000-0000-0000-000000000001']::uuid[])$$,
  '42501', 'Only a company Super Admin can approve employees.',
  'another company owner cannot approve the request'
);
reset role;

select set_config('request.jwt.claim.sub', '91000000-0000-0000-0000-000000000001', true);
set local role authenticated;
select throws_ok(
  $$select public.approve_employee_membership(
    current_setting('test.member_id')::uuid,
    array['93000000-0000-0000-0000-000000000003']::uuid[])$$,
  '22023', 'Each selected project must be active and belong to this company.',
  'cross-company project manipulation aborts approval'
);
reset role;
select is(
  (select status::text from public.organization_memberships
   where id = current_setting('test.member_id')::uuid),
  'pending',
  'a rejected cross-company approval leaves the membership pending'
);
select is(
  (select count(*) from public.project_memberships
   where profile_id = '91000000-0000-0000-0000-000000000003'),
  0::bigint,
  'a rejected cross-company approval creates no project membership'
);
set local role authenticated;
select lives_ok(
  $$select public.approve_employee_membership(
    current_setting('test.member_id')::uuid,
    array['93000000-0000-0000-0000-000000000001']::uuid[])$$,
  'the issuing Super Admin approves and assigns North atomically'
);
reset role;
select is(
  (select status::text from public.organization_memberships
   where profile_id = '91000000-0000-0000-0000-000000000003'),
  'approved',
  'Employee membership is approved'
);
select is(
  (select count(*) from public.project_memberships
   where profile_id = '91000000-0000-0000-0000-000000000003'
     and status = 'active'
     and project_id = '93000000-0000-0000-0000-000000000001'),
  1::bigint,
  'exactly one North assignment exists'
);
select is(
  (select count(*) from public.project_memberships
   where profile_id = '91000000-0000-0000-0000-000000000003'),
  1::bigint,
  'no South or other-company assignment was added'
);
select set_config('request.jwt.claim.sub', '91000000-0000-0000-0000-000000000002', true);
set local role authenticated;
do $$
begin
  perform set_config('test.other_company_invitation',
    public.create_employee_invitation(
      '92000000-0000-0000-0000-000000000002',
      'onboarding-employee@example.test'
    )::text, true);
end;
$$;
reset role;
select set_config('request.jwt.claim.sub', '91000000-0000-0000-0000-000000000003', true);
set local role authenticated;
select throws_ok(
  $$select public.accept_employee_invitation(
    current_setting('test.other_company_invitation')::uuid)$$,
  '23505', 'This account already has a company membership.',
  'an approved Employee cannot claim an invitation into another company'
);
reset role;
select is(
  (select count(*) from public.organization_memberships
   where profile_id = '91000000-0000-0000-0000-000000000003'),
  1::bigint,
  'a failed second-company claim leaves exactly one company membership'
);
select is(
  (select actor_id from public.audit_events
   where table_name = 'organization_memberships'
     and record_id = (select id from public.organization_memberships
       where profile_id = '91000000-0000-0000-0000-000000000003')
     and action = 'update'),
  '91000000-0000-0000-0000-000000000001'::uuid,
  'membership approval audit identifies the Super Admin'
);
select is(
  (select actor_id from public.audit_events
   where table_name = 'project_memberships'
     and record_id = (select id from public.project_memberships
       where profile_id = '91000000-0000-0000-0000-000000000003')
     and action = 'insert'),
  '91000000-0000-0000-0000-000000000001'::uuid,
  'project assignment audit identifies the Super Admin'
);

select set_config('request.jwt.claim.sub', '91000000-0000-0000-0000-000000000003', true);
set local role authenticated;
select is(
  (select count(*) from public.projects),
  1::bigint,
  'the approved Employee can see only their assigned project'
);
select throws_ok(
  $$update public.organization_memberships
    set role = 'super_admin'
    where profile_id = auth.uid()$$,
  '42501', 'permission denied for table organization_memberships',
  'an Employee cannot elevate their own company role'
);
reset role;

select * from finish();
rollback;
