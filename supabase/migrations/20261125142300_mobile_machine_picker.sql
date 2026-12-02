-- The field app needs only machine identity and meter information for recording.
-- Keep complete machine records and machine writes behind their existing policies.
create function public.mobile_recording_fleet(target_project_id uuid, target_metric text)
returns table(id uuid, name text, machine_type text, status text, meter_unit text, configured boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if target_metric is null or target_metric not in ('daily-machinery-usage', 'diesel')
    or not private.can_view_tracking_metric(target_project_id, target_metric) then
    raise exception 'Machine reference access denied.' using errcode = '42501';
  end if;

  return query
    select m.id, m.name::text, m.type::text,
      case m.status::text when 'active' then 'Active' when 'maintenance' then 'Maintenance' else 'Inactive' end,
      coalesce(m.meter_unit::text, ''), false
    from public.machines m
    where m.project_id = target_project_id
    union all
    select e.id, e.field_values->>'name', coalesce(e.field_values->>'type', ''), e.field_values->>'status',
      coalesce(e.field_values->>'meterUnit', ''), true
    from public.default_tracking_entries e
    where e.project_id = target_project_id and e.metric_id = 'machinery'
      and e.field_values->>'name' <> ''
      and e.field_values->>'status' in ('Active', 'Maintenance', 'Inactive');
end $$;

revoke all on function public.mobile_recording_fleet(uuid, text) from public, anon;
grant execute on function public.mobile_recording_fleet(uuid, text) to authenticated;
