begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(30);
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
select set_config('request.jwt.claim.sub','51000000-0000-0000-0000-000000000001',true);
set local role authenticated;
select lives_ok($$select public.save_tracking_metric('53000000-0000-0000-0000-000000000001','54000000-0000-0000-0000-000000000001', 'Blasting','Site blasting',
'[{"id":"location","name":"Location","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"holes","name":"Holes","dataType":"number","unit":"holes","required":true,"showOnDashboard":true},{"id":"approval","name":"Approval","dataType":"yes_no","unit":"","required":true,"showOnDashboard":false},{"id":"blast_date","name":"Blast date","dataType":"date","unit":"","required":false,"showOnDashboard":false},{"id":"notes","name":"Notes","dataType":"text","unit":"","required":false,"showOnDashboard":false}]','Site Operations')$$,'owner atomically adds typed metric');
select is((select count(*) from public.custom_tracking_definitions),1::bigint,'one definition');
select is((select jsonb_array_length(custom_items) from public.project_tracking_workspaces),1,'one sidebar link');
select lives_ok($$select public.save_tracking_metric('53000000-0000-0000-0000-000000000001','54000000-0000-0000-0000-000000000001', 'Blasting','Site blasting',(select parameters from public.custom_tracking_definitions where id='54000000-0000-0000-0000-000000000001'),'Machinery')$$,'repeated configuration does not duplicate');
select is((select custom_items->0->>'group' from public.project_tracking_workspaces),'Machinery','configured group saved');
select throws_ok($$select public.save_tracking_metric('53000000-0000-0000-0000-000000000003','54000000-0000-0000-0000-000000000002','Other','', '[]','Materials')$$,'42501',null,'cross-company configuration denied');
select throws_ok($$select public.save_tracking_metric('53000000-0000-0000-0000-000000000002','54000000-0000-0000-0000-000000000001','Moved','',(select parameters from public.custom_tracking_definitions where id='54000000-0000-0000-0000-000000000001'),'Materials')$$,'23514',null,'metric cannot move between same-company sites');
select throws_ok($$select public.save_tracking_metric('53000000-0000-0000-0000-000000000001','54000000-0000-0000-0000-000000000002','Invalid','', '[{"id":"x","name":"X","dataType":"text","unit":"kg","required":true,"showOnDashboard":false}]','Materials')$$,'23514',null,'bad parameter metadata rejected atomically');
select is((select count(*) from public.custom_tracking_definitions),1::bigint,'failed configuration leaves no duplicate');
select set_config('request.jwt.claim.sub','51000000-0000-0000-0000-000000000003',true);
select throws_ok($$select public.save_tracking_metric('53000000-0000-0000-0000-000000000001','54000000-0000-0000-0000-000000000001','Blasting','', '[]','Materials')$$,'42501',null,'employee cannot configure');
select lives_ok($$insert into public.custom_tracking_entries(id,organization_id,project_id,definition_id,record_date,parameter_values) values
('55000000-0000-0000-0000-000000000001','52000000-0000-0000-0000-000000000001','53000000-0000-0000-0000-000000000001','54000000-0000-0000-0000-000000000001','2026-10-12','{"location":"North","holes":"0","approval":"No","blast_date":"2026-10-12"}')$$,'assigned employee can record zero and No');
select lives_ok($$insert into public.custom_tracking_entries(organization_id,project_id,definition_id,record_date,parameter_values) values
('52000000-0000-0000-0000-000000000001','53000000-0000-0000-0000-000000000001','54000000-0000-0000-0000-000000000001','2026-10-12','{"location":"South","holes":"3","approval":"Yes"}')$$,'several records per day and missing optional fields allowed');
select throws_ok($$insert into public.custom_tracking_entries(organization_id,project_id,definition_id,record_date,parameter_values) values
('52000000-0000-0000-0000-000000000001','53000000-0000-0000-0000-000000000001','54000000-0000-0000-0000-000000000001','2026-10-12','{"holes":"2","approval":"No"}')$$,'23514',null,'required field enforced');
select throws_ok($$update public.custom_tracking_entries set parameter_values=parameter_values||'{"holes":"NaN"}' where id='55000000-0000-0000-0000-000000000001'$$,'23514',null,'invalid number rejected');
select throws_ok($$update public.custom_tracking_entries set parameter_values=parameter_values||'{"approval":"false"}' where id='55000000-0000-0000-0000-000000000001'$$,'23514',null,'invalid yes/no rejected');
select throws_ok($$update public.custom_tracking_entries set parameter_values=parameter_values||'{"unexpected":"x"}' where id='55000000-0000-0000-0000-000000000001'$$,'23514',null,'unknown parameter rejected');
select set_config('request.jwt.claim.sub','51000000-0000-0000-0000-000000000001',true);
select throws_ok($$update public.custom_tracking_entries set parameter_values=parameter_values||'{"blast_date":"2026-02-30"}' where id='55000000-0000-0000-0000-000000000001'$$,'22008',null,'invalid date rejected');
select throws_ok($$update public.custom_tracking_definitions set parameters=parameters-0 where id='54000000-0000-0000-0000-000000000001'$$,'P0001',null,'recorded parameter removal rejected');
select throws_ok($$update public.custom_tracking_definitions set parameters=jsonb_set(parameters,'{1,unit}','"kg"') where id='54000000-0000-0000-0000-000000000001'$$,'P0001',null,'recorded unit change rejected');
select lives_ok($$update public.project_tracking_workspaces set custom_items=jsonb_set(custom_items,'{0,hidden}','true'),hidden_items=array['labour'] where project_id='53000000-0000-0000-0000-000000000001'$$,'hiding metric keeps placement');
select is((select count(*) from public.custom_tracking_entries),2::bigint,'hiding preserves all records');
select lives_ok($$update public.project_tracking_workspaces set hidden_items='{}',custom_items=jsonb_set(custom_items,'{0,hidden}','false') where project_id='53000000-0000-0000-0000-000000000001'$$,'restore without duplicating');
select is((select jsonb_array_length(custom_items) from public.project_tracking_workspaces),1,'one restored sidebar metric');
select is((select parameter_values->>'holes' from public.custom_tracking_entries where id='55000000-0000-0000-0000-000000000001'),'0','zero is retained exactly');
select lives_ok($$insert into public.custom_tracking_definitions(id,organization_id,project_id,name,data_type,unit,show_on_dashboard,status) values
('54000000-0000-0000-0000-000000000003','52000000-0000-0000-0000-000000000001','53000000-0000-0000-0000-000000000001','Legacy hours','number','hours',true,'active');
insert into public.custom_tracking_entries(organization_id,project_id,definition_id,record_date,number_value) values
('52000000-0000-0000-0000-000000000001','53000000-0000-0000-0000-000000000001','54000000-0000-0000-0000-000000000003','2026-10-12',0)$$,'legacy typed records still work');
select lives_ok($$select public.save_tracking_metric('53000000-0000-0000-0000-000000000001','54000000-0000-0000-0000-000000000003', 'Legacy hours','',
'[{"id":"value","name":"Hours","dataType":"number","unit":"hours","required":true,"showOnDashboard":true},{"id":"location","name":"Location","dataType":"text","unit":"","required":true,"showOnDashboard":false}]','Machinery')$$,'legacy metric expands without rewriting old records');
select is((select number_value from public.custom_tracking_entries where definition_id='54000000-0000-0000-0000-000000000003'),0::numeric,'legacy zero remains untouched');
select throws_ok($$insert into public.custom_tracking_entries(organization_id,project_id,definition_id,record_date,parameter_values) values
('52000000-0000-0000-0000-000000000001','53000000-0000-0000-0000-000000000001','54000000-0000-0000-0000-000000000003','2026-10-13','{"value":"2"}')$$,'23514',null,'new required fields apply to new records');
select lives_ok($$update public.custom_tracking_entries set number_value=null,parameter_values='{"value":"0","location":"North"}' where definition_id='54000000-0000-0000-0000-000000000003'$$,'legacy record can be corrected in parameter form');
select ok(not has_function_privilege('anon','public.save_tracking_metric(uuid,uuid,text,text,jsonb,text,public.active_status)','EXECUTE'),'anonymous RPC access denied');

reset role;
select * from finish();
rollback;
