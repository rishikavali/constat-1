-- Run in a dedicated connection with ON_ERROR_STOP=1. No provider calls or
-- payments. Every generated identity, record and configuration is rolled back.
begin;
\ir fixtures/paid-registration.psql
create function pg_temp.assert(ok boolean, message text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'FAIL: %',message; end if; end $$;
create function pg_temp.actor(id uuid) returns void language plpgsql as $$ begin
 perform set_config('request.jwt.claim.sub',id::text,true);
 perform set_config('request.jwt.claim.role','authenticated',true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',id,'role','authenticated')::text,true);
end $$;
create function pg_temp.denied(statement text) returns void language plpgsql as $$ begin
 begin execute statement; exception when insufficient_privilege then return; end;
 raise exception 'FAIL: unauthorized statement succeeded: %',statement;
end $$;
do $$
declare owner_id uuid;
declare checkout public.registration_checkouts;
begin
  foreach owner_id in array array[gen_random_uuid(), gen_random_uuid()] loop
    insert into auth.users(instance_id,id,aud,role,email,email_confirmed_at,raw_user_meta_data,created_at,updated_at)
      values('00000000-0000-0000-0000-000000000000',owner_id,'authenticated','authenticated',
        owner_id::text||'@example.test',now(),jsonb_build_object('full_name','Tracking QA Owner'),now(),now());
    checkout := pg_temp.register_paid_site(owner_id,'Tracking QA '||left(owner_id::text,8),'Tracking QA site');
    if nullif(current_setting('fixture.site',true),'') is null then
      perform set_config('fixture.site',checkout.project_id::text,true);
      perform set_config('fixture.org',checkout.organization_id::text,true);
      perform set_config('fixture.owner',owner_id::text,true);
      perform set_config('fixture.payment_link',checkout.link_id::text,true);
    else
      perform set_config('fixture.other',checkout.project_id::text,true);
      perform set_config('fixture.other_org',checkout.organization_id::text,true);
      perform set_config('fixture.other_owner',owner_id::text,true);
    end if;
    perform pg_temp.assert(private.billing_project_covered(checkout.project_id),'paid fixture required');
  end loop;
end $$;
do $$ declare actor uuid:=gen_random_uuid(); begin
 perform set_config('fixture.employee',actor::text,true);
 insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
 values('00000000-0000-0000-0000-000000000000',actor,'authenticated','authenticated',actor::text||'@example.invalid','',now(),'{"provider":"email","providers":["email"]}',jsonb_build_object('full_name','Rollback tracking access','username','access_'||substr(actor::text,1,8)),now(),now());
 insert into public.organization_memberships(organization_id,profile_id,role,status,approved_at,approved_by) values(current_setting('fixture.org')::uuid,actor,'employee','approved',now(),current_setting('fixture.owner')::uuid);
 insert into public.project_memberships(organization_id,project_id,profile_id,status,granted_by) values(current_setting('fixture.org')::uuid,current_setting('fixture.site')::uuid,actor,'active',current_setting('fixture.owner')::uuid);
end $$;
create function pg_temp.save_attendance(site uuid, work_day date, entries jsonb) returns void
language sql as $$
  select public.save_mobile_technical_attendance_day(
    site, work_day, public.read_technical_attendance_day(site, work_day, null)->>'revision',
    gen_random_uuid(), entries
  );
$$;
create function pg_temp.configure_activity(
  site uuid, metric uuid, title text, parameters jsonb, sidebar_group text, mode text
) returns jsonb language sql as $$
  select public.save_tracking_metric_with_role(
    site, metric, title, '', parameters, sidebar_group, 'active', mode,
    (select updated_at from public.custom_tracking_definitions where id=metric and project_id=site),
    (select updated_at from public.project_tracking_workspaces where project_id=site),
    'activity'
  );
$$;
select pg_temp.actor(current_setting('fixture.owner')::uuid);
set local role authenticated;
do $$
#variable_conflict use_column
declare site uuid:=current_setting('fixture.site')::uuid;org uuid:=current_setting('fixture.org')::uuid;owner_id uuid:=current_setting('fixture.owner')::uuid;employee uuid:=current_setting('fixture.employee')::uuid;
 metric uuid:=gen_random_uuid();other_metric uuid:=gen_random_uuid();custom_record uuid;labour_record uuid;version_record uuid;sheet jsonb;config jsonb;old_definition jsonb;before_values jsonb;changed integer;key text;
 day date:=timezone('Asia/Kolkata',now())::date;photo_path text;photo_id uuid;target uuid;params jsonb:='[{"id":"quantity","name":"Quantity","dataType":"number","unit":"bags","required":true,"showOnDashboard":false}]';
begin
 perform pg_temp.configure_activity(site,metric,'Rollback permission metric',params,'Materials','create');
 perform pg_temp.configure_activity(site,other_metric,'Rollback unassigned metric',params,'Materials','create');
 insert into public.technical_employees(project_id,organization_id,name,designation,employee_code)
   values(site,org,'Tracking QA Engineer','Engineer','ENG-1');
 insert into public.labour_attendance(project_id,organization_id,record_date,labour_count) values(site,org,day,0) returning id,tracking_definition into labour_record,old_definition;
 insert into public.custom_tracking_entries(project_id,organization_id,definition_id,record_date,parameter_values) values(site,org,metric,day,'{"quantity":"20"}') returning id into custom_record;
 -- Without explicit View permission, the employee cannot see the saved row.
 perform pg_temp.actor(employee);
 perform pg_temp.assert(not exists(select 1 from public.labour_attendance where id=labour_record),'no grant hides historical reads');
 perform pg_temp.denied(format('select pg_temp.save_attendance(%L,%L,''[]'')',site,day));
 perform pg_temp.denied(format('select public.save_web_technical_attendance_day(%L,%L,repeat(''0'',64),gen_random_uuid(),''[]'')',site,day));
 update public.project_memberships set tracking_metric_ids=array['labour'] where project_id=site and profile_id=employee;get diagnostics changed=row_count;
 perform pg_temp.assert(changed=0,'employee cannot self-assign');
 -- Super Admin saves explicit default and custom assignments; ID validation is site scoped.
 perform pg_temp.actor(owner_id);
 begin update public.project_memberships set tracking_metric_ids=array['made-up'],tracking_view_metric_ids=array['made-up'] where project_id=site and profile_id=employee;raise exception 'FAIL: unknown ID accepted';exception when check_violation then null;end;
 begin update public.project_memberships set tracking_metric_ids=array['labour','labour'],tracking_view_metric_ids=array['labour'] where project_id=site and profile_id=employee;raise exception 'FAIL: duplicate ID accepted';exception when check_violation then null;end;
 -- Assign View first and prove it grants reads but no writes.
 update public.project_memberships set
   tracking_metric_ids='{}',
   tracking_view_metric_ids=array['labour','issues','employees','attendance','custom:'||metric]
   where project_id=site and profile_id=employee;
 perform pg_temp.actor(employee);
 perform pg_temp.assert(exists(select 1 from public.labour_attendance where id=labour_record),'View allows historical reads');
 perform pg_temp.denied(format('update public.labour_attendance set labour_count=1 where id=%L',labour_record));
 perform pg_temp.denied(format('select pg_temp.save_attendance(%L,%L,''[]'')',site,day));
 perform pg_temp.actor(owner_id);
 update public.project_memberships
   set tracking_metric_ids=array['labour','attendance','cement','issues','daily-machinery-usage','custom:'||metric],
       tracking_view_metric_ids=array['labour','attendance','cement','issues','machinery','employees','daily-machinery-usage','custom:'||metric]
   where project_id=site and profile_id=employee;
 perform pg_temp.assert((select tracking_metric_ids @> array['labour','custom:'||metric] from public.project_memberships where project_id=site and profile_id=employee),'assignment persisted');
 -- Explicit permission remains a restriction: master/config/delete privileges do not expand.
 perform pg_temp.actor(employee);
 update public.labour_attendance set labour_count=0,notes='Allowed zero edit' where id=labour_record;
 perform pg_temp.assert((select labour_count=0 and notes='Allowed zero edit' from public.labour_attendance where id=labour_record),'authorized edit preserves a valid zero');
 perform pg_temp.assert((select tracking_definition=old_definition from public.labour_attendance where id=labour_record),'historical definition preserved');
 update public.custom_tracking_entries set parameter_values='{"quantity":"21"}' where id=custom_record;
 insert into public.custom_tracking_entries(project_id,organization_id,definition_id,record_date,parameter_values) values(site,org,metric,day,'{"quantity":"0"}');
 perform pg_temp.denied(format('insert into public.custom_tracking_entries(project_id,organization_id,definition_id,record_date,parameter_values) values(%L,%L,%L,%L,''{"quantity":"1"}'')',site,org,other_metric,day));
 perform pg_temp.denied(format('delete from public.custom_tracking_entries where id=%L',custom_record));
 perform pg_temp.denied(format('insert into public.machines(organization_id,project_id,name,type,identification) values(%L,%L,''Forbidden'',''excavator'','''')',org,site));
 -- Machinery usage and machine master data require separate edit grants.
 perform pg_temp.actor(owner_id);
 update public.project_memberships set tracking_metric_ids=array_append(tracking_metric_ids,'machinery')
   where project_id=site and profile_id=employee;
 perform pg_temp.actor(employee);
 insert into public.machines(organization_id,project_id,name,type,identification)
   values(org,site,'Explicit Machines grant','Excavator','QA-TRACKING') returning id into target;
 perform pg_temp.assert(exists(select 1 from public.machines where id=target),'the separate Machines grant permits a master record write');
 perform pg_temp.denied(format('select pg_temp.configure_activity(%L,%L,''Forbidden'',%L::jsonb,''Materials'',''edit'')',site,metric,params));
 -- A material grant cannot be used to change a row into a different metric.
 insert into public.material_transactions(organization_id,project_id,material,transaction_type,record_date,quantity) values(org,site,'cement','received',day,10) returning id into target;
 perform pg_temp.denied(format('update public.material_transactions set material=''steel'' where id=%L',target));
 insert into public.material_transactions(organization_id,project_id,material,transaction_type,record_date,quantity) values(org,site,'cement','consumed',day,2);
 select coalesce(jsonb_agg(jsonb_build_object('employee_id',id,'status','present','notes','')),'[]') into sheet from public.technical_employees where project_id=site and status='active';
 perform pg_temp.save_attendance(site,day,sheet);
 perform pg_temp.assert(exists(select 1 from public.technical_attendance
   where project_id=site and record_date=day and status='present'),'attendance grant saves a roster mark');
 -- Private media uses the same grant, retaining the old ownership policies.
 photo_path:=org||'/'||site||'/issues/'||gen_random_uuid()||'/photo.jpg';
 insert into storage.objects(bucket_id,name,owner_id) values('constat-private-media',photo_path,employee::text) returning id into photo_id;
 perform pg_temp.denied(format('insert into storage.objects(bucket_id,name,owner_id) values(''constat-private-media'',%L,%L)',org||'/'||site||'/diesel/'||gen_random_uuid()||'/photo.jpg',employee));
 -- Rename/move and structural versions keep the stable permission and old values.
 perform pg_temp.actor(owner_id);
 perform pg_temp.configure_activity(site,metric,'Renamed metric',replace(params::text,'bags','kg')::jsonb,'Accounts','edit');
 config:=private.default_template_snapshot(site,'labour');
 config:=jsonb_set(config,'{parameters}','[{"id":"notes","name":"Notes","dataType":"text","unit":"","required":false,"showOnDashboard":false}]');
 update public.project_tracking_workspaces set default_metric_overrides=(select coalesce(jsonb_agg(p),'[]') from jsonb_array_elements(default_metric_overrides) p where p->>'id'<>'labour')||jsonb_build_array(config) where project_id=site;
 config:=private.default_template_snapshot(site,'labour');
 perform pg_temp.actor(employee);
 update public.custom_tracking_entries set parameter_values='{"quantity":"22"}' where id=custom_record;
 perform pg_temp.assert((select definition_snapshot->'parameters'->0->>'unit'='bags' and parameter_values->>'quantity'='22'
   from public.custom_tracking_entries where id=custom_record),'an edit preserves historical units after rename/move');
 insert into public.default_tracking_entries(project_id,organization_id,metric_id,definition,field_values,record_date) values(site,org,'labour',config,'{"notes":"Allowed"}',day) returning id into version_record;
 update public.default_tracking_entries set field_values='{"notes":"Updated"}' where id=version_record;
 -- Revocation must reject already-open forms, modifications and media writes immediately.
 perform pg_temp.actor(owner_id);
 update public.project_memberships set tracking_metric_ids='{}' where project_id=site and profile_id=employee;
 perform pg_temp.actor(employee);
 perform pg_temp.denied(format('update public.default_tracking_entries set field_values=''{}'' where id=%L',version_record));
 perform pg_temp.denied(format('update public.custom_tracking_entries set parameter_values=''{}'' where id=%L',custom_record));
 perform pg_temp.denied(format('delete from public.labour_attendance where id=%L',labour_record));
 perform pg_temp.denied(format('select pg_temp.save_attendance(%L,%L,%L::jsonb)',site,day,sheet));
 perform pg_temp.denied(format('select public.save_web_technical_attendance_day(%L,%L,repeat(''0'',64),gen_random_uuid(),%L::jsonb)',site,day,sheet));
 perform pg_temp.denied(format('insert into storage.objects(bucket_id,name,owner_id) values(''constat-private-media'',%L,%L)',org||'/'||site||'/issues/'||gen_random_uuid()||'/photo.jpg',employee));
 perform pg_temp.assert(exists(select 1 from storage.objects where id=photo_id),'revocation preserves media viewing');
 perform pg_temp.assert(exists(select 1 from public.custom_tracking_entries where id=custom_record),'revocation preserves history');
 perform pg_temp.assert(not private.can_enter_tracking_metric(current_setting('fixture.other')::uuid,'labour'),'other site cannot use this grant');
 perform pg_temp.denied(format('insert into public.labour_attendance(organization_id,project_id,record_date,labour_count) values(%L,%L,%L,0)',current_setting('fixture.other_org'),current_setting('fixture.other'),day));
 perform pg_temp.actor(current_setting('fixture.other_owner')::uuid);
 update public.project_memberships set tracking_metric_ids=array['labour'] where project_id=site and profile_id=employee;get diagnostics changed=row_count;perform pg_temp.assert(changed=0,'other company admin cannot assign');
 perform pg_temp.actor(owner_id);
 update public.project_memberships set tracking_metric_ids=array['labour'] where project_id=site and profile_id=employee;
 perform set_config('fixture.version',version_record::text,true);
end $$;
reset role;
-- Let the disposable entitlement expire, exercising the real billing predicate.
update public.razorpay_test_entitlement_periods
set period_start=now()-interval '31 days', period_end=now()-interval '1 day'
where link_id=current_setting('fixture.payment_link')::uuid;
select pg_temp.actor(current_setting('fixture.employee')::uuid);
set local role authenticated;
select pg_temp.assert(not private.can_enter_tracking_metric(current_setting('fixture.site')::uuid,'labour'),
  'expired access cannot be bypassed by metric grants');
select pg_temp.assert(exists(select 1 from public.default_tracking_entries where id=current_setting('fixture.version')::uuid),
  'expired history remains readable');
reset role;

-- Test completion independently of expiry by restoring the synthetic paid period.
update public.razorpay_test_entitlement_periods period
set period_start=charge.period_start, period_end=charge.period_end
from public.razorpay_test_charges charge
where period.link_id=current_setting('fixture.payment_link')::uuid and charge.payment_id=period.payment_id;
select pg_temp.assert(private.billing_project_covered(current_setting('fixture.site')::uuid),
  'the fixture has current coverage before completion');

select pg_temp.actor(current_setting('fixture.owner')::uuid);
select set_config('request.jwt.claim.role','service_role',true);
set local role service_role;
do $$
declare site uuid:=current_setting('fixture.site')::uuid;
declare link public.razorpay_test_subscriptions;
begin
  select * into strict link from public.razorpay_test_subscriptions
    where id=current_setting('fixture.payment_link')::uuid;
  perform public.finish_site_completion(site,current_setting('fixture.owner')::uuid,
    jsonb_build_object('mode','test','outcome','ended','status','cancelled','link',link.id,
      'subscription',link.subscription_id,'effective',now()-interval '1 day'),now());
end $$;
reset role;
select pg_temp.actor(current_setting('fixture.employee')::uuid);
set local role authenticated;
select pg_temp.assert((select status='completed' from public.projects where id=current_setting('fixture.site')::uuid),
  'completion fixture actually completed the site');
select pg_temp.assert(not private.can_enter_tracking_metric(current_setting('fixture.site')::uuid,'labour'),'completed sites remain read-only');
select pg_temp.assert(exists(select 1 from public.default_tracking_entries where id=current_setting('fixture.version')::uuid),'completed history remains readable');
reset role;
rollback;
