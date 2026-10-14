-- Add definition snapshots and append-only configuration history without moving recorded values.
alter table public.custom_tracking_definitions add column configuration_version integer not null default 1 check(configuration_version>0);
alter table public.custom_tracking_definitions add column configuration_versions jsonb not null default '[]' check(jsonb_typeof(configuration_versions)='array');
alter table public.custom_tracking_entries add column definition_snapshot jsonb;

create function private.custom_template_snapshot(d public.custom_tracking_definitions)
returns jsonb language sql immutable set search_path='' as $$
 select jsonb_build_object('id',d.id,'name',d.name,'description',coalesce(d.description,''),
 'dataType',d.data_type,'unit',coalesce(d.unit,''),'showOnDashboard',d.show_on_dashboard,
 'status',case when d.status='active' then 'Active' else 'Inactive' end,'version',d.configuration_version)
 || case when jsonb_array_length(d.parameters)>0 then jsonb_build_object('parameters',d.parameters) else '{}'::jsonb end;
$$;
create function private.custom_entry_values(e public.custom_tracking_entries)
returns jsonb language sql immutable set search_path='' as $$
 select coalesce(e.parameter_values,jsonb_build_object('value',coalesce(e.number_value::text,e.text_value,
 case when e.boolean_value then 'Yes' when e.boolean_value=false then 'No' end,e.date_value::text)));
$$;
create function private.baseline_custom_snapshot(d public.custom_tracking_definitions,e public.custom_tracking_entries)
returns jsonb language sql immutable set search_path='' as $$
 select case when jsonb_array_length(d.parameters)=0 then private.custom_template_snapshot(d)
 else jsonb_set(private.custom_template_snapshot(d),'{parameters}',(select jsonb_agg(
  case when p->>'required'='true' and length(btrim(coalesce(private.custom_entry_values(e)->>(p->>'id'),'')))=0
  then p||'{"required":false}'::jsonb else p end order by ordinal)
  from jsonb_array_elements(d.parameters) with ordinality x(p,ordinal))) end;
$$;
revoke all on function private.custom_template_snapshot(public.custom_tracking_definitions),private.custom_entry_values(public.custom_tracking_entries),private.baseline_custom_snapshot(public.custom_tracking_definitions,public.custom_tracking_entries) from public,anon,authenticated;

-- Backfill only new metadata. Preserve timestamps, creators, values and audit history.
alter table public.custom_tracking_definitions disable trigger user;
alter table public.custom_tracking_entries disable trigger user;
update public.custom_tracking_definitions d set configuration_versions=jsonb_build_array(private.custom_template_snapshot(d));
update public.custom_tracking_entries e set definition_snapshot=private.baseline_custom_snapshot(d,e)
from public.custom_tracking_definitions d where d.id=e.definition_id and d.project_id=e.project_id and d.organization_id=e.organization_id;
alter table public.custom_tracking_definitions enable trigger user;
alter table public.custom_tracking_entries enable trigger user;
alter table public.custom_tracking_entries alter column definition_snapshot set not null;
alter table public.custom_tracking_entries add constraint custom_tracking_entry_snapshot_object check(jsonb_typeof(definition_snapshot)='object');

CREATE OR REPLACE FUNCTION private.protect_custom_tracking_definition()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  has_history boolean;
  parameter jsonb;
  snapshot jsonb;
  before_snapshot jsonb;
begin
  if tg_op = 'DELETE' then
    if (old.has_recorded_history or exists(select 1 from public.custom_tracking_entries where definition_id=old.id)) and not exists(select 1 from private.tracking_delete_authorizations a where a.transaction_id=txid_current() and a.definition_id=old.id and a.project_id=old.project_id and a.actor_id=auth.uid()) then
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
  if tg_op = 'INSERT' then
    new.configuration_version:=1;
    new.configuration_versions:=jsonb_build_array(private.custom_template_snapshot(new));
    return new;
  end if;
  if new.id <> old.id or new.organization_id <> old.organization_id or new.project_id <> old.project_id then
    raise exception 'Metrics cannot move to another site.' using errcode='23514';
  end if;
  has_history := old.has_recorded_history or exists(select 1 from public.custom_tracking_entries where definition_id=old.id);
  new.has_recorded_history:=has_history;
  new.configuration_version:=old.configuration_version;
  before_snapshot:=private.custom_template_snapshot(old);
  snapshot:=private.custom_template_snapshot(new);
  if snapshot<>before_snapshot then
    if auth.uid() is not null and not private.is_project_admin(new.project_id) then
      raise exception 'Only an approved Super Admin can configure tracking metrics.' using errcode='42501';end if;
    new.configuration_version:=old.configuration_version+1;
    snapshot:=private.custom_template_snapshot(new);
    new.configuration_versions:=old.configuration_versions||jsonb_build_array(snapshot);
  else new.configuration_versions:=old.configuration_versions;
  end if;
  return new;
end;
$function$;

-- Reuse the existing site permissions and definition-row lock for atomic saves.
create or replace function private.validate_custom_tracking_entry()
returns trigger language plpgsql security definer set search_path='' as $$
declare
 definition public.custom_tracking_definitions;
 configuration jsonb;
 parameters jsonb;
 values_to_check jsonb;
 parameter jsonb;
 raw_value jsonb;
 val text;
begin
 if auth.uid() is not null and not private.can_access_project(new.project_id) then
  raise exception 'This construction site is not accessible.' using errcode='42501';end if;
 if tg_op='UPDATE' and (new.id<>old.id or new.organization_id<>old.organization_id or new.project_id<>old.project_id or new.definition_id<>old.definition_id or new.definition_snapshot is distinct from old.definition_snapshot) then
  raise exception 'Historical identity and configuration cannot change.' using errcode='23514';end if;
 select * into definition from public.custom_tracking_definitions where id=new.definition_id
 and project_id=new.project_id and organization_id=new.organization_id for update;
 if definition.id is null then raise exception 'The custom tracking definition must belong to this project.' using errcode='23514';end if;
 if tg_op='INSERT' then
  if definition.status<>'active' then raise exception 'Inactive custom tracking definitions cannot accept new entries.' using errcode='23514';end if;
  configuration:=private.custom_template_snapshot(definition);
  if new.definition_snapshot is not null and new.definition_snapshot<>configuration then
   raise exception 'The configuration changed. Reopen the entry form.' using errcode='23514';end if;
  new.definition_snapshot:=configuration;
 else configuration:=old.definition_snapshot;end if;
 if new.parameter_values is not null and jsonb_typeof(new.parameter_values)<>'object' then
  raise exception 'Record values must be an object.' using errcode='23514';end if;
 if new.parameter_values is null then
  if configuration->>'dataType'='number' and new.number_value is null
   or configuration->>'dataType'='text' and new.text_value is null
   or configuration->>'dataType'='yes_no' and new.boolean_value is null
   or configuration->>'dataType'='date' and new.date_value is null then
   raise exception 'Provide the original typed value for this record.' using errcode='23514';end if;
 end if;
 values_to_check:=private.custom_entry_values(new);
 parameters:=case when coalesce(jsonb_array_length(configuration->'parameters'),0)>0 then configuration->'parameters'
 else jsonb_build_array(jsonb_build_object('id','value','name',configuration->>'name','dataType',configuration->>'dataType','required',true)) end;
 if exists(select 1 from jsonb_object_keys(values_to_check) key where not exists(select 1 from jsonb_array_elements(parameters) p where p->>'id'=key)) then
  raise exception 'This record contains an unknown parameter.' using errcode='23514';end if;
 for parameter in select value from jsonb_array_elements(parameters) loop
  raw_value:=values_to_check->(parameter->>'id');
  if raw_value is not null and jsonb_typeof(raw_value)<>'string' then raise exception 'Parameter values must be text representations.' using errcode='23514';end if;
  val:=btrim(coalesce(values_to_check->>(parameter->>'id'),''));
  if val='' then
   if parameter->>'required'='true' then raise exception '% is required.',parameter->>'name' using errcode='23514';end if;
   continue;
  end if;
  if length(val)>2000 then raise exception 'Parameter value is too long.' using errcode='23514';end if;
  begin
   if parameter->>'dataType'='number' then
    if val !~ '^[-+]?([0-9]+([.][0-9]*)?|[.][0-9]+)([eE][-+]?[0-9]+)?$' or abs(val::numeric)>1000000000000 then raise exception 'Invalid number';end if;
   elsif parameter->>'dataType'='yes_no' and val not in ('Yes','No') then raise exception 'Invalid yes/no';
   elsif parameter->>'dataType'='date' and (val !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or to_char(val::date,'YYYY-MM-DD')<>val) then raise exception 'Invalid date';end if;
  exception when others then raise exception 'Invalid value for %.',parameter->>'name' using errcode='23514';end;
 end loop;
 return new;
end;
$$;
-- CREATE OR REPLACE retains the original revoked privileges; make that boundary explicit.
revoke all on function private.protect_custom_tracking_definition(),private.validate_custom_tracking_entry() from public,anon,authenticated;
