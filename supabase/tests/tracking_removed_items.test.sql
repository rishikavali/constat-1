begin;

create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(36);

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



-- Only synthetic fixtures, inside this rollback transaction.
insert into public.custom_tracking_definitions(id,organization_id,project_id,name,data_type,status) values
 ('54000000-0000-0000-0000-000000000001','52000000-0000-0000-0000-000000000001','53000000-0000-0000-0000-000000000001','Drilling','number','active'),
 ('54000000-0000-0000-0000-000000000002','52000000-0000-0000-0000-000000000001','53000000-0000-0000-0000-000000000001','Explosives','number','active'),
 ('54000000-0000-0000-0000-000000000003','52000000-0000-0000-0000-000000000001','53000000-0000-0000-0000-000000000002','Other site','number','active'),
 ('54000000-0000-0000-0000-000000000004','52000000-0000-0000-0000-000000000002','53000000-0000-0000-0000-000000000003','Other company','number','active');
insert into public.custom_tracking_entries(organization_id,project_id,definition_id,record_date,number_value) values
 ('52000000-0000-0000-0000-000000000001','53000000-0000-0000-0000-000000000001','54000000-0000-0000-0000-000000000001',current_date,0),
 ('52000000-0000-0000-0000-000000000001','53000000-0000-0000-0000-000000000001','54000000-0000-0000-0000-000000000002',current_date,12),
 ('52000000-0000-0000-0000-000000000001','53000000-0000-0000-0000-000000000002','54000000-0000-0000-0000-000000000003',current_date,5),
 ('52000000-0000-0000-0000-000000000002','53000000-0000-0000-0000-000000000003','54000000-0000-0000-0000-000000000004',current_date,9);
insert into public.project_tracking_workspaces(id,organization_id,project_id,tracking_groups,custom_items) values
 ('53000000-0000-0000-0000-000000000001','52000000-0000-0000-0000-000000000001','53000000-0000-0000-0000-000000000001','[{"id":"blasting","name":"Blasting"}]','[{"definitionId":"54000000-0000-0000-0000-000000000001","group":"blasting"},{"definitionId":"54000000-0000-0000-0000-000000000002","group":"blasting"}]');
update public.projects set legacy_material_defaults=true where id in (
 '53000000-0000-0000-0000-000000000001','53000000-0000-0000-0000-000000000002');
insert into public.machines(id,organization_id,project_id,name,type) values
 ('55000000-0000-0000-0000-000000000001','52000000-0000-0000-0000-000000000001','53000000-0000-0000-0000-000000000001','Fixture digger','excavator'),
 ('55000000-0000-0000-0000-000000000002','52000000-0000-0000-0000-000000000001','53000000-0000-0000-0000-000000000002','Other site digger','excavator');
select set_config('request.jwt.claim.sub','51000000-0000-0000-0000-000000000001',true);
insert into storage.objects(bucket_id,name,owner_id) values('constat-private-media','52000000-0000-0000-0000-000000000001/53000000-0000-0000-0000-000000000001/diesel/56000000-0000-0000-0000-000000000001/meter.jpg','51000000-0000-0000-0000-000000000001');
insert into public.diesel_logs(id,organization_id,project_id,machine_id,record_date,litres,cost_per_litre,total_amount,meter_reading,meter_photo,legacy_missing_bill) values
 ('56000000-0000-0000-0000-000000000001','52000000-0000-0000-0000-000000000001','53000000-0000-0000-0000-000000000001','55000000-0000-0000-0000-000000000001',current_date,1,90,90,0,'52000000-0000-0000-0000-000000000001/53000000-0000-0000-0000-000000000001/diesel/56000000-0000-0000-0000-000000000001/meter.jpg',true);
insert into public.site_issues(organization_id,project_id,record_date,type,title,description,severity,status,machine_id) values
 ('52000000-0000-0000-0000-000000000001','53000000-0000-0000-0000-000000000001',current_date,'machinery_breakdown','Keep this report','Fixture issue description','low','open','55000000-0000-0000-0000-000000000001');
insert into public.material_transactions(organization_id,project_id,material,transaction_type,quantity,record_date) values
 ('52000000-0000-0000-0000-000000000001','53000000-0000-0000-0000-000000000001','steel','received',100,current_date),
 ('52000000-0000-0000-0000-000000000001','53000000-0000-0000-0000-000000000001','cement','received',40,current_date),
 ('52000000-0000-0000-0000-000000000001','53000000-0000-0000-0000-000000000002','steel','received',100,current_date);
insert into public.material_transactions(organization_id,project_id,material,transaction_type,quantity,record_date,consumption_area) values
 ('52000000-0000-0000-0000-000000000001','53000000-0000-0000-0000-000000000001','steel','consumed',20,current_date,'foundation');

select ok(not has_function_privilege('anon','public.permanently_delete_tracking(uuid,text,text,text,boolean)','EXECUTE'),'anonymous deletion is unavailable');
select set_config('request.jwt.claim.sub','51000000-0000-0000-0000-000000000001',true);
set local role authenticated;
select throws_ok($$select public.preview_tracking_deletion('53000000-0000-0000-0000-000000000001','group','blasting')$$,'23514',null,'active group cannot be purged');
update public.project_tracking_workspaces set hidden_groups=array['blasting'] where id='53000000-0000-0000-0000-000000000001';
select is((select count(*) from public.custom_tracking_entries where project_id='53000000-0000-0000-0000-000000000001'),2::bigint,'soft removal preserves all records including zero');
select is((public.preview_tracking_deletion('53000000-0000-0000-0000-000000000001','group','blasting')->>'recordCount')::int,2,'group preview counts both children');
select ok(not(public.preview_tracking_deletion('53000000-0000-0000-0000-000000000001','group','blasting') ? 'datasets'),'preview does not expose internal row lists');
select throws_ok($$select public.permanently_delete_tracking('53000000-0000-0000-0000-000000000001','group','blasting','bad',false)$$,'23514',null,'explicit confirmation required');
select throws_ok($$select public.permanently_delete_tracking('53000000-0000-0000-0000-000000000001','group','blasting','bad',true)$$,'23514',null,'stale signature rejected before mutation');
select throws_ok($$delete from public.custom_tracking_definitions where id='54000000-0000-0000-0000-000000000001'$$,'P0001',null,'ordinary deletion cannot erase historical definitions');
select throws_ok($$insert into private.tracking_delete_authorizations values(txid_current(),'54000000-0000-0000-0000-000000000001','53000000-0000-0000-0000-000000000001',auth.uid())$$,'42501',null,'client cannot forge deletion authorization');
select lives_ok($$select public.permanently_delete_tracking('53000000-0000-0000-0000-000000000001','metric','custom:54000000-0000-0000-0000-000000000001',public.preview_tracking_deletion('53000000-0000-0000-0000-000000000001','metric','custom:54000000-0000-0000-0000-000000000001')->>'signature',true)$$,'one removed child can be purged');
select is((select count(*) from public.custom_tracking_entries where project_id='53000000-0000-0000-0000-000000000001'),1::bigint,'only selected child records erased');
select lives_ok($$select public.permanently_delete_tracking('53000000-0000-0000-0000-000000000001','group','blasting',public.preview_tracking_deletion('53000000-0000-0000-0000-000000000001','group','blasting')->>'signature',true)$$,'group deletion erases remaining children atomically');
select is((select count(*) from public.custom_tracking_definitions where project_id='53000000-0000-0000-0000-000000000001'),0::bigint,'definitions removed only on target site');
select is((select count(*) from public.custom_tracking_entries where project_id='53000000-0000-0000-0000-000000000002'),1::bigint,'same company other site records preserved');
select is((select tracking_groups from public.project_tracking_workspaces where id='53000000-0000-0000-0000-000000000001'),'[]'::jsonb,'purged custom group metadata removed');
update public.project_tracking_workspaces set hidden_groups=array['Machinery'] where id='53000000-0000-0000-0000-000000000001';
select is((public.preview_tracking_deletion('53000000-0000-0000-0000-000000000001','group','Machinery')->>'recordCount')::int,2,'machinery preview includes diesel dependencies');
select lives_ok($$select public.permanently_delete_tracking('53000000-0000-0000-0000-000000000001','group','Machinery',public.preview_tracking_deletion('53000000-0000-0000-0000-000000000001','group','Machinery')->>'signature',true)$$,'machinery dependencies deleted child first');
select is((select count(*) from public.machines where project_id='53000000-0000-0000-0000-000000000001'),0::bigint,'selected machinery erased');
select is((select count(*) from public.machines where project_id='53000000-0000-0000-0000-000000000002'),1::bigint,'other site machinery unchanged');
select ok((select machine_id is null from public.site_issues where project_id='53000000-0000-0000-0000-000000000001'),'issue is retained with detached machinery reference');
select ok((select 'Machinery'=any(deleted_groups) from public.project_tracking_workspaces where id='53000000-0000-0000-0000-000000000001'),'default group template is marked removed for this site');
update public.project_tracking_workspaces set hidden_items=hidden_items || array['inventory','steel'] where id='53000000-0000-0000-0000-000000000001';
select is((public.preview_tracking_deletion('53000000-0000-0000-0000-000000000001','metric','inventory')->>'recordCount')::int,0,'inventory is derived and has no separate records');
select lives_ok($$select public.permanently_delete_tracking('53000000-0000-0000-0000-000000000001','metric','inventory',public.preview_tracking_deletion('53000000-0000-0000-0000-000000000001','metric','inventory')->>'signature',true)$$,'inventory template can be purged without source loss');
select is((select count(*) from public.material_transactions where project_id='53000000-0000-0000-0000-000000000001'),3::bigint,'inventory deletion preserves source transactions');
select lives_ok($$select public.permanently_delete_tracking('53000000-0000-0000-0000-000000000001','metric','steel',public.preview_tracking_deletion('53000000-0000-0000-0000-000000000001','metric','steel')->>'signature',true)$$,'steel deletion removes its receipts and consumption');
select is((select count(*) from public.material_transactions where project_id='53000000-0000-0000-0000-000000000001' and material='steel'),0::bigint,'no steel transactions remain on the selected site');
select is((select quantity from public.material_transactions where project_id='53000000-0000-0000-0000-000000000001' and material='cement' and transaction_type='received'),40::numeric,'cement receipts remain unchanged');
update public.project_tracking_workspaces set hidden_groups=hidden_groups || array['Materials'] where id='53000000-0000-0000-0000-000000000001';
select lives_ok($$select public.permanently_delete_tracking('53000000-0000-0000-0000-000000000001','group','Materials',public.preview_tracking_deletion('53000000-0000-0000-0000-000000000001','group','Materials')->>'signature',true)$$,'entire materials group erases remaining source transactions');
select is((select count(*) from public.material_transactions where project_id='53000000-0000-0000-0000-000000000002'),1::bigint,'other site materials unchanged');
select throws_ok($$select public.preview_tracking_deletion('53000000-0000-0000-0000-000000000003','group','Machinery')$$,'42501',null,'other company preview denied');
select set_config('request.jwt.claim.sub','51000000-0000-0000-0000-000000000003',true);
select throws_ok($$select public.preview_tracking_deletion('53000000-0000-0000-0000-000000000001','group','Machinery')$$,'42501',null,'employee cannot preview a permanent deletion');
select throws_ok($$select public.permanently_delete_tracking('53000000-0000-0000-0000-000000000001','group','Machinery','bad',true)$$,'42501',null,'employee cannot erase records');
reset role;
select is((select count(*) from private.tracking_delete_authorizations),0::bigint,'authorization markers cleaned up');
select is((select count(*) from public.custom_tracking_entries where project_id='53000000-0000-0000-0000-000000000003'),1::bigint,'other company records preserved');
select ok(not exists(select 1 from public.audit_events where project_id='53000000-0000-0000-0000-000000000001' and table_name in ('custom_tracking_definitions','custom_tracking_entries','machines','diesel_logs','material_transactions') and (coalesce(before_data,'{}')<>'{}'::jsonb or coalesce(after_data,'{}')<>'{}'::jsonb)),'erased record values removed from audit payloads');
select ok(exists(select 1 from public.audit_events where project_id='53000000-0000-0000-0000-000000000002' and coalesce(after_data,'{}')<>'{}'::jsonb),'other site audit payloads unchanged');
select * from finish();
rollback;
