-- Reject stale metric edits, deletion/recreation and workspace-only placement changes.
-- The caller must send the intent and both revisions captured when the editor opened.
-- No data, history, billing, paid dates or permissions are changed.
drop function public.save_tracking_metric(uuid,uuid,text,text,jsonb,text,public.active_status);
CREATE OR REPLACE FUNCTION public.save_tracking_metric(target_project_id uuid, metric_id uuid, metric_name text, metric_description text, metric_parameters jsonb, sidebar_group text, metric_status public.active_status, save_mode text, expected_updated_at timestamptz, expected_workspace_updated_at timestamptz)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  organization uuid;
  definition public.custom_tracking_definitions;
  workspace public.project_tracking_workspaces;
begin
  if auth.uid() is null or not private.is_project_admin(target_project_id) then
    raise exception 'Only an approved Super Admin can configure tracking metrics.' using errcode='42501';
  end if;
  if jsonb_typeof(metric_parameters) is distinct from 'array' or jsonb_array_length(metric_parameters)=0 then
    raise exception 'Add at least one parameter.' using errcode='23514';
  end if;
  if save_mode is null or save_mode not in ('create','edit') then
    raise exception 'Reload Manage Metrics before saving this configuration.' using errcode='23514';
  end if;
  -- Lock the site first to serialize workspace creation when no workspace exists yet.
  select organization_id into organization from public.projects where id=target_project_id for update;
  select * into workspace from public.project_tracking_workspaces where id=target_project_id for update;
  select * into definition from public.custom_tracking_definitions where id=metric_id for update;
  if save_mode='edit' and definition.id is null then
    raise exception 'This metric was deleted in another session. Reload Manage Metrics; it has not been recreated.' using errcode='40001';
  end if;
  if save_mode='create' and definition.id is not null then
    raise exception 'This metric already exists. Reload Manage Metrics before saving.' using errcode='40001';
  end if;
  if definition.id is not null and (definition.project_id<>target_project_id or definition.organization_id<>organization) then
    raise exception 'Metrics cannot move to another site.' using errcode='23514';
  end if;
  if save_mode='edit' and expected_updated_at is distinct from definition.updated_at then
    raise exception 'This metric changed in another session. Reload Manage Metrics before saving; your changes have not overwritten it.' using errcode='40001';
  end if;
  -- Moves, remove/restore, defaults and group edits can change only this row.
  if expected_workspace_updated_at is distinct from workspace.updated_at then
    raise exception 'This site’s tracking layout changed in another session. Reload Manage Metrics before saving; your changes have not overwritten it.' using errcode='40001';
  end if;
  if workspace.id is null then
    insert into public.project_tracking_workspaces(id,organization_id,project_id)
      values(target_project_id,organization,target_project_id) returning * into workspace;
  end if;
  if sidebar_group=any(workspace.deleted_groups) then raise exception 'Restore the default group before adding metrics.' using errcode='23514'; end if;
  -- Serialize group configuration with placement; reject references to another site's groups.
  if sidebar_group is null or (sidebar_group not in ('Machinery','Attendance','Materials','Accounts','Daily Work','Site Operations')
    and not exists (select 1 from jsonb_array_elements(workspace.tracking_groups) g where g->>'id'=sidebar_group)) then
    raise exception 'Choose a tracking group belonging to this site.' using errcode='23514';
  end if;
  if save_mode='create' then
    insert into public.custom_tracking_definitions(id,organization_id,project_id,name,description,data_type,parameters,status)
    values(metric_id,organization,target_project_id,btrim(metric_name),nullif(btrim(metric_description),''),'text',metric_parameters,metric_status)
    returning * into definition;
  else
    update public.custom_tracking_definitions set name=btrim(metric_name),description=nullif(btrim(metric_description),''),
      parameters=metric_parameters,status=metric_status,
      show_on_dashboard=case when metric_status='inactive' then false else show_on_dashboard end
      where id=metric_id returning * into definition;
  end if;
  update public.project_tracking_workspaces set custom_items=(
    select coalesce(jsonb_agg(item),'[]') from jsonb_array_elements(workspace.custom_items) item
    where item->>'definitionId'<>metric_id::text
  ) || jsonb_build_array(jsonb_build_object('definitionId',metric_id,'group',sidebar_group,'hidden',coalesce((
    select (item->>'hidden')::boolean from jsonb_array_elements(workspace.custom_items) item
    where item->>'definitionId'=metric_id::text
  ),false))) where id=target_project_id returning * into workspace;
  return jsonb_build_object('definition',to_jsonb(definition),'workspace',to_jsonb(workspace));
end;
$function$

;
revoke all on function public.save_tracking_metric(uuid,uuid,text,text,jsonb,text,public.active_status,text,timestamptz,timestamptz) from public, anon;
grant execute on function public.save_tracking_metric(uuid,uuid,text,text,jsonb,text,public.active_status,text,timestamptz,timestamptz) to authenticated;
