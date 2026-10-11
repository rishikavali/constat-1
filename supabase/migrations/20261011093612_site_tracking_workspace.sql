-- Workspace visibility is independent of operational records and entitlements.
-- No existing project or record is changed; absent settings use original defaults.
create table public.project_tracking_workspaces (
  id uuid primary key,
  organization_id uuid not null,
  project_id uuid not null unique,
  hidden_items text[] not null default '{}',
  custom_items jsonb not null default '[]',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.profiles(id),
  updated_by uuid references public.profiles(id),
  constraint tracking_workspace_site_identity check (id = project_id),
  constraint tracking_workspace_project foreign key (organization_id, project_id)
    references public.projects(organization_id, id) on delete cascade,
  constraint tracking_workspace_builtin_items check (hidden_items <@ array[
    'diesel','machinery','employees','attendance','labour','materials','inventory',
    'steel','concrete','stores','work','accounts','issues'
  ]::text[]),
  constraint tracking_workspace_custom_array check (jsonb_typeof(custom_items) = 'array')
);

create index project_tracking_workspaces_organization_project_idx on public.project_tracking_workspaces(organization_id, project_id);
create index project_tracking_workspaces_created_by_idx on public.project_tracking_workspaces(created_by);
create index project_tracking_workspaces_updated_by_idx on public.project_tracking_workspaces(updated_by);

create function private.validate_tracking_workspace()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and (new.id <> old.id or new.project_id <> old.project_id
    or new.organization_id <> old.organization_id) then
    raise exception 'Workspace settings cannot be moved to another site.' using errcode = '23514';
  end if;
  if cardinality(new.hidden_items) <> (select count(distinct item) from unnest(new.hidden_items) item)
    or jsonb_array_length(new.custom_items) > 200
    or jsonb_array_length(new.custom_items) <> (
      select count(distinct item->>'definitionId') from jsonb_array_elements(new.custom_items) item
    ) then
    raise exception 'Tracking items cannot be duplicated or empty.' using errcode = '23514';
  end if;
  if exists (
    select 1 from jsonb_array_elements(new.custom_items) item
    where item->>'group' is null or item->>'group' not in ('Machinery','Attendance','Materials','Site Operations')
      or not exists (
        select 1 from public.custom_tracking_definitions definition
        where definition.id = (item->>'definitionId')::uuid
          and definition.project_id = new.project_id
          and definition.organization_id = new.organization_id
      )
  ) then
    raise exception 'Choose a custom metric and group belonging to this site.' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function private.validate_tracking_workspace() from public, anon, authenticated;

create trigger project_tracking_workspaces_validate before insert or update
on public.project_tracking_workspaces for each row execute function private.validate_tracking_workspace();
create trigger project_tracking_workspaces_set_audit_fields before insert or update
on public.project_tracking_workspaces for each row execute function private.set_audit_fields();

alter table public.project_tracking_workspaces enable row level security;
revoke all on public.project_tracking_workspaces from anon, authenticated;
grant select, insert, update on public.project_tracking_workspaces to authenticated;
create policy project_tracking_workspaces_select on public.project_tracking_workspaces
for select to authenticated using (private.can_access_project(project_id));
create policy project_tracking_workspaces_insert on public.project_tracking_workspaces
for insert to authenticated with check (private.is_project_admin(project_id));
create policy project_tracking_workspaces_update on public.project_tracking_workspaces
for update to authenticated using (private.is_project_admin(project_id))
with check (private.is_project_admin(project_id));
