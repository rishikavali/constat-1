-- Attendance needs employee labels for saved rows and an active roster when
-- marking is allowed. Keep the Employees metric's table policies independent.
create function public.attendance_employee_roster(target_project_id uuid)
returns table (id uuid, name text, designation text, employee_type text, status text)
language plpgsql stable security definer set search_path = '' as $$
declare may_mark boolean;
begin
  if not private.can_view_tracking_metric(target_project_id, 'attendance') then
    raise exception 'Attendance viewing permission is not available for this site.' using errcode = '42501';
  end if;

  select p.status <> 'completed' and (
    private.is_project_admin(target_project_id) or exists (
      select 1 from public.project_memberships m
      join public.organization_memberships o
        on o.organization_id = m.organization_id and o.profile_id = m.profile_id
      where m.project_id = target_project_id and m.profile_id = auth.uid()
        and m.status = 'active' and o.role = 'employee' and o.status = 'approved'
        and 'attendance' = any(m.tracking_metric_ids)
    )
  ) into may_mark
  from public.projects p where p.id = target_project_id;

  return query
    select e.id, e.name, e.designation, e.employee_type::text, e.status::text
    from public.technical_employees e
    where e.project_id = target_project_id
      and (
        exists (
          select 1 from public.technical_attendance a
          where a.project_id = target_project_id and a.employee_id = e.id
        )
        or (coalesce(may_mark, false) and e.status = 'active')
      )
    order by e.name, e.id;
end $$;

revoke all on function public.attendance_employee_roster(uuid) from public, anon;
grant execute on function public.attendance_employee_roster(uuid) to authenticated;
