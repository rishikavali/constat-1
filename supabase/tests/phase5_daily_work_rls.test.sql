begin;

create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(35);

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  (
    '00000000-0000-0000-0000-000000000000',
    '51000000-0000-0000-0000-000000000001',
    'authenticated', 'authenticated', 'phase5-alpha@example.test', '', now(),
    '{"provider":"email","providers":["email"]}',
    '{"full_name":"Phase Five Alpha","username":"phase5_alpha"}', now(), now()
  ),
  (
    '00000000-0000-0000-0000-000000000000',
    '51000000-0000-0000-0000-000000000002',
    'authenticated', 'authenticated', 'phase5-bravo@example.test', '', now(),
    '{"provider":"email","providers":["email"]}',
    '{"full_name":"Phase Five Bravo","username":"phase5_bravo"}', now(), now()
  ),
  (
    '00000000-0000-0000-0000-000000000000',
    '51000000-0000-0000-0000-000000000003',
    'authenticated', 'authenticated', 'phase5-employee@example.test', '', now(),
    '{"provider":"email","providers":["email"]}',
    '{"full_name":"Phase Five Employee","username":"phase5_employee"}', now(), now()
  );

insert into public.organizations (id, name) values
  ('52000000-0000-0000-0000-000000000001', 'Phase Five Alpha'),
  ('52000000-0000-0000-0000-000000000002', 'Phase Five Bravo');

insert into public.organization_memberships (
  organization_id, profile_id, role, status, approved_at, approved_by
) values
  (
    '52000000-0000-0000-0000-000000000001',
    '51000000-0000-0000-0000-000000000001',
    'super_admin', 'approved', now(), '51000000-0000-0000-0000-000000000001'
  ),
  (
    '52000000-0000-0000-0000-000000000002',
    '51000000-0000-0000-0000-000000000002',
    'super_admin', 'approved', now(), '51000000-0000-0000-0000-000000000002'
  ),
  (
    '52000000-0000-0000-0000-000000000001',
    '51000000-0000-0000-0000-000000000003',
    'employee', 'approved', now(), '51000000-0000-0000-0000-000000000001'
  );

insert into public.projects (
  id, organization_id, name, site_name, location, start_date
) values
  (
    '53000000-0000-0000-0000-000000000001',
    '52000000-0000-0000-0000-000000000001',
    'Alpha Bridge', 'North bank', 'Pune', current_date
  ),
  (
    '53000000-0000-0000-0000-000000000002',
    '52000000-0000-0000-0000-000000000001',
    'Alpha Road', 'East section', 'Pune', current_date
  ),
  (
    '53000000-0000-0000-0000-000000000003',
    '52000000-0000-0000-0000-000000000002',
    'Bravo Canal', 'West section', 'Surat', current_date
  );

insert into public.project_memberships (
  organization_id, project_id, profile_id, status, granted_by
) values (
  '52000000-0000-0000-0000-000000000001',
  '53000000-0000-0000-0000-000000000001',
  '51000000-0000-0000-0000-000000000003',
  'active',
  '51000000-0000-0000-0000-000000000001'
);

select ok(
  (select relrowsecurity from pg_class where oid = 'public.work_activities'::regclass),
  'work activities have RLS enabled'
);
select ok(
  (select relrowsecurity from pg_class where oid = 'public.work_logs'::regclass),
  'work logs have RLS enabled'
);
select ok(
  not has_table_privilege('anon', 'public.work_activities', 'select'),
  'anonymous users cannot read work activities'
);
select ok(
  not has_table_privilege('anon', 'public.work_logs', 'select'),
  'anonymous users cannot read work logs'
);

select set_config('request.jwt.claim.sub', '51000000-0000-0000-0000-000000000001', true);
select set_config('request.jwt.claims', '{"sub":"51000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
set local role authenticated;

select lives_ok(
  $$select public.initialize_default_work_activities('53000000-0000-0000-0000-000000000001')$$,
  'Super Admin can initialize default work activities'
);
select is(
  (select count(*) from public.work_activities),
  2::bigint,
  'default initialization creates exactly Earthwork and Blasting'
);
select lives_ok(
  $$select public.initialize_default_work_activities('53000000-0000-0000-0000-000000000001')$$,
  'default initialization is safe to retry'
);
select is(
  (select count(*) from public.work_activities),
  2::bigint,
  'retrying default initialization is idempotent'
);
reset role;
select is(
  (select count(*) from public.account_categories where project_id in (
    '53000000-0000-0000-0000-000000000001',
    '53000000-0000-0000-0000-000000000002',
    '53000000-0000-0000-0000-000000000003')),
  0::bigint,
  'work initialization does not create account defaults'
);
set local role authenticated;
select lives_ok(
  $$insert into public.work_activities (
      id, organization_id, project_id, name, default_unit
    ) values (
      '54000000-0000-0000-0000-000000000001',
      '52000000-0000-0000-0000-000000000001',
      '53000000-0000-0000-0000-000000000002',
      'Paving', 'm²'
    )$$,
  'Super Admin can configure another project in their company'
);
select throws_ok(
  $$select public.initialize_default_work_activities('53000000-0000-0000-0000-000000000003')$$,
  '42501',
  'Only a Super Admin can initialize work activities.',
  'Super Admin cannot initialize another company project'
);
reset role;

select set_config('request.jwt.claim.sub', '51000000-0000-0000-0000-000000000003', true);
select set_config('request.jwt.claims', '{"sub":"51000000-0000-0000-0000-000000000003","role":"authenticated"}', true);
set local role authenticated;

select throws_ok(
  $$select public.initialize_default_work_activities('53000000-0000-0000-0000-000000000001')$$,
  '42501',
  'Only a Super Admin can initialize work activities.',
  'employee cannot initialize work configuration'
);
select is(
  (select count(*) from public.work_activities),
  2::bigint,
  'employee sees activity configuration only for the assigned project'
);
select throws_ok(
  $$insert into public.work_activities (
      organization_id, project_id, name
    ) values (
      '52000000-0000-0000-0000-000000000001',
      '53000000-0000-0000-0000-000000000001',
      'Employee activity'
    )$$,
  '42501',
  'new row violates row-level security policy for table "work_activities"',
  'employee cannot create activity configuration'
);
select lives_ok(
  $$insert into public.work_logs (
      id, organization_id, project_id, activity_id, record_date,
      location, quantity, unit, description, status
    ) select
      '55000000-0000-0000-0000-000000000001',
      organization_id, project_id, id, current_date,
      'Pier A', 12.5, 'm³', 'Excavation completed', 'completed'
    from public.work_activities where name = 'Earthwork'$$,
  'employee can record Daily Work in an assigned project'
);
select is(
  (select project_id from public.work_logs where id = '55000000-0000-0000-0000-000000000001'),
  '53000000-0000-0000-0000-000000000001'::uuid,
  'new work stays in the selected project'
);
select throws_ok(
  $$insert into public.work_logs (
      organization_id, project_id, activity_id, record_date, description, status
    ) values (
      '52000000-0000-0000-0000-000000000001',
      '53000000-0000-0000-0000-000000000002',
      '54000000-0000-0000-0000-000000000001',
      current_date, 'Unauthorized paving', 'started'
    )$$,
  '42501',
  'new row violates row-level security policy for table "work_logs"',
  'employee cannot record work in an unassigned project'
);
select throws_ok(
  $$insert into public.work_logs (
      organization_id, project_id, activity_id, record_date, description, status
    ) select
      '52000000-0000-0000-0000-000000000002',
      project_id, id, current_date, 'Manipulated company', 'started'
    from public.work_activities where name = 'Earthwork'$$,
  '23503',
  'insert or update on table "work_logs" violates foreign key constraint "work_logs_project_fk"',
  'composite project ownership rejects a manipulated company ID'
);
select throws_ok(
  $$insert into public.work_logs (
      organization_id, project_id, activity_id, record_date, description, status
    ) values (
      '52000000-0000-0000-0000-000000000001',
      '53000000-0000-0000-0000-000000000001',
      '54000000-0000-0000-0000-000000000001',
      current_date, 'Manipulated activity', 'started'
    )$$,
  '23503',
  'insert or update on table "work_logs" violates foreign key constraint "work_logs_activity_fk"',
  'activity IDs cannot be reused across projects'
);
select throws_ok(
  $$insert into public.work_logs (
      organization_id, project_id, activity_id, record_date, description, status
    ) select organization_id, project_id, id, current_date, '   ', 'started'
    from public.work_activities where name = 'Earthwork'$$,
  '23514',
  'new row for relation "work_logs" violates check constraint "work_logs_description_check"',
  'database validation rejects a blank description'
);
select throws_ok(
  $$insert into public.work_logs (
      organization_id, project_id, activity_id, record_date,
      quantity, description, status
    ) select organization_id, project_id, id, current_date,
      4, 'Missing unit', 'ongoing'
    from public.work_activities where name = 'Earthwork'$$,
  '23514',
  'new row for relation "work_logs" violates check constraint "work_logs_unit_check"',
  'database validation requires a unit for measured work'
);
select lives_ok(
  $$update public.work_logs
    set description = 'Excavation checked and corrected', status = 'ongoing'
    where id = '55000000-0000-0000-0000-000000000001'$$,
  'employee can correct a work entry in an assigned project'
);
select is(
  (select status from public.work_logs where id = '55000000-0000-0000-0000-000000000001'),
  'ongoing'::public.work_status,
  'the employee correction persists'
);
select throws_ok(
  $$update public.work_logs
    set project_id = '53000000-0000-0000-0000-000000000002'
    where id = '55000000-0000-0000-0000-000000000001'$$,
  'P0001',
  'A project record cannot be moved to another project.',
  'payload manipulation cannot move a work entry to another project'
);
select lives_ok(
  $$delete from public.work_logs
    where id = '55000000-0000-0000-0000-000000000001'$$,
  'employee can delete an authorized work entry'
);
reset role;

select set_config('request.jwt.claim.sub', '51000000-0000-0000-0000-000000000001', true);
select set_config('request.jwt.claims', '{"sub":"51000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
set local role authenticated;

select lives_ok(
  $$insert into public.work_logs (
      id, organization_id, project_id, activity_id, record_date,
      description, status
    ) select
      '55000000-0000-0000-0000-000000000002',
      organization_id, project_id, id, current_date,
      'Blasting preparation', 'started'
    from public.work_activities where name = 'Blasting'$$,
  'Super Admin can record work'
);
select throws_ok(
  $$delete from public.work_activities where name = 'Blasting'$$,
  '23503',
  'update or delete on table "work_activities" violates foreign key constraint "work_logs_activity_fk" on table "work_logs"',
  'an activity referenced by work history cannot be deleted'
);
select lives_ok(
  $$update public.work_activities set status = 'inactive' where name = 'Blasting'$$,
  'a referenced activity can be deactivated without erasing history'
);
select lives_ok(
  $$insert into public.work_activities (
      id, organization_id, project_id, name
    ) values (
      '54000000-0000-0000-0000-000000000002',
      '52000000-0000-0000-0000-000000000001',
      '53000000-0000-0000-0000-000000000001',
      'Unused activity'
    )$$,
  'Super Admin can add a custom activity'
);
select lives_ok(
  $$delete from public.work_activities
    where id = '54000000-0000-0000-0000-000000000002'$$,
  'an unused activity can be deleted'
);
select is(
  (select count(*) from public.work_logs),
  1::bigint,
  'company owner sees only work in their own company'
);
reset role;

select set_config('request.jwt.claim.sub', '51000000-0000-0000-0000-000000000003', true);
select set_config('request.jwt.claims', '{"sub":"51000000-0000-0000-0000-000000000003","role":"authenticated"}', true);
set local role authenticated;
select is(
  (select count(*) from public.work_logs),
  1::bigint,
  'employee sees work only in the assigned project'
);
select is(
  (select count(*) from public.work_activities where project_id = '53000000-0000-0000-0000-000000000002'),
  0::bigint,
  'employee cannot see activity configuration in an unassigned project'
);
reset role;

select ok(
  (
    select count(*) >= 8
    from public.audit_events
    where table_name in ('work_activities', 'work_logs')
      and organization_id = '52000000-0000-0000-0000-000000000001'
  ),
  'Daily Work configuration and record mutations are captured in audit history'
);
select is(
  (
    select count(*)
    from public.work_activities
    where name in ('Earthwork', 'Blasting')
      and project_id = '53000000-0000-0000-0000-000000000001'
  ),
  2::bigint,
  'default activities remain project isolated after all mutations'
);

select * from finish();
rollback;
