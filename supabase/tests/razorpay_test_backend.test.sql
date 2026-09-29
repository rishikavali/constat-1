begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Multi-site/company reservation was superseded by exactly one site per
-- subscription. Current end-to-end evidence tests are in the entitlement suite.
select to_regclass('public.razorpay_test_entitlement_periods') is not null as per_site_model \gset
\if :per_site_model
select no_plan();
select ok(not has_function_privilege(r,'public.reserve_razorpay_test_subscription(uuid,uuid,text)','EXECUTE'),
 r || ' cannot reserve the retired aggregate checkout') from unnest(array['anon','authenticated','service_role']) r;
select ok(c.relrowsecurity and not has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
 and not has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
 and not has_table_privilege('service_role',c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'),
 c.relname || ' retains RLS and read-only backend grants') from pg_class c join pg_namespace n on n.oid=c.relnamespace
 where n.nspname='public' and c.relname like 'razorpay_test_%' and c.relkind='r';
select ok(p.prosecdef and p.proconfig=array['search_path=""'] and has_function_privilege('service_role',p.oid,'EXECUTE')
 and not has_function_privilege('authenticated',p.oid,'EXECUTE') and not has_function_privilege('anon',p.oid,'EXECUTE'),
 p.proname || ' remains a fixed-path backend-only RPC') from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and p.proname in ('reserve_razorpay_site_subscription','bind_razorpay_test_subscription','receive_razorpay_test_event','finish_razorpay_test_event');
set local role service_role;
select throws_ok($$select public.reserve_razorpay_test_subscription(
 '00000000-0000-0000-0000-000000000000','00000000-0000-0000-0000-000000000000','plan_Retired')$$,
 '42501','permission denied for function reserve_razorpay_test_subscription',
 'retired multi-site provider reservation is not a server workflow');
reset role;
select * from finish();
\else
select no_plan();

insert into auth.users(instance_id,id,aud,role,email,email_confirmed_at,raw_user_meta_data,created_at,updated_at) values
 ('00000000-0000-0000-0000-000000000000','d1000000-0000-0000-0000-000000000001','authenticated','authenticated','rp-admin-a@example.test',now(),'{"full_name":"RP A","username":"rp_a"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','d1000000-0000-0000-0000-000000000002','authenticated','authenticated','rp-admin-b@example.test',now(),'{"full_name":"RP B","username":"rp_b"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','d1000000-0000-0000-0000-000000000003','authenticated','authenticated','rp-employee@example.test',now(),'{"full_name":"RP Employee","username":"rp_employee"}',now(),now());
insert into public.organizations(id,name) values
 ('d2000000-0000-0000-0000-000000000001','RP A'),('d2000000-0000-0000-0000-000000000002','RP B');
insert into public.organization_memberships(organization_id,profile_id,role,status,approved_at) values
 ('d2000000-0000-0000-0000-000000000001','d1000000-0000-0000-0000-000000000001','super_admin','approved',now()),
 ('d2000000-0000-0000-0000-000000000002','d1000000-0000-0000-0000-000000000002','super_admin','approved',now()),
 ('d2000000-0000-0000-0000-000000000001','d1000000-0000-0000-0000-000000000003','employee','approved',now());
insert into public.projects(id,organization_id,name,site_name,location,start_date) values
 ('d3000000-0000-0000-0000-000000000001','d2000000-0000-0000-0000-000000000001','RP North','North','Local',current_date),
 ('d3000000-0000-0000-0000-000000000002','d2000000-0000-0000-0000-000000000001','RP South','South','Local',current_date),
 ('d3000000-0000-0000-0000-000000000003','d2000000-0000-0000-0000-000000000002','RP Other','Other','Local',current_date);

select ok(c.relrowsecurity, c.relname || ' has RLS') from pg_class c join pg_namespace n on n.oid=c.relnamespace
 where n.nspname='public' and c.relname like 'razorpay_test_%' and c.relkind='r';
select ok(not has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') and
 not has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'),
 c.relname || ' has no browser grants') from pg_class c join pg_namespace n on n.oid=c.relnamespace
 where n.nspname='public' and c.relname like 'razorpay_test_%' and c.relkind='r';
select ok(not has_table_privilege('service_role',c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'),
 c.relname || ' permits backend mutations only through RPC') from pg_class c join pg_namespace n on n.oid=c.relnamespace
 where n.nspname='public' and c.relname like 'razorpay_test_%' and c.relkind='r';
select ok(p.prosecdef and p.proconfig=array['search_path=""'] and has_function_privilege('service_role',p.oid,'EXECUTE')
 and not has_function_privilege('authenticated',p.oid,'EXECUTE') and not has_function_privilege('anon',p.oid,'EXECUTE'),
 p.proname || ' is a fixed-path backend-only RPC') from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and p.proname in ('reserve_razorpay_test_subscription','bind_razorpay_test_subscription','receive_razorpay_test_event','finish_razorpay_test_event');

select set_config('request.jwt.claim.sub','d1000000-0000-0000-0000-000000000001',true);
set local role authenticated;
select lives_ok($$select public.set_company_billing_site_request('d3000000-0000-0000-0000-000000000001',true)$$,'request North without payment');
select lives_ok($$select public.set_company_billing_site_request('d3000000-0000-0000-0000-000000000002',true)$$,'request South without payment');
select throws_ok($$select public.reserve_razorpay_test_subscription('d2000000-0000-0000-0000-000000000001','d1000000-0000-0000-0000-000000000001','plan_Test')$$,
 '42501','permission denied for function reserve_razorpay_test_subscription','browser cannot reserve by supplying an admin ID');
reset role;
select set_config('request.jwt.claim.sub','',true);
set local role service_role;
select throws_ok($$select public.reserve_razorpay_test_subscription('d2000000-0000-0000-0000-000000000001','d1000000-0000-0000-0000-000000000002','plan_Test')$$,
 '42501','Company Super Admin required.','cross-company actor denied');
select throws_ok($$select public.reserve_razorpay_test_subscription('d2000000-0000-0000-0000-000000000001','d1000000-0000-0000-0000-000000000003','plan_Test')$$,
 '42501','Company Super Admin required.','Employee denied');
select is((public.reserve_razorpay_test_subscription('d2000000-0000-0000-0000-000000000001','d1000000-0000-0000-0000-000000000001','plan_Test')->>'created')::boolean,true,'first caller wins reservation');
select is((public.reserve_razorpay_test_subscription('d2000000-0000-0000-0000-000000000001','d1000000-0000-0000-0000-000000000001','plan_Test')->>'created')::boolean,false,'retry cannot win a second provider POST');
select is((select count(*) from public.razorpay_test_subscriptions where organization_id='d2000000-0000-0000-0000-000000000001'),1::bigint,'one reservation per company');
select is((select expected_amount_paise from public.razorpay_test_subscriptions where organization_id='d2000000-0000-0000-0000-000000000001'),599800::bigint,'two exact sites at 299900 paise each');
select is((select count(*) from public.razorpay_test_subscription_sites where organization_id='d2000000-0000-0000-0000-000000000001'),2::bigint,'site references are durable relational rows');
select throws_ok($$select public.reserve_razorpay_test_subscription('d2000000-0000-0000-0000-000000000001','d1000000-0000-0000-0000-000000000001','plan_Different')$$,
 '22023','Existing checkout requires reconciliation; its selection is immutable.','cannot change frozen plan');
select lives_ok($$select public.bind_razorpay_test_subscription((select id from public.razorpay_test_subscriptions where organization_id='d2000000-0000-0000-0000-000000000001'),'sub_Test')$$,'bind reserved provider result');
select lives_ok($$select public.bind_razorpay_test_subscription((select id from public.razorpay_test_subscriptions where organization_id='d2000000-0000-0000-0000-000000000001'),'sub_Test')$$,'same binding is idempotent');
select throws_ok($$select public.bind_razorpay_test_subscription((select id from public.razorpay_test_subscriptions where organization_id='d2000000-0000-0000-0000-000000000001'),'sub_Other')$$,
 '22023','Subscription binding is immutable.','cannot replace subscription');

select lives_ok($$select public.receive_razorpay_test_event('evt_later',repeat('a',64),'subscription.charged','sub_Test','2026-11-01')$$,'persist event ID and raw body hash');
select throws_ok($$select public.receive_razorpay_test_event('evt_later',repeat('b',64),'subscription.charged','sub_Test','2026-11-01')$$,
 '22023','Webhook event identity collision.','event ID cannot refer to a different body');
select throws_ok($$select public.finish_razorpay_test_event('evt_later',repeat('a',64),'verified',
 (select id from public.razorpay_test_subscriptions where subscription_id='sub_Test'),'pay_Later','inv_Later',299900,'2026-11-01','2026-12-01')$$,
 '22023','Captured charge does not match the durable request.','wrong amount cannot verify');
select is((select count(*) from public.razorpay_test_charges),0::bigint,'failed charge transaction inserts nothing');
select is((select result from public.razorpay_test_webhook_events where event_id='evt_later'),'received','failed transaction retains retryable receipt');
select is(public.finish_razorpay_test_event('evt_later',repeat('a',64),'verified',
 (select id from public.razorpay_test_subscriptions where subscription_id='sub_Test'),'pay_Later','inv_Later',599800,'2026-11-01','2026-12-01'),'verified','later period can be verified first');
select lives_ok($$select public.receive_razorpay_test_event('evt_earlier',repeat('b',64),'subscription.charged','sub_Test','2026-10-01')$$,'receive delayed earlier charge');
select is(public.finish_razorpay_test_event('evt_earlier',repeat('b',64),'verified',
 (select id from public.razorpay_test_subscriptions where subscription_id='sub_Test'),'pay_Earlier','inv_Earlier',599800,'2026-10-01','2026-11-01'),'verified','earlier charge preserved without undoing later evidence');
select lives_ok($$select public.receive_razorpay_test_event('evt_duplicate',repeat('c',64),'subscription.charged','sub_Test','2026-11-01')$$,'duplicate payment under another event ID');
select is(public.finish_razorpay_test_event('evt_duplicate',repeat('c',64),'verified',
 (select id from public.razorpay_test_subscriptions where subscription_id='sub_Test'),'pay_Later','inv_Later',599800,'2026-11-01','2026-12-01'),'verified','same payment is idempotent across deliveries');
select is((select count(*) from public.razorpay_test_charges),2::bigint,'duplicate delivery did not double count');
select lives_ok($$select public.receive_razorpay_test_event('evt_auth',repeat('d',64),'subscription.authenticated','sub_Test','2026-10-01')$$,'late authorization is received');
select is(public.finish_razorpay_test_event('evt_auth',repeat('d',64),'observed',
 (select id from public.razorpay_test_subscriptions where subscription_id='sub_Test')),'observed','authorization is not a charge');
select is((select count(*) from public.razorpay_test_charges),2::bigint,'late authorization cannot erase charges');
select lives_ok($$select public.receive_razorpay_test_event('evt_unlinked',repeat('e',64),'subscription.charged','sub_Previous','2026-09-28')$$,'old checkout receipt can be recorded without adoption');
select throws_ok($$select public.finish_razorpay_test_event('evt_unlinked',repeat('e',64),'verified',
 (select id from public.razorpay_test_subscriptions where subscription_id='sub_Test'),'pay_Previous','inv_Previous',599800,'2026-09-01','2026-10-01')$$,
 '22023','Event does not match the durable subscription.','old or foreign subscription cannot be credited');
select is(public.finish_razorpay_test_event('evt_unlinked',repeat('e',64),'unlinked',null),'unlinked','unlinked event retained for review only');

reset role;
select set_config('request.jwt.claim.sub','d1000000-0000-0000-0000-000000000001',true);
set local role authenticated;
select lives_ok($$select public.set_company_billing_site_request('d3000000-0000-0000-0000-000000000002',false)$$,'draft choices can change without modifying the historical snapshot');
reset role;
set local role service_role;
select throws_ok($$select public.reserve_razorpay_test_subscription('d2000000-0000-0000-0000-000000000001','d1000000-0000-0000-0000-000000000001','plan_Test')$$,
 '22023','Existing checkout requires reconciliation; its selection is immutable.','changed site selection cannot start a competing checkout');
select is((select quantity from public.razorpay_test_subscriptions where subscription_id='sub_Test'),2,'original exact sites retained');
reset role;
select is((select count(*) from public.company_billing_site_selections where organization_id='d2000000-0000-0000-0000-000000000001' and status='paid'),0::bigint,'no paid sites');
select is((select count(*) from public.company_billing_accounts where organization_id='d2000000-0000-0000-0000-000000000001'),0::bigint,'no billing account/access enforcement activated');
select is((select count(*) from public.company_billing_verified_events where organization_id='d2000000-0000-0000-0000-000000000001'),0::bigint,'test evidence never reaches real settlement ledger');
select ok(private.can_access_project('d3000000-0000-0000-0000-000000000002'),'existing unselected site remains accessible');
select * from finish();
\endif
rollback;
