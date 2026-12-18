-- Run the whole file in one request/connection. Exceptions abort the transaction.
-- Operational test rows and function substitutions roll back. Payment/refund
-- simulations use pg_temp copies ONLY, never the real billing ledgers.
begin;
\ir fixtures/paid-workspaces.psql
\ir fixtures/paid-renewal.psql
create function pg_temp.assert(ok boolean,message text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'FAIL: %',message; end if; end $$;
create function pg_temp.denied(statement text) returns void language plpgsql as $$ begin
 begin execute statement; exception when insufficient_privilege then return; end;
 raise exception 'FAIL: unauthorized write: %',statement;
end $$;
select pg_temp.assert(private.payment_mode()='test','Test Mode required');
select set_config('qa.site',p.id::text,true),set_config('qa.org',p.organization_id::text,true),set_config('qa.owner',p.created_by::text,true)
from public.projects p where p.name='Local QA primary site';
select pg_temp.assert(current_setting('qa.site',true) is not null,'synthetic paid fixture required');
select pg_temp.add_test_renewal(current_setting('qa.site')::uuid);
select set_config('qa.payment',e.payment_id,true),set_config('qa.period_end',e.period_end::text,true),
 set_config('qa.subscription',s.subscription_id,true)
from public.razorpay_test_entitlement_periods e join public.razorpay_test_subscriptions s on s.id=e.link_id
where s.project_ids=array[current_setting('qa.site')::uuid] and e.period_start<=now();
-- Model the old recorded refund marker on the synthetic first invoice.
update public.razorpay_test_entitlement_periods set refund_amount_paise=100, refund_review_at=now()
where payment_id=current_setting('qa.payment');
create temp table qa_billing_before as select
 (select md5(string_agg(to_jsonb(e)::text,',' order by payment_id)) from public.razorpay_test_entitlement_periods e) periods,
 (select md5(string_agg(to_jsonb(c)::text,',' order by payment_id)) from public.razorpay_test_charges c) charges,
 (select md5(string_agg(to_jsonb(s)::text,',' order by id)) from public.razorpay_test_subscriptions s) subscriptions;
select pg_temp.assert(private.billing_project_covered(current_setting('qa.site')::uuid),'legacy partial Test refund preserves current access');
select pg_temp.assert(private.billing_project_covered((select id from public.projects where name='Local QA other company site')),'other paid site still covered');
select pg_temp.assert(not has_function_privilege('authenticated','private.paid_period_refund_eligible(text,text)','EXECUTE'),'new helper has no browser grant');
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.owner'),'role','authenticated')::text,true);
set local role authenticated;
do $$ declare s uuid:=current_setting('qa.site')::uuid; org uuid:=current_setting('qa.org')::uuid; state jsonb; entry uuid; worker uuid; begin
 state:=public.project_renewal_status(s);
 perform pg_temp.assert(state->>'access'='covered' and (state->>'canTrack')::boolean and state->>'accessReason' is null,'shared UI state permits actual writes');
 perform pg_temp.assert((state->>'periodEnd')::timestamptz=current_setting('qa.period_end')::timestamptz,'original expiry unchanged');
 perform pg_temp.assert((state->>'nextPeriodStart')::timestamptz=current_setting('qa.period_end')::timestamptz,'future paid coverage not advanced');
 perform pg_temp.assert(public.project_test_entitlement_status(s)->>'status'='paid','subscription card agrees');
 insert into public.technical_employees(project_id,organization_id,name,designation,employee_type)
 values(s,org,'Rollback legacy technical','QA','technical') returning id into worker;
 insert into public.technical_employees(project_id,organization_id,name,designation,employee_type)
 values(s,org,'Rollback legacy non-technical','QA','non_technical');
 insert into public.labour_attendance(project_id,organization_id,record_date,labour_count,notes)
 values(s,org,current_date,0,'Rollback legacy partial-refund QA') returning id into entry;
 update public.labour_attendance set labour_count=1 where id=entry;
 perform set_config('qa.entry',entry::text,true); perform set_config('qa.worker',worker::text,true);
 perform pg_temp.assert(exists(select 1 from public.labour_attendance where id=entry and labour_count=1),'authenticated tracking create/edit');
end $$;
reset role;

-- Copy only this fixture's billing rows and use the exact saved functions with
-- table references redirected to pg_temp. Date/refund simulations stay here.
do $$ declare t text; begin
 for t in select unnest(array['razorpay_test_subscriptions','razorpay_test_charges','razorpay_test_entitlement_periods',
 'razorpay_test_subscription_sites','razorpay_test_webhook_events','razorpay_test_api_recoveries',
 'company_billing_verified_events','company_billing_site_selections']) loop
 execute format('create temp table %I (like public.%I including all)',t,t);
 if t like 'razorpay_test_%' and t<>'razorpay_test_subscriptions' then
 execute format('insert into pg_temp.%I select * from public.%I where link_id in (select id from public.razorpay_test_subscriptions where $1=any(project_ids))',t,t) using current_setting('qa.site')::uuid;
 elsif t='razorpay_test_subscriptions' then
 execute format('insert into pg_temp.%I select * from public.%I where $1=any(project_ids)',t,t) using current_setting('qa.site')::uuid;
 else
 execute format('insert into pg_temp.%I select * from public.%I where organization_id=$1',t,t) using current_setting('qa.org')::uuid;
 end if;
 end loop;
end $$;
create temp table qa_original_functions as select pg_get_functiondef(p.oid) definition from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where (n.nspname='private' and p.proname in ('paid_period_refund_eligible','billing_project_covered','site_renewal_details','site_has_paid_history'))
 or (n.nspname='public' and p.proname in ('project_test_entitlement_status','settle_razorpay_test_charge'));
do $$ declare d text; begin for d in select definition from qa_original_functions loop
 execute replace(replace(d,'public.razorpay_test_','pg_temp.razorpay_test_'),'public.company_billing_','pg_temp.company_billing_'); end loop; end $$;
create function pg_temp.facts(refund bigint) returns jsonb language sql as $$
 select jsonb_build_object(
 'binding',jsonb_build_object('subscription',l.subscription_id,'plan',l.plan_id,'quantity',l.quantity,'company',l.organization_id,'actor',l.created_by,'link',l.id,'sites_digest',encode(sha256(convert_to(array_to_string(l.project_ids,','),'UTF8')),'hex')),
 'plan',jsonb_build_object('period','monthly','interval',1,'amount',299900,'currency','INR'),
 'invoice',jsonb_build_object('id',c.invoice_id,'subscription',l.subscription_id,'payment',c.payment_id,'status','paid','amount',c.amount_paise,'paid',c.amount_paise,'due',0,'currency','INR','quantity',l.quantity,'unit_amount',299900,'line_type','plan','line_count',1,'start',extract(epoch from c.period_start)::bigint,'end',extract(epoch from c.period_end)::bigint),
 'payment',jsonb_build_object('id',c.payment_id,'invoice',c.invoice_id,'amount',c.amount_paise,'currency','INR','captured',true,'status',case when refund=c.amount_paise then 'refunded' else 'captured' end,'refunded',refund),
 'subscription_status','cancelled')
 from pg_temp.razorpay_test_charges c join pg_temp.razorpay_test_subscriptions l on l.id=c.link_id
 where c.payment_id=current_setting('qa.payment');
$$;
select pg_temp.assert(public.settle_razorpay_test_charge(current_setting('qa.payment'),pg_temp.facts(100),now())='already_settled','partial refund replay remains eligible');
select pg_temp.assert(public.settle_razorpay_test_charge(current_setting('qa.payment'),pg_temp.facts(0),now())='already_settled','out-of-order zero refund cannot remove evidence or reintroduce block');
select pg_temp.assert((select refund_amount_paise=100 and refund_review_at is not null from pg_temp.razorpay_test_entitlement_periods where payment_id=current_setting('qa.payment')),'refund evidence retained');
select pg_temp.assert(public.settle_razorpay_test_charge(current_setting('qa.payment'),pg_temp.facts(299899),now())='already_settled','cumulative partial total stays eligible');
select pg_temp.assert(public.settle_razorpay_test_charge(current_setting('qa.payment'),pg_temp.facts(299900),now())='refund_review','cumulative full refund blocks this period');
select pg_temp.assert(public.settle_razorpay_test_charge(current_setting('qa.payment'),pg_temp.facts(100),now())='refund_review','stale partial cannot undo full refund');
select pg_temp.assert(not private.billing_project_covered(current_setting('qa.site')::uuid),'future paid period does not grant current access');
set local role authenticated;
do $$ declare s uuid:=current_setting('qa.site')::uuid;begin
 perform pg_temp.assert(private.can_access_project(s),'history remains readable');
 perform pg_temp.assert(exists(select 1 from public.labour_attendance where id=current_setting('qa.entry')::uuid),'saved tracking history visible');
 perform pg_temp.denied(format('update public.labour_attendance set labour_count=3 where id=%L',current_setting('qa.entry')));
 perform pg_temp.denied(format('insert into public.technical_employees(project_id,organization_id,name,designation) values(%L,%L,''Denied'',''QA'')',s,current_setting('qa.org')));
end $$;
reset role;
-- Pure clock boundaries on mock copies, not persisted customer dates.
delete from pg_temp.razorpay_test_entitlement_periods where period_start>now();
update pg_temp.razorpay_test_entitlement_periods set period_end=now()-interval '1 second',period_start=now()-interval '30 days',refund_amount_paise=0,refund_review_at=null;
update pg_temp.razorpay_test_charges c set period_start=e.period_start,period_end=e.period_end from pg_temp.razorpay_test_entitlement_periods e where e.payment_id=c.payment_id;
select pg_temp.assert(not private.billing_project_covered(current_setting('qa.site')::uuid),'expiry is still enforced');
select pg_temp.assert(private.site_has_paid_history(current_setting('qa.site')::uuid),'expired history retained');
do $$ declare d text; begin for d in select definition from qa_original_functions loop execute d;end loop;end $$;

-- Completion is still a separate immediate write lock; no provider calls.
insert into public.project_completions(project_id,organization_id,completed_by,renewal_stops_at,subscription_id,payment_mode)
select current_setting('qa.site')::uuid,current_setting('qa.org')::uuid,current_setting('qa.owner')::uuid,
 current_setting('qa.period_end')::timestamptz,current_setting('qa.subscription'),'test';
update public.projects set status='completed' where id=current_setting('qa.site')::uuid;
set local role authenticated;
select pg_temp.assert(public.project_billing_access_status(current_setting('qa.site')::uuid)='completed','completion remains read-only despite valid paid time');
select pg_temp.denied(format('update public.labour_attendance set labour_count=4 where id=%L',current_setting('qa.entry')));
reset role;
select pg_temp.assert((public.reopen_completed_site(current_setting('qa.site')::uuid,current_setting('qa.owner')::uuid)->>'canTrack')::boolean,'reopening restores remaining paid access without changing dates');
select set_config('request.jwt.claims',jsonb_build_object('sub',(select created_by from public.projects where name='Local QA other company site'),'role','authenticated')::text,true);
set local role authenticated;
select pg_temp.assert(not private.can_access_project(current_setting('qa.site')::uuid),'other company cannot access restored site');
select pg_temp.assert(not exists(select 1 from public.labour_attendance where id=current_setting('qa.entry')::uuid),'other company cannot read history');
reset role;
select pg_temp.assert((select md5(string_agg(to_jsonb(e)::text,',' order by payment_id)) from public.razorpay_test_entitlement_periods e)=(select periods from qa_billing_before),'synthetic source periods/refunds unchanged');
select pg_temp.assert((select md5(string_agg(to_jsonb(c)::text,',' order by payment_id)) from public.razorpay_test_charges c)=(select charges from qa_billing_before),'synthetic source charge evidence unchanged');
select pg_temp.assert((select md5(string_agg(to_jsonb(s)::text,',' order by id)) from public.razorpay_test_subscriptions s)=(select subscriptions from qa_billing_before),'synthetic source subscriptions unchanged');
select 'PASS: exact-site access/writes, partial/full/replayed refunds, original/future periods, expiry, completion, history, isolation and billing preservation (rolled back)' result;
rollback;
