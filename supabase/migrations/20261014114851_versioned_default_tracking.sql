-- Site-owned template versions and immutable per-record definitions. Original values,
-- columns, IDs, units, relationships and RLS policies remain intact.
alter table public.project_tracking_workspaces add column default_metric_versions jsonb not null default '[]';
create function private.default_template_snapshot(site uuid, metric text) returns jsonb
language sql stable security invoker set search_path='' as $$
 select coalesce((select m from public.project_tracking_workspaces w,jsonb_array_elements(w.default_metric_overrides) m where w.project_id=site and m->>'id'=metric),
 jsonb_build_object('id',metric,'name',case metric when 'diesel' then 'Diesel Log' when 'machinery' then 'Machinery' when 'employees' then 'Technical Employees' when 'non-technical-employees' then 'Non-Technical Employees' when 'attendance' then 'Daily Attendance' when 'labour' then 'Labour Count / Day' when 'steel' then 'Steel' when 'cement' then 'Cement' when 'fine-aggregate' then 'Fine Aggregate' when 'coarse-aggregate' then 'Coarse Aggregate' when 'stores' then 'Stores' when 'work' then 'Daily Work' when 'accounts' then 'Daily Expenses' when 'issues' then 'Reports / Issues' end,
 'description',private.default_tracking_catalog()->metric->>'description',
 'group',case when metric in ('machinery','diesel') then 'Machinery' when metric in ('employees','non-technical-employees','attendance','labour') then 'Attendance' when metric in ('steel','cement','fine-aggregate','coarse-aggregate') then 'Materials' when metric='accounts' then 'Accounts' when metric='work' then 'Daily Work' else 'Site Operations' end,
 'parameters',private.default_tracking_catalog()->metric->'parameters')) || jsonb_build_object('version',coalesce((select max((v->>'version')::integer) from public.project_tracking_workspaces w,jsonb_array_elements(w.default_metric_versions) v where w.project_id=site and v->>'id'=metric),1));
$$;
create function private.default_metric_for_row(table_name text,data jsonb) returns text language sql immutable security invoker set search_path='' as $$
 select case table_name when 'machines' then 'machinery' when 'diesel_logs' then 'diesel' when 'technical_employees' then case when data->>'employee_type'='non_technical' then 'non-technical-employees' else 'employees' end when 'technical_attendance' then 'attendance' when 'labour_attendance' then 'labour' when 'material_transactions' then replace(data->>'material','_','-') when 'store_usage' then 'stores' when 'work_logs' then 'work' when 'account_entries' then case when data->>'entry_type'='expense' then 'accounts' end when 'site_issues' then 'issues' end;
$$;
do $$ declare t text; begin
 foreach t in array array['machines','diesel_logs','technical_employees','technical_attendance','labour_attendance','material_transactions','store_usage','work_logs','account_entries','site_issues'] loop
  execute format('alter table public.%I add column tracking_definition jsonb',t);
  execute format('alter table public.%I disable trigger user',t);
  execute format('update public.%I r set tracking_definition=private.default_template_snapshot(project_id,private.default_metric_for_row(%L,to_jsonb(r))) where private.default_metric_for_row(%L,to_jsonb(r)) is not null',t,t,t);
  execute format('alter table public.%I enable trigger user',t);
 end loop;
end $$;
create function private.capture_default_definition() returns trigger language plpgsql security invoker set search_path='' as $$
declare metric text:=private.default_metric_for_row(tg_table_name,to_jsonb(new));begin
 if tg_op='UPDATE' then
  new.tracking_definition:=old.tracking_definition;
 else
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('default-tracking:'||new.project_id::text,0));
  new.tracking_definition:=case when metric is null then null else private.default_template_snapshot(new.project_id,metric) end;
  if metric is not null and exists(select 1 from jsonb_array_elements(private.default_tracking_catalog()->metric->'parameters') core where not exists(select 1 from jsonb_array_elements(new.tracking_definition->'parameters') p where p->>'id'=core->>'id' and p->>'dataType'=core->>'dataType' and p->>'unit'=core->>'unit' and p->>'required'=core->>'required')) then raise exception 'Use the configurable entry form for this template version.' using errcode='23514';end if;
 end if;
 return new;
end $$;
do $$ declare t text; begin
 foreach t in array array['machines','diesel_logs','technical_employees','technical_attendance','labour_attendance','material_transactions','store_usage','work_logs','account_entries','site_issues'] loop
 execute format('create trigger a_capture_tracking_definition before insert or update on public.%I for each row execute function private.capture_default_definition()',t);
 end loop;
end $$;
create or replace function private.validate_default_tracking_overrides() returns trigger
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
  if jsonb_array_length(metric->'parameters') not between 1 and 50
   or jsonb_array_length(metric->'parameters')<>(select count(distinct p->>'id') from jsonb_array_elements(metric->'parameters') p)
   or jsonb_array_length(metric->'parameters')<>(select count(distinct lower(btrim(p->>'name'))) from jsonb_array_elements(metric->'parameters') p)
   or exists(select 1 from jsonb_array_elements(metric->'parameters') p where private.valid_default_parameter(p) is distinct from true) then
   raise exception 'Provide unique valid parameters and between 1 and 50 fields.' using errcode='23514'; end if;

 end loop;
 return new;
end $$;
create or replace function private.validate_default_tracking_values() returns trigger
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
 config:=new.tracking_definition;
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

create function private.version_default_templates() returns trigger language plpgsql security invoker set search_path='' as $$
declare history jsonb:=case when tg_op='UPDATE' then old.default_metric_versions else '[]'::jsonb end; metric text; previous jsonb; current_config jsonb; revision integer; replacement jsonb:='[]';begin
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('default-tracking:'||new.project_id::text,0));
 for metric in select jsonb_object_keys(private.default_tracking_catalog()) loop
  select value into previous from jsonb_array_elements(history) where value->>'id'=metric order by (value->>'version')::integer desc limit 1;
  if previous is null then previous:=private.default_template_snapshot(new.project_id,metric)-'version'||jsonb_build_object('version',1); history:=history||jsonb_build_array(previous); end if;
  select value into current_config from jsonb_array_elements(new.default_metric_overrides) where value->>'id'=metric;
  if current_config is null then
   -- Defaults fallback is independent of removed overrides and earlier versions.
   current_config:=private.default_template_snapshot('00000000-0000-0000-0000-000000000000',metric);
  end if;
  revision:=(previous->>'version')::integer;
  if (previous-'version') is distinct from (current_config-'version') then revision:=revision+1;history:=history||jsonb_build_array((current_config-'version')||jsonb_build_object('version',revision));end if;
  if exists(select 1 from jsonb_array_elements(new.default_metric_overrides) m where m->>'id'=metric) then replacement:=replacement||jsonb_build_array((current_config-'version')||jsonb_build_object('version',revision));end if;
 end loop;
 new.default_metric_overrides:=replacement;new.default_metric_versions:=history;return new;
end $$;
create trigger project_tracking_workspaces_version_templates before insert or update on public.project_tracking_workspaces for each row execute function private.version_default_templates();

create table public.default_tracking_entries (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id), project_id uuid not null references public.projects(id) on delete cascade,
 metric_id text not null check(metric_id in ('machinery','diesel','employees','non-technical-employees','attendance','labour','steel','cement','fine-aggregate','coarse-aggregate','accounts','work','stores','issues')),
 definition jsonb not null, field_values jsonb not null default '{}', record_date date not null,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create index default_tracking_entries_site_metric_date on public.default_tracking_entries(project_id,metric_id,record_date);
alter table public.default_tracking_entries enable row level security;
revoke all on public.default_tracking_entries from anon,authenticated;
grant select,insert,update on public.default_tracking_entries to authenticated;
create policy default_tracking_entries_select on public.default_tracking_entries for select to authenticated using(private.can_access_project(project_id));
create policy default_tracking_entries_insert on public.default_tracking_entries for insert to authenticated with check(private.can_access_project(project_id) and (metric_id not in ('machinery','employees','non-technical-employees') or private.is_project_admin(project_id)) and organization_id=(select p.organization_id from public.projects p where p.id=project_id));
create policy default_tracking_entries_update on public.default_tracking_entries for update to authenticated using(private.can_access_project(project_id) and (metric_id not in ('machinery','employees','non-technical-employees') or private.is_project_admin(project_id))) with check(private.can_access_project(project_id) and (metric_id not in ('machinery','employees','non-technical-employees') or private.is_project_admin(project_id)) and organization_id=(select p.organization_id from public.projects p where p.id=project_id));
create function private.validate_versioned_entry() returns trigger language plpgsql security invoker set search_path='' as $$
declare config jsonb;p jsonb;pair record;val text;quantity_unit text;balance numeric;begin
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('default-tracking:'||new.project_id::text,0));
 if tg_op='UPDATE' then
  if new.project_id<>old.project_id or new.organization_id<>old.organization_id or new.metric_id<>old.metric_id or new.definition<>old.definition or new.id<>old.id then raise exception 'Historical identity and configuration cannot change.' using errcode='23514';end if;
  config:=old.definition;
 else
  config:=private.default_template_snapshot(new.project_id,new.metric_id);
  if new.definition<>config then raise exception 'The configuration changed. Reopen the entry form.' using errcode='23514';end if;
 end if;
 if jsonb_typeof(new.field_values)<>'object' or (select count(*) from jsonb_each(new.field_values))>50 then raise exception 'Provide an object with up to 50 fields.' using errcode='23514';end if;
 for pair in select * from jsonb_each(new.field_values) loop
  select value into p from jsonb_array_elements(config->'parameters') where value->>'id'=pair.key;
  if p is null or jsonb_typeof(pair.value)<>'string' or length(pair.value#>>'{}')>2000 then raise exception 'Unknown or invalid field value.' using errcode='23514';end if;
  val:=btrim(pair.value#>>'{}');
  if val<>'' then
   begin
    if p->>'dataType'='number' and (val !~ '^[-+]?([0-9]+([.][0-9]*)?|[.][0-9]+)([eE][-+]?[0-9]+)?$' or abs(val::numeric)>1000000000000) then raise exception 'Invalid number';end if;
    if p->>'dataType'='yes_no' and val not in ('Yes','No') then raise exception 'Invalid yes/no';end if;
    if p->>'dataType'='date' and (val !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or to_char(val::date,'YYYY-MM-DD')<>val) then raise exception 'Invalid date';end if;
   exception when others then raise exception 'Invalid value for %.',p->>'name' using errcode='23514';end;
  end if;
 end loop;
 for p in select value from jsonb_array_elements(config->'parameters') where value->>'required'='true' loop
  if new.metric_id in ('steel','cement','fine-aggregate','coarse-aggregate') and new.field_values->>'type'='Consumed' and p->>'id' in ('supplier','reference','vehicle') then continue;end if;
  if length(btrim(coalesce(new.field_values->>(p->>'id'),'')))=0 then raise exception '% is required.',p->>'name' using errcode='23514';end if;
 end loop;
 -- The record's filter day is metadata, not an editable identity. If Date is removed,
 -- retain an edit's original day or use the calendar day of creation in India.
 if exists(select 1 from jsonb_array_elements(config->'parameters') p where p->>'id'='date' and p->>'dataType'='date') and coalesce(new.field_values->>'date','')<>'' then new.record_date:=(new.field_values->>'date')::date;
 else new.record_date:=case when tg_op='UPDATE' then old.record_date else (now() at time zone 'Asia/Kolkata')::date end;end if;
 if new.metric_id in ('steel','cement','fine-aggregate','coarse-aggregate') then
  select p->>'unit' into quantity_unit from jsonb_array_elements(config->'parameters') p where p->>'id'='quantity' and p->>'dataType'='number';
  if quantity_unit is not null and exists(select 1 from jsonb_array_elements(config->'parameters') p where p->>'id'='type' and p->>'dataType'='text') and coalesce(new.field_values->>'quantity','')<>'' then
   if (new.field_values->>'quantity')::numeric<=0 then raise exception 'Quantity must be positive when stock calculation is enabled.' using errcode='23514';end if;
   if new.field_values->>'type' not in ('Received','Consumed') then raise exception 'Choose Received or Consumed for stock calculation.' using errcode='23514';end if;
   select coalesce(sum(case when transaction_type='received' then quantity else -quantity end),0) into balance from public.material_transactions r where r.project_id=new.project_id and replace(r.material::text,'_','-')=new.metric_id and quantity_unit=private.default_tracking_catalog()->new.metric_id->'parameters'->1->>'unit';
   select balance+coalesce(sum(case when e.field_values->>'type'='Received' then (e.field_values->>'quantity')::numeric else -(e.field_values->>'quantity')::numeric end),0) into balance from public.default_tracking_entries e where e.project_id=new.project_id and e.metric_id=new.metric_id and e.id<>new.id and exists(select 1 from jsonb_array_elements(e.definition->'parameters') p where p->>'id'='quantity' and p->>'dataType'='number' and p->>'unit'=quantity_unit) and e.field_values->>'type' in ('Received','Consumed') and coalesce(e.field_values->>'quantity','')<>'';
   if balance+(case when new.field_values->>'type'='Received' then (new.field_values->>'quantity')::numeric else -(new.field_values->>'quantity')::numeric end) < -0.000001 then raise exception 'Insufficient stock in %. Incompatible units are kept separate.',quantity_unit using errcode='23514';end if;
  end if;
 end if;
 new.created_at:=case when tg_op='UPDATE' then old.created_at else now() end;new.updated_at:=now();return new;
end $$;
create trigger default_tracking_entries_validate before insert or update on public.default_tracking_entries for each row execute function private.validate_versioned_entry();
revoke all on function private.default_template_snapshot(uuid,text),private.default_metric_for_row(text,jsonb),private.capture_default_definition(),private.version_default_templates(),private.validate_versioned_entry() from public,anon;
grant execute on function private.default_template_snapshot(uuid,text),private.default_metric_for_row(text,jsonb),private.capture_default_definition(),private.version_default_templates(),private.validate_versioned_entry() to authenticated;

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
  if table_name='default_tracking_entries' then predicate:=' and metric_id=any($5)';end if;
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
 foreach purge_table in array array['default_tracking_entries','custom_tracking_entries','diesel_logs','technical_attendance','labour_attendance','material_transactions','concrete_consumption','store_usage','work_logs','account_entries','site_issues','custom_tracking_definitions','machines','technical_employees','store_items','work_activities','account_categories'] loop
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

-- Historical typed material edits must account for compatible versioned consumption.
create function private.validate_combined_material_stock() returns trigger language plpgsql security invoker set search_path='' as $$
declare balance numeric;metric text:=replace(new.material::text,'_','-');unit_name text;begin
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('default-tracking:'||new.project_id::text,0));
 select p->>'unit' into unit_name from jsonb_array_elements(private.default_tracking_catalog()->metric->'parameters') p where p->>'id'='quantity';
 select coalesce(sum(case when transaction_type='received' then quantity else -quantity end),0) into balance from public.material_transactions where project_id=new.project_id and material=new.material;
 select balance+coalesce(sum(case when e.field_values->>'type'='Received' then (e.field_values->>'quantity')::numeric else -(e.field_values->>'quantity')::numeric end),0) into balance from public.default_tracking_entries e where e.project_id=new.project_id and e.metric_id=metric and exists(select 1 from jsonb_array_elements(e.definition->'parameters') p where p->>'id'='quantity' and p->>'dataType'='number' and p->>'unit'=unit_name) and e.field_values->>'type' in ('Received','Consumed') and coalesce(e.field_values->>'quantity','')<>'';
 if balance < -0.000001 then raise exception 'Insufficient stock after accounting for compatible template versions.' using errcode='23514';end if;return new;
end $$;
create trigger z_combined_material_stock after insert or update on public.material_transactions for each row execute function private.validate_combined_material_stock();
revoke all on function private.validate_combined_material_stock() from public,anon;
grant execute on function private.validate_combined_material_stock() to authenticated;
