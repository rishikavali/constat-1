begin;

create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(9);

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  (
    '00000000-0000-0000-0000-000000000000',
    '91000000-0000-0000-0000-000000000001', 'authenticated', 'authenticated',
    'diesel-photos-owner@example.test', '', now(),
    '{"provider":"email","providers":["email"]}',
    '{"full_name":"Diesel Photos Owner","username":"diesel_photos_owner"}', now(), now()
  ),
  (
    '00000000-0000-0000-0000-000000000000',
    '91000000-0000-0000-0000-000000000002', 'authenticated', 'authenticated',
    'diesel-photos-editor@example.test', '', now(),
    '{"provider":"email","providers":["email"]}',
    '{"full_name":"Diesel Photos Editor","username":"diesel_photos_editor"}', now(), now()
  );

insert into public.organizations (id, name)
values ('92000000-0000-0000-0000-000000000001', 'Diesel Photo Tests');

insert into public.organization_memberships (
  organization_id, profile_id, role, status, approved_at
) values
  ('92000000-0000-0000-0000-000000000001', '91000000-0000-0000-0000-000000000001', 'super_admin', 'approved', now()),
  ('92000000-0000-0000-0000-000000000001', '91000000-0000-0000-0000-000000000002', 'super_admin', 'approved', now());

insert into public.projects (id, organization_id, name, site_name, location, requires_payment)
values ('93000000-0000-0000-0000-000000000001', '92000000-0000-0000-0000-000000000001',
  'Diesel Photo Test Site', 'Diesel Photo Test Site', 'Local', false);

insert into public.machines (id, organization_id, project_id, name, type, status, meter_unit)
values ('94000000-0000-0000-0000-000000000001', '92000000-0000-0000-0000-000000000001',
  '93000000-0000-0000-0000-000000000001', 'QA Truck', 'Truck', 'active', 'Kilometres');

insert into storage.objects (bucket_id, name, owner_id) values
  ('constat-private-media',
    '92000000-0000-0000-0000-000000000001/93000000-0000-0000-0000-000000000001/diesel/95000000-0000-0000-0000-000000000002/meter.jpg',
    '91000000-0000-0000-0000-000000000001'),
  ('constat-private-media',
    '92000000-0000-0000-0000-000000000001/93000000-0000-0000-0000-000000000001/diesel/95000000-0000-0000-0000-000000000002/bill.jpg',
    '91000000-0000-0000-0000-000000000001'),
  ('constat-private-media',
    '92000000-0000-0000-0000-000000000001/93000000-0000-0000-0000-000000000001/diesel/95000000-0000-0000-0000-000000000002/spare.jpg',
    '91000000-0000-0000-0000-000000000001');

set local role authenticated;
set local "request.jwt.claim.sub" = '91000000-0000-0000-0000-000000000001';

select lives_ok(
  $$insert into public.diesel_logs (
      id, organization_id, project_id, machine_id, record_date, litres, cost_per_litre,
      total_amount, meter_reading, meter_unit, meter_photo, bill_photo
    ) values (
      '95000000-0000-0000-0000-000000000001', '92000000-0000-0000-0000-000000000001',
      '93000000-0000-0000-0000-000000000001', '94000000-0000-0000-0000-000000000001',
      (now() at time zone 'Asia/Kolkata')::date, 77, 103, 7931, 5567, 'Kilometres', '', null
    )$$,
  'a signed-in owner can record diesel with the photo-free form payload'
);

select results_eq(
  $$select litres, total_amount, meter_reading, meter_photo, bill_photo from public.diesel_logs
    where id = '95000000-0000-0000-0000-000000000001'$$,
  $$values (77::numeric, 7931::numeric, 5567::numeric, ''::text, null::text)$$,
  'the saved entry has the requested amount and no photos'
);

select lives_ok(
  $$update public.diesel_logs set meter_reading = 5568, meter_photo = '', bill_photo = null
    where id = '95000000-0000-0000-0000-000000000001'$$,
  'the photo-free payload is also accepted when editing'
);

select is(
  (select meter_reading from public.diesel_logs where id = '95000000-0000-0000-0000-000000000001'),
  5568::numeric,
  'the edited meter reading is saved'
);

select lives_ok(
  $$insert into public.diesel_logs (
      id, organization_id, project_id, machine_id, record_date, litres, cost_per_litre,
      total_amount, meter_reading, meter_unit, meter_photo, bill_photo
    ) values (
      '95000000-0000-0000-0000-000000000002', '92000000-0000-0000-0000-000000000001',
      '93000000-0000-0000-0000-000000000001', '94000000-0000-0000-0000-000000000001',
      (now() at time zone 'Asia/Kolkata')::date, 10, 103, 1030, 5500, 'Kilometres',
      '92000000-0000-0000-0000-000000000001/93000000-0000-0000-0000-000000000001/diesel/95000000-0000-0000-0000-000000000002/meter.jpg',
      '92000000-0000-0000-0000-000000000001/93000000-0000-0000-0000-000000000001/diesel/95000000-0000-0000-0000-000000000002/bill.jpg'
    )$$,
  'uploads owned by the signed-in user remain valid'
);

set local "request.jwt.claim.sub" = '91000000-0000-0000-0000-000000000002';

select lives_ok(
  $$update public.diesel_logs set meter_reading = 5501,
      meter_photo = meter_photo, bill_photo = bill_photo
    where id = '95000000-0000-0000-0000-000000000002'$$,
  'another authorized editor can update the reading while retaining both photos'
);

select results_eq(
  $$select meter_reading, meter_photo, bill_photo from public.diesel_logs
    where id = '95000000-0000-0000-0000-000000000002'$$,
  $$values (
    5501::numeric,
    '92000000-0000-0000-0000-000000000001/93000000-0000-0000-0000-000000000001/diesel/95000000-0000-0000-0000-000000000002/meter.jpg'::text,
    '92000000-0000-0000-0000-000000000001/93000000-0000-0000-0000-000000000001/diesel/95000000-0000-0000-0000-000000000002/bill.jpg'::text
  )$$,
  'editing another field preserves the stored meter and bill photo paths'
);

select throws_ok(
  $$update public.diesel_logs set meter_photo =
      '92000000-0000-0000-0000-000000000001/93000000-0000-0000-0000-000000000001/diesel/95000000-0000-0000-0000-000000000002/meter.jpg'
    where id = '95000000-0000-0000-0000-000000000001'$$,
  '23514', 'The meter photo must belong to this diesel record.',
  'a photo path from another record is rejected'
);

select throws_ok(
  $$update public.diesel_logs set bill_photo =
      '92000000-0000-0000-0000-000000000001/93000000-0000-0000-0000-000000000001/diesel/95000000-0000-0000-0000-000000000002/spare.jpg'
    where id = '95000000-0000-0000-0000-000000000002'$$,
  '23514', 'A newly attached photo must be an existing upload owned by you.',
  'a path belonging to the record still requires ownership of a new upload'
);

select * from finish();
rollback;
