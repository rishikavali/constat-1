begin;
-- Run ONLY through scripts/test-billing-sql.mjs against its verified local
-- container. No reset, provider call, hosted ID, or persisted clock hook.
create extension if not exists pgtap with schema extensions;
set search_path=public,extensions;
select no_plan();

-- Execute the real installed functions/RLS with only their clock reads replaced
-- inside this rollback-only transaction. Do not copy/reimplement access logic.
create temporary table billing_clock_value(t timestamptz not null);
insert into billing_clock_value values ('2030-02-01 00:00:00Z');
create function pg_temp.billing_clock() returns timestamptz
language sql stable security definer set search_path='' as $$
  select t from pg_temp.billing_clock_value;
$$;
create temporary table original_billing_functions as
select oid,pg_get_functiondef(oid) as definition from pg_proc where oid in (
 'private.billing_project_covered(uuid)'::regprocedure,
 'private.site_has_paid_history(uuid)'::regprocedure,
 'public.project_test_entitlement_status(uuid)'::regprocedure,
 'public.settle_razorpay_test_charge(text,jsonb,timestamptz)'::regprocedure,
 'public.replace_razorpay_test_subscription(uuid,uuid,jsonb,timestamptz)'::regprocedure
);
do $$ declare f record; begin
  for f in select * from original_billing_functions loop
    if position('now()' in f.definition)=0 and position('clock_timestamp()' in f.definition)=0 then
      raise exception 'Expected production clock read missing; review instrumentation.';
    end if;
    execute replace(replace(f.definition,'clock_timestamp()','pg_temp.billing_clock()'),'now()','pg_temp.billing_clock()');
  end loop;
end $$;

create function pg_temp.site(n integer) returns uuid language sql immutable as $$
 select ('d3000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid;
$$;
insert into auth.users(instance_id,id,aud,role,email,email_confirmed_at,raw_user_meta_data,created_at,updated_at) values
 ('00000000-0000-0000-0000-000000000000','d1000000-0000-4000-8000-000000000001','authenticated','authenticated','boundary-admin@example.test',now(),'{"full_name":"Boundary admin","username":"boundary_admin"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','d1000000-0000-4000-8000-000000000002','authenticated','authenticated','boundary-employee@example.test',now(),'{"full_name":"Boundary employee","username":"boundary_employee"}',now(),now());
insert into organizations(id,name) values ('d2000000-0000-4000-8000-000000000001','Local boundary company');
insert into organization_memberships(organization_id,profile_id,role,status) values
 ('d2000000-0000-4000-8000-000000000001','d1000000-0000-4000-8000-000000000001','super_admin','approved'),
 ('d2000000-0000-4000-8000-000000000001','d1000000-0000-4000-8000-000000000002','employee','approved');
insert into projects(id,organization_id,name,site_name,location,start_date,requires_payment)
 select pg_temp.site(n),'d2000000-0000-4000-8000-000000000001','Boundary '||n,'Local','Local',current_date,n<>5 from generate_series(1,5)n;
insert into project_memberships(organization_id,project_id,profile_id,status)
 select 'd2000000-0000-4000-8000-000000000001',pg_temp.site(n),'d1000000-0000-4000-8000-000000000002','active' from generate_series(1,5)n;
select public.reserve_razorpay_site_subscription('d2000000-0000-4000-8000-000000000001','d1000000-0000-4000-8000-000000000001','plan_Boundary',pg_temp.site(n)) from generate_series(1,4)n;
create temporary table boundary_links as select id,project_ids[1] as project_id from razorpay_test_subscriptions where organization_id='d2000000-0000-4000-8000-000000000001';
grant select on boundary_links to authenticated,service_role;
select public.bind_razorpay_test_subscription(id,'sub_Boundary'||right(project_id::text,1)) from boundary_links;
update razorpay_test_subscriptions set created_at='2030-01-01Z' where id in (select id from boundary_links);

-- Synthetic evidence is deliberately local. The real trusted settlement RPC
-- still enforces the complete binding, captured payment, invoice and period.
create function pg_temp.evidence(payment text, link uuid, starts timestamptz, ends timestamptz) returns void language plpgsql as $$
declare l public.razorpay_test_subscriptions%rowtype;
begin
 select * into l from public.razorpay_test_subscriptions where id=link;
 perform public.receive_razorpay_test_event('event_'||payment,repeat('b',64),'subscription.charged',l.subscription_id,pg_temp.billing_clock());
 perform public.finish_razorpay_test_event('event_'||payment,repeat('b',64),'verified',l.id,payment,replace(payment,'pay_','inv_'),299900,starts,ends);
end $$;
create function pg_temp.facts(payment text, state text default 'active') returns jsonb language sql as $$
 select jsonb_build_object(
  'binding',jsonb_build_object('subscription',l.subscription_id,'plan',l.plan_id,'quantity',1,'company',l.organization_id,'actor',l.created_by,'link',l.id,'sites_digest',encode(sha256(convert_to(array_to_string(l.project_ids,','),'UTF8')),'hex')),
  'plan',jsonb_build_object('period','monthly','interval',1,'amount',299900,'currency','INR'),
  'invoice',jsonb_build_object('id',c.invoice_id,'subscription',l.subscription_id,'payment',c.payment_id,'status','paid','amount',299900,'paid',299900,'due',0,'currency','INR','quantity',1,'unit_amount',299900,'line_type','plan','line_count',1,'start',extract(epoch from c.period_start)::bigint,'end',extract(epoch from c.period_end)::bigint),
  'payment',jsonb_build_object('id',c.payment_id,'invoice',c.invoice_id,'amount',299900,'currency','INR','status','captured','captured',true,'refunded',0),'subscription_status',state)
 from public.razorpay_test_charges c join public.razorpay_test_subscriptions l on l.id=c.link_id where c.payment_id=payment;
$$;
select pg_temp.evidence('pay_Boundary'||right(project_id::text,1),id,'2030-01-01Z','2030-02-01Z') from boundary_links;
select pg_temp.evidence('pay_BoundaryRenewal',id,'2030-02-01Z','2030-03-01Z') from boundary_links where project_id=pg_temp.site(2);
update billing_clock_value set t='2030-01-31 23:59:59.999999Z';
set local role service_role;
select is(public.settle_razorpay_test_charge('pay_Boundary'||n,pg_temp.facts('pay_Boundary'||n),pg_temp.billing_clock()),'settled','first verified period for scenario '||n) from generate_series(1,4)n;
select is(public.settle_razorpay_test_charge('pay_BoundaryRenewal',pg_temp.facts('pay_BoundaryRenewal'),pg_temp.billing_clock()),'settled','future verified renewal recorded without changing old period');
select is(public.settle_razorpay_test_charge('pay_BoundaryRenewal',pg_temp.facts('pay_BoundaryRenewal'),pg_temp.billing_clock()),'already_settled','duplicate renewal does not add time or another slot');
select ok(public.request_razorpay_test_cancellation(id,'d1000000-0000-4000-8000-000000000001'),'scheduled cancellation accepted locally') from boundary_links where project_id=pg_temp.site(3);
select public.finish_razorpay_test_cancellation(id,true) from boundary_links where project_id=pg_temp.site(3);
reset role;
select set_config('request.jwt.claim.sub','d1000000-0000-4000-8000-000000000001',true);
update public.project_memberships set tracking_metric_ids=array['issues'],tracking_view_metric_ids=array['issues']
 where organization_id='d2000000-0000-4000-8000-000000000001';
insert into site_issues(organization_id,project_id,record_date,type,title,description,severity,status)
 select 'd2000000-0000-4000-8000-000000000001',pg_temp.site(n),current_date,'other','Preserved boundary record','Synthetic local fixture','low','open' from generate_series(1,5)n;
select is((select subscription_status from razorpay_test_entitlement_periods where payment_id='pay_Boundary3'),'active','scheduled cancellation keeps the current paid subscription active');

-- Security INVOKER: these assertions exercise the real authenticated table
-- policies, not a superuser query or a calculation helper. Writes roll back too.
create function pg_temp.assert_access(n integer, allowed boolean, label text) returns setof text language plpgsql as $$
declare expected_status text; statement text;
begin
 expected_status := case when n=5 then 'legacy' when allowed then 'covered' else 'history' end;
 return next extensions.is(public.project_billing_access_status(pg_temp.site(n)),expected_status,label||': access RPC');
 return next extensions.is((select count(*) from public.site_issues where project_id=pg_temp.site(n) and title='Preserved boundary record'),1::bigint,label||': actual historical RLS read');
 statement := format('insert into public.site_issues(organization_id,project_id,record_date,type,title,description,severity,status) values(%L,%L,current_date,%L,%L,%L,%L,%L)',
 'd2000000-0000-4000-8000-000000000001',pg_temp.site(n),'other','Boundary write','Local only','low','open');
 if allowed then
   return next extensions.lives_ok(statement,label||': actual RLS insert permitted');
   delete from public.site_issues where project_id=pg_temp.site(n) and title='Boundary write';
 else
   return next extensions.throws_ok(statement,'42501','This site is read-only. Renew verified paid access to resume tracking.',label||': actual RLS insert denied');
 end if;
 if n<>5 then
   return next extensions.is((public.project_test_entitlement_status(pg_temp.site(n))->>'effective_slots')::int,case when allowed then 1 else 0 end,label||': effective slot count');
 end if;
end $$;

select set_config('request.jwt.claim.sub','d1000000-0000-4000-8000-000000000001',true);
set local role authenticated;
select pg_temp.assert_access(n,true,'admin before end scenario '||n) from generate_series(1,5)n;
reset role;
select set_config('request.jwt.claim.sub','d1000000-0000-4000-8000-000000000002',true);
set local role authenticated;
select pg_temp.assert_access(n,true,'employee before end scenario '||n) from generate_series(1,5)n;
reset role;
update billing_clock_value set t='2030-02-01 00:00:00Z';
select set_config('request.jwt.claim.sub','d1000000-0000-4000-8000-000000000001',true);
set local role authenticated;
select pg_temp.assert_access(n,n in (2,5),'admin exactly at end scenario '||n) from generate_series(1,5)n;
reset role;
select set_config('request.jwt.claim.sub','d1000000-0000-4000-8000-000000000002',true);
set local role authenticated;
select pg_temp.assert_access(n,n in (2,5),'employee exactly at end scenario '||n) from generate_series(1,5)n;
reset role;
-- Expiry above already took effect without a provider event or cron. Receiving
-- the eventual terminal status must not create another period or restore access.
set local role service_role;
select is(public.settle_razorpay_test_charge('pay_Boundary3',pg_temp.facts('pay_Boundary3','cancelled'),pg_temp.billing_clock()),'already_settled','terminal reconciliation does not grant time');
reset role;
select is((select subscription_status from razorpay_test_entitlement_periods where payment_id='pay_Boundary3'),'cancelled','fresh terminal status recorded at period end');
update billing_clock_value set t='2030-02-01 00:00:00.000001Z';
select set_config('request.jwt.claim.sub','d1000000-0000-4000-8000-000000000001',true);
set local role authenticated;
select pg_temp.assert_access(n,n in (2,5),'admin after end scenario '||n) from generate_series(1,5)n;
reset role;
select set_config('request.jwt.claim.sub','d1000000-0000-4000-8000-000000000002',true);
set local role authenticated;
select pg_temp.assert_access(n,n in (2,5),'employee after end scenario '||n) from generate_series(1,5)n;
reset role;
select set_config('request.jwt.claim.sub','',true);
select is((select cancellation_state from razorpay_test_subscription_management where link_id=(select id from boundary_links where project_id=pg_temp.site(3))),'accepted','scheduled cancellation remains recorded after expiry');
select is((select count(*) from site_issues where title='Preserved boundary record' and organization_id='d2000000-0000-4000-8000-000000000001'),5::bigint,'expiry/cancellation preserve all operational history');

-- One successor on the SAME site: no access until its own verified payment.
create function pg_temp.terminal(link uuid) returns jsonb language sql as $$
 select jsonb_build_object('subscription',subscription_id,'plan',plan_id,'link',id,'company',organization_id,'quantity',1,'status','cancelled','ended_at',extract(epoch from '2030-02-01Z'::timestamptz)::bigint,'latest_paid_end',extract(epoch from '2030-02-01Z'::timestamptz)::bigint,'invoices_checked',true)
 from public.razorpay_test_subscriptions where id=link;
$$;
select id as old_link from boundary_links where project_id=pg_temp.site(4) \gset
update billing_clock_value set t='2030-01-31 23:59:59.999999Z';
set local role service_role;
select throws_ok(format('select public.replace_razorpay_test_subscription(%L,%L,pg_temp.terminal(%L),pg_temp.billing_clock())',:'old_link','d1000000-0000-4000-8000-000000000001',:'old_link'),'22023','Fresh, fully ended subscription evidence required.','replacement denied one microsecond before end');
reset role;
update billing_clock_value set t='2030-02-01Z';
set local role service_role;
select lives_ok(format('select public.replace_razorpay_test_subscription(%L,%L,pg_temp.terminal(%L),pg_temp.billing_clock())',:'old_link','d1000000-0000-4000-8000-000000000001',:'old_link'),'replacement eligible exactly at verified end');
select lives_ok(format('select public.replace_razorpay_test_subscription(%L,%L,pg_temp.terminal(%L),pg_temp.billing_clock())',:'old_link','d1000000-0000-4000-8000-000000000001',:'old_link'),'replacement replay returns same successor');
reset role;
select id as successor from razorpay_test_subscriptions where replaces_link_id=:'old_link' \gset
select is((select count(*) from razorpay_test_subscriptions where replaces_link_id=:'old_link'),1::bigint,'exactly one successor');
select is((select project_ids from razorpay_test_subscriptions where id=:'successor'),array[pg_temp.site(4)],'successor cannot unlock a different site');
select set_config('request.jwt.claim.sub','d1000000-0000-4000-8000-000000000001',true);
set local role authenticated;
select pg_temp.assert_access(4,false,'successor reservation alone');
reset role;
select set_config('request.jwt.claim.sub','',true);
select public.bind_razorpay_test_subscription(:'successor','sub_BoundarySuccessor');
select pg_temp.evidence('pay_BoundarySuccessor',:'successor','2030-02-01Z','2030-03-01Z');
set local role service_role;
select is(public.settle_razorpay_test_charge('pay_BoundarySuccessor',pg_temp.facts('pay_BoundarySuccessor'),pg_temp.billing_clock()),'settled','successor own captured payment and paid invoice settle');
select is(public.settle_razorpay_test_charge('pay_BoundarySuccessor',pg_temp.facts('pay_BoundarySuccessor'),pg_temp.billing_clock()),'already_settled','successor replay does not double access');
reset role;
select set_config('request.jwt.claim.sub','d1000000-0000-4000-8000-000000000002',true);
set local role authenticated;
select pg_temp.assert_access(4,true,'assigned employee after successor settlement');
reset role;
select set_config('request.jwt.claim.sub','',true);
select pg_temp.evidence('pay_BoundaryLateOld',:'old_link','2030-02-01Z','2030-03-01Z');
set local role service_role;
select throws_ok($$select public.settle_razorpay_test_charge('pay_BoundaryLateOld',pg_temp.facts('pay_BoundaryLateOld'),pg_temp.billing_clock())$$,'22023','Replaced subscription cannot fund a new period.','late old renewal cannot compete with successor');
reset role;
select is((select count(*) from razorpay_test_entitlement_periods where link_id=:'successor'),1::bigint,'one successor entitlement after replay');
select ok(not exists(select 1 from company_billing_verified_events where provider_payment_id='pay_BoundaryLateOld'),'rejected predecessor settlement left no receipt');
select is((select count(*) from razorpay_test_entitlement_periods where link_id=:'old_link'),1::bigint,'original expired payment history preserved');

-- The renewal and successor also expire at their own exact end, without cron.
update billing_clock_value set t='2030-02-28 23:59:59.999999Z';
select set_config('request.jwt.claim.sub','d1000000-0000-4000-8000-000000000001',true);
set local role authenticated;
select pg_temp.assert_access(2,true,'renewal just before next end');
select pg_temp.assert_access(4,true,'successor just before its end');
reset role;
update billing_clock_value set t='2030-03-01Z';
set local role authenticated;
select pg_temp.assert_access(2,false,'renewal exactly at next end');
select pg_temp.assert_access(4,false,'successor exactly at its end');
reset role;
update billing_clock_value set t='2030-03-01 00:00:00.000001Z';
set local role authenticated;
select pg_temp.assert_access(2,false,'renewal after next end');
select pg_temp.assert_access(4,false,'successor after its end');
select pg_temp.assert_access(5,true,'free site still accessible after every paid period');
reset role;

-- Explicit restoration check as well as transaction rollback. Never deploy the
-- local clock instrumentation or leave it installed after this test.
do $$ declare f record; begin
 for f in select * from original_billing_functions loop execute f.definition; end loop;
end $$;
select ok((select bool_and(pg_get_functiondef(oid)=definition) from original_billing_functions),'all installed function definitions restored exactly');
select * from finish();
rollback;
