begin;

create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select no_plan();

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  (
    '00000000-0000-0000-0000-000000000000',
    '61000000-0000-0000-0000-000000000001', 'authenticated', 'authenticated',
    'remaining-owner@example.test', '', now(),
    '{"provider":"email","providers":["email"]}',
    '{"full_name":"Remaining Owner","username":"remaining_owner"}', now(), now()
  ),
  (
    '00000000-0000-0000-0000-000000000000',
    '61000000-0000-0000-0000-000000000002', 'authenticated', 'authenticated',
    'remaining-employee@example.test', '', now(),
    '{"provider":"email","providers":["email"]}',
    '{"full_name":"Remaining Employee","username":"remaining_employee"}', now(), now()
  );

insert into public.organizations (id, name)
values ('62000000-0000-0000-0000-000000000001', 'Remaining Operations');

insert into public.organization_memberships (
  organization_id, profile_id, role, status, approved_at, approved_by
) values
  (
    '62000000-0000-0000-0000-000000000001',
    '61000000-0000-0000-0000-000000000001',
    'super_admin', 'approved', now(),
    '61000000-0000-0000-0000-000000000001'
  ),
  (
    '62000000-0000-0000-0000-000000000001',
    '61000000-0000-0000-0000-000000000002',
    'employee', 'approved', now(),
    '61000000-0000-0000-0000-000000000001'
  );

insert into public.projects (
  id, organization_id, name, site_name, location, start_date
) values
  (
    '63000000-0000-0000-0000-000000000001',
    '62000000-0000-0000-0000-000000000001',
    'North Site', 'North Site', 'Pune', current_date
  ),
  (
    '63000000-0000-0000-0000-000000000002',
    '62000000-0000-0000-0000-000000000001',
    'South Site', 'South Site', 'Pune', current_date
  );

insert into public.project_memberships (
  organization_id, project_id, profile_id, status, granted_by
) values (
  '62000000-0000-0000-0000-000000000001',
  '63000000-0000-0000-0000-000000000001',
  '61000000-0000-0000-0000-000000000002',
  'active', '61000000-0000-0000-0000-000000000001'
);

select is(
  (
    select count(*)
    from pg_class relation
    join pg_namespace namespace on namespace.oid = relation.relnamespace
    where namespace.nspname = 'public'
      and relation.relname in (
        'technical_employees', 'technical_attendance', 'labour_attendance',
        'material_transactions', 'store_items', 'store_usage',
        'concrete_consumption', 'account_categories', 'account_entries',
        'diesel_logs', 'site_issues', 'custom_tracking_definitions',
        'custom_tracking_entries'
      )
      and relation.relrowsecurity
  ),
  13::bigint,
  'RLS remains enabled on every newly activated operational table'
);

select ok(
  not (select public from storage.buckets where id = 'constat-private-media'),
  'the operational-media bucket is private'
);
select is(
  (select file_size_limit from storage.buckets where id = 'constat-private-media'),
  1048576::bigint,
  'the media bucket enforces the one-megabyte limit'
);
select results_eq(
  $$select unnest(allowed_mime_types)::text from storage.buckets
    where id = 'constat-private-media'$$,
  $$values ('image/jpeg'::text)$$,
  'the media bucket accepts only normalized JPEG uploads'
);
select is(
  (select count(*) from pg_policies where schemaname = 'storage'
    and tablename = 'objects' and policyname like 'constat_private_media_%'),
  3::bigint,
  'private media has only the scoped read, create, and delete policies the client uses'
);

select ok(
  has_function_privilege(
    'authenticated',
    'public.save_technical_attendance_day(uuid,date,jsonb)', 'EXECUTE'
  ),
  'authenticated users can call the guarded attendance RPC'
);
select ok(
  not has_function_privilege(
    'anon', 'public.save_technical_attendance_day(uuid,date,jsonb)', 'EXECUTE'
  ),
  'anonymous users cannot call the attendance RPC'
);
select ok(
  has_function_privilege(
    'authenticated',
    'public.initialize_default_account_categories(uuid)', 'EXECUTE'
  ),
  'authenticated users can call the guarded account initializer'
);
select ok(
  not has_function_privilege(
    'anon', 'public.initialize_default_account_categories(uuid)', 'EXECUTE'
  ),
  'anonymous users cannot call the account initializer'
);
select ok(
  not has_table_privilege(
    'authenticated', 'public.custom_tracking_entries', 'DELETE'
  ),
  'Custom Tracking history cannot be hard-deleted through the Data API'
);
select ok(
  not has_table_privilege(
    'authenticated', 'public.technical_attendance', 'INSERT'
  ) and not has_table_privilege(
    'authenticated', 'public.technical_attendance', 'UPDATE'
  ),
  'whole-day attendance cannot be bypassed with direct partial writes'
);
select ok(
  (
    select function_record.prosecdef
      and function_record.proconfig @> array['search_path=""']::text[]
    from pg_proc function_record
    join pg_namespace namespace on namespace.oid = function_record.pronamespace
    where namespace.nspname = 'public'
      and function_record.proname = 'save_technical_attendance_day'
  ),
  'the attendance RPC is security-definer with a fixed empty search path'
);
select ok(
  (
    select function_record.prosecdef
      and function_record.proconfig @> array['search_path=""']::text[]
    from pg_proc function_record
    join pg_namespace namespace on namespace.oid = function_record.pronamespace
    where namespace.nspname = 'private'
      and function_record.proname = 'validate_operational_media_paths'
  ),
  'the media validation trigger is security-definer with a fixed empty search path'
);

insert into storage.objects (id, bucket_id, name, owner_id) values
  (
    '65000000-0000-0000-0000-000000000001',
    'constat-private-media',
    '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000001/issues/64000000-0000-0000-0000-000000000008/north.jpg',
    '61000000-0000-0000-0000-000000000001'
  ),
  (
    '65000000-0000-0000-0000-000000000002',
    'constat-private-media',
    '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000002/issues/64000000-0000-0000-0000-000000000009/south.jpg',
    '61000000-0000-0000-0000-000000000001'
  );

select set_config('request.jwt.claim.sub', '61000000-0000-0000-0000-000000000001', true);
select set_config('request.jwt.claims', '{"sub":"61000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
set local role authenticated;

select lives_ok(
  $$insert into public.technical_employees (
      id, organization_id, project_id, name, designation, employee_code
    ) values (
      '64000000-0000-0000-0000-000000000001',
      '62000000-0000-0000-0000-000000000001',
      '63000000-0000-0000-0000-000000000001',
      'Site Engineer', 'Engineer', 'SE-1'
    )$$,
  'Super Admin can configure a technical employee'
);
select lives_ok(
  $$insert into public.store_items (
      id, organization_id, project_id, name, total_quantity, unit
    ) values (
      '64000000-0000-0000-0000-000000000002',
      '62000000-0000-0000-0000-000000000001',
      '63000000-0000-0000-0000-000000000001',
      'Concrete vibrator', 2, 'Nos'
    )$$,
  'Super Admin can configure store inventory'
);
select lives_ok(
  $$insert into public.machines (
      id, organization_id, project_id, name, type
    ) values (
      '64000000-0000-0000-0000-000000000003',
      '62000000-0000-0000-0000-000000000001',
      '63000000-0000-0000-0000-000000000001',
      'Excavator 01', 'excavator'
    )$$,
  'Super Admin can provide the shared project Machinery source'
);
select lives_ok(
  $$select public.initialize_default_account_categories(
      '63000000-0000-0000-0000-000000000001'
    )$$,
  'Super Admin can initialize account categories'
);
select is(
  (select count(*) from public.account_categories), 9::bigint,
  'the account initializer creates the expected categories'
);
select lives_ok(
  $$select public.initialize_default_account_categories(
      '63000000-0000-0000-0000-000000000001'
    )$$,
  'the account initializer is retry-safe'
);
select is(
  (select count(*) from public.account_categories), 9::bigint,
  'retrying account initialization does not duplicate categories'
);
select lives_ok(
  $$insert into public.custom_tracking_definitions (
      id, organization_id, project_id, name, data_type, unit,
      show_on_dashboard
    ) values (
      '64000000-0000-0000-0000-000000000004',
      '62000000-0000-0000-0000-000000000001',
      '63000000-0000-0000-0000-000000000001',
      'Water used', 'number', 'L', true
    )$$,
  'Super Admin can configure Custom Tracking'
);

reset role;
select set_config('request.jwt.claim.sub', '61000000-0000-0000-0000-000000000002', true);
select set_config('request.jwt.claims', '{"sub":"61000000-0000-0000-0000-000000000002","role":"authenticated"}', true);
set local role authenticated;

select throws_matching(
  $$insert into public.technical_employees (
      organization_id, project_id, name, designation
    ) values (
      '62000000-0000-0000-0000-000000000001',
      '63000000-0000-0000-0000-000000000001', 'Unauthorized', 'Engineer'
    )$$,
  'row-level security|permission denied',
  'employees cannot configure technical employees'
);
select throws_matching(
  $$insert into public.custom_tracking_definitions (
      organization_id, project_id, name, data_type
    ) values (
      '62000000-0000-0000-0000-000000000001',
      '63000000-0000-0000-0000-000000000001', 'Unauthorized', 'text'
    )$$,
  'row-level security|permission denied',
  'employees cannot configure custom definitions'
);
select throws_matching(
  $$select public.initialize_default_account_categories(
      '63000000-0000-0000-0000-000000000001'
    )$$,
  'Only a Super Admin',
  'employees cannot initialize account categories'
);
select ok(
  private.can_access_media_object(
    '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000001/issues/64000000-0000-0000-0000-000000000008/north.jpg'
  ),
  'an assigned employee can access private media for the assigned project'
);
select ok(
  not private.can_access_media_object(
    '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000002/issues/64000000-0000-0000-0000-000000000009/south.jpg'
  ),
  'an employee cannot access private media for an unassigned project'
);
select set_config('storage.allow_delete_query', 'true', true);
delete from storage.objects
where id = '65000000-0000-0000-0000-000000000002';
reset role;
select ok(
  exists (
    select 1 from storage.objects
    where id = '65000000-0000-0000-0000-000000000002'
  ),
  'Storage deletion policy hides an unassigned project object'
);
select set_config('request.jwt.claim.sub', '61000000-0000-0000-0000-000000000002', true);
select set_config('request.jwt.claims', '{"sub":"61000000-0000-0000-0000-000000000002","role":"authenticated"}', true);
set local role authenticated;
delete from storage.objects
where id = '65000000-0000-0000-0000-000000000001';
reset role;
select ok(
  not exists (
    select 1 from storage.objects
    where id = '65000000-0000-0000-0000-000000000001'
  ),
  'Storage deletion policy permits cleanup in an assigned project'
);
select set_config('request.jwt.claim.sub', '61000000-0000-0000-0000-000000000002', true);
select set_config('request.jwt.claims', '{"sub":"61000000-0000-0000-0000-000000000002","role":"authenticated"}', true);
set local role authenticated;

select lives_ok(
  $$select public.save_technical_attendance_day(
      '63000000-0000-0000-0000-000000000001', current_date,
      '[{"employee_id":"64000000-0000-0000-0000-000000000001","status":"present","notes":"On site"}]'::jsonb
    )$$,
  'an assigned employee can atomically save the whole attendance day'
);
select is(
  (select count(*) from public.technical_attendance), 1::bigint,
  'the complete attendance sheet is stored once'
);
select throws_matching(
  $$select public.save_technical_attendance_day(
      '63000000-0000-0000-0000-000000000001', current_date, '[]'::jsonb
    )$$,
  'must include every employee',
  'an incomplete whole-day attendance sheet is rejected'
);
select is(
  (select status from public.technical_attendance),
  'present'::public.attendance_status,
  'a rejected attendance save leaves the previous complete day unchanged'
);
select lives_ok(
  $$delete from public.technical_attendance where project_id =
      '63000000-0000-0000-0000-000000000001' and record_date = current_date$$,
  'employees retain the existing audited Clear day behavior'
);
select is(
  (select count(*) from public.technical_attendance), 0::bigint,
  'Clear day removes the selected attendance sheet'
);
select lives_ok(
  $$select public.save_technical_attendance_day(
      '63000000-0000-0000-0000-000000000001', current_date,
      '[{"employee_id":"64000000-0000-0000-0000-000000000001","status":"absent","notes":""}]'::jsonb
    )$$,
  'attendance can be saved again after a clear'
);

select lives_ok(
  $$insert into public.labour_attendance (
      organization_id, project_id, record_date, labour_count
    ) values (
      '62000000-0000-0000-0000-000000000001',
      '63000000-0000-0000-0000-000000000001', current_date, 42
    )$$,
  'employees can record labour attendance in an assigned project'
);
select lives_ok(
  $$insert into public.material_transactions (
      organization_id, project_id, material, transaction_type, quantity,
      record_date
    ) values (
      '62000000-0000-0000-0000-000000000001',
      '63000000-0000-0000-0000-000000000001',
      'cement', 'received', 10, current_date
    )$$,
  'employees can receive project material'
);
select lives_ok(
  $$insert into public.material_transactions (
      organization_id, project_id, material, transaction_type, quantity,
      record_date
    ) values (
      '62000000-0000-0000-0000-000000000001',
      '63000000-0000-0000-0000-000000000001',
      'cement', 'consumed', 4, current_date
    )$$,
  'employees can consume available project material'
);
select throws_matching(
  $$insert into public.material_transactions (
      organization_id, project_id, material, transaction_type, quantity,
      record_date
    ) values (
      '62000000-0000-0000-0000-000000000001',
      '63000000-0000-0000-0000-000000000001',
      'cement', 'consumed', 7, current_date
    )$$,
  'cannot fall below zero|check constraint',
  'database inventory integrity rejects an over-consumption'
);
select lives_ok(
  $$insert into public.store_usage (
      organization_id, project_id, store_item_id, record_date, used, quantity
    ) values (
      '62000000-0000-0000-0000-000000000001',
      '63000000-0000-0000-0000-000000000001',
      '64000000-0000-0000-0000-000000000002', current_date, true, 1
    )$$,
  'employees can record assigned-project store usage'
);
select throws_matching(
  $$insert into public.store_usage (
      organization_id, project_id, store_item_id, record_date, used
    ) values (
      '62000000-0000-0000-0000-000000000001',
      '63000000-0000-0000-0000-000000000002',
      '64000000-0000-0000-0000-000000000002', current_date, false
    )$$,
  'row-level security|foreign key',
  'project switching cannot reuse a Store identifier in another project'
);
select lives_ok(
  $$insert into public.concrete_consumption (
      organization_id, project_id, record_date, quantity, consumption_area
    ) values (
      '62000000-0000-0000-0000-000000000001',
      '63000000-0000-0000-0000-000000000001', current_date, 8.5, 'foundation'
    )$$,
  'employees can record concrete consumption'
);
select lives_ok(
  $$insert into public.diesel_logs (
      id, organization_id, project_id, machine_id, record_date, litres,
      cost_per_litre, meter_reading, meter_photo, bill_photo
    ) values (
      '64000000-0000-0000-0000-000000000005',
      '62000000-0000-0000-0000-000000000001',
      '63000000-0000-0000-0000-000000000001',
      '64000000-0000-0000-0000-000000000003', current_date,
      25, 92, 1300,
      '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000001/diesel/64000000-0000-0000-0000-000000000005/meter.jpg',
      '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000001/diesel/64000000-0000-0000-0000-000000000005/bill.jpg'
    )$$,
  'employees can record diesel against the shared project Machinery source'
);
select throws_matching(
  $$update public.diesel_logs set meter_photo =
      '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000002/diesel/64000000-0000-0000-0000-000000000005/meter.jpg'
    where id = '64000000-0000-0000-0000-000000000005'$$,
  'must belong to this diesel record',
  'a manipulated project path cannot be attached to a diesel record'
);
select lives_ok(
  $$insert into public.account_entries (
      organization_id, project_id, record_date, entry_type, category_id,
      description, amount, payment_mode, party
    ) select
      organization_id, project_id, current_date, 'expense', id,
      'Site purchase', 1200, 'cash', 'Supplier'
    from public.account_categories where name = 'Site Expense'$$,
  'employees can record a numbered site account entry'
);
select is(
  (select entry_number from public.account_entries), 'SITE-0001',
  'account numbering starts at the project sequence'
);
select lives_ok(
  $$insert into public.account_entries (
      organization_id, project_id, record_date, entry_type, category_id,
      description, amount, payment_mode, party
    ) select
      organization_id, project_id, current_date, 'receipt', id,
      'Site receipt', 500, 'upi', 'Contractor'
    from public.account_categories where name = 'Advance'$$,
  'employees can record receipts separately from diesel'
);
select results_eq(
  $$select entry_number from public.account_entries order by entry_number$$,
  $$values ('SITE-0001'::text), ('SITE-0002'::text)$$,
  'account numbering remains ordered and unique'
);
select lives_ok(
  $$update public.account_entries set entry_number = 'SITE-9999'
    where entry_number = 'SITE-0001'$$,
  'account corrections do not fail when a manipulated number is supplied'
);
select ok(
  exists (select 1 from public.account_entries where entry_number = 'SITE-0001')
    and not exists (select 1 from public.account_entries where entry_number = 'SITE-9999'),
  'the database preserves immutable account numbering on correction'
);
select lives_ok(
  $$insert into public.site_issues (
      organization_id, project_id, record_date, type, title, description,
      severity, status, machine_id, store_item_id
    ) values (
      '62000000-0000-0000-0000-000000000001',
      '63000000-0000-0000-0000-000000000001', current_date,
      'machinery_breakdown', 'Hydraulic hose', 'Leak inspected',
      'high', 'open',
      '64000000-0000-0000-0000-000000000003',
      '64000000-0000-0000-0000-000000000002'
    )$$,
  'employees can report issues with project-scoped Machinery and Store links'
);
select lives_ok(
  $$insert into public.custom_tracking_entries (
      organization_id, project_id, definition_id, record_date, number_value
    ) values (
      '62000000-0000-0000-0000-000000000001',
      '63000000-0000-0000-0000-000000000001',
      '64000000-0000-0000-0000-000000000004', current_date, 225
    )$$,
  'employees can record a typed custom value'
);
select ok(
  (select has_recorded_history from public.custom_tracking_definitions
    where id = '64000000-0000-0000-0000-000000000004'),
  'recording a custom value permanently marks definition history'
);

reset role;
select set_config('request.jwt.claim.sub', '61000000-0000-0000-0000-000000000001', true);
select set_config('request.jwt.claims', '{"sub":"61000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
set local role authenticated;

select throws_matching(
  $$delete from public.technical_employees
    where id = '64000000-0000-0000-0000-000000000001'$$,
  'foreign key|still referenced',
  'an employee with attendance history cannot be deleted'
);
select lives_ok(
  $$update public.technical_employees set status = 'inactive'
    where id = '64000000-0000-0000-0000-000000000001'$$,
  'a historical technical employee can be deactivated'
);
select lives_ok(
  $$update public.custom_tracking_definitions
    set status = 'inactive', show_on_dashboard = false
    where id = '64000000-0000-0000-0000-000000000004'$$,
  'a custom definition with history can be deactivated'
);
select throws_matching(
  $$delete from public.custom_tracking_definitions
    where id = '64000000-0000-0000-0000-000000000004'$$,
  'must be deactivated',
  'a custom definition with history cannot be hard-deleted'
);

reset role;
select set_config('request.jwt.claim.sub', '61000000-0000-0000-0000-000000000002', true);
select set_config('request.jwt.claims', '{"sub":"61000000-0000-0000-0000-000000000002","role":"authenticated"}', true);
set local role authenticated;

select lives_ok(
  $$update public.custom_tracking_entries set number_value = 250
    where definition_id = '64000000-0000-0000-0000-000000000004'$$,
  'inactive Custom Tracking history remains correctable'
);
select throws_matching(
  $$insert into public.custom_tracking_entries (
      organization_id, project_id, definition_id, record_date, number_value
    ) values (
      '62000000-0000-0000-0000-000000000001',
      '63000000-0000-0000-0000-000000000001',
      '64000000-0000-0000-0000-000000000004', current_date + 1, 10
    )$$,
  'Inactive custom tracking definitions',
  'inactive definitions reject new values'
);
select throws_matching(
  $$insert into public.labour_attendance (
      organization_id, project_id, record_date, labour_count
    ) values (
      '62000000-0000-0000-0000-000000000001',
      '63000000-0000-0000-0000-000000000002', current_date, 5
    )$$,
  'row-level security|permission denied',
  'employees cannot write an unassigned project'
);
select throws_matching(
  $$insert into public.labour_attendance (
      organization_id, project_id, record_date, labour_count
    ) values (
      '62000000-0000-0000-0000-000000000099',
      '63000000-0000-0000-0000-000000000001', current_date + 1, 5
    )$$,
  'row-level security|foreign key',
  'organization identifier manipulation cannot bypass isolation'
);

reset role;
select ok(
  exists (
    select 1 from public.audit_events
    where table_name = 'technical_attendance' and action = 'delete'
      and project_id = '63000000-0000-0000-0000-000000000001'
  ),
  'Clear day remains represented in immutable audit history'
);
select is(
  (select available_quantity from private.material_inventory_balances
    where project_id = '63000000-0000-0000-0000-000000000001'
      and material = 'cement'),
  6::numeric,
  'the serialized material balance matches received minus consumed stock'
);

select * from finish();
rollback;
