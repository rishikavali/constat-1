begin;

create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(20);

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


insert into public.custom_tracking_definitions(id,organization_id,project_id,name,data_type,status) values
 ('54000000-0000-0000-0000-000000000001','52000000-0000-0000-0000-000000000001','53000000-0000-0000-0000-000000000001','Pump hours','number','active'),
 ('54000000-0000-0000-0000-000000000002','52000000-0000-0000-0000-000000000002','53000000-0000-0000-0000-000000000003','Other metric','number','active');
insert into public.custom_tracking_entries(organization_id,project_id,definition_id,record_date,number_value) values
 ('52000000-0000-0000-0000-000000000001','53000000-0000-0000-0000-000000000001','54000000-0000-0000-0000-000000000001',current_date,0);
insert into public.labour_attendance(organization_id,project_id,record_date,labour_count) values
 ('52000000-0000-0000-0000-000000000001','53000000-0000-0000-0000-000000000001',current_date,0);
select ok((select relrowsecurity from pg_class where oid='public.project_tracking_workspaces'::regclass),'RLS enabled');
select ok(not has_table_privilege('anon','public.project_tracking_workspaces','SELECT'),'anonymous reads denied');
select ok(not has_table_privilege('authenticated','public.project_tracking_workspaces','DELETE'),'settings cannot be hard deleted');
select set_config('request.jwt.claim.sub','51000000-0000-0000-0000-000000000001',true);
set local role authenticated;
select lives_ok($$insert into public.project_tracking_workspaces(id,organization_id,project_id,hidden_items,custom_items) values
 ('53000000-0000-0000-0000-000000000001','52000000-0000-0000-0000-000000000001','53000000-0000-0000-0000-000000000001',array['labour'],'[{"definitionId":"54000000-0000-0000-0000-000000000001","group":"Machinery"}]')$$,'owner can configure their site');
select lives_ok($$insert into public.project_tracking_workspaces(id,organization_id,project_id) values
 ('53000000-0000-0000-0000-000000000002','52000000-0000-0000-0000-000000000001','53000000-0000-0000-0000-000000000002')$$,'second site gets independent settings');
select is((select cardinality(hidden_items) from public.project_tracking_workspaces where id='53000000-0000-0000-0000-000000000002'),0,'other site defaults unchanged');
select throws_ok($$insert into public.project_tracking_workspaces(id,organization_id,project_id) values
 ('53000000-0000-0000-0000-000000000003','52000000-0000-0000-0000-000000000002','53000000-0000-0000-0000-000000000003')$$,'42501',null,'other company write denied');
select throws_ok($$update public.project_tracking_workspaces set hidden_items=array['unsupported'] where id='53000000-0000-0000-0000-000000000001'$$,'23514',null,'unsupported links rejected');
select throws_ok($$update public.project_tracking_workspaces set hidden_items=array['labour','labour'] where id='53000000-0000-0000-0000-000000000001'$$,'23514',null,'duplicate builtins rejected');
select throws_ok($$update public.project_tracking_workspaces set custom_items='[{"definitionId":"54000000-0000-0000-0000-000000000002","group":"Machinery"}]' where id='53000000-0000-0000-0000-000000000001'$$,'23514',null,'cross-site custom metric rejected');
select throws_ok($$update public.project_tracking_workspaces set custom_items='[{"definitionId":"54000000-0000-0000-0000-000000000001","group":"Made up"}]' where id='53000000-0000-0000-0000-000000000001'$$,'23514',null,'unsupported group rejected');
select is((select count(*) from public.labour_attendance),1::bigint,'hidden builtin history preserved including zero');
select lives_ok($$update public.project_tracking_workspaces set hidden_items='{}' where id='53000000-0000-0000-0000-000000000001'$$,'defaults restore builtin visibility');
select lives_ok($$update public.project_tracking_workspaces set hidden_items='{}' where id='53000000-0000-0000-0000-000000000001'$$,'repeating defaults is safe');
select is((select jsonb_array_length(custom_items) from public.project_tracking_workspaces where id='53000000-0000-0000-0000-000000000001'),1,'defaults preserve custom selection');
select is((select count(*) from public.custom_tracking_entries),1::bigint,'defaults preserve recorded custom zero');
select set_config('request.jwt.claim.sub','51000000-0000-0000-0000-000000000003',true);
select is((select count(*) from public.project_tracking_workspaces),1::bigint,'employee reads only assigned site');
with changed as (update public.project_tracking_workspaces set hidden_items=array['work'] returning id) select is((select count(*) from changed),0::bigint,'employee updates denied');
select throws_ok($$insert into public.project_tracking_workspaces(id,organization_id,project_id) values
 ('53000000-0000-0000-0000-000000000002','52000000-0000-0000-0000-000000000001','53000000-0000-0000-0000-000000000002')$$,'42501',null,'employee cannot insert settings');
select set_config('request.jwt.claim.sub','51000000-0000-0000-0000-000000000002',true);
select is((select count(*) from public.project_tracking_workspaces),0::bigint,'other company cannot read settings');
reset role;
select * from finish();
rollback;
