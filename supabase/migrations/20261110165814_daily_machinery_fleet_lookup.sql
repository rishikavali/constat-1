-- Keep Machinery's complete records behind its own grant. A Daily Machinery
-- Usage grant exposes only the fleet identity and meter information needed
-- to fill a daily sheet on the selected site.
set local lock_timeout = '5s';

drop policy tracking_metric_view on public.machines;
create policy tracking_metric_view on public.machines as restrictive for select to authenticated
 using (private.can_view_tracking_metric(project_id, 'machinery'));

drop policy tracking_metric_view on public.default_tracking_entries;
create policy tracking_metric_view on public.default_tracking_entries as restrictive for select to authenticated
 using (private.can_view_tracking_metric(project_id, metric_id));

create function public.daily_usage_fleet(target_project_id uuid)
returns table(id uuid, name text, status text, meter_unit text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.can_view_tracking_metric(target_project_id, 'daily-machinery-usage') then
    raise exception 'Daily machinery usage access denied.' using errcode = '42501';
  end if;
  return query
  select fleet.id, fleet.name, fleet.status, fleet.meter_unit from (
    select m.id, m.name::text,
      case m.status::text when 'active' then 'Active' when 'maintenance' then 'Maintenance' else 'Inactive' end as status,
      case when m.meter_unit in ('Hours', 'Kilometres') then m.meter_unit::text else '' end as meter_unit
    from public.machines m
    where m.project_id = target_project_id
    union all
    select e.id, e.field_values->>'name' as name, e.field_values->>'status' as status,
      case when e.field_values->>'meterUnit' in ('Hours', 'Kilometres') then e.field_values->>'meterUnit' else '' end as meter_unit
    from public.default_tracking_entries e
    where e.project_id = target_project_id and e.metric_id = 'machinery'
      and e.field_values->>'name' <> '' and e.field_values->>'type' <> ''
      and e.field_values->>'status' in ('Active', 'Maintenance', 'Inactive')
  ) fleet
  order by lower(fleet.name), fleet.id;
end $$;
revoke all on function public.daily_usage_fleet(uuid) from public, anon;
grant execute on function public.daily_usage_fleet(uuid) to authenticated;
