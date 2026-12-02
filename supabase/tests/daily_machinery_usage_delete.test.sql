-- Exercise the actual Delete policy with rollback-only fixtures.
begin;
create function pg_temp.actor(id uuid) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claim.sub', id::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', id, 'role', 'authenticated')::text, true);
end $$;
create function pg_temp.assert(ok boolean, message text) returns void language plpgsql as $$ begin
  if ok is distinct from true then raise exception 'FAIL: %', message; end if;
end $$;
do $$ declare
  owner_id uuid := gen_random_uuid();
  employee_id uuid := gen_random_uuid();
  org uuid := gen_random_uuid();
  site uuid := gen_random_uuid();
  other_site uuid := gen_random_uuid();
  day date := (now() at time zone 'Asia/Kolkata')::date;
  first_machine uuid;
  second_machine uuid;
  other_machine uuid;
begin
  insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
    select '00000000-0000-0000-0000-000000000000', id, 'authenticated', 'authenticated', id::text || '@example.invalid', '', now(),
      '{"provider":"email","providers":["email"]}', jsonb_build_object('full_name','Rollback QA','username','qa_'||substr(id::text,1,8)), now(), now()
    from (values (owner_id),(employee_id)) users(id);
  insert into public.organizations(id,name,created_by) values(org,'Usage delete QA',owner_id);
  insert into public.organization_memberships(organization_id,profile_id,role,status,approved_at,approved_by)
    values(org,owner_id,'super_admin','approved',now(),owner_id),(org,employee_id,'employee','approved',now(),owner_id);
  insert into public.projects(id,organization_id,name,site_name,location,start_date,created_by)
    values(site,org,'QA usage site','QA usage','QA',day,owner_id),(other_site,org,'QA other site','QA other','QA',day,owner_id);
  perform pg_temp.actor(owner_id);
  insert into public.project_memberships(organization_id,project_id,profile_id,status,granted_by,tracking_view_metric_ids,tracking_metric_ids)
    values(org,site,employee_id,'active',owner_id,array['daily-machinery-usage'],array[]::text[]);
  insert into public.machines(organization_id,project_id,name,type,meter_unit)
    values(org,site,'QA excavator','Excavator','Hours') returning id into first_machine;
  insert into public.machines(organization_id,project_id,name,type,meter_unit)
    values(org,site,'QA loader','Loader','Hours') returning id into second_machine;
  insert into public.machines(organization_id,project_id,name,type,meter_unit)
    values(org,other_site,'QA other loader','Loader','Hours') returning id into other_machine;
  insert into public.default_tracking_entries(organization_id,project_id,metric_id,definition,field_values,record_date)
    select org, target, 'daily-machinery-usage', private.default_template_snapshot(target,'daily-machinery-usage'),
      jsonb_build_object('date',day::text,'machineId',machine,'machineName',label,'status','Used','method','Direct entry','quantity','2.5','unit','Hours'), day
    from (values (site,first_machine,'QA excavator'),(site,second_machine,'QA loader'),(other_site,other_machine,'QA other loader')) machines(target,machine,label);
  insert into public.default_tracking_entries(organization_id,project_id,metric_id,definition,field_values,record_date)
    values(org,site,'daily-work-notes',private.default_template_snapshot(site,'daily-work-notes'),
      jsonb_build_object('date',day::text,'works','A saved diary note'),day);
  perform set_config('qa.owner',owner_id::text,true);
  perform set_config('qa.employee',employee_id::text,true);
  perform set_config('qa.site',site::text,true);
  perform set_config('qa.other_site',other_site::text,true);
end $$;
set local role authenticated;
do $$ declare
  owner_id uuid := current_setting('qa.owner')::uuid;
  employee_id uuid := current_setting('qa.employee')::uuid;
  site uuid := current_setting('qa.site')::uuid;
  other_site uuid := current_setting('qa.other_site')::uuid;
  target uuid;
  changed int;
begin
  perform pg_temp.actor(employee_id);
  select id into target from public.default_tracking_entries where project_id=site and field_values->>'machineName'='QA excavator';
  perform pg_temp.assert(target is not null, 'view-only access retains usage history');
  delete from public.default_tracking_entries where id=target;
  get diagnostics changed = row_count;
  perform pg_temp.assert(changed=0,'view-only employee cannot delete usage');
  perform pg_temp.actor(owner_id);
  update public.project_memberships set tracking_metric_ids=array['daily-machinery-usage'] where project_id=site and profile_id=employee_id;
  perform pg_temp.actor(employee_id);
  delete from public.default_tracking_entries where project_id=other_site and metric_id='daily-machinery-usage';
  get diagnostics changed = row_count;
  perform pg_temp.assert(changed=0,'daily usage edit does not grant access to another site');
  delete from public.default_tracking_entries where id=target and project_id=site;
  get diagnostics changed = row_count;
  perform pg_temp.assert(changed=1,'usage edit grant permits deleting the selected saved ID');
  perform pg_temp.actor(owner_id);
  perform pg_temp.assert((select count(*) from public.default_tracking_entries where project_id=site and metric_id='daily-machinery-usage')=1
    and (select count(*) from public.default_tracking_entries where project_id=other_site and metric_id='daily-machinery-usage')=1,
    'other machines on the same date and other sites keep their entries');
  perform pg_temp.actor(employee_id);
  delete from public.default_tracking_entries where project_id=site and metric_id='daily-work-notes';
  get diagnostics changed = row_count;
  perform pg_temp.assert(changed=0,'a usage edit grant does not allow Work Diary deletion');
  perform pg_temp.actor(owner_id);
  delete from public.default_tracking_entries where project_id=site and metric_id='daily-work-notes';
  get diagnostics changed = row_count;
  perform pg_temp.assert(changed=1,'a site owner can delete the selected diary record');
end $$;
reset role;
rollback;
select 'PASS: Machinery Usage deletes respect site and metric grants' as result;
