-- List records are editable only through an explicit site/metric edit grant.
-- Existing administration and entry guards remain in force.
set local lock_timeout = '5s';

-- Stores keeps one sidebar destination, but its Inventory list and Daily
-- usage have independent grants. Existing Stores viewers retain their prior
-- Inventory visibility; no employee gains an Inventory edit grant.
alter table public.project_memberships disable trigger employee_tracking_access_validation;
update public.project_memberships
  set tracking_view_metric_ids = array_append(tracking_view_metric_ids, 'store-items')
  where 'stores' = any(tracking_view_metric_ids)
    and not 'store-items' = any(tracking_view_metric_ids);
alter table public.project_memberships enable trigger employee_tracking_access_validation;

do $$ declare definition text; begin
  select pg_get_functiondef('private.validate_employee_tracking_access()'::regprocedure) into definition;
  if position('if not (private.default_tracking_catalog() ? metric) and not exists' in definition) = 0 then
    raise exception 'Review employee tracking grant validation before migrating';
  end if;
  execute replace(definition,
    'if not (private.default_tracking_catalog() ? metric) and not exists',
    'if metric <> ''store-items'' and not (private.default_tracking_catalog() ? metric) and not exists');
  select pg_get_functiondef('private.entry_metric_for_row(text,jsonb)'::regprocedure) into definition;
  if position('when ''store_items'' then ''stores''' in definition) = 0 then
    raise exception 'Review Store Inventory row authorization before migrating';
  end if;
  execute replace(definition, 'when ''store_items'' then ''stores''',
    'when ''store_items'' then ''store-items''');
end $$;

create policy machines_insert_employee on public.machines for insert to authenticated
  with check (private.can_enter_tracking_metric(project_id, 'machinery'));
create policy machines_update_employee on public.machines for update to authenticated
  using (private.can_enter_tracking_metric(project_id, 'machinery'))
  with check (private.can_enter_tracking_metric(project_id, 'machinery'));
create policy machines_delete_employee on public.machines for delete to authenticated
  using (private.can_enter_tracking_metric(project_id, 'machinery'));

create policy technical_employees_insert_employee on public.technical_employees for insert to authenticated
  with check (private.can_enter_tracking_metric(project_id,
    case when employee_type = 'non_technical' then 'non-technical-employees' else 'employees' end));
create policy technical_employees_update_employee on public.technical_employees for update to authenticated
  using (private.can_enter_tracking_metric(project_id,
    case when employee_type = 'non_technical' then 'non-technical-employees' else 'employees' end))
  with check (private.can_enter_tracking_metric(project_id,
    case when employee_type = 'non_technical' then 'non-technical-employees' else 'employees' end));
create policy technical_employees_delete_employee on public.technical_employees for delete to authenticated
  using (private.can_enter_tracking_metric(project_id,
    case when employee_type = 'non_technical' then 'non-technical-employees' else 'employees' end));

create policy store_items_insert_employee on public.store_items for insert to authenticated
  with check (private.can_enter_tracking_metric(project_id, 'store-items'));
create policy store_items_update_employee on public.store_items for update to authenticated
  using (private.can_enter_tracking_metric(project_id, 'store-items'))
  with check (private.can_enter_tracking_metric(project_id, 'store-items'));
create policy store_items_delete_employee on public.store_items for delete to authenticated
  using (private.can_enter_tracking_metric(project_id, 'store-items'));

drop policy default_tracking_entries_insert on public.default_tracking_entries;
create policy default_tracking_entries_insert on public.default_tracking_entries for insert to authenticated
  with check (private.can_access_project(project_id)
    and (metric_id not in ('machinery','employees','non-technical-employees')
      or private.can_enter_tracking_metric(project_id, metric_id))
    and organization_id = (select p.organization_id from public.projects p where p.id = project_id));
drop policy default_tracking_entries_update on public.default_tracking_entries;
create policy default_tracking_entries_update on public.default_tracking_entries for update to authenticated
  using (private.can_access_project(project_id)
    and (metric_id not in ('machinery','employees','non-technical-employees')
      or private.can_enter_tracking_metric(project_id, metric_id)))
  with check (private.can_access_project(project_id)
    and (metric_id not in ('machinery','employees','non-technical-employees')
      or private.can_enter_tracking_metric(project_id, metric_id))
    and organization_id = (select p.organization_id from public.projects p where p.id = project_id));

grant delete on public.default_tracking_entries to authenticated;
create policy default_tracking_entries_delete_list on public.default_tracking_entries for delete to authenticated
  using (metric_id in ('machinery','employees','non-technical-employees')
    and private.can_enter_tracking_metric(project_id, metric_id));
