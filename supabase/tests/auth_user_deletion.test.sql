-- Disposable relationship test. Every fixture and Auth deletion is rolled back.
begin;
create function pg_temp.assert(ok boolean, message text)
returns void language plpgsql as $$
begin
  if ok is distinct from true then raise exception 'FAIL: %', message; end if;
end;
$$;

do $$
declare
  owner_id uuid := gen_random_uuid();
  employee_id uuid := gen_random_uuid();
  replacement_id uuid := gen_random_uuid();
  company_id uuid;
  site_id uuid;
  subscription_link uuid;
  owner_email text := 'qa-delete-owner-' || replace(gen_random_uuid()::text, '-', '') || '@example.test';
  employee_email text := 'qa-delete-employee-' || replace(gen_random_uuid()::text, '-', '') || '@example.test';
  storage_path text;
begin
  insert into auth.users (
    instance_id, id, aud, role, email, email_confirmed_at,
    raw_user_meta_data, raw_app_meta_data, created_at, updated_at
  ) values
    ('00000000-0000-0000-0000-000000000000', owner_id, 'authenticated', 'authenticated', owner_email, now(),
      jsonb_build_object('full_name', 'Deletion test owner', 'username', 'delete_owner_' || left(owner_id::text, 8)), '{}', now(), now()),
    ('00000000-0000-0000-0000-000000000000', employee_id, 'authenticated', 'authenticated', employee_email, now(),
      jsonb_build_object('full_name', 'Deletion test employee', 'username', 'delete_employee_' || left(employee_id::text, 8)), '{}', now(), now());

  perform pg_temp.assert(
    (select count(*) from public.profiles where id in (owner_id, employee_id)) = 2,
    'Auth insert creates both profiles'
  );

  -- Populate the same audit references that blocked real Auth deletion.
  insert into public.organizations (name, created_by, updated_by)
    values ('Disposable Auth deletion company', owner_id, employee_id) returning id into company_id;
  insert into public.projects (organization_id, name, site_name, location, start_date, created_by, updated_by)
    values (company_id, 'Disposable deletion site', 'Deletion fixture', 'Test', current_date, owner_id, employee_id)
    returning id into site_id;

  insert into public.organization_memberships (organization_id, profile_id, role, status, approved_by, created_by, updated_by)
    values (company_id, owner_id, 'super_admin', 'approved', owner_id, owner_id, employee_id),
           (company_id, employee_id, 'employee', 'approved', owner_id, owner_id, employee_id);
  insert into public.project_memberships (organization_id, project_id, profile_id, granted_by, created_by, updated_by)
    values (company_id, site_id, owner_id, owner_id, owner_id, employee_id),
           (company_id, site_id, employee_id, owner_id, owner_id, employee_id);
  insert into public.employee_invitations (
    organization_id, invitee_email, status, expires_at, accepted_at, accepted_by, created_by, updated_by
  ) values (
    company_id, employee_email, 'accepted', now() + interval '1 day', now(), employee_id, owner_id, employee_id
  );
  insert into public.project_access_requests (
    organization_id, project_id, requested_by
  ) values (company_id, site_id, employee_id);

  insert into public.project_tracking_workspaces (
    id, organization_id, project_id, created_by, updated_by
  ) values (site_id, company_id, site_id, owner_id, owner_id);
  insert into public.razorpay_test_subscriptions (
    organization_id, created_by, project_ids, plan_id, quantity, expected_amount_paise
  ) values (
    company_id, owner_id, array[site_id], 'plan_DeletionFixture', 1, 299900
  ) returning id into subscription_link;
  insert into public.project_completions (
    project_id, organization_id, completed_by, payment_mode, reopened_at, reopened_by
  ) values (site_id, company_id, owner_id, 'test', now(), owner_id);

  update public.organizations set created_by = null, updated_by = null where id = company_id;
  perform pg_temp.assert(exists (
    select 1 from public.organizations
    where id = company_id and created_by = owner_id and updated_by = employee_id
  ), 'Ordinary audit-field protection remains active');

  storage_path := company_id::text || '/' || site_id::text || '/diesel/fixture/photo.jpg';
  insert into storage.objects (bucket_id, name, owner, owner_id)
    values ('constat-private-media', storage_path, owner_id, owner_id::text);

  begin
    delete from public.organization_memberships where profile_id = owner_id;
    raise exception 'FAIL: ordinary last-admin deletion was allowed';
  exception when raise_exception then
    if sqlerrm = 'FAIL: ordinary last-admin deletion was allowed' then raise; end if;
  end;

  delete from auth.users where id = employee_id;
  perform pg_temp.assert(not exists(select 1 from public.profiles where id = employee_id), 'Employee profile removed');
  perform pg_temp.assert(not exists(select 1 from public.organization_memberships where profile_id = employee_id), 'Employee company access removed');
  perform pg_temp.assert(not exists(select 1 from public.project_memberships where profile_id = employee_id), 'Employee site access removed');
  perform pg_temp.assert(not exists(select 1 from public.project_access_requests where requested_by = employee_id), 'Employee access requests removed');
  perform pg_temp.assert(exists(
    select 1 from public.employee_invitations
    where organization_id = company_id and status = 'accepted'
      and accepted_at is not null and accepted_by = employee_id
  ), 'Accepted invitation history retained');

  delete from auth.users where id = owner_id;
  perform pg_temp.assert(not exists(select 1 from public.profiles where id = owner_id), 'Owner profile removed');
  perform pg_temp.assert(not exists(select 1 from public.organization_memberships where organization_id = company_id), 'Last owner access removed');
  perform pg_temp.assert(not exists(select 1 from public.project_memberships where project_id = site_id), 'All site assignments removed');
  perform pg_temp.assert(exists(select 1 from public.organizations where id = company_id), 'Company retained');
  perform pg_temp.assert(exists(select 1 from public.projects where id = site_id), 'Site retained');
  perform pg_temp.assert(exists (
    select 1 from public.organizations
    where id = company_id and created_by = owner_id and updated_by = employee_id
  ), 'Company audit attribution retained');
  perform pg_temp.assert(exists (
    select 1 from public.projects
    where id = site_id and created_by = owner_id and updated_by = employee_id
  ), 'Site audit attribution retained');
  perform pg_temp.assert(exists(
    select 1 from public.razorpay_test_subscriptions
    where id = subscription_link and created_by = owner_id and organization_id = company_id
  ), 'Subscription history retained with original actor');
  perform pg_temp.assert(exists(
    select 1 from public.project_completions
    where project_id = site_id and completed_by = owner_id and reopened_by = owner_id
  ), 'Completion and reopening history retained');
  perform pg_temp.assert(exists(
    select 1 from public.project_tracking_workspaces
    where project_id = site_id and created_by = owner_id and updated_by = owner_id
  ), 'Tracking workspace retained');
  perform pg_temp.assert(exists(
    select 1 from storage.objects object
    where object.bucket_id = 'constat-private-media' and object.name = storage_path
      and object.owner is null and object.owner_id is null
  ), 'Storage object retained with ownership detached');
  perform pg_temp.assert((select count(*) from private.auth_actor_history
    where id in (owner_id, employee_id) and deleted_at is not null) = 2,
    'Historical actor identities retained without accounts');

  -- Deleting Auth without a registration reservation frees the email. The
  -- prospective signup still gets a different actor and no previous access.
  perform set_config('request.jwt.claim.role','service_role',true);
  perform pg_temp.assert((public.reserve_registration_checkout(gen_random_uuid(),owner_email,
    'Fresh test company','New site','Test',null,'test','plan_FreshTest',null)
      #>>'{checkout,actor_id}')::uuid<>owner_id,'Deleted login blocked a fresh signup or reused an actor');

  insert into auth.users (
    instance_id, id, aud, role, email, email_confirmed_at,
    raw_user_meta_data, raw_app_meta_data, created_at, updated_at
  ) values (
    '00000000-0000-0000-0000-000000000000', replacement_id, 'authenticated', 'authenticated', employee_email, now(),
    jsonb_build_object('full_name', 'Replacement test employee', 'username', 'delete_replacement_' || left(replacement_id::text, 8)), '{}', now(), now()
  );
  perform pg_temp.assert(not exists(
    select 1 from public.organization_memberships where profile_id = replacement_id
  ), 'Same-email registration has no old company access');
  perform pg_temp.assert(not exists(
    select 1 from public.project_memberships where profile_id = replacement_id
  ), 'Same-email registration has no old site access');
  perform pg_temp.assert(not exists(
    select 1 from public.employee_invitations
    where accepted_by = replacement_id
  ), 'Old invitation remains attached to original actor only');
end;
$$;
rollback;
