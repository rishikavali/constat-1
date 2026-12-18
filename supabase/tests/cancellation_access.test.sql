-- One request/dedicated connection with ON_ERROR_STOP; everything rolls back,
-- including on failure. Provider status/time scenarios exist only in pg_temp.
-- No payment, refund, subscription or customer assignment is changed.
begin;
\ir fixtures/current-tracking-editor.psql
\ir fixtures/paid-workspaces.psql
create function pg_temp.assert(ok boolean,message text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'FAIL: %',message; end if; end $$;
select set_config('fixture.site',id::text,true),set_config('fixture.org',organization_id::text,true),set_config('fixture.owner',created_by::text,true)
 from public.projects where name='Local QA primary site';
select pg_temp.assert(private.payment_mode()='test' and private.billing_project_covered(current_setting('fixture.site')::uuid),'isolated paid Test Mode fixture required');
create temp table cancellation_test_subscription_sites as select * from public.razorpay_test_subscription_sites where project_id=current_setting('fixture.site')::uuid;
create temp table cancellation_test_entitlement_periods as select e.* from public.razorpay_test_entitlement_periods e
 join cancellation_test_subscription_sites s on s.link_id=e.link_id;
create temp table cancellation_live_subscription_sites (like cancellation_test_subscription_sites);
create temp table cancellation_live_entitlement_periods (like cancellation_test_entitlement_periods);
create temp table cancellation_original_functions as select pg_get_functiondef(p.oid) definition from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='private' and p.proname in ('billing_project_covered','site_has_paid_history','site_renewal_details');
do $$ declare definition text; begin
 for definition in select a.definition from cancellation_original_functions a loop
   execute replace(definition,'public.razorpay_','pg_temp.cancellation_');
 end loop;
end $$;
-- A cancelled provider status must not change the existing eligibility/expiry.
update cancellation_test_entitlement_periods set subscription_status='cancelled';
select set_config('fixture.expiry',(private.site_renewal_details(current_setting('fixture.site')::uuid)->>'periodEnd'),true);
select pg_temp.assert(private.billing_project_covered(current_setting('fixture.site')::uuid),'cancelled status retains current verified period');
do $$ declare employee uuid:=gen_random_uuid();begin
 perform set_config('fixture.user',employee::text,true);
 insert into auth.users(instance_id,id,aud,role,email,email_confirmed_at,raw_user_meta_data,created_at,updated_at)
 values('00000000-0000-0000-0000-000000000000',employee,'authenticated','authenticated',employee||'@example.invalid',now(),
 jsonb_build_object('full_name','Rollback cancellation employee','username','cancel_'||substr(employee::text,1,8)),now(),now());
 insert into public.organization_memberships(organization_id,profile_id,role,status,approved_at,approved_by)
 values(current_setting('fixture.org')::uuid,employee,'employee','approved',now(),current_setting('fixture.owner')::uuid);
end $$;
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('fixture.owner'),'role','authenticated')::text,true);
set local role authenticated;
do $$ declare site uuid:=current_setting('fixture.site')::uuid;org uuid:=current_setting('fixture.org')::uuid;
 employee uuid;entry uuid;metric uuid:=gen_random_uuid();day date:=current_date;begin
 perform pg_temp.assert((public.project_renewal_status(site)->>'canTrack')::boolean,'owner can track with cancelled subscription');
 insert into public.technical_employees(organization_id,project_id,name,designation,employee_type)
 values(org,site,'Rollback cancelled technical','Engineer','technical') returning id into employee;
 perform set_config('fixture.employee',employee::text,true);
 update public.technical_employees set designation='Updated engineer' where id=employee;
 perform pg_temp.assert(found,'technical employee can be edited');
 insert into public.technical_employees(organization_id,project_id,name,designation,employee_type)
 values(org,site,'Rollback cancelled non-technical','Helper','non_technical');
 while exists(select 1 from public.labour_attendance where project_id=site and record_date=day) loop day:=day-1; end loop;
 insert into public.labour_attendance(organization_id,project_id,record_date,labour_count) values(org,site,day,0) returning id into entry;
 perform set_config('fixture.entry',entry::text,true);
 update public.labour_attendance set labour_count=1 where id=entry;
 perform pg_temp.assert(found,'native tracking edit succeeds');
 perform pg_temp.save_metric(site,metric,'Rollback cancelled activity','','[{"id":"qty","name":"Quantity","dataType":"number","unit":"m3","required":true,"showOnDashboard":true}]','Daily Work');
 insert into public.custom_tracking_entries(project_id,organization_id,definition_id,record_date,parameter_values)
 values(site,org,metric,day,'{"qty":"0"}') returning id into entry;
 perform set_config('fixture.custom',entry::text,true);
 insert into storage.objects(bucket_id,name,owner_id)
 values('constat-private-media',org||'/'||site||'/issues/'||entry||'/photo.jpg',auth.uid()::text);
 update public.custom_tracking_entries set parameter_values='{"qty":"2"}' where id=entry;
 perform pg_temp.assert(found,'custom activity edit succeeds');
 insert into public.project_memberships(organization_id,project_id,profile_id,status,granted_by,tracking_view_metric_ids)
 values(org,site,current_setting('fixture.user')::uuid,'active',auth.uid(),array['labour']);
 perform pg_temp.assert(exists(select 1 from public.project_memberships where project_id=site and profile_id=current_setting('fixture.user')::uuid
   and cardinality(tracking_metric_ids)=0),'Project access saves without granting tracking access');
 perform pg_temp.assert(public.project_renewal_status(site)->>'periodEnd'=current_setting('fixture.expiry'),'all operations preserve exact original expiry');
end $$;
reset role;
-- Revoked/absent tracking grants still block writes; cancellation does not expand permissions.
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('fixture.user'),'role','authenticated')::text,true);
set local role authenticated;
do $$ begin
 perform pg_temp.assert(exists(select 1 from public.labour_attendance where id=current_setting('fixture.entry')::uuid),'assigned employee retains reads');
 begin
   update public.labour_attendance set labour_count=2 where id=current_setting('fixture.entry')::uuid;
   raise exception 'FAIL: employee without grant wrote';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
-- Expiry/future-only cases change ONLY mock periods, never real paid dates.
update cancellation_test_entitlement_periods set period_end=now(),period_start=now()-interval '30 days';
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('fixture.owner'),'role','authenticated')::text,true);
set local role authenticated;
do $$ declare site uuid:=current_setting('fixture.site')::uuid; org uuid:=current_setting('fixture.org')::uuid;
 path text:=org||'/'||site||'/issues/'||current_setting('fixture.custom')||'/photo.jpg';begin
 perform pg_temp.assert(public.project_renewal_status(site)->>'access'='history','expiry retains authorized history');
 perform pg_temp.assert(not (public.project_renewal_status(site)->>'canTrack')::boolean,'expiry blocks tracking');
 perform pg_temp.assert(exists(select 1 from public.labour_attendance where id=current_setting('fixture.entry')::uuid),'native history readable after expiry');
 perform pg_temp.assert(exists(select 1 from public.custom_tracking_entries where id=current_setting('fixture.custom')::uuid),'activity history readable after expiry');
 begin
   update public.labour_attendance set labour_count=3 where id=current_setting('fixture.entry')::uuid;
   raise exception 'FAIL: expired write accepted';
 exception when insufficient_privilege then null; end;
 begin
   delete from public.labour_attendance where id=current_setting('fixture.entry')::uuid;
   raise exception 'FAIL: expired delete accepted';
 exception when insufficient_privilege then null; end;
 begin
   insert into public.labour_attendance(project_id,organization_id,record_date,labour_count)
   values(site,org,current_date+1,1);
   raise exception 'FAIL: expired insert accepted';
 exception when insufficient_privilege then null; end;
 begin
   insert into public.technical_employees(project_id,organization_id,name,designation,employee_type)
   values(site,org,'Denied after expiry','Helper','non_technical');
   raise exception 'FAIL: expired workforce insert accepted';
 exception when insufficient_privilege then null; end;
 update public.technical_employees set designation='Denied after expiry' where id=current_setting('fixture.employee')::uuid;
 perform pg_temp.assert(not found,'expired workforce update blocked');
 delete from public.technical_employees where id=current_setting('fixture.employee')::uuid;
 perform pg_temp.assert(not found,'expired workforce deletion blocked');
 begin
   update public.custom_tracking_entries set parameter_values='{"qty":"9"}' where id=current_setting('fixture.custom')::uuid;
   raise exception 'FAIL: expired activity update accepted';
 exception when insufficient_privilege then null; end;
 begin
   delete from public.custom_tracking_entries where id=current_setting('fixture.custom')::uuid;
   raise exception 'FAIL: expired activity deletion accepted';
 exception when insufficient_privilege then null; end;
 update public.project_memberships set status='revoked' where project_id=site and profile_id=current_setting('fixture.user')::uuid;
 perform pg_temp.assert(not found,'already-open Project access form cannot save after expiry');
 update public.projects set description='Denied after expiry' where id=site;
 perform pg_temp.assert(not found,'expired site details edit blocked');
 perform pg_temp.assert(exists(select 1 from storage.objects where name=path),'historical attachment still visible');
 begin
   insert into storage.objects(bucket_id,name,owner_id) values('constat-private-media',replace(path,'photo.jpg','new.jpg'),auth.uid()::text);
   raise exception 'FAIL: expired upload accepted';
 exception when insufficient_privilege then null; end;
 update storage.objects set metadata='{"changed":true}' where name=path;
 perform pg_temp.assert(not found,'expired attachment update blocked');
 begin
   delete from storage.objects where name=path;
   perform pg_temp.assert(not found,'expired attachment deletion blocked');
 exception when insufficient_privilege then null; end;
 perform pg_temp.assert(not private.media_site_writable(path),'Storage API write/delete policy denies expired site');
 perform pg_temp.assert(exists(select 1 from storage.objects where name=path),'attachment preserved after denied changes');
 perform pg_temp.assert((select status='active' from public.projects where id=site),'expiry does not complete construction');
end $$;
reset role;
update cancellation_test_entitlement_periods set period_start=now()+interval '1 day',period_end=now()+interval '31 days';
select pg_temp.assert(not private.billing_project_covered(current_setting('fixture.site')::uuid),'future paid period grants no early access');
-- An unrelated actor cannot use the tested site's paid interval/history.
select set_config('request.jwt.claims',jsonb_build_object('sub',gen_random_uuid(),'role','authenticated')::text,true);
set local role authenticated;
select pg_temp.assert(not private.can_access_project(current_setting('fixture.site')::uuid),'unassigned actor cannot view');
reset role;
rollback;
select 'PASS: cancelled status, unchanged expiry, workforce/native/custom writes, assignments, grants, expiry blocks creates/edits/deletes/uploads/site edits and stale assignment saves, history/media preserved, future period and isolation; all fixtures rolled back' result;
