begin;
-- Rollback-only staging test. Fixture Auth, invitation and checkout rows vanish.
do $$
declare
  owner_id uuid := gen_random_uuid();
  other_id uuid := gen_random_uuid();
  checkout_id uuid := gen_random_uuid();
  invitation_id uuid := gen_random_uuid();
  owner_email text := 'registration-existing-'||gen_random_uuid()::text||'@example.test';
  employee_email text := 'registration-invited-'||gen_random_uuid()::text||'@example.test';
  company_id uuid;
  answer jsonb;
begin
  select id into company_id from public.organizations where status='active' order by created_at limit 1;
  if company_id is null then raise exception 'Active fixture company required.'; end if;

  begin
    perform private.assert_registration_auth_evidence(other_id,owner_email,
      jsonb_build_object('role','super_admin','payment_status','paid'),null);
    raise exception 'Metadata bypassed unpaid Auth guard.';
  exception when insufficient_privilege then null; end;
  begin
    perform private.assert_registration_auth_evidence(other_id,owner_email,
      jsonb_build_object('constat_registration',checkout_id::text),null);
    raise exception 'Unknown checkout bypassed Auth guard.';
  exception when insufficient_privilege then null; end;

  insert into public.employee_invitations(id,organization_id,invitee_email,expires_at)
    values(invitation_id,company_id,employee_email,now()+interval '1 day');
  perform private.assert_registration_auth_evidence(other_id,employee_email,'{}',null);
  begin
    perform private.assert_registration_auth_evidence(other_id,owner_email,'{}',null);
    raise exception 'Invitation did not bind signup email.';
  exception when insufficient_privilege then null; end;
  begin
    perform private.assert_registration_auth_evidence(other_id,employee_email,'{}',now());
    raise exception 'Preconfirmed signup bypassed confirmation.';
  exception when insufficient_privilege then null; end;
  update public.employee_invitations set expires_at=now()-interval '1 second' where id=invitation_id;
  begin
    perform private.assert_registration_auth_evidence(other_id,employee_email,'{}',null);
    raise exception 'Expired invitation bypassed Auth guard.';
  exception when insufficient_privilege then null; end;

  insert into auth.users(instance_id,id,aud,role,email,email_confirmed_at,raw_user_meta_data,raw_app_meta_data,created_at,updated_at)
    values('00000000-0000-0000-0000-000000000000',owner_id,'authenticated','authenticated',owner_email,now(),
      jsonb_build_object('full_name','Existing registration SQL','username','reg_existing_'||left(owner_id::text,8)),
      '{}',now(),now());
  perform set_config('request.jwt.claim.role','service_role',true);
  answer := public.reserve_registration_checkout(checkout_id,owner_email,'New paid company','First site','Location',null,
    private.payment_mode(),'plan_RegistrationSql',owner_id);
  if answer->>'created'<>'true' or answer#>>'{checkout,existing_account}'<>'true'
    or (answer#>>'{checkout,actor_id}')::uuid is distinct from owner_id then
    raise exception 'Existing account checkout was not bound to its owner.';
  end if;
  answer := public.reserve_registration_checkout(checkout_id,owner_email,'New paid company','First site','Location',null,
    private.payment_mode(),'plan_RegistrationSql',owner_id);
  if answer->>'created'<>'false' then raise exception 'Existing checkout replay changed reservation.'; end if;
  begin
    perform public.begin_registration_account(checkout_id);
    raise exception 'Existing account was recreated by checkout.';
  exception when invalid_parameter_value then null; end;
  if exists(select 1 from public.organization_memberships where profile_id=owner_id)
    or exists(select 1 from public.projects where organization_id=(answer#>>'{checkout,organization_id}')::uuid) then
    raise exception 'Unpaid existing account created company or site.';
  end if;

  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  perform set_config('request.jwt.claim.role','authenticated',true);
  set local role authenticated;
  begin
    perform public.create_organization_with_owner('Unpaid bypass');
    raise exception 'Old onboarding RPC created an unpaid company.';
  exception when insufficient_privilege then null; end;
  reset role;
end;
$$;
rollback;
