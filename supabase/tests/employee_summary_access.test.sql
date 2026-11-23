begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(16);

select gen_random_uuid() owner_id, gen_random_uuid() employee_id, gen_random_uuid() outsider_id,
  gen_random_uuid() company_id, gen_random_uuid() other_company_id, gen_random_uuid() membership_id,
  gen_random_uuid() assigned_site, gen_random_uuid() unassigned_site, gen_random_uuid() other_site,
  gen_random_uuid() unpaid_site \gset

insert into auth.users(id, email, raw_user_meta_data) values
  (:'owner_id', 'summary-owner-' || :'owner_id' || '@example.invalid', '{"full_name":"Summary owner"}'),
  (:'employee_id', 'summary-employee-' || :'employee_id' || '@example.invalid', '{"full_name":"Summary employee"}'),
  (:'outsider_id', 'summary-outsider-' || :'outsider_id' || '@example.invalid', '{"full_name":"Summary outsider"}');
insert into public.organizations(id, name) values
  (:'company_id', 'Summary access QA'), (:'other_company_id', 'Other summary access QA');
insert into public.organization_memberships(id, organization_id, profile_id, role, status) values
  (gen_random_uuid(), :'company_id', :'owner_id', 'super_admin', 'approved'),
  (:'membership_id', :'company_id', :'employee_id', 'employee', 'approved'),
  (gen_random_uuid(), :'other_company_id', :'outsider_id', 'super_admin', 'approved');
insert into public.projects(id, organization_id, name, site_name, location, requires_payment) values
  (:'assigned_site', :'company_id', 'Assigned site', 'Assigned site', 'Local', false),
  (:'unassigned_site', :'company_id', 'Unassigned site', 'Unassigned site', 'Local', false),
  (:'other_site', :'other_company_id', 'Other company site', 'Other company site', 'Local', false),
  (:'unpaid_site', :'company_id', 'Unpaid site', 'Unpaid site', 'Local', true);
select set_config('request.jwt.claim.sub', :'owner_id', true);
insert into public.project_memberships(organization_id, project_id, profile_id, status, tracking_view_metric_ids, tracking_metric_ids)
  values (:'company_id', :'assigned_site', :'employee_id', 'active', array['labour'], array[]::text[]);
insert into public.project_memberships(organization_id, project_id, profile_id, status)
  values (:'company_id', :'unpaid_site', :'employee_id', 'active');

select ok(not has_function_privilege('anon', 'public.can_view_site_summaries(uuid)', 'EXECUTE'), 'anonymous cannot request summary access');
select ok(not has_table_privilege('authenticated', 'public.organization_memberships', 'UPDATE'), 'browser cannot directly change membership');
set local role authenticated;
select set_config('request.jwt.claim.sub', :'employee_id', true);
select is(public.can_view_site_summaries(:'assigned_site'), false, 'existing Employees default to no summaries');
select ok(private.can_view_tracking_metric(:'assigned_site', 'labour'), 'employee still sees the authorized register');
select throws_ok(format('select public.set_employee_summary_access(%L, true)', :'membership_id'),
  '42501', 'Company Super Admin access required.', 'staff cannot promote themselves');
select set_config('request.jwt.claim.sub', :'outsider_id', true);
select throws_ok(format('select public.set_employee_summary_access(%L, true)', :'membership_id'),
  '42501', 'Company Super Admin access required.', 'a Super Admin of another company cannot promote');
select set_config('request.jwt.claim.sub', :'owner_id', true);
select ok(public.can_view_site_summaries(:'assigned_site'), 'Super Admin retains summary access');
select lives_ok(format('select public.set_employee_summary_access(%L, true)', :'membership_id'), 'company Super Admin can promote');
select set_config('request.jwt.claim.sub', :'employee_id', true);
select ok(public.can_view_site_summaries(:'assigned_site'), 'Co-admin gains access on an assigned site');
select is(public.can_view_site_summaries(:'unassigned_site'), false, 'Co-admin cannot access unassigned sites');
select is(public.can_view_site_summaries(:'other_site'), false, 'Co-admin cannot access another company');
select is(public.can_view_site_summaries(:'unpaid_site'), false, 'Co-admin cannot open a paid-only site without coverage');
select is(private.can_view_tracking_metric(:'assigned_site', 'accounts'), false, 'Co-admin cannot view a restricted metric');
select throws_ok(format('select public.set_employee_summary_access(%L, false)', :'membership_id'),
  '42501', 'Company Super Admin access required.', 'Co-admin cannot change access levels');
select set_config('request.jwt.claim.sub', :'owner_id', true);
select public.set_employee_summary_access(:'membership_id', false);
select set_config('request.jwt.claim.sub', :'employee_id', true);
select is(public.can_view_site_summaries(:'assigned_site'), false, 'revocation applies in the same session');
select ok(private.can_view_tracking_metric(:'assigned_site', 'labour'), 'revocation preserves register access');
reset role;
select * from finish();
rollback;
