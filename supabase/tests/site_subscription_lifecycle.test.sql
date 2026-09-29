begin;
create extension if not exists pgtap with schema extensions;
set search_path=public,extensions;
select no_plan();
insert into auth.users(instance_id,id,aud,role,email,email_confirmed_at,raw_user_meta_data,created_at,updated_at) values
 ('00000000-0000-0000-0000-000000000000','f1000000-0000-4000-8000-000000000001','authenticated','authenticated','lifecycle-admin@example.test',now(),'{"full_name":"Lifecycle admin","username":"lifecycle_admin"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','f1000000-0000-4000-8000-000000000002','authenticated','authenticated','lifecycle-employee@example.test',now(),'{"full_name":"Lifecycle employee","username":"lifecycle_employee"}',now(),now());
insert into organizations(id,name) values ('f2000000-0000-4000-8000-000000000001','Local lifecycle');
insert into organization_memberships(organization_id,profile_id,role,status) values
 ('f2000000-0000-4000-8000-000000000001','f1000000-0000-4000-8000-000000000001','super_admin','approved'),
 ('f2000000-0000-4000-8000-000000000001','f1000000-0000-4000-8000-000000000002','employee','approved');
insert into projects(id,organization_id,name,site_name,location,start_date,requires_payment) values
 ('f3000000-0000-4000-8000-000000000001','f2000000-0000-4000-8000-000000000001','Paid','Paid','Local',current_date,true),
 ('f3000000-0000-4000-8000-000000000002','f2000000-0000-4000-8000-000000000001','Free','Free','Local',current_date,false);
select public.reserve_razorpay_site_subscription('f2000000-0000-4000-8000-000000000001','f1000000-0000-4000-8000-000000000001','plan_Lifecycle','f3000000-0000-4000-8000-000000000001');
select id as old_link from razorpay_test_subscriptions where project_ids=array['f3000000-0000-4000-8000-000000000001'::uuid] \gset
select public.bind_razorpay_test_subscription(:'old_link','sub_LifecycleOld');
create function pg_temp.terminal(l uuid) returns jsonb language sql as $$
 select jsonb_build_object('subscription',subscription_id,'plan',plan_id,'link',id,'company',organization_id,
  'quantity',1,'status','cancelled','ended_at',extract(epoch from now()-interval '1 day')::bigint,'latest_paid_end',0,'invoices_checked',true)
 from public.razorpay_test_subscriptions where id=l;
$$;
select ok(not has_function_privilege(r,'public.replace_razorpay_test_subscription(uuid,uuid,jsonb,timestamptz)','EXECUTE'),r||' cannot replace a mandate') from unnest(array['anon','authenticated'])r;
select ok(not private.billing_project_covered('f3000000-0000-4000-8000-000000000001'),'reservation grants no access');
select ok(private.billing_project_covered('f3000000-0000-4000-8000-000000000002'),'free site preserved');
set local role service_role;
select throws_ok(format('select public.replace_razorpay_test_subscription(%L,%L,pg_temp.terminal(%L),now())',:'old_link','f1000000-0000-4000-8000-000000000002',:'old_link'),'42501','Company Super Admin and paid-only site required.','employee denied');
select throws_ok(format('select public.replace_razorpay_test_subscription(%L,%L,jsonb_set(pg_temp.terminal(%L),%L,%L),now())',:'old_link','f1000000-0000-4000-8000-000000000001',:'old_link','{status}','"pending"'),'22023','Fresh, fully ended subscription evidence required.','pending subscription cannot be replaced');
select throws_ok(format('select public.replace_razorpay_test_subscription(%L,%L,pg_temp.terminal(%L),now()-interval %L)',:'old_link','f1000000-0000-4000-8000-000000000001',:'old_link','3 minutes'),'22023','Fresh, fully ended subscription evidence required.','stale terminal evidence denied');
select throws_ok(format('select public.replace_razorpay_test_subscription(%L,%L,jsonb_set(pg_temp.terminal(%L),%L,%L),now())',:'old_link','f1000000-0000-4000-8000-000000000001',:'old_link','{company}','"f2000000-0000-4000-8000-000000000099"'),'22023','Fresh, fully ended subscription evidence required.','company manipulation denied');
select lives_ok(format('select public.replace_razorpay_test_subscription(%L,%L,pg_temp.terminal(%L),now())',:'old_link','f1000000-0000-4000-8000-000000000001',:'old_link'),'verified terminal reservation succeeds');
select lives_ok(format('select public.replace_razorpay_test_subscription(%L,%L,pg_temp.terminal(%L),now())',:'old_link','f1000000-0000-4000-8000-000000000001',:'old_link'),'duplicate replacement is idempotent');
reset role;
select is((select count(*) from razorpay_test_subscriptions where replaces_link_id=:'old_link'),1::bigint,'one successor only');
select is((select count(*) from razorpay_test_subscriptions where project_ids=array['f3000000-0000-4000-8000-000000000001'::uuid] and superseded_at is null),1::bigint,'one current checkout per site');
select ok((select subscription_id='sub_LifecycleOld' and superseded_at is not null from razorpay_test_subscriptions where id=:'old_link'),'historical provider link unchanged');
select ok(not private.billing_project_covered('f3000000-0000-4000-8000-000000000001'),'replacement reservation grants no paid access');
insert into razorpay_test_charges(payment_id,invoice_id,link_id,amount_paise,period_start,period_end) values
 ('pay_OldHistory','inv_OldHistory',:'old_link',299900,now()-interval '32 days',now()-interval '2 days');
insert into razorpay_test_entitlement_periods(payment_id,link_id,organization_id,period_start,period_end,subscription_status,checked_at)
 values('pay_OldHistory',:'old_link','f2000000-0000-4000-8000-000000000001',now()-interval '32 days',now()-interval '2 days','cancelled',now());
select is((select count(*) from razorpay_test_entitlement_periods where link_id=:'old_link'),1::bigint,'late historical period remains stored after replacement');
insert into razorpay_test_charges(payment_id,invoice_id,link_id,amount_paise,period_start,period_end) values
 ('pay_OldLateFuture','inv_OldLateFuture',:'old_link',299900,now(),now()+interval '28 days');
select throws_ok(format('insert into razorpay_test_entitlement_periods(payment_id,link_id,organization_id,period_start,period_end,subscription_status,checked_at) values(%L,%L,%L,now(),now()+interval %L,%L,now())','pay_OldLateFuture',:'old_link','f2000000-0000-4000-8000-000000000001','28 days','active'),'22023','Replaced subscription cannot fund a new period.','late old invoice cannot extend access');
insert into projects(id,organization_id,name,site_name,location,start_date,requires_payment) values
 ('f3000000-0000-4000-8000-000000000003','f2000000-0000-4000-8000-000000000001','Still paid','Still paid','Local',current_date,true);
select public.reserve_razorpay_site_subscription('f2000000-0000-4000-8000-000000000001','f1000000-0000-4000-8000-000000000001','plan_Lifecycle','f3000000-0000-4000-8000-000000000003');
select id as future_link from razorpay_test_subscriptions where project_ids=array['f3000000-0000-4000-8000-000000000003'::uuid] \gset
select public.bind_razorpay_test_subscription(:'future_link','sub_LifecycleFuture');
insert into razorpay_test_charges(payment_id,invoice_id,link_id,amount_paise,period_start,period_end) values('pay_StillPaid','inv_StillPaid',:'future_link',299900,now(),now()+interval '28 days');
insert into razorpay_test_entitlement_periods(payment_id,link_id,organization_id,period_start,period_end,subscription_status,checked_at)
 values('pay_StillPaid',:'future_link','f2000000-0000-4000-8000-000000000001',now(),now()+interval '28 days','cancelled',now());
set local role service_role;
select throws_ok(format('select public.replace_razorpay_test_subscription(%L,%L,pg_temp.terminal(%L),now())',:'future_link','f1000000-0000-4000-8000-000000000001',:'future_link'),'22023','Wait until all existing paid periods have ended.','terminal status cannot bypass an unexpired invoice');
reset role;
select ok((select superseded_at is null from razorpay_test_subscriptions where id=:'future_link'),'failed replacement rolls back the previous link');
select ok(exists(select 1 from audit_events where table_name='razorpay_test_subscriptions' and record_id=:'old_link' and action='update'),'replacement history audited');
select throws_ok($$update private.billing_deployment_mode set mode='live'$$,'23514','Use a separate empty billing deployment; payment history cannot change mode.','existing Test deployment cannot be converted to Live');
select * from finish();
rollback;
