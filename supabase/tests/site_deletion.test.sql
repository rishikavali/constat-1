-- Newly generated disposable sites only. The entire test always rolls back.
begin;
\ir fixtures/current-tracking-editor.psql
\ir fixtures/paid-workspaces.psql
create function pg_temp.assert(ok boolean, message text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'FAIL: %',message; end if; end $$;
create temp table deletion_test_sites(id uuid primary key);
create temp table deletion_before as select id,to_jsonb(p) body from public.projects p;
select set_config('test.owner',created_by::text,true),set_config('test.org',organization_id::text,true)
from public.projects where name='Local QA primary site';
select set_config('test.other_owner',created_by::text,true) from public.projects where name='Local QA other company site';

do $$ declare site uuid; proof uuid; employee uuid; custom_id uuid:=gen_random_uuid(); result jsonb; scenario text; t text; empty_table boolean;
 owner_id uuid:=current_setting('test.owner')::uuid; org uuid:=current_setting('test.org')::uuid;
begin
 foreach scenario in array array['active','completed','unpaid'] loop
  insert into public.projects(organization_id,name,site_name,location,requires_payment,created_by,updated_by)
   values(org,'Deletion rollback '||scenario,'Deletion rollback fixture','Test',scenario='unpaid',owner_id,owner_id) returning id into site;
  insert into deletion_test_sites values(site);
  if scenario<>'unpaid' then
  insert into public.technical_employees(organization_id,project_id,name,designation) values(org,site,'Disposable employee','Test') returning id into employee;
  insert into public.technical_attendance(organization_id,project_id,record_date,employee_id,status) values(org,site,current_date,employee,'present');
  insert into public.labour_attendance(organization_id,project_id,record_date,labour_count) values(org,site,current_date,0);
  insert into public.material_transactions(organization_id,project_id,material,transaction_type,quantity,record_date) values(org,site,'cement','received',10,current_date),(org,site,'cement','consumed',2,current_date);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
  result:=pg_temp.save_metric(site,gen_random_uuid(),'Deletion custom','',
   '[{"id":"value","name":"Value","dataType":"number","unit":"m","required":true,"showOnDashboard":true}]','Daily Work');
  select id into custom_id from public.custom_tracking_definitions where project_id=site;
  insert into public.custom_tracking_entries(organization_id,project_id,definition_id,record_date,parameter_values) values(org,site,custom_id,current_date,'{"value":"4"}');
  begin
   delete from public.custom_tracking_definitions where id=custom_id;
   raise exception 'FAIL: ordinary deletion bypassed custom tracking history';
  exception when raise_exception then
   if sqlerrm <> 'Definitions with historical entries cannot be deleted.' then raise; end if;
  end;
  end if;
  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  if scenario='completed' then
   insert into public.project_completions(project_id,organization_id,completed_by,renewal_stops_at,payment_mode) values(site,org,owner_id,null,'test');
   update public.projects set status='completed' where id=site;
  end if;
  begin
   perform public.reserve_site_delete_attempt(site,current_setting('test.other_owner')::uuid);
   raise exception 'FAIL: other company owner accepted';
  exception when insufficient_privilege then null; end;
  proof:=public.reserve_site_delete_attempt(site,owner_id);
  begin
   perform public.site_deletion_step(site,owner_id,gen_random_uuid(),'begin');
   raise exception 'FAIL: missing proof accepted';
  exception when insufficient_privilege then null; end;
  begin
   perform public.site_deletion_step(site,owner_id,proof,'begin');
   raise exception 'FAIL: unverified proof accepted';
  exception when insufficient_privilege then null; end;
  perform public.site_deletion_step(site,owner_id,proof,'verify');
  result:=public.site_deletion_step(site,owner_id,proof,'begin');
  perform pg_temp.assert(result->>'deleted_at' is null,'not deleted before finalization');
  begin
   insert into public.labour_attendance(organization_id,project_id,record_date,labour_count) values(org,site,current_date+1,1);
   raise exception 'FAIL: pending deletion write accepted';
  exception when insufficient_privilege then null; end;
  begin
   update public.projects set status='active' where id=site;
   raise exception 'FAIL: deleted lifecycle can reopen';
  exception when insufficient_privilege then null; end;
  perform pg_temp.assert(not private.billing_project_covered(site),'pending deletion cannot be covered even for a free site');
  result:=public.site_deletion_step(site,owner_id,proof,'finish');
  perform pg_temp.assert(result->>'deleted_at' is not null,'finalized');
  perform pg_temp.assert(public.site_deletion_step(site,owner_id,proof,'begin')=result,'retry after a lost response is idempotent');
  foreach t in array array['technical_employees','technical_attendance','labour_attendance','material_transactions','custom_tracking_entries','custom_tracking_definitions','project_tracking_workspaces','default_tracking_entries','project_memberships'] loop
   execute format('select not exists(select 1 from public.%I where project_id=$1)',t) into empty_table using site;
   perform pg_temp.assert(empty_table,'operational records removed: '||t);
  end loop;
  perform pg_temp.assert(exists(select 1 from public.projects where id=site),'billing reference retained');
  perform pg_temp.assert(exists(select 1 from public.audit_events where project_id=site and table_name='site_deletions'),'audit retained');
  perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
  perform pg_temp.assert(not private.can_view_billing_project(site) and not private.can_access_project(site),'owner cannot access deleted operational site');
  begin perform public.project_renewal_status(site); raise exception 'FAIL: deleted site renewal allowed'; exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
 end loop;
end $$;

select pg_temp.assert(not has_function_privilege('authenticated','public.reserve_site_delete_attempt(uuid,uuid)','execute'),'browser cannot reserve password proofs');
select pg_temp.assert(not has_function_privilege('authenticated','public.site_deletion_step(uuid,uuid,uuid,text,text,text)','execute'),'browser cannot forge deletion or provider evidence');
select pg_temp.assert(not has_table_privilege('authenticated','private.site_purge_authorizations','insert'),'browser cannot bypass history guards');
do $$ declare site uuid:=(select id from deletion_test_sites limit 1); owner_id uuid:=current_setting('test.owner')::uuid; i integer; begin
 for i in 1..5 loop perform public.reserve_site_delete_attempt(site,owner_id); end loop;
 begin perform public.reserve_site_delete_attempt(site,owner_id); raise exception 'FAIL: rate limit bypassed';
 exception when raise_exception then if sqlerrm not like 'Too many password attempts.%' then raise; end if; end;
end $$;
select pg_temp.assert(not exists(select 1 from deletion_before b join public.projects p on p.id=b.id where to_jsonb(p)<>b.body),'all preexisting sites unchanged');
select 'PASS: disposable active/completed/unpaid deletion, password proof boundaries, rate limit, blocked writes/reopening, native/custom/history cleanup, audit retention, idempotency and isolation; rolled back' result;
rollback;
