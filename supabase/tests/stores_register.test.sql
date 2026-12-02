-- Rollback-only fixtures for the Stores register's existing write grants and history.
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
  item uuid := gen_random_uuid();
  legacy_item uuid := gen_random_uuid();
  mark uuid := gen_random_uuid();
begin
  insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
    select '00000000-0000-0000-0000-000000000000', id, 'authenticated', 'authenticated', id::text || '@example.invalid', '', now(),
      '{"provider":"email","providers":["email"]}', jsonb_build_object('full_name','Stores QA','username','qa_'||substr(id::text,1,8)), now(), now()
    from (values (owner_id),(employee_id)) users(id);
  insert into public.organizations(id,name,created_by) values(org,'Stores register QA',owner_id);
  insert into public.organization_memberships(organization_id,profile_id,role,status,approved_at,approved_by)
    values(org,owner_id,'super_admin','approved',now(),owner_id),(org,employee_id,'employee','approved',now(),owner_id);
  insert into public.projects(id,organization_id,name,site_name,location,start_date,created_by)
    values(site,org,'QA Stores site','QA Stores','QA',day,owner_id),(other_site,org,'QA other site','QA other','QA',day,owner_id);
  perform pg_temp.actor(owner_id);
  insert into public.project_memberships(organization_id,project_id,profile_id,status,granted_by,tracking_view_metric_ids,tracking_metric_ids)
    values(org,site,employee_id,'active',owner_id,array['stores'],array['stores']);
  insert into public.store_items(id,organization_id,project_id,name,total_quantity,unit,status)
    values(item,org,site,'QA compressor',5,'Nos','active'),(legacy_item,org,site,'QA legacy drill',0,'Nos','maintenance');
  insert into public.store_usage(id,organization_id,project_id,store_item_id,record_date,used,quantity,team,work_area,notes)
    values(mark,org,site,item,day,true,2,'West crew','West bay','Keep this detail');
  insert into public.default_tracking_entries(organization_id,project_id,metric_id,definition,field_values,record_date)
    values(org,site,'stores',private.default_template_snapshot(site,'stores'),
      jsonb_build_object('date',day::text,'storeItemId',legacy_item,'used','Yes',
        'name','QA legacy drill','totalQuantity','0','unit','Nos','status','Active'),day);
  perform set_config('qa.owner',owner_id::text,true);
  perform set_config('qa.employee',employee_id::text,true);
  perform set_config('qa.org',org::text,true);
  perform set_config('qa.site',site::text,true);
  perform set_config('qa.other_site',other_site::text,true);
  perform set_config('qa.item',item::text,true);
  perform set_config('qa.legacy_item',legacy_item::text,true);
  perform set_config('qa.mark',mark::text,true);
end $$;

set local role authenticated;
do $$ declare
  site uuid := current_setting('qa.site')::uuid;
  org uuid := current_setting('qa.org')::uuid;
  item uuid := current_setting('qa.item')::uuid;
  legacy_item uuid := current_setting('qa.legacy_item')::uuid;
  mark uuid := current_setting('qa.mark')::uuid;
  day date := (now() at time zone 'Asia/Kolkata')::date;
  changed int;
begin
  perform pg_temp.actor(current_setting('qa.employee')::uuid);
  perform pg_temp.assert((select status from public.store_usage_items(site) where id=legacy_item)='Maintenance',
    'usage-only picker exposes configured maintenance status');
  update public.store_items set name='Must remain unchanged' where id=item;
  get diagnostics changed = row_count;
  perform pg_temp.assert(changed=0,'a usage grant cannot manage the item list');
  begin
    perform public.store_usage_items(current_setting('qa.other_site')::uuid);
    raise exception 'Cross-site list read unexpectedly succeeded';
  exception when insufficient_privilege then null;
  end;
  update public.store_usage set used=false where id=mark;
  get diagnostics changed = row_count;
  perform pg_temp.assert(changed=1,'usage editor can correct a saved mark');
  perform pg_temp.assert((select not used and quantity=2 and team='West crew' and work_area='West bay'
    and notes='Keep this detail' from public.store_usage where id=mark),
    'a status correction preserves previously saved details');
  begin
    insert into public.store_usage(organization_id,project_id,store_item_id,record_date,used)
      values(org,site,item,day,true);
    raise exception 'Duplicate item and day unexpectedly succeeded';
  exception when unique_violation then null;
  end;
  perform pg_temp.actor(current_setting('qa.owner')::uuid);
  begin
    delete from public.store_items where id=legacy_item;
    raise exception 'Deleting an item with versioned usage unexpectedly succeeded';
  exception when foreign_key_violation then null;
  end;
  delete from public.store_usage where id=mark;
  get diagnostics changed = row_count;
  perform pg_temp.assert(changed=1,'authorized deletion targets the saved usage ID');
  perform pg_temp.assert((select count(*) from public.default_tracking_entries where project_id=site and metric_id='stores')=1,
    'other usage history survives');
end $$;
reset role;
rollback;
select 'PASS: Stores usage grants, historical details, uniqueness and deletion' as result;
