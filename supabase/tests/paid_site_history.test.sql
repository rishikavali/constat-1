-- Dedicated connection / one request; all fixtures, function mocks and changes
-- roll back. Mock ledgers live ONLY in pg_temp: no real billing records change.
begin;
\ir fixtures/current-tracking-editor.psql
\ir fixtures/paid-workspaces.psql
create function pg_temp.assert(ok boolean,message text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'FAIL: %',message; end if; end $$;
create function pg_temp.denied(statement text) returns void language plpgsql as $$ begin
 begin execute statement; exception when insufficient_privilege then return; end;
 raise exception 'FAIL: unauthorized statement succeeded: %',statement;
end $$;
select set_config('fixture.site',id::text,true),set_config('fixture.org',organization_id::text,true),set_config('fixture.owner',created_by::text,true)
 from public.projects where name='Local QA primary site';
select set_config('fixture.other',id::text,true),set_config('fixture.other_owner',created_by::text,true)
 from public.projects where name='Local QA other company site';
select pg_temp.assert(private.payment_mode()='test' and current_setting('fixture.site',true) is not null,'Test Mode isolated fixture required');
select pg_temp.assert(private.billing_project_covered(current_setting('fixture.site')::uuid),'fixture currently paid');
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('fixture.owner'),'role','authenticated')::text,true);
set local role authenticated;
do $$ declare site uuid:=current_setting('fixture.site')::uuid; org uuid:=current_setting('fixture.org')::uuid;
 metric uuid:=gen_random_uuid(); entry uuid; employee uuid; day date:='2003-03-03'; begin
 while exists(select 1 from public.labour_attendance where project_id=site and record_date=day) loop day:=day+1;end loop;
 insert into public.technical_employees(project_id,organization_id,name,designation,employee_code)
 values(site,org,'Rollback renewed engineer','Engineer','renew-'||gen_random_uuid()) returning id into employee;
 perform set_config('fixture.employee_record',employee::text,true);
 update public.technical_employees set name='Rollback edited engineer' where id=employee;
 insert into public.labour_attendance(project_id,organization_id,record_date,labour_count) values(site,org,day,0) returning id into entry;
 perform set_config('fixture.labour',entry::text,true);
 perform pg_temp.save_metric(site,metric,'Rollback work activity','','[{"id":"qty","name":"Quantity","dataType":"number","unit":"m3","required":true,"showOnDashboard":true}]','Daily Work');
 insert into public.custom_tracking_entries(project_id,organization_id,definition_id,record_date,parameter_values)
 values(site,org,metric,day,'{"qty":"0"}') returning id into entry;
 perform set_config('fixture.custom',entry::text,true);
 update public.custom_tracking_entries set parameter_values='{"qty":"2"}' where id=entry;
 insert into storage.objects(bucket_id,name,owner_id) values('constat-private-media',org||'/'||site||'/issues/'||entry||'/photo.jpg',auth.uid()::text);
end $$;
reset role;
-- Swap only the ledger references for deterministic read tests. Keep the exact
-- production coverage/renewal/history SQL, including organization/site joins.
create temp table access_test_subscription_sites(link_id uuid,organization_id uuid,project_id uuid);
create temp table access_test_entitlement_periods(link_id uuid,organization_id uuid,period_start timestamptz,period_end timestamptz,refund_review_at timestamptz);
create temp table access_live_subscription_sites (like access_test_subscription_sites);
create temp table access_live_entitlement_periods (like access_test_entitlement_periods);
create temp table access_original_functions as select pg_get_functiondef(p.oid) definition from pg_proc p join pg_namespace n on p.pronamespace=n.oid
 where n.nspname='private' and p.proname in ('billing_project_covered','site_has_paid_history','site_renewal_details');
do $$ declare definition text; old_id uuid:=gen_random_uuid(); new_id uuid:=gen_random_uuid(); begin
 for definition in select a.definition from access_original_functions a loop
 -- This clock/history fixture models refund_review_at as a full refund.
 -- Amount-aware partial/full/replay behavior has its own rollback test.
 definition:=replace(definition,'private.paid_period_refund_eligible(''test'',e.payment_id)','e.refund_review_at is null');
 definition:=replace(definition,'not private.paid_period_refund_eligible(private.payment_mode(),e.payment_id)','e.refund_review_at is not null');
 definition:=replace(definition,'private.paid_period_refund_eligible(private.payment_mode(),e.payment_id)','e.refund_review_at is null');
 execute replace(definition,'public.razorpay_','pg_temp.access_');end loop;
 perform set_config('fixture.old_link',old_id::text,true);perform set_config('fixture.new_link',new_id::text,true);
 insert into access_test_subscription_sites values(old_id,current_setting('fixture.org')::uuid,current_setting('fixture.site')::uuid),(new_id,current_setting('fixture.org')::uuid,current_setting('fixture.site')::uuid);
 insert into access_test_entitlement_periods values(old_id,current_setting('fixture.org')::uuid,now()-interval '32 days',now()-interval '2 days',null),
 (new_id,current_setting('fixture.org')::uuid,now()-interval '1 day',now()+interval '29 days',null);
end $$;
select pg_temp.assert(private.billing_project_covered(current_setting('fixture.site')::uuid),'valid replacement period supersedes expired old link');
select pg_temp.assert((private.site_renewal_details(current_setting('fixture.site')::uuid)->>'canTrack')::boolean,'replacement allows writes on SAME site');
set local role authenticated;
update public.technical_employees set name='Rollback replacement engineer' where id=current_setting('fixture.employee_record')::uuid;
update public.labour_attendance set labour_count=0 where id=current_setting('fixture.labour')::uuid;
update public.custom_tracking_entries set parameter_values='{"qty":"3"}' where id=current_setting('fixture.custom')::uuid;
reset role;
-- Pending/failed/auth-only replacement has no verified ledger row.
delete from access_test_entitlement_periods where link_id=current_setting('fixture.new_link')::uuid;
select pg_temp.assert(not private.billing_project_covered(current_setting('fixture.site')::uuid),'pending replacement cannot grant access');
-- Future paid period cannot grant early access; refunded current period cannot
-- mask the reason or erase historical viewing.
insert into access_test_entitlement_periods values(current_setting('fixture.new_link')::uuid,current_setting('fixture.org')::uuid,now()+interval '1 day',now()+interval '31 days',null),
 (current_setting('fixture.old_link')::uuid,current_setting('fixture.org')::uuid,now()-interval '1 day',now()+interval '1 day',now());
select pg_temp.assert(not private.billing_project_covered(current_setting('fixture.site')::uuid),'future/refunded periods not writable');
set local role authenticated;
do $$ declare site uuid:=current_setting('fixture.site')::uuid; status jsonb:=public.project_renewal_status(site);begin
 perform pg_temp.assert(status->>'access'='history' and status->>'accessReason'='refund_review' and (status->>'nextPeriodStart')::timestamptz>now(),'refund and future paid time correctly explained');
 perform pg_temp.assert(not (status->>'canTrack')::boolean and not (status->>'completed')::boolean,'billing suspension does not complete construction');
 perform pg_temp.assert(exists(select 1 from public.labour_attendance where id=current_setting('fixture.labour')::uuid and labour_count=0),'recorded zero/history readable without completion receipt');
 perform pg_temp.assert(exists(select 1 from public.custom_tracking_entries where id=current_setting('fixture.custom')::uuid and parameter_values->>'qty'='3'),'custom/Daily Work activity history retained');
 perform pg_temp.assert(exists(select 1 from storage.objects where name=current_setting('fixture.org')||'/'||site||'/issues/'||current_setting('fixture.custom')||'/photo.jpg'),'historical attachments readable');
 perform pg_temp.denied(format('update public.labour_attendance set labour_count=1 where id=%L',current_setting('fixture.labour')));
 perform pg_temp.denied(format('update public.custom_tracking_entries set parameter_values=''{}'' where id=%L',current_setting('fixture.custom')));
 perform pg_temp.denied(format('select public.save_web_technical_attendance_day(%L,current_date,repeat(''0'',64),gen_random_uuid(),''[]'')',site));
 perform pg_temp.denied(format('insert into public.technical_employees(project_id,organization_id,name,designation,employee_code) values(%L,%L,''Denied'',''Engineer'',''denied'')',site,current_setting('fixture.org')));
 update public.technical_employees set name='Forbidden' where id=current_setting('fixture.employee_record')::uuid;
 if found then raise exception 'FAIL: expired master edit accepted';end if;
end $$;
reset role;
-- Incompatible site or company binding must not satisfy the access join.
insert into access_test_entitlement_periods values(current_setting('fixture.new_link')::uuid,gen_random_uuid(),now()-interval '1 day',now()+interval '1 day',null);
select pg_temp.assert(not private.billing_project_covered(current_setting('fixture.site')::uuid),'mismatched entitlement company rejected');
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('fixture.other_owner'),'role','authenticated')::text,true);
set local role authenticated;
select pg_temp.assert(not private.can_access_project(current_setting('fixture.site')::uuid),'another company cannot view history');
select pg_temp.assert(not exists(select 1 from public.custom_tracking_entries where id=current_setting('fixture.custom')::uuid),'custom history remains isolated');
reset role;
do $$ declare definition text;begin for definition in select a.definition from access_original_functions a loop execute definition;end loop;end $$;
select pg_temp.assert(private.billing_project_covered(current_setting('fixture.other')::uuid),'other active site unchanged');
select 'PASS: replacement/old bindings, pending/refunded/future periods, Workforce/native/custom activity writes, historical records/media, denial and isolation; rollback' result;
rollback;
