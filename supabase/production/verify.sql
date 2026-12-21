-- Runs instead of the staging lifecycle installer on a fresh production project.
-- Employee onboarding predates opt-in service-role DML. The Data API grant
-- contract expects these four permissions without table maintenance rights.
grant select, insert, update, delete on public.employee_invitations to service_role;

-- Two historical ALL grants include privileges that the backend never uses.
revoke truncate, references, trigger, maintain on public.project_completions,
  public.site_deletions from service_role;

do $$
begin
  if private.payment_mode() is distinct from 'live'
    or public.authorize_site_lifecycle_worker('invalid') is distinct from false
    or to_regclass('cron.job') is not null
    or exists (select 1 from vault.secrets where name in
      ('constat_lifecycle_worker', 'constat_staging_website_origin'))
    or (select count(*) from pg_constraint
        where connamespace='public'::regnamespace and conname='production_no_test_data'
          and convalidated) <> 7 then
    raise exception 'Production isolation check failed';
  end if;
  if exists (select 1 from pg_class where relnamespace='public'::regnamespace
      and relkind in ('r','p') and (not relrowsecurity
        or has_table_privilege('anon', oid, 'select,insert,update,delete,truncate,references,trigger,maintain')
        or has_table_privilege('authenticated', oid, 'truncate,references,trigger,maintain')
        or has_table_privilege('service_role', oid, 'truncate,references,trigger,maintain'))) then
    raise exception 'Unexpected app table permissions';
  end if;
  -- Supabase's ensure_rls DDL event trigger is not a callable Data API RPC.
  if exists (select 1 from pg_proc p where pronamespace='public'::regnamespace
      and has_function_privilege('anon', p.oid, 'execute')
      and not (proname='rls_auto_enable' and prorettype='event_trigger'::regtype
        and exists (select 1 from pg_event_trigger e where e.evtfoid=p.oid
          and e.evtname='ensure_rls' and e.evtevent='ddl_command_end')))
    or not has_function_privilege('authenticated','public.ensure_my_profile()','execute')
    or has_function_privilege('authenticated','public.create_organization_with_owner(text)','execute')
    or not has_function_privilege('service_role','public.billing_runtime_mode()','execute')
    or exists (select 1 from unnest(array['profiles','organizations','organization_memberships',
      'projects','project_memberships']) t
      where not has_table_privilege('authenticated','public.' || t,'select')) then
    raise exception 'Unexpected app role grants';
  end if;
end $$;
