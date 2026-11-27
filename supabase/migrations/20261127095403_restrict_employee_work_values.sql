set local lock_timeout = '5s';

-- Co-admins use employee membership rows with summary access enabled.
-- A historical site flag alone never authorizes an Employee to read rates.
create or replace function private.can_view_work_values(site uuid, work_item uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and private.can_access_project(site)
    and (exists(select 1 from public.projects p where p.id = site
      and private.is_organization_admin(p.organization_id))
      or (private.can_view_tracking_metric(site, 'custom:' || work_item::text)
        and exists(select 1 from public.project_memberships m
        join public.organization_memberships o
          on o.organization_id = m.organization_id and o.profile_id = m.profile_id
        where m.project_id = site and m.profile_id = auth.uid()
          and m.status = 'active' and m.view_work_values
          and o.role = 'employee' and o.status = 'approved' and o.can_view_summaries)));
$$;

create or replace function private.guard_work_value_grant() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (tg_op = 'INSERT' and new.view_work_values)
    or (tg_op = 'UPDATE' and (new.view_work_values is distinct from old.view_work_values
      or (new.view_work_values and (new.project_id, new.organization_id, new.profile_id)
        is distinct from (old.project_id, old.organization_id, old.profile_id)))) then
    if not private.is_project_admin(new.project_id) then
      raise exception 'Only the site Super Admin can manage work valuation access.' using errcode = '42501';
    end if;
    if not exists(select 1 from public.organization_memberships m
      where m.organization_id = new.organization_id and m.profile_id = new.profile_id
        and m.role = 'employee' and m.status = 'approved'
        and (not new.view_work_values or m.can_view_summaries)) then
      raise exception 'Work valuation access can only be granted to an approved Co-admin.' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;
