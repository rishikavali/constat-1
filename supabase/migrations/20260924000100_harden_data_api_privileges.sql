-- Harden the Data API boundary for the application tables created in Phase 1.
--
-- Staging was created with automatic table exposure disabled, but its default
-- ACL still includes non-DML table privileges such as TRUNCATE. RLS does not
-- protect TRUNCATE, so rebuild the browser-facing grants from an empty base.

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'profiles',
    'organizations',
    'organization_memberships',
    'projects',
    'project_memberships',
    'project_access_requests',
    'machines',
    'diesel_logs',
    'technical_employees',
    'technical_attendance',
    'labour_attendance',
    'material_transactions',
    'store_items',
    'store_usage',
    'work_activities',
    'work_logs',
    'account_categories',
    'account_entries',
    'site_issues',
    'concrete_consumption',
    'custom_tracking_definitions',
    'custom_tracking_entries',
    'audit_events'
  ] loop
    execute format(
      'revoke all privileges on table public.%I from anon, authenticated',
      table_name
    );

    -- The service role is server-only and bypasses RLS. Keep its ordinary DML
    -- access explicit without changing Supabase-managed platform-role grants.
    execute format(
      'grant select, insert, update, delete on table public.%I to service_role',
      table_name
    );
  end loop;
end;
$$;

-- Workspace hydration. Mutations on these records are performed by the two
-- narrowly scoped onboarding RPCs or are not implemented in the browser.
grant select on table
  public.profiles,
  public.organizations,
  public.organization_memberships,
  public.projects,
  public.project_memberships,
  public.machines
to authenticated;

-- Current authenticated browser writes: project creation and assignment, plus
-- the complete Machinery workflow. All other operational modules remain local.
grant insert on table
  public.projects,
  public.project_memberships,
  public.machines
to authenticated;

grant update on table
  public.project_memberships,
  public.machines
to authenticated;

grant delete on table public.machines to authenticated;

-- RLS policies call these helpers directly. Integrity and trigger functions,
-- including can_request_project(), are not browser-executable.
revoke execute on all functions in schema private from anon, authenticated;
grant execute on function private.is_organization_member(uuid) to authenticated;
grant execute on function private.is_organization_admin(uuid) to authenticated;
grant execute on function private.can_manage_organization(uuid) to authenticated;
grant execute on function private.can_access_project(uuid) to authenticated;
grant execute on function private.is_project_admin(uuid) to authenticated;
grant execute on function private.can_view_profile(uuid) to authenticated;

revoke execute on function public.ensure_my_profile() from anon, authenticated;
revoke execute on function public.create_organization_with_owner(text)
from anon, authenticated;
grant execute on function public.ensure_my_profile() to authenticated;
grant execute on function public.create_organization_with_owner(text)
to authenticated;

-- Objects created by future migrations stay unavailable until the migration
-- that introduces their browser workflow grants the exact required access.
-- service_role and Supabase-managed internal roles are deliberately untouched.
alter default privileges for role postgres in schema public
  revoke all privileges on tables from anon, authenticated;

alter default privileges for role postgres in schema public
  revoke all privileges on sequences from anon, authenticated;

alter default privileges for role postgres in schema public
  revoke execute on functions from public, anon, authenticated;

alter default privileges for role postgres in schema private
  revoke execute on functions from public, anon, authenticated;
