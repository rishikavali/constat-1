-- An employee's summary entitlement is separate from their company role and
-- existing site assignments, record permissions and valuation grants.
alter table public.organization_memberships
  add column can_view_summaries boolean not null default false,
  add constraint employee_summary_access_check
    check (role = 'employee' or not can_view_summaries);

alter table public.employee_invitations
  add column can_view_summaries boolean not null default false;

create function private.can_view_site_summaries(target_project_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and private.can_access_project(target_project_id)
    and exists (
      select 1 from public.projects p
      join public.organization_memberships m on m.organization_id = p.organization_id
      where p.id = target_project_id and m.profile_id = auth.uid()
        and m.status = 'approved'
        and (m.role = 'super_admin' or (m.role = 'employee' and m.can_view_summaries))
    );
$$;

create function public.can_view_site_summaries(target_project_id uuid)
returns boolean language sql stable security invoker set search_path = '' as $$
  select private.can_view_site_summaries(target_project_id);
$$;

create function private.set_employee_summary_access(target_membership_id uuid, enabled boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if enabled is null or auth.uid() is null then
    raise exception 'Company Super Admin access required.' using errcode = '42501';
  end if;
  update public.organization_memberships m
  set can_view_summaries = enabled
  where m.id = target_membership_id and m.role = 'employee' and m.status = 'approved'
    and private.is_organization_admin(m.organization_id);
  if not found then
    raise exception 'Company Super Admin access required.' using errcode = '42501';
  end if;
end;
$$;

create function public.set_employee_summary_access(target_membership_id uuid, enabled boolean)
returns void language sql security invoker set search_path = '' as $$
  select private.set_employee_summary_access(target_membership_id, enabled);
$$;

create function private.create_employee_invitation_with_access(
  target_organization_id uuid, target_email text, enabled boolean
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare invitation_id uuid;
begin
  if enabled is null then
    raise exception 'Choose an access level.' using errcode = '22023';
  end if;
  invitation_id := public.create_employee_invitation(target_organization_id, target_email);
  update public.employee_invitations
  set can_view_summaries = enabled
  where id = invitation_id and status = 'pending';
  return invitation_id;
end;
$$;

create function public.create_employee_invitation_with_access(
  target_organization_id uuid, target_email text, enabled boolean
)
returns uuid language sql security invoker set search_path = '' as $$
  select private.create_employee_invitation_with_access(target_organization_id, target_email, enabled);
$$;

create function private.apply_invited_summary_access()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.organization_memberships
  set can_view_summaries = new.can_view_summaries
  where organization_id = new.organization_id and profile_id = new.accepted_by
    and role = 'employee' and status = 'pending';
  return new;
end;
$$;

create trigger employee_invitation_summary_access
after update of status on public.employee_invitations
for each row when (old.status = 'pending' and new.status = 'accepted' and new.can_view_summaries)
execute function private.apply_invited_summary_access();

-- The invitation's proposed level can be confirmed or changed during approval.
-- Reuse the existing atomic approval and assignment checks.
create function public.approve_employee_membership_with_access(
  target_membership_id uuid, target_project_ids uuid[], enabled boolean
)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  perform public.approve_employee_membership(target_membership_id, target_project_ids);
  perform private.set_employee_summary_access(target_membership_id, enabled);
end;
$$;

revoke all on function private.apply_invited_summary_access() from public, anon, authenticated;
revoke all on function private.can_view_site_summaries(uuid),
  private.set_employee_summary_access(uuid, boolean),
  private.create_employee_invitation_with_access(uuid, text, boolean),
  public.can_view_site_summaries(uuid),
  public.set_employee_summary_access(uuid, boolean),
  public.create_employee_invitation_with_access(uuid, text, boolean),
  public.approve_employee_membership_with_access(uuid, uuid[], boolean)
  from public, anon, authenticated;
grant execute on function private.can_view_site_summaries(uuid),
  private.set_employee_summary_access(uuid, boolean),
  private.create_employee_invitation_with_access(uuid, text, boolean),
  public.can_view_site_summaries(uuid),
  public.set_employee_summary_access(uuid, boolean),
  public.create_employee_invitation_with_access(uuid, text, boolean),
  public.approve_employee_membership_with_access(uuid, uuid[], boolean)
  to authenticated;

alter policy dashboard_total_preferences_select on public.dashboard_total_preferences
  using (profile_id = (select auth.uid()) and private.can_view_site_summaries(project_id));
alter policy dashboard_total_preferences_insert on public.dashboard_total_preferences
  with check (profile_id = (select auth.uid()) and private.can_view_site_summaries(project_id));
alter policy dashboard_total_preferences_update on public.dashboard_total_preferences
  using (profile_id = (select auth.uid()) and private.can_view_site_summaries(project_id))
  with check (profile_id = (select auth.uid()) and private.can_view_site_summaries(project_id));
