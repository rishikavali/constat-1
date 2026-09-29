begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(46);

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
  created_at, updated_at
) values
  ('00000000-0000-0000-0000-000000000000',
   'b1000000-0000-0000-0000-000000000001', 'authenticated', 'authenticated',
   'billing-admin-a@example.test', '', now(), '{"provider":"email","providers":["email"]}',
   '{"full_name":"Billing Admin A","username":"billing_admin_a"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000',
   'b1000000-0000-0000-0000-000000000002', 'authenticated', 'authenticated',
   'billing-employee@example.test', '', now(), '{"provider":"email","providers":["email"]}',
   '{"full_name":"Billing Employee","username":"billing_employee"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000',
   'b1000000-0000-0000-0000-000000000003', 'authenticated', 'authenticated',
   'billing-admin-b@example.test', '', now(), '{"provider":"email","providers":["email"]}',
   '{"full_name":"Billing Admin B","username":"billing_admin_b"}', now(), now());

insert into public.organizations(id, name) values
  ('b2000000-0000-0000-0000-000000000001', 'Billing A'),
  ('b2000000-0000-0000-0000-000000000002', 'Billing B');
insert into public.organization_memberships
  (organization_id, profile_id, role, status, approved_at) values
  ('b2000000-0000-0000-0000-000000000001',
   'b1000000-0000-0000-0000-000000000001', 'super_admin', 'approved', now()),
  ('b2000000-0000-0000-0000-000000000001',
   'b1000000-0000-0000-0000-000000000002', 'employee', 'approved', now()),
  ('b2000000-0000-0000-0000-000000000002',
   'b1000000-0000-0000-0000-000000000003', 'super_admin', 'approved', now());
insert into public.projects
  (id, organization_id, name, site_name, location, start_date) values
  ('b3000000-0000-0000-0000-000000000001',
   'b2000000-0000-0000-0000-000000000001', 'Site A1', 'A1', 'Pune', current_date),
  ('b3000000-0000-0000-0000-000000000002',
   'b2000000-0000-0000-0000-000000000001', 'Site A2', 'A2', 'Pune', current_date),
  ('b3000000-0000-0000-0000-000000000003',
   'b2000000-0000-0000-0000-000000000002', 'Site B', 'B', 'Delhi', current_date);
insert into public.project_memberships (organization_id, project_id, profile_id, status)
values ('b2000000-0000-0000-0000-000000000001',
  'b3000000-0000-0000-0000-000000000001',
  'b1000000-0000-0000-0000-000000000002', 'active');
insert into public.work_activities (organization_id, project_id, name)
values ('b2000000-0000-0000-0000-000000000001',
  'b3000000-0000-0000-0000-000000000002', 'Existing Site A2 work');

select ok(not has_table_privilege('anon', 'public.company_billing_accounts', 'SELECT'),
  'anon has no company billing access');
select ok(not has_table_privilege('anon', 'public.company_billing_site_selections', 'SELECT'),
  'anon has no site selection access');
select ok(not has_function_privilege('anon', 'public.set_company_billing_site_request(uuid, boolean)', 'EXECUTE'),
  'anon cannot choose sites');
select ok(has_function_privilege('authenticated', 'public.set_company_billing_site_request(uuid, boolean)', 'EXECUTE'),
  'authenticated callers can reach the guarded RPC');
select ok(not has_table_privilege('authenticated', 'public.company_billing_site_selections', 'UPDATE'),
  'a browser cannot mark a site paid');
select ok(not has_table_privilege('authenticated', 'public.company_billing_accounts', 'UPDATE'),
  'a browser cannot change paid-through or renewal dates');

select set_config('request.jwt.claim.sub', 'b1000000-0000-0000-0000-000000000002', true);
set local role authenticated;
select throws_ok(
  $$select public.set_company_billing_site_request('b3000000-0000-0000-0000-000000000001', true)$$,
  '42501', 'Only this company Super Admin can choose its sites.',
  'Employee cannot request a paid slot');
reset role;

select set_config('request.jwt.claim.sub', 'b1000000-0000-0000-0000-000000000003', true);
set local role authenticated;
select throws_ok(
  $$select public.set_company_billing_site_request('b3000000-0000-0000-0000-000000000001', true)$$,
  '42501', 'Only this company Super Admin can choose its sites.',
  'another company Admin cannot select Site A');
reset role;

select set_config('request.jwt.claim.sub', 'b1000000-0000-0000-0000-000000000001', true);
set local role authenticated;
select lives_ok(
  $$select public.set_company_billing_site_request('b3000000-0000-0000-0000-000000000001', true)$$,
  'own company Admin can request its site');
select lives_ok(
  $$select public.set_company_billing_site_request('b3000000-0000-0000-0000-000000000001', true)$$,
  'repeat request is idempotent');
select throws_ok(
  $$select public.set_company_billing_site_request('b3000000-0000-0000-0000-000000000003', true)$$,
  '42501', 'Only this company Super Admin can choose its sites.',
  'Admin cannot choose another company project');
select is(
  (select count(*) from public.company_billing_site_selections),
  1::bigint, 'only one requested site exists');
reset role;

select is(
  (select count(*) from public.company_billing_site_selections
   where status = 'paid' and organization_id='b2000000-0000-0000-0000-000000000001'), 0::bigint,
  'choosing a draft never activates a site');
select is(
  (select count(*) from public.audit_events
   where table_name = 'company_billing_site_selections'
     and action = 'insert'
     and actor_id = 'b1000000-0000-0000-0000-000000000001'),
  1::bigint, 'the requested-site audit names the Admin');

update public.company_billing_site_selections set status = 'paid'
where project_id = 'b3000000-0000-0000-0000-000000000001';
select ok((select ever_paid from public.company_billing_site_selections
  where project_id = 'b3000000-0000-0000-0000-000000000001'),
  'first paid allocation permanently records its history');
select set_config('request.jwt.claim.sub', 'b1000000-0000-0000-0000-000000000001', true);
set local role authenticated;
select throws_ok(
  $$select public.set_company_billing_site_request('b3000000-0000-0000-0000-000000000001', false)$$,
  '22023', 'A paid site cannot be removed through draft selection.',
  'a paid site cannot be silently removed by changing the draft');
select lives_ok(
  $$select public.set_company_billing_site_request('b3000000-0000-0000-0000-000000000002', true)$$,
  'an additional site may be requested without a site cap');
select lives_ok(
  $$select public.set_company_billing_site_request('b3000000-0000-0000-0000-000000000002', false)$$,
  'an uncharged request may be withdrawn');
reset role;

select is(
  (select count(*) from public.company_billing_site_selections where organization_id='b2000000-0000-0000-0000-000000000001'),
  1::bigint, 'withdrawing the draft leaves the paid row intact');

select ok(private.can_access_project('b3000000-0000-0000-0000-000000000002'),
  'a second legacy project remains available before explicit cutover');
insert into public.company_billing_accounts
  (organization_id, status, authorized_site_count, renewal_at, paid_through,
   enforcement_started_at)
values ('b2000000-0000-0000-0000-000000000001', 'active', 1,
  now() + interval '1 month', now() + interval '1 month', now());
select ok(private.can_access_project('b3000000-0000-0000-0000-000000000001'),
  'the explicitly paid first site remains accessible');
select ok(private.can_access_project('b3000000-0000-0000-0000-000000000002'),
  'the old aggregate draft cannot revoke a grandfathered free site');
select ok(private.can_view_billing_project('b3000000-0000-0000-0000-000000000002'),
  'the Admin can still see existing project metadata for explicit selection');
select is(public.project_billing_access_status('b3000000-0000-0000-0000-000000000002'),
  'legacy', 'the UI identifies grandfathered free access independently of the draft');
set local role authenticated;
select is((select count(*) from public.work_activities
  where project_id = 'b3000000-0000-0000-0000-000000000002'),
  1::bigint, 'operational RLS retains the existing free site record');
select is((select count(*) from public.projects
  where id = 'b3000000-0000-0000-0000-000000000002'),
  1::bigint, 'the Admin can still select that existing project metadata');
select ok(private.can_access_media_object(
  'b2000000-0000-0000-0000-000000000001/b3000000-0000-0000-0000-000000000002/issues/b4000000-0000-0000-0000-000000000001/photo.jpg'),
  'private media helper preserves grandfathered free-project access');
select ok(private.can_access_media_object(
  'b2000000-0000-0000-0000-000000000001/b3000000-0000-0000-0000-000000000001/issues/b4000000-0000-0000-0000-000000000001/photo.jpg'),
  'private media helper retains covered-project access');
select ok(not has_table_privilege('authenticated', 'public.audit_events', 'SELECT'),
  'ordinary clients cannot read operational audit snapshots');
reset role;
select set_config('request.jwt.claim.sub', 'b1000000-0000-0000-0000-000000000003', true);
select ok(private.can_access_project('b3000000-0000-0000-0000-000000000003'),
  'a different company remains in legacy mode');
select set_config('request.jwt.claim.sub', 'b1000000-0000-0000-0000-000000000001', true);
select throws_ok(
  $$update public.company_billing_accounts set enforcement_started_at = null
    where organization_id = 'b2000000-0000-0000-0000-000000000001'$$,
  'Paid-site enforcement cannot be turned off or restarted.',
  'trusted code cannot silently return a cut-over company to legacy mode');
select throws_ok(
  $$delete from public.company_billing_accounts
    where organization_id = 'b2000000-0000-0000-0000-000000000001'$$,
  'Paid billing history cannot be deleted.',
  'deleting the account cannot silently restore legacy access');
select throws_ok(
  $$delete from public.company_billing_site_selections
    where project_id = 'b3000000-0000-0000-0000-000000000001'$$,
  'Paid billing history cannot be deleted.',
  'the paid allocation cannot be erased');
update public.company_billing_site_selections set status = 'inactive'
where project_id = 'b3000000-0000-0000-0000-000000000001';
select throws_ok(
  $$delete from public.company_billing_site_selections
    where project_id = 'b3000000-0000-0000-0000-000000000001'$$,
  'Paid billing history cannot be deleted.',
  'an inactive formerly paid allocation still cannot be erased');
select throws_ok(
  $$update public.company_billing_site_selections set ever_paid = false
    where project_id = 'b3000000-0000-0000-0000-000000000001'$$,
  'Paid site history cannot be cleared.',
  'paid history marker cannot be cleared');
update public.company_billing_site_selections set status = 'paid'
where project_id = 'b3000000-0000-0000-0000-000000000001';
select throws_ok(
  $test$do $$ begin
    update public.company_billing_accounts set authorized_site_count = 2
    where organization_id = 'b2000000-0000-0000-0000-000000000001';
    set constraints all immediate;
  end $$;$test$,
  '23514', 'Paid site count does not match authorized site slots.',
  'a trusted count increase without a matching paid site fails at commit');

select set_config('request.jwt.claim.sub', 'b1000000-0000-0000-0000-000000000002', true);
set local role authenticated;
select ok(private.can_access_project('b3000000-0000-0000-0000-000000000001'),
  'assigned Employee retains covered-site operations');
select ok(not private.can_access_project('b3000000-0000-0000-0000-000000000002'),
  'Employee cannot access another site or an unpaid slot');
select is(public.project_billing_access_status('b3000000-0000-0000-0000-000000000001'),
  'legacy', 'Employee can read their assigned grandfathered site access state');
select throws_ok(
  $$select public.project_billing_access_status('b3000000-0000-0000-0000-000000000002')$$,
  '42501', 'Project access is not available.',
  'access-state RPC does not reveal an unassigned project');
reset role;

update public.company_billing_accounts set
  status = 'cancelled', cancel_at_period_end = true
where organization_id = 'b2000000-0000-0000-0000-000000000001';
select ok(private.can_access_project('b3000000-0000-0000-0000-000000000001'),
  'cancellation preserves the paid site through the paid period');
update public.company_billing_accounts set paid_through = now() - interval '1 second'
where organization_id = 'b2000000-0000-0000-0000-000000000001';
select ok(private.can_access_project('b3000000-0000-0000-0000-000000000001'),
  'aggregate draft expiration cannot revoke grandfathered free access');
select is(public.project_billing_access_status('b3000000-0000-0000-0000-000000000001'),
  'legacy', 'grandfathered access remains explicit after draft expiry');
update public.company_billing_accounts set status = 'active',
  cancel_at_period_end = false, paid_through = now() + interval '1 month',
  renewal_at = now() + interval '1 month'
where organization_id = 'b2000000-0000-0000-0000-000000000001';
select ok(private.can_access_project('b3000000-0000-0000-0000-000000000001'),
  'a trusted paid-period renewal restores only the covered project');
select ok(not private.can_access_project('b3000000-0000-0000-0000-000000000002'),
  'renewal does not silently cover another existing project');
update public.company_billing_accounts set status = 'past_due'
where organization_id = 'b2000000-0000-0000-0000-000000000001';
select ok(private.can_access_project('b3000000-0000-0000-0000-000000000001'),
  'past-due aggregate draft leaves grandfathered free access intact');
select * from finish();
rollback;
