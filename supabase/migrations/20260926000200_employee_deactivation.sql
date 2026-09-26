-- Preserve the Employee and assignment history while immediately removing
-- effective company and project access in one transaction.
create function public.deactivate_employee_membership(target_membership_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  target public.organization_memberships%rowtype;
begin
  if actor_id is null then
    raise exception 'Authentication is required.' using errcode = '42501';
  end if;

  select * into target
  from public.organization_memberships
  where id = target_membership_id
  for update;

  if target.id is null or not private.is_organization_admin(target.organization_id) then
    raise exception 'Only a company Super Admin can deactivate employees.'
      using errcode = '42501';
  end if;
  if target.role <> 'employee' or target.status <> 'approved' then
    raise exception 'Only an approved Employee can be deactivated.'
      using errcode = '22023';
  end if;

  update public.project_memberships
  set status = 'revoked'
  where organization_id = target.organization_id
    and profile_id = target.profile_id
    and status = 'active';

  update public.organization_memberships
  set status = 'inactive'
  where id = target.id;
end;
$$;

-- All membership state transitions used by the browser now go through guarded
-- RPCs. This prevents a direct UPDATE from reactivating an old assignment.
revoke update on public.organization_memberships from authenticated;
revoke all on function public.deactivate_employee_membership(uuid)
from public, anon, authenticated;
grant execute on function public.deactivate_employee_membership(uuid)
to authenticated;

comment on function public.deactivate_employee_membership(uuid) is
  'Company Super Admin deactivates one approved Employee and revokes every active project assignment atomically; audit history is retained.';
