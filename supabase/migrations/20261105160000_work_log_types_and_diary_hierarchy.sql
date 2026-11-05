-- The diary is the existing metric, not a second default group. Stored entry
-- definitions and metric IDs are deliberately untouched.
create or replace function private.default_template_snapshot(site uuid, metric text) returns jsonb
language sql stable security invoker set search_path='' as $$
 select (case when metric='daily-work-notes' then
   jsonb_set(jsonb_set(template, '{group}', '"Daily Work"'::jsonb), '{name}',
     case when template->>'name'='Daily Work Notes' then '"Work Diary"'::jsonb else template->'name' end)
   else template end) || jsonb_build_object('version',coalesce((select max((v->>'version')::integer)
     from public.project_tracking_workspaces w,jsonb_array_elements(w.default_metric_versions) v
     where w.project_id=site and v->>'id'=metric),1))
 from (select coalesce((select m from public.project_tracking_workspaces w,
       jsonb_array_elements(w.default_metric_overrides) m where w.project_id=site and m->>'id'=metric),
       jsonb_build_object('id',metric,
         'name',case metric when 'diesel' then 'Diesel Log' when 'machinery' then 'Machinery'
           when 'employees' then 'Technical Employees' when 'non-technical-employees' then 'Non-Technical Employees'
           when 'attendance' then 'Daily Attendance' when 'labour' then 'Labour Count / Day'
           when 'steel' then 'Steel' when 'cement' then 'Cement' when 'fine-aggregate' then 'Fine Aggregate'
           when 'coarse-aggregate' then 'Coarse Aggregate' when 'stores' then 'Stores'
           when 'work-log' then 'Work Log' when 'daily-work-notes' then 'Work Diary'
           when 'work' then 'Daily Work' when 'accounts' then 'Daily Expenses'
           when 'issues' then 'Reports / Issues' end,
         'description',private.default_tracking_catalog()->metric->>'description',
         'group',case when metric in ('machinery','diesel') then 'Machinery'
           when metric in ('employees','non-technical-employees','attendance','labour') then 'Attendance'
           when metric in ('steel','cement','fine-aggregate','coarse-aggregate') then 'Materials'
           when metric='accounts' then 'Accounts' when metric in ('work','work-log','daily-work-notes') then 'Daily Work'
           else 'Site Operations' end,
         'parameters',private.default_tracking_catalog()->metric->'parameters')) as template) source;
$$;

create table public.work_log_types (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id),
 project_id uuid not null references public.projects(id) on delete cascade,
 description text not null check (length(btrim(description)) between 1 and 2000),
 unit text not null check (length(btrim(unit)) between 1 and 80),
 sort_order integer not null default 0,
 active boolean not null default true,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(project_id,id)
);
create index work_log_types_site_order on public.work_log_types(project_id,sort_order,created_at);
alter table public.work_log_types enable row level security;
revoke all on public.work_log_types from public,anon,authenticated;
grant select,insert,update on public.work_log_types to authenticated;
create policy work_log_types_read on public.work_log_types for select to authenticated
 using (private.can_view_tracking_metric(project_id,'work-log'));
create policy work_log_types_insert on public.work_log_types for insert to authenticated
 with check (private.is_project_admin(project_id) and private.can_enter_tracking_metric(project_id,'work-log')
   and exists(select 1 from public.projects p where p.id=project_id and p.organization_id=organization_id and p.status<>'completed'));
create policy work_log_types_update on public.work_log_types for update to authenticated
 using (private.is_project_admin(project_id) and private.can_enter_tracking_metric(project_id,'work-log')
   and exists(select 1 from public.projects p where p.id=project_id and p.status<>'completed'))
 with check (private.is_project_admin(project_id) and private.can_enter_tracking_metric(project_id,'work-log')
   and exists(select 1 from public.projects p where p.id=project_id and p.organization_id=organization_id and p.status<>'completed'));

create function private.guard_work_log_type() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='UPDATE' and (new.id<>old.id or new.organization_id<>old.organization_id or new.project_id<>old.project_id
   or new.created_at<>old.created_at) then
   raise exception 'Work type identity and site cannot change.' using errcode='23514';
 end if;
 new.description:=btrim(new.description);
 new.unit:=btrim(new.unit);
 new.updated_at:=now();
 return new;
end $$;
create trigger work_log_types_guard before insert or update on public.work_log_types
 for each row execute function private.guard_work_log_type();

alter table public.default_tracking_entries add column work_type_id uuid;
alter table public.default_tracking_entries add column work_sheet_id uuid;
alter table public.default_tracking_entries add constraint work_type_only_on_work_log
 check ((work_type_id is null and work_sheet_id is null) or metric_id='work-log');
alter table public.default_tracking_entries add constraint work_log_type_same_site
 foreign key(project_id,work_type_id) references public.work_log_types(project_id,id);
create unique index work_log_one_type_per_day on public.default_tracking_entries(project_id,record_date,work_type_id)
 where metric_id='work-log' and work_type_id is not null;

create function private.guard_work_log_entry_type() returns trigger language plpgsql security invoker set search_path='' as $$
declare configured public.work_log_types;
begin
 if new.metric_id<>'work-log' then return new; end if;
 if tg_op='UPDATE' then
   if new.work_type_id is distinct from old.work_type_id then
     raise exception 'A saved work item cannot change its work type.' using errcode='23514';
   end if;
   if new.work_sheet_id is distinct from old.work_sheet_id then
     raise exception 'A saved work item cannot change its daily sheet.' using errcode='23514';
   end if;
   if new.field_values->>'description' is distinct from old.field_values->>'description'
     or new.field_values->>'unit' is distinct from old.field_values->>'unit' then
     raise exception 'Recorded work description and unit are historical and cannot change.' using errcode='23514';
   end if;
 elsif new.work_type_id is null or new.work_sheet_id is null then
   raise exception 'Choose a configured work type before recording quantities.' using errcode='23514';
 else
   if exists(select 1 from public.default_tracking_entries e where e.project_id=new.project_id
     and e.metric_id='work-log' and e.record_date=new.record_date
     and e.work_sheet_id is not null and e.work_sheet_id<>new.work_sheet_id) then
     raise exception 'A work sheet already exists for this date. Refresh and edit that sheet.' using errcode='23505';
   end if;
   select * into configured from public.work_log_types t where t.id=new.work_type_id and t.project_id=new.project_id and t.active;
   if not found or new.field_values->>'description' is distinct from configured.description
     or new.field_values->>'unit' is distinct from configured.unit then
     raise exception 'The work type changed. Reopen the entry form.' using errcode='23514';
   end if;
 end if;
 return new;
end $$;
create trigger work_log_entry_type_guard before insert or update on public.default_tracking_entries
 for each row execute function private.guard_work_log_entry_type();
revoke all on function private.guard_work_log_type(),private.guard_work_log_entry_type() from public,anon;
