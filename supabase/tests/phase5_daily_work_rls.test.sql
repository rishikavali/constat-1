begin;

create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(36);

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

select set_config('request.jwt.claims', '{"sub":"51000000-0000-0000-0000-000000000001","role":"authenticated"}', true);

insert into public.project_memberships (
  organization_id, project_id, profile_id, status, granted_by, tracking_view_metric_ids, tracking_metric_ids
) values (
  '52000000-0000-0000-0000-000000000001',
  '53000000-0000-0000-0000-000000000001',
  '51000000-0000-0000-0000-000000000003',
  'active',
  '51000000-0000-0000-0000-000000000001',
  array['work'], array['work']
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
-- Seed records from before retirement within this rollback-only fixture.
alter table public.work_logs disable trigger b_block_earlier_daily_work_insert;
insert into public.work_logs (
  id, organization_id, project_id, activity_id, record_date, location, quantity, unit, description, status
) select
  case when name = 'Earthwork' then '55000000-0000-0000-0000-000000000001'::uuid
    else '55000000-0000-0000-0000-000000000002'::uuid end,
  organization_id, project_id, id, current_date, 'Pier A', 12.5, 'm³', 'Historical work', 'completed'
from public.work_activities where project_id = '53000000-0000-0000-0000-000000000001'
  and name in ('Earthwork', 'Blasting');
alter table public.work_logs enable trigger b_block_earlier_daily_work_insert;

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
select throws_ok(
  $$insert into public.work_logs (
      organization_id, project_id, activity_id, record_date, location, quantity, unit, description, status
    ) select organization_id, project_id, id, current_date, 'Pier A', 12.5, 'm³', 'New excavation', 'completed'
    from public.work_activities where name = 'Earthwork'$$,
  '23514',
  'Earlier Daily Work is retired. Open Work Sheet to record current work.',
  'an Employee with the legacy edit grant cannot create a work log'
);
select throws_ok(
  $$insert into public.default_tracking_entries (organization_id, project_id, metric_id, record_date, definition, field_values)
    values ('52000000-0000-0000-0000-000000000001', '53000000-0000-0000-0000-000000000001', 'work', current_date,
      private.default_template_snapshot('53000000-0000-0000-0000-000000000001', 'work'),
      jsonb_build_object('date', current_date, 'description', 'New configured work', 'status', 'Completed'))$$,
  '23514',
  'Earlier Daily Work is retired. Open Work Sheet to record current work.',
  'an Employee with the legacy edit grant cannot create a versioned work entry'
);
select is(
  (select project_id from public.work_logs where id = '55000000-0000-0000-0000-000000000001'),
  '53000000-0000-0000-0000-000000000001'::uuid,
  'the historical record remains in its original site'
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
  'Tracking entry permission is not available for this metric. Contact your company Super Admin.',
  'the legacy grant cannot write to an unassigned project'
);
select throws_ok(
  $$update public.work_logs set organization_id = '52000000-0000-0000-0000-000000000002'
    where id = '55000000-0000-0000-0000-000000000001'$$,
  'P0001',
  'A project record cannot be moved to another project.',
  'historical records cannot be reassigned to another company'
);
select throws_ok(
  $$update public.work_logs set activity_id = '54000000-0000-0000-0000-000000000001'
    where id = '55000000-0000-0000-0000-000000000001'$$,
  '23503',
  'insert or update on table "work_logs" violates foreign key constraint "work_logs_activity_fk"',
  'historical activity IDs cannot be reassigned across projects'
);
select throws_ok(
  $$update public.work_logs set description = '   ' where id = '55000000-0000-0000-0000-000000000001'$$,
  '23514',
  'new row for relation "work_logs" violates check constraint "work_logs_description_check"',
  'the historical description constraint is preserved'
);
select throws_ok(
  $$update public.work_logs set unit = null where id = '55000000-0000-0000-0000-000000000001'$$,
  '23514',
  'new row for relation "work_logs" violates check constraint "work_logs_unit_check"',
  'the historical quantity still requires a unit'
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
  '42501',
  'Tracking entry permission is not available for this metric. Contact your company Super Admin.',
  'a work entry cannot be moved to an unassigned project'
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

select throws_ok(
  $$insert into public.work_logs (
      organization_id, project_id, activity_id, record_date, description, status
    ) select organization_id, project_id, id, current_date, 'New blasting', 'started'
    from public.work_activities where name = 'Blasting'$$,
  '23514',
  'Earlier Daily Work is retired. Open Work Sheet to record current work.',
  'Super Admin cannot create a work log after retirement'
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
