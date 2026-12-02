begin;

create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(35);
\ir fixtures/paid-registration.psql

insert into auth.users (
  instance_id,
  id,
  aud,
  role,
  email,
  encrypted_password,
  email_confirmed_at,
  raw_app_meta_data,
  raw_user_meta_data,
  created_at,
  updated_at
) values
  (
    '00000000-0000-0000-0000-000000000000',
    '10000000-0000-0000-0000-000000000001',
    'authenticated',
    'authenticated',
    'owner-alpha@example.test',
    '',
    now(),
    '{"provider":"email","providers":["email"]}',
    '{"full_name":"Alpha Owner","username":"alpha_owner"}',
    now(),
    now()
  ),
  (
    '00000000-0000-0000-0000-000000000000',
    '10000000-0000-0000-0000-000000000002',
    'authenticated',
    'authenticated',
    'owner-bravo@example.test',
    '',
    now(),
    '{"provider":"email","providers":["email"]}',
    '{"full_name":"Bravo Owner","username":"bravo_owner"}',
    now(),
    now()
  ),
  (
    '00000000-0000-0000-0000-000000000000',
    '10000000-0000-0000-0000-000000000003',
    'authenticated',
    'authenticated',
    'employee-alpha@example.test',
    '',
    now(),
    '{"provider":"email","providers":["email"]}',
    '{"full_name":"Alpha Employee","username":"alpha_employee"}',
    now(),
    now()
  ),
  (
    '00000000-0000-0000-0000-000000000000',
    '10000000-0000-0000-0000-000000000004',
    'authenticated',
    'authenticated',
    'duplicate-name@example.test',
    '',
    now(),
    '{"provider":"email","providers":["email"]}',
    '{"full_name":"Duplicate Username","username":"alpha_owner"}',
    now(),
    now()
  );

select is(
  (
    select count(*)
    from public.profiles
    where id in (
      '10000000-0000-0000-0000-000000000001',
      '10000000-0000-0000-0000-000000000002',
      '10000000-0000-0000-0000-000000000003',
      '10000000-0000-0000-0000-000000000004'
    )
  ),
  4::bigint,
  'auth user creation creates one profile for every account'
);

select isnt(
  (select username from public.profiles where id = '10000000-0000-0000-0000-000000000004'),
  'alpha_owner',
  'duplicate username metadata receives a stable unique fallback'
);

select is(
  (select username from public.profiles where id = '10000000-0000-0000-0000-000000000003'),
  'alpha_employee',
  'profile creation retains validated username metadata'
);

select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000001', true);
select set_config(
  'request.jwt.claims',
  '{"sub":"10000000-0000-0000-0000-000000000001","role":"authenticated"}',
  true
);
set local role authenticated;
select lives_ok(
  $$select public.ensure_my_profile()$$,
  'profile repair RPC is idempotent for the authenticated user'
);
select throws_ok(
  $$select public.create_organization_with_owner('Unpaid company')$$,
  '42501', 'permission denied for function create_organization_with_owner',
  'authenticated clients cannot use the retired onboarding RPC'
);
reset role;

select lives_ok($$
  select set_config('fixture.alpha_site', project_id::text, true)
  from pg_temp.register_paid_site(
    '10000000-0000-0000-0000-000000000001', 'Alpha Construction', 'Alpha Bridge'
  )
$$, 'verified payment creates the first site and its company atomically');

select is(
  (
    select count(*)
    from public.organization_memberships membership
    join public.organizations organization on organization.id = membership.organization_id
    where organization.name = 'Alpha Construction'
      and membership.profile_id = '10000000-0000-0000-0000-000000000001'
      and membership.role = 'super_admin'
      and membership.status = 'approved'
  ),
  1::bigint,
  'company creation gives its creator one approved Super Admin membership'
);

select set_config('request.jwt.claim.role', 'service_role', true);
select throws_ok($$
  select public.reserve_registration_checkout(
    gen_random_uuid(), 'owner-alpha@example.test', 'Duplicate Company', 'Second site',
    'QA', null, 'test', 'plan_Test', '10000000-0000-0000-0000-000000000001'
  )
$$, '42501', 'This account cannot start a new company checkout.',
  'payment-first onboarding rejects a second company for the same account');
select set_config('request.jwt.claim.role', 'authenticated', true);

select lives_ok($$
  select set_config('fixture.bravo_site', project_id::text, true),
    set_config('fixture.bravo_org', organization_id::text, true)
  from pg_temp.register_paid_site(
    '10000000-0000-0000-0000-000000000002', 'Bravo Construction', 'Bravo Canal'
  )
$$, 'a separate payer gets an isolated company and site');


insert into public.organization_memberships (
  organization_id,
  profile_id,
  role,
  status,
  approved_at,
  approved_by,
  created_by,
  updated_by
)
select
  organization.id,
  '10000000-0000-0000-0000-000000000003',
  'employee',
  'approved',
  now(),
  '10000000-0000-0000-0000-000000000001',
  '10000000-0000-0000-0000-000000000001',
  '10000000-0000-0000-0000-000000000001'
from public.organizations organization
where organization.name = 'Alpha Construction';

select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000001', true);
select set_config(
  'request.jwt.claims',
  '{"sub":"10000000-0000-0000-0000-000000000001","role":"authenticated"}',
  true
);
set local role authenticated;
select lives_ok(
  $$insert into public.projects (id, organization_id, name, site_name, location, requires_payment)
    select '20000000-0000-0000-0000-000000000002', id, 'Alpha Road', 'East section', 'Pune', true
    from public.organizations where name = 'Alpha Construction'$$,
  'Super Admin can create a pending site in their company'
);
select throws_ok(
  $$update public.projects set start_date = current_date
    where id = '20000000-0000-0000-0000-000000000002'$$,
  '42501', null,
  'Super Admin cannot manually establish a paid reporting start date'
);
select throws_ok(
  $$insert into public.project_memberships (organization_id, project_id, profile_id, status, granted_by)
    select organization_id, id, '10000000-0000-0000-0000-000000000003', 'active', auth.uid()
    from public.projects where id = '20000000-0000-0000-0000-000000000002'$$,
  '42501', null,
  'unpaid project cannot grant operational project assignments'
);
select lives_ok(
  $$insert into public.project_memberships (organization_id, project_id, profile_id, status, granted_by)
    select organization_id, id, '10000000-0000-0000-0000-000000000003', 'active', auth.uid()
    from public.projects where id = current_setting('fixture.alpha_site')::uuid$$,
  'Super Admin can assign an Employee to their covered site'
);
reset role;

select ok(
  private.billing_project_covered(current_setting('fixture.bravo_site')::uuid),
  'the other company has independently covered access to its first site'
);

select ok(
  not has_table_privilege('anon', 'public.organizations', 'select'),
  'anonymous users have no organization SELECT privilege'
);
select ok(
  not has_table_privilege('anon', 'public.projects', 'select'),
  'anonymous users have no project SELECT privilege'
);
select ok(
  not has_function_privilege('anon', 'public.ensure_my_profile()', 'execute'),
  'anonymous users cannot execute profile provisioning'
);
select ok(
  not has_function_privilege(
    'anon',
    'public.create_organization_with_owner(text)',
    'execute'
  ) and not has_function_privilege(
    'anon', 'public.claim_registration_checkout(uuid,uuid,jsonb,timestamptz)', 'execute'
  ),
  'anonymous users cannot run unpaid onboarding or claim a paid registration'
);
select ok(
  not has_function_privilege('authenticated', 'public.claim_registration_checkout(uuid,uuid,jsonb,timestamptz)', 'execute'),
  'authenticated users cannot claim a payment directly'
);

select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000001', true);
select set_config(
  'request.jwt.claims',
  '{"sub":"10000000-0000-0000-0000-000000000001","role":"authenticated"}',
  true
);
set local role authenticated;
select is(
  (select count(*) from public.organizations),
  1::bigint,
  'Alpha owner can read only their company'
);
select is(
  (select count(*) from public.projects),
  2::bigint,
  'Alpha Super Admin can read every project in Alpha company'
);
select is(
  (select count(*) from public.projects where id = current_setting('fixture.bravo_site')::uuid),
  0::bigint,
  'Alpha owner cannot read a Bravo project'
);
select throws_ok(
  $$
    insert into public.projects (
      organization_id, name, site_name, location
    ) values (
      current_setting('fixture.bravo_org')::uuid,
      'Cross tenant project',
      'Blocked',
      'Blocked'
    )
  $$,
  '42501',
  'new row violates row-level security policy for table "projects"',
  'company isolation prevents an owner from creating a project outside their company'
);
reset role;

select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000003', true);
select set_config(
  'request.jwt.claims',
  '{"sub":"10000000-0000-0000-0000-000000000003","role":"authenticated"}',
  true
);
set local role authenticated;
select is(
  (select count(*) from public.organizations),
  1::bigint,
  'employee can read their company'
);
select is(
  (select count(*) from public.projects),
  1::bigint,
  'employee can read only an assigned project'
);
select is(
  (select id from public.projects),
  current_setting('fixture.alpha_site')::uuid,
  'employee project access is isolated to the assigned project'
);
select throws_ok(
  $$
    insert into public.projects (
      organization_id, name, site_name, location
    )
    select
      organization_id,
      'Employee project',
      'Blocked',
      'Blocked'
    from public.organization_memberships
    where profile_id = auth.uid()
  $$,
  '42501',
  'new row violates row-level security policy for table "projects"',
  'employee cannot create a project'
);
select throws_ok(
  $$
    update public.organization_memberships
    set role = 'super_admin'
    where profile_id = auth.uid()
  $$,
  '42501',
  'permission denied for table organization_memberships',
  'employee cannot attempt company-role changes through the Data API'
);
select is(
  (
    select role::text
    from public.organization_memberships
    where profile_id = auth.uid()
  ),
  'employee',
  'employee cannot elevate their own company role'
);
select is(
  (
    select count(*)
    from public.organization_memberships
    where profile_id <> auth.uid()
  ),
  0::bigint,
  'employee cannot read other company memberships'
);
select is(
  (
    select count(*)
    from public.project_memberships
    where profile_id <> auth.uid()
  ),
  0::bigint,
  'employee cannot read another user project membership'
);
reset role;

select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000002', true);
select set_config(
  'request.jwt.claims',
  '{"sub":"10000000-0000-0000-0000-000000000002","role":"authenticated"}',
  true
);
set local role authenticated;
select is(
  (select count(*) from public.organizations),
  1::bigint,
  'Bravo owner can read only Bravo company'
);
select is(
  (select count(*) from public.projects),
  1::bigint,
  'Bravo owner can read only Bravo projects'
);
select is(
  (select count(*) from public.organization_memberships),
  1::bigint,
  'Bravo owner cannot read Alpha memberships'
);
reset role;

select is(
  (
    select count(*)
    from public.audit_events
    where table_name in ('organizations', 'organization_memberships', 'projects')
      and actor_id in (
        '10000000-0000-0000-0000-000000000001',
        '10000000-0000-0000-0000-000000000002',
        '10000000-0000-0000-0000-000000000003',
        '10000000-0000-0000-0000-000000000004'
      )
  ),
  8::bigint,
  'company, membership and project creation is captured in the audit log'
);

select * from finish();
rollback;
