-- Additive metric configuration: legacy definitions and typed values are retained.
alter table public.custom_tracking_definitions add column parameters jsonb not null default '[]';
alter table public.custom_tracking_entries add column parameter_values jsonb;
alter table public.custom_tracking_entries drop constraint custom_tracking_entries_one_value_check;
alter table public.custom_tracking_entries add constraint custom_tracking_entries_one_value_check check (
  (parameter_values is null and num_nonnulls(number_value,text_value,boolean_value,date_value)=1)
  or (parameter_values is not null and jsonb_typeof(parameter_values)='object'
      and num_nonnulls(number_value,text_value,boolean_value,date_value)=0)
);
alter table public.custom_tracking_entries drop constraint custom_tracking_entries_unique;
create unique index custom_tracking_entries_legacy_date_idx on public.custom_tracking_entries(project_id,definition_id,record_date)
where parameter_values is null;

create or replace function private.protect_custom_tracking_definition()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  has_history boolean;
  parameter jsonb;
  previous_parameters jsonb;
  replacement jsonb;
begin
  if tg_op = 'DELETE' then
    if old.has_recorded_history or exists(select 1 from public.custom_tracking_entries where definition_id=old.id) then
      raise exception 'Definitions with historical entries cannot be deleted.';
    end if;
    return old;
  end if;
  if jsonb_typeof(new.parameters) is distinct from 'array' or jsonb_array_length(new.parameters)>20 then
    raise exception 'Provide up to 20 parameters.' using errcode='23514';
  end if;
  if jsonb_array_length(new.parameters) <> (select count(distinct p->>'id') from jsonb_array_elements(new.parameters) p)
     or jsonb_array_length(new.parameters) <> (select count(distinct lower(btrim(p->>'name'))) from jsonb_array_elements(new.parameters) p) then
    raise exception 'Parameter names and IDs must be unique.' using errcode='23514';
  end if;
  for parameter in select * from jsonb_array_elements(new.parameters) loop
    if jsonb_typeof(parameter) is distinct from 'object'
       or jsonb_typeof(parameter->'id') is distinct from 'string'
       or coalesce(parameter->>'id','') !~ '^[a-zA-Z0-9_-]{1,80}$'
       or jsonb_typeof(parameter->'name') is distinct from 'string'
       or length(btrim(parameter->>'name')) not between 1 and 200
       or coalesce(parameter->>'dataType','') not in ('number','text','yes_no','date')
       or jsonb_typeof(parameter->'required') is distinct from 'boolean'
       or jsonb_typeof(parameter->'showOnDashboard') is distinct from 'boolean'
       or jsonb_typeof(parameter->'unit') is distinct from 'string'
       or length(parameter->>'unit')>50
       or (parameter->>'dataType'<>'number' and (parameter->>'unit'<>'' or (parameter->>'showOnDashboard')::boolean)) then
      raise exception 'Invalid tracking parameter configuration.' using errcode='23514';
    end if;
  end loop;
  if tg_op = 'INSERT' then return new; end if;
  if new.id <> old.id or new.organization_id <> old.organization_id or new.project_id <> old.project_id then
    raise exception 'Metrics cannot move to another site.' using errcode='23514';
  end if;
  has_history := old.has_recorded_history or exists(select 1 from public.custom_tracking_entries where definition_id=old.id);
  if has_history then
    if new.data_type is distinct from old.data_type or coalesce(new.unit,'')<>coalesce(old.unit,'') then
      raise exception 'Type and unit cannot change after values have been recorded.';
    end if;
    previous_parameters := case when jsonb_array_length(old.parameters)>0 then old.parameters else
      jsonb_build_array(jsonb_build_object('id','value','dataType',old.data_type,'unit',coalesce(old.unit,''))) end;
    for parameter in select * from jsonb_array_elements(previous_parameters) loop
      if jsonb_array_length(new.parameters)=0 and jsonb_array_length(old.parameters)=0 then continue; end if;
      select p into replacement from jsonb_array_elements(new.parameters) p where p->>'id'=parameter->>'id';
      if replacement is null or replacement->>'dataType'<>parameter->>'dataType'
        or replacement->>'unit'<>parameter->>'unit' then
        raise exception 'Recorded parameters must be kept with the same type and unit. Add a new parameter instead.';
      end if;
    end loop;
    new.has_recorded_history := true;
  end if;
  if old.has_recorded_history and not new.has_recorded_history then
    raise exception 'Recorded-history state cannot be cleared.';
  end if;
  return new;
end;
$$;
revoke all on function private.protect_custom_tracking_definition() from public, anon, authenticated;

create trigger custom_tracking_definitions_validate_insert before insert
on public.custom_tracking_definitions for each row execute function private.protect_custom_tracking_definition();

create or replace function private.validate_custom_tracking_entry()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  definition public.custom_tracking_definitions;
  parameters jsonb;
  values_to_check jsonb;
  parameter jsonb;
  raw_value jsonb;
  value text;
begin
  if auth.uid() is not null and not private.can_access_project(new.project_id) then
    raise exception 'This construction site is not accessible.' using errcode='42501';
  end if;
  if tg_op='UPDATE' and (new.id<>old.id or new.organization_id<>old.organization_id
     or new.project_id<>old.project_id or new.definition_id<>old.definition_id) then
    raise exception 'The definition cannot change on an existing custom tracking entry.';
  end if;
  -- Serialize configuration changes with entry validation/history marking.
  select * into definition from public.custom_tracking_definitions where id=new.definition_id
    and project_id=new.project_id and organization_id=new.organization_id for update;
  if definition.id is null then raise exception 'The custom tracking definition must belong to this project.'; end if;
  if tg_op='INSERT' and definition.status<>'active' then
    raise exception 'Inactive custom tracking definitions cannot accept new entries.';
  end if;
  if new.parameter_values is null then
    if definition.data_type='number' and new.number_value is null then raise exception 'This custom tracking entry requires a number value.';
    elsif definition.data_type='text' and new.text_value is null then raise exception 'This custom tracking entry requires a text value.';
    elsif definition.data_type='yes_no' and new.boolean_value is null then raise exception 'This custom tracking entry requires a yes/no value.';
    elsif definition.data_type='date' and new.date_value is null then raise exception 'This custom tracking entry requires a date value.'; end if;
    values_to_check := jsonb_build_object('value',coalesce(new.number_value::text,new.text_value,
      case when new.boolean_value then 'Yes' when new.boolean_value=false then 'No' end,new.date_value::text));
  else
    if jsonb_typeof(new.parameter_values) is distinct from 'object' then
      raise exception 'Record values must be an object.' using errcode='23514';
    end if;
    values_to_check := new.parameter_values;
  end if;
  parameters := case when jsonb_array_length(definition.parameters)>0 then definition.parameters else
    jsonb_build_array(jsonb_build_object('id','value','name',definition.name,'dataType',definition.data_type,'required',true)) end;
  if exists(select 1 from jsonb_object_keys(values_to_check) key where not exists(
    select 1 from jsonb_array_elements(parameters) p where p->>'id'=key)) then
    raise exception 'This record contains an unknown parameter.' using errcode='23514';
  end if;
  for parameter in select * from jsonb_array_elements(parameters) loop
    raw_value := values_to_check->(parameter->>'id');
    if raw_value is not null and jsonb_typeof(raw_value)<>'string' then
      raise exception 'Parameter values must be text representations.' using errcode='23514';
    end if;
    value := btrim(coalesce(values_to_check->>(parameter->>'id'),''));
    if value='' then
      if (parameter->>'required')::boolean then
        raise exception '% is required.',parameter->>'name' using errcode='23514';
      end if;
      continue;
    end if;
    if length(value)>2000 then raise exception 'Parameter value is too long.' using errcode='23514'; end if;
    if parameter->>'dataType'='number' then
      if value !~ '^[-+]?([0-9]+\.?[0-9]*|\.[0-9]+)([eE][-+]?[0-9]+)?$' then
        raise exception 'Enter a valid number.' using errcode='23514';
      end if;
      if abs(value::numeric)>1000000000000 then raise exception 'Number is outside the allowed range.' using errcode='23514'; end if;
    elsif parameter->>'dataType'='yes_no' and value not in ('Yes','No') then
      raise exception 'Choose Yes or No.' using errcode='23514';
    elsif parameter->>'dataType'='date' then
      if value !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or (value::date)::text<>value then
        raise exception 'Choose a valid date.' using errcode='23514';
      end if;
    end if;
  end loop;
  return new;
end;
$$;
revoke all on function private.validate_custom_tracking_entry() from public, anon, authenticated;

-- One transaction saves a metric and its sidebar placement. Existing row policies
-- continue to enforce company/site ownership; this RPC never elevates privileges.
create function public.save_tracking_metric(target_project_id uuid, metric_id uuid,
  metric_name text, metric_description text, metric_parameters jsonb, sidebar_group text,
  metric_status public.active_status default 'active') returns jsonb
language plpgsql security invoker set search_path='' as $$
declare
  organization uuid;
  definition public.custom_tracking_definitions;
  workspace public.project_tracking_workspaces;
begin
  if auth.uid() is null or not private.is_project_admin(target_project_id) then
    raise exception 'Only an approved Super Admin can configure tracking metrics.' using errcode='42501';
  end if;
  if sidebar_group not in ('Machinery','Attendance','Materials','Site Operations') then
    raise exception 'Choose an existing sidebar group.' using errcode='23514';
  end if;
  if jsonb_typeof(metric_parameters) is distinct from 'array' or jsonb_array_length(metric_parameters)=0 then
    raise exception 'Add at least one parameter.' using errcode='23514';
  end if;
  select organization_id into organization from public.projects where id=target_project_id;
  select * into definition from public.custom_tracking_definitions where id=metric_id for update;
  if definition.id is null then
    insert into public.custom_tracking_definitions(id,organization_id,project_id,name,description,data_type,parameters,status)
    values(metric_id,organization,target_project_id,btrim(metric_name),nullif(btrim(metric_description),''),'text',metric_parameters,metric_status)
    returning * into definition;
  else
    if definition.project_id<>target_project_id or definition.organization_id<>organization then
      raise exception 'Metrics cannot move to another site.' using errcode='23514';
    end if;
    update public.custom_tracking_definitions set name=btrim(metric_name),description=nullif(btrim(metric_description),''),
      parameters=metric_parameters,status=metric_status,
      show_on_dashboard=case when metric_status='inactive' then false else show_on_dashboard end
      where id=metric_id returning * into definition;
  end if;
  insert into public.project_tracking_workspaces(id,organization_id,project_id)
    values(target_project_id,organization,target_project_id) on conflict(id) do nothing;
  select * into workspace from public.project_tracking_workspaces where id=target_project_id for update;
  update public.project_tracking_workspaces set custom_items=(
    select coalesce(jsonb_agg(item),'[]') from jsonb_array_elements(workspace.custom_items) item
    where item->>'definitionId'<>metric_id::text
  ) || jsonb_build_array(jsonb_build_object('definitionId',metric_id,'group',sidebar_group,'hidden',coalesce((
    select (item->>'hidden')::boolean from jsonb_array_elements(workspace.custom_items) item
    where item->>'definitionId'=metric_id::text
  ),false))) where id=target_project_id returning * into workspace;
  return jsonb_build_object('definition',to_jsonb(definition),'workspace',to_jsonb(workspace));
end;
$$;
revoke all on function public.save_tracking_metric(uuid,uuid,text,text,jsonb,text,public.active_status) from public, anon;
grant execute on function public.save_tracking_metric(uuid,uuid,text,text,jsonb,text,public.active_status) to authenticated;
