-- Staging integration validation. All fixture writes are rolled back.
-- Reuses an existing staging owner/site; never creates accounts, sites or payments.
begin;
select set_config('constat.test_site', p.id::text, true),
       set_config('constat.test_org', p.organization_id::text, true),
       set_config('constat.test_owner', p.created_by::text, true),
       set_config('request.jwt.claims', jsonb_build_object('sub',p.created_by,'role','authenticated')::text,true)
from public.projects p where p.name='Staging isolation A — 2026-09-30';
select set_config('constat.test_expense', gen_random_uuid()::text, true);
insert into storage.objects(id,bucket_id,name,owner_id)
select gen_random_uuid(), 'constat-private-media',
  p.organization_id::text||'/'||p.id::text||'/accounts/'||current_setting('constat.test_expense')||'/bill.jpg',
  p.created_by::text from public.projects p where p.name='Staging isolation A — 2026-09-30';
set local role authenticated;

do $$
declare
  site uuid := current_setting('constat.test_site')::uuid;
  org uuid := current_setting('constat.test_org')::uuid;
  owner_id uuid := current_setting('constat.test_owner')::uuid;
  technical uuid; nontechnical uuid; category uuid; definition uuid := gen_random_uuid();
  test_day date := (now() at time zone 'Asia/Kolkata')::date;
  payload jsonb; before_ids uuid[]; after_ids uuid[]; expected integer;
  material_name public.material_kind; received uuid; consumed uuid; expense uuid; receipt uuid;
  plan jsonb; result jsonb; existing_groups jsonb; existing_custom jsonb;
begin
  if not exists(select 1 from public.projects where id=site and organization_id=org) then
    raise exception 'The existing staging fixture is not accessible to its owner.';
  end if;
  while exists(select 1 from public.technical_attendance where project_id=site and record_date=test_day)
     or exists(select 1 from public.labour_attendance where project_id=site and record_date=test_day) loop
    test_day:=test_day-1;
  end loop;

  insert into public.technical_employees(organization_id,project_id,name,designation)
    values(org,site,'Rollback technical fixture','Engineer') returning id into technical;
  insert into public.technical_employees(organization_id,project_id,name,designation,employee_type)
    values(org,site,'Rollback nontechnical fixture','Site helper','non_technical') returning id into nontechnical;
  if (select employee_type from public.technical_employees where id=technical)<>'technical'
    or (select employee_type from public.technical_employees where id=nontechnical)<>'non_technical' then
    raise exception 'Separate employee classifications were not retained.';
  end if;
  select jsonb_agg(jsonb_build_object('employee_id',id,'status','present','notes','Rollback fixture')),
    count(*) into payload,expected from public.technical_employees where project_id=site and status='active';
  perform public.save_web_technical_attendance_day(site,test_day,public.read_technical_attendance_day(site,test_day)->>'revision',gen_random_uuid(),payload);
  select array_agg(id order by id) into before_ids from public.technical_attendance where project_id=site and record_date=test_day;
  perform public.save_web_technical_attendance_day(site,test_day,public.read_technical_attendance_day(site,test_day)->>'revision',gen_random_uuid(),payload);
  select array_agg(id order by id) into after_ids from public.technical_attendance where project_id=site and record_date=test_day;
  if cardinality(after_ids)<>expected or before_ids<>after_ids
    or (select count(*) from public.technical_attendance where employee_id in(technical,nontechnical) and record_date=test_day)<>2 then
    raise exception 'Combined attendance is incomplete or repeated saves duplicated records.';
  end if;
  begin
    perform public.save_web_technical_attendance_day(site,test_day,public.read_technical_attendance_day(site,test_day)->>'revision',gen_random_uuid(),'[]'::jsonb);
    raise exception 'Partial day attendance incorrectly accepted.';
  exception when check_violation then null; end;
  begin
    update public.technical_employees set employee_type='technical' where id=nontechnical;
    raise exception 'Recorded employee classification incorrectly changed.';
  exception when check_violation then null; end;
  insert into public.labour_attendance(organization_id,project_id,record_date,labour_count)
    values(org,site,test_day,0);
  if (select labour_count from public.labour_attendance where project_id=site and record_date=test_day) is distinct from 0 then
    raise exception 'A genuinely recorded zero labour count was lost.';
  end if;

  foreach material_name in array array['steel','cement','fine_aggregate','coarse_aggregate']::public.material_kind[] loop
    insert into public.material_transactions(organization_id,project_id,material,transaction_type,quantity,record_date)
      values(org,site,material_name,'received',10,test_day) returning id into received;
    insert into public.material_transactions(organization_id,project_id,material,transaction_type,quantity,record_date,consumption_area)
      values(org,site,material_name,'consumed',3,test_day,case when material_name='steel' then 'foundation'::public.consumption_area end)
      returning id into consumed;
    if (select sum(case transaction_type when 'received' then quantity else -quantity end)
        from public.material_transactions where id in(received,consumed) and material=material_name and project_id=site)<>7 then
      raise exception 'Dated material quantity was not retained for %.',material_name;
    end if;
  end loop;

  perform public.initialize_default_account_categories(site);
  select id into category from public.account_categories where project_id=site and status='active' order by id limit 1;
  insert into public.account_entries(id,organization_id,project_id,record_date,entry_type,category_id,description,amount,payment_mode,party,photo)
    values(current_setting('constat.test_expense')::uuid,org,site,test_day,'expense',category,'Rollback daily expense',350,'cash','Rollback supplier',
      org::text||'/'||site::text||'/accounts/'||current_setting('constat.test_expense')||'/bill.jpg') returning id into expense;
  insert into public.account_entries(organization_id,project_id,record_date,entry_type,category_id,description,amount,payment_mode,party)
    values(org,site,test_day,'receipt',category,'Rollback historical receipt',2000,'cash','Rollback customer') returning id into receipt;
  if (select sum(amount) from public.account_entries where id in(expense,receipt) and record_date=test_day and entry_type='expense')<>350
    or not exists(select 1 from public.account_entries where id=receipt and entry_type='receipt' and amount=2000) then
    raise exception 'Daily expenses include receipts or historical receipts were changed.';
  end if;

  insert into public.project_tracking_workspaces(id,organization_id,project_id)
    values(site,org,site) on conflict(id) do nothing;
  select tracking_groups,custom_items into existing_groups,existing_custom from public.project_tracking_workspaces where id=site;
  update public.project_tracking_workspaces set hidden_items=array['cement','non-technical-employees'],
    deleted_items='{}',hidden_groups=array['Site Operations','Accounts','Daily Work'],deleted_groups='{}' where id=site;
  plan:=private.tracking_deletion_plan(site,'group','Site Operations');
  if (plan->'defaults') ? 'accounts' or (plan->'defaults') ? 'work'
     or (plan->'datasets') ? 'account_entries' or (plan->'datasets') ? 'work_logs' then
    raise exception 'Site Operations still includes moved expense/work data in its deletion preview.';
  end if;
  plan:=private.tracking_deletion_plan(site,'metric','accounts');
  if not ((plan->'datasets'->'account_entries') ? expense::text)
    or (plan->'datasets'->'account_entries') ? receipt::text then
    raise exception 'Daily Expenses deletion preview crosses into historical receipts.';
  end if;
  plan:=private.tracking_deletion_plan(site,'metric','cement');
  if not exists(select 1 from jsonb_array_elements_text(plan->'datasets'->'material_transactions'))
    or exists(select 1 from public.material_transactions where id in(select value::uuid from jsonb_array_elements_text(plan->'datasets'->'material_transactions')) and material<>'cement') then
    raise exception 'Cement deletion preview includes other materials.';
  end if;
  update public.project_tracking_workspaces set hidden_groups='{}' where id=site;
  result:=public.save_tracking_metric(site,definition,'Rollback metric','',
    '[{"id":"amount","name":"Amount","dataType":"number","unit":"m","required":true,"showOnDashboard":true}]'::jsonb,'Accounts');
  if result->'workspace'->>'defaults_version'<>'2'
    or (select tracking_groups from public.project_tracking_workspaces where id=site)<>existing_groups
    or not ((select custom_items from public.project_tracking_workspaces where id=site) @> existing_custom) then
    raise exception 'New default group validation damaged existing custom groups or placements.';
  end if;
  perform public.save_tracking_metric(site,definition,'Rollback metric','',
    '[{"id":"amount","name":"Amount","dataType":"number","unit":"m","required":true,"showOnDashboard":true}]'::jsonb,'Daily Work');

  -- An unrelated authenticated identity sees no site records and cannot write to the site.
  perform set_config('request.jwt.claims',jsonb_build_object('sub',gen_random_uuid(),'role','authenticated')::text,true);
  if exists(select 1 from public.technical_employees where project_id=site)
    or exists(select 1 from public.material_transactions where project_id=site)
    or exists(select 1 from public.account_entries where project_id=site) then
    raise exception 'Site isolation failed for an unrelated authenticated identity.';
  end if;
  begin
    perform public.save_web_technical_attendance_day(site,test_day,repeat('0',64),gen_random_uuid(),payload);
    raise exception 'Unauthorized attendance save incorrectly accepted.';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.technical_employees(organization_id,project_id,name,designation,employee_type)
      values(org,site,'Unauthorized fixture','Helper','non_technical');
    raise exception 'Unauthorized roster write incorrectly accepted.';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
end $$;
rollback;
select true as passed, 'Workforce, attendance, zero labour, four materials, daily expenses, custom placements, deletion previews and site isolation; all writes rolled back' as coverage;
