-- Add a built-in metric without resetting any existing site configuration.
set local lock_timeout = '5s';
alter table public.project_tracking_workspaces drop constraint tracking_workspace_builtin_items;
alter table public.project_tracking_workspaces add constraint tracking_workspace_builtin_items
 check (hidden_items <@ array['diesel','machinery','daily-machinery-usage','employees','non-technical-employees','attendance','labour','materials','inventory','steel','cement','fine-aggregate','coarse-aggregate','concrete','stores','work','work-log','daily-work-notes','accounts','issues']::text[]);
alter table public.default_tracking_entries drop constraint default_tracking_entries_metric_id_check;
alter table public.default_tracking_entries add constraint default_tracking_entries_metric_id_check
 check (metric_id in ('machinery','diesel','daily-machinery-usage','employees','non-technical-employees','attendance','labour','steel','cement','fine-aggregate','coarse-aggregate','accounts','work','work-log','daily-work-notes','stores','issues'));
create unique index default_tracking_machine_usage_one_per_day on public.default_tracking_entries(project_id,record_date,(field_values->>'machineId')) where metric_id='daily-machinery-usage';
create or replace function private.default_tracking_catalog() returns jsonb
language sql immutable security invoker set search_path = '' as $catalog$
 select '{"machinery":{"collection":"machines","table":"machines","description":"Manage the machines working on this site.","parameters":[{"id":"name","name":"Machine name","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"type","name":"Machine type","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"identification","name":"Registration / identification","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"status","name":"Status","dataType":"text","unit":"","required":true,"showOnDashboard":false}]},"diesel":{"collection":"diesel","table":"diesel_logs","description":"Track diesel filled into site machinery.","parameters":[{"id":"date","name":"Date","dataType":"date","unit":"","required":true,"showOnDashboard":false},{"id":"machineId","name":"Machine","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"litres","name":"Diesel filled (L)","dataType":"number","unit":"L","required":true,"showOnDashboard":false},{"id":"costPerLitre","name":"Cost per litre (₹)","dataType":"number","unit":"₹ / L","required":true,"showOnDashboard":false},{"id":"meterReading","name":"Meter reading","dataType":"number","unit":"machine meter","required":true,"showOnDashboard":false},{"id":"photo","name":"Meter photo","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"billPhoto","name":"Diesel bill photo","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"notes","name":"Notes","dataType":"text","unit":"","required":false,"showOnDashboard":false}]},"daily-machinery-usage":{"collection":"defaultTrackingEntries","table":"default_tracking_entries","description":"Record each machine’s daily use in one fleet sheet.","parameters":[{"id":"date","name":"Date","dataType":"date","unit":"","required":true,"showOnDashboard":false},{"id":"machineId","name":"Machine","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"machineName","name":"Machine name","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"status","name":"Usage status","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"method","name":"Entry method","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"unit","name":"Meter unit","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"opening","name":"Opening reading","dataType":"number","unit":"","required":false,"showOnDashboard":false},{"id":"closing","name":"Closing reading","dataType":"number","unit":"","required":false,"showOnDashboard":false},{"id":"quantity","name":"Usage","dataType":"number","unit":"","required":false,"showOnDashboard":false},{"id":"remarks","name":"Remarks","dataType":"text","unit":"","required":false,"showOnDashboard":false}]},"employees":{"collection":"employees","table":"technical_employees","description":"Manage this site’s technical employees.","parameters":[{"id":"employeeType","name":"Employee type","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"name","name":"Name","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"designation","name":"Designation","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"code","name":"Employee code","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"status","name":"Status","dataType":"text","unit":"","required":true,"showOnDashboard":false}]},"non-technical-employees":{"collection":"employees","table":"technical_employees","description":"Manage this site’s non-technical employees.","parameters":[{"id":"employeeType","name":"Employee type","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"name","name":"Name","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"designation","name":"Designation","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"code","name":"Employee code","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"status","name":"Status","dataType":"text","unit":"","required":true,"showOnDashboard":false}]},"attendance":{"collection":"attendance","table":"technical_attendance","description":"Mark technical and non-technical employees for the selected day and save together.","parameters":[{"id":"date","name":"Date","dataType":"date","unit":"","required":true,"showOnDashboard":false},{"id":"employeeId","name":"Employee","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"status","name":"Attendance status","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"notes","name":"Notes","dataType":"text","unit":"","required":false,"showOnDashboard":false}]},"labour":{"collection":"labour","table":"labour_attendance","description":"Record the daily number of labourers on site.","parameters":[{"id":"date","name":"Date","dataType":"date","unit":"","required":true,"showOnDashboard":false},{"id":"count","name":"Labourers present","dataType":"number","unit":"people","required":true,"showOnDashboard":false},{"id":"notes","name":"Notes","dataType":"text","unit":"","required":false,"showOnDashboard":false}]},"accounts":{"collection":"accounts","table":"account_entries","description":"Record expenses by date, description and amount in rupees.","parameters":[{"id":"date","name":"Date","dataType":"date","unit":"","required":true,"showOnDashboard":false},{"id":"type","name":"Entry type","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"categoryId","name":"Category","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"description","name":"Description","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"amount","name":"Amount (₹)","dataType":"number","unit":"₹","required":true,"showOnDashboard":false},{"id":"paymentMode","name":"Payment mode","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"party","name":"Paid to / received from","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"reference","name":"Reference number","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"photo","name":"Bill / receipt photo","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"notes","name":"Notes","dataType":"text","unit":"","required":false,"showOnDashboard":false}]},"work-log":{"collection":"workLogs","table":"work_logs","description":"Record the quantity of work executed each day.","parameters":[{"id":"date","name":"Date","dataType":"date","unit":"","required":true,"showOnDashboard":false},{"id":"description","name":"Description of work","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"unit","name":"Unit","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"quantity","name":"Quantity executed","dataType":"number","unit":"","required":true,"showOnDashboard":false},{"id":"remarks","name":"Remarks","dataType":"text","unit":"","required":false,"showOnDashboard":false}]},"daily-work-notes":{"collection":"workLogs","table":"work_logs","description":"Keep a written record of works executed each day.","parameters":[{"id":"date","name":"Date","dataType":"date","unit":"","required":true,"showOnDashboard":false},{"id":"works","name":"Works executed","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"remarks","name":"General remarks","dataType":"text","unit":"","required":false,"showOnDashboard":false}]},"work":{"collection":"workLogs","table":"work_logs","description":"Record the construction work completed or underway on site.","parameters":[{"id":"date","name":"Date","dataType":"date","unit":"","required":true,"showOnDashboard":false},{"id":"activityId","name":"Activity type","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"location","name":"Location / site area","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"quantity","name":"Quantity","dataType":"number","unit":"activity unit","required":false,"showOnDashboard":false},{"id":"unit","name":"Unit","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"status","name":"Status","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"description","name":"Description","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"notes","name":"Notes","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"name","name":"Activity name","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"defaultUnit","name":"Default unit","dataType":"text","unit":"","required":false,"showOnDashboard":false}]},"stores":{"collection":"storeUsage","table":"store_usage","description":"Record use of the items kept on this site. Item setup and its units stay unchanged.","parameters":[{"id":"date","name":"Date","dataType":"date","unit":"","required":true,"showOnDashboard":false},{"id":"storeItemId","name":"Store item","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"used","name":"Used today?","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"quantity","name":"Quantity used","dataType":"number","unit":"item unit","required":false,"showOnDashboard":false},{"id":"team","name":"Used by / team","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"workArea","name":"Work area","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"notes","name":"Notes","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"name","name":"Item name","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"category","name":"Category","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"specification","name":"Specification","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"totalQuantity","name":"Total owned quantity","dataType":"number","unit":"item unit","required":true,"showOnDashboard":false},{"id":"unit","name":"Unit","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"status","name":"Status","dataType":"text","unit":"","required":true,"showOnDashboard":false}]},"issues":{"collection":"issues","table":"site_issues","description":"Report site problems and keep their resolution up to date.","parameters":[{"id":"date","name":"Date","dataType":"date","unit":"","required":true,"showOnDashboard":false},{"id":"time","name":"Time","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"type","name":"Issue type","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"title","name":"Title","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"description","name":"Description","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"severity","name":"Severity","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"status","name":"Status","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"machineId","name":"Related machine","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"storeItemId","name":"Related store item","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"location","name":"Site location","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"reportedBy","name":"Reported by","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"photo","name":"Issue photo","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"resolutionNotes","name":"Resolution notes","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"resolvedDate","name":"Resolved date","dataType":"date","unit":"","required":false,"showOnDashboard":false}]},"steel":{"collection":"transactions","table":"material_transactions","description":"Record dated steel receipts and consumption in tonnes.","parameters":[{"id":"type","name":"Transaction type","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"quantity","name":"Quantity","dataType":"number","unit":"tonnes","required":true,"showOnDashboard":false},{"id":"date","name":"Date","dataType":"date","unit":"","required":true,"showOnDashboard":false},{"id":"supplier","name":"Supplier","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"reference","name":"Invoice / challan / reference","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"vehicle","name":"Vehicle number","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"notes","name":"Notes","dataType":"text","unit":"","required":false,"showOnDashboard":false}]},"cement":{"collection":"transactions","table":"material_transactions","description":"Record dated cement receipts and consumption in bags.","parameters":[{"id":"type","name":"Transaction type","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"quantity","name":"Quantity","dataType":"number","unit":"bags","required":true,"showOnDashboard":false},{"id":"date","name":"Date","dataType":"date","unit":"","required":true,"showOnDashboard":false},{"id":"supplier","name":"Supplier","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"reference","name":"Invoice / challan / reference","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"vehicle","name":"Vehicle number","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"notes","name":"Notes","dataType":"text","unit":"","required":false,"showOnDashboard":false}]},"fine-aggregate":{"collection":"transactions","table":"material_transactions","description":"Record dated fine aggregate receipts and consumption in m³.","parameters":[{"id":"type","name":"Transaction type","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"quantity","name":"Quantity","dataType":"number","unit":"m³","required":true,"showOnDashboard":false},{"id":"date","name":"Date","dataType":"date","unit":"","required":true,"showOnDashboard":false},{"id":"supplier","name":"Supplier","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"reference","name":"Invoice / challan / reference","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"vehicle","name":"Vehicle number","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"notes","name":"Notes","dataType":"text","unit":"","required":false,"showOnDashboard":false}]},"coarse-aggregate":{"collection":"transactions","table":"material_transactions","description":"Record dated coarse aggregate receipts and consumption in m³.","parameters":[{"id":"type","name":"Transaction type","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"quantity","name":"Quantity","dataType":"number","unit":"m³","required":true,"showOnDashboard":false},{"id":"date","name":"Date","dataType":"date","unit":"","required":true,"showOnDashboard":false},{"id":"supplier","name":"Supplier","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"reference","name":"Invoice / challan / reference","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"vehicle","name":"Vehicle number","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"notes","name":"Notes","dataType":"text","unit":"","required":false,"showOnDashboard":false}]}}'::jsonb;
$catalog$;

create or replace function private.default_tracking_record_values(site uuid, metric text) returns setof jsonb
language plpgsql security invoker set search_path = '' as $$
#variable_conflict use_column
declare spec jsonb:=private.default_tracking_catalog()->metric; predicate text:='';
begin
 if spec is null then raise exception 'Unknown default metric.' using errcode='23514'; end if;
 if metric in ('work-log','daily-work-notes','daily-machinery-usage') then
  return query select e.field_values from public.default_tracking_entries e where e.project_id=site and e.metric_id=metric;
  return;
 end if;
 if metric in ('steel','cement','fine-aggregate','coarse-aggregate') then
  predicate:=format(' and material=%L',replace(metric,'-','_'));
 elsif metric in ('employees','non-technical-employees') then
  predicate:=format(' and employee_type=%L',case when metric='employees' then 'technical' else 'non_technical' end);
 elsif metric='accounts' then predicate:=' and entry_type=''expense'''; end if;
 return query execute format('select tracking_values from public.%I where project_id=$1%s',spec->>'table',predicate) using site;
end $$;

create or replace function private.default_template_snapshot(site uuid, metric text) returns jsonb
language sql stable security invoker set search_path='' as $$
 select (case when metric='daily-work-notes' then
   jsonb_set(jsonb_set(template, '{group}', '"Daily Work"'::jsonb), '{name}',
     case when template->>'name'='Daily Work Notes' then '"Work Diary"'::jsonb else template->'name' end)
   else template end) || jsonb_build_object('version',coalesce((select max((v->>'version')::integer)
     from public.project_tracking_workspaces w,jsonb_array_elements(w.default_metric_versions) v
     where w.project_id=site and v->>'id'=metric),1))
 from (select coalesce((select m from public.project_tracking_workspaces w,
       jsonb_array_elements(w.default_metric_overrides) m where w.project_id=site and m->>'id'=metric),
       jsonb_build_object('id',metric,
         'name',case metric when 'diesel' then 'Diesel Log' when 'daily-machinery-usage' then 'Daily Machinery Usage' when 'machinery' then 'Machinery'
           when 'employees' then 'Technical Employees' when 'non-technical-employees' then 'Non-Technical Employees'
           when 'attendance' then 'Daily Attendance' when 'labour' then 'Labour Count / Day'
           when 'steel' then 'Steel' when 'cement' then 'Cement' when 'fine-aggregate' then 'Fine Aggregate'
           when 'coarse-aggregate' then 'Coarse Aggregate' when 'stores' then 'Stores'
           when 'work-log' then 'Work Log' when 'daily-work-notes' then 'Work Diary'
           when 'work' then 'Daily Work' when 'accounts' then 'Daily Expenses'
           when 'issues' then 'Reports / Issues' end,
         'description',private.default_tracking_catalog()->metric->>'description',
         'group',case when metric in ('machinery','diesel','daily-machinery-usage') then 'Machinery'
           when metric in ('employees','non-technical-employees','attendance','labour') then 'Attendance'
           when metric in ('steel','cement','fine-aggregate','coarse-aggregate') then 'Materials'
           when metric='accounts' then 'Accounts' when metric in ('work','work-log','daily-work-notes') then 'Daily Work'
           else 'Site Operations' end,
         'parameters',private.default_tracking_catalog()->metric->'parameters')) as template) source;
$$;

create or replace function private.validate_default_tracking_overrides() returns trigger
language plpgsql security invoker set search_path = '' as $$
#variable_conflict use_column
declare
 catalog jsonb:=private.default_tracking_catalog(); metric jsonb; previous jsonb; p jsonb; core jsonb; replacement jsonb;
 groups text[]; names text[];
begin
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('default-tracking:'||new.project_id::text,0));
 if jsonb_typeof(new.default_group_overrides) is distinct from 'array' or jsonb_array_length(new.default_group_overrides)>7
  or jsonb_typeof(new.default_metric_overrides) is distinct from 'array' or jsonb_array_length(new.default_metric_overrides)>17 then
  raise exception 'Invalid default configuration lists.' using errcode='23514'; end if;
 select array['Machinery','Attendance','Materials','Accounts','Daily Work','Work Diary','Site Operations'] || coalesce(array_agg(g->>'id'),'{}') into groups from jsonb_array_elements(new.tracking_groups) g;
 if exists(select 1 from jsonb_array_elements(new.default_group_overrides) g where
   jsonb_typeof(g) is distinct from 'object' or coalesce(g->>'id','') not in ('Machinery','Attendance','Materials','Accounts','Daily Work','Work Diary','Site Operations')
   or jsonb_typeof(g->'name') is distinct from 'string' or length(btrim(coalesce(g->>'name',''))) not between 1 and 100
   or jsonb_typeof(g->'description') is distinct from 'string' or length(g->>'description')>2000)
  or jsonb_array_length(new.default_group_overrides)<>(select count(distinct g->>'id') from jsonb_array_elements(new.default_group_overrides) g) then
  raise exception 'Invalid default group configuration.' using errcode='23514'; end if;
 select array_agg(lower(btrim(name))) into names from (
  select coalesce((select g->>'name' from jsonb_array_elements(new.default_group_overrides) g where g->>'id'=id),case when id='Attendance' then 'Workforce' else id end) as name
  from unnest(array['Machinery','Attendance','Materials','Accounts','Daily Work','Work Diary','Site Operations']) id
  union all select g->>'name' from jsonb_array_elements(new.tracking_groups) g
  union all select unnest(array['Dashboard','Settings','Site Settings'])
 ) all_names;
 if cardinality(names)<>(select count(distinct name) from unnest(names) name) then
  raise exception 'Choose a unique tracking group display name.' using errcode='23514'; end if;
 if jsonb_array_length(new.default_metric_overrides)<>(select count(distinct m->>'id') from jsonb_array_elements(new.default_metric_overrides) m) then
  raise exception 'Default metric IDs cannot be duplicated.' using errcode='23514'; end if;
 for metric in select value from jsonb_array_elements(new.default_metric_overrides) loop
  if jsonb_typeof(metric) is distinct from 'object' or not(catalog ? coalesce(metric->>'id',''))
   or jsonb_typeof(metric->'name') is distinct from 'string' or length(btrim(coalesce(metric->>'name',''))) not between 1 and 200
   or jsonb_typeof(metric->'description') is distinct from 'string' or length(metric->>'description')>2000
   or not coalesce(metric->>'group'=any(groups),false) or metric->>'group'=any(new.deleted_groups)
   or jsonb_typeof(metric->'parameters') is distinct from 'array' then
   raise exception 'Choose a valid default metric and group belonging to this site.' using errcode='23514'; end if;
  if jsonb_array_length(metric->'parameters') not between 1 and 50
   or jsonb_array_length(metric->'parameters')<>(select count(distinct p->>'id') from jsonb_array_elements(metric->'parameters') p)
   or jsonb_array_length(metric->'parameters')<>(select count(distinct lower(btrim(p->>'name'))) from jsonb_array_elements(metric->'parameters') p)
   or exists(select 1 from jsonb_array_elements(metric->'parameters') p where private.valid_default_parameter(p) is distinct from true) then
   raise exception 'Provide unique valid parameters and between 1 and 50 fields.' using errcode='23514'; end if;

 end loop;
 return new;
end $$;

-- A usage grant includes the machine roster needed to identify the fleet. The
-- Machinery record page still has its independent metric-level route guard.
drop policy tracking_metric_view on public.machines;
create policy tracking_metric_view on public.machines as restrictive for select to authenticated
 using (private.can_view_tracking_metric(project_id,'machinery') or private.can_view_tracking_metric(project_id,'daily-machinery-usage'));
drop policy tracking_metric_view on public.default_tracking_entries;
create policy tracking_metric_view on public.default_tracking_entries as restrictive for select to authenticated
 using (private.can_view_tracking_metric(project_id,metric_id) or
  (metric_id='machinery' and private.can_view_tracking_metric(project_id,'daily-machinery-usage')));

create function private.guard_daily_machinery_usage() returns trigger
language plpgsql security definer set search_path='' as $$
declare machine_unit text; machine_status text; opening numeric; closing numeric; quantity numeric;
begin
 if new.metric_id<>'daily-machinery-usage' then return new; end if;
 if tg_op='UPDATE' and (new.record_date<>old.record_date or new.field_values->>'machineId' is distinct from old.field_values->>'machineId'
   or new.field_values->>'machineName' is distinct from old.field_values->>'machineName') then
  raise exception 'The saved machine and sheet date cannot change.' using errcode='23514'; end if;
 if not private.can_enter_tracking_metric(new.project_id,'daily-machinery-usage') then
  raise exception 'Daily machinery usage access denied.' using errcode='42501'; end if;
 if new.field_values->>'date' is distinct from new.record_date::text then
  raise exception 'The usage date must match the sheet date.' using errcode='23514'; end if;
 if coalesce(new.field_values->>'machineId','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
  raise exception 'Choose a machine on this site.' using errcode='23514'; end if;
 select m.meter_unit,m.status::text into machine_unit,machine_status from public.machines m
  where m.id=(new.field_values->>'machineId')::uuid and m.project_id=new.project_id and m.organization_id=new.organization_id;
 if not found then
  select e.field_values->>'meterUnit',e.field_values->>'status' into machine_unit,machine_status from public.default_tracking_entries e
   where e.id=(new.field_values->>'machineId')::uuid and e.project_id=new.project_id and e.organization_id=new.organization_id and e.metric_id='machinery';
 end if;
 if machine_status is null then
  if tg_op='INSERT' then raise exception 'Choose a machine on this site.' using errcode='23514'; end if;
 elsif tg_op='INSERT' and lower(machine_status)<>'active' then
  raise exception 'New usage can only be recorded for an active machine.' using errcode='23514'; end if;
 if coalesce(new.field_values->>'status','') not in ('Used','Not used','Not recorded') then
  raise exception 'Choose a valid usage status.' using errcode='23514'; end if;
 if new.field_values->>'status'<>'Used' then
  if coalesce(new.field_values->>'quantity','')<>'' or coalesce(new.field_values->>'method','')<>'' then
   raise exception 'Only a Used machine can have a usage quantity.' using errcode='23514'; end if;
  return new;
 end if;
 if coalesce(new.field_values->>'unit','') not in ('Hours','Kilometres') then
  raise exception 'Choose Hours or Kilometres.' using errcode='23514'; end if;
 if machine_unit in ('Hours','Kilometres') and machine_unit<>new.field_values->>'unit'
   and not (tg_op='UPDATE' and old.field_values->>'unit'=new.field_values->>'unit') then
  raise exception 'Use the machine configured meter unit.' using errcode='23514'; end if;
 if coalesce(new.field_values->>'method','') not in ('Meter readings','Direct entry') then
  raise exception 'Choose meter readings or direct entry.' using errcode='23514'; end if;
 if coalesce(new.field_values->>'quantity','') !~ '^([0-9]+([.][0-9]*)?|[.][0-9]+)$' then
  raise exception 'Usage must be zero or greater.' using errcode='23514'; end if;
 quantity:=(new.field_values->>'quantity')::numeric;
 if new.field_values->>'method'='Meter readings' then
  if coalesce(new.field_values->>'opening','') !~ '^([0-9]+([.][0-9]*)?|[.][0-9]+)$'
   or coalesce(new.field_values->>'closing','') !~ '^([0-9]+([.][0-9]*)?|[.][0-9]+)$' then
   raise exception 'Enter valid opening and closing readings.' using errcode='23514'; end if;
  opening:=(new.field_values->>'opening')::numeric; closing:=(new.field_values->>'closing')::numeric;
  if closing<opening then raise exception 'Closing is below opening. Use direct entry if the meter was replaced.' using errcode='23514'; end if;
  if quantity<>round(closing-opening,6) then raise exception 'Usage must equal closing minus opening.' using errcode='23514'; end if;
 elsif coalesce(new.field_values->>'opening','')<>'' or coalesce(new.field_values->>'closing','')<>'' then
  raise exception 'Direct entry cannot also include meter readings.' using errcode='23514'; end if;
 return new;
end $$;
create trigger default_tracking_entries_machine_usage_guard before insert or update on public.default_tracking_entries
 for each row execute function private.guard_daily_machinery_usage();
revoke all on function private.guard_daily_machinery_usage() from public,anon;


-- Include the built-in in the existing removed-items history workflow.
CREATE OR REPLACE FUNCTION private.tracking_deletion_plan (
  site        uuid,
  target_kind text,
  target_id   text
)
  RETURNS jsonb
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
declare
 w public.project_tracking_workspaces;
 override jsonb;
 org uuid;
 known jsonb := '{"daily-machinery-usage":{"name":"Daily Machinery Usage","group":"Machinery","tables":[]},"diesel":{"name":"Diesel Log","group":"Machinery","tables":["diesel_logs"]},"machinery":{"name":"Machinery","group":"Machinery","tables":["diesel_logs","machines"]},"employees":{"name":"Technical Employees","group":"Attendance","tables":["technical_attendance","technical_employees"]},"attendance":{"name":"Daily Attendance","group":"Attendance","tables":["technical_attendance"]},"labour":{"name":"Labour Count / Day","group":"Attendance","tables":["labour_attendance"]},"materials":{"name":"Material Log","group":"Materials","tables":["material_transactions"],"retired":true},"inventory":{"name":"Inventory","group":"Materials","tables":[],"retired":true},"steel":{"name":"Steel","group":"Materials","tables":["material_transactions"],"material":"steel"},"concrete":{"name":"Concrete Consumption","group":"Materials","tables":["concrete_consumption"],"retired":true},"stores":{"name":"Stores","group":"Site Operations","tables":["store_usage","store_items"]},"work":{"name":"Daily Work","group":"Daily Work","tables":["work_logs","work_activities"]},"accounts":{"name":"Daily Expenses","group":"Accounts","tables":["account_entries"]},"issues":{"name":"Reports / Issues","group":"Site Operations","tables":["site_issues"]},"non-technical-employees":{"name":"Non-Technical Employees","group":"Attendance","tables":["technical_attendance","technical_employees"]},"cement":{"name":"Cement","group":"Materials","tables":["material_transactions"],"material":"cement"},"fine-aggregate":{"name":"Fine Aggregate","group":"Materials","tables":["material_transactions"],"material":"fine_aggregate"},"coarse-aggregate":{"name":"Coarse Aggregate","group":"Materials","tables":["material_transactions"],"material":"coarse_aggregate"},"work-log":{"name":"Work Log","group":"Daily Work","tables":[]},"daily-work-notes":{"name":"Daily Work Notes","group":"Work Diary","tables":[]}}'::jsonb;
 label text;
 group_ref text;
 definition uuid;
 defaults text[] := '{}';
 definitions uuid[] := '{}';
 tables text[] := '{}';
 table_name text;
 row_ids uuid[];
 row_hash text;
 predicate text;
 datasets jsonb := '{}';
 signature text;
 total integer := 0;
 details text := 'The selected item and its configuration will be permanently deleted for this site only. Erased records cannot be restored. Audit metadata is kept without recorded values.';
begin
 if auth.uid() is null or not private.is_project_admin(site) then
  raise exception 'Only an approved Super Admin can permanently delete tracking items.' using errcode='42501';
 end if;
 select organization_id into org from public.projects where id=site;
 select * into w from public.project_tracking_workspaces where id=site and organization_id=org;
 for override in select value from jsonb_array_elements(w.default_metric_overrides) loop
  known:=jsonb_set(known,array[override->>'id'],(known->(override->>'id')) || jsonb_build_object('name',override->>'name','group',override->>'group'));
 end loop;
 if w.id is null then raise exception 'Remove this item from the active layout before permanently deleting it.' using errcode='23514'; end if;
 if target_kind='group' then
  if not (target_id=any(w.hidden_groups)) or target_id=any(w.deleted_groups) then
   raise exception 'Remove this item from the active layout before permanently deleting it.' using errcode='23514';
  end if;
  select g->>'name' into label from jsonb_array_elements(w.tracking_groups) g where g->>'id'=target_id;
  if target_id in ('Machinery','Attendance','Materials','Accounts','Daily Work','Work Diary','Site Operations') then label:=case when target_id='Attendance' then 'Workforce' else target_id end; end if;
  label:=coalesce((select g->>'name' from jsonb_array_elements(w.default_group_overrides) g where g->>'id'=target_id),label);
  if label is null then raise exception 'Tracking group not found for this site.' using errcode='23514'; end if;
  select coalesce(array_agg(key),'{}') into defaults from jsonb_each(known) where value->>'group'=target_id and not coalesce((value->>'retired')::boolean,false) and not(key=any(w.deleted_items));
  select coalesce(array_agg(d.id),'{}') into definitions from public.custom_tracking_definitions d
   where d.project_id=site and d.organization_id=org and coalesce((select item->>'group' from jsonb_array_elements(w.custom_items) item where item->>'definitionId'=d.id::text),'Site Operations')=target_id;
 elsif target_kind='metric' and known ? target_id then
  label:=known->target_id->>'name'; group_ref:=known->target_id->>'group';
  if target_id=any(w.deleted_items) or group_ref=any(w.deleted_groups) or not(target_id=any(w.hidden_items) or group_ref=any(w.hidden_groups)) then
   raise exception 'Remove this item from the active layout before permanently deleting it.' using errcode='23514';
  end if;
  defaults:=array[target_id];
 elsif target_kind='metric' and target_id ~* '^custom:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
  definition:=substring(target_id from 8)::uuid;
  select name into label from public.custom_tracking_definitions where id=definition and project_id=site and organization_id=org;
  if label is null then raise exception 'Tracking metric not found for this site.' using errcode='23514'; end if;
  if exists(select 1 from jsonb_array_elements(w.custom_items) item where item->>'definitionId'=definition::text and not coalesce((item->>'hidden')::boolean,false) and not(item->>'group'=any(w.hidden_groups))) then
   raise exception 'Remove this item from the active layout before permanently deleting it.' using errcode='23514';
  end if;
  definitions:=array[definition];
 else raise exception 'Choose a tracking item belonging to this site.' using errcode='23514'; end if;
 select coalesce(array_agg(distinct t order by t),'{}') into tables from jsonb_each(known) k,
  lateral jsonb_array_elements_text(k.value->'tables') t where k.key=any(defaults);
 if cardinality(defaults)>0 then tables:=tables || array['default_tracking_entries'];end if;
 if cardinality(definitions)>0 then tables:=tables || array['custom_tracking_definitions','custom_tracking_entries']; end if;
 signature:=to_jsonb(w)::text || target_kind || target_id;
 foreach table_name in array tables loop
  predicate:='';
  if table_name='material_transactions' and not('materials'=any(defaults)) then
   predicate:=' and material::text in (select value->>''material'' from jsonb_each($4) where key=any($5))'; end if;
  if table_name in ('technical_employees','technical_attendance') and not('attendance'=any(defaults)) then
   predicate:=case when table_name='technical_employees' then ' and employee_type in (select case key when ''employees'' then ''technical'' else ''non_technical'' end from unnest($5) key where key in (''employees'',''non-technical-employees''))'
   else ' and employee_id in (select id from public.technical_employees where project_id=$1 and organization_id=$2 and employee_type in (select case key when ''employees'' then ''technical'' else ''non_technical'' end from unnest($5) key where key in (''employees'',''non-technical-employees'')))' end; end if;
  if table_name='account_entries' then predicate:=' and entry_type=''expense'''; end if;
  if table_name='custom_tracking_definitions' then predicate:=' and id=any($3)'; end if;
  if table_name='default_tracking_entries' then predicate:=' and (metric_id=any($5) or (''machinery''=any($5) and metric_id=''diesel'' and field_values->>''machineId'' in (select id::text from public.machines where project_id=$1 union all select id::text from public.default_tracking_entries where project_id=$1 and metric_id=''machinery'')) or ((''employees''=any($5) or ''non-technical-employees''=any($5)) and metric_id=''attendance'' and field_values->>''employeeId'' in (select id::text from public.technical_employees where project_id=$1 and employee_type in (select case key when ''employees'' then ''technical'' else ''non_technical'' end from unnest($5) key where key in (''employees'',''non-technical-employees'')) union all select id::text from public.default_tracking_entries where project_id=$1 and metric_id=any($5))))';end if;
  if table_name='custom_tracking_entries' then predicate:=' and definition_id=any($3)'; end if;
  execute format('select coalesce(array_agg(id order by id),''{}''),md5(coalesce(string_agg(id::text || md5(to_jsonb(r)::text),'','' order by id),'''')) from public.%I r where project_id=$1 and organization_id=$2%s',table_name,predicate)
   into row_ids,row_hash using site,org,definitions,known,defaults;
  datasets:=datasets || jsonb_build_object(table_name,to_jsonb(row_ids));
  signature:=signature || table_name || row_hash;
  if table_name<>'custom_tracking_definitions' then total:=total+cardinality(row_ids); end if;
 end loop;
 if 'machinery'=any(defaults) then details:=details || ' Machinery and its diesel entries will be erased; machinery references on reports will be cleared.'; end if;
 if 'employees'=any(defaults) then details:=details || ' Technical employee details and attendance will be erased.'; end if;
 if 'stores'=any(defaults) then details:=details || ' Store items and usage will be erased; store references on reports will be cleared.'; end if;
 if 'inventory'=any(defaults) and not('materials'=any(defaults)) then details:=details || ' Inventory has no independent records. Its source Material Log records will be kept.'; end if;
 if 'steel'=any(defaults) and not('materials'=any(defaults)) then details:=details || ' Selected material receipts and consumption will be erased; other materials will be kept.'; end if;
 if cardinality(defaults)>0 or target_id in ('Machinery','Attendance','Materials','Accounts','Daily Work','Work Diary','Site Operations') then details:=details || ' Default templates can be added again with Load defaults, but erased data will not return.'; end if;
 return jsonb_build_object('label',label,'recordCount',total,'signature',md5(signature),'details',details,'datasets',datasets,'defaults',defaults,'definitions',definitions);
end;
$function$;
