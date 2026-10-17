-- Registration has two trusted entry points: a captured first subscription
-- payment, or an unexpired invitation for an Employee's confirmed email.
-- Existing users are unchanged. SQL maintenance by postgres remains possible;
-- Auth API requests run as supabase_auth_admin and must pass this gate.
alter table public.registration_checkouts
  add column existing_account boolean not null default false;

create function private.assert_registration_auth_evidence(
  target_id uuid, target_email text, app_metadata jsonb, confirmed_at timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
declare
  checkout public.registration_checkouts%rowtype;
  normalized_email text := lower(btrim(target_email));
  registration_id text := app_metadata->>'constat_registration';
begin
  if normalized_email is null or normalized_email = '' then
    raise exception 'A verified checkout or Employee invitation is required.' using errcode = '42501';
  end if;
  if confirmed_at is not null then
    raise exception 'Email confirmation must follow account creation.' using errcode = '42501';
  end if;

  if registration_id is not null then
    select * into checkout from public.registration_checkouts
    where id::text = registration_id;
    if checkout.id is null or checkout.existing_account
      or checkout.actor_id is distinct from target_id
      or checkout.email is distinct from normalized_email
      or checkout.account_started_at is null
      or checkout.claimed_at is not null then
      raise exception 'A verified checkout is required before account creation.' using errcode = '42501';
    end if;
    perform private.check_registration_payment(checkout, checkout.verified_facts, checkout.verified_at);
    return;
  end if;

  if exists (
    select 1 from public.employee_invitations invitation
    join public.organizations company on company.id = invitation.organization_id
    where invitation.invitee_email = normalized_email
      and invitation.status = 'pending'
      and invitation.expires_at > now()
      and company.status = 'active'
  ) then return; end if;

  raise exception 'A verified checkout or valid Employee invitation is required before signup.'
    using errcode = '42501';
end;
$$;
revoke all on function private.assert_registration_auth_evidence(uuid,text,jsonb,timestamptz)
  from public, anon, authenticated, service_role;

create function private.require_registration_auth_evidence()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if session_user <> 'postgres' then
    perform private.assert_registration_auth_evidence(
      new.id,new.email,new.raw_app_meta_data,new.email_confirmed_at);
  end if;
  return new;
end;
$$;
revoke all on function private.require_registration_auth_evidence()
  from public, anon, authenticated, service_role;
create trigger auth_users_require_registration_evidence
before insert on auth.users for each row
execute function private.require_registration_auth_evidence();

-- The former self-service company RPC must never create an unpaid owner.
create or replace function public.create_organization_with_owner(organization_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
begin
  raise exception 'Start a company through a verified subscription checkout.'
    using errcode = '42501';
end;
$$;
revoke execute on function public.create_organization_with_owner(text)
  from public, anon, authenticated;

-- A confirmed account without any company may reserve its own first checkout.
-- The server derives existing_actor from its authenticated session; clients
-- cannot write reservations or select another account through the Data API.
create function public.reserve_registration_checkout(request_id uuid, customer_email text,
  company text, site text, site_location text, starts date, payment_mode text,
  target_plan text, existing_actor uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r public.registration_checkouts%rowtype;
  normalized text := lower(btrim(customer_email));
  existing_user auth.users%rowtype;
begin
  perform private.require_registration_backend();
  if request_id is null or payment_mode is distinct from private.payment_mode() then
    raise exception 'Invalid registration mode.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('registration:'||payment_mode||':'||normalized,0));
  if existing_actor is not null then
    perform pg_advisory_xact_lock(hashtextextended(existing_actor::text,0));
    select * into existing_user from auth.users where id = existing_actor;
    if existing_user.id is null or existing_user.email_confirmed_at is null
      or lower(existing_user.email) is distinct from normalized
      or exists(select 1 from public.organization_memberships where profile_id = existing_actor) then
      raise exception 'This account cannot start a new company checkout.' using errcode = '42501';
    end if;
  end if;
  select * into r from public.registration_checkouts where id=request_id for update;
  if found then
    if r.email is distinct from normalized or r.provider_mode is distinct from payment_mode
      or r.plan_id is distinct from target_plan or r.company_name is distinct from btrim(company)
      or r.site_name is distinct from btrim(site) or r.location is distinct from btrim(site_location)
      or r.existing_account is distinct from (existing_actor is not null)
      or (existing_actor is not null and r.actor_id is distinct from existing_actor) then
      raise exception 'Checkout details are immutable.' using errcode = '22023';
    end if;
    return jsonb_build_object('created',false,'checkout',to_jsonb(r));
  end if;
  if exists(select 1 from public.registration_checkouts where provider_mode=payment_mode and email=normalized)
    or (existing_actor is null and exists(select 1 from auth.users where lower(email)=normalized)) then
    raise exception 'Use the existing account or checkout; a second subscription will not be created.'
      using errcode='23505';
  end if;
  insert into public.registration_checkouts
    (id,email,provider_mode,plan_id,actor_id,existing_account,company_name,site_name,location,start_date)
  values
    (request_id,normalized,payment_mode,target_plan,coalesce(existing_actor,gen_random_uuid()),
      existing_actor is not null,btrim(company),btrim(site),btrim(site_location),null)
  returning * into r;
  return jsonb_build_object('created',true,'checkout',to_jsonb(r));
end;
$$;
revoke all on function public.reserve_registration_checkout(uuid,text,text,text,text,date,text,text,uuid)
  from public, anon, authenticated;
grant execute on function public.reserve_registration_checkout(uuid,text,text,text,text,date,text,text,uuid)
  to service_role;

-- Keep old deployed callers safe during the application rollout.
create or replace function public.reserve_registration_checkout(request_id uuid, customer_email text,
  company text, site text, site_location text, starts date, payment_mode text, target_plan text)
returns jsonb language sql security definer set search_path = '' as $$
  select public.reserve_registration_checkout(request_id,customer_email,company,site,
    site_location,starts,payment_mode,target_plan,null::uuid);
$$;

create or replace function public.begin_registration_account(target_checkout uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare r public.registration_checkouts%rowtype;
begin
  perform private.require_registration_backend();
  select * into r from public.registration_checkouts where id=target_checkout for update;
  perform private.check_registration_payment(r,r.verified_facts,r.verified_at);
  if r.existing_account then
    raise exception 'Use the confirmed existing account.' using errcode='22023';
  end if;
  if exists(select 1 from auth.users where id=r.actor_id and lower(email)=r.email) then
    return false;
  end if;
  if exists(select 1 from auth.users where lower(email)=r.email or id=r.actor_id) then
    raise exception 'An account already exists. Use Login.' using errcode='23505';
  end if;
  -- A lost admin.createUser response can be retried with the same reserved ID.
  if r.account_started_at is not null then return true; end if;
  update public.registration_checkouts set account_started_at=now() where id=r.id;
  return true;
end;
$$;

create or replace function public.claim_registration_checkout(target_checkout uuid, actor uuid,
  facts jsonb, checked timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.registration_checkouts%rowtype; u auth.users%rowtype; result text;
begin
  perform private.require_registration_backend();
  select * into r from public.registration_checkouts where id=target_checkout for update;
  select * into u from auth.users where id=actor;
  if r.id is null or u.id is null or actor is distinct from r.actor_id
    or lower(u.email) is distinct from r.email or u.email_confirmed_at is null
    or (not r.existing_account and
      (u.raw_app_meta_data->>'constat_registration' is distinct from r.id::text
        or r.account_started_at is null)) then
    raise exception 'The matching email-confirmed account is required.' using errcode='42501';
  end if;
  if r.claimed_at is not null then
    return jsonb_build_object('organizationId',r.organization_id,'projectId',r.project_id,'alreadyClaimed',true);
  end if;
  perform private.check_registration_payment(r,facts,checked);
  if r.verified_facts#>>'{payment,id}' is distinct from facts#>>'{payment,id}'
    or r.verified_facts#>>'{invoice,id}' is distinct from facts#>>'{invoice,id}' then
    raise exception 'Paid checkout binding mismatch.' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(actor::text,0));
  if exists(select 1 from public.organization_memberships where profile_id=actor) then
    raise exception 'This account already belongs to a company.' using errcode='23505';
  end if;
  insert into public.organizations(id,name,created_by,updated_by)
    values(r.organization_id,r.company_name,actor,actor);
  insert into public.organization_memberships(organization_id,profile_id,role,status,approved_at,approved_by,created_by,updated_by)
    values(r.organization_id,actor,'super_admin','approved',now(),actor,actor,actor);
  insert into public.projects(id,organization_id,name,site_name,location,start_date,requires_payment,created_by,updated_by)
    values(r.project_id,r.organization_id,r.site_name,r.site_name,r.location,null,true,actor,actor);
  if r.provider_mode='test' then
    insert into public.razorpay_test_subscriptions(id,organization_id,created_by,project_ids,plan_id,quantity,
      expected_amount_paise,subscription_id,created_at,linked_at)
      values(r.link_id,r.organization_id,actor,array[r.project_id],r.plan_id,1,299900,r.subscription_id,r.created_at,r.linked_at);
    insert into public.razorpay_test_subscription_sites(link_id,organization_id,project_id)
      values(r.link_id,r.organization_id,r.project_id);
    result := public.recover_razorpay_test_charge(r.link_id,facts,checked);
  else
    insert into public.razorpay_live_subscriptions(id,organization_id,created_by,project_ids,plan_id,quantity,
      expected_amount_paise,subscription_id,created_at,linked_at)
      values(r.link_id,r.organization_id,actor,array[r.project_id],r.plan_id,1,299900,r.subscription_id,r.created_at,r.linked_at);
    insert into public.razorpay_live_subscription_sites(link_id,organization_id,project_id)
      values(r.link_id,r.organization_id,r.project_id);
    result := public.recover_razorpay_live_charge(r.link_id,facts,checked);
  end if;
  if result not in ('settled','already_settled') then
    raise exception 'Verified paid access could not be attached.' using errcode='22023';
  end if;
  update public.registration_checkouts
    set account_started_at=coalesce(account_started_at,now()),claimed_at=now()
    where id=r.id;
  return jsonb_build_object('organizationId',r.organization_id,'projectId',r.project_id,'alreadyClaimed',false);
end;
$$;
