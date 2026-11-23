alter table public.site_issues
  add column assigned_to uuid,
  add column assigned_to_name text,
  add column target_resolution_date date,
  add column resolved_by uuid,
  add column resolved_by_name text;

-- Expose labels for approved users who can already view this site's issues.
-- The private function is used by the write trigger too, so the picker and
-- validation share the same eligibility rules.
create function private.site_issue_assignees(target_project_id uuid)
returns table (id uuid, name text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.full_name
  from public.projects site
  join public.organization_memberships o on o.organization_id = site.organization_id and o.status = 'approved'
  join public.profiles p on p.id = o.profile_id
  where site.id = target_project_id
    and private.can_enter_tracking_metric(target_project_id, 'issues')
    and (
      o.role = 'super_admin' or (
        o.role = 'employee' and exists (
          select 1
          from public.project_memberships m
          where m.project_id = site.id and m.organization_id = site.organization_id
            and m.profile_id = o.profile_id and m.status = 'active'
            and 'issues' = any(m.tracking_view_metric_ids)
        )
      )
    )
  order by p.full_name, p.id;
$$;
revoke all on function private.site_issue_assignees(uuid) from public, anon, authenticated;
grant execute on function private.site_issue_assignees(uuid) to authenticated;

create function public.site_issue_assignees(target_project_id uuid)
returns table (id uuid, name text)
language sql stable security invoker set search_path = '' as $$
  select a.id, a.name from private.site_issue_assignees(target_project_id) a;
$$;
revoke all on function public.site_issue_assignees(uuid) from public, anon, authenticated;
grant execute on function public.site_issue_assignees(uuid) to authenticated;

create function private.guard_issue_assignee()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.assigned_to is not distinct from old.assigned_to then
    new.assigned_to_name := old.assigned_to_name;
  elsif new.assigned_to is null then
    new.assigned_to_name := null;
  else
    select a.name into new.assigned_to_name
    from private.site_issue_assignees(new.project_id) a
    where a.id = new.assigned_to;
    if not found then
      raise exception 'Choose an approved user with access to issues on this site.' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.guard_issue_assignee() from public, anon, authenticated;

create trigger site_issues_guard_assignee
before insert or update on public.site_issues
for each row execute function private.guard_issue_assignee();

create or replace function private.normalize_issue_resolution()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status <> 'resolved' then
    new.resolved_date := null;
    new.resolved_at := null;
    new.resolved_by := null;
    new.resolved_by_name := null;
  elsif tg_op = 'UPDATE' and old.status = 'resolved' then
    new.resolved_date := old.resolved_date;
    new.resolved_at := old.resolved_at;
    new.resolved_by := old.resolved_by;
    new.resolved_by_name := old.resolved_by_name;
  else
    new.resolved_date := timezone('Asia/Kolkata', now())::date;
    new.resolved_at := now();
    new.resolved_by := auth.uid();
    select p.full_name into new.resolved_by_name
    from public.profiles p where p.id = new.resolved_by;
  end if;
  return new;
end;
$$;
