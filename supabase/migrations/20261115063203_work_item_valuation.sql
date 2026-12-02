-- Work valuation is deliberately separate from tracking definitions and entry
-- snapshots, which quantity-only employees may read directly.
alter table public.project_memberships
  add column view_work_values boolean not null default false;

create function private.guard_work_value_grant() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (tg_op = 'INSERT' and new.view_work_values)
    or (tg_op = 'UPDATE' and (new.view_work_values is distinct from old.view_work_values
      or (new.view_work_values and (new.project_id, new.organization_id, new.profile_id)
        is distinct from (old.project_id, old.organization_id, old.profile_id)))) then
    if not private.is_project_admin(new.project_id) then
      raise exception 'Only the site Super Admin can manage work valuation access.' using errcode = '42501';
    end if;
    if not exists(select 1 from public.organization_memberships m
      where m.organization_id = new.organization_id and m.profile_id = new.profile_id
        and m.role = 'employee' and m.status = 'approved') then
      raise exception 'Choose an approved Employee in this company.' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;
revoke all on function private.guard_work_value_grant() from public, anon, authenticated;
create trigger project_memberships_work_value_grant
  before insert or update on public.project_memberships
  for each row execute function private.guard_work_value_grant();

create function private.can_view_work_values(site uuid, work_item uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and private.can_access_project(site)
    and (exists(select 1 from public.projects p where p.id = site
      and private.is_organization_admin(p.organization_id))
      or (private.can_view_tracking_metric(site, 'custom:' || work_item::text)
        and exists(select 1 from public.project_memberships m
        join public.organization_memberships o
          on o.organization_id = m.organization_id and o.profile_id = m.profile_id
        where m.project_id = site and m.profile_id = auth.uid()
          and m.status = 'active' and m.view_work_values
          and o.role = 'employee' and o.status = 'approved')));
$$;
revoke all on function private.can_view_work_values(uuid, uuid) from public, anon;
grant execute on function private.can_view_work_values(uuid, uuid) to authenticated;

create table public.work_item_rate_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  project_id uuid not null,
  definition_id uuid not null,
  unit text not null check (length(btrim(unit)) between 1 and 50),
  rate numeric(24, 6) not null check (rate >= 0 and rate <= 1000000000000),
  effective_at timestamptz not null default clock_timestamp(),
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  constraint work_item_rate_definition_fk foreign key (organization_id, project_id, definition_id)
    references public.custom_tracking_definitions(organization_id, project_id, id) on delete cascade
);
create index work_item_rate_lookup on public.work_item_rate_events(definition_id, unit, effective_at desc);
alter table public.work_item_rate_events enable row level security;
create policy work_item_rate_read on public.work_item_rate_events for select to authenticated
  using (private.can_view_work_values(project_id, definition_id));
revoke all on table public.work_item_rate_events from public, anon, authenticated;
grant select on table public.work_item_rate_events to authenticated;
grant select, insert, update, delete on table public.work_item_rate_events to service_role;

create function public.set_work_item_rate(target_project_id uuid, work_item_id uuid, rate_unit text, rate_amount numeric)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare definition public.custom_tracking_definitions; saved public.work_item_rate_events;
begin
  if auth.uid() is null or not private.is_project_admin(target_project_id) then
    raise exception 'Only the site Super Admin can set work rates.' using errcode = '42501';
  end if;
  if rate_amount is null or rate_amount < 0 or rate_amount > 1000000000000
    or rate_unit is null or length(btrim(rate_unit)) not between 1 and 50 then
    raise exception 'Enter a valid work rate and unit.' using errcode = '23514';
  end if;
  select * into definition from public.custom_tracking_definitions
    where id = work_item_id and project_id = target_project_id and status = 'active' for update;
  if definition.id is null or not exists(select 1 from jsonb_array_elements(definition.parameters) p
      where p->>'id' = 'work_sheet_quantity' and p->>'dataType' = 'number')
    or not exists(select 1 from jsonb_array_elements(definition.parameters) p where p->>'id' = 'work_sheet_remarks')
    or not exists(select 1 from jsonb_array_elements(definition.parameters) p where p->>'id' = 'work_sheet_removed') then
    raise exception 'Choose an active Work Sheet item on this site.' using errcode = '23514';
  end if;
  if not exists(select 1 from jsonb_array_elements(definition.parameters) p
      where p->>'id' = 'work_sheet_quantity' and p->>'unit' = rate_unit)
    and not exists(select 1 from public.custom_tracking_entries e,
      lateral jsonb_array_elements(coalesce(e.definition_snapshot->'parameters', '[]'::jsonb)) p
      where e.definition_id = work_item_id and e.project_id = target_project_id
        and p->>'id' = 'work_sheet_quantity' and p->>'unit' = rate_unit) then
    raise exception 'The unit has no work quantities on this item.' using errcode = '23514';
  end if;
  insert into public.work_item_rate_events(organization_id, project_id, definition_id, unit, rate)
    values(definition.organization_id, target_project_id, work_item_id, rate_unit, rate_amount)
    returning * into saved;
  return to_jsonb(saved);
end $$;
revoke all on function public.set_work_item_rate(uuid, uuid, text, numeric) from public, anon;
grant execute on function public.set_work_item_rate(uuid, uuid, text, numeric) to authenticated;

-- The rate and tracker are created in one transaction. A failed rate insert
-- rolls back the tracker and sidebar placement as well.
create function public.create_work_item_with_rate(
  target_project_id uuid, metric_id uuid, metric_name text, metric_description text,
  metric_parameters jsonb, sidebar_group text, metric_status public.active_status,
  save_mode text, expected_updated_at timestamptz, expected_workspace_updated_at timestamptz,
  metric_role text, rate_unit text, rate_amount numeric
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare result jsonb; rate_event jsonb;
begin
  if save_mode <> 'create' or sidebar_group <> 'Daily Work' or metric_role <> 'activity' then
    raise exception 'Use the Work Sheet item creation flow.' using errcode = '23514';
  end if;
  result := public.save_tracking_metric_with_role(target_project_id, metric_id, metric_name,
    metric_description, metric_parameters, sidebar_group, metric_status, save_mode,
    expected_updated_at, expected_workspace_updated_at, metric_role);
  rate_event := public.set_work_item_rate(target_project_id, metric_id, rate_unit, rate_amount);
  return result || jsonb_build_object('rate_event', rate_event);
end $$;
revoke all on function public.create_work_item_with_rate(uuid, uuid, text, text, jsonb, text,
  public.active_status, text, timestamptz, timestamptz, text, text, numeric) from public, anon;
grant execute on function public.create_work_item_with_rate(uuid, uuid, text, text, jsonb, text,
  public.active_status, text, timestamptz, timestamptz, text, text, numeric) to authenticated;
