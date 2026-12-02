-- Use rollback-only fixtures to exercise the regular authenticated data API policies.
begin;

create function pg_temp.actor(id uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', id::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', id, 'role', 'authenticated')::text, true);
end $$;

create function pg_temp.assert(ok boolean, message text) returns void language plpgsql as $$
begin
  if ok is distinct from true then raise exception 'FAIL: %', message; end if;
end $$;

create function pg_temp.denied(statement text) returns void language plpgsql as $$
declare changed int;
begin
  begin
    execute statement;
    get diagnostics changed = row_count;
    if changed = 0 then return; end if;
  exception when insufficient_privilege then return;
  end;
  raise exception 'FAIL: unauthorized attendance write: %', statement;
end $$;

do $$
declare
  owner_id uuid := gen_random_uuid();
  employee_id uuid := gen_random_uuid();
  org uuid := gen_random_uuid();
  site uuid := gen_random_uuid();
  other_site uuid := gen_random_uuid();
  day date := (now() at time zone 'Asia/Kolkata')::date;
  first_person uuid;
  second_person uuid;
  other_person uuid;
  first_mark uuid;
  old_mark uuid;
  other_mark uuid;
  configured_mark uuid;
  configured_same_day uuid;
begin
  insert into auth.users(instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    select '00000000-0000-0000-0000-000000000000', id, 'authenticated', 'authenticated', id || '@example.invalid', '', now(),
      '{"provider":"email","providers":["email"]}', jsonb_build_object('full_name', 'Attendance QA', 'username', 'qa_'||substr(id::text,1,8)), now(), now()
    from (values (owner_id), (employee_id)) users(id);
  insert into public.organizations(id, name, created_by) values(org, 'Individual attendance QA', owner_id);
  insert into public.organization_memberships(organization_id, profile_id, role, status, approved_at, approved_by)
    values(org, owner_id, 'super_admin', 'approved', now(), owner_id), (org, employee_id, 'employee', 'approved', now(), owner_id);
  insert into public.projects(id, organization_id, name, site_name, location, start_date, created_by)
    values(site, org, 'Attendance QA', 'Attendance QA', 'QA', day-14, owner_id),
          (other_site, org, 'Other attendance QA', 'Other QA', 'QA', day-14, owner_id);
  perform pg_temp.actor(owner_id);
  insert into public.project_memberships(organization_id, project_id, profile_id, status, granted_by, tracking_view_metric_ids, tracking_metric_ids)
    values(org, site, employee_id, 'active', owner_id, array['attendance'], array[]::text[]);
  insert into public.technical_employees(organization_id, project_id, name, designation)
    values(org, site, 'QA First person', 'Engineer') returning id into first_person;
  insert into public.technical_employees(organization_id, project_id, name, designation)
    values(org, site, 'QA Second person', 'Engineer') returning id into second_person;
  insert into public.technical_employees(organization_id, project_id, name, designation)
    values(org, other_site, 'QA Other person', 'Engineer') returning id into other_person;
  insert into public.technical_attendance(organization_id, project_id, employee_id, record_date, status, notes)
    values(org, site, first_person, day, 'present', 'First note') returning id into first_mark;
  insert into public.technical_attendance(organization_id, project_id, employee_id, record_date, status, notes)
    values(org, site, second_person, day, 'present', 'Keep second note');
  insert into public.technical_attendance(organization_id, project_id, employee_id, record_date, status)
    values(org, site, first_person, day-3, 'present') returning id into old_mark;
  insert into public.technical_attendance(organization_id, project_id, employee_id, record_date, status)
    values(org, other_site, other_person, day, 'present') returning id into other_mark;
  insert into public.default_tracking_entries(organization_id, project_id, metric_id, definition, field_values, record_date)
    values(org, site, 'attendance', private.default_template_snapshot(site, 'attendance'),
      jsonb_build_object('date', (day-1)::text, 'employeeId', second_person::text, 'status', 'Present', 'notes', 'Configured mark'), day-1)
    returning id into configured_mark;
  insert into public.default_tracking_entries(organization_id, project_id, metric_id, definition, field_values, record_date)
    values(org, site, 'attendance', private.default_template_snapshot(site, 'attendance'),
      jsonb_build_object('date', day::text, 'employeeId', first_person::text, 'status', 'Present', 'notes', 'Keep configured mark'), day)
    returning id into configured_same_day;
  perform set_config('qa.owner', owner_id::text, true);
  perform set_config('qa.employee', employee_id::text, true);
  perform set_config('qa.site', site::text, true);
  perform set_config('qa.other_site', other_site::text, true);
  perform set_config('qa.first_mark', first_mark::text, true);
  perform set_config('qa.old_mark', old_mark::text, true);
  perform set_config('qa.other_mark', other_mark::text, true);
  perform set_config('qa.configured', configured_mark::text, true);
  perform set_config('qa.configured_same_day', configured_same_day::text, true);
end $$;

set local role authenticated;
do $$
declare
  owner_id uuid := current_setting('qa.owner')::uuid;
  employee_id uuid := current_setting('qa.employee')::uuid;
  site uuid := current_setting('qa.site')::uuid;
  other_site uuid := current_setting('qa.other_site')::uuid;
  first_mark uuid := current_setting('qa.first_mark')::uuid;
  old_mark uuid := current_setting('qa.old_mark')::uuid;
  other_mark uuid := current_setting('qa.other_mark')::uuid;
  configured uuid := current_setting('qa.configured')::uuid;
  day date := (now() at time zone 'Asia/Kolkata')::date;
  revision text;
  changed int;
begin
  perform pg_temp.actor(employee_id);
  perform pg_temp.assert((select notes = 'First note' from public.technical_attendance where id = first_mark), 'view-only employee can read their site mark');
  revision := public.read_technical_attendance_day(site, day)->>'revision';
  perform pg_temp.denied(format('update public.technical_attendance set status=''absent'' where id=%L', first_mark));
  perform pg_temp.denied(format('select public.delete_technical_attendance_mark(%L,%L)', site, first_mark));
  perform pg_temp.denied(format('select public.clear_technical_attendance_day(%L,%L,%L,gen_random_uuid())', site, day, revision));
  perform pg_temp.denied(format('delete from public.default_tracking_entries where id=%L', configured));

  perform pg_temp.actor(owner_id);
  update public.project_memberships set tracking_metric_ids = array['attendance'] where project_id = site and profile_id = employee_id;
  perform pg_temp.actor(employee_id);
  perform pg_temp.denied(format('update public.technical_attendance set record_date=record_date-1 where id=%L', first_mark));
  perform pg_temp.denied(format('update public.technical_attendance set notes=''wrong site'' where id=%L', other_mark));
  perform pg_temp.denied(format('update public.technical_attendance set notes=''too late'' where id=%L', old_mark));
  perform pg_temp.denied(format('select public.delete_technical_attendance_mark(%L,%L)', site, old_mark));
  perform pg_temp.denied(format('select public.clear_technical_attendance_day(%L,%L,%L,gen_random_uuid())', other_site, day, revision));
  perform pg_temp.denied(format('select public.clear_technical_attendance_day(%L,%L,%L,gen_random_uuid())', site, day-3,
    public.read_technical_attendance_day(site, day-3)->>'revision'));
  perform pg_temp.assert(exists(select 1 from public.technical_attendance where id=old_mark), 'locked historical mark survives rejected clear');
  update public.technical_attendance set status='absent', notes='Corrected mark' where id=first_mark;
  perform pg_temp.assert((select status='absent' and notes='Corrected mark' from public.technical_attendance where id=first_mark), 'authorized correction persists');
  delete from public.default_tracking_entries where id=configured and project_id=site and metric_id='attendance';
  get diagnostics changed = row_count;
  perform pg_temp.assert(changed=1, 'authorized employee can remove the specific saved configured mark');
  perform public.delete_technical_attendance_mark(site, first_mark);
  perform pg_temp.assert(not exists(select 1 from public.technical_attendance where id=first_mark), 'authorized employee can remove the specific original mark');
  perform pg_temp.assert(not has_table_privilege('authenticated','public.technical_attendance','DELETE'),
    'direct deletion is closed even for an authorized employee');

  perform pg_temp.actor(owner_id);
  perform pg_temp.assert((select count(*) from public.technical_attendance where project_id=site and notes='Keep second note')=1, 'other mark on the day remains');
  begin
    perform public.clear_technical_attendance_day(other_site, day, public.read_technical_attendance_day(site, day)->>'revision', gen_random_uuid());
    raise exception 'FAIL: another site’s revision could be used to clear attendance';
  exception when sqlstate 'PT409' then null;
  end;
  perform pg_temp.assert((select status='present' from public.technical_attendance where id=other_mark), 'other site remains unchanged');
  perform public.clear_technical_attendance_day(site, day, public.read_technical_attendance_day(site, day)->>'revision', gen_random_uuid());
  perform pg_temp.assert(not exists(select 1 from public.technical_attendance where project_id=site and record_date=day), 'standard marks for the selected day are cleared');
  perform pg_temp.assert(exists(select 1 from public.technical_attendance where id=old_mark), 'other dates remain unchanged');
  perform pg_temp.assert(exists(select 1 from public.default_tracking_entries where id=current_setting('qa.configured_same_day')::uuid),
    'configured marks on the selected day remain unchanged');
  perform pg_temp.assert(exists(select 1 from public.technical_attendance where id=other_mark), 'other sites remain unchanged');
end $$;

reset role;
insert into public.project_completions(project_id, organization_id, completed_by, payment_mode)
select id, organization_id, created_by, 'test' from public.projects where id=current_setting('qa.site')::uuid;
update public.projects set status='completed'  where id=current_setting('qa.site')::uuid;
set local role authenticated;
select pg_temp.denied(format('update public.technical_attendance set notes=''completed'' where id=%L',current_setting('qa.old_mark')));
select pg_temp.denied(format('select public.clear_technical_attendance_day(%L,%L,%L,gen_random_uuid())',
  current_setting('qa.site'), (now() at time zone 'Asia/Kolkata')::date,
  public.read_technical_attendance_day(current_setting('qa.site')::uuid, (now() at time zone 'Asia/Kolkata')::date)->>'revision'));
reset role;
rollback;
select 'PASS: attendance clear and individual corrections respect site, tracking grants, work date and lifecycle';
