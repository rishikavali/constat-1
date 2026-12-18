-- Disposable fixture data only, with rollback covering every record/configuration change.
begin;
\ir fixtures/current-tracking-editor.psql
\ir fixtures/paid-workspaces.psql
select set_config('constat.test_site',p.id::text,true),set_config('constat.test_org',p.organization_id::text,true),set_config('constat.test_owner',p.created_by::text,true),set_config('request.jwt.claims',jsonb_build_object('sub',p.created_by,'role','authenticated')::text,true)
from public.projects p where p.name='Local QA primary site';
do $$ declare actor uuid:=gen_random_uuid();site uuid:=current_setting('constat.test_site')::uuid;org uuid:=current_setting('constat.test_org')::uuid;owner_id uuid:=current_setting('constat.test_owner')::uuid;begin
 perform set_config('constat.test_employee',actor::text,true);
 insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values('00000000-0000-0000-0000-000000000000',actor,'authenticated','authenticated',actor::text||'@example.invalid','',now(),'{"provider":"email","providers":["email"]}',jsonb_build_object('full_name','Rollback custom versioning','username','version_'||substr(actor::text,1,8)),now(),now());
 insert into public.organization_memberships(organization_id,profile_id,role,status,approved_at,approved_by) values(org,actor,'employee','approved',now(),owner_id);
 insert into public.project_memberships(organization_id,project_id,profile_id,status,granted_by) values(org,site,actor,'active',owner_id);
end $$;
set local role authenticated;
do $$
#variable_conflict use_column
declare site uuid:=current_setting('constat.test_site')::uuid;org uuid:=current_setting('constat.test_org')::uuid;owner_id uuid:=current_setting('constat.test_owner')::uuid;metric uuid:=gen_random_uuid();legacy uuid:=gen_random_uuid();bags uuid;kg uuid;typed uuid;yes_no uuid;r jsonb;v1 jsonb;v2 jsonb;v5 jsonb;plan jsonb;history jsonb;params jsonb;changed_rows integer;other_hash text;day date:=(now() at time zone 'Asia/Kolkata')::date;
begin
 select md5(coalesce(string_agg(to_jsonb(d)::text,',' order by id),'')) into other_hash from public.custom_tracking_definitions d where project_id<>site;
 params:='[{"id":"quantity","name":"Quantity","dataType":"number","unit":"bags","required":true,"showOnDashboard":true},{"id":"notes","name":"Notes","dataType":"text","unit":"","required":false,"showOnDashboard":false}]';
 r:=pg_temp.save_metric(site,metric,'Rollback versioning','',params,'Materials');
 if r->'definition'->>'configuration_version'<>'1' then raise exception 'Initial version incorrect';end if;
 v1:=r->'definition'->'configuration_versions'->0;
 insert into public.custom_tracking_entries(organization_id,project_id,definition_id,record_date,parameter_values) values(org,site,metric,day,'{"quantity":"20"}') returning id into bags;
 params:='[{"id":"notes","name":"Notes","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"quantity","name":"Mass","dataType":"number","unit":"kg","required":true,"showOnDashboard":true}]';
 r:=pg_temp.save_metric(site,metric,'Rollback versioning','',params,'Accounts');v2:=r->'definition'->'configuration_versions'->1;
 if r->'definition'->>'configuration_version'<>'2' or v2->'parameters'->0->>'id'<>'notes' then raise exception 'Unit/order/required version failed';end if;
 update public.custom_tracking_entries set parameter_values='{"quantity":"21"}' where id=bags;
 if (select definition_snapshot from public.custom_tracking_entries where id=bags)<>v1 then raise exception 'Historical bags definition changed';end if;
 begin insert into public.custom_tracking_entries(organization_id,project_id,definition_id,record_date,parameter_values) values(org,site,metric,day,'{"quantity":"0"}');raise exception 'New required field ignored';exception when check_violation then null;end;
 insert into public.custom_tracking_entries(organization_id,project_id,definition_id,record_date,parameter_values) values(org,site,metric,day,'{"quantity":"0","notes":"New zero"}') returning id into kg;
 params:='[{"id":"quantity","name":"Crew note","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"notes","name":"Notes","dataType":"text","unit":"","required":true,"showOnDashboard":false}]';
 perform pg_temp.save_metric(site,metric,'Rollback versioning','',params,'Accounts');
 insert into public.custom_tracking_entries(organization_id,project_id,definition_id,record_date,parameter_values) values(org,site,metric,day,'{"quantity":"Many","notes":"Text version"}');
 update public.custom_tracking_entries set parameter_values='{"quantity":"0","notes":"Corrected numeric version"}' where id=kg;
 begin update public.custom_tracking_entries set parameter_values=parameter_values||'{"quantity":"Text"}' where id=kg;raise exception 'Historical numeric validation ignored';exception when check_violation then null;end;
 params:='[{"id":"notes","name":"Notes","dataType":"text","unit":"","required":true,"showOnDashboard":false}]';
 perform pg_temp.save_metric(site,metric,'Rollback versioning','',params,'Accounts');
 if (select parameter_values->>'quantity' from public.custom_tracking_entries where id=bags)<>'21' or (select definition_snapshot->'parameters'->0->>'unit' from public.custom_tracking_entries where id=bags)<>'bags' or (select definition_snapshot from public.custom_tracking_entries where id=kg)<>v2 then raise exception 'Removed field history or units lost';end if;
 params:='[{"id":"ready","name":"Ready","dataType":"yes_no","unit":"","required":true,"showOnDashboard":false},{"id":"day","name":"Day","dataType":"date","unit":"","required":false,"showOnDashboard":false}]';
 r:=pg_temp.save_metric(site,metric,'Rollback versioning','',params,'Accounts');v5:=r->'definition'->'configuration_versions'->4;
 insert into public.custom_tracking_entries(organization_id,project_id,definition_id,record_date,parameter_values) values(org,site,metric,day,'{"ready":"No","day":"2026-10-14"}') returning id into yes_no;
 params:='[{"id":"ready","name":"Count","dataType":"number","unit":"people","required":true,"showOnDashboard":true}]';
 r:=pg_temp.save_metric(site,metric,'Rollback versioning','',params,'Accounts');history:=r->'definition'->'configuration_versions';
 if r->'definition'->>'configuration_version'<>'6' or jsonb_array_length(history)<>6 then raise exception 'Version history incomplete';end if;
 update public.custom_tracking_entries set parameter_values='{"ready":"Yes","day":"2026-10-15"}' where id=yes_no;
 begin update public.custom_tracking_entries set parameter_values='{"ready":"Maybe"}' where id=yes_no;raise exception 'Historical yes/no validation ignored';exception when check_violation then null;end;
 begin update public.custom_tracking_entries set parameter_values='{"ready":"Yes","day":"2026-02-30"}' where id=yes_no;raise exception 'Historical date validation ignored';exception when check_violation then null;end;
 begin update public.custom_tracking_entries set definition_snapshot=v5 where id=bags;raise exception 'Snapshot graft accepted';exception when check_violation then null;end;
 begin insert into public.custom_tracking_entries(organization_id,project_id,definition_id,record_date,definition_snapshot,parameter_values) values(org,site,metric,day,v1,'{"quantity":"22"}');raise exception 'Stale new form accepted';exception when check_violation then null;end;
 update public.custom_tracking_definitions set configuration_version=999,configuration_versions='[]' where id=metric;
 if (select configuration_versions from public.custom_tracking_definitions where id=metric)<>history or (select configuration_version from public.custom_tracking_definitions where id=metric)<>6 then raise exception 'History can be rewritten';end if;
 -- Original typed values remain numeric and editable when expanded to a text template.
 insert into public.custom_tracking_definitions(id,organization_id,project_id,name,data_type,unit,show_on_dashboard,status) values(legacy,org,site,'Rollback legacy hours','number','hours',true,'active');
 insert into public.custom_tracking_entries(organization_id,project_id,definition_id,record_date,number_value) values(org,site,legacy,day,6.5) returning id into typed;
 params:='[{"id":"value","name":"State","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"notes","name":"Notes","dataType":"text","unit":"","required":true,"showOnDashboard":false}]';
 perform pg_temp.save_metric(site,legacy,'Rollback legacy hours','',params,'Accounts');
 update public.custom_tracking_entries set number_value=7.5 where id=typed;
 if (select definition_snapshot->>'unit' from public.custom_tracking_entries where id=typed)<>'hours' or (select number_value from public.custom_tracking_entries where id=typed)<>7.5 then raise exception 'Typed history was reinterpreted';end if;
 -- Approved staff need explicit metric entry grants; configuration remains owner-only.
 update public.project_memberships set tracking_metric_ids=array['custom:'||metric,'custom:'||legacy],tracking_view_metric_ids=array['custom:'||metric,'custom:'||legacy] where project_id=site and profile_id=current_setting('constat.test_employee')::uuid;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('constat.test_employee')::uuid,'role','authenticated')::text,true);
 update public.custom_tracking_entries set parameter_values='{"quantity":"22"}' where id=bags;
 insert into public.custom_tracking_entries(organization_id,project_id,definition_id,record_date,parameter_values) values(org,site,metric,day,'{"ready":"0"}');
 update public.custom_tracking_definitions set name='Forbidden' where id=metric;get diagnostics changed_rows=row_count;if changed_rows<>0 then raise exception 'Employee configured metric';end if;
 begin perform pg_temp.save_metric(site,metric,'Forbidden','',params,'Accounts');raise exception 'Employee configured via RPC';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',gen_random_uuid(),'role','authenticated')::text,true);
 if exists(select 1 from public.custom_tracking_entries where definition_id=metric) then raise exception 'Unrelated identity reads history';end if;
 begin insert into public.custom_tracking_entries(organization_id,project_id,definition_id,record_date,parameter_values) values(org,site,metric,day,'{"ready":"0"}');raise exception 'Unrelated identity writes';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
 if (select md5(coalesce(string_agg(to_jsonb(d)::text,',' order by id),'')) from public.custom_tracking_definitions d where project_id<>site)<>other_hash then raise exception 'Other site configuration changed';end if;
 -- Scoped deletion previews include versioned records; this purges only generated fixtures.
 update public.project_tracking_workspaces set custom_items=(select jsonb_agg(case when item->>'definitionId'=metric::text then item||'{"hidden":true}'::jsonb else item end) from jsonb_array_elements(custom_items) item) where project_id=site;
 plan:=private.tracking_deletion_plan(site,'metric','custom:'||metric::text);
 if plan->>'recordCount'<>'5' then raise exception 'Versioned deletion preview incomplete';end if;
 perform private.permanently_delete_tracking(site,'metric','custom:'||metric::text,plan->>'signature',true);
 if exists(select 1 from public.custom_tracking_entries where definition_id=metric) then raise exception 'Generated fixture history not purged';end if;
end $$;
reset role;
rollback;
select true as passed,'Custom versions, all field types, original typed values, required flags, immutability, stale forms, permissions, isolation and scoped deletion; all temporary changes rolled back' as coverage;
