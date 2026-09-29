begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- The old aggregate settlement is deliberately retired by migration 11.
-- Preserve its historical scenarios below for pre-11 schema archaeology;
-- current schemas must DENY it, not temporarily restore its privileges.
select to_regclass('public.razorpay_test_entitlement_periods') is not null as per_site_model \gset
\if :per_site_model
select no_plan();
select ok(not has_function_privilege(r,
 'public.apply_trusted_company_billing_event(uuid,text,text,text,uuid[],bigint,text,timestamptz,timestamptz,bigint)', 'EXECUTE'),
 r || ' cannot execute retired aggregate settlement') from unnest(array['anon','authenticated','service_role']) r;
select ok(not has_table_privilege(r,t,'INSERT,UPDATE,DELETE'),
 r || ' cannot directly mutate ' || t)
 from unnest(array['anon','authenticated','service_role']) r,
 unnest(array['public.company_billing_accounts','public.company_billing_site_selections','public.company_billing_verified_events']) t;
set local role service_role;
select throws_ok($$select public.apply_trusted_company_billing_event(
 '00000000-0000-0000-0000-000000000000','evt_Retired','pay_Retired','initial_paid',
 '{}'::uuid[],299900,'INR',now(),now()+interval '1 month',299900)$$,
 '42501','permission denied for function apply_trusted_company_billing_event',
 'retired aggregate writer cannot activate sites even from the backend');
reset role;
select * from finish();
\else
select no_plan();

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
  created_at, updated_at
) values
  ('00000000-0000-0000-0000-000000000000',
   'c1000000-0000-0000-0000-000000000001', 'authenticated', 'authenticated',
   'settlement-a@example.test', '', now(), '{"provider":"email"}',
   '{"full_name":"Settlement A","username":"settlement_a"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000',
   'c1000000-0000-0000-0000-000000000002', 'authenticated', 'authenticated',
   'settlement-b@example.test', '', now(), '{"provider":"email"}',
   '{"full_name":"Settlement B","username":"settlement_b"}', now(), now());
insert into public.organizations(id, name) values
  ('c2000000-0000-0000-0000-000000000001', 'Settlement A'),
  ('c2000000-0000-0000-0000-000000000002', 'Settlement B');
insert into public.organization_memberships
  (organization_id, profile_id, role, status, approved_at) values
  ('c2000000-0000-0000-0000-000000000001',
   'c1000000-0000-0000-0000-000000000001', 'super_admin', 'approved', now()),
  ('c2000000-0000-0000-0000-000000000002',
   'c1000000-0000-0000-0000-000000000002', 'super_admin', 'approved', now());
insert into public.projects
  (id, organization_id, name, site_name, location, start_date) values
  ('c3000000-0000-0000-0000-000000000001',
   'c2000000-0000-0000-0000-000000000001', 'A North', 'North', 'Pune', current_date),
  ('c3000000-0000-0000-0000-000000000002',
   'c2000000-0000-0000-0000-000000000001', 'A South', 'South', 'Pune', current_date),
  ('c3000000-0000-0000-0000-000000000003',
   'c2000000-0000-0000-0000-000000000002', 'B North', 'North', 'Delhi', current_date);
insert into public.work_activities(organization_id, project_id, name)
values ('c2000000-0000-0000-0000-000000000001',
  'c3000000-0000-0000-0000-000000000002', 'Preserved South activity');

select ok((select relrowsecurity from pg_class where oid =
  'public.company_billing_verified_events'::regclass), 'the event ledger has RLS');
select ok(not has_table_privilege('anon',
  'public.company_billing_verified_events', 'SELECT'), 'anon cannot read receipts');
select ok(not has_table_privilege('authenticated',
  'public.company_billing_verified_events', 'INSERT'), 'browser cannot write receipts');
select ok(not has_table_privilege('service_role',
  'public.company_billing_verified_events', 'UPDATE'), 'service role must use the RPC');
select ok(not has_function_privilege('anon',
  'public.apply_trusted_company_billing_event(uuid,text,text,text,uuid[],bigint,text,timestamptz,timestamptz,bigint)',
  'EXECUTE'), 'anon cannot settle');
select ok(not has_function_privilege('authenticated',
  'public.apply_trusted_company_billing_event(uuid,text,text,text,uuid[],bigint,text,timestamptz,timestamptz,bigint)',
  'EXECUTE'), 'browser cannot settle');
select ok(has_function_privilege('service_role',
  'public.apply_trusted_company_billing_event(uuid,text,text,text,uuid[],bigint,text,timestamptz,timestamptz,bigint)',
  'EXECUTE'), 'only trusted backend role reaches settlement');
select is((select proconfig from pg_proc where oid =
  'public.apply_trusted_company_billing_event(uuid,text,text,text,uuid[],bigint,text,timestamptz,timestamptz,bigint)'::regprocedure),
  array['search_path=""'], 'settlement definer has a fixed empty search path');
select is((select proconfig from pg_proc where oid =
  'private.apply_deferred_company_renewals(uuid)'::regprocedure),
  array['search_path=""'], 'deferred-event definer has a fixed empty search path');

select set_config('request.jwt.claim.sub', 'c1000000-0000-0000-0000-000000000001', true);
set local role authenticated;
select lives_ok($$select public.set_company_billing_site_request(
  'c3000000-0000-0000-0000-000000000001', true)$$,
  'Super Admin explicitly requests the first site');
select throws_ok($$select public.apply_trusted_company_billing_event(
  'c2000000-0000-0000-0000-000000000001', 'evt_fake_browser_0001',
  'pay_fake_browser_0001', 'initial_paid',
  array['c3000000-0000-0000-0000-000000000001']::uuid[],
  299900, 'INR', now(), now() + interval '1 month', 299900)$$,
  '42501', 'permission denied for function apply_trusted_company_billing_event',
  'an authenticated browser cannot fabricate a verified payment');
reset role;
select ok(private.can_access_project('c3000000-0000-0000-0000-000000000002'),
  'legacy South remains usable before payment');

-- These service-role calls simulate independently verified provider facts.
-- No production route or provider object is involved in this test.
select set_config('request.jwt.claim.sub', '', true);
set local role service_role;
select throws_ok($$select public.apply_trusted_company_billing_event(
  'c2000000-0000-0000-0000-000000000001', 'evt_bad_amount_0001',
  'pay_bad_amount_0001', 'initial_paid',
  array['c3000000-0000-0000-0000-000000000001']::uuid[],
  1, 'INR', now(), now() + interval '1 month', 299900)$$,
  '22023', 'Initial payment does not match a fresh company period.',
  'an underpaid first charge cannot arm the access gate');
reset role;
select is((select count(*) from public.company_billing_verified_events), 0::bigint,
  'failed settlement rolls back its event receipt');
select is((select count(*) from public.company_billing_accounts
  where enforcement_started_at is not null), 0::bigint,
  'failed settlement leaves every company in legacy mode');

set local role service_role;
select is(public.apply_trusted_company_billing_event(
  'c2000000-0000-0000-0000-000000000001', 'evt_initial_a_0001',
  'pay_initial_a_0001', 'initial_paid',
  array['c3000000-0000-0000-0000-000000000001']::uuid[],
  299900, 'INR', now(), now() + interval '1 month', 299900),
  'applied', 'full first-site payment atomically starts enforcement');
select is(public.apply_trusted_company_billing_event(
  'c2000000-0000-0000-0000-000000000001', 'evt_initial_a_0001',
  'pay_initial_a_0001', 'initial_paid',
  array['c3000000-0000-0000-0000-000000000001']::uuid[],
  299900, 'INR', now(), now() + interval '1 month', 299900),
  'applied', 'identical provider replay is idempotent');
select throws_ok($$select public.apply_trusted_company_billing_event(
  'c2000000-0000-0000-0000-000000000001', 'evt_initial_a_0001',
  'pay_initial_a_0001', 'initial_paid',
  array['c3000000-0000-0000-0000-000000000001']::uuid[],
  1, 'INR', now(), now() + interval '1 month', 299900)$$,
  '23505', 'Conflicting event replay.',
  'a replay cannot change the captured amount for an existing event ID');
select throws_ok($$select public.apply_trusted_company_billing_event(
  'c2000000-0000-0000-0000-000000000001', 'evt_conflict_a_0001',
  'pay_initial_a_0001', 'initial_paid',
  array['c3000000-0000-0000-0000-000000000001']::uuid[],
  299900, 'INR', now(), now() + interval '1 month', 299900)$$,
  '23505', 'Payment has already been settled.',
  'one captured payment cannot be credited by a second event ID');
select throws_ok($$select public.apply_trusted_company_billing_event(
  'c2000000-0000-0000-0000-000000000002', 'evt_initial_a_0001',
  'pay_initial_a_0001', 'initial_paid',
  array['c3000000-0000-0000-0000-000000000001']::uuid[],
  299900, 'INR', now(), now() + interval '1 month', 299900)$$,
  '23505', 'Conflicting event replay.',
  'a settled event cannot be rebound to another company');
select throws_ok($$select public.apply_trusted_company_billing_event(
  'c2000000-0000-0000-0000-000000000002', 'evt_payment_other_org_0001',
  'pay_initial_a_0001', 'initial_paid',
  array['c3000000-0000-0000-0000-000000000003']::uuid[],
  299900, 'INR', now(), now() + interval '1 month', 299900)$$,
  '23505', 'Payment has already been settled.',
  'a settled payment cannot be rebound to another company');
select throws_ok($$update public.company_billing_accounts
  set authorized_site_count = 2
  where organization_id = 'c2000000-0000-0000-0000-000000000001'$$,
  '42501', 'permission denied for table company_billing_accounts',
  'service role cannot bypass the settlement transaction with direct account DML');
select throws_ok($$update public.company_billing_site_selections
  set status = 'inactive'
  where project_id = 'c3000000-0000-0000-0000-000000000001'$$,
  '42501', 'permission denied for table company_billing_site_selections',
  'service role cannot bypass the settlement transaction with direct site DML');
reset role;
select is((select authorized_site_count from public.company_billing_accounts
  where organization_id = 'c2000000-0000-0000-0000-000000000001'),
  1, 'a replay does not add another paid slot');
select set_config('request.jwt.claim.sub', 'c1000000-0000-0000-0000-000000000001', true);
set local role authenticated;
select ok(private.can_access_project('c3000000-0000-0000-0000-000000000001'),
  'actual database access gate opens only the paid North site');
select ok(not private.can_access_project('c3000000-0000-0000-0000-000000000002'),
  'uncovered South operational access closes without deleting its data');
select is((select count(*) from public.work_activities where
  project_id='c3000000-0000-0000-0000-000000000002'), 0::bigint,
  'operational RLS hides existing South work while uncovered');
select lives_ok($$select public.set_company_billing_site_request(
  'c3000000-0000-0000-0000-000000000002', true)$$,
  'Admin explicitly requests South as an added site');
reset role;
select is((select count(*) from public.work_activities where
  project_id='c3000000-0000-0000-0000-000000000002'), 1::bigint,
  'the existing South record is preserved');

select set_config('request.jwt.claim.sub', '', true);
set local role service_role;
select throws_ok($$select public.apply_trusted_company_billing_event(
  'c2000000-0000-0000-0000-000000000001', 'evt_wrong_company_0001',
  'pay_wrong_company_0001', 'addition_paid',
  array['c3000000-0000-0000-0000-000000000003']::uuid[],
  299900, 'INR', null, now() + interval '1 month', 599800)$$,
  '22023', 'Every added site must be explicitly requested.',
  'a captured payment cannot add another company project');
select throws_ok($$select public.apply_trusted_company_billing_event(
  'c2000000-0000-0000-0000-000000000001', 'evt_bad_addition_0001',
  'pay_bad_addition_0001', 'addition_paid',
  array['c3000000-0000-0000-0000-000000000002']::uuid[],
  299900, 'INR', null, now() + interval '1 month', 299900)$$,
  '22023', 'Addition charge or future mandate does not match the company period.',
  'correct immediate charge alone cannot bypass higher recurring authorization');
select is(public.apply_trusted_company_billing_event(
  'c2000000-0000-0000-0000-000000000001', 'evt_addition_a_0001',
  'pay_addition_a_0001', 'addition_paid',
  array['c3000000-0000-0000-0000-000000000002']::uuid[],
  299900, 'INR', null, now() + interval '1 month', 599800),
  'applied', 'full mid-cycle charge and higher next recurring total add South');
reset role;
select is((select authorized_site_count from public.company_billing_accounts
  where organization_id='c2000000-0000-0000-0000-000000000001'),
  2, 'company now has two covered slots with no site cap');
select is((select renewal_at from public.company_billing_accounts
  where organization_id='c2000000-0000-0000-0000-000000000001'),
  now() + interval '1 month', 'the addition keeps one original renewal date');
select is((select count(*) from public.company_billing_site_selections
  where organization_id='c2000000-0000-0000-0000-000000000001'
    and status='paid'), 2::bigint, 'both explicitly chosen sites are paid');
select set_config('request.jwt.claim.sub', 'c1000000-0000-0000-0000-000000000001', true);
select ok(private.can_access_project('c3000000-0000-0000-0000-000000000002'),
  'South access opens only after the trusted addition transaction');

-- A future paid renewal arrives first. It remains inert, then a prior paid
-- renewal atomically advances both periods in order, never charging twice.
select set_config('request.jwt.claim.sub', '', true);
set local role service_role;
select is(public.apply_trusted_company_billing_event(
  'c2000000-0000-0000-0000-000000000001', 'evt_future_a_0001',
  'pay_future_a_0001', 'renewal_paid', '{}'::uuid[],
  599800, 'INR', now() + interval '2 month',
  now() + interval '3 month', 599800),
  'deferred', 'out-of-order future payment cannot prematurely extend access');
reset role;
select is((select renewal_at from public.company_billing_accounts
  where organization_id='c2000000-0000-0000-0000-000000000001'),
  now() + interval '1 month', 'future event left the current renewal unchanged');
set local role service_role;
select is(public.apply_trusted_company_billing_event(
  'c2000000-0000-0000-0000-000000000001', 'evt_renewal_a_0001',
  'pay_renewal_a_0001', 'renewal_paid', '{}'::uuid[],
  599800, 'INR', now() + interval '1 month',
  now() + interval '2 month', 599800),
  'applied', 'the missing earlier renewal settles');
reset role;
select is((select renewal_at from public.company_billing_accounts
  where organization_id='c2000000-0000-0000-0000-000000000001'),
  now() + interval '3 month', 'the deferred later paid cycle then settles');
select is((select state from public.company_billing_verified_events
  where provider_event_id='evt_future_a_0001'),
  'applied', 'deferred event is recorded as applied exactly once');
set local role service_role;
select is(public.apply_trusted_company_billing_event(
  'c2000000-0000-0000-0000-000000000001', 'evt_failed_old_0001',
  null, 'renewal_failed', '{}'::uuid[], 0, 'INR',
  now() + interval '1 month', null, 0),
  'stale', 'late failed-renewal event cannot undo later paid cycles');
select is(public.apply_trusted_company_billing_event(
  'c2000000-0000-0000-0000-000000000001', 'evt_cancel_a_0001',
  null, 'cancelled', '{}'::uuid[], 0, 'INR',
  now() + interval '3 month', null, 0),
  'applied', 'verified cancellation keeps the paid-through period');
reset role;
select set_config('request.jwt.claim.sub', 'c1000000-0000-0000-0000-000000000001', true);
select ok(private.can_access_project('c3000000-0000-0000-0000-000000000002'),
  'cancellation does not revoke already paid South access');
select is((select status from public.company_billing_accounts where
  organization_id='c2000000-0000-0000-0000-000000000001'),
  'cancelled', 'account records cancellation');
update public.company_billing_accounts set paid_through=now()-interval '1 second'
where organization_id='c2000000-0000-0000-0000-000000000001';
select ok(not private.can_access_project('c3000000-0000-0000-0000-000000000002'),
  'the actual access gate closes after paid-through expiry');

-- Separate company exercises a failed renewal and a later verified recovery.
select set_config('request.jwt.claim.sub', 'c1000000-0000-0000-0000-000000000002', true);
set local role authenticated;
select lives_ok($$select public.set_company_billing_site_request(
  'c3000000-0000-0000-0000-000000000003', true)$$,
  'second company can request only its own project');
reset role;
select set_config('request.jwt.claim.sub', '', true);
set local role service_role;
select is(public.apply_trusted_company_billing_event(
  'c2000000-0000-0000-0000-000000000002', 'evt_initial_b_0001',
  'pay_initial_b_0001', 'initial_paid',
  array['c3000000-0000-0000-0000-000000000003']::uuid[],
  299900, 'INR', now(), now() + interval '1 month', 299900),
  'applied', 'second company settles independently');
reset role;
update public.company_billing_accounts set
  paid_through=now()-interval '1 second', renewal_at=now()-interval '1 second'
where organization_id='c2000000-0000-0000-0000-000000000002';
set local role service_role;
select is(public.apply_trusted_company_billing_event(
  'c2000000-0000-0000-0000-000000000002', 'evt_failed_b_0001',
  null, 'renewal_failed', '{}'::uuid[], 0, 'INR',
  now()-interval '1 second', null, 0),
  'applied', 'failure records an expired company period');
reset role;
select is((select status from public.company_billing_accounts where
  organization_id='c2000000-0000-0000-0000-000000000002'),
  'past_due', 'failed expired renewal is past due');
select set_config('request.jwt.claim.sub', 'c1000000-0000-0000-0000-000000000002', true);
select ok(not private.can_access_project('c3000000-0000-0000-0000-000000000003'),
  'the other company access gate denies expired service');
select set_config('request.jwt.claim.sub', '', true);
set local role service_role;
select is(public.apply_trusted_company_billing_event(
  'c2000000-0000-0000-0000-000000000002', 'evt_renewal_b_0001',
  'pay_renewal_b_0001', 'renewal_paid', '{}'::uuid[],
  299900, 'INR', now()-interval '1 second',
  now()+interval '1 month', 299900),
  'applied', 'later verified full renewal recovers a past-due company');
reset role;
select set_config('request.jwt.claim.sub', 'c1000000-0000-0000-0000-000000000002', true);
select ok(private.can_access_project('c3000000-0000-0000-0000-000000000003'),
  'renewal recovery restores only the second company project');
select ok(not private.can_access_project('c3000000-0000-0000-0000-000000000001'),
  'cross-company isolation remains intact');
select set_config('request.jwt.claim.sub', '', true);
set local role service_role;
select is(public.apply_trusted_company_billing_event(
  'c2000000-0000-0000-0000-000000000002', 'evt_future_cancel_b_0001',
  null, 'cancelled', '{}'::uuid[], 0, 'INR',
  now()+interval '2 month', null, 0),
  'deferred', 'a cancellation for a later cycle cannot end the current period');
select is(public.apply_trusted_company_billing_event(
  'c2000000-0000-0000-0000-000000000002', 'evt_next_b_0001',
  'pay_next_b_0001', 'renewal_paid', '{}'::uuid[],
  299900, 'INR', now()+interval '1 month',
  now()+interval '2 month', 299900),
  'applied', 'next paid cycle settles before its deferred cancellation');
reset role;
select is((select state from public.company_billing_verified_events
  where provider_event_id='evt_future_cancel_b_0001'),
  'applied', 'out-of-order cancellation is applied at its matching renewal');
select is((select status from public.company_billing_accounts where
  organization_id='c2000000-0000-0000-0000-000000000002'),
  'cancelled', 'deferred cancellation does not get silently stranded');
select set_config('request.jwt.claim.sub', 'c1000000-0000-0000-0000-000000000002', true);
select ok(private.can_access_project('c3000000-0000-0000-0000-000000000003'),
  'out-of-order cancellation still retains access through the paid period');
select is((select count(*) from public.audit_events where
  table_name='company_billing_verified_events' and action='insert'),
  11::bigint, 'all accepted event receipts are auditable');

select * from finish();
\endif
rollback;
