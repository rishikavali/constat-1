begin;
\ir fixtures/current-tracking-editor.psql

create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(24);

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  (
    '00000000-0000-0000-0000-000000000000',
    '51000000-0000-0000-0000-000000000001',
    'authenticated', 'authenticated', 'phase5-alpha@example.test', '', now(),
    '{"provider":"email","providers":["email"]}',
    '{"full_name":"Phase Five Alpha","username":"phase5_alpha"}', now(), now()
  ),
  (
    '00000000-0000-0000-0000-000000000000',
    '51000000-0000-0000-0000-000000000002',
    'authenticated', 'authenticated', 'phase5-bravo@example.test', '', now(),
    '{"provider":"email","providers":["email"]}',
    '{"full_name":"Phase Five Bravo","username":"phase5_bravo"}', now(), now()
  ),
  (
    '00000000-0000-0000-0000-000000000000',
    '51000000-0000-0000-0000-000000000003',
    'authenticated', 'authenticated', 'phase5-employee@example.test', '', now(),
    '{"provider":"email","providers":["email"]}',
    '{"full_name":"Phase Five Employee","username":"phase5_employee"}', now(), now()
  );

insert into public.organizations (id, name) values
  ('52000000-0000-0000-0000-000000000001', 'Phase Five Alpha'),
  ('52000000-0000-0000-0000-000000000002', 'Phase Five Bravo');

insert into public.organization_memberships (
  organization_id, profile_id, role, status, approved_at, approved_by
) values
  (
    '52000000-0000-0000-0000-000000000001',
    '51000000-0000-0000-0000-000000000001',
    'super_admin', 'approved', now(), '51000000-0000-0000-0000-000000000001'
  ),
  (
    '52000000-0000-0000-0000-000000000002',
    '51000000-0000-0000-0000-000000000002',
    'super_admin', 'approved', now(), '51000000-0000-0000-0000-000000000002'
  ),
  (
    '52000000-0000-0000-0000-000000000001',
    '51000000-0000-0000-0000-000000000003',
    'employee', 'approved', now(), '51000000-0000-0000-0000-000000000001'
  );

insert into public.projects (
  id, organization_id, name, site_name, location, start_date
) values
  (
    '53000000-0000-0000-0000-000000000001',
    '52000000-0000-0000-0000-000000000001',
    'Alpha Bridge', 'North bank', 'Pune', current_date
  ),
  (
    '53000000-0000-0000-0000-000000000002',
    '52000000-0000-0000-0000-000000000001',
    'Alpha Road', 'East section', 'Pune', current_date
  ),
  (
    '53000000-0000-0000-0000-000000000003',
    '52000000-0000-0000-0000-000000000002',
    'Bravo Canal', 'West section', 'Surat', current_date
  );

insert into public.project_memberships (
  organization_id, project_id, profile_id, status, granted_by
) values (
  '52000000-0000-0000-0000-000000000001',
  '53000000-0000-0000-0000-000000000001',
  '51000000-0000-0000-0000-000000000003',
  'active',
  '51000000-0000-0000-0000-000000000001'
);


select has_column('public','project_tracking_workspaces','tracking_groups','Site-owned group metadata exists');
select has_column('public','project_tracking_workspaces','hidden_groups','Group visibility is separate from metric visibility');
set local role authenticated;
select set_config('request.jwt.claim.sub','51000000-0000-0000-0000-000000000001',true);
select lives_ok($q$insert into public.project_tracking_workspaces(id,organization_id,project_id,tracking_groups) values
 ('53000000-0000-0000-0000-000000000001','52000000-0000-0000-0000-000000000001','53000000-0000-0000-0000-000000000001',
 '[{"id":"blasting-group","name":"Blasting","description":"Site blasting"}]')$q$,'Owner creates a group without any metric');
select is((select jsonb_array_length(custom_items) from public.project_tracking_workspaces),0,'Empty group does not create a metric');
select lives_ok($q$select pg_temp.save_metric('53000000-0000-0000-0000-000000000001','54000000-0000-0000-0000-000000000001',
 'Drilling','','[{"id":"holes","name":"Holes drilled","dataType":"number","unit":"holes","required":true,"showOnDashboard":true}]','blasting-group')$q$,'Drilling joins Blasting group');
select lives_ok($q$select pg_temp.save_metric('53000000-0000-0000-0000-000000000001','54000000-0000-0000-0000-000000000002',
 'Explosives','','[{"id":"kg","name":"Explosive quantity","dataType":"number","unit":"kg","required":true,"showOnDashboard":true}]','blasting-group')$q$,'Explosives joins the same group');
select is((select jsonb_array_length(tracking_groups) from public.project_tracking_workspaces),1,'Two metrics do not create duplicate groups');
select is((select jsonb_array_length(custom_items) from public.project_tracking_workspaces),2,'Both metrics have sidebar links');
select lives_ok($q$insert into public.custom_tracking_entries(id,organization_id,project_id,definition_id,record_date,parameter_values)
 values('55000000-0000-0000-0000-000000000001','52000000-0000-0000-0000-000000000001','53000000-0000-0000-0000-000000000001',
 '54000000-0000-0000-0000-000000000001',current_date,'{"holes":"0"}')$q$,'Grouped metric records a genuine zero');
select lives_ok($q$update public.project_tracking_workspaces set hidden_groups=array['blasting-group'],custom_items=jsonb_set(custom_items,'{1,hidden}','true')$q$,'Owner hides group and one metric');
select lives_ok($q$update public.project_tracking_workspaces set hidden_groups='{}'$q$,'Owner restores the group');
select is((select custom_items->1->>'hidden' from public.project_tracking_workspaces),'true','Group restoration keeps individual metric hidden');
select is((select parameter_values->>'holes' from public.custom_tracking_entries),'0','Group visibility changes keep records');
select throws_ok($q$update public.project_tracking_workspaces set tracking_groups='[]'$q$,'23514','Choose a custom metric and group belonging to this site.','Referenced groups cannot silently disappear');
select throws_ok($q$update public.project_tracking_workspaces set tracking_groups=tracking_groups || '[{"id":"another","name":" blasting "}]'$q$,
 '23514','Choose a unique tracking group name and ID.','Duplicate group names rejected');
select throws_ok($q$update public.project_tracking_workspaces set tracking_groups=tracking_groups || '[{"id":"another","name":"Machinery"}]'$q$,
 '23514','Choose a unique tracking group name and ID.','Default group names remain unambiguous');
select throws_ok($q$select pg_temp.save_metric('53000000-0000-0000-0000-000000000002','54000000-0000-0000-0000-000000000003',
 'Other','','[{"id":"n","name":"Number","dataType":"number","unit":"","required":true,"showOnDashboard":false}]','blasting-group')$q$,
 '23514','Choose a tracking group belonging to this site.','Group IDs cannot be used on another site');
select is((select count(*)::integer from public.custom_tracking_definitions),2,'Rejected placement creates no definition');
select lives_ok($q$select pg_temp.save_metric('53000000-0000-0000-0000-000000000001','54000000-0000-0000-0000-000000000003',
 'Pump hours','','[{"id":"n","name":"Hours","dataType":"number","unit":"hours","required":true,"showOnDashboard":false}]','Machinery')$q$,'Default group still accepts metrics');
select is((select custom_items->2->>'group' from public.project_tracking_workspaces),'Machinery','Default placement remains unchanged');
select set_config('request.jwt.claim.sub','51000000-0000-0000-0000-000000000003',true);
select throws_ok($q$select pg_temp.save_metric('53000000-0000-0000-0000-000000000001','54000000-0000-0000-0000-000000000004',
 'Employee metric','','[{"id":"n","name":"Number","dataType":"number","unit":"","required":true,"showOnDashboard":false}]','blasting-group')$q$,
 '42501','Only an approved Super Admin can configure tracking metrics.','Employees cannot configure grouped metrics');
select is((select count(*)::integer from public.project_tracking_workspaces),1,'Employee can view only the assigned site');
select throws_ok($q$insert into public.project_tracking_workspaces(id,organization_id,project_id) values
 ('53000000-0000-0000-0000-000000000002','52000000-0000-0000-0000-000000000001','53000000-0000-0000-0000-000000000002')$q$,
 '42501',null,'Employee cannot create groups for another site');
reset role;
select ok(not has_function_privilege('anon','public.save_tracking_metric(uuid,uuid,text,text,jsonb,text,public.active_status,text,timestamp with time zone,timestamp with time zone)','EXECUTE'),'No anonymous metric configuration');
select * from finish();
rollback;
