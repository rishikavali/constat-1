-- Rollback-only database tests. Provider responses are mocks, never API calls.
-- Run the entire file in one connection; an exception aborts and rolls back.
begin;
\ir fixtures/paid-workspaces.psql
\ir fixtures/paid-renewal.psql
create function pg_temp.assert(ok boolean, message text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'FAIL: %',message; end if; end $$;
select pg_temp.assert(private.payment_mode()='test','Test Mode only');
select set_config('qa.site',p.id::text,true),set_config('qa.org',p.organization_id::text,true),set_config('qa.actor',p.created_by::text,true)
from public.projects p where p.name='Local QA primary site';
select pg_temp.assert(current_setting('qa.site',true) is not null,'disposable fixture required');
select pg_temp.add_test_renewal(current_setting('qa.site')::uuid);
create temp table qa_before as select
 (select md5(string_agg(to_jsonb(e)::text,',' order by payment_id)) from public.razorpay_test_entitlement_periods e) periods,
 (select md5(string_agg(to_jsonb(s)::text,',' order by id)) from public.razorpay_test_subscriptions s) subscriptions,
 (select md5(string_agg(to_jsonb(s)::text,',' order by link_id)) from public.razorpay_test_subscription_management s) cancellations,
 (select to_jsonb(p) from public.projects p where p.name='Local QA other company site') refunded_site;
create function pg_temp.facts() returns jsonb language sql security definer set search_path='' as $$
 select jsonb_build_object('subscription',s.subscription_id,'link',s.id,'mode','test','status','active',
 'start',e.period_start,'end',e.period_end,'charge',e.period_end,'paidCount',2,'checked',now())
 from public.razorpay_test_subscriptions s join public.razorpay_test_entitlement_periods e on e.link_id=s.id
 where current_setting('qa.site')::uuid=any(s.project_ids) and s.superseded_at is null and e.period_start>now() and e.period_end>now() and e.refund_review_at is null limit 1;
$$;
select pg_temp.assert(pg_temp.facts() is not null,'second verified synthetic period required');
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.actor'),'role','authenticated')::text,true);
set local role authenticated;
do $$ begin
 begin
  perform public.begin_site_subscription_hold(current_setting('qa.site')::uuid,auth.uid(),'complete',pg_temp.facts());
  raise exception 'FAIL: browser can forge provider evidence';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role service_role;
do $$ declare h public.site_subscription_holds%rowtype; s uuid:=current_setting('qa.site')::uuid; a uuid:=current_setting('qa.actor')::uuid; begin
 begin
   perform public.begin_site_subscription_hold(s,(select created_by from public.projects where name='Local QA other company site'),'complete',pg_temp.facts());
   raise exception 'FAIL: cross-company actor';
 exception when insufficient_privilege then null; end;
 begin
   perform public.begin_site_subscription_hold(s,a,'complete',pg_temp.facts()||jsonb_build_object('start',(pg_temp.facts()->>'start')::timestamptz+interval '1 second'));
   raise exception 'FAIL: unverified provider cycle';
 exception when raise_exception then if sqlerrm not like 'A matching verified paid period%' then raise; end if; end;
 begin
   perform public.begin_site_subscription_hold(s,a,'complete',pg_temp.facts()||jsonb_build_object('checked',now()-interval '1 minute'));
   raise exception 'FAIL: stale evidence';
 exception when raise_exception then if sqlerrm not like 'Fresh provider evidence%' then raise; end if; end;
 h:=public.begin_site_subscription_hold(s,a,'complete',pg_temp.facts());
 perform set_config('qa.generation',h.generation::text,true);
 perform set_config('qa.operation',h.operation_id::text,true);
 perform pg_temp.assert(h.phase='pausing','durable pause claim');
 perform pg_temp.assert(h.period_start>now(),'provider cycle can be future when separately prepaid');
 perform pg_temp.assert((select status='completed' from public.projects where id=s),'immediately read-only before provider result');
 perform pg_temp.assert((public.begin_site_subscription_hold(s,a,'complete',pg_temp.facts())).operation_id=h.operation_id,'duplicate completion same operation');
 begin perform public.reopen_completed_site(s,a); raise exception 'FAIL: bypass pending pause'; exception when raise_exception then if sqlerrm like 'FAIL:%' then raise; end if; end;
 perform pg_temp.assert(public.dispatch_site_subscription_hold(s,h.operation_id),'first dispatch');
 perform pg_temp.assert(not public.dispatch_site_subscription_hold(s,h.operation_id),'duplicate dispatch blocked');
 perform public.fail_site_subscription_hold(s,h.operation_id,false);
 perform pg_temp.assert(not public.dispatch_site_subscription_hold(s,h.operation_id),'unknown result cannot be resent');
 perform public.fail_site_subscription_hold(s,h.operation_id,true);
 perform pg_temp.assert(public.dispatch_site_subscription_hold(s,h.operation_id),'definite failure retry permitted');
 perform public.finish_site_subscription_hold(s,h.operation_id,pg_temp.facts()||'{"status":"paused","charge":null}',now());
 begin perform public.request_razorpay_test_cancellation(h.link_id,a); raise exception 'FAIL: cancellation can race held subscription'; exception when raise_exception then if sqlerrm like 'FAIL:%' then raise; end if; end;
end $$;
reset role;
set local role authenticated;
do $$ declare s uuid:=current_setting('qa.site')::uuid; begin
 perform pg_temp.assert(not (public.project_renewal_status(s)->>'renewalNeeded')::boolean,'current eligibility independently verified');
 perform pg_temp.assert((public.project_renewal_status(s)->>'periodEnd')::timestamptz=(pg_temp.facts()->>'start')::timestamptz,'current period not extended to future cycle end');
 perform pg_temp.assert((public.project_renewal_status(s)->>'nextPeriodEnd')::timestamptz=(pg_temp.facts()->>'end')::timestamptz,'additional prepaid dates exposed separately');
 perform pg_temp.assert(public.project_billing_access_status(s)='completed','read-only UI state');
 perform pg_temp.assert((select exists(select 1 from public.projects where id=s)),'history readable');
 begin
   insert into public.labour_attendance(project_id,organization_id,record_date,labour_count) values(s,current_setting('qa.org')::uuid,current_date,0);
   raise exception 'FAIL: completed entry write';
 exception when insufficient_privilege then null; end;
 begin
   insert into public.technical_employees(project_id,organization_id,name,designation) values(s,current_setting('qa.org')::uuid,'Rollback only','QA');
   raise exception 'FAIL: completed employee write';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role service_role;
do $$ declare h public.site_subscription_holds%rowtype; s uuid:=current_setting('qa.site')::uuid; a uuid:=current_setting('qa.actor')::uuid; begin
 h:=public.begin_site_subscription_hold(s,a,'reopen','{}');
 perform pg_temp.assert(h.phase='resuming','resumption claim');
 perform pg_temp.assert((public.begin_site_subscription_hold(s,a,'expire','{}',current_setting('qa.generation')::uuid)).project_id is null,'worker cannot take resuming site');
 perform pg_temp.assert(public.dispatch_site_subscription_hold(s,h.operation_id),'resume dispatched');
 perform public.finish_site_subscription_hold(s,h.operation_id,pg_temp.facts(),now());
 perform pg_temp.assert((public.reopen_completed_site(s,a)->>'canTrack')::boolean,'paid operations restored');
 perform pg_temp.assert((public.begin_site_subscription_hold(s,a,'expire','{}',current_setting('qa.generation')::uuid)).project_id is null,'old expiry task cannot cancel reopened site');
end $$;
reset role;
select pg_temp.assert((select periods=(select md5(string_agg(to_jsonb(e)::text,',' order by payment_id)) from public.razorpay_test_entitlement_periods e) from qa_before),'all paid evidence unchanged');
select pg_temp.assert((select subscriptions=(select md5(string_agg(to_jsonb(s)::text,',' order by id)) from public.razorpay_test_subscriptions s) from qa_before),'all subscription bindings unchanged');
select 'PASS: prepaid completion, current access, pause/resume, permissions, stale jobs, preservation (provider responses mocked)' as result;
rollback;
