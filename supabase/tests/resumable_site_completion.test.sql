-- Rollback-only database tests. Provider responses are mocks, never API calls.
-- Run the entire file in one connection; an exception aborts and rolls back.
begin;
create function pg_temp.assert(ok boolean, message text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'FAIL: %',message; end if; end $$;
select pg_temp.assert(private.payment_mode()='test','Test Mode only');
select set_config('qa.site',p.id::text,true),set_config('qa.org',p.organization_id::text,true),set_config('qa.actor',p.created_by::text,true)
from public.projects p where name='Lifecycle pause-resume QA — 2026-10-16';
select pg_temp.assert(current_setting('qa.site',true) is not null,'disposable fixture required');
create temp table qa_before as select
 (select md5(string_agg(to_jsonb(e)::text,',' order by payment_id)) from public.razorpay_test_entitlement_periods e) periods,
 (select md5(string_agg(to_jsonb(s)::text,',' order by id)) from public.razorpay_test_subscriptions s) subscriptions,
 (select md5(string_agg(to_jsonb(s)::text,',' order by link_id)) from public.razorpay_test_subscription_management s) cancellations,
 (select to_jsonb(p) from public.projects p where p.name='Staging paid-site test 2026-09-29') refunded_site;
create function pg_temp.facts() returns jsonb language sql as $$
 select jsonb_build_object('subscription',s.subscription_id,'link',s.id,'mode','test','status','active',
 'start',e.period_start,'end',e.period_end,'charge',e.period_end,'paidCount',1,'checked',now())
 from public.razorpay_test_subscriptions s join public.razorpay_test_entitlement_periods e on e.link_id=s.id
 where current_setting('qa.site')::uuid=any(s.project_ids) and s.superseded_at is null and e.period_start<=now() and e.period_end>now() and e.refund_review_at is null limit 1;
$$;
select pg_temp.assert(pg_temp.facts() is not null,'real current verified paid period required');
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
   perform public.begin_site_subscription_hold(s,(select created_by from public.projects where name='Staging isolation B — 2026-09-30'),'complete',pg_temp.facts());
   raise exception 'FAIL: cross-company actor';
 exception when insufficient_privilege then null; end;
 h:=public.begin_site_subscription_hold(s,a,'complete',pg_temp.facts());
 perform set_config('qa.generation',h.generation::text,true);
 perform set_config('qa.operation',h.operation_id::text,true);
 perform pg_temp.assert(h.phase='pausing','durable pause claim');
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
 perform pg_temp.assert(public.project_billing_access_status(s)='completed','read-only UI state');
 perform pg_temp.assert(private.can_access_project(s),'history readable');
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
 h:=public.begin_site_subscription_hold(s,a,'complete',pg_temp.facts());
 perform pg_temp.assert(h.generation<>current_setting('qa.generation')::uuid,'new completion generation');
 perform pg_temp.assert(public.dispatch_site_subscription_hold(s,h.operation_id),'new pause');
 perform public.finish_site_subscription_hold(s,h.operation_id,pg_temp.facts()||'{"status":"paused","charge":null}',now());
 perform set_config('qa.new_generation',h.generation::text,true);
end $$;
reset role;
-- Mock only lifecycle clock metadata. No payment date/evidence is changed.
update public.site_subscription_holds set period_start=now()-interval '31 days',period_end=now()-interval '1 day',next_charge_at=now()-interval '1 day'
where project_id=current_setting('qa.site')::uuid;
set local role service_role;
do $$ declare h public.site_subscription_holds%rowtype; s uuid:=current_setting('qa.site')::uuid; a uuid:=current_setting('qa.actor')::uuid; begin
 perform pg_temp.assert((public.begin_site_subscription_hold(s,a,'expire','{}',current_setting('qa.generation')::uuid)).project_id is null,'stale generation blocked even after deadline');
 h:=public.begin_site_subscription_hold(s,a,'expire','{}',current_setting('qa.new_generation')::uuid);
 perform pg_temp.assert(h.phase='ending','due paused subscription claimed');
 perform pg_temp.assert((public.begin_site_subscription_hold(s,a,'reopen','{}')).operation_id=h.operation_id,'reopen joins expiry operation');
 perform pg_temp.assert(public.dispatch_site_subscription_hold(s,h.operation_id),'end dispatched once');
 perform public.finish_site_subscription_hold(s,h.operation_id,pg_temp.facts()||'{"status":"cancelled"}',now());
 perform pg_temp.assert((select status='completed' from public.projects where id=s),'ending does not reopen site');
end $$;
reset role;
select pg_temp.assert((select md5(string_agg(to_jsonb(e)::text,',' order by payment_id)) from public.razorpay_test_entitlement_periods e)=(select periods from qa_before),'all paid evidence unchanged');
select pg_temp.assert((select md5(string_agg(to_jsonb(s)::text,',' order by id)) from public.razorpay_test_subscriptions s)=(select subscriptions from qa_before),'subscriptions unchanged');
select pg_temp.assert((select md5(string_agg(to_jsonb(s)::text,',' order by link_id)) from public.razorpay_test_subscription_management s)=(select cancellations from qa_before),'cancellation ledger unchanged');
select pg_temp.assert((select to_jsonb(p) from public.projects p where p.name='Staging paid-site test 2026-09-29')=(select refunded_site from qa_before),'refund fixture untouched');
select 'PASS: pause/resume/expiry serialization, retries, permission isolation, read-only, no payment mutations; provider replies mocked; transaction rolled back' result;
rollback;
