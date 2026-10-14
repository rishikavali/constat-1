-- Retain original definitions and rosters on historical attendance upserts.
create or replace function private.capture_default_definition() returns trigger language plpgsql security invoker set search_path='' as $$
declare metric text:=private.default_metric_for_row(tg_table_name,to_jsonb(new));existing_definition jsonb;begin
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('default-tracking:'||new.project_id::text,0));
 if tg_op='UPDATE' then
  new.tracking_definition:=old.tracking_definition;
 else
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('default-tracking:'||new.project_id::text,0));
  if tg_table_name='technical_attendance' then select tracking_definition into existing_definition from public.technical_attendance where project_id=new.project_id and employee_id=(to_jsonb(new)->>'employee_id')::uuid and record_date=(to_jsonb(new)->>'record_date')::date;end if;
  new.tracking_definition:=coalesce(existing_definition,case when metric is null then null else private.default_template_snapshot(new.project_id,metric) end);
  if metric is not null and exists(select 1 from jsonb_array_elements(private.default_tracking_catalog()->metric->'parameters') core where not exists(select 1 from jsonb_array_elements(new.tracking_definition->'parameters') p where p->>'id'=core->>'id' and p->>'dataType'=core->>'dataType' and p->>'unit'=core->>'unit' and p->>'required'=core->>'required')) then raise exception 'Use the configurable entry form for this template version.' using errcode='23514';end if;
 end if;
 return new;
end $$;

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
  historical_only boolean;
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

  historical_only:=exists(select 1 from jsonb_array_elements(private.default_tracking_catalog()->'attendance'->'parameters') core where not exists(select 1 from jsonb_array_elements(private.default_template_snapshot(target_project_id,'attendance')->'parameters') p where p->>'id'=core->>'id' and p->>'dataType'=core->>'dataType' and p->>'unit'=core->>'unit' and p->>'required'=core->>'required'));
  select count(*) into expected_count
  from public.technical_employees employee
  where employee.organization_id = target_organization_id
    and employee.project_id = target_project_id
    and (
      (not historical_only and employee.status = 'active')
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
 if cardinality(defaults)>0 or target_id in ('Machinery','Attendance','Materials','Accounts','Daily Work','Site Operations') then details:=details || ' Default templates can be added again with Load defaults, but erased data will not return.'; end if;
 return jsonb_build_object('label',label,'recordCount',total,'signature',md5(signature),'details',details,'datasets',datasets,'defaults',defaults,'definitions',definitions);
end;
$function$;
