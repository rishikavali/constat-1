-- Follow the effective site placement of a built-in register, including moves
-- into a hidden custom group. This only narrows new linked-entry choices.
create or replace function private.dropdown_source_active(site uuid, metric text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare workspace public.project_tracking_workspaces; group_id text;
begin
  select * into workspace from public.project_tracking_workspaces where project_id = site;
  if workspace.id is null then return false; end if;
  if metric in ('machinery','employees','non-technical-employees') then
    select coalesce((select item->>'group' from jsonb_array_elements(coalesce(workspace.default_metric_overrides,'[]'::jsonb)) item
      where item->>'id' = metric limit 1),
      case when metric = 'machinery' then 'Machinery' else 'Attendance' end) into group_id;
    return not (metric = any(workspace.deleted_items) or metric = any(workspace.hidden_items))
      and not (group_id = any(workspace.deleted_groups) or group_id = any(workspace.hidden_groups));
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
