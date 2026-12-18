begin;

create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(29);

create temporary table expected_application_tables (table_name text primary key);
insert into expected_application_tables (table_name) values
  ('profiles'),
  ('organizations'),
  ('organization_memberships'),
  ('employee_invitations'),
  ('company_billing_accounts'),
  ('company_billing_site_selections'),
  ('company_billing_verified_events'),
  ('razorpay_test_subscriptions'),
  ('razorpay_test_subscription_sites'),
  ('razorpay_test_webhook_events'),
  ('razorpay_test_charges'),
  ('projects'),
  ('project_memberships'),
  ('project_access_requests'),
  ('machines'),
  ('diesel_logs'),
  ('technical_employees'),
  ('technical_attendance'),
  ('labour_attendance'),
  ('material_transactions'),
  ('store_items'),
  ('store_usage'),
  ('work_activities'),
  ('work_logs'),
  ('account_categories'),
  ('account_entries'),
  ('site_issues'),
  ('concrete_consumption'),
  ('custom_tracking_definitions'),
  ('custom_tracking_entries'),
  ('audit_events');

select is(
  (select count(*) from expected_application_tables),
  31::bigint,
  'the hardened application-table inventory contains all 31 tables'
);

select is(
  (
    select count(*)
    from pg_class relation
    join pg_namespace namespace on namespace.oid = relation.relnamespace
    join expected_application_tables expected
      on expected.table_name = relation.relname
    where namespace.nspname = 'public'
      and relation.relkind = 'r'
      and relation.relrowsecurity
  ),
  31::bigint,
  'RLS remains enabled on every application table'
);

select is(
  (
    select count(*)
    from information_schema.role_table_grants grant_row
    join expected_application_tables expected
      on expected.table_name = grant_row.table_name
    where grant_row.table_schema = 'public'
      and grant_row.grantee = 'anon'
  ),
  0::bigint,
  'anon has no application-table privileges'
);

select is(
  (
    select count(*)
    from information_schema.role_table_grants grant_row
    join expected_application_tables expected
      on expected.table_name = grant_row.table_name
    where grant_row.table_schema = 'public'
      and grant_row.grantee = 'authenticated'
  ),
  71::bigint,
  'authenticated has exactly the 71 table privileges used by the browser'
);

select results_eq(
  $$
    select
      grant_row.table_name::text collate "C",
      grant_row.privilege_type::text collate "C"
    from information_schema.role_table_grants grant_row
    join expected_application_tables expected
      on expected.table_name = grant_row.table_name
    where grant_row.table_schema = 'public'
      and grant_row.grantee = 'authenticated'
    order by grant_row.table_name, grant_row.privilege_type
  $$,
  $$
    select
      expected.table_name::text collate "C",
      expected.privilege_type::text collate "C"
    from (
      values
        ('machines', 'DELETE'),
        ('machines', 'INSERT'),
        ('machines', 'SELECT'),
        ('machines', 'UPDATE'),
        ('technical_employees', 'DELETE'),
        ('technical_employees', 'INSERT'),
        ('technical_employees', 'SELECT'),
        ('technical_employees', 'UPDATE'),
        ('technical_attendance', 'SELECT'),
        ('labour_attendance', 'DELETE'),
        ('labour_attendance', 'INSERT'),
        ('labour_attendance', 'SELECT'),
        ('labour_attendance', 'UPDATE'),
        ('material_transactions', 'DELETE'),
        ('material_transactions', 'INSERT'),
        ('material_transactions', 'SELECT'),
        ('material_transactions', 'UPDATE'),
        ('store_items', 'DELETE'),
        ('store_items', 'INSERT'),
        ('store_items', 'SELECT'),
        ('store_items', 'UPDATE'),
        ('store_usage', 'DELETE'),
        ('store_usage', 'INSERT'),
        ('store_usage', 'SELECT'),
        ('store_usage', 'UPDATE'),
        ('concrete_consumption', 'DELETE'),
        ('concrete_consumption', 'INSERT'),
        ('concrete_consumption', 'SELECT'),
        ('concrete_consumption', 'UPDATE'),
        ('account_categories', 'DELETE'),
        ('account_categories', 'INSERT'),
        ('account_categories', 'SELECT'),
        ('account_categories', 'UPDATE'),
        ('account_entries', 'DELETE'),
        ('account_entries', 'INSERT'),
        ('account_entries', 'SELECT'),
        ('account_entries', 'UPDATE'),
        ('diesel_logs', 'DELETE'),
        ('diesel_logs', 'INSERT'),
        ('diesel_logs', 'SELECT'),
        ('diesel_logs', 'UPDATE'),
        ('site_issues', 'DELETE'),
        ('site_issues', 'INSERT'),
        ('site_issues', 'SELECT'),
        ('site_issues', 'UPDATE'),
        ('custom_tracking_definitions', 'DELETE'),
        ('custom_tracking_definitions', 'INSERT'),
        ('custom_tracking_definitions', 'SELECT'),
        ('custom_tracking_definitions', 'UPDATE'),
        ('custom_tracking_entries', 'INSERT'),
        ('custom_tracking_entries', 'SELECT'),
        ('custom_tracking_entries', 'UPDATE'),
        ('organization_memberships', 'SELECT'),
        ('employee_invitations', 'SELECT'),
        ('company_billing_accounts', 'SELECT'),
        ('company_billing_site_selections', 'SELECT'),
        ('organizations', 'SELECT'),
        ('profiles', 'SELECT'),
        ('project_memberships', 'INSERT'),
        ('project_memberships', 'SELECT'),
        ('project_memberships', 'UPDATE'),
        ('projects', 'INSERT'),
        ('projects', 'SELECT'),
        ('work_activities', 'DELETE'),
        ('work_activities', 'INSERT'),
        ('work_activities', 'SELECT'),
        ('work_activities', 'UPDATE'),
        ('work_logs', 'DELETE'),
        ('work_logs', 'INSERT'),
        ('work_logs', 'SELECT'),
        ('work_logs', 'UPDATE')
    ) as expected(table_name, privilege_type)
    order by expected.table_name, expected.privilege_type
  $$,
  'authenticated grants match the current browser query matrix exactly'
);

select ok(
  not exists (
    select 1
    from expected_application_tables expected
    where has_table_privilege(
      'authenticated',
      format('public.%I', expected.table_name),
      'TRUNCATE'
    )
  ),
  'authenticated has no TRUNCATE privilege on application tables'
);

select ok(
  not exists (
    select 1
    from expected_application_tables expected
    where has_table_privilege(
      'authenticated',
      format('public.%I', expected.table_name),
      'REFERENCES'
    )
  ),
  'authenticated has no REFERENCES privilege on application tables'
);

select ok(
  not exists (
    select 1
    from expected_application_tables expected
    where has_table_privilege(
      'authenticated',
      format('public.%I', expected.table_name),
      'TRIGGER'
    )
  ),
  'authenticated has no TRIGGER privilege on application tables'
);

select ok(
  not exists (
    select 1
    from expected_application_tables expected
    where has_table_privilege(
      'authenticated',
      format('public.%I', expected.table_name),
      'MAINTAIN'
    )
  ),
  'authenticated has no MAINTAIN privilege on application tables'
);

select is(
  (
    select count(*)
    from pg_default_acl default_acl
    cross join lateral aclexplode(default_acl.defaclacl) acl
    join pg_roles grantee on grantee.oid = acl.grantee
    join pg_roles owner_role on owner_role.oid = default_acl.defaclrole
    join pg_namespace namespace
      on namespace.oid = default_acl.defaclnamespace
    where owner_role.rolname = 'postgres'
      and namespace.nspname = 'public'
      and default_acl.defaclobjtype in ('r', 'S', 'f')
      and grantee.rolname in ('anon', 'authenticated')
  ),
  0::bigint,
  'future public tables, sequences and functions have no automatic browser grants'
);

select ok(
  not has_schema_privilege('anon','private','USAGE'),
  'anon cannot resolve private application functions'
);

select results_eq(
  $$
    select function_record.proname::text collate "C"
    from pg_proc function_record
    join pg_namespace namespace on namespace.oid = function_record.pronamespace
    where namespace.nspname = 'private'
      and has_function_privilege(
        'authenticated',
        function_record.oid,
        'EXECUTE'
      )
    order by function_record.proname
  $$,
  $$
    select helper_name::text collate "C"
    from (
      values
        ('attendance_day_metadata'),
        ('audit_site_deletion'),
        ('can_access_media_object'),
        ('can_access_project'),
        ('can_delete_media_object'),
        ('can_enter_tracking_metric'),
        ('can_manage_organization'),
        ('can_view_billing_project'),
        ('can_view_profile'),
        ('can_view_site_summaries'),
        ('can_view_tracking_metric'),
        ('can_view_work_values'),
        ('capture_default_definition'),
        ('create_employee_invitation_with_access'),
        ('default_metric_for_row'),
        ('default_template_snapshot'),
        ('default_tracking_catalog'),
        ('default_tracking_record_values'),
        ('diary_photo_deletable'),
        ('diary_photo_scope'),
        ('diary_photo_writable'),
        ('entry_metric_for_row'),
        ('guard_deleted_site_cancellation'),
        ('guard_deleted_subscription_binding'),
        ('guard_site_deletion'),
        ('is_organization_admin'),
        ('is_organization_member'),
        ('is_project_admin'),
        ('media_entry_window_open'),
        ('media_site_writable'),
        ('media_tracking_writable'),
        ('meter_photo_deletable'),
        ('meter_photo_readable'),
        ('meter_photo_writable'),
        ('normalize_machine_type'),
        ('permanently_delete_tracking'),
        ('project_is_completed'),
        ('set_employee_summary_access'),
        ('site_deleted'),
        ('site_deletion_started'),
        ('site_issue_assignees'),
        ('tracking_deletion_plan'),
        ('valid_default_parameter'),
        ('validate_versioned_entry'),
        ('version_default_templates')
    ) as expected(helper_name)
  $$,
  'authenticated private function grants match the approved inventory'
);

select ok(
  not has_function_privilege(
    'authenticated',
    'private.can_request_project(uuid, uuid)',
    'EXECUTE'
  ),
  'the deferred project-request helper is not browser-executable'
);

select ok(
  not has_function_privilege('anon', 'public.ensure_my_profile()', 'EXECUTE'),
  'anon cannot execute profile onboarding'
);

select ok(
  not has_function_privilege(
    'anon',
    'public.create_organization_with_owner(text)',
    'EXECUTE'
  ),
  'anon cannot execute company onboarding'
);

select ok(
  has_function_privilege(
    'authenticated',
    'public.ensure_my_profile()',
    'EXECUTE'
  ),
  'authenticated retains profile-onboarding RPC execution'
);

select ok(
  not has_function_privilege(
    'authenticated',
    'public.create_organization_with_owner(text)',
    'EXECUTE'
  ),
  'authenticated cannot bypass payment-first registration'
);

select ok(
  not has_function_privilege(
    'anon',
    'public.initialize_default_work_activities(uuid)',
    'EXECUTE'
  ),
  'anon cannot initialize Daily Work configuration'
);

select ok(
  has_function_privilege(
    'authenticated',
    'public.initialize_default_work_activities(uuid)',
    'EXECUTE'
  ),
  'authenticated can call the guarded Daily Work initializer'
);

select is(
  (
    select count(*)
    from information_schema.role_table_grants grant_row
    join expected_application_tables expected
      on expected.table_name = grant_row.table_name
    where grant_row.table_schema = 'public'
      and grant_row.grantee = 'service_role'
      and grant_row.privilege_type in ('SELECT', 'INSERT', 'UPDATE', 'DELETE')
  ),
  103::bigint,
  'service_role retains only intended DML, excluding direct paid-state writes'
);

select ok(
  not has_table_privilege('service_role', 'public.company_billing_accounts', 'UPDATE')
    and not has_table_privilege('service_role',
      'public.company_billing_site_selections', 'UPDATE'),
  'service_role must use the guarded billing transaction rather than direct updates'
);
select ok(
  not has_function_privilege('authenticated',
    'public.apply_trusted_company_billing_event(uuid,text,text,text,uuid[],bigint,text,timestamptz,timestamptz,bigint)',
    'EXECUTE'),
  'authenticated cannot invoke the trusted settlement RPC'
);

select set_config(
  'request.jwt.claim.sub',
  '15000000-0000-0000-0000-000000000001',
  true
);
select set_config(
  'request.jwt.claims',
  '{"sub":"15000000-0000-0000-0000-000000000001","role":"authenticated"}',
  true
);

create schema privilege_probe authorization authenticated;

set local role authenticated;

create table privilege_probe.reference_target (project_id uuid);

select throws_ok(
  $$truncate table public.machines$$,
  '42501',
  'permission denied for table machines',
  'authenticated cannot truncate an application table'
);

create function pg_temp.privilege_probe_trigger()
returns trigger
language plpgsql
as $$
begin
  return new;
end;
$$;

select throws_matching(
  $$
    create trigger privilege_probe_trigger
    before update on public.machines
    for each row execute function pg_temp.privilege_probe_trigger()
  $$,
  'permission denied|must be owner',
  'authenticated cannot create a trigger on an application table'
);

select throws_matching(
  $$
    alter table privilege_probe.reference_target
      add constraint privilege_probe_project_fk
      foreign key (project_id) references public.projects(id)
  $$,
  'permission denied',
  'authenticated cannot create a foreign key against an application table'
);

reset role;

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
) values (
  '00000000-0000-0000-0000-000000000000',
  '15000000-0000-0000-0000-000000000001',
  'authenticated',
  'authenticated',
  'grant-test@example.test',
  '',
  now(),
  '{"provider":"email","providers":["email"]}',
  '{"full_name":"Grant Test Owner","username":"grant_test_owner"}',
  now(),
  now()
);

set local role authenticated;

select lives_ok(
  $$select public.ensure_my_profile()$$,
  'the required profile onboarding RPC still works'
);

select throws_ok(
  $$select public.create_organization_with_owner('Grant Test Construction')$$,
  '42501',
  'permission denied for function create_organization_with_owner',
  'legacy company onboarding cannot bypass verified registration'
);

select is(
  (
    select count(*)
    from public.profiles
    where id = auth.uid()
  ),
  1::bigint,
  'profile onboarding remains idempotent'
);

select is(
  (
    select count(*)
    from public.organization_memberships membership
    join public.organizations organization
      on organization.id = membership.organization_id
    where organization.name = 'Grant Test Construction'
      and membership.profile_id = auth.uid()
      and membership.role = 'super_admin'
      and membership.status = 'approved'
  ),
  0::bigint,
  'rejected legacy onboarding creates no approved Super Admin membership'
);

select * from finish();
rollback;
