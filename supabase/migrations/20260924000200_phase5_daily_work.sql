-- Phase 5: make Daily Work the second Supabase-backed operational workflow.
-- Existing browser-local work data is intentionally not imported or altered.

-- The privilege-hardening migration removed all browser access by default.
-- Daily Work needs full row CRUD for accessible users; RLS remains the
-- authoritative company, project and role boundary.
revoke all privileges on table public.work_activities from anon, authenticated;
revoke all privileges on table public.work_logs from anon, authenticated;

grant select, insert, update, delete on table public.work_activities
to authenticated;
grant select, insert, update, delete on table public.work_logs
to authenticated;

-- Keep work defaults independent from account/category defaults. This RPC is
-- atomic (one statement), idempotent (the project/name unique index handles
-- retries) and restricted to an approved Super Admin for the target project.
create function public.initialize_default_work_activities(target_project_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_organization_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication is required.' using errcode = '42501';
  end if;

  if not private.is_project_admin(target_project_id) then
    raise exception 'Only a Super Admin can initialize work activities.'
      using errcode = '42501';
  end if;

  select project.organization_id
    into target_organization_id
  from public.projects project
  where project.id = target_project_id;

  if target_organization_id is null then
    raise exception 'Project not found.' using errcode = 'P0002';
  end if;

  insert into public.work_activities (
    organization_id,
    project_id,
    name,
    default_unit,
    status,
    created_by,
    updated_by
  )
  values
    (
      target_organization_id,
      target_project_id,
      'Earthwork',
      'm³',
      'active',
      auth.uid(),
      auth.uid()
    ),
    (
      target_organization_id,
      target_project_id,
      'Blasting',
      null,
      'active',
      auth.uid(),
      auth.uid()
    )
  on conflict (project_id, lower(name)) do nothing;
end;
$$;

revoke execute on function public.initialize_default_work_activities(uuid)
from public, anon, authenticated;
grant execute on function public.initialize_default_work_activities(uuid)
to authenticated;

-- Default privileges remain deny-by-default. This migration creates no new
-- tables or sequences and does not broaden future object privileges.
