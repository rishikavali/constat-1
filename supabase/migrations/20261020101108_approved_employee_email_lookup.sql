-- Auth email is not stored in public.profiles. Only an approved company
-- Super Admin may read the emails of that company's approved Employees.
create function public.list_approved_employee_emails(target_organization_id uuid)
returns table(id uuid, email text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.is_organization_admin(target_organization_id) then
    raise exception 'Only a company Super Admin can view Employee emails.'
      using errcode = '42501';
  end if;

  return query
    select membership.profile_id, account.email::text
    from public.organization_memberships membership
    join auth.users account on account.id = membership.profile_id
    where membership.organization_id = target_organization_id
      and membership.role = 'employee'
      and membership.status = 'approved'
    order by membership.profile_id;
end;
$$;

revoke all on function public.list_approved_employee_emails(uuid)
from public, anon, authenticated;
grant execute on function public.list_approved_employee_emails(uuid)
to authenticated;

comment on function public.list_approved_employee_emails(uuid) is
  'Returns only approved Employee Auth emails in the caller''s company after a current Super Admin membership check.';
