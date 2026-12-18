-- Synthetic local workspace and fixtures roll back together.
begin;
\ir fixtures/current-tracking-editor.psql
\ir fixtures/paid-workspaces.psql
select set_config('constat.test_site',p.id::text,true),
       set_config('constat.test_org',p.organization_id::text,true),
       set_config('request.jwt.claims',jsonb_build_object('sub',p.created_by,'role','authenticated')::text,true)
from public.projects p where p.name='Local QA primary site';
set local role authenticated;
do $$
declare
  site uuid:=current_setting('constat.test_site')::uuid;
  org uuid:=current_setting('constat.test_org')::uuid;
  config jsonb; original jsonb; extra jsonb; vals jsonb; saved jsonb;
  old_id uuid; new_id uuid; metric uuid:=gen_random_uuid();
  day date:=(now() at time zone 'Asia/Kolkata')::date;
  versioned_day date;
begin
  insert into public.project_tracking_workspaces(id,organization_id,project_id)
  values(site,org,site) on conflict(id) do nothing;
  original:=private.default_template_snapshot(site,'labour');
  select jsonb_agg(jsonb_build_object('id','extra-'||i,'name','Extra '||i,
    'dataType','number','unit','kg','required',true,'showOnDashboard',true) order by i)
    into extra from generate_series(1,47) i;
  select jsonb_object_agg('extra-'||i,'0') into vals from generate_series(1,20) i;
  config:=jsonb_set(original,'{parameters}',original->'parameters'||
    (select jsonb_agg(p order by n) from jsonb_array_elements(extra) with ordinality x(p,n) where n<=20));
  update public.project_tracking_workspaces set default_metric_overrides=
    (select coalesce(jsonb_agg(p),'[]') from jsonb_array_elements(default_metric_overrides) p where p->>'id'<>'labour')||jsonb_build_array(config)
    where project_id=site;
  while exists(select 1 from public.labour_attendance where project_id=site and record_date=day) loop day:=day-1;end loop;
  insert into public.labour_attendance(organization_id,project_id,record_date,labour_count,notes,tracking_values)
    values(org,site,day,0,'Field limit rollback fixture',vals) returning id,tracking_definition into old_id,saved;
  begin
    update public.labour_attendance set tracking_values=vals||'{"extra-21":"0"}' where id=old_id;
    raise exception 'Original workflow accepted 21 additional fields';
  exception when check_violation then null;end;
  config:=jsonb_set(original,'{parameters}',original->'parameters'||extra);
  update public.project_tracking_workspaces set default_metric_overrides=
    (select coalesce(jsonb_agg(p),'[]') from jsonb_array_elements(default_metric_overrides) p where p->>'id'<>'labour')||jsonb_build_array(config)
    where project_id=site;
  config:=private.default_template_snapshot(site,'labour');
  if jsonb_array_length(config->'parameters')<>50 then raise exception '50 fields not retained';end if;
  select jsonb_object_agg('extra-'||i,'0') into vals from generate_series(1,47) i;
  versioned_day:=day-1;
  insert into public.default_tracking_entries(organization_id,project_id,metric_id,definition,field_values,record_date)
    values(org,site,'labour',config,vals||jsonb_build_object('date',versioned_day::text,'count','0','notes','All 50'),versioned_day)
    returning id into new_id;
  if (select count(*) from public.default_tracking_entries e,jsonb_each(e.field_values) where e.id=new_id)<>50 then
    raise exception 'Versioned field values truncated';end if;
  update public.labour_attendance set notes='Historical edit after 50-field configuration' where id=old_id;
  if (select tracking_definition from public.labour_attendance where id=old_id)<>saved then raise exception 'Historical definition changed';end if;
  begin
    update public.project_tracking_workspaces set default_metric_overrides=jsonb_build_array(
      jsonb_set(config,'{parameters}',config->'parameters'||jsonb_build_array(
        (extra->0)||'{"id":"over-limit","name":"Over limit"}'))) where project_id=site;
    raise exception 'Template accepted 51 fields';
  exception when check_violation then null;end;
  select jsonb_agg(p order by n) into extra from jsonb_array_elements(extra) with ordinality x(p,n) where n<=20;
  perform pg_temp.save_metric(site,metric,'Field limit rollback fixture','',extra,'Materials');
  begin
    perform pg_temp.save_metric(site,metric,'Field limit rollback fixture','',
      extra||jsonb_build_array((extra->0)||'{"id":"over-limit","name":"Over limit"}'),'Materials');
    raise exception 'Custom metric accepted 21 fields';
  exception when check_violation then null;end;
end $$;
reset role;
rollback;
select true as passed,
  '20 additional original fields, 50 configurable fields, 20 custom fields, rejected overflows and preserved historical editing; all changes rolled back' as coverage;
