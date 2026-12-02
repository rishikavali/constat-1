begin;

create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
set local timezone = 'Asia/Kolkata';
select no_plan();

create function pg_temp.save_attendance(site uuid, day date, entries jsonb) returns void
language sql as $$
  select public.save_mobile_technical_attendance_day(
    site, day, public.read_technical_attendance_day(site, day, null)->>'revision',
    gen_random_uuid(), entries
  );
$$;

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
    where id = 'constat-private-media' order by 1$$,
  $$values ('application/pdf'::text), ('image/jpeg'::text)$$,
  'the media bucket accepts normalized JPEGs and PDF bills'
);
select is(
  (select count(*) from pg_policies where schemaname = 'storage'
    and tablename = 'objects' and policyname like 'constat_private_media_%'),
  3::bigint,
  'private media has only the scoped read, create, and delete policies the client uses'
);
select ok(
  (select qual like '%can_delete_media_object%'
    from pg_policies where schemaname = 'storage'
      and tablename = 'objects'
      and policyname = 'constat_private_media_delete'),
  'Storage deletion uses the guarded cleanup helper'
);

select ok(
  has_function_privilege(
    'authenticated',
    'public.save_mobile_technical_attendance_day(uuid,date,text,uuid,jsonb)', 'EXECUTE'
  ) and has_function_privilege(
    'authenticated',
    'public.save_web_technical_attendance_day(uuid,date,text,uuid,jsonb)', 'EXECUTE'
  ),
  'authenticated users can call both guarded attendance RPCs'
);
select ok(
  not has_function_privilege(
    'anon', 'public.save_mobile_technical_attendance_day(uuid,date,text,uuid,jsonb)', 'EXECUTE'
  ) and not has_function_privilege(
    'anon', 'public.save_web_technical_attendance_day(uuid,date,text,uuid,jsonb)', 'EXECUTE'
  ),
  'anonymous users cannot call either attendance RPC'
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
    select count(*) = 2 and bool_and(function_record.prosecdef
      and function_record.proconfig @> array['search_path=""']::text[])
    from pg_proc function_record
    join pg_namespace namespace on namespace.oid = function_record.pronamespace
    where namespace.nspname = 'public'
      and function_record.proname in ('save_mobile_technical_attendance_day', 'save_web_technical_attendance_day')
  ),
  'both attendance RPCs are security-definer with a fixed empty search path'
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
select ok(
  (
    select function_record.prosecdef
      and function_record.proconfig @> array['search_path=""']::text[]
    from pg_proc function_record
    join pg_namespace namespace on namespace.oid = function_record.pronamespace
    where namespace.nspname = 'private'
      and function_record.proname = 'can_delete_media_object'
  ),
  'the private-media deletion guard is security-definer with a fixed empty search path'
);
select ok(
  not has_table_privilege(
    'authenticated', 'private.media_cleanup_authorizations', 'SELECT'
  ) and not has_table_privilege(
    'authenticated', 'private.media_cleanup_authorizations', 'INSERT'
  ),
  'browser clients cannot inspect or mint cleanup authorizations'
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
  ),
  (
    '65000000-0000-0000-0000-000000000003',
    'constat-private-media',
    '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000001/issues/64000000-0000-0000-0000-000000000010/own-unattached.jpg',
    '61000000-0000-0000-0000-000000000002'
  ),
  (
    '65000000-0000-0000-0000-000000000004',
    'constat-private-media',
    '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000001/issues/64000000-0000-0000-0000-000000000011/other-unattached.jpg',
    '61000000-0000-0000-0000-000000000001'
  ),
  (
    '65000000-0000-0000-0000-000000000005',
    'constat-private-media',
    '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000001/issues/64000000-0000-0000-0000-000000000009/to-delete.jpg',
    '61000000-0000-0000-0000-000000000001'
  ),
  (
    '65000000-0000-0000-0000-000000000006',
    'constat-private-media',
    '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000001/issues/64000000-0000-0000-0000-000000000008/replacement.jpg',
    '61000000-0000-0000-0000-000000000002'
  ),
  (
    '65000000-0000-0000-0000-000000000007',
    'constat-private-media',
    '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000001/issues/64000000-0000-0000-0000-000000000008/other-unattached.jpg',
    '61000000-0000-0000-0000-000000000001'
  ),
  (
    '65000000-0000-0000-0000-000000000008',
    'constat-private-media',
    '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000001/diesel/64000000-0000-0000-0000-000000000005/meter.jpg',
    '61000000-0000-0000-0000-000000000002'
  ),
  (
    '65000000-0000-0000-0000-000000000009',
    'constat-private-media',
    '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000001/diesel/64000000-0000-0000-0000-000000000005/bill.jpg',
    '61000000-0000-0000-0000-000000000002'
  ),
  (
    '65000000-0000-0000-0000-000000000010',
    'constat-private-media',
    '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000001/diesel/64000000-0000-0000-0000-000000000005/other-meter.jpg',
    '61000000-0000-0000-0000-000000000001'
  ),
  (
    '65000000-0000-0000-0000-000000000011',
    'constat-private-media',
    '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000001/diesel/64000000-0000-0000-0000-000000000013/other-new-meter.jpg',
    '61000000-0000-0000-0000-000000000001'
  ),
  (
    '65000000-0000-0000-0000-000000000012',
    'constat-private-media',
    '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000001/accounts/64000000-0000-0000-0000-000000000006/receipt.jpg',
    '61000000-0000-0000-0000-000000000002'
  ),
  (
    '65000000-0000-0000-0000-000000000013',
    'constat-private-media',
    '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000001/accounts/64000000-0000-0000-0000-000000000006/receipt-corrected.jpg',
    '61000000-0000-0000-0000-000000000002'
  ),
  (
    '65000000-0000-0000-0000-000000000014',
    'constat-private-media',
    '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000001/accounts/64000000-0000-0000-0000-000000000006/other-receipt.jpg',
    '61000000-0000-0000-0000-000000000001'
  ),
  (
    '65000000-0000-0000-0000-000000000015',
    'constat-private-media',
    '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000001/accounts/64000000-0000-0000-0000-000000000014/other-new-receipt.jpg',
    '61000000-0000-0000-0000-000000000001'
  ),
  (
    '65000000-0000-0000-0000-000000000016',
    'constat-private-media',
    '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000001/diesel/64000000-0000-0000-0000-000000000005/replacement-meter.jpg',
    '61000000-0000-0000-0000-000000000001'
  ),
  (
    '65000000-0000-0000-0000-000000000017',
    'constat-private-media',
    '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000001/diesel/64000000-0000-0000-0000-000000000005/other-bill.jpg',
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
select lives_ok(
  $$insert into public.site_issues (
      id, organization_id, project_id, record_date, type, title,
      description, severity, status, photo
    ) values
    (
      '64000000-0000-0000-0000-000000000008',
      '62000000-0000-0000-0000-000000000001',
      '63000000-0000-0000-0000-000000000001', current_date,
      'safety', 'Attached photo', 'Owner upload', 'high', 'open',
      '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000001/issues/64000000-0000-0000-0000-000000000008/north.jpg'
    ),
    (
      '64000000-0000-0000-0000-000000000009',
      '62000000-0000-0000-0000-000000000001',
      '63000000-0000-0000-0000-000000000001', current_date,
      'safety', 'Record to delete', 'Owner upload', 'high', 'open',
      '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000001/issues/64000000-0000-0000-0000-000000000009/to-delete.jpg'
    )$$,
  'Super Admin records two photos before another user edits the issues'
);

update public.project_memberships
set tracking_metric_ids = array[
  'attendance', 'labour', 'cement', 'stores', 'diesel', 'accounts', 'issues',
  'custom:64000000-0000-0000-0000-000000000004'
], tracking_view_metric_ids = array[
  'attendance', 'labour', 'cement', 'stores', 'diesel', 'accounts', 'issues',
  'custom:64000000-0000-0000-0000-000000000004', 'machinery', 'employees'
]
where project_id = '63000000-0000-0000-0000-000000000001'
  and profile_id = '61000000-0000-0000-0000-000000000002';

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
  'Tracking entry permission is not available for this metric',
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
select ok(
  not private.can_delete_media_object(
    '65000000-0000-0000-0000-000000000002',
    '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000002/issues/64000000-0000-0000-0000-000000000009/south.jpg',
    '61000000-0000-0000-0000-000000000001'
  ),
  'cleanup is denied for an unassigned project'
);
select ok(
  not private.can_delete_media_object(
    '65000000-0000-0000-0000-000000000001',
    '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000001/issues/64000000-0000-0000-0000-000000000008/north.jpg',
    '61000000-0000-0000-0000-000000000001'
  ),
  'cleanup is denied while a record still references the photo'
);
select ok(
  not private.can_delete_media_object(
    '65000000-0000-0000-0000-000000000004',
    '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000001/issues/64000000-0000-0000-0000-000000000011/other-unattached.jpg',
    '61000000-0000-0000-0000-000000000001'
  ),
  'cleanup is denied for another user’s unrelated unattached upload'
);
select ok(
  private.can_delete_media_object(
    '65000000-0000-0000-0000-000000000003',
    '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000001/issues/64000000-0000-0000-0000-000000000010/own-unattached.jpg',
    '61000000-0000-0000-0000-000000000002'
  ),
  'the uploader can clean up their own unattached photo'
);
select throws_matching(
  $$insert into public.site_issues (
      id, organization_id, project_id, record_date, type, title,
      description, severity, status, photo
    ) values (
      '64000000-0000-0000-0000-000000000011',
      '62000000-0000-0000-0000-000000000001',
      '63000000-0000-0000-0000-000000000001', current_date,
      'safety', 'Forged attachment', 'Must be rejected', 'high', 'open',
      '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000001/issues/64000000-0000-0000-0000-000000000011/other-unattached.jpg'
    )$$,
  'existing upload owned by you',
  'an employee cannot create an issue attaching another user’s upload'
);
select ok(
  not exists (select 1 from public.site_issues
    where id = '64000000-0000-0000-0000-000000000011')
    and not private.can_delete_media_object(
      '65000000-0000-0000-0000-000000000004',
      '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000001/issues/64000000-0000-0000-0000-000000000011/other-unattached.jpg',
      '61000000-0000-0000-0000-000000000001'
    ),
  'the rejected issue attachment cannot mint a cleanup permission'
);
select throws_matching(
  $$update public.site_issues set photo =
      '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000001/issues/64000000-0000-0000-0000-000000000008/other-unattached.jpg'
    where id = '64000000-0000-0000-0000-000000000008'$$,
  'existing upload owned by you',
  'an employee cannot correct an issue with another user’s unattached upload'
);
select ok(
  not private.can_delete_media_object(
    '65000000-0000-0000-0000-000000000007',
    '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000001/issues/64000000-0000-0000-0000-000000000008/other-unattached.jpg',
    '61000000-0000-0000-0000-000000000001'
  ),
  'the rejected issue correction cannot mint a cleanup permission'
);
select throws_matching(
  $$update public.site_issues set photo =
      '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000001/issues/64000000-0000-0000-0000-000000000008/missing.jpg'
    where id = '64000000-0000-0000-0000-000000000008'$$,
  'existing upload owned by you',
  'an otherwise valid path cannot be attached without a Storage object'
);
select lives_ok(
  $$update public.site_issues set title = 'Edited without changing photo',
      photo = photo
    where id = '64000000-0000-0000-0000-000000000008'$$,
  'another employee can edit ordinary issue fields without re-owning the photo'
);
select throws_matching(
  $$update public.site_issues set id =
      '64000000-0000-0000-0000-000000000012'
    where id = '64000000-0000-0000-0000-000000000008'$$,
  'must belong to this issue record',
  'changing a photographed record ID cannot strand its old photo path'
);
select lives_ok(
  $$update public.site_issues set photo =
      '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000001/issues/64000000-0000-0000-0000-000000000008/replacement.jpg'
    where id = '64000000-0000-0000-0000-000000000008'$$,
  'another authorized employee may replace the owner’s photo'
);
select ok(
  private.can_delete_media_object(
    '65000000-0000-0000-0000-000000000001',
    '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000001/issues/64000000-0000-0000-0000-000000000008/north.jpg',
    '61000000-0000-0000-0000-000000000001'
  ),
  'the editor who detached another user’s photo gains cleanup permission'
);
select ok(
  not private.can_delete_media_object(
    '65000000-0000-0000-0000-000000000007',
    '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000001/issues/64000000-0000-0000-0000-000000000008/north.jpg',
    '61000000-0000-0000-0000-000000000001'
  ),
  'a cleanup grant cannot be reused for a different Storage object ID'
);
select ok(
  not private.can_delete_media_object(
    '65000000-0000-0000-0000-000000000006',
    '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000001/issues/64000000-0000-0000-0000-000000000008/replacement.jpg',
    '61000000-0000-0000-0000-000000000002'
  ),
  'the replacement remains protected while still attached'
);
select lives_ok(
  $$delete from public.site_issues where id =
      '64000000-0000-0000-0000-000000000009'$$,
  'an authorized employee can delete a record with an owner-uploaded photo'
);
select ok(
  private.can_delete_media_object(
    '65000000-0000-0000-0000-000000000005',
    '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000001/issues/64000000-0000-0000-0000-000000000009/to-delete.jpg',
    '61000000-0000-0000-0000-000000000001'
  ),
  'the deleting employee gains cleanup permission for the former owner’s photo'
);

select lives_ok(
  $$select pg_temp.save_attendance(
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
  $$select pg_temp.save_attendance(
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
select throws_ok(
  $$select public.save_technical_attendance_day(
      '63000000-0000-0000-0000-000000000001', current_date, '[]'::jsonb
    )$$,
  'PT428', null, 'older clients cannot save a day without the original revision'
);
select throws_ok(
  $$delete from public.technical_attendance where project_id =
      '63000000-0000-0000-0000-000000000001' and record_date = current_date$$,
  '42501', null, 'older clients cannot clear a day by deleting directly'
);
select lives_ok(
  $$select public.clear_technical_attendance_day(site, current_date,
      public.read_technical_attendance_day(site, current_date, null)->>'revision', gen_random_uuid())
    from (values ('63000000-0000-0000-0000-000000000001'::uuid)) as project(site)$$,
  'employees retain the existing audited Clear day behavior through its guarded RPC'
);
select is(
  (select count(*) from public.technical_attendance), 0::bigint,
  'Clear day removes the selected attendance sheet'
);
select lives_ok(
  $$select public.save_web_technical_attendance_day(site, current_date,
      public.read_technical_attendance_day(site, current_date)->>'revision', gen_random_uuid(),
      '[{"employee_id":"64000000-0000-0000-0000-000000000001","status":"absent","notes":""}]'::jsonb
    ) from (values ('63000000-0000-0000-0000-000000000001'::uuid)) as project(site)$$,
  'Website can save attendance after Mobile saves and the guarded clear'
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
  'Insufficient stock in bags. Incompatible units are kept separate',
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
  'Tracking entry permission is not available for this metric',
  'employee grants do not allow store usage in an unassigned project'
);
select throws_ok(
  $$insert into public.concrete_consumption (
      organization_id, project_id, record_date, quantity, consumption_area
    ) values (
      '62000000-0000-0000-0000-000000000001',
      '63000000-0000-0000-0000-000000000001', current_date, 8.5, 'foundation'
    )$$,
  '42501', 'Tracking entry permission is not available for this metric. Contact your company Super Admin.',
  'employees cannot create records for the retired Concrete Consumption metric'
);
select throws_matching(
  $$insert into public.diesel_logs (
      id, organization_id, project_id, machine_id, record_date, litres,
      cost_per_litre, total_amount, meter_reading, meter_photo
    ) values (
      '64000000-0000-0000-0000-000000000013',
      '62000000-0000-0000-0000-000000000001',
      '63000000-0000-0000-0000-000000000001',
      '64000000-0000-0000-0000-000000000003', current_date,
      25, 92, 2300, 1300,
      '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000001/diesel/64000000-0000-0000-0000-000000000013/other-new-meter.jpg'
    )$$,
  'existing upload owned by you',
  'an employee cannot create a diesel log using another user’s meter upload'
);
select ok(
  not exists (select 1 from public.diesel_logs
    where id = '64000000-0000-0000-0000-000000000013')
    and not private.can_delete_media_object(
      '65000000-0000-0000-0000-000000000011',
      '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000001/diesel/64000000-0000-0000-0000-000000000013/other-new-meter.jpg',
      '61000000-0000-0000-0000-000000000001'
    ),
  'the rejected diesel attachment does not grant cleanup authority'
);
select lives_ok(
  $$insert into public.diesel_logs (
      id, organization_id, project_id, machine_id, record_date, litres,
      cost_per_litre, total_amount, meter_reading, meter_photo, bill_photo
    ) values (
      '64000000-0000-0000-0000-000000000005',
      '62000000-0000-0000-0000-000000000001',
      '63000000-0000-0000-0000-000000000001',
      '64000000-0000-0000-0000-000000000003', current_date,
      25, 92, 2300, 1300,
      '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000001/diesel/64000000-0000-0000-0000-000000000005/meter.jpg',
      '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000001/diesel/64000000-0000-0000-0000-000000000005/bill.jpg'
    )$$,
  'employees can record diesel against the shared project Machinery source'
);
select throws_matching(
  $$update public.diesel_logs set meter_photo =
      '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000001/diesel/64000000-0000-0000-0000-000000000005/other-meter.jpg'
    where id = '64000000-0000-0000-0000-000000000005'$$,
  'existing upload owned by you',
  'an employee cannot correct a diesel photo with another user’s upload'
);
select ok(
  not private.can_delete_media_object(
    '65000000-0000-0000-0000-000000000010',
    '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000001/diesel/64000000-0000-0000-0000-000000000005/other-meter.jpg',
    '61000000-0000-0000-0000-000000000001'
  ),
  'the rejected diesel correction does not grant cleanup authority'
);
select throws_matching(
  $$update public.diesel_logs set bill_photo =
      '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000001/diesel/64000000-0000-0000-0000-000000000005/other-bill.jpg'
    where id = '64000000-0000-0000-0000-000000000005'$$,
  'existing upload owned by you',
  'a diesel bill correction cannot attach another user’s upload'
);
select throws_matching(
  $$update public.diesel_logs set meter_photo =
      '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000002/diesel/64000000-0000-0000-0000-000000000005/meter.jpg'
    where id = '64000000-0000-0000-0000-000000000005'$$,
  'must belong to this diesel record',
  'a manipulated project path cannot be attached to a diesel record'
);
select throws_matching(
  $$update public.diesel_logs set id =
      '64000000-0000-0000-0000-000000000015'
    where id = '64000000-0000-0000-0000-000000000005'$$,
  'must belong to this diesel record',
  'a diesel record ID cannot change while its meter or bill photo uses the old ID'
);
select lives_ok(
  $$insert into public.account_entries (
      id, organization_id, project_id, record_date, entry_type, category_id,
      description, amount, payment_mode, party, photo
    ) select
      '64000000-0000-0000-0000-000000000006',
      organization_id, project_id, current_date, 'expense', id,
      'Site purchase', 1200, 'cash', 'Supplier',
      '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000001/accounts/64000000-0000-0000-0000-000000000006/receipt.jpg'
    from public.account_categories where name = 'Site Expense'$$,
  'the uploader can create a numbered site account entry with a receipt'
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
select throws_matching(
  $$update public.account_entries set photo =
      '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000001/accounts/64000000-0000-0000-0000-000000000006/other-receipt.jpg'
    where entry_number = 'SITE-0001'$$,
  'existing upload owned by you',
  'an employee cannot correct a receipt with another user’s upload'
);
select ok(
  not private.can_delete_media_object(
    '65000000-0000-0000-0000-000000000014',
    '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000001/accounts/64000000-0000-0000-0000-000000000006/other-receipt.jpg',
    '61000000-0000-0000-0000-000000000001'
  ),
  'the rejected receipt correction does not grant cleanup authority'
);
select lives_ok(
  $$update public.account_entries set photo =
      organization_id::text || '/' || project_id::text ||
      '/accounts/' || id::text || '/receipt-corrected.jpg'
    where entry_number = 'SITE-0001'$$,
  'the uploader can correct a record-scoped receipt photo'
);
select throws_matching(
  $$update public.account_entries set id =
      '64000000-0000-0000-0000-000000000016'
    where entry_number = 'SITE-0001'$$,
  'must belong to this account record',
  'an account record ID cannot strand its receipt photo at the old path'
);
select throws_matching(
  $$insert into public.account_entries (
      id, organization_id, project_id, record_date, entry_type, category_id,
      description, amount, payment_mode, party, photo
    ) select
      '64000000-0000-0000-0000-000000000014',
      organization_id, project_id, current_date, 'expense', id,
      'Forged receipt', 50, 'cash', 'Supplier',
      '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000001/accounts/64000000-0000-0000-0000-000000000014/other-new-receipt.jpg'
    from public.account_categories where name = 'Site Expense'$$,
  'existing upload owned by you',
  'an employee cannot create an account entry with another user’s receipt'
);
select ok(
  not exists (select 1 from public.account_entries
    where id = '64000000-0000-0000-0000-000000000014')
    and not private.can_delete_media_object(
      '65000000-0000-0000-0000-000000000015',
      '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000001/accounts/64000000-0000-0000-0000-000000000014/other-new-receipt.jpg',
      '61000000-0000-0000-0000-000000000001'
    ),
  'the rejected account attachment does not grant cleanup authority'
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
  'Definitions with historical entries cannot be deleted',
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
  'Tracking entry permission is not available for this metric',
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
select set_config('request.jwt.claim.sub', '61000000-0000-0000-0000-000000000001', true);
select set_config('request.jwt.claims', '{"sub":"61000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
set local role authenticated;

select lives_ok(
  $$update public.diesel_logs set notes = 'Owner corrected description',
      meter_photo = meter_photo
    where id = '64000000-0000-0000-0000-000000000005'$$,
  'another authorized editor can retain the uploader’s diesel photo'
);
select lives_ok(
  $$update public.account_entries set description = 'Owner corrected entry',
      photo = photo
    where id = '64000000-0000-0000-0000-000000000006'$$,
  'another authorized editor can retain the uploader’s account receipt'
);
select lives_ok(
  $$update public.diesel_logs set meter_photo =
      '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000001/diesel/64000000-0000-0000-0000-000000000005/replacement-meter.jpg'
    where id = '64000000-0000-0000-0000-000000000005'$$,
  'the authorized editor can replace a coworker’s diesel photo with their own upload'
);
select ok(
  private.can_delete_media_object(
    '65000000-0000-0000-0000-000000000008',
    '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000001/diesel/64000000-0000-0000-0000-000000000005/meter.jpg',
    '61000000-0000-0000-0000-000000000002'
  ),
  'the detaching editor can clean up the coworker’s former diesel photo'
);
select lives_ok(
  $$update public.account_entries set photo = null
    where id = '64000000-0000-0000-0000-000000000006'$$,
  'the authorized editor can detach a coworker’s receipt'
);
select ok(
  private.can_delete_media_object(
    '65000000-0000-0000-0000-000000000013',
    '62000000-0000-0000-0000-000000000001/63000000-0000-0000-0000-000000000001/accounts/64000000-0000-0000-0000-000000000006/receipt-corrected.jpg',
    '61000000-0000-0000-0000-000000000002'
  ),
  'the detaching editor can clean up the coworker’s former account receipt'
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
