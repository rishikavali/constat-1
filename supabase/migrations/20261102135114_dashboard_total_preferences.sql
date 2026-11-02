-- Personal dashboard display choices. An empty array is an intentional choice;
-- absence of a row means all currently eligible totals are selected.
create table public.dashboard_total_preferences (
  profile_id uuid not null references public.profiles (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  selected_ids text[] not null default '{}',
  updated_at timestamptz not null default now(),
  primary key (profile_id, project_id),
  constraint dashboard_total_preferences_limit check (cardinality(selected_ids) <= 500)
);

alter table public.dashboard_total_preferences enable row level security;

create policy dashboard_total_preferences_select
on public.dashboard_total_preferences for select to authenticated
using (profile_id = (select auth.uid()) and private.can_access_project(project_id));

create policy dashboard_total_preferences_insert
on public.dashboard_total_preferences for insert to authenticated
with check (profile_id = (select auth.uid()) and private.can_access_project(project_id));

create policy dashboard_total_preferences_update
on public.dashboard_total_preferences for update to authenticated
using (profile_id = (select auth.uid()) and private.can_access_project(project_id))
with check (profile_id = (select auth.uid()) and private.can_access_project(project_id));

revoke all privileges on table public.dashboard_total_preferences from anon, authenticated;
grant select, insert, update on table public.dashboard_total_preferences to authenticated;
grant select, insert, update, delete on table public.dashboard_total_preferences to service_role;
