begin;

create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(25);

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  (
    '00000000-0000-0000-0000-000000000000',
    '11000000-0000-0000-0000-000000000001',
    'authenticated', 'authenticated', 'phase3-alpha@example.test', '', now(),
    '{"provider":"email","providers":["email"]}',
    '{"full_name":"Phase Three Alpha","username":"phase3_alpha"}', now(), now()
  ),
  (
    '00000000-0000-0000-0000-000000000000',
    '11000000-0000-0000-0000-000000000002',
    'authenticated', 'authenticated', 'phase3-bravo@example.test', '', now(),
    '{"provider":"email","providers":["email"]}',
    '{"full_name":"Phase Three Bravo","username":"phase3_bravo"}', now(), now()
  ),
  (
    '00000000-0000-0000-0000-000000000000',
    '11000000-0000-0000-0000-000000000003',
    'authenticated', 'authenticated', 'phase3-employee@example.test', '', now(),
    '{"provider":"email","providers":["email"]}',
    '{"full_name":"Phase Three Employee","username":"phase3_employee"}', now(), now()
  );

insert into public.organizations (id, name) values
  ('12000000-0000-0000-0000-000000000001', 'Phase Three Alpha'),
  ('12000000-0000-0000-0000-000000000002', 'Phase Three Bravo');

insert into public.organization_memberships (
  organization_id, profile_id, role, status, approved_at, approved_by
) values
  (
    '12000000-0000-0000-0000-000000000001',
    '11000000-0000-0000-0000-000000000001',
    'super_admin', 'approved', now(), '11000000-0000-0000-0000-000000000001'
  ),
  (
    '12000000-0000-0000-0000-000000000002',
    '11000000-0000-0000-0000-000000000002',
    'super_admin', 'approved', now(), '11000000-0000-0000-0000-000000000002'
  ),
  (
    '12000000-0000-0000-0000-000000000001',
    '11000000-0000-0000-0000-000000000003',
    'employee', 'approved', now(), '11000000-0000-0000-0000-000000000001'
  );

insert into public.projects (
  id, organization_id, name, site_name, location, start_date
) values
  (
    '13000000-0000-0000-0000-000000000001',
    '12000000-0000-0000-0000-000000000001',
    'Alpha Bridge', 'North bank', 'Pune', current_date
  ),
  (
    '13000000-0000-0000-0000-000000000002',
    '12000000-0000-0000-0000-000000000001',
    'Alpha Road', 'East section', 'Pune', current_date
  ),
  (
    '13000000-0000-0000-0000-000000000003',
    '12000000-0000-0000-0000-000000000002',
    'Bravo Canal', 'West section', 'Surat', current_date
  );

select set_config('request.jwt.claim.sub', '11000000-0000-0000-0000-000000000001', true);
select set_config('request.jwt.claims', '{"sub":"11000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
set local role authenticated;
insert into public.project_memberships (
  organization_id, project_id, profile_id, status, granted_by, tracking_view_metric_ids
) values (
  '12000000-0000-0000-0000-000000000001',
  '13000000-0000-0000-0000-000000000001',
  '11000000-0000-0000-0000-000000000003',
  'active',
  '11000000-0000-0000-0000-000000000001', array['machinery']
);
reset role;

select ok(
  (select relrowsecurity from pg_class where oid = 'public.machines'::regclass),
  'machinery has RLS enabled'
);
select ok(
  not has_table_privilege('anon', 'public.machines', 'select'),
  'anonymous users cannot select machinery'
);
select ok(
  not has_table_privilege('anon', 'public.machines', 'insert'),
  'anonymous users cannot create machinery'
);

select set_config('request.jwt.claim.sub', '11000000-0000-0000-0000-000000000001', true);
select set_config('request.jwt.claims', '{"sub":"11000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select lives_ok(
  $$insert into public.machines (
      id, organization_id, project_id, name, type, identification
    ) values (
      '14000000-0000-0000-0000-000000000001',
      '12000000-0000-0000-0000-000000000001',
      '13000000-0000-0000-0000-000000000001',
      'Alpha Excavator', 'excavator', 'EX-01'
    )$$,
  'Super Admin can create machinery in their first project'
);
select lives_ok(
  $$insert into public.machines (
      id, organization_id, project_id, name, type
    ) values (
      '14000000-0000-0000-0000-000000000002',
      '12000000-0000-0000-0000-000000000001',
      '13000000-0000-0000-0000-000000000002',
      'Alpha Tractor', 'tractor'
    )$$,
  'Super Admin can create machinery in another company project'
);
select is(
  (select count(*) from public.machines where organization_id = '12000000-0000-0000-0000-000000000001'),
  2::bigint,
  'created machinery is associated with the intended company and projects'
);
select throws_ok(
  $$insert into public.machines (
      organization_id, project_id, name, type
    ) values (
      '12000000-0000-0000-0000-000000000002',
      '13000000-0000-0000-0000-000000000003',
      'Cross-company machine', 'tractor'
    )$$,
  '42501',
  'Tracking entry permission is not available for this metric. Contact your company Super Admin.',
  'Super Admin cannot create machinery in another company'
);
select throws_ok(
  $$insert into public.machines (
      organization_id, project_id, name, type
    ) values (
      '12000000-0000-0000-0000-000000000002',
      '13000000-0000-0000-0000-000000000001',
      'Mismatched scope', 'tractor'
    )$$,
  '23503',
  'insert or update on table "machines" violates foreign key constraint "machines_project_fk"',
  'the composite project key rejects a manipulated organization ID'
);
select throws_ok(
  $$insert into public.machines (
      organization_id, project_id, name, type
    ) values (
      '12000000-0000-0000-0000-000000000001',
      '13000000-0000-0000-0000-000000000001',
      '   ', 'tractor'
    )$$,
  '23514',
  'new row for relation "machines" violates check constraint "machines_name_check"',
  'database validation rejects a blank machinery name'
);
reset role;

select set_config('request.jwt.claim.sub', '11000000-0000-0000-0000-000000000002', true);
select set_config('request.jwt.claims', '{"sub":"11000000-0000-0000-0000-000000000002","role":"authenticated"}', true);
set local role authenticated;
select lives_ok(
  $$insert into public.machines (
      id, organization_id, project_id, name, type
    ) values (
      '14000000-0000-0000-0000-000000000003',
      '12000000-0000-0000-0000-000000000002',
      '13000000-0000-0000-0000-000000000003',
      'Bravo Mixer', 'concrete_mixer'
    )$$,
  'the other company owner can create their own machinery'
);
reset role;

select set_config('request.jwt.claim.sub', '11000000-0000-0000-0000-000000000001', true);
select set_config('request.jwt.claims', '{"sub":"11000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*) from public.machines), 2::bigint, 'company owner sees only company machinery');
select is(
  (select count(*) from public.machines where id = '14000000-0000-0000-0000-000000000003'),
  0::bigint,
  'machinery from another company is not visible'
);
reset role;

select set_config('request.jwt.claim.sub', '11000000-0000-0000-0000-000000000003', true);
select set_config('request.jwt.claims', '{"sub":"11000000-0000-0000-0000-000000000003","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*) from public.machines), 1::bigint, 'employee sees machinery in an assigned project');
select is(
  (select count(*) from public.machines where project_id = '13000000-0000-0000-0000-000000000002'),
  0::bigint,
  'employee cannot see machinery in an unassigned project'
);
select throws_ok(
  $$insert into public.machines (
      organization_id, project_id, name, type
    ) values (
      '12000000-0000-0000-0000-000000000001',
      '13000000-0000-0000-0000-000000000001',
      'Employee machine', 'tractor'
    )$$,
  '42501',
  'Tracking entry permission is not available for this metric. Contact your company Super Admin.',
  'employee cannot create machinery'
);
update public.machines set name = 'Employee edit' where id = '14000000-0000-0000-0000-000000000001';
select is(
  (select name from public.machines where id = '14000000-0000-0000-0000-000000000001'),
  'Alpha Excavator',
  'employee cannot edit machinery'
);
delete from public.machines where id = '14000000-0000-0000-0000-000000000001';
select is(
  (select count(*) from public.machines where id = '14000000-0000-0000-0000-000000000001'),
  1::bigint,
  'employee cannot delete machinery'
);
reset role;

select set_config('request.jwt.claim.sub', '11000000-0000-0000-0000-000000000001', true);
select set_config('request.jwt.claims', '{"sub":"11000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select throws_ok(
  $$update public.machines
    set project_id = '13000000-0000-0000-0000-000000000002'
    where id = '14000000-0000-0000-0000-000000000001'$$,
  'P0001',
  'A project record cannot be moved to another project.',
  'an existing machine cannot be reassigned by manipulating its project ID'
);
select lives_ok(
  $$update public.machines
    set name = 'Alpha Excavator Updated'
    where id = '14000000-0000-0000-0000-000000000001'$$,
  'Super Admin can edit machinery in their project'
);
select is(
  (select name from public.machines where id = '14000000-0000-0000-0000-000000000001'),
  'Alpha Excavator Updated',
  'the authorized machinery edit persists'
);
select is(
  (select updated_by from public.machines where id = '14000000-0000-0000-0000-000000000001'),
  '11000000-0000-0000-0000-000000000001'::uuid,
  'machinery records identify their last editor'
);

reset role;
-- The Phase 5 media guard requires the referenced private uploads to exist and
-- belong to the actor attaching them. These are disposable SQL test fixtures.
insert into storage.objects (id, bucket_id, name, owner_id) values
  (
    '15000000-0000-0000-0000-000000000001',
    'constat-private-media',
    '12000000-0000-0000-0000-000000000001/13000000-0000-0000-0000-000000000001/diesel/14000000-0000-0000-0000-000000000003/meter.jpg',
    '11000000-0000-0000-0000-000000000001'
  ),
  (
    '15000000-0000-0000-0000-000000000002',
    'constat-private-media',
    '12000000-0000-0000-0000-000000000001/13000000-0000-0000-0000-000000000001/diesel/14000000-0000-0000-0000-000000000003/bill.jpg',
    '11000000-0000-0000-0000-000000000001'
  );
insert into public.diesel_logs (
  id, organization_id, project_id, machine_id, record_date, litres,
  cost_per_litre, total_amount, meter_reading, meter_photo, bill_photo
) values (
  '14000000-0000-0000-0000-000000000003',
  '12000000-0000-0000-0000-000000000001',
  '13000000-0000-0000-0000-000000000001',
  '14000000-0000-0000-0000-000000000001',
  current_date, 10, 90, 900, 1250,
  '12000000-0000-0000-0000-000000000001/13000000-0000-0000-0000-000000000001/diesel/14000000-0000-0000-0000-000000000003/meter.jpg',
  '12000000-0000-0000-0000-000000000001/13000000-0000-0000-0000-000000000001/diesel/14000000-0000-0000-0000-000000000003/bill.jpg'
);
set local role authenticated;
select throws_ok(
  $$delete from public.machines where id = '14000000-0000-0000-0000-000000000001'$$,
  '23503',
  'update or delete on table "machines" violates foreign key constraint "diesel_logs_machine_fk" on table "diesel_logs"',
  'machinery with operational history cannot be hard deleted'
);
select lives_ok(
  $$update public.machines set status = 'inactive'
    where id = '14000000-0000-0000-0000-000000000001'$$,
  'referenced machinery can be archived by marking it inactive'
);
select lives_ok(
  $$delete from public.machines where id = '14000000-0000-0000-0000-000000000002'$$,
  'unused machinery can be deleted'
);
reset role;

select ok(
  (
    select count(*) >= 5
    from public.audit_events
    where table_name = 'machines'
      and organization_id = '12000000-0000-0000-0000-000000000001'
      and actor_id = '11000000-0000-0000-0000-000000000001'
  ),
  'authorized machinery mutations are captured in the audit history'
);

select * from finish();
rollback;
