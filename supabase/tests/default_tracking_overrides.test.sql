-- All fixtures, settings and authorization changes roll back, including on failure.
-- No payments, subscriptions or persistent sites/accounts are created.
begin;
\ir fixtures/paid-workspaces.psql
-- The rollback fixture represents legacy records created before retirement.
alter table public.work_logs disable trigger b_block_earlier_daily_work_insert;
select set_config('constat.test_site',p.id::text,true),set_config('constat.test_org',p.organization_id::text,true),
 set_config('constat.test_owner',p.created_by::text,true),
 set_config('request.jwt.claims',jsonb_build_object('sub',p.created_by,'role','authenticated')::text,true)
from public.projects p where p.name='Local QA primary site';
-- An isolated approved employee identity, only inside this rollback transaction.
do $$
declare actor uuid:=gen_random_uuid();diesel_id uuid:=gen_random_uuid();site uuid:=current_setting('constat.test_site')::uuid;org uuid:=current_setting('constat.test_org')::uuid;owner_id uuid:=current_setting('constat.test_owner')::uuid;
begin
 perform set_config('constat.test_employee',actor::text,true);
 perform set_config('constat.test_diesel',diesel_id::text,true);
 perform set_config('constat.test_expense',gen_random_uuid()::text,true);
 insert into storage.objects(id,bucket_id,name,owner_id) values(gen_random_uuid(),'constat-private-media',
   org::text||'/'||site::text||'/accounts/'||current_setting('constat.test_expense')||'/bill.jpg',owner_id::text);
 insert into storage.objects(id,bucket_id,name,owner_id) select gen_random_uuid(),'constat-private-media',org::text||'/'||site::text||'/diesel/'||diesel_id::text||'/'||file,owner_id::text from unnest(array['meter.jpg','bill.jpg']) file;
 insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
 values('00000000-0000-0000-0000-000000000000',actor,'authenticated','authenticated',actor::text||'@example.invalid','',now(),'{"provider":"email","providers":["email"]}',jsonb_build_object('full_name','Rollback employee','username','override_'||substr(actor::text,1,8)),now(),now());
 insert into public.organization_memberships(organization_id,profile_id,role,status,approved_at,approved_by) values(org,actor,'employee','approved',now(),owner_id);
 insert into public.project_memberships(organization_id,project_id,profile_id,status,granted_by) values(org,site,actor,'active',owner_id);
end $$;
set local role authenticated;
do $$
#variable_conflict use_column
declare
 site uuid:=current_setting('constat.test_site')::uuid;org uuid:=current_setting('constat.test_org')::uuid;
 owner_id uuid:=current_setting('constat.test_owner')::uuid;employee_actor uuid:=current_setting('constat.test_employee')::uuid;
 catalog jsonb:=private.default_tracking_catalog()-array['work-log','daily-work-notes','daily-machinery-usage'];w public.project_tracking_workspaces;configs jsonb:='[]';config jsonb;p jsonb;
 metric text;group_id text;groups jsonb:='[]';spec jsonb;extra jsonb;values jsonb;changed jsonb;
 machine uuid:=gen_random_uuid();diesel_id uuid:=current_setting('constat.test_diesel')::uuid;technical uuid;nontechnical uuid;item uuid;activity uuid;category uuid;row_id uuid;receipt uuid;
 day date:=(now() at time zone 'Asia/Kolkata')::date;sheet jsonb;ids_before uuid[];ids_after uuid[];
 snapshots jsonb:='{}';workspace_groups jsonb;custom_placements jsonb;plan jsonb;
begin
 insert into public.project_tracking_workspaces(id,organization_id,project_id) values(site,org,site) on conflict(id) do nothing;
 select * into w from public.project_tracking_workspaces where id=site;
 workspace_groups:=w.tracking_groups;custom_placements:=w.custom_items;
 extra:='[{"id":"extra_number","name":"Additional number","dataType":"number","unit":"m","required":false,"showOnDashboard":true},{"id":"extra_text","name":"Additional text","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"extra_yes","name":"Additional yes/no","dataType":"yes_no","unit":"","required":false,"showOnDashboard":false},{"id":"extra_date","name":"Additional date","dataType":"date","unit":"","required":false,"showOnDashboard":false}]';
 foreach group_id in array array['Machinery','Attendance','Materials','Accounts','Daily Work','Site Operations'] loop
  groups:=groups||jsonb_build_array(jsonb_build_object('id',group_id,'name','Configured '||group_id,'description','Group guidance'));
 end loop;
 for metric,spec in select key,value from jsonb_each(catalog) loop
  group_id:=case when metric in ('machinery','diesel') then 'Machinery' when metric in ('employees','non-technical-employees','attendance','labour') then 'Attendance'
   when metric in ('steel','cement','fine-aggregate','coarse-aggregate') then 'Materials' when metric='work' then 'Daily Work' when metric='accounts' then 'Accounts' else 'Site Operations' end;
  if metric='cement' then group_id:='override-fixture';end if;
  if metric='diesel' then group_id:='Site Operations';end if;
  configs:=configs||jsonb_build_array(jsonb_build_object('id',metric,'name','Configured '||metric,'description','Metric guidance','group',group_id,'parameters',(spec->'parameters')||extra));
 end loop;
 update public.project_tracking_workspaces set tracking_groups=w.tracking_groups||'[{"id":"override-fixture","name":"Override fixture","description":"Fixture group"}]',default_group_overrides=groups,default_metric_overrides=configs where id=site;
 if (select custom_items from public.project_tracking_workspaces where id=site)<>custom_placements then raise exception 'Custom placements changed';end if;
 if (select tracking_groups from public.project_tracking_workspaces where id=site)<>workspace_groups||'[{"id":"override-fixture","name":"Override fixture","description":"Fixture group"}]' then raise exception 'Custom groups changed';end if;
 if (select defaults_version from public.project_tracking_workspaces where id=site)<>2 then raise exception 'Stable defaults version changed';end if;
 if (select count(*) from jsonb_array_elements((select default_metric_overrides from public.project_tracking_workspaces where id=site)))<>(select count(*) from jsonb_object_keys(catalog)) then raise exception 'A default metric was not configured';end if;
 -- Create the original rows with the optional extra fields in their saved definitions.
 insert into public.machines(id,organization_id,project_id,name,type) values(machine,org,site,'Rollback machinery','excavator');
 insert into public.diesel_logs(id,organization_id,project_id,machine_id,record_date,litres,cost_per_litre,total_amount,meter_reading,meter_photo,bill_photo)
 values(diesel_id,org,site,machine,day,1,90,90,100,
   org::text||'/'||site::text||'/diesel/'||diesel_id::text||'/meter.jpg',
   org::text||'/'||site::text||'/diesel/'||diesel_id::text||'/bill.jpg');
 insert into public.technical_employees(organization_id,project_id,name,designation,employee_type) values(org,site,'Rollback technical','Engineer','technical') returning id into technical;
 insert into public.technical_employees(organization_id,project_id,name,designation,employee_type) values(org,site,'Rollback nontechnical','Helper','non_technical') returning id into nontechnical;
 while exists(select 1 from public.labour_attendance where project_id=site and record_date=day) or exists(select 1 from public.technical_attendance where project_id=site and record_date=day) loop day:=day-1;end loop;
 select jsonb_agg(jsonb_build_object('employee_id',id,'status','present','notes','Rollback combined attendance')) into sheet from public.technical_employees where project_id=site and status='active';
 perform public.save_web_technical_attendance_day(site,day,public.read_technical_attendance_day(site,day)->>'revision',gen_random_uuid(),sheet);
 select array_agg(id order by id) into ids_before from public.technical_attendance where project_id=site and record_date=day;
 insert into public.labour_attendance(organization_id,project_id,record_date,labour_count) values(org,site,day,0) returning id into row_id;
 perform set_config('constat.test_labour',row_id::text,true);
 foreach metric in array array['steel','cement','fine-aggregate','coarse-aggregate'] loop
  insert into public.material_transactions(organization_id,project_id,material,transaction_type,quantity,record_date,supplier,reference,vehicle)
   values(org,site,replace(metric,'-','_')::public.material_kind,'received',10,day,'Historical supplier','Historical challan','Historical vehicle');
  insert into public.material_transactions(organization_id,project_id,material,transaction_type,quantity,record_date)
   values(org,site,replace(metric,'-','_')::public.material_kind,'consumed',3,day);
 end loop;
 insert into public.store_items(organization_id,project_id,name,total_quantity,unit) values(org,site,'Rollback store item',10,'Nos') returning id into item;
 insert into public.store_usage(organization_id,project_id,store_item_id,record_date,used,quantity) values(org,site,item,day,true,1);
 insert into public.work_activities(organization_id,project_id,name,default_unit) values(org,site,'Rollback activity','m') returning id into activity;
 insert into public.work_logs(organization_id,project_id,activity_id,record_date,quantity,unit,description,status) values(org,site,activity,day,1,'m','Rollback work','ongoing');
 insert into public.account_categories(organization_id,project_id,name) values(org,site,'Rollback expense category') returning id into category;
 insert into public.account_entries(id,organization_id,project_id,record_date,entry_type,category_id,description,amount,payment_mode,party,photo)
 values(current_setting('constat.test_expense')::uuid,org,site,day,'expense',category,'Rollback expense',123,'cash','Fixture',
   org::text||'/'||site::text||'/accounts/'||current_setting('constat.test_expense')||'/bill.jpg');
 insert into public.account_entries(organization_id,project_id,record_date,entry_type,category_id,description,amount,payment_mode,party) values(org,site,day,'receipt',category,'Historical receipt',2000,'cash','Fixture') returning id into receipt;
 insert into public.site_issues(organization_id,project_id,record_date,type,title,description,severity,status) values(org,site,day,'other','Rollback report','Fixture report','high','open');
 -- Populate all four extra types on only fixture records; zero is a recorded number.
 values:=jsonb_build_object('extra_number','0','extra_text','Fixture text','extra_yes','Yes','extra_date',day::text);
 update public.machines set tracking_values=values where id=machine;
 update public.diesel_logs set tracking_values=values where project_id=site and machine_id=machine;
 update public.technical_employees set tracking_values=values where id in(technical,nontechnical);
 select jsonb_agg(entry||jsonb_build_object('tracking_values',values)) into sheet from jsonb_array_elements(sheet) entry;
 perform public.save_web_technical_attendance_day(site,day,public.read_technical_attendance_day(site,day)->>'revision',gen_random_uuid(),sheet);
 select array_agg(id order by id) into ids_after from public.technical_attendance where project_id=site and record_date=day;
 if ids_before<>ids_after then raise exception 'Combined attendance IDs were changed';end if;
 update public.material_transactions set tracking_values=values where project_id=site and record_date=day and reference='Historical challan';
 update public.store_usage set tracking_values=values where project_id=site and store_item_id=item;
 update public.work_logs set tracking_values=values where project_id=site and activity_id=activity;
 update public.account_entries set tracking_values=values where project_id=site and category_id=category and entry_type='expense';
 update public.site_issues set tracking_values=values where project_id=site and title='Rollback report';
 -- Require an additional parameter for future labour entries without backfilling old zero counts.
 select jsonb_agg(case when c->>'id'='labour' then jsonb_set(c,'{parameters}',(select jsonb_agg(case when p->>'id'='extra_number' then p||'{"required":true}' else p end) from jsonb_array_elements(c->'parameters') p)) else c end) into changed from jsonb_array_elements(configs) c;
 update public.project_tracking_workspaces set default_metric_overrides=changed where id=site;
 update public.labour_attendance set notes='Historical zero still editable' where id=current_setting('constat.test_labour')::uuid;
 if (select labour_count from public.labour_attendance where id=current_setting('constat.test_labour')::uuid)<>0 then raise exception 'Zero headcount changed';end if;
 begin
  insert into public.labour_attendance(organization_id,project_id,record_date,labour_count) values(org,site,day-100,0);
  raise exception 'Missing required additional value accepted';
 exception when check_violation then null;end;
 update public.labour_attendance set tracking_values=values where id=current_setting('constat.test_labour')::uuid;
 for metric,spec in select key,value from jsonb_each(catalog) loop
  if not exists(select 1 from private.default_tracking_record_values(site,metric) v where v->>'extra_number'='0' and v->>'extra_yes'='Yes' and v->>'extra_date'=day::text) then
   raise exception 'Typed values were not retained for %',metric;end if;
 end loop;
 -- Unknown and mistyped values must fail. Later unit changes must retain the values and units on existing rows.
 begin update public.labour_attendance set tracking_values='{"extra_number":"not a number"}' where id=current_setting('constat.test_labour')::uuid;raise exception 'Invalid number accepted';exception when check_violation then null;end;
 begin update public.labour_attendance set tracking_values='{"extra_date":"2026-02-30"}' where id=current_setting('constat.test_labour')::uuid;raise exception 'Invalid date accepted';exception when check_violation then null;end;
 begin update public.labour_attendance set tracking_values='{"extra_yes":"Maybe"}' where id=current_setting('constat.test_labour')::uuid;raise exception 'Invalid yes/no accepted';exception when check_violation then null;end;
 begin update public.labour_attendance set tracking_values='{"unknown":"Value"}' where id=current_setting('constat.test_labour')::uuid;raise exception 'Unknown field accepted';exception when check_violation then null;end;
 select jsonb_agg(case when c->>'id'='steel' then jsonb_set(c,'{parameters}',(select jsonb_agg(case when p->>'id'='quantity' then p||'{"unit":"kg"}' else p end) from jsonb_array_elements(c->'parameters') p)) else c end) into configs from jsonb_array_elements(changed) c;
 update public.project_tracking_workspaces set default_metric_overrides=configs where id=site;
 if private.default_template_snapshot(site,'steel')->'parameters' is null or not exists(
   select 1 from public.material_transactions receipt
   cross join lateral jsonb_array_elements(receipt.tracking_definition->'parameters') field
   where receipt.project_id=site and receipt.material='steel' and receipt.transaction_type='received'
     and field->>'id'='quantity' and field->>'unit'='tonnes'
 ) then raise exception 'Saved steel receipt units were reinterpreted';end if;
 select jsonb_agg(case when c->>'id'='labour' then jsonb_set(c,'{parameters}',(select jsonb_agg(case when p->>'id'='extra_number' then p||'{"unit":"kg"}' else p end) from jsonb_array_elements(c->'parameters') p)) else c end) into configs from jsonb_array_elements(changed) c;
 update public.project_tracking_workspaces set default_metric_overrides=configs where id=site;
 if not exists(
   select 1 from public.labour_attendance labour
   cross join lateral jsonb_array_elements(labour.tracking_definition->'parameters') field
   where labour.id=current_setting('constat.test_labour')::uuid and labour.tracking_values->>'extra_number'='0'
     and field->>'id'='extra_number' and field->>'unit'='m'
 ) then raise exception 'Saved additional fields were reinterpreted';end if;
 -- Deletion previews follow effective placement. Do not actually delete any records.
 update public.project_tracking_workspaces set hidden_groups=array['Materials','override-fixture'] where id=site;
 plan:=private.tracking_deletion_plan(site,'group','Materials');
 if (plan->'defaults')?'cement' then raise exception 'Old material group still includes moved Cement';end if;
 plan:=private.tracking_deletion_plan(site,'group','override-fixture');
 if plan->'defaults'<>'["cement"]'::jsonb then raise exception 'Custom group deletion misses moved Cement';end if;
 if not exists(select 1 from public.material_transactions where id in(select value::uuid from jsonb_array_elements_text(plan->'datasets'->'material_transactions')) and material='cement')
  or exists(select 1 from public.material_transactions where id in(select value::uuid from jsonb_array_elements_text(plan->'datasets'->'material_transactions')) and material<>'cement') then raise exception 'Material deletion preview crosses material boundaries';end if;
 plan:=private.tracking_deletion_plan(site,'metric','cement');if plan->>'label'<>'Configured cement' then raise exception 'Preview does not use configured metric name';end if;
 if not exists(select 1 from public.account_entries where id=receipt and entry_type='receipt' and amount=2000 and tracking_values='{}') then raise exception 'Historical account receipts changed';end if;
 if not exists(select 1 from public.material_transactions where project_id=site and supplier='Historical supplier' and reference='Historical challan' and vehicle='Historical vehicle') then raise exception 'Receipt metadata was erased';end if;
 -- An approved employee can read their selected site's configuration but cannot write it.
 perform set_config('request.jwt.claims',jsonb_build_object('sub',employee_actor,'role','authenticated')::text,true);
 if not exists(select 1 from public.project_tracking_workspaces where id=site and jsonb_array_length(default_metric_overrides)=(select count(*) from jsonb_object_keys(catalog))) then raise exception 'Employee cannot read configured form fields';end if;
 begin insert into public.project_tracking_workspaces(id,organization_id,project_id) values(site,org,site) on conflict(id) do update set default_group_overrides='[]';raise exception 'Employee can configure defaults';exception when insufficient_privilege then null;end;
 if exists(select 1 from public.project_tracking_workspaces where project_id<>site) then raise exception 'Employee sees another site configuration';end if;
 -- Unrelated identity cannot read or configure this site.
 perform set_config('request.jwt.claims',jsonb_build_object('sub',gen_random_uuid(),'role','authenticated')::text,true);
 if exists(select 1 from public.project_tracking_workspaces where id=site) then raise exception 'Unrelated identity can read configuration';end if;
 begin insert into public.project_tracking_workspaces(id,organization_id,project_id) values(site,org,site) on conflict(id) do update set default_group_overrides='[]';raise exception 'Unrelated identity can configure defaults';exception when insufficient_privilege then null;end;
end $$;
reset role;
alter table public.work_logs enable trigger b_block_earlier_daily_work_insert;
rollback;
select true as passed,'All six groups and current default metrics, typed values, preserved IDs/units/history, combined attendance, zero counts, required-new-only fields, effective deletion placement and role/site isolation; all writes rolled back' as coverage;
