set local lock_timeout = '5s';

-- A whole-sheet grant covers definitions created later. Existing per-item
-- and Store Inventory/Usage grants keep their meaning until explicitly edited.
create function private.is_work_sheet_metric(site uuid, metric text) returns boolean
language sql stable set search_path='' as $$
  select metric = 'work-log' or exists (
    select 1 from public.custom_tracking_definitions d
    where d.project_id = site
      and d.id = case when left(metric, 7) = 'custom:'
        and pg_input_is_valid(substring(metric from 8), 'uuid')
        then substring(metric from 8)::uuid end
      and metric = 'custom:' || d.id::text
      and d.parameters @> '[{"id":"work_sheet_quantity","dataType":"number"},
        {"id":"work_sheet_remarks","dataType":"text"},
        {"id":"work_sheet_removed","dataType":"yes_no"}]'::jsonb
  );
$$;
revoke all on function private.is_work_sheet_metric(uuid,text) from public,anon,authenticated;

create or replace function private.validate_employee_tracking_access() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  metric text;
  previous_view text[] := '{}';
  previous_edit text[] := '{}';
begin
  if tg_op = 'UPDATE' then
    previous_view := old.tracking_view_metric_ids;
    previous_edit := old.tracking_metric_ids;
  end if;
  if tg_op = 'INSERT' and cardinality(new.tracking_metric_ids) = 0 and cardinality(new.tracking_view_metric_ids) = 0 then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.tracking_metric_ids = previous_edit and new.tracking_view_metric_ids = previous_view then
    return new;
  end if;
  if not private.is_project_admin(new.project_id) then
    raise exception 'Only the company Super Admin can change tracking access for an editable site.' using errcode = '42501';
  end if;
  if not exists(select 1 from public.organization_memberships where organization_id = new.organization_id
    and profile_id = new.profile_id and role = 'employee' and status = 'approved') then
    raise exception 'Choose an approved Employee in this company.' using errcode = '23514';
  end if;
  if cardinality(new.tracking_metric_ids) <> (select count(distinct v) from unnest(new.tracking_metric_ids) v)
    or cardinality(new.tracking_view_metric_ids) <> (select count(distinct v) from unnest(new.tracking_view_metric_ids) v)
    or not (new.tracking_metric_ids <@ new.tracking_view_metric_ids) then
    raise exception 'Tracking permissions cannot contain duplicate IDs; editing requires viewing access.' using errcode = '23514';
  end if;
  foreach metric in array new.tracking_view_metric_ids loop
    if metric = any(previous_view) then continue; end if;
    if metric not in ('store-items', 'work-sheet-all')
      and not (private.default_tracking_catalog() ? metric)
      and not exists(select 1 from public.custom_tracking_definitions
        where project_id = new.project_id and organization_id = new.organization_id and 'custom:' || id::text = metric) then
      raise exception 'Choose a tracking metric belonging to this site.' using errcode = '23514';
    end if;
  end loop;
  return new;
end;
$$;

create or replace function private.can_view_tracking_metric(site uuid, metric text) returns boolean
language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and private.can_access_project(site)
    and (
      exists (
        select 1 from public.projects p
        where p.id = site and private.is_organization_admin(p.organization_id)
      )
      or exists (
        select 1 from public.project_memberships m
        join public.organization_memberships o
          on o.organization_id = m.organization_id and o.profile_id = m.profile_id
        where m.project_id = site and m.profile_id = auth.uid()
          and m.status = 'active' and o.role = 'employee' and o.status = 'approved'
          and (
            metric = any(m.tracking_view_metric_ids)
            or case when 'work-sheet-all' = any(m.tracking_view_metric_ids)
              then private.is_work_sheet_metric(site, metric) else false end
          )
      )
    );
$$;

create or replace function private.can_enter_tracking_metric(site uuid, metric text) returns boolean
language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and private.can_access_project(site) and private.billing_project_covered(site)
    and exists(select 1 from public.projects where id = site and status <> 'completed')
    and (
      private.is_project_admin(site)
      or exists (
        select 1 from public.project_memberships m
        join public.organization_memberships o
          on o.organization_id = m.organization_id and o.profile_id = m.profile_id
        where m.project_id = site and m.profile_id = auth.uid()
          and m.status = 'active' and o.role = 'employee' and o.status = 'approved'
          and case when 'work-sheet-all' = any(m.tracking_view_metric_ids) then
            case when private.is_work_sheet_metric(site, metric)
              then 'work-sheet-all' = any(m.tracking_metric_ids)
              else metric = any(m.tracking_metric_ids) end
          else metric = any(m.tracking_metric_ids) end
      )
    );
$$;
