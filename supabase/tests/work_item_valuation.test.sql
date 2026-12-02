-- Disposable local-only fixture. All users, sites, grants and rates roll back.
\set ON_ERROR_STOP on
begin;
create function pg_temp.assert(ok boolean, message text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'FAIL: %', message; end if;
  raise notice 'PASS: %', message; end $$;
create function pg_temp.rejects(command text, expected_state text) returns void language plpgsql as $$
declare actual text;
begin
  begin execute command; exception when others then get stacked diagnostics actual=returned_sqlstate; end;
  perform pg_temp.assert(actual=expected_state, command || ' should reject with ' || expected_state);
end $$;
select gen_random_uuid() owner, gen_random_uuid() employee_a, gen_random_uuid() employee_b,
  gen_random_uuid() org, gen_random_uuid() site_a, gen_random_uuid() site_b,
  gen_random_uuid() item_a, gen_random_uuid() item_b \gset
insert into auth.users(id,email,raw_user_meta_data) values
  (:'owner','rate-owner-'||:'owner'||'@example.invalid','{"full_name":"Rate owner"}'),
  (:'employee_a','rate-a-'||:'employee_a'||'@example.invalid','{"full_name":"Rate employee A"}'),
  (:'employee_b','rate-b-'||:'employee_b'||'@example.invalid','{"full_name":"Rate employee B"}');
insert into public.organizations(id,name) values(:'org','Local rate fixture');
insert into public.organization_memberships(organization_id,profile_id,role,status) values
  (:'org',:'owner','super_admin','approved'),(:'org',:'employee_a','employee','approved'),
  (:'org',:'employee_b','employee','approved');
insert into public.projects(id,organization_id,name,site_name,location,start_date) values
  (:'site_a',:'org','Rate fixture A','A','Local',current_date),
  (:'site_b',:'org','Rate fixture B','B','Local',current_date);
select set_config('request.jwt.claims',jsonb_build_object('sub',:'owner','role','authenticated')::text,true);
\set work_fields '[{"id":"work_sheet_quantity","name":"Quantity executed","dataType":"number","unit":"m³","required":true,"showOnDashboard":false},{"id":"work_sheet_remarks","name":"Remarks","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"work_sheet_removed","name":"Removed","dataType":"yes_no","unit":"","required":false,"showOnDashboard":false}]'
set local role authenticated;
select public.create_work_item_with_rate(:'site_a',:'item_a','Earthwork','',:'work_fields',
  'Daily Work','active','create',null,null,'activity','m³',25);
select public.create_work_item_with_rate(:'site_b',:'item_b','Earthwork B','',:'work_fields',
  'Daily Work','active','create',null,null,'activity','m³',50);
insert into public.project_memberships(organization_id,project_id,profile_id,status,
  tracking_view_metric_ids,tracking_metric_ids) values
  (:'org',:'site_a',:'employee_a','active',array['work-sheet-all','work'],array['work-sheet-all']),
  (:'org',:'site_a',:'employee_b','active',array['custom:'||:'item_a'],'{}'),
  (:'org',:'site_b',:'employee_a','active',array['custom:'||:'item_b'],'{}');
select pg_temp.assert((select count(*)=1 from public.work_item_rate_events where definition_id=:'item_a'),
  'owner created one site-specific rate');
select set_config('request.jwt.claims',jsonb_build_object('sub',:'employee_a','role','authenticated')::text,true);
select pg_temp.assert((select count(*)=0 from public.work_item_rate_events),
  'employee A defaults to no rates even with both metric view grants');
select pg_temp.rejects(format('select public.set_work_item_rate(%L,%L,%L,30)',:'site_a',:'item_a','m³'),'42501');
update public.project_memberships set view_work_values=true where project_id=:'site_a' and profile_id=:'employee_a';
select pg_temp.assert((select view_work_values=false from public.project_memberships
  where project_id=:'site_a' and profile_id=:'employee_a'), 'employee cannot grant self');
select set_config('request.jwt.claims',jsonb_build_object('sub',:'owner','role','authenticated')::text,true);
select pg_temp.rejects(format('update public.project_memberships set view_work_values=true where project_id=%L and profile_id=%L',
  :'site_a',:'employee_a'),'23514');
select id co_admin_membership from public.organization_memberships where organization_id=:'org' and profile_id=:'employee_a' \gset
select public.set_employee_summary_access(:'co_admin_membership',true);
update public.project_memberships set view_work_values=true where project_id=:'site_a' and profile_id=:'employee_a';
select set_config('request.jwt.claims',jsonb_build_object('sub',:'employee_a','role','authenticated')::text,true);
select pg_temp.assert((select count(*)=1 from public.work_item_rate_events),
  'Co-admin A sees only the explicitly granted site rate');
select pg_temp.assert((select rate=25 from public.work_item_rate_events where definition_id=:'item_a'),
  'Co-admin A sees the correct value');
select pg_temp.rejects(format('select public.set_work_item_rate(%L,%L,%L,30)',:'site_a',:'item_a','m³'),'42501');
select set_config('request.jwt.claims',jsonb_build_object('sub',:'owner','role','authenticated')::text,true);
select public.set_employee_summary_access(:'co_admin_membership',false);
select set_config('request.jwt.claims',jsonb_build_object('sub',:'employee_a','role','authenticated')::text,true);
select pg_temp.assert((select view_work_values from public.project_memberships where project_id=:'site_a' and profile_id=:'employee_a'),
  'demotion preserves the legacy flag for the fixture');
select pg_temp.assert((select count(*)=0 from public.work_item_rate_events),
  'Employee A cannot read rates with the legacy flag and whole Work Sheet edit access');
insert into public.custom_tracking_entries(organization_id,project_id,definition_id,record_date,parameter_values)
  values (:'org',:'site_a',:'item_a',timezone('Asia/Kolkata',now())::date,'{"work_sheet_quantity":"3","work_sheet_remarks":"QA quantity"}');
select pg_temp.assert((select count(*)=1 from public.custom_tracking_entries
  where definition_id=:'item_a' and parameter_values->>'work_sheet_quantity'='3'),
  'Employee A can still save and read work quantities');
select set_config('request.jwt.claims',jsonb_build_object('sub',:'employee_b','role','authenticated')::text,true);
select pg_temp.assert((select count(*)=0 from public.work_item_rate_events),
  'employee B remains quantity-only on the same site');
select set_config('request.jwt.claims',jsonb_build_object('sub',:'owner','role','authenticated')::text,true);
update public.project_memberships set view_work_values=false where project_id=:'site_a' and profile_id=:'employee_a';
select set_config('request.jwt.claims',jsonb_build_object('sub',:'employee_a','role','authenticated')::text,true);
select pg_temp.assert((select count(*)=0 from public.work_item_rate_events),
  'revocation immediately blocks the direct rate query');
select pg_temp.rejects(format(
  'select public.save_work_item_with_rate(%L,%L,%L,%L,%L,%L,%L,%L,null,null,%L,%L,30)',
  :'site_a',:'item_a','Unauthorized edit','',:'work_fields','Daily Work','active','edit','activity','m³'),'42501');
select set_config('request.jwt.claims',jsonb_build_object('sub',:'owner','role','authenticated')::text,true);
select updated_at metric_revision from public.custom_tracking_definitions where id=:'item_a' \gset
select updated_at workspace_revision from public.project_tracking_workspaces where project_id=:'site_a' \gset
select pg_temp.rejects(format(
  'select public.save_work_item_with_rate(%L,%L,%L,%L,%L,%L,%L,%L,%L,%L,%L,%L,-1)',
  :'site_a',:'item_a','Failed edit','',:'work_fields','Daily Work','active','edit',
  :'metric_revision',:'workspace_revision','activity','m³'),'23514');
select pg_temp.assert(
  (select name='Earthwork' and updated_at=:'metric_revision'::timestamptz from public.custom_tracking_definitions where id=:'item_a'),
  'invalid rate rolls back the item edit');
select pg_temp.assert((select count(*)=1 from public.work_item_rate_events where definition_id=:'item_a'),
  'failed edit adds no rate event');
select public.save_work_item_with_rate(:'site_a',:'item_a','Renamed work','',:'work_fields',
  'Daily Work','active','edit',:'metric_revision',:'workspace_revision','activity','m³',0);
select pg_temp.assert((select name='Renamed work' from public.custom_tracking_definitions where id=:'item_a'),
  'combined save updates the item name');
select pg_temp.assert((select array_agg(rate order by effective_at) = array[25,0]::numeric[]
  from public.work_item_rate_events where definition_id=:'item_a'), 'combined save retains the previous rate and records a valid zero');
reset role;
rollback;
