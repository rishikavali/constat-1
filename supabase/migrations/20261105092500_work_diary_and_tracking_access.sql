-- Add two versioned tracking defaults and separate per-metric view/edit grants.
-- Existing site-wide read access is retained for old metrics. The new defaults
-- are not granted to employees until a Super Admin selects an access level.
set local lock_timeout = '5s';

alter table public.project_tracking_workspaces drop constraint tracking_workspace_builtin_items;
alter table public.project_tracking_workspaces add constraint tracking_workspace_builtin_items
 check (hidden_items <@ array['diesel','machinery','employees','non-technical-employees','attendance','labour','materials','inventory','steel','cement','fine-aggregate','coarse-aggregate','concrete','stores','work','work-log','daily-work-notes','accounts','issues']::text[]);
alter table public.project_tracking_workspaces drop constraint tracking_workspace_deleted_groups;
alter table public.project_tracking_workspaces add constraint tracking_workspace_deleted_groups
 check (deleted_groups <@ hidden_groups and deleted_groups <@ array['Machinery','Attendance','Materials','Accounts','Daily Work','Work Diary','Site Operations']::text[]);
alter table public.default_tracking_entries drop constraint default_tracking_entries_metric_id_check;
alter table public.default_tracking_entries add constraint default_tracking_entries_metric_id_check
 check (metric_id in ('machinery','diesel','employees','non-technical-employees','attendance','labour','steel','cement','fine-aggregate','coarse-aggregate','accounts','work','work-log','daily-work-notes','stores','issues'));
create unique index default_tracking_diary_one_per_day on public.default_tracking_entries(project_id,record_date)
 where metric_id='daily-work-notes';


create or replace function private.default_tracking_catalog() returns jsonb
language sql immutable security invoker set search_path = '' as $catalog$
 select '{"machinery":{"collection":"machines","table":"machines","description":"Manage the machines working on this site.","parameters":[{"id":"name","name":"Machine name","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"type","name":"Machine type","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"identification","name":"Registration / identification","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"status","name":"Status","dataType":"text","unit":"","required":true,"showOnDashboard":false}]},"diesel":{"collection":"diesel","table":"diesel_logs","description":"Track diesel filled into site machinery.","parameters":[{"id":"date","name":"Date","dataType":"date","unit":"","required":true,"showOnDashboard":false},{"id":"machineId","name":"Machine","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"litres","name":"Diesel filled (L)","dataType":"number","unit":"L","required":true,"showOnDashboard":false},{"id":"costPerLitre","name":"Cost per litre (₹)","dataType":"number","unit":"₹ / L","required":true,"showOnDashboard":false},{"id":"meterReading","name":"Meter reading","dataType":"number","unit":"machine meter","required":true,"showOnDashboard":false},{"id":"photo","name":"Meter photo","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"billPhoto","name":"Diesel bill photo","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"notes","name":"Notes","dataType":"text","unit":"","required":false,"showOnDashboard":false}]},"employees":{"collection":"employees","table":"technical_employees","description":"Manage this site’s technical employees.","parameters":[{"id":"employeeType","name":"Employee type","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"name","name":"Name","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"designation","name":"Designation","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"code","name":"Employee code","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"status","name":"Status","dataType":"text","unit":"","required":true,"showOnDashboard":false}]},"non-technical-employees":{"collection":"employees","table":"technical_employees","description":"Manage this site’s non-technical employees.","parameters":[{"id":"employeeType","name":"Employee type","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"name","name":"Name","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"designation","name":"Designation","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"code","name":"Employee code","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"status","name":"Status","dataType":"text","unit":"","required":true,"showOnDashboard":false}]},"attendance":{"collection":"attendance","table":"technical_attendance","description":"Mark technical and non-technical employees for the selected day and save together.","parameters":[{"id":"date","name":"Date","dataType":"date","unit":"","required":true,"showOnDashboard":false},{"id":"employeeId","name":"Employee","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"status","name":"Attendance status","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"notes","name":"Notes","dataType":"text","unit":"","required":false,"showOnDashboard":false}]},"labour":{"collection":"labour","table":"labour_attendance","description":"Record the daily number of labourers on site.","parameters":[{"id":"date","name":"Date","dataType":"date","unit":"","required":true,"showOnDashboard":false},{"id":"count","name":"Labourers present","dataType":"number","unit":"people","required":true,"showOnDashboard":false},{"id":"notes","name":"Notes","dataType":"text","unit":"","required":false,"showOnDashboard":false}]},"accounts":{"collection":"accounts","table":"account_entries","description":"Record expenses by date, description and amount in rupees.","parameters":[{"id":"date","name":"Date","dataType":"date","unit":"","required":true,"showOnDashboard":false},{"id":"type","name":"Entry type","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"categoryId","name":"Category","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"description","name":"Description","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"amount","name":"Amount (₹)","dataType":"number","unit":"₹","required":true,"showOnDashboard":false},{"id":"paymentMode","name":"Payment mode","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"party","name":"Paid to / received from","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"reference","name":"Reference number","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"photo","name":"Bill / receipt photo","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"notes","name":"Notes","dataType":"text","unit":"","required":false,"showOnDashboard":false}]},"work-log":{"collection":"workLogs","table":"work_logs","description":"Record the quantity of work executed each day.","parameters":[{"id":"date","name":"Date","dataType":"date","unit":"","required":true,"showOnDashboard":false},{"id":"description","name":"Description of work","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"unit","name":"Unit","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"quantity","name":"Quantity executed","dataType":"number","unit":"","required":true,"showOnDashboard":false},{"id":"remarks","name":"Remarks","dataType":"text","unit":"","required":false,"showOnDashboard":false}]},"daily-work-notes":{"collection":"workLogs","table":"work_logs","description":"Keep a written record of works executed each day.","parameters":[{"id":"date","name":"Date","dataType":"date","unit":"","required":true,"showOnDashboard":false},{"id":"works","name":"Works executed","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"remarks","name":"General remarks","dataType":"text","unit":"","required":false,"showOnDashboard":false}]},"work":{"collection":"workLogs","table":"work_logs","description":"Record the construction work completed or underway on site.","parameters":[{"id":"date","name":"Date","dataType":"date","unit":"","required":true,"showOnDashboard":false},{"id":"activityId","name":"Activity type","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"location","name":"Location / site area","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"quantity","name":"Quantity","dataType":"number","unit":"activity unit","required":false,"showOnDashboard":false},{"id":"unit","name":"Unit","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"status","name":"Status","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"description","name":"Description","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"notes","name":"Notes","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"name","name":"Activity name","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"defaultUnit","name":"Default unit","dataType":"text","unit":"","required":false,"showOnDashboard":false}]},"stores":{"collection":"storeUsage","table":"store_usage","description":"Record use of the items kept on this site. Item setup and its units stay unchanged.","parameters":[{"id":"date","name":"Date","dataType":"date","unit":"","required":true,"showOnDashboard":false},{"id":"storeItemId","name":"Store item","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"used","name":"Used today?","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"quantity","name":"Quantity used","dataType":"number","unit":"item unit","required":false,"showOnDashboard":false},{"id":"team","name":"Used by / team","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"workArea","name":"Work area","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"notes","name":"Notes","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"name","name":"Item name","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"category","name":"Category","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"specification","name":"Specification","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"totalQuantity","name":"Total owned quantity","dataType":"number","unit":"item unit","required":true,"showOnDashboard":false},{"id":"unit","name":"Unit","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"status","name":"Status","dataType":"text","unit":"","required":true,"showOnDashboard":false}]},"issues":{"collection":"issues","table":"site_issues","description":"Report site problems and keep their resolution up to date.","parameters":[{"id":"date","name":"Date","dataType":"date","unit":"","required":true,"showOnDashboard":false},{"id":"time","name":"Time","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"type","name":"Issue type","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"title","name":"Title","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"description","name":"Description","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"severity","name":"Severity","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"status","name":"Status","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"machineId","name":"Related machine","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"storeItemId","name":"Related store item","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"location","name":"Site location","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"reportedBy","name":"Reported by","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"photo","name":"Issue photo","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"resolutionNotes","name":"Resolution notes","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"resolvedDate","name":"Resolved date","dataType":"date","unit":"","required":false,"showOnDashboard":false}]},"steel":{"collection":"transactions","table":"material_transactions","description":"Record dated steel receipts and consumption in tonnes.","parameters":[{"id":"type","name":"Transaction type","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"quantity","name":"Quantity","dataType":"number","unit":"tonnes","required":true,"showOnDashboard":false},{"id":"date","name":"Date","dataType":"date","unit":"","required":true,"showOnDashboard":false},{"id":"supplier","name":"Supplier","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"reference","name":"Invoice / challan / reference","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"vehicle","name":"Vehicle number","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"notes","name":"Notes","dataType":"text","unit":"","required":false,"showOnDashboard":false}]},"cement":{"collection":"transactions","table":"material_transactions","description":"Record dated cement receipts and consumption in bags.","parameters":[{"id":"type","name":"Transaction type","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"quantity","name":"Quantity","dataType":"number","unit":"bags","required":true,"showOnDashboard":false},{"id":"date","name":"Date","dataType":"date","unit":"","required":true,"showOnDashboard":false},{"id":"supplier","name":"Supplier","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"reference","name":"Invoice / challan / reference","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"vehicle","name":"Vehicle number","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"notes","name":"Notes","dataType":"text","unit":"","required":false,"showOnDashboard":false}]},"fine-aggregate":{"collection":"transactions","table":"material_transactions","description":"Record dated fine aggregate receipts and consumption in m³.","parameters":[{"id":"type","name":"Transaction type","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"quantity","name":"Quantity","dataType":"number","unit":"m³","required":true,"showOnDashboard":false},{"id":"date","name":"Date","dataType":"date","unit":"","required":true,"showOnDashboard":false},{"id":"supplier","name":"Supplier","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"reference","name":"Invoice / challan / reference","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"vehicle","name":"Vehicle number","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"notes","name":"Notes","dataType":"text","unit":"","required":false,"showOnDashboard":false}]},"coarse-aggregate":{"collection":"transactions","table":"material_transactions","description":"Record dated coarse aggregate receipts and consumption in m³.","parameters":[{"id":"type","name":"Transaction type","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"quantity","name":"Quantity","dataType":"number","unit":"m³","required":true,"showOnDashboard":false},{"id":"date","name":"Date","dataType":"date","unit":"","required":true,"showOnDashboard":false},{"id":"supplier","name":"Supplier","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"reference","name":"Invoice / challan / reference","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"vehicle","name":"Vehicle number","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"notes","name":"Notes","dataType":"text","unit":"","required":false,"showOnDashboard":false}]}}'::jsonb;
$catalog$;

create or replace function private.default_tracking_record_values(site uuid, metric text) returns setof jsonb
language plpgsql security invoker set search_path = '' as $$
#variable_conflict use_column
declare spec jsonb:=private.default_tracking_catalog()->metric; predicate text:='';
begin
 if spec is null then raise exception 'Unknown default metric.' using errcode='23514'; end if;
 if metric in ('work-log','daily-work-notes') then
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
 select coalesce((select m from public.project_tracking_workspaces w,jsonb_array_elements(w.default_metric_overrides) m where w.project_id=site and m->>'id'=metric),
 jsonb_build_object('id',metric,'name',case metric when 'diesel' then 'Diesel Log' when 'machinery' then 'Machinery' when 'employees' then 'Technical Employees' when 'non-technical-employees' then 'Non-Technical Employees' when 'attendance' then 'Daily Attendance' when 'labour' then 'Labour Count / Day' when 'steel' then 'Steel' when 'cement' then 'Cement' when 'fine-aggregate' then 'Fine Aggregate' when 'coarse-aggregate' then 'Coarse Aggregate' when 'stores' then 'Stores' when 'work-log' then 'Work Log' when 'daily-work-notes' then 'Daily Work Notes' when 'work' then 'Daily Work' when 'accounts' then 'Daily Expenses' when 'issues' then 'Reports / Issues' end,
 'description',private.default_tracking_catalog()->metric->>'description',
 'group',case when metric in ('machinery','diesel') then 'Machinery' when metric in ('employees','non-technical-employees','attendance','labour') then 'Attendance' when metric in ('steel','cement','fine-aggregate','coarse-aggregate') then 'Materials' when metric='accounts' then 'Accounts' when metric in ('work','work-log') then 'Daily Work' when metric='daily-work-notes' then 'Work Diary' else 'Site Operations' end,
 'parameters',private.default_tracking_catalog()->metric->'parameters')) || jsonb_build_object('version',coalesce((select max((v->>'version')::integer) from public.project_tracking_workspaces w,jsonb_array_elements(w.default_metric_versions) v where w.project_id=site and v->>'id'=metric),1));
$$;

CREATE OR REPLACE FUNCTION private.validate_tracking_workspace()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY INVOKER
  SET search_path TO ''
  AS $function$
declare
  group_ids text[];
begin
  if tg_op = 'UPDATE' and (new.id <> old.id or new.project_id <> old.project_id
    or new.organization_id <> old.organization_id) then
    raise exception 'Workspace settings cannot be moved to another site.' using errcode = '23514';
  end if;
  if jsonb_typeof(new.tracking_groups) is distinct from 'array'
    or jsonb_typeof(new.custom_items) is distinct from 'array' then
    raise exception 'Groups and tracking items must be lists.' using errcode = '23514';
  end if;
  if jsonb_array_length(new.tracking_groups)>50 or exists (
    select 1 from jsonb_array_elements(new.tracking_groups) g where
      jsonb_typeof(g) is distinct from 'object'
      or jsonb_typeof(g->'id') is distinct from 'string'
      or coalesce(g->>'id','') !~ '^[a-zA-Z0-9_-]{1,80}$'
      or jsonb_typeof(g->'name') is distinct from 'string'
      or length(btrim(coalesce(g->>'name',''))) not between 1 and 100
      or (g->'description' is not null and (jsonb_typeof(g->'description')<>'string' or length(g->>'description')>2000))
      or lower(btrim(g->>'name')) in ('machinery','attendance','materials','work diary','site operations','dashboard','site settings')
      or g->>'id' in ('Machinery','Attendance','Materials','Accounts','Daily Work','Work Diary','Site Operations')
  ) or jsonb_array_length(new.tracking_groups)<>(
    select count(distinct g->>'id') from jsonb_array_elements(new.tracking_groups) g
  ) or jsonb_array_length(new.tracking_groups)<>(
    select count(distinct lower(btrim(g->>'name'))) from jsonb_array_elements(new.tracking_groups) g
  ) then
    raise exception 'Choose a unique tracking group name and ID.' using errcode='23514';
  end if;
  select array['Machinery','Attendance','Materials','Accounts','Daily Work','Work Diary','Site Operations']::text[] ||
    coalesce(array_agg(g->>'id'),'{}') into group_ids from jsonb_array_elements(new.tracking_groups) g;
  if cardinality(new.hidden_items)<>(select count(distinct item) from unnest(new.hidden_items) item)
    or cardinality(new.hidden_groups)<>(select count(distinct item) from unnest(new.hidden_groups) item)
    or not (new.hidden_groups <@ group_ids)
    or jsonb_array_length(new.custom_items)>200
    or jsonb_array_length(new.custom_items)<>(
      select count(distinct item->>'definitionId') from jsonb_array_elements(new.custom_items) item
    ) then
    raise exception 'Tracking items and groups cannot be duplicated or empty.' using errcode='23514';
  end if;
  if exists (select 1 from jsonb_array_elements(new.custom_items) item where
    jsonb_typeof(item) is distinct from 'object'
    or jsonb_typeof(item->'group') is distinct from 'string'
    or not coalesce(item->>'group'=any(group_ids),false)
    or coalesce(item->>'definitionId','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    or (item->'hidden' is not null and jsonb_typeof(item->'hidden')<>'boolean')
  ) then
    raise exception 'Choose a custom metric and group belonging to this site.' using errcode='23514';
  end if;
  if exists (select 1 from jsonb_array_elements(new.custom_items) item where not exists (
    select 1 from public.custom_tracking_definitions definition where definition.id=(item->>'definitionId')::uuid
    and definition.project_id=new.project_id and definition.organization_id=new.organization_id
  )) then
    raise exception 'Choose a custom metric and group belonging to this site.' using errcode='23514';
  end if;
  return new;
end;
$function$;

create or replace function private.validate_default_tracking_overrides() returns trigger
language plpgsql security invoker set search_path = '' as $$
#variable_conflict use_column
declare
 catalog jsonb:=private.default_tracking_catalog(); metric jsonb; previous jsonb; p jsonb; core jsonb; replacement jsonb;
 groups text[]; names text[];
begin
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('default-tracking:'||new.project_id::text,0));
 if jsonb_typeof(new.default_group_overrides) is distinct from 'array' or jsonb_array_length(new.default_group_overrides)>7
  or jsonb_typeof(new.default_metric_overrides) is distinct from 'array' or jsonb_array_length(new.default_metric_overrides)>16 then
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
 known jsonb := '{"diesel":{"name":"Diesel Log","group":"Machinery","tables":["diesel_logs"]},"machinery":{"name":"Machinery","group":"Machinery","tables":["diesel_logs","machines"]},"employees":{"name":"Technical Employees","group":"Attendance","tables":["technical_attendance","technical_employees"]},"attendance":{"name":"Daily Attendance","group":"Attendance","tables":["technical_attendance"]},"labour":{"name":"Labour Count / Day","group":"Attendance","tables":["labour_attendance"]},"materials":{"name":"Material Log","group":"Materials","tables":["material_transactions"],"retired":true},"inventory":{"name":"Inventory","group":"Materials","tables":[],"retired":true},"steel":{"name":"Steel","group":"Materials","tables":["material_transactions"],"material":"steel"},"concrete":{"name":"Concrete Consumption","group":"Materials","tables":["concrete_consumption"],"retired":true},"stores":{"name":"Stores","group":"Site Operations","tables":["store_usage","store_items"]},"work":{"name":"Daily Work","group":"Daily Work","tables":["work_logs","work_activities"]},"accounts":{"name":"Daily Expenses","group":"Accounts","tables":["account_entries"]},"issues":{"name":"Reports / Issues","group":"Site Operations","tables":["site_issues"]},"non-technical-employees":{"name":"Non-Technical Employees","group":"Attendance","tables":["technical_attendance","technical_employees"]},"cement":{"name":"Cement","group":"Materials","tables":["material_transactions"],"material":"cement"},"fine-aggregate":{"name":"Fine Aggregate","group":"Materials","tables":["material_transactions"],"material":"fine_aggregate"},"coarse-aggregate":{"name":"Coarse Aggregate","group":"Materials","tables":["material_transactions"],"material":"coarse_aggregate"},"work-log":{"name":"Work Log","group":"Daily Work","tables":[]},"daily-work-notes":{"name":"Daily Work Notes","group":"Work Diary","tables":[]}}'::jsonb;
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

-- Existing employees could read every metric on an assigned site before this
-- migration, even when they had no entry grant. Preserve that effective read
-- access for existing defaults and custom metrics. The two new defaults, and
-- metrics created later, start with no employee access.
alter table public.project_memberships add column tracking_view_metric_ids text[] not null default '{}';
update public.project_memberships m set tracking_view_metric_ids=(
 select array_agg(distinct metric_id order by metric_id) from (
   select unnest(array['machinery','diesel','employees','non-technical-employees','attendance',
     'labour','accounts','work','stores','issues','steel','cement','fine-aggregate',
     'coarse-aggregate','materials','inventory','concrete']) as metric_id
   union all select unnest(m.tracking_metric_ids)
   union all select 'custom:'||d.id::text from public.custom_tracking_definitions d
     where d.project_id=m.project_id and d.organization_id=m.organization_id
 ) existing
)
where m.status='active' and exists (
 select 1 from public.organization_memberships o where o.organization_id=m.organization_id
   and o.profile_id=m.profile_id and o.role='employee' and o.status='approved'
);
alter table public.project_memberships add constraint tracking_edit_requires_view
 check (tracking_metric_ids <@ tracking_view_metric_ids);

create or replace function private.validate_employee_tracking_access() returns trigger
language plpgsql security definer set search_path='' as $$
declare metric text; previous_view text[]:='{}'; previous_edit text[]:='{}'; begin
 if tg_op='UPDATE' then previous_view:=old.tracking_view_metric_ids; previous_edit:=old.tracking_metric_ids; end if;
 if tg_op='INSERT' and cardinality(new.tracking_metric_ids)=0 and cardinality(new.tracking_view_metric_ids)=0 then return new; end if;
 if tg_op='UPDATE' and new.tracking_metric_ids=previous_edit and new.tracking_view_metric_ids=previous_view then return new; end if;
 if not private.is_project_admin(new.project_id) then
   raise exception 'Only the company Super Admin can change tracking access for an editable site.' using errcode='42501'; end if;
 if not exists(select 1 from public.organization_memberships where organization_id=new.organization_id
   and profile_id=new.profile_id and role='employee' and status='approved') then
   raise exception 'Choose an approved Employee in this company.' using errcode='23514'; end if;
 if cardinality(new.tracking_metric_ids)<>(select count(distinct v) from unnest(new.tracking_metric_ids) v)
   or cardinality(new.tracking_view_metric_ids)<>(select count(distinct v) from unnest(new.tracking_view_metric_ids) v)
   or not (new.tracking_metric_ids <@ new.tracking_view_metric_ids) then
   raise exception 'Tracking permissions cannot contain duplicate IDs; editing requires viewing access.' using errcode='23514'; end if;
 foreach metric in array new.tracking_view_metric_ids loop
   if metric=any(previous_view) then continue; end if;
   if not (private.default_tracking_catalog() ? metric) and not exists(select 1 from public.custom_tracking_definitions
     where project_id=new.project_id and organization_id=new.organization_id and 'custom:'||id::text=metric) then
     raise exception 'Choose a tracking metric belonging to this site.' using errcode='23514'; end if;
 end loop;
 return new;
end $$;

create function private.can_view_tracking_metric(site uuid, metric text) returns boolean
language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and private.can_access_project(site)
   and (private.is_project_admin(site) or exists(select 1 from public.project_memberships m
     join public.organization_memberships o on o.organization_id=m.organization_id and o.profile_id=m.profile_id
     where m.project_id=site and m.profile_id=auth.uid() and m.status='active' and o.role='employee' and o.status='approved'
       and metric=any(m.tracking_view_metric_ids)));
$$;
revoke all on function private.can_view_tracking_metric(uuid,text) from public,anon;
grant execute on function private.entry_metric_for_row(text,jsonb) to authenticated;
grant execute on function private.can_view_tracking_metric(uuid,text) to authenticated;

-- Custom metric definitions are a record source for the permissioned sidebar.
create or replace function private.entry_metric_for_row(table_name text, data jsonb) returns text
language sql immutable set search_path='' as $$
 select case table_name
   when 'custom_tracking_definitions' then 'custom:'||(data->>'id')
   when 'custom_tracking_entries' then 'custom:'||(data->>'definition_id')
   when 'default_tracking_entries' then data->>'metric_id'
   when 'store_items' then 'stores'
   when 'work_activities' then 'work'
   when 'account_categories' then 'accounts'
   when 'account_entries' then 'accounts'
   when 'concrete_consumption' then 'concrete'
   else private.default_metric_for_row(table_name,data) end;
$$;

-- Restrictive SELECT policies compose with existing site RLS. A direct table
-- request cannot read another metric merely because the site is accessible.
do $$ declare table_name text; begin
 foreach table_name in array array['machines','diesel_logs','technical_employees','technical_attendance','labour_attendance',
   'material_transactions','store_items','store_usage','concrete_consumption','account_categories','account_entries',
   'work_activities','work_logs','site_issues','custom_tracking_definitions','custom_tracking_entries','default_tracking_entries'] loop
   execute format('create policy tracking_metric_view on public.%I as restrictive for select to authenticated using (private.can_view_tracking_metric(project_id,private.entry_metric_for_row(%L,to_jsonb(%I))))',table_name,table_name,table_name);
 end loop;
end $$;
