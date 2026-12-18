begin;
create extension if not exists pgtap with schema extensions;
set search_path=public,extensions;
select no_plan();
-- Disposable-local fixture ONLY, rolled back. Existing local browser tests can
-- contain Test payments. A database owner isolates this test's mode without
-- deleting those fixtures. This is NOT a production setup procedure.
alter table private.billing_deployment_mode disable trigger lock_payment_environment;
update private.billing_deployment_mode set mode='live';
alter table private.billing_deployment_mode enable trigger lock_payment_environment;
insert into auth.users(instance_id,id,aud,role,email,email_confirmed_at,raw_user_meta_data,created_at,updated_at) values
 ('00000000-0000-0000-0000-000000000000','fa100000-0000-4000-8000-000000000001','authenticated','authenticated','live-fixture-admin@example.test',now(),'{"full_name":"Live fixture admin","username":"live_fixture_admin"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','fa100000-0000-4000-8000-000000000002','authenticated','authenticated','live-fixture-employee@example.test',now(),'{"full_name":"Live fixture employee","username":"live_fixture_employee"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','fa100000-0000-4000-8000-000000000003','authenticated','authenticated','live-fixture-other@example.test',now(),'{"full_name":"Live fixture other","username":"live_fixture_other"}',now(),now());
insert into organizations(id,name) values ('fa200000-0000-4000-8000-000000000001','Local live fixture'),('fa200000-0000-4000-8000-000000000002','Local other fixture');
insert into organization_memberships(organization_id,profile_id,role,status) values
 ('fa200000-0000-4000-8000-000000000001','fa100000-0000-4000-8000-000000000001','super_admin','approved'),
 ('fa200000-0000-4000-8000-000000000001','fa100000-0000-4000-8000-000000000002','employee','approved'),
 ('fa200000-0000-4000-8000-000000000002','fa100000-0000-4000-8000-000000000003','super_admin','approved');
insert into projects(id,organization_id,name,site_name,location,start_date,requires_payment) values
 ('fa300000-0000-4000-8000-000000000001','fa200000-0000-4000-8000-000000000001','Live paid fixture','Paid','Local',current_date,true),
 ('fa300000-0000-4000-8000-000000000002','fa200000-0000-4000-8000-000000000001','Existing free fixture','Free','Local',current_date,false);
insert into project_memberships(organization_id,project_id,profile_id,status) values
 ('fa200000-0000-4000-8000-000000000001','fa300000-0000-4000-8000-000000000001','fa100000-0000-4000-8000-000000000002','active');
select ok(relrowsecurity,relname||' RLS enabled') from pg_class where relnamespace='public'::regnamespace and relname like 'razorpay_live_%' and relkind='r';
select ok(not has_table_privilege(r,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'),r||' denied on '||c.relname)
 from pg_class c cross join unnest(array['anon','authenticated'])r where c.relnamespace='public'::regnamespace and c.relname like 'razorpay_live_%' and c.relkind='r';
select ok(has_table_privilege('service_role',oid,'SELECT') and not has_table_privilege('service_role',oid,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'),relname||' backend reads only')
 from pg_class where relnamespace='public'::regnamespace and relname like 'razorpay_live_%' and relkind='r';
select ok(not has_table_privilege('service_role','private.billing_deployment_mode','SELECT,INSERT,UPDATE,DELETE'),'service role cannot change deployment mode');
select set_config('request.jwt.claim.sub','fa100000-0000-4000-8000-000000000002',true);
set local role authenticated;
select is((select count(*) from labour_attendance where project_id='fa300000-0000-4000-8000-000000000001'),0::bigint,'employee sees no unpaid operational rows');
select throws_ok($$select public.reserve_razorpay_live_site_subscription('fa200000-0000-4000-8000-000000000001','fa100000-0000-4000-8000-000000000001','plan_LiveFixture','fa300000-0000-4000-8000-000000000001')$$,'42501','permission denied for function reserve_razorpay_live_site_subscription','browser cannot reserve trusted provider binding');
reset role;
set local role service_role;
select throws_ok($$select public.reserve_razorpay_site_subscription('fa200000-0000-4000-8000-000000000001','fa100000-0000-4000-8000-000000000001','plan_LiveFixture','fa300000-0000-4000-8000-000000000001')$$,'42501','Payment mode does not match this database.','Test reservation denied on Live database');
select throws_ok($$select public.reserve_razorpay_live_site_subscription('fa200000-0000-4000-8000-000000000001','fa100000-0000-4000-8000-000000000003','plan_LiveFixture','fa300000-0000-4000-8000-000000000001')$$,'42501','Company Super Admin and its active site required.','foreign admin cannot reserve this company site');
select public.reserve_razorpay_live_site_subscription('fa200000-0000-4000-8000-000000000001','fa100000-0000-4000-8000-000000000001','plan_LiveFixture','fa300000-0000-4000-8000-000000000001');
select id as live_link from razorpay_live_subscriptions where project_ids=array['fa300000-0000-4000-8000-000000000001'::uuid] \gset
select public.bind_razorpay_live_subscription(:'live_link','sub_LiveFixture');
reset role;
create function pg_temp.live_facts(lid uuid,payment text,start_at timestamptz,end_at timestamptz) returns jsonb language sql as $$
 select jsonb_build_object(
 'binding',jsonb_build_object('subscription',l.subscription_id,'plan',l.plan_id,'quantity',1,'company',l.organization_id,'actor',l.created_by,'link',l.id,'sites_digest',encode(sha256(convert_to(array_to_string(l.project_ids,','),'UTF8')),'hex')),
 'plan',jsonb_build_object('period','monthly','interval',1,'amount',299900,'currency','INR'),
 'invoice',jsonb_build_object('id',replace(payment,'pay_','inv_'),'subscription',l.subscription_id,'payment',payment,'status','paid','amount',299900,'paid',299900,'due',0,'currency','INR','quantity',1,'unit_amount',299900,'line_type','plan','line_count',1,'start',extract(epoch from date_trunc('second',start_at))::bigint,'end',extract(epoch from date_trunc('second',end_at))::bigint),
 'payment',jsonb_build_object('id',payment,'invoice',replace(payment,'pay_','inv_'),'amount',299900,'currency','INR','status','captured','captured',true,'refunded',0),'subscription_status','active')
 from public.razorpay_live_subscriptions l where l.id=lid;
$$;
create function pg_temp.live_initial(lid uuid) returns jsonb language sql as $$select pg_temp.live_facts(lid,'pay_LiveFixture',now()-interval '1 minute',now()+interval '28 days'-interval '1 minute')$$;
set local role service_role;
select throws_ok(format('select public.recover_razorpay_live_charge(%L,jsonb_set(pg_temp.live_initial(%L),%L,%L),now())',:'live_link',:'live_link','{payment,captured}','false'),'22023','Provider facts do not match durable charge evidence.','authorization cannot settle');
select is((select count(*) from razorpay_live_charges where link_id=:'live_link'),0::bigint,'failed recovery rolled back evidence');
select is((select count(*) from razorpay_live_api_recoveries where link_id=:'live_link'),0::bigint,'failed recovery rolled back receipt');
select is(public.recover_razorpay_live_charge(:'live_link',pg_temp.live_initial(:'live_link'),now()),'settled','captured exact invoice settles');
select is(public.recover_razorpay_live_charge(:'live_link',pg_temp.live_initial(:'live_link'),now()),'already_settled','duplicate is idempotent');
reset role;
select set_config('request.jwt.claim.sub','fa100000-0000-4000-8000-000000000001',true);
insert into labour_attendance(organization_id,project_id,record_date,labour_count)
 values('fa200000-0000-4000-8000-000000000001','fa300000-0000-4000-8000-000000000001',current_date,0);
update public.project_memberships
 set tracking_view_metric_ids=array['labour']
 where project_id='fa300000-0000-4000-8000-000000000001';
select ok(private.billing_project_covered('fa300000-0000-4000-8000-000000000001'),'real database gate grants exact paid site');
select ok(private.billing_project_covered('fa300000-0000-4000-8000-000000000002'),'free site remains accessible');
select set_config('request.jwt.claim.sub','fa100000-0000-4000-8000-000000000002',true);
set local role authenticated;
select is((select count(*) from labour_attendance where project_id='fa300000-0000-4000-8000-000000000001'),1::bigint,'assigned employee sees paid operations');
select set_config('request.jwt.claim.sub','fa100000-0000-4000-8000-000000000003',true);
select is((select count(*) from labour_attendance where project_id='fa300000-0000-4000-8000-000000000001'),0::bigint,'other company still cannot read paid operations');
reset role;
set local role service_role;
select is(public.recover_razorpay_live_charge(:'live_link',jsonb_set(pg_temp.live_initial(:'live_link'),'{subscription_status}','"halted"'),now()),'already_settled','halted status creates no extension');
select is((select count(*) from razorpay_live_entitlement_periods where link_id=:'live_link'),1::bigint,'one initial finite period');
select is(public.request_razorpay_live_cancellation(:'live_link','fa100000-0000-4000-8000-000000000001'),true,'admin cancellation claimed once');
select is(public.request_razorpay_live_cancellation(:'live_link','fa100000-0000-4000-8000-000000000001'),false,'duplicate cancellation cannot repeat provider POST');
select public.finish_razorpay_live_cancellation(:'live_link',true);
select is(public.recover_razorpay_live_charge(:'live_link',jsonb_set(pg_temp.live_initial(:'live_link'),'{subscription_status}','"cancelled"'),now()),'already_settled','cancelled subscription retains exact paid period');
reset role;
select ok(private.billing_project_covered('fa300000-0000-4000-8000-000000000001'),'period-end cancellation keeps existing paid access');
set local role service_role;
select is(public.recover_razorpay_live_charge(:'live_link',pg_temp.live_facts(:'live_link','pay_LiveRenewal',now()+interval '28 days'-interval '1 minute',now()+interval '56 days'-interval '1 minute'),now()),'settled','independently captured renewal creates its own finite interval');
select is(public.recover_razorpay_live_charge(:'live_link',pg_temp.live_facts(:'live_link','pay_LiveRenewal',now()+interval '28 days'-interval '1 minute',now()+interval '56 days'-interval '1 minute'),now()),'already_settled','renewal replay cannot extend period');
select is((select count(*) from razorpay_live_entitlement_periods where link_id=:'live_link'),2::bigint,'exactly two nonoverlapping paid intervals');
select is(public.recover_razorpay_live_charge(:'live_link',jsonb_set(pg_temp.live_initial(:'live_link'),'{payment,refunded}','1'),now()),'refund_review','partial refund suspends payment period');
select is(public.recover_razorpay_live_charge(:'live_link',pg_temp.live_initial(:'live_link'),now()),'refund_review','later stale no-refund response cannot restore access');
reset role;
select ok(not private.billing_project_covered('fa300000-0000-4000-8000-000000000001'),'database gate revokes refunded period');
select ok(not private.billing_project_covered('fa300000-0000-4000-8000-000000000001'),'future renewal does not cover the present refunded interval');
select ok(private.billing_project_covered('fa300000-0000-4000-8000-000000000002'),'refund preserves free access');
select is((select count(*) from company_billing_verified_events where provider_payment_id='live:pay_LiveFixture'),1::bigint,'one mode-qualified settlement receipt');
select is((select count(*) from razorpay_test_charges where payment_id='pay_LiveFixture'),0::bigint,'no Test ledger writes');
select ok(not has_function_privilege(r,'public.settle_razorpay_live_charge(text,jsonb,timestamptz)','EXECUTE'),r||' cannot forge live settlement') from unnest(array['anon','authenticated'])r;
select is((select proconfig from pg_proc where oid='public.settle_razorpay_live_charge(text,jsonb,timestamptz)'::regprocedure),array['search_path=""'],'Live fixed search path');
select ok(bool_and(p.prosecdef and p.proconfig=array['search_path=""'] and
 not has_function_privilege('anon',p.oid,'EXECUTE') and not has_function_privilege('authenticated',p.oid,'EXECUTE') and
 has_function_privilege('service_role',p.oid,'EXECUTE')),'every Live mutation/recovery RPC is fixed-path and backend-only')
 from pg_proc p where p.pronamespace='public'::regnamespace and p.proname like '%razorpay_live%';
select * from finish();
rollback;
