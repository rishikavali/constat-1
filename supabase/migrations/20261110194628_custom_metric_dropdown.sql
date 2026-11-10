-- Dropdown fields use the existing versioned parameter JSON and text values.
-- A saved value is a small JSON object containing a stable choice ID or the
-- source metric and record IDs, plus a display-label snapshot for history.
set local lock_timeout = '5s';

alter table public.custom_tracking_entries add column archived_at timestamptz;
alter table public.custom_tracking_definitions add column metric_role text not null default 'activity'
  constraint custom_tracking_metric_role_check check (metric_role in ('register','activity'));

create function private.dropdown_source_active(site uuid, metric text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare workspace public.project_tracking_workspaces;
begin
  select * into workspace from public.project_tracking_workspaces where project_id = site;
  if workspace.id is null then return false; end if;
  if metric in ('machinery','employees','non-technical-employees') then
    return not (metric = any(workspace.deleted_items) or metric = any(workspace.hidden_items))
      and not (case when metric = 'machinery' then 'Machinery' else 'Attendance' end = any(workspace.deleted_groups))
      and not (case when metric = 'machinery' then 'Machinery' else 'Attendance' end = any(workspace.hidden_groups));
  end if;
  if metric !~ '^custom:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return false; end if;
  return exists (
    select 1 from public.custom_tracking_definitions d,
      jsonb_array_elements(workspace.custom_items) item
    where d.id = substring(metric from 8)::uuid and d.project_id = site
      and d.organization_id = workspace.organization_id and d.status = 'active' and d.metric_role = 'register'
      and item->>'definitionId' = d.id::text and coalesce((item->>'hidden')::boolean,false) = false
      and not (item->>'group' = any(workspace.deleted_groups))
      and not (item->>'group' = any(workspace.hidden_groups))
  );
end $$;
revoke all on function private.dropdown_source_active(uuid,text) from public, anon, authenticated;

create or replace function private.protect_custom_tracking_definition()
returns trigger language plpgsql security definer set search_path = '' as $$
declare has_history boolean; parameter jsonb; choice jsonb; snapshot jsonb; before_snapshot jsonb;
  source_id text;
begin
  if tg_op = 'DELETE' then
    if (old.has_recorded_history or exists(select 1 from public.custom_tracking_entries where definition_id=old.id))
      and not exists(select 1 from private.tracking_delete_authorizations a where a.transaction_id=txid_current()
        and a.definition_id=old.id and a.project_id=old.project_id and a.actor_id=auth.uid()) then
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
  for parameter in select value from jsonb_array_elements(new.parameters) loop
    if jsonb_typeof(parameter) is distinct from 'object'
      or jsonb_typeof(parameter->'id') is distinct from 'string'
      or coalesce(parameter->>'id','') !~ '^[a-zA-Z0-9_-]{1,80}$'
      or jsonb_typeof(parameter->'name') is distinct from 'string'
      or length(btrim(parameter->>'name')) not between 1 and 200
      or coalesce(parameter->>'dataType','') not in ('number','text','yes_no','date','dropdown')
      or jsonb_typeof(parameter->'required') is distinct from 'boolean'
      or jsonb_typeof(parameter->'showOnDashboard') is distinct from 'boolean'
      or jsonb_typeof(parameter->'unit') is distinct from 'string'
      or length(parameter->>'unit')>50
      or (parameter->>'dataType'<>'number' and (parameter->>'unit'<>'' or (parameter->>'showOnDashboard')::boolean)) then
      raise exception 'Invalid tracking parameter configuration.' using errcode='23514';
    end if;
    source_id:=nullif(btrim(coalesce(parameter->>'sourceMetricId','')),'');
    if parameter->>'dataType'='dropdown' then
      if source_id is not null then
        if source_id='custom:'||new.id::text
          or (not private.dropdown_source_active(new.project_id,source_id) and not (
            tg_op='UPDATE' and exists(select 1 from jsonb_array_elements(old.parameters) previous
              where previous->>'id'=parameter->>'id' and previous->>'sourceMetricId'=source_id)))
          or (parameter ? 'choices' and (jsonb_typeof(parameter->'choices')<>'array' or jsonb_array_length(parameter->'choices')>0)) then
          raise exception 'Choose an active source metric on this site.' using errcode='23514';
        end if;
      else
        if jsonb_typeof(parameter->'choices') is distinct from 'array'
          or jsonb_array_length(parameter->'choices') not between 1 and 100
          or jsonb_array_length(parameter->'choices') <> (select count(distinct c->>'id') from jsonb_array_elements(parameter->'choices') c)
          or jsonb_array_length(parameter->'choices') <> (select count(distinct lower(btrim(c->>'label'))) from jsonb_array_elements(parameter->'choices') c) then
          raise exception 'Enter at least one unique dropdown choice.' using errcode='23514';
        end if;
        for choice in select value from jsonb_array_elements(parameter->'choices') loop
          if jsonb_typeof(choice) is distinct from 'object'
            or coalesce(choice->>'id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
            or jsonb_typeof(choice->'label') is distinct from 'string'
            or length(btrim(choice->>'label')) not between 1 and 200 then
            raise exception 'Invalid dropdown choice.' using errcode='23514';
          end if;
        end loop;
      end if;
    elsif source_id is not null or (parameter ? 'choices' and jsonb_typeof(parameter->'choices')='array'
      and jsonb_array_length(parameter->'choices')>0) then
      raise exception 'Only dropdown fields can have choices.' using errcode='23514';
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
  if new.metric_role is distinct from old.metric_role and auth.uid() is not null
    and not private.is_project_admin(new.project_id) then
    raise exception 'Only an approved Super Admin can configure tracking metrics.' using errcode='42501';
  end if;
  has_history:=old.has_recorded_history or exists(select 1 from public.custom_tracking_entries where definition_id=old.id);
  new.has_recorded_history:=has_history;
  new.configuration_version:=old.configuration_version;
  before_snapshot:=private.custom_template_snapshot(old);
  snapshot:=private.custom_template_snapshot(new);
  if snapshot<>before_snapshot then
    if auth.uid() is not null and not private.is_project_admin(new.project_id) then
      raise exception 'Only an approved Super Admin can configure tracking metrics.' using errcode='42501';
    end if;
    new.configuration_version:=old.configuration_version+1;
    snapshot:=private.custom_template_snapshot(new);
    new.configuration_versions:=old.configuration_versions||jsonb_build_array(snapshot);
  else new.configuration_versions:=old.configuration_versions;
  end if;
  return new;
end $$;
revoke all on function private.protect_custom_tracking_definition() from public, anon, authenticated;

create function private.validate_custom_dropdown_selection()
returns trigger language plpgsql security definer set search_path = '' as $$
declare parameter jsonb; selected jsonb; raw text; source_id text; record_id uuid; available boolean;
begin
  for parameter in select value from jsonb_array_elements(coalesce(new.definition_snapshot->'parameters','[]'::jsonb))
    where value->>'dataType'='dropdown' loop
    raw:=nullif(btrim(coalesce(new.parameter_values->>(parameter->>'id'),'')),'');
    if raw is null then continue; end if;
    begin selected:=raw::jsonb; exception when others then
      raise exception 'Choose a valid dropdown item.' using errcode='23514';
    end;
    if jsonb_typeof(selected) is distinct from 'object'
      or jsonb_typeof(selected->'label') is distinct from 'string'
      or length(btrim(coalesce(selected->>'label',''))) not between 1 and 200 then
      raise exception 'Choose a valid dropdown item.' using errcode='23514';
    end if;
    source_id:=nullif(parameter->>'sourceMetricId','');
    -- Keep a saved historical label when another field is corrected.
    if tg_op='UPDATE' and old.parameter_values->>(parameter->>'id')=raw then continue; end if;
    if source_id is null then
      if selected->>'kind'<>'choice' or coalesce(selected->>'choiceId','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        or not exists(select 1 from jsonb_array_elements(parameter->'choices') c
          where c->>'id'=selected->>'choiceId' and c->>'label'=selected->>'label') then
        raise exception 'Choose a configured dropdown item.' using errcode='23514';
      end if;
      continue;
    end if;
    if selected->>'kind'<>'record' or selected->>'sourceMetricId'<>source_id
      or coalesce(selected->>'recordId','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'Choose a record from the configured source metric.' using errcode='23514';
    end if;
    if not private.can_view_tracking_metric(new.project_id,source_id)
      or not private.dropdown_source_active(new.project_id,source_id) then
      raise exception 'You cannot select records from this source metric.' using errcode='42501';
    end if;
    record_id:=(selected->>'recordId')::uuid;
    available:=false;
    if source_id like 'custom:%' then
      select exists(select 1 from public.custom_tracking_entries e where e.id=record_id and e.archived_at is null
        and e.definition_id=substring(source_id from 8)::uuid and e.project_id=new.project_id
        and e.organization_id=new.organization_id and not exists(
          select 1 from jsonb_array_elements(coalesce(e.definition_snapshot->'parameters','[]'::jsonb)) p
          where lower(p->>'name') in ('status','state')
            and lower(coalesce(e.parameter_values->>(p->>'id'),'')) in ('inactive','archived','removed')
        )) into available;
    elsif source_id='machinery' then
      select exists(select 1 from public.machines m where m.id=record_id and m.project_id=new.project_id
        and m.organization_id=new.organization_id and m.status='active')
        or exists(select 1 from public.default_tracking_entries e where e.id=record_id and e.project_id=new.project_id
          and e.organization_id=new.organization_id and e.metric_id='machinery' and e.field_values->>'status'='Active') into available;
    else
      select exists(select 1 from public.technical_employees e where e.id=record_id and e.project_id=new.project_id
        and e.organization_id=new.organization_id and e.status='active'
        and e.employee_type=case when source_id='employees' then 'technical' else 'non_technical' end)
        or exists(select 1 from public.default_tracking_entries e where e.id=record_id and e.project_id=new.project_id
          and e.organization_id=new.organization_id and e.metric_id=source_id and e.field_values->>'status'='Active') into available;
    end if;
    if not available then raise exception 'The selected source record is no longer active on this site.' using errcode='23514'; end if;
  end loop;
  return new;
end $$;
revoke all on function private.validate_custom_dropdown_selection() from public, anon, authenticated;
create trigger custom_tracking_entries_validate_dropdown before insert or update on public.custom_tracking_entries
  for each row execute function private.validate_custom_dropdown_selection();

-- Keep the established optimistic save and placement workflow, with role
-- persistence in the same transaction. A failed role update rolls back both.
create function public.save_tracking_metric_with_role(
  target_project_id uuid, metric_id uuid, metric_name text, metric_description text,
  metric_parameters jsonb, sidebar_group text, metric_status public.active_status,
  save_mode text, expected_updated_at timestamptz, expected_workspace_updated_at timestamptz,
  metric_role text
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare result jsonb; saved public.custom_tracking_definitions;
begin
  if metric_role not in ('register','activity') or metric_role is null then
    raise exception 'Choose Register or Activity log.' using errcode='23514';
  end if;
  result := public.save_tracking_metric(target_project_id, metric_id, metric_name, metric_description,
    metric_parameters, sidebar_group, metric_status, save_mode, expected_updated_at, expected_workspace_updated_at);
  update public.custom_tracking_definitions set metric_role = $11
    where id = metric_id and project_id = target_project_id returning * into saved;
  if saved.id is null then raise exception 'Metric role could not be saved.' using errcode='23514'; end if;
  return jsonb_set(result, '{definition}', to_jsonb(saved));
end $$;
revoke all on function public.save_tracking_metric_with_role(uuid,uuid,text,text,jsonb,text,public.active_status,text,timestamptz,timestamptz,text) from public, anon;
grant execute on function public.save_tracking_metric_with_role(uuid,uuid,text,text,jsonb,text,public.active_status,text,timestamptz,timestamptz,text) to authenticated;
