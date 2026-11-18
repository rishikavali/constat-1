-- Readable paid history must remain visible to an approved company Super Admin.
-- is_project_admin is a write entitlement and excludes expired/completed sites.
create or replace function private.can_view_tracking_metric(site uuid, metric text) returns boolean
language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and private.can_access_project(site)
   and (
     exists (
       select 1 from public.projects p
       where p.id=site and private.is_organization_admin(p.organization_id)
     )
     or exists (
       select 1 from public.project_memberships m
       join public.organization_memberships o
         on o.organization_id=m.organization_id and o.profile_id=m.profile_id
       where m.project_id=site and m.profile_id=auth.uid()
         and m.status='active' and o.role='employee' and o.status='approved'
         and metric=any(m.tracking_view_metric_ids)
     )
   );
$$;

revoke all on function private.can_view_tracking_metric(uuid,text) from public,anon;
grant execute on function private.can_view_tracking_metric(uuid,text) to authenticated;
