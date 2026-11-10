-- New snapshots use the shorter built-in name. Existing site overrides and
-- historical record definitions retain their saved names.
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
         'name',case metric when 'diesel' then 'Diesel Log' when 'daily-machinery-usage' then 'Machinery Usage' when 'machinery' then 'Machinery'
           when 'employees' then 'Technical Employees' when 'non-technical-employees' then 'Non-Technical Employees'
           when 'attendance' then 'Daily Attendance' when 'labour' then 'Labour Count / Day'
           when 'steel' then 'Steel' when 'cement' then 'Cement' when 'fine-aggregate' then 'Fine Aggregate'
           when 'coarse-aggregate' then 'Coarse Aggregate' when 'stores' then 'Stores'
           when 'work-log' then 'Work Log' when 'daily-work-notes' then 'Work Diary'
           when 'work' then 'Daily Work' when 'accounts' then 'Daily Expenses'
           when 'issues' then 'Reports / Issues' end,
         'description',private.default_tracking_catalog()->metric->>'description',
         'group',case when metric in ('machinery','diesel','daily-machinery-usage') then 'Machinery'
           when metric in ('employees','non-technical-employees','attendance','labour') then 'Attendance'
           when metric in ('steel','cement','fine-aggregate','coarse-aggregate') then 'Materials'
           when metric='accounts' then 'Accounts' when metric in ('work','work-log','daily-work-notes') then 'Daily Work'
           else 'Site Operations' end,
         'parameters',private.default_tracking_catalog()->metric->'parameters')) as template) source;
$$;
