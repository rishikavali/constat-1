-- Focused activity regression. All fixture identities, grants, settings and
-- records are transaction-local and roll back together, including on error.
-- Compare the same snapshot so concurrent fixtures cannot change the fingerprints.
begin isolation level repeatable read;
\ir fixtures/current-tracking-editor.psql
\ir fixtures/paid-workspaces.psql
create function pg_temp.assert(ok boolean, message text) returns void language plpgsql as $$ begin
 if ok is distinct from true then raise exception 'FAIL: %',message; end if;
end $$;
create function pg_temp.actor(id uuid) returns void language plpgsql as $$ begin
 perform set_config('request.jwt.claim.sub',id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',id,'role','authenticated')::text,true);
end $$;
create function pg_temp.denied(statement text) returns void language plpgsql as $$ begin
 begin execute statement; exception when insufficient_privilege then return; end;
 raise exception 'FAIL: unauthorized write succeeded';
end $$;
select set_config('fixture.site',id::text,true),set_config('fixture.org',organization_id::text,true),set_config('fixture.owner',created_by::text,true)
 from public.projects where name='Local QA primary site';
select set_config('fixture.other',id::text,true),set_config('fixture.other_org',organization_id::text,true),set_config('fixture.other_owner',created_by::text,true)
 from public.projects where name='Local QA other company site';
select pg_temp.assert(private.payment_mode()='test','Test Mode required');
select pg_temp.assert(private.billing_project_covered(current_setting('fixture.site')::uuid),'existing paid fixture required');
create temp table history_before as select
 (select md5(coalesce(string_agg(to_jsonb(w)::text,',' order by id),'')) from public.work_logs w) logs,
 (select md5(coalesce(string_agg(to_jsonb(w)::text,',' order by id),'')) from public.work_activities w) activities,
 (select md5(coalesce(string_agg(to_jsonb(w)::text,',' order by id),'')) from public.material_transactions w) materials,
 (select md5(coalesce(string_agg(to_jsonb(w)::text,',' order by project_id),'')) from public.project_tracking_workspaces w where project_id<>current_setting('fixture.site')::uuid) other_settings;
do $$ declare actor uuid:=gen_random_uuid(); begin
 perform set_config('fixture.employee',actor::text,true);
 insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
 values('00000000-0000-0000-0000-000000000000',actor,'authenticated','authenticated',actor::text||'@example.invalid','',now(),'{"provider":"email","providers":["email"]}',jsonb_build_object('full_name','Rollback activity access','username','activity_'||substr(actor::text,1,8)),now(),now());
 insert into public.organization_memberships(organization_id,profile_id,role,status,approved_at,approved_by) values(current_setting('fixture.org')::uuid,actor,'employee','approved',now(),current_setting('fixture.owner')::uuid);
 insert into public.project_memberships(organization_id,project_id,profile_id,status,granted_by) values(current_setting('fixture.org')::uuid,current_setting('fixture.site')::uuid,actor,'active',current_setting('fixture.owner')::uuid);
end $$;
select pg_temp.actor(current_setting('fixture.owner')::uuid);
set local role authenticated;
do $$ declare
 site uuid:=current_setting('fixture.site')::uuid; org uuid:=current_setting('fixture.org')::uuid; employee uuid:=current_setting('fixture.employee')::uuid;
 earth uuid:=gen_random_uuid(); blast uuid:=gen_random_uuid(); entry_id uuid; old_snapshot jsonb;
 params jsonb:='[{"id":"quantity","name":"Quantity","dataType":"number","unit":"m³","required":true,"showOnDashboard":true}]';
 settings jsonb; changed integer;
begin
 insert into public.project_tracking_workspaces(id,organization_id,project_id,defaults_version) values(site,org,site,2) on conflict(project_id) do nothing;
 select to_jsonb(w) into settings from public.project_tracking_workspaces w where project_id=site;
 perform pg_temp.save_metric(site,earth,'Rollback earthwork '||earth,'',params,'Daily Work');
 perform pg_temp.save_metric(site,blast,'Rollback blasting '||blast,'',params,'Daily Work');
 perform pg_temp.assert((select count(*)=2 from public.custom_tracking_definitions where id in(earth,blast) and project_id=site),'independent activity definitions saved');
 perform pg_temp.assert((select count(*)=2 from public.project_tracking_workspaces w,jsonb_array_elements(w.custom_items) item where w.project_id=site and item->>'group'='Daily Work' and item->>'definitionId' in(earth::text,blast::text)),'activity placements saved');
 perform pg_temp.assert((select (to_jsonb(w)-array['custom_items','updated_at','updated_by'])=(settings-array['custom_items','updated_at','updated_by']) from public.project_tracking_workspaces w where project_id=site),'original settings preserved');
 insert into public.custom_tracking_entries(organization_id,project_id,definition_id,record_date,parameter_values) values(org,site,earth,(timezone('Asia/Kolkata',now())::date-1),'{"quantity":"20"}') returning id,definition_snapshot into entry_id,old_snapshot;
 insert into public.custom_tracking_entries(organization_id,project_id,definition_id,record_date,parameter_values) values(org,site,earth,timezone('Asia/Kolkata',now())::date,'{"quantity":"10"}'),(org,site,blast,timezone('Asia/Kolkata',now())::date,'{"quantity":"0"}');
 perform pg_temp.assert((select count(*)=2 from public.custom_tracking_entries where definition_id=earth),'multiple dated entries');
 perform pg_temp.assert((select count(*)=1 and sum((parameter_values->>'quantity')::numeric)=0 from public.custom_tracking_entries where definition_id=blast),'independent zero entry');
 perform pg_temp.save_metric(site,earth,'Rollback earthwork '||earth,'',replace(params::text,'m³','kg')::jsonb||'[{"id":"notes","name":"Notes","dataType":"text","unit":"","required":true,"showOnDashboard":false}]','Daily Work');
 update public.custom_tracking_entries set parameter_values='{"quantity":"21"}' where id=entry_id;
 perform pg_temp.assert((select definition_snapshot=old_snapshot from public.custom_tracking_entries where id=entry_id),'original fields and units retained for edits');
 -- Assign only one activity. A second activity never inherits entry permission.
 update public.project_memberships set tracking_metric_ids=array['custom:'||earth],tracking_view_metric_ids=array['custom:'||earth] where project_id=site and profile_id=employee;
 perform pg_temp.actor(employee);
 update public.custom_tracking_entries set parameter_values='{"quantity":"22"}' where id=entry_id;
 perform pg_temp.denied(format('insert into public.custom_tracking_entries(organization_id,project_id,definition_id,record_date,parameter_values) values(%L,%L,%L,timezone(''Asia/Kolkata'',now())::date,''{"quantity":"1"}'')',org,site,blast));
 perform pg_temp.denied(format('select pg_temp.save_metric(%L,%L,''Forbidden'','''',%L::jsonb,''Daily Work'')',site,earth,params));
 perform pg_temp.actor(current_setting('fixture.owner')::uuid);
 update public.project_memberships set tracking_metric_ids='{}' where project_id=site and profile_id=employee;
 perform pg_temp.actor(employee);
 perform pg_temp.denied(format('update public.custom_tracking_entries set parameter_values=''{"quantity":"23"}'' where id=%L',entry_id));
 perform pg_temp.assert(exists(select 1 from public.custom_tracking_entries where id=entry_id),'history available after revocation');
 perform pg_temp.assert(not private.can_enter_tracking_metric(current_setting('fixture.other')::uuid,'custom:'||earth),'site isolation');
 perform pg_temp.actor(current_setting('fixture.other_owner')::uuid);
 perform pg_temp.assert(not exists(select 1 from public.custom_tracking_entries where id=entry_id),'company isolation');
 perform pg_temp.denied(format('select pg_temp.save_metric(%L,%L,''Forbidden'','''',%L::jsonb,''Daily Work'')',site,earth,params));
end $$;
reset role;
select pg_temp.assert((select logs=(select md5(coalesce(string_agg(to_jsonb(w)::text,',' order by id),'')) from public.work_logs w)
 and activities=(select md5(coalesce(string_agg(to_jsonb(w)::text,',' order by id),'')) from public.work_activities w)
 and materials=(select md5(coalesce(string_agg(to_jsonb(w)::text,',' order by id),'')) from public.material_transactions w)
 and other_settings=(select md5(coalesce(string_agg(to_jsonb(w)::text,',' order by project_id),'')) from public.project_tracking_workspaces w where project_id<>current_setting('fixture.site')::uuid) from history_before),'history, materials and other-site settings preserved');
rollback;
select true as passed, 'Two activities, independent dated entries, versioned editing, grants/revocation, isolation, original history and material stock preserved; all temporary changes rolled back' as coverage;
