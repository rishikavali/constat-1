begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select no_plan();

-- Synthetic local accounts only, never the hosted company or payment IDs.
insert into auth.users(instance_id,id,aud,role,email,email_confirmed_at,raw_user_meta_data,created_at,updated_at) values
 ('00000000-0000-0000-0000-000000000000','e1000000-0000-0000-0000-000000000001','authenticated','authenticated','ent-a@example.test',now(),'{"full_name":"Ent A","username":"ent_a"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','e1000000-0000-0000-0000-000000000002','authenticated','authenticated','ent-b@example.test',now(),'{"full_name":"Ent B","username":"ent_b"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','e1000000-0000-0000-0000-000000000003','authenticated','authenticated','ent-employee@example.test',now(),'{"full_name":"Ent Employee","username":"ent_employee"}',now(),now());
insert into public.organizations(id,name) values
 ('e2000000-0000-0000-0000-000000000001','Test company A'),('e2000000-0000-0000-0000-000000000002','Test company B');
insert into public.organization_memberships(organization_id,profile_id,role,status,approved_at) values
 ('e2000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000000001','super_admin','approved',now()),
 ('e2000000-0000-0000-0000-000000000002','e1000000-0000-0000-0000-000000000002','super_admin','approved',now()),
 ('e2000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000000003','employee','approved',now());
insert into public.projects(id,organization_id,name,site_name,location,start_date) values
 ('e3000000-0000-0000-0000-000000000001','e2000000-0000-0000-0000-000000000001','Test North','North','Local',current_date),
 ('e3000000-0000-0000-0000-000000000002','e2000000-0000-0000-0000-000000000001','Test South','South','Local',current_date),
 ('e3000000-0000-0000-0000-000000000003','e2000000-0000-0000-0000-000000000002','Test Foreign','Other','Local',current_date);
insert into public.project_memberships(organization_id,project_id,profile_id,status) values
 ('e2000000-0000-0000-0000-000000000001','e3000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000000003','active');
insert into public.work_activities(organization_id,project_id,name) values
 ('e2000000-0000-0000-0000-000000000001','e3000000-0000-0000-0000-000000000001','Preserved North work'),
 ('e2000000-0000-0000-0000-000000000001','e3000000-0000-0000-0000-000000000002','Preserved South work');
insert into public.company_billing_site_selections(organization_id,project_id) values
 ('e2000000-0000-0000-0000-000000000001','e3000000-0000-0000-0000-000000000001'),
 ('e2000000-0000-0000-0000-000000000002','e3000000-0000-0000-0000-000000000003');
select public.reserve_razorpay_test_subscription('e2000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000000001','plan_Entitlement');
select public.reserve_razorpay_test_subscription('e2000000-0000-0000-0000-000000000002','e1000000-0000-0000-0000-000000000002','plan_Entitlement');
select public.bind_razorpay_test_subscription((select id from public.razorpay_test_subscriptions where organization_id='e2000000-0000-0000-0000-000000000001'),'sub_Entitlement');
select public.bind_razorpay_test_subscription((select id from public.razorpay_test_subscriptions where organization_id='e2000000-0000-0000-0000-000000000002'),'sub_Foreign');
update public.razorpay_test_subscriptions set created_at=now()-interval '90 days' where subscription_id='sub_Foreign';

create function pg_temp.evidence(payment text, subscription text, start_at timestamptz, end_at timestamptz, kind text default 'subscription.charged') returns void language plpgsql as $$
declare l public.razorpay_test_subscriptions%rowtype;
begin
  select * into l from public.razorpay_test_subscriptions where subscription_id=subscription;
  perform public.receive_razorpay_test_event('event_'||payment,repeat('a',64),kind,subscription,now());
  perform public.finish_razorpay_test_event('event_'||payment,repeat('a',64),'verified',l.id,payment,replace(payment,'pay_','inv_'),
    299900,date_trunc('second',start_at),date_trunc('second',end_at));
end;
$$;
create function pg_temp.facts(payment text) returns jsonb language sql as $$
 select jsonb_build_object(
  'binding',jsonb_build_object('subscription',l.subscription_id,'plan',l.plan_id,'quantity',l.quantity,'company',l.organization_id,
    'actor',l.created_by,'link',l.id,'sites_digest',encode(sha256(convert_to(array_to_string(l.project_ids,','),'UTF8')),'hex')),
  'plan',jsonb_build_object('period','monthly','interval',1,'amount',299900,'currency','INR'),
  'invoice',jsonb_build_object('id',c.invoice_id,'subscription',l.subscription_id,'payment',c.payment_id,'status','paid',
    'amount',c.amount_paise,'paid',c.amount_paise,'due',0,'currency','INR','quantity',l.quantity,'unit_amount',299900,
    'line_type','plan','line_count',1,'start',extract(epoch from c.period_start)::bigint,'end',extract(epoch from c.period_end)::bigint),
  'payment',jsonb_build_object('id',c.payment_id,'invoice',c.invoice_id,'amount',c.amount_paise,'currency','INR','status','captured','captured',true,'refunded',0),
  'subscription_status','active')
 from public.razorpay_test_charges c join public.razorpay_test_subscriptions l on l.id=c.link_id where c.payment_id=payment;
$$;
select pg_temp.evidence('pay_Initial','sub_Entitlement',now()-interval '1 minute',now()+interval '28 days'-interval '1 minute');
select pg_temp.evidence('pay_Renewal','sub_Entitlement',now()+interval '28 days'-interval '1 minute',now()+interval '56 days'-interval '1 minute');
select pg_temp.evidence('pay_Authorization','sub_Entitlement',now(),now()+interval '28 days','subscription.authenticated');
select pg_temp.evidence('pay_Long','sub_Entitlement',now(),now()+interval '90 days');
select pg_temp.evidence('pay_Overlap','sub_Entitlement',now()+interval '1 day',now()+interval '29 days');
select pg_temp.evidence('pay_Expired','sub_Foreign',now()-interval '30 days',now()-interval '2 days');
select pg_temp.evidence('pay_Future','sub_Foreign',now()+interval '1 day',now()+interval '29 days');

select ok((select relrowsecurity from pg_class where oid='public.razorpay_test_entitlement_periods'::regclass),'entitlement ledger has RLS');
select ok(not has_table_privilege(r,'public.razorpay_test_entitlement_periods','INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'),r||' cannot bypass settlement') from unnest(array['anon','authenticated','service_role']) r;
select ok(not has_function_privilege(r,'public.settle_razorpay_test_charge(text,jsonb,timestamptz)','EXECUTE'),r||' cannot settle') from unnest(array['anon','authenticated']) r;
select ok(has_function_privilege('service_role','public.settle_razorpay_test_charge(text,jsonb,timestamptz)','EXECUTE'),'service role can settle');
select is((select proconfig from pg_proc where oid='public.settle_razorpay_test_charge(text,jsonb,timestamptz)'::regprocedure),array['search_path=""'],'fixed empty search path');
select ok(not has_function_privilege('anon','public.project_test_entitlement_status(uuid)','EXECUTE'),'anonymous status read denied');
select set_config('request.jwt.claim.sub','e1000000-0000-0000-0000-000000000001',true);
set local role authenticated;
select throws_ok($$select public.settle_razorpay_test_charge('pay_Initial','{}',now())$$,'42501','permission denied for function settle_razorpay_test_charge','browser cannot fabricate a settlement');
reset role;
select set_config('request.jwt.claim.sub','',true);
set local role service_role;
select throws_ok($$select public.settle_razorpay_test_charge('pay_EarlierLocalhost','{}',now())$$,'22023','Verified charge evidence required.','earlier checkout with no durable charge rejected');
select throws_ok($$select public.settle_razorpay_test_charge('pay_Authorization',pg_temp.facts('pay_Authorization'),now())$$,'22023','Verified charge binding mismatch.','authorization event is not signed charge evidence');
select throws_ok($$select public.settle_razorpay_test_charge('pay_Initial',pg_temp.facts('pay_Initial'),now()-interval '3 minutes')$$,'22023','Fresh provider verification required.','stale provider read rejected');
select throws_ok($$select public.settle_razorpay_test_charge('pay_Initial',null,now())$$,'22023','Provider facts do not match durable charge evidence.','null facts cannot bypass comparisons');
select throws_ok(format('select public.settle_razorpay_test_charge(%L,jsonb_set(pg_temp.facts(%L),%L,%L::jsonb),now())',
 'pay_Initial','pay_Initial',path,value),'22023','Provider facts do not match durable charge evidence.',label)
 from (values ('{binding,company}','"e2000000-0000-0000-0000-000000000002"','company mismatch'),
 ('{binding,sites_digest}','"other"','site snapshot mismatch'),('{binding,plan}','"plan_Other"','plan mismatch'),
 ('{binding,quantity}','2','quantity mismatch'),('{invoice,status}','"issued"','unpaid invoice'),
 ('{invoice,end}','9999999999','invented billing period'),('{payment,amount}','100','underpayment'),
 ('{payment,captured}','false','authorization without capture')) t(path,value,label);
select throws_ok($$select public.settle_razorpay_test_charge('pay_Long',pg_temp.facts('pay_Long'),now())$$,'22023','Unsupported invoice billing period; reconciliation required.','no indefinite or fabricated long entitlement');
reset role;
select is((select count(*) from public.razorpay_test_entitlement_periods where organization_id::text like 'e2000000-%'),0::bigint,'all failed settlements rolled back ledger');
select is((select count(*) from public.company_billing_verified_events where organization_id::text like 'e2000000-%'),0::bigint,'all failed settlements rolled back receipt');
-- Fail after the period insert to prove the entire settlement rolls back.
create function pg_temp.reject_receipt() returns trigger language plpgsql as $$ begin raise exception 'Injected receipt failure.' using errcode='22023'; end; $$;
create trigger test_receipt_failure before insert on public.company_billing_verified_events for each row execute function pg_temp.reject_receipt();
set local role service_role;
select throws_ok($$select public.settle_razorpay_test_charge('pay_Initial',pg_temp.facts('pay_Initial'),now())$$,'22023','Injected receipt failure.','late transaction failure');
reset role;
select is((select count(*) from public.razorpay_test_entitlement_periods where organization_id::text like 'e2000000-%'),0::bigint,'late failure rolled back inserted period');
drop trigger test_receipt_failure on public.company_billing_verified_events;
set local role service_role;
-- Later cycle first, then initial cycle: no additive duration, no future access.
select is(public.settle_razorpay_test_charge('pay_Renewal',pg_temp.facts('pay_Renewal'),now()),'settled','future renewal received first');
select is(public.settle_razorpay_test_charge('pay_Initial',pg_temp.facts('pay_Initial'),now()),'settled','late initial paid invoice retained');
select is(public.settle_razorpay_test_charge('pay_Initial',pg_temp.facts('pay_Initial'),now()),'already_settled','duplicate payment is idempotent');
select throws_ok($$select public.settle_razorpay_test_charge('pay_Overlap',pg_temp.facts('pay_Overlap'),now())$$,'22023','Overlapping invoice periods require reconciliation.','different overlapping payment cannot extend entitlement');
reset role;
set constraints all immediate;
set constraints all deferred;
select is((select count(*) from public.company_billing_verified_events where organization_id::text like 'e2000000-%'),2::bigint,'one settlement per distinct payment');
select is((select count(distinct link_id) from public.razorpay_test_entitlement_periods where organization_id::text like 'e2000000-%'),1::bigint,'one independent site entitlement');
select is((select count(*) from public.company_billing_site_selections where status='paid' and organization_id::text like 'e2000000-%'),1::bigint,'only North marked paid');
select is((select count(*) from public.company_billing_accounts where organization_id::text like 'e2000000-%'),0::bigint,'no aggregate account or paywall cutover');
select is((select max(period_end) from public.razorpay_test_entitlement_periods where organization_id::text like 'e2000000-%'),(select period_end from public.razorpay_test_charges where payment_id='pay_Renewal'),'late initial did not overwrite later renewal');
select ok(not has_function_privilege('service_role','public.apply_trusted_company_billing_event(uuid,text,text,text,uuid[],bigint,text,timestamptz,timestamptz,bigint)','EXECUTE'),'old company cutover RPC disabled');
select set_config('request.jwt.claim.sub','e1000000-0000-0000-0000-000000000001',true);
set local role authenticated;
select is(public.project_test_entitlement_status('e3000000-0000-0000-0000-000000000001')->>'status','paid','North has a current paid entitlement');
select is((public.project_test_entitlement_status('e3000000-0000-0000-0000-000000000001')->>'effective_slots')::int,1,'North has one effective slot');
select is(public.project_test_entitlement_status('e3000000-0000-0000-0000-000000000002')->>'status','none','South not silently entitled');
select is(public.project_billing_access_status('e3000000-0000-0000-0000-000000000002'),'legacy','South legacy access remains');
select is((select count(*) from public.work_activities where name like 'Preserved % work'),2::bigint,'actual operational RLS keeps free North and South records readable');
select throws_ok($$select public.project_test_entitlement_status('e3000000-0000-0000-0000-000000000003')$$,'42501','Project access is not available.','other company entitlement cannot be inspected');
reset role;
select set_config('request.jwt.claim.sub','',true);
set local role service_role;
select is(public.settle_razorpay_test_charge('pay_Initial',jsonb_set(pg_temp.facts('pay_Initial'),'{subscription_status}','"pending"'),clock_timestamp()),'already_settled','pending does not erase paid invoice');
select is(public.settle_razorpay_test_charge('pay_Initial',jsonb_set(pg_temp.facts('pay_Initial'),'{subscription_status}','"halted"'),clock_timestamp()),'already_settled','halted grants no extra time');
select is(public.settle_razorpay_test_charge('pay_Initial',jsonb_set(pg_temp.facts('pay_Initial'),'{subscription_status}','"cancelled"'),clock_timestamp()),'already_settled','cancellation retains already paid coverage');
select is(public.settle_razorpay_test_charge('pay_Initial',pg_temp.facts('pay_Initial'),now()),'already_settled','older active read finishes after cancellation');
reset role;
select is((select subscription_status from public.razorpay_test_entitlement_periods where payment_id='pay_Initial'),'cancelled','older active response cannot undo fresh cancellation');
select set_config('request.jwt.claim.sub','e1000000-0000-0000-0000-000000000001',true);
select is(public.project_test_entitlement_status('e3000000-0000-0000-0000-000000000001')->>'status','paid','cancelled subscription retains current invoice period');
select set_config('request.jwt.claim.sub','',true);
set local role service_role;
select is(public.settle_razorpay_test_charge('pay_Initial',jsonb_set(pg_temp.facts('pay_Initial'),'{payment,refunded}','1'),clock_timestamp()),'already_settled','partial Test Mode refund preserves this invoice');
select is(public.settle_razorpay_test_charge('pay_Initial',pg_temp.facts('pay_Initial'),now()),'already_settled','late unrefunded GET preserves partial refund evidence and access');
select is(public.settle_razorpay_test_charge('pay_Initial',jsonb_set(jsonb_set(pg_temp.facts('pay_Initial'),'{payment,refunded}','299900'),'{payment,status}','"refunded"'),clock_timestamp()),'refund_review','full refund suspends too');
reset role;
select set_config('request.jwt.claim.sub','e1000000-0000-0000-0000-000000000001',true);
set local role authenticated;
select is(public.project_test_entitlement_status('e3000000-0000-0000-0000-000000000001')->>'status','refund_review','current refunded invoice is suspended despite a future paid renewal');
select is((public.project_test_entitlement_status('e3000000-0000-0000-0000-000000000001')->>'effective_slots')::int,0,'refunded invoice grants zero effective slots');
select is((select count(*) from public.work_activities where name like 'Preserved % work'),2::bigint,'refund never removes existing free access');
reset role;
select set_config('request.jwt.claim.sub','e1000000-0000-0000-0000-000000000003',true);
set local role authenticated;
select is((select count(*) from public.projects where id in ('e3000000-0000-0000-0000-000000000001','e3000000-0000-0000-0000-000000000002')),1::bigint,'Employee still sees the assigned North site only');
select throws_ok($$select public.project_test_entitlement_status('e3000000-0000-0000-0000-000000000002')$$,'42501','Project access is not available.','Employee does not gain South through billing');
reset role;
select set_config('request.jwt.claim.sub','',true);
set local role service_role;
select is(public.settle_razorpay_test_charge('pay_Expired',pg_temp.facts('pay_Expired'),now()),'settled','historical paid invoice is finite, not extended from today');
select is(public.settle_razorpay_test_charge('pay_Future',pg_temp.facts('pay_Future'),now()),'settled','future interval may be recorded, not granted early');
reset role;
select set_config('request.jwt.claim.sub','e1000000-0000-0000-0000-000000000002',true);
select is(public.project_test_entitlement_status('e3000000-0000-0000-0000-000000000003')->>'status','expired','gap between expired and future invoices remains expired');
select is((public.project_test_entitlement_status('e3000000-0000-0000-0000-000000000003')->>'effective_slots')::int,0,'future renewal cannot bridge unpaid gap');
select is(public.project_billing_access_status('e3000000-0000-0000-0000-000000000003'),'legacy','expiry preserves free access');
select ok(exists(select 1 from public.audit_events where table_name='razorpay_test_entitlement_periods' and organization_id='e2000000-0000-0000-0000-000000000001'),'entitlement changes are audited');

-- A new current paid renewal is valid even when the predecessor was refunded.
-- A verified partial Test Mode refund also preserves the original paid period.
insert into public.organizations(id,name) values('e2000000-0000-0000-0000-000000000003','Test renewal company');
insert into public.organization_memberships(organization_id,profile_id,role,status,approved_at) values
 ('e2000000-0000-0000-0000-000000000003','e1000000-0000-0000-0000-000000000001','super_admin','approved',now());
insert into public.projects(id,organization_id,name,site_name,location,start_date) values
 ('e3000000-0000-0000-0000-000000000004','e2000000-0000-0000-0000-000000000003','Current renewal','Current','Local',current_date);
insert into public.company_billing_site_selections(organization_id,project_id) values
 ('e2000000-0000-0000-0000-000000000003','e3000000-0000-0000-0000-000000000004');
select public.reserve_razorpay_test_subscription('e2000000-0000-0000-0000-000000000003','e1000000-0000-0000-0000-000000000001','plan_Entitlement');
select public.bind_razorpay_test_subscription((select id from public.razorpay_test_subscriptions where organization_id='e2000000-0000-0000-0000-000000000003'),'sub_Current');
update public.razorpay_test_subscriptions set created_at=now()-interval '40 days' where subscription_id='sub_Current';
select pg_temp.evidence('pay_PriorRefund','sub_Current',now()-interval '29 days',now()-interval '1 day');
select pg_temp.evidence('pay_CurrentRenewal','sub_Current',now()-interval '1 day',now()+interval '27 days');
select set_config('request.jwt.claim.sub','',true);
set local role service_role;
select is(public.settle_razorpay_test_charge('pay_PriorRefund',jsonb_set(pg_temp.facts('pay_PriorRefund'),'{payment,refunded}','100'),now()),'settled','verified partial refund before settlement retains its original period');
reset role;
select is((select count(*) from public.company_billing_accounts where organization_id='e2000000-0000-0000-0000-000000000003'),0::bigint,'no slots allocated for already-refunded evidence');
select is((select count(*) from public.company_billing_verified_events where provider_payment_id='pay_PriorRefund'),1::bigint,'partial Test Mode refund retains the verified payment receipt');
set local role service_role;
select is(public.settle_razorpay_test_charge('pay_CurrentRenewal',pg_temp.facts('pay_CurrentRenewal'),now()),'settled','later independently captured renewal grants only its own period');
reset role;
select set_config('request.jwt.claim.sub','e1000000-0000-0000-0000-000000000001',true);
select is(public.project_test_entitlement_status('e3000000-0000-0000-0000-000000000004')->>'status','paid','old refund does not suspend the new unrefunded renewal');
select is((public.project_test_entitlement_status('e3000000-0000-0000-0000-000000000004')->>'period_end')::timestamptz,
 (select period_end from public.razorpay_test_charges where payment_id='pay_CurrentRenewal'),'renewal uses exactly the verified invoice end');
-- Actual Add Site path: idempotent pending creation, no operational access even
-- for its owner, and a subscription/evidence bound only to this new site.
select set_config('request.jwt.claim.sub','e1000000-0000-0000-0000-000000000001',true);
set local role authenticated;
select lives_ok($$select public.create_pending_paid_site('e3000000-0000-0000-0000-000000000005','e2000000-0000-0000-0000-000000000001','Added site','Added','Local',current_date,'')$$,'Admin creates pending site');
select lives_ok($$select public.create_pending_paid_site('e3000000-0000-0000-0000-000000000005','e2000000-0000-0000-0000-000000000001','Added site','Added','Local',current_date,'')$$,'duplicate create request reuses site');
select is((select count(*) from public.projects where id='e3000000-0000-0000-0000-000000000005'),1::bigint,'one pending site');
select is(public.project_billing_access_status('e3000000-0000-0000-0000-000000000005'),'uncovered','new site locked');
select throws_ok($$insert into public.work_activities(organization_id,project_id,name) values('e2000000-0000-0000-0000-000000000001','e3000000-0000-0000-0000-000000000005','Unpaid work')$$,'42501',null,'owner cannot create work before payment');
select throws_ok($$insert into public.projects(organization_id,name,site_name,location,start_date,requires_payment) values('e2000000-0000-0000-0000-000000000001','Bypass','Bypass','Local',current_date,false)$$,'42501',null,'direct free-site bypass denied');
select throws_ok($$select public.create_pending_paid_site('e3000000-0000-0000-0000-000000000005','e2000000-0000-0000-0000-000000000002','Added site','Added','Local',current_date,'')$$,'42501',null,'cross-company create denied');
reset role;
select set_config('request.jwt.claim.sub','e1000000-0000-0000-0000-000000000003',true);
set local role authenticated;
select throws_ok($$select public.create_pending_paid_site(gen_random_uuid(),'e2000000-0000-0000-0000-000000000001','Employee bypass','Employee','Local',current_date,'')$$,'42501',null,'Employee cannot create paid sites');
reset role;
select set_config('request.jwt.claim.sub','',true);
set local role service_role;
select is((public.reserve_razorpay_site_subscription('e2000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000000001','plan_Entitlement','e3000000-0000-0000-0000-000000000005')->>'created')::boolean,true,'one-site subscription reserved');
select is((public.reserve_razorpay_site_subscription('e2000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000000001','plan_Entitlement','e3000000-0000-0000-0000-000000000005')->>'created')::boolean,false,'retry cannot create competing subscription');
select is((public.reserve_razorpay_site_subscription('e2000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000000001','plan_Entitlement','e3000000-0000-0000-0000-000000000001')->'link'->>'subscription_id'),'sub_Entitlement','North keeps original subscription');
select throws_ok($$select public.reserve_razorpay_site_subscription('e2000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000000001','plan_Entitlement','e3000000-0000-0000-0000-000000000003')$$,'42501',null,'cannot bind another company site');
select throws_ok($$select public.reserve_razorpay_site_subscription('e2000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000000001','plan_Entitlement','e3000000-0000-0000-0000-000000000002')$$,'22023',null,'South is free and cannot be charged by Add Site');
select public.bind_razorpay_test_subscription((select id from public.razorpay_test_subscriptions where project_ids=array['e3000000-0000-0000-0000-000000000005'::uuid]),'sub_AddedSite');
reset role;
select set_config('request.jwt.claim.sub','e1000000-0000-0000-0000-000000000001',true);
select is(public.project_billing_access_status('e3000000-0000-0000-0000-000000000005'),'uncovered','reservation and checkout success do not unlock');
select pg_temp.evidence('pay_AddedSite','sub_AddedSite',now()-interval '1 minute',now()+interval '30 days'-interval '1 minute');
select set_config('request.jwt.claim.sub','',true);
set local role service_role;
select is(public.settle_razorpay_test_charge('pay_AddedSite',pg_temp.facts('pay_AddedSite'),now()),'settled','captured first invoice unlocks exact site');
select is(public.settle_razorpay_test_charge('pay_AddedSite',pg_temp.facts('pay_AddedSite'),now()),'already_settled','first payment activates once');
reset role;
select set_config('request.jwt.claim.sub','e1000000-0000-0000-0000-000000000001',true);
set local role authenticated;
select is(public.project_billing_access_status('e3000000-0000-0000-0000-000000000005'),'covered','new site independently covered');
select lives_ok($$insert into public.work_activities(organization_id,project_id,name) values('e2000000-0000-0000-0000-000000000001','e3000000-0000-0000-0000-000000000005','Verified paid work')$$,'paid operational RLS permits work');
select throws_ok($$update public.projects set requires_payment=false where id='e3000000-0000-0000-0000-000000000005'$$,'42501',null,'browser cannot downgrade to free after payment');
select is(public.project_billing_access_status('e3000000-0000-0000-0000-000000000002'),'legacy','South unchanged');
reset role;
select set_config('request.jwt.claim.sub','',true);
set local role service_role;
select is(public.settle_razorpay_test_charge('pay_AddedSite',jsonb_set(pg_temp.facts('pay_AddedSite'),'{payment,refunded}','1'),clock_timestamp()),'already_settled','partial Test Mode refund preserves added site');
reset role;
select set_config('request.jwt.claim.sub','e1000000-0000-0000-0000-000000000001',true);
set local role authenticated;
select is(public.project_billing_access_status('e3000000-0000-0000-0000-000000000005'),'covered','partially refunded Test Mode site keeps operational access');
select is((select count(*) from public.work_activities where project_id='e3000000-0000-0000-0000-000000000005'),1::bigint,'RLS keeps partially refunded Test Mode site work accessible');
reset role;
select is((select count(*) from public.work_activities where project_id='e3000000-0000-0000-0000-000000000005'),1::bigint,'work is preserved, never deleted');
-- Migration 12: missed-webhook recovery is NOT a forged signed receipt.
select set_config('request.jwt.claim.sub','',true);
create temporary table recovery_fixture as
select l.id link_id, jsonb_set(jsonb_set(jsonb_set(jsonb_set(jsonb_set(jsonb_set(
  pg_temp.facts('pay_AddedSite'),'{payment,id}','"pay_Recovered"'),'{payment,invoice}','"inv_Recovered"'),
  '{invoice,id}','"inv_Recovered"'),'{invoice,payment}','"pay_Recovered"'),
  '{invoice,start}',to_jsonb(extract(epoch from (select period_end from public.razorpay_test_charges where payment_id='pay_AddedSite'))::bigint)),
  '{invoice,end}',to_jsonb(extract(epoch from (select period_end+interval '28 days' from public.razorpay_test_charges where payment_id='pay_AddedSite'))::bigint)) facts
from public.razorpay_test_subscriptions l where subscription_id='sub_AddedSite';
grant select on recovery_fixture to service_role;
select ok((select bool_and(relrowsecurity) from pg_class where oid in ('public.razorpay_test_api_recoveries'::regclass,'public.razorpay_test_subscription_management'::regclass)),'recovery/management tables have RLS');
select ok(not has_table_privilege(r,t,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'),r||' has no recovery/management table access')
 from unnest(array['anon','authenticated']) r cross join unnest(array['public.razorpay_test_api_recoveries','public.razorpay_test_subscription_management']) t;
select ok(not has_function_privilege(r,f,'EXECUTE'),r||' cannot execute '||f) from unnest(array['anon','authenticated']) r cross join unnest(array[
 'public.recover_razorpay_test_charge(uuid,jsonb,timestamptz)', 'public.request_razorpay_test_cancellation(uuid,uuid)',
 'public.finish_razorpay_test_cancellation(uuid,boolean)', 'public.claim_razorpay_test_reconciliation(uuid)',
 'public.finish_razorpay_test_reconciliation(uuid,uuid,integer,boolean)', 'public.due_razorpay_test_reconciliations()']) f;
set local role service_role;
select throws_ok($$select public.recover_razorpay_test_charge(link_id,jsonb_set(facts,'{payment,captured}','false'),now()) from recovery_fixture$$,
 '22023','Provider facts do not match durable charge evidence.','API authorization alone rejected');
select throws_ok($$select public.recover_razorpay_test_charge(link_id,jsonb_set(facts,'{binding,company}','"e2000000-0000-0000-0000-000000000002"'),now()) from recovery_fixture$$,
 '22023','Provider facts do not match durable charge evidence.','API foreign company rejected');
reset role;
select is((select count(*) from public.razorpay_test_charges where payment_id='pay_Recovered'),0::bigint,'failed recovery rolled back charge');
select is((select count(*) from public.razorpay_test_api_recoveries),0::bigint,'failed recovery rolled back provenance');
set local role service_role;
select is((select public.recover_razorpay_test_charge(link_id,facts,now()) from recovery_fixture),'settled','missed renewal recovered atomically');
select is((select public.recover_razorpay_test_charge(link_id,facts,now()) from recovery_fixture),'already_settled','API recovery replay is idempotent');
reset role;
select is((select count(*) from public.razorpay_test_api_recoveries),1::bigint,'one API receipt');
select ok((select first_event_id is null from public.razorpay_test_charges where payment_id='pay_Recovered'),'no invented signed event');
select is((select count(*) from public.company_billing_verified_events where provider_payment_id='pay_Recovered'),1::bigint,'one recovered settlement receipt');
select is((select count(*) from public.razorpay_test_webhook_events where event_id like '%Recovered%'),0::bigint,'API recovery never manufactures webhook history');
select is((select period_end from public.razorpay_test_entitlement_periods where payment_id='pay_AddedSite'),
    (select period_start from public.razorpay_test_entitlement_periods where payment_id='pay_Recovered'),
    'future recovered renewal starts at the end of the current paid period');
select set_config('request.jwt.claim.sub','e1000000-0000-0000-0000-000000000001',true);
set local role authenticated;
select is(public.project_billing_access_status('e3000000-0000-0000-0000-000000000002'),'legacy','recovery leaves South free');
reset role;
select set_config('request.jwt.claim.sub','',true);
set local role service_role;
select throws_ok($$select public.request_razorpay_test_cancellation(link_id,'e1000000-0000-0000-0000-000000000003') from recovery_fixture$$,'42501','Company Super Admin required.','Employee cancellation denied in SQL');
select throws_ok($$select public.request_razorpay_test_cancellation(link_id,'e1000000-0000-0000-0000-000000000002') from recovery_fixture$$,'42501','Company Super Admin required.','foreign company admin cancellation denied');
select is((select public.request_razorpay_test_cancellation(link_id,'e1000000-0000-0000-0000-000000000001') from recovery_fixture),true,'company admin claims cancellation');
select is((select public.request_razorpay_test_cancellation(link_id,'e1000000-0000-0000-0000-000000000001') from recovery_fixture),false,'cancellation replay cannot send another provider POST');
select public.finish_razorpay_test_cancellation(link_id,false) from recovery_fixture;
select is((select cancellation_state from public.razorpay_test_subscription_management where link_id=(select link_id from recovery_fixture)),'review','uncertain cancellation stays visible');
select is((select public.request_razorpay_test_cancellation(link_id,'e1000000-0000-0000-0000-000000000001') from recovery_fixture),false,'uncertain result cannot silently retry');
reset role;
create temporary table lease_fixture as select public.claim_razorpay_test_reconciliation(link_id) result from recovery_fixture;
grant select on lease_fixture to service_role;
set local role service_role;
select ok((select result->>'lease' is not null from lease_fixture),'first recovery worker claims lease');
select is((select public.claim_razorpay_test_reconciliation(link_id) from recovery_fixture),null::jsonb,'overlapping worker cannot claim');
select public.finish_razorpay_test_reconciliation(link_id,gen_random_uuid(),10,true) from recovery_fixture;
select is((select reconciliation_cursor from public.razorpay_test_subscription_management where link_id=(select link_id from recovery_fixture)),0,'wrong worker cannot advance cursor');
select public.finish_razorpay_test_reconciliation(link_id,(select (result->>'lease')::uuid from lease_fixture),10,true) from recovery_fixture;
select is((select reconciliation_cursor from public.razorpay_test_subscription_management where link_id=(select link_id from recovery_fixture)),10,'right worker advances cursor');
reset role;
select ok(exists(select 1 from public.audit_events where table_name='razorpay_test_subscription_management' and after_data->>'cancellation_actor'='e1000000-0000-0000-0000-000000000001'),'cancellation actor retained in audit');
set constraints all immediate;
select * from finish();
rollback;
