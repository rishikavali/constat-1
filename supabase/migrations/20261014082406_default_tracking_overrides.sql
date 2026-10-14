-- Site-specific overrides; no original records or defaults are rewritten.
set local lock_timeout = '5s';
alter table public.project_tracking_workspaces
 add column default_group_overrides jsonb not null default '[]',
 add column default_metric_overrides jsonb not null default '[]';
alter table public.account_entries add column tracking_values jsonb not null default '{}';
alter table public.diesel_logs add column tracking_values jsonb not null default '{}';
alter table public.labour_attendance add column tracking_values jsonb not null default '{}';
alter table public.machines add column tracking_values jsonb not null default '{}';
alter table public.material_transactions add column tracking_values jsonb not null default '{}';
alter table public.site_issues add column tracking_values jsonb not null default '{}';
alter table public.store_usage add column tracking_values jsonb not null default '{}';
alter table public.technical_attendance add column tracking_values jsonb not null default '{}';
alter table public.technical_employees add column tracking_values jsonb not null default '{}';
alter table public.work_logs add column tracking_values jsonb not null default '{}';

-- This fixed catalogue defines stable IDs and immutable core contracts.
create function private.default_tracking_catalog() returns jsonb
language sql immutable security invoker set search_path = '' as $catalog$
 select '{"machinery":{"collection":"machines","table":"machines","description":"Manage the machines working on this site.","parameters":[{"id":"name","name":"Machine name","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"type","name":"Machine type","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"identification","name":"Registration / identification","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"status","name":"Status","dataType":"text","unit":"","required":true,"showOnDashboard":false}]},"diesel":{"collection":"diesel","table":"diesel_logs","description":"Track diesel filled into site machinery.","parameters":[{"id":"date","name":"Date","dataType":"date","unit":"","required":true,"showOnDashboard":false},{"id":"machineId","name":"Machine","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"litres","name":"Diesel filled (L)","dataType":"number","unit":"L","required":true,"showOnDashboard":false},{"id":"costPerLitre","name":"Cost per litre (₹)","dataType":"number","unit":"₹ / L","required":true,"showOnDashboard":false},{"id":"meterReading","name":"Meter reading","dataType":"number","unit":"machine meter","required":true,"showOnDashboard":false},{"id":"photo","name":"Meter photo","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"billPhoto","name":"Diesel bill photo","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"notes","name":"Notes","dataType":"text","unit":"","required":false,"showOnDashboard":false}]},"employees":{"collection":"employees","table":"technical_employees","description":"Manage this site’s technical employees.","parameters":[{"id":"employeeType","name":"Employee type","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"name","name":"Name","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"designation","name":"Designation","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"code","name":"Employee code","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"status","name":"Status","dataType":"text","unit":"","required":true,"showOnDashboard":false}]},"non-technical-employees":{"collection":"employees","table":"technical_employees","description":"Manage this site’s non-technical employees.","parameters":[{"id":"employeeType","name":"Employee type","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"name","name":"Name","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"designation","name":"Designation","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"code","name":"Employee code","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"status","name":"Status","dataType":"text","unit":"","required":true,"showOnDashboard":false}]},"attendance":{"collection":"attendance","table":"technical_attendance","description":"Mark technical and non-technical employees for the selected day and save together.","parameters":[{"id":"date","name":"Date","dataType":"date","unit":"","required":true,"showOnDashboard":false},{"id":"employeeId","name":"Employee","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"status","name":"Attendance status","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"notes","name":"Notes","dataType":"text","unit":"","required":false,"showOnDashboard":false}]},"labour":{"collection":"labour","table":"labour_attendance","description":"Record the daily number of labourers on site.","parameters":[{"id":"date","name":"Date","dataType":"date","unit":"","required":true,"showOnDashboard":false},{"id":"count","name":"Labourers present","dataType":"number","unit":"people","required":true,"showOnDashboard":false},{"id":"notes","name":"Notes","dataType":"text","unit":"","required":false,"showOnDashboard":false}]},"accounts":{"collection":"accounts","table":"account_entries","description":"Record expenses by date, description and amount in rupees.","parameters":[{"id":"date","name":"Date","dataType":"date","unit":"","required":true,"showOnDashboard":false},{"id":"type","name":"Entry type","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"categoryId","name":"Category","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"description","name":"Description","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"amount","name":"Amount (₹)","dataType":"number","unit":"₹","required":true,"showOnDashboard":false},{"id":"paymentMode","name":"Payment mode","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"party","name":"Paid to / received from","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"reference","name":"Reference number","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"photo","name":"Bill / receipt photo","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"notes","name":"Notes","dataType":"text","unit":"","required":false,"showOnDashboard":false}]},"work":{"collection":"workLogs","table":"work_logs","description":"Record the construction work completed or underway on site.","parameters":[{"id":"date","name":"Date","dataType":"date","unit":"","required":true,"showOnDashboard":false},{"id":"activityId","name":"Activity type","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"location","name":"Location / site area","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"quantity","name":"Quantity","dataType":"number","unit":"activity unit","required":false,"showOnDashboard":false},{"id":"unit","name":"Unit","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"status","name":"Status","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"description","name":"Description","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"notes","name":"Notes","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"name","name":"Activity name","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"defaultUnit","name":"Default unit","dataType":"text","unit":"","required":false,"showOnDashboard":false}]},"stores":{"collection":"storeUsage","table":"store_usage","description":"Record use of the items kept on this site. Item setup and its units stay unchanged.","parameters":[{"id":"date","name":"Date","dataType":"date","unit":"","required":true,"showOnDashboard":false},{"id":"storeItemId","name":"Store item","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"used","name":"Used today?","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"quantity","name":"Quantity used","dataType":"number","unit":"item unit","required":false,"showOnDashboard":false},{"id":"team","name":"Used by / team","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"workArea","name":"Work area","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"notes","name":"Notes","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"name","name":"Item name","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"category","name":"Category","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"specification","name":"Specification","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"totalQuantity","name":"Total owned quantity","dataType":"number","unit":"item unit","required":true,"showOnDashboard":false},{"id":"unit","name":"Unit","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"status","name":"Status","dataType":"text","unit":"","required":true,"showOnDashboard":false}]},"issues":{"collection":"issues","table":"site_issues","description":"Report site problems and keep their resolution up to date.","parameters":[{"id":"date","name":"Date","dataType":"date","unit":"","required":true,"showOnDashboard":false},{"id":"time","name":"Time","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"type","name":"Issue type","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"title","name":"Title","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"description","name":"Description","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"severity","name":"Severity","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"status","name":"Status","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"machineId","name":"Related machine","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"storeItemId","name":"Related store item","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"location","name":"Site location","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"reportedBy","name":"Reported by","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"photo","name":"Issue photo","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"resolutionNotes","name":"Resolution notes","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"resolvedDate","name":"Resolved date","dataType":"date","unit":"","required":false,"showOnDashboard":false}]},"steel":{"collection":"transactions","table":"material_transactions","description":"Record dated steel receipts and consumption in tonnes.","parameters":[{"id":"type","name":"Transaction type","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"quantity","name":"Quantity","dataType":"number","unit":"tonnes","required":true,"showOnDashboard":false},{"id":"date","name":"Date","dataType":"date","unit":"","required":true,"showOnDashboard":false},{"id":"supplier","name":"Supplier","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"reference","name":"Invoice / challan / reference","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"vehicle","name":"Vehicle number","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"notes","name":"Notes","dataType":"text","unit":"","required":false,"showOnDashboard":false}]},"cement":{"collection":"transactions","table":"material_transactions","description":"Record dated cement receipts and consumption in bags.","parameters":[{"id":"type","name":"Transaction type","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"quantity","name":"Quantity","dataType":"number","unit":"bags","required":true,"showOnDashboard":false},{"id":"date","name":"Date","dataType":"date","unit":"","required":true,"showOnDashboard":false},{"id":"supplier","name":"Supplier","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"reference","name":"Invoice / challan / reference","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"vehicle","name":"Vehicle number","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"notes","name":"Notes","dataType":"text","unit":"","required":false,"showOnDashboard":false}]},"fine-aggregate":{"collection":"transactions","table":"material_transactions","description":"Record dated fine aggregate receipts and consumption in m³.","parameters":[{"id":"type","name":"Transaction type","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"quantity","name":"Quantity","dataType":"number","unit":"m³","required":true,"showOnDashboard":false},{"id":"date","name":"Date","dataType":"date","unit":"","required":true,"showOnDashboard":false},{"id":"supplier","name":"Supplier","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"reference","name":"Invoice / challan / reference","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"vehicle","name":"Vehicle number","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"notes","name":"Notes","dataType":"text","unit":"","required":false,"showOnDashboard":false}]},"coarse-aggregate":{"collection":"transactions","table":"material_transactions","description":"Record dated coarse aggregate receipts and consumption in m³.","parameters":[{"id":"type","name":"Transaction type","dataType":"text","unit":"","required":true,"showOnDashboard":false},{"id":"quantity","name":"Quantity","dataType":"number","unit":"m³","required":true,"showOnDashboard":false},{"id":"date","name":"Date","dataType":"date","unit":"","required":true,"showOnDashboard":false},{"id":"supplier","name":"Supplier","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"reference","name":"Invoice / challan / reference","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"vehicle","name":"Vehicle number","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"notes","name":"Notes","dataType":"text","unit":"","required":false,"showOnDashboard":false}]}}'::jsonb;
$catalog$;

create function private.default_tracking_record_values(site uuid, metric text) returns setof jsonb
language plpgsql security invoker set search_path = '' as $$
#variable_conflict use_column
declare spec jsonb:=private.default_tracking_catalog()->metric; predicate text:='';
begin
 if spec is null then raise exception 'Unknown default metric.' using errcode='23514'; end if;
 if metric in ('steel','cement','fine-aggregate','coarse-aggregate') then
  predicate:=format(' and material=%L',replace(metric,'-','_'));
 elsif metric in ('employees','non-technical-employees') then
  predicate:=format(' and employee_type=%L',case when metric='employees' then 'technical' else 'non_technical' end);
 elsif metric='accounts' then predicate:=' and entry_type=''expense'''; end if;
 return query execute format('select tracking_values from public.%I where project_id=$1%s',spec->>'table',predicate) using site;
end $$;

create function private.valid_default_parameter(p jsonb) returns boolean
language sql immutable security invoker set search_path = '' as $$
 select jsonb_typeof(p)='object'
  and jsonb_typeof(p->'id')='string' and coalesce(p->>'id','') ~ '^[a-zA-Z0-9_-]{1,80}$'
  and jsonb_typeof(p->'name')='string' and length(btrim(coalesce(p->>'name',''))) between 1 and 200
  and coalesce(p->>'dataType','') in ('number','text','yes_no','date')
  and jsonb_typeof(p->'unit')='string' and length(p->>'unit')<=50
  and jsonb_typeof(p->'required')='boolean' and jsonb_typeof(p->'showOnDashboard')='boolean'
  and (p->>'dataType'='number' or (p->>'unit'='' and p->>'showOnDashboard'='false'));
$$;

create function private.validate_default_tracking_overrides() returns trigger
language plpgsql security invoker set search_path = '' as $$
#variable_conflict use_column
declare
 catalog jsonb:=private.default_tracking_catalog(); metric jsonb; previous jsonb; p jsonb; core jsonb; replacement jsonb;
 groups text[]; names text[];
begin
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('default-tracking:'||new.project_id::text,0));
 if jsonb_typeof(new.default_group_overrides) is distinct from 'array' or jsonb_array_length(new.default_group_overrides)>6
  or jsonb_typeof(new.default_metric_overrides) is distinct from 'array' or jsonb_array_length(new.default_metric_overrides)>14 then
  raise exception 'Invalid default configuration lists.' using errcode='23514'; end if;
 select array['Machinery','Attendance','Materials','Accounts','Daily Work','Site Operations'] || coalesce(array_agg(g->>'id'),'{}') into groups from jsonb_array_elements(new.tracking_groups) g;
 if exists(select 1 from jsonb_array_elements(new.default_group_overrides) g where
   jsonb_typeof(g) is distinct from 'object' or coalesce(g->>'id','') not in ('Machinery','Attendance','Materials','Accounts','Daily Work','Site Operations')
   or jsonb_typeof(g->'name') is distinct from 'string' or length(btrim(coalesce(g->>'name',''))) not between 1 and 100
   or jsonb_typeof(g->'description') is distinct from 'string' or length(g->>'description')>2000)
  or jsonb_array_length(new.default_group_overrides)<>(select count(distinct g->>'id') from jsonb_array_elements(new.default_group_overrides) g) then
  raise exception 'Invalid default group configuration.' using errcode='23514'; end if;
 select array_agg(lower(btrim(name))) into names from (
  select coalesce((select g->>'name' from jsonb_array_elements(new.default_group_overrides) g where g->>'id'=id),case when id='Attendance' then 'Workforce' else id end) as name
  from unnest(array['Machinery','Attendance','Materials','Accounts','Daily Work','Site Operations']) id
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
  if jsonb_array_length(metric->'parameters')>jsonb_array_length(catalog->(metric->>'id')->'parameters')+20
   or jsonb_array_length(metric->'parameters')<>(select count(distinct p->>'id') from jsonb_array_elements(metric->'parameters') p)
   or jsonb_array_length(metric->'parameters')<>(select count(distinct lower(btrim(p->>'name'))) from jsonb_array_elements(metric->'parameters') p)
   or exists(select 1 from jsonb_array_elements(metric->'parameters') p where private.valid_default_parameter(p) is distinct from true) then
   raise exception 'Provide unique valid parameters and up to 20 additional fields.' using errcode='23514'; end if;
  for core in select value from jsonb_array_elements(catalog->(metric->>'id')->'parameters') loop
   select value into replacement from jsonb_array_elements(metric->'parameters') where value->>'id'=core->>'id';
   if replacement is null or replacement->>'dataType'<>core->>'dataType' or replacement->>'unit'<>core->>'unit'
    or replacement->>'required'<>core->>'required' or replacement->>'showOnDashboard'<>'false' then
    raise exception 'Core fields must retain their types, units and validation rules.' using errcode='23514'; end if;
  end loop;
 end loop;
 if tg_op='UPDATE' then
  for previous in select value from jsonb_array_elements(old.default_metric_overrides) loop
   select value into metric from jsonb_array_elements(new.default_metric_overrides) where value->>'id'=previous->>'id';
   for p in select value from jsonb_array_elements(previous->'parameters') loop
    if exists(select 1 from jsonb_array_elements(catalog->(previous->>'id')->'parameters') core where core->>'id'=p->>'id') then continue; end if;
    if exists(select 1 from private.default_tracking_record_values(new.project_id,previous->>'id') v where length(btrim(coalesce(v->>(p->>'id'),'')))>0) then
     select value into replacement from jsonb_array_elements(coalesce(metric->'parameters','[]')) where value->>'id'=p->>'id';
     if replacement is null or replacement->>'dataType'<>p->>'dataType' or replacement->>'unit'<>p->>'unit' then
      raise exception 'Recorded parameters must keep their type and unit. Add a new parameter instead.' using errcode='23514'; end if;
    end if;
   end loop;
  end loop;
 end if;
 return new;
end $$;
create trigger project_tracking_workspaces_validate_default_overrides before insert or update on public.project_tracking_workspaces
 for each row execute function private.validate_default_tracking_overrides();

create function private.validate_default_tracking_values() returns trigger
language plpgsql security invoker set search_path = '' as $$
#variable_conflict use_column
declare
 data jsonb:=to_jsonb(new); metric_id text; config jsonb; core_ids text[]; p jsonb; pair record;
 value text; is_new boolean:=tg_op='INSERT';
begin
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('default-tracking:'||new.project_id::text,0));
 metric_id:=case tg_table_name when 'machines' then 'machinery' when 'diesel_logs' then 'diesel'
  when 'technical_employees' then case when data->>'employee_type'='non_technical' then 'non-technical-employees' else 'employees' end
  when 'technical_attendance' then 'attendance' when 'labour_attendance' then 'labour'
  when 'material_transactions' then replace(data->>'material','_','-') when 'store_usage' then 'stores'
  when 'work_logs' then 'work' when 'account_entries' then case when data->>'entry_type'='expense' then 'accounts' end
  when 'site_issues' then 'issues' end;
 if jsonb_typeof(new.tracking_values) is distinct from 'object' or (select count(*) from jsonb_each(new.tracking_values))>20 then
  raise exception 'Additional values must be an object with up to 20 fields.' using errcode='23514'; end if;
 if tg_op='UPDATE' and new.tracking_values=old.tracking_values and new.project_id=old.project_id
  and (metric_id is null or tg_table_name not in ('technical_employees','material_transactions','account_entries')) then return new; end if;
 select m into config from public.project_tracking_workspaces w,jsonb_array_elements(w.default_metric_overrides) m where w.project_id=new.project_id and m->>'id'=metric_id;
 select array_agg(p->>'id') into core_ids from jsonb_array_elements(coalesce(private.default_tracking_catalog()->metric_id->'parameters','[]')) p;
 if tg_table_name='technical_attendance' and is_new then
  is_new:=not exists(select 1 from public.technical_attendance a where a.project_id=new.project_id and a.employee_id=(data->>'employee_id')::uuid and a.record_date=(data->>'record_date')::date);
 end if;
 -- Historical edits never need to backfill newly-required parameters.
 for pair in select * from jsonb_each(new.tracking_values) loop
  if jsonb_typeof(pair.value) is distinct from 'string' or length(pair.value#>>'{}')>2000 then
   raise exception 'Additional values must be strings of up to 2000 characters.' using errcode='23514'; end if;
  value:=btrim(pair.value#>>'{}');
  select item into p from jsonb_array_elements(coalesce(config->'parameters','[]')) item where item->>'id'=pair.key and not(item->>'id'=any(coalesce(core_ids,'{}')));
  if p is null then
   if value='' then new.tracking_values:=new.tracking_values-pair.key;continue; end if;
   raise exception 'Unknown additional field for this site metric.' using errcode='23514'; end if;
  if value<>'' then
   begin
    if p->>'dataType'='number' and (value !~ '^[-+]?([0-9]+([.][0-9]*)?|[.][0-9]+)([eE][-+]?[0-9]+)?$' or abs(value::numeric)>1000000000000) then raise exception 'Invalid number.'; end if;
    if p->>'dataType'='yes_no' and value not in ('Yes','No') then raise exception 'Invalid yes/no value.'; end if;
    if p->>'dataType'='date' and (value !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or to_char(value::date,'YYYY-MM-DD')<>value) then raise exception 'Invalid date.'; end if;
   exception when others then raise exception 'Invalid additional value for %.',p->>'name' using errcode='23514'; end;
  end if;
 end loop;
 if is_new then
  for p in select item from jsonb_array_elements(coalesce(config->'parameters','[]')) item where item->>'required'='true' and not(item->>'id'=any(coalesce(core_ids,'{}'))) loop
   if length(btrim(coalesce(new.tracking_values->>(p->>'id'),'')))=0 then raise exception '% is required for new entries.',p->>'name' using errcode='23514'; end if;
  end loop;
 end if;
 return new;
end $$;
create trigger account_entries_validate_tracking_values before insert or update on public.account_entries for each row execute function private.validate_default_tracking_values();
create trigger diesel_logs_validate_tracking_values before insert or update on public.diesel_logs for each row execute function private.validate_default_tracking_values();
create trigger labour_attendance_validate_tracking_values before insert or update on public.labour_attendance for each row execute function private.validate_default_tracking_values();
create trigger machines_validate_tracking_values before insert or update on public.machines for each row execute function private.validate_default_tracking_values();
create trigger material_transactions_validate_tracking_values before insert or update on public.material_transactions for each row execute function private.validate_default_tracking_values();
create trigger site_issues_validate_tracking_values before insert or update on public.site_issues for each row execute function private.validate_default_tracking_values();
create trigger store_usage_validate_tracking_values before insert or update on public.store_usage for each row execute function private.validate_default_tracking_values();
create trigger technical_attendance_validate_tracking_values before insert or update on public.technical_attendance for each row execute function private.validate_default_tracking_values();
create trigger technical_employees_validate_tracking_values before insert or update on public.technical_employees for each row execute function private.validate_default_tracking_values();
create trigger work_logs_validate_tracking_values before insert or update on public.work_logs for each row execute function private.validate_default_tracking_values();

create or replace function public.save_technical_attendance_day(
  target_project_id uuid,
  target_date date,
  attendance_entries jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_organization_id uuid;
  submitted_count integer;
  expected_count integer;
begin
  if auth.uid() is null then
    raise exception 'Authentication is required.' using errcode = '42501';
  end if;
  if target_date is null then
    raise exception 'Attendance date is required.' using errcode = '23514';
  end if;
  if jsonb_typeof(attendance_entries) <> 'array' then
    raise exception 'Attendance entries must be an array.' using errcode = '23514';
  end if;

  -- Serialize whole-day replacements so concurrent saves cannot interleave
  -- different attendance sheets for the same project and date.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(target_project_id::text || ':' || target_date::text, 0)
  );

  select project.organization_id
    into target_organization_id
  from public.projects project
  where project.id = target_project_id
    and private.can_access_project(project.id);

  if target_organization_id is null then
    raise exception 'Project not found or access denied.' using errcode = '42501';
  end if;

  select count(*), count(distinct parsed.employee_id)
    into submitted_count, expected_count
  from jsonb_to_recordset(attendance_entries)
    as parsed(employee_id uuid, status text, notes text);

  if submitted_count <> expected_count then
    raise exception 'Attendance contains duplicate employees.' using errcode = '23514';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(attendance_entries)
      as parsed(employee_id uuid, status text, notes text)
    where parsed.employee_id is null
      or parsed.status not in ('present', 'absent')
      or char_length(coalesce(parsed.notes, '')) > 2000
  ) then
    raise exception 'Attendance contains an invalid employee, status, or note.'
      using errcode = '23514';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(attendance_entries)
      as parsed(employee_id uuid, status text, notes text)
    left join public.technical_employees employee
      on employee.id = parsed.employee_id
      and employee.organization_id = target_organization_id
      and employee.project_id = target_project_id
    where employee.id is null
      or (
        employee.status <> 'active'
        and not exists (
          select 1
          from public.technical_attendance attendance
          where attendance.organization_id = target_organization_id
            and attendance.project_id = target_project_id
            and attendance.employee_id = employee.id
            and attendance.record_date = target_date
        )
      )
  ) then
    raise exception 'Attendance includes an employee outside the intended day sheet.'
      using errcode = '23514';
  end if;

  select count(*) into expected_count
  from public.technical_employees employee
  where employee.organization_id = target_organization_id
    and employee.project_id = target_project_id
    and (
      employee.status = 'active'
      or exists (
        select 1
        from public.technical_attendance attendance
        where attendance.organization_id = target_organization_id
          and attendance.project_id = target_project_id
          and attendance.employee_id = employee.id
          and attendance.record_date = target_date
      )
    );

  if submitted_count <> expected_count then
    raise exception 'Attendance must include every employee shown for this date.'
      using errcode = '23514';
  end if;

  insert into public.technical_attendance (
    organization_id,
    project_id,
    employee_id,
    record_date,
    status,
    notes,
    tracking_values,
    created_by,
    updated_by
  )
  select
    target_organization_id,
    target_project_id,
    parsed.employee_id,
    target_date,
    parsed.status::public.attendance_status,
    nullif(btrim(coalesce(parsed.notes, '')), ''),
    coalesce(parsed.tracking_values,(select a.tracking_values from public.technical_attendance a where a.project_id=target_project_id and a.employee_id=parsed.employee_id and a.record_date=target_date),'{}'::jsonb),
    auth.uid(),
    auth.uid()
  from jsonb_to_recordset(attendance_entries)
    as parsed(employee_id uuid, status text, notes text, tracking_values jsonb)
  on conflict (project_id, employee_id, record_date)
  do update set
    status = excluded.status,
    notes = excluded.notes,
    tracking_values = excluded.tracking_values,
    updated_by = auth.uid();
end;
$$;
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
 known jsonb := '{"diesel":{"name":"Diesel Log","group":"Machinery","tables":["diesel_logs"]},"machinery":{"name":"Machinery","group":"Machinery","tables":["diesel_logs","machines"]},"employees":{"name":"Technical Employees","group":"Attendance","tables":["technical_attendance","technical_employees"]},"attendance":{"name":"Daily Attendance","group":"Attendance","tables":["technical_attendance"]},"labour":{"name":"Labour Count / Day","group":"Attendance","tables":["labour_attendance"]},"materials":{"name":"Material Log","group":"Materials","tables":["material_transactions"],"retired":true},"inventory":{"name":"Inventory","group":"Materials","tables":[],"retired":true},"steel":{"name":"Steel","group":"Materials","tables":["material_transactions"],"material":"steel"},"concrete":{"name":"Concrete Consumption","group":"Materials","tables":["concrete_consumption"],"retired":true},"stores":{"name":"Stores","group":"Site Operations","tables":["store_usage","store_items"]},"work":{"name":"Daily Work","group":"Daily Work","tables":["work_logs","work_activities"]},"accounts":{"name":"Daily Expenses","group":"Accounts","tables":["account_entries"]},"issues":{"name":"Reports / Issues","group":"Site Operations","tables":["site_issues"]},"non-technical-employees":{"name":"Non-Technical Employees","group":"Attendance","tables":["technical_attendance","technical_employees"]},"cement":{"name":"Cement","group":"Materials","tables":["material_transactions"],"material":"cement"},"fine-aggregate":{"name":"Fine Aggregate","group":"Materials","tables":["material_transactions"],"material":"fine_aggregate"},"coarse-aggregate":{"name":"Coarse Aggregate","group":"Materials","tables":["material_transactions"],"material":"coarse_aggregate"}}'::jsonb;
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
  if target_id in ('Machinery','Attendance','Materials','Accounts','Daily Work','Site Operations') then label:=case when target_id='Attendance' then 'Workforce' else target_id end; end if;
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
 if cardinality(defaults)>0 or target_id in ('Machinery','Attendance','Materials','Accounts','Daily Work','Site Operations') then details:=details || ' Default templates can be added again with Load defaults, but erased data will not return.'; end if;
 return jsonb_build_object('label',label,'recordCount',total,'signature',md5(signature),'details',details,'datasets',datasets,'defaults',defaults,'definitions',definitions);
end;
$function$;
CREATE OR REPLACE FUNCTION private.permanently_delete_tracking (
  site               uuid,
  target_kind        text,
  target_id          text,
  expected_signature text,
  confirm_erase      boolean
)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
 w public.project_tracking_workspaces;
 org uuid;
 plan jsonb;
 ds jsonb;
 purge_table text;
 ids uuid[];
 definition_ids uuid[];
 defaults text[];
 files text[] := '{}';
 more_files text[];
 default_group boolean;
begin
 if auth.uid() is null or not private.is_project_admin(site) then
  raise exception 'Only an approved Super Admin can permanently delete tracking items.' using errcode='42501'; end if;
 if confirm_erase is distinct from true then raise exception 'Explicit permanent deletion confirmation is required.' using errcode='23514'; end if;
 select * into w from public.project_tracking_workspaces where id=site for update;
 org:=w.organization_id;
 -- Match metric configuration/entry lock order, then prevent new site FK inserts.
 perform id from public.custom_tracking_definitions where project_id=site and organization_id=org order by id for update;
 perform id from public.projects where id=site and organization_id=org for update;
 plan:=private.tracking_deletion_plan(site,target_kind,target_id);
 ds:=plan->'datasets';
 for purge_table in select key from jsonb_each(ds) order by key loop
  select coalesce(array_agg(value::uuid),'{}') into ids from jsonb_array_elements_text(ds->purge_table);
  execute format('select id from public.%I where project_id=$1 and organization_id=$2 and id=any($3) order by id for update',purge_table) using site,org,ids;
 end loop;
 plan:=private.tracking_deletion_plan(site,target_kind,target_id);
 if expected_signature is distinct from plan->>'signature' then
  raise exception 'These records or settings changed. Review permanent deletion again.' using errcode='23514'; end if;
 ds:=plan->'datasets';
 select coalesce(array_agg(value::uuid),'{}') into definition_ids from jsonb_array_elements_text(plan->'definitions');
 select coalesce(array_agg(value),'{}') into defaults from jsonb_array_elements_text(plan->'defaults');
 insert into private.tracking_delete_authorizations(transaction_id,definition_id,project_id,actor_id)
  select txid_current(),d,site,auth.uid() from unnest(definition_ids) d;
 -- Return only authorized paths. Existing delete triggers authorize Storage cleanup.
 select coalesce(array_agg(distinct p),'{}') into files from public.diesel_logs d,
  lateral unnest(array[d.meter_photo,d.bill_photo]) p where d.project_id=site and d.organization_id=org
  and d.id in(select value::uuid from jsonb_array_elements_text(coalesce(ds->'diesel_logs','[]')))
  and private.is_record_media_path(p,org,site,'diesel',d.id);
 select coalesce(array_agg(photo),'{}') into more_files from public.account_entries d where d.project_id=site and d.organization_id=org
  and d.id in(select value::uuid from jsonb_array_elements_text(coalesce(ds->'account_entries','[]')))
  and private.is_record_media_path(photo,org,site,'accounts',d.id); files:=files || more_files;
 select coalesce(array_agg(photo),'{}') into more_files from public.site_issues d where d.project_id=site and d.organization_id=org
  and d.id in(select value::uuid from jsonb_array_elements_text(coalesce(ds->'site_issues','[]')))
  and private.is_record_media_path(photo,org,site,'issues',d.id); files:=files || more_files;
 if 'machinery'=any(defaults) then update public.site_issues set machine_id=null where project_id=site and organization_id=org and machine_id is not null; end if;
 if 'stores'=any(defaults) then update public.site_issues set store_item_id=null where project_id=site and organization_id=org and store_item_id is not null; end if;
 -- Children first. Table names come only from the fixed plan whitelist above.
 foreach purge_table in array array['custom_tracking_entries','diesel_logs','technical_attendance','labour_attendance','material_transactions','concrete_consumption','store_usage','work_logs','account_entries','site_issues','custom_tracking_definitions','machines','technical_employees','store_items','work_activities','account_categories'] loop
  if not(ds ? purge_table) then continue; end if;
  select coalesce(array_agg(value::uuid),'{}') into ids from jsonb_array_elements_text(ds->purge_table);
  if purge_table='material_transactions' then
   delete from public.material_transactions where project_id=site and organization_id=org and id=any(ids) and transaction_type='consumed';
  end if;
  execute format('delete from public.%I where project_id=$1 and organization_id=$2 and id=any($3)',purge_table) using site,org,ids;
  update public.audit_events set before_data=case when before_data is null then null else '{}'::jsonb end, after_data=case when after_data is null then null else '{}'::jsonb end, changed_fields='{}' where organization_id=org and project_id=site and audit_events.table_name=purge_table and record_id=any(ids);
 end loop;
 default_group:=target_kind='group' and target_id in ('Machinery','Attendance','Materials','Accounts','Daily Work','Site Operations');
 update public.project_tracking_workspaces set
  default_metric_overrides=(select coalesce(jsonb_agg(item),'[]') from jsonb_array_elements(w.default_metric_overrides) item where not(item->>'id'=any(defaults))),
  default_group_overrides=(select coalesce(jsonb_agg(g),'[]') from jsonb_array_elements(w.default_group_overrides) g where target_kind<>'group' or g->>'id'<>target_id),
  custom_items=(select coalesce(jsonb_agg(item),'[]') from jsonb_array_elements(w.custom_items) item where not((item->>'definitionId')::uuid=any(definition_ids))),
  tracking_groups=(select coalesce(jsonb_agg(g),'[]') from jsonb_array_elements(w.tracking_groups) g where target_kind<>'group' or g->>'id'<>target_id),
  hidden_items=(select coalesce(array_agg(distinct i),'{}') from unnest(w.hidden_items || defaults) i),
  deleted_items=(select coalesce(array_agg(distinct i),'{}') from unnest(w.deleted_items || defaults) i),
  hidden_groups=case when target_kind='group' and not default_group then array_remove(w.hidden_groups,target_id) else w.hidden_groups end,
  deleted_groups=case when default_group then (select array_agg(distinct i) from unnest(w.deleted_groups || array[target_id]) i) else w.deleted_groups end
  where id=site returning * into w;
 delete from private.tracking_delete_authorizations where transaction_id=txid_current() and actor_id=auth.uid();
 return jsonb_build_object('workspace',to_jsonb(w),'deleted_definition_ids',definition_ids,'media_paths',files);
end;
$function$;

revoke all on function private.default_tracking_catalog() from public,anon;
revoke all on function private.default_tracking_record_values(uuid,text) from public,anon;
revoke all on function private.valid_default_parameter(jsonb) from public,anon;
grant execute on function private.default_tracking_catalog(),private.default_tracking_record_values(uuid,text),private.valid_default_parameter(jsonb) to authenticated;
revoke all on function private.validate_default_tracking_overrides(),private.validate_default_tracking_values() from public,anon,authenticated;
-- Existing table grants, RLS, stock triggers and billing are unchanged.
