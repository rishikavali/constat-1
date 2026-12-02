-- Save a work item and its new rate in one transaction. Reuse the site
-- authorization, optimistic revisions and existing append-only rate audit.
create function public.save_work_item_with_rate(
  target_project_id uuid, metric_id uuid, metric_name text, metric_description text,
  metric_parameters jsonb, sidebar_group text, metric_status public.active_status,
  save_mode text, expected_updated_at timestamptz, expected_workspace_updated_at timestamptz,
  metric_role text, rate_unit text, rate_amount numeric
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare result jsonb; rate_event jsonb;
begin
  if save_mode = 'create' then
    return public.create_work_item_with_rate(target_project_id, metric_id, metric_name,
      metric_description, metric_parameters, sidebar_group, metric_status, save_mode,
      expected_updated_at, expected_workspace_updated_at, metric_role, rate_unit, rate_amount);
  end if;
  if save_mode is distinct from 'edit' or sidebar_group is distinct from 'Daily Work'
    or metric_role is distinct from 'activity' or metric_status is distinct from 'active' then
    raise exception 'Choose an active Work Sheet item.' using errcode = '23514';
  end if;
  result := public.save_tracking_metric_with_role(target_project_id, metric_id, metric_name,
    metric_description, metric_parameters, sidebar_group, metric_status, save_mode,
    expected_updated_at, expected_workspace_updated_at, metric_role);
  rate_event := public.set_work_item_rate(target_project_id, metric_id, rate_unit, rate_amount);
  return result || jsonb_build_object('rate_event', rate_event);
end $$;
revoke all on function public.save_work_item_with_rate(uuid, uuid, text, text, jsonb, text,
  public.active_status, text, timestamptz, timestamptz, text, text, numeric) from public, anon;
grant execute on function public.save_work_item_with_rate(uuid, uuid, text, text, jsonb, text,
  public.active_status, text, timestamptz, timestamptz, text, text, numeric) to authenticated;
