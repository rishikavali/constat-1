-- actor_id is part of the immutable Razorpay notes and payment evidence.
-- A deleted Auth UUID is also permanently reserved by auth_actor_history.
-- Only a redeemed inbox link can reserve a different, brand-new Auth UUID.
alter table public.registration_checkouts
  add column recovery_user_id uuid unique,
  add constraint registration_recovery_is_separate check (
    recovery_user_id is null or
    (not existing_account and account_started_at is not null and recovery_user_id <> actor_id)
  );

create table private.registration_recovery (
  checkout_id uuid primary key references public.registration_checkouts(id) on delete cascade,
  digest text unique check (digest ~ '^[a-f0-9]{64}$'),
  sent_at timestamptz not null,
  window_start timestamptz not null,
  sends integer not null
);
revoke all on private.registration_recovery from public, anon, authenticated, service_role;

-- Only used after matching a signed session or inside the single-use link RPC.
create function public.registration_account_step(target_checkout uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  r public.registration_checkouts%rowtype;
  u auth.users%rowtype;
  account_id uuid;
begin
  perform private.require_registration_backend();
  select * into r from public.registration_checkouts where id=target_checkout;
  if not found or r.provider_mode is distinct from private.payment_mode()
    or r.review_at is not null or r.verified_at is null or r.subscription_id is null then
    return 'review';
  end if;
  account_id := coalesce(r.recovery_user_id,r.actor_id);
  select * into u from auth.users where id=account_id;
  if found then
    if lower(u.email) is distinct from r.email or u.deleted_at is not null
      or (not r.existing_account and (r.account_started_at is null or
        u.raw_app_meta_data->>'constat_registration' is distinct from r.id::text)) then
      return 'review';
    end if;
    if u.email_confirmed_at is not null then return 'login'; end if;
    if r.claimed_at is null and not r.existing_account then return 'confirm'; end if;
    return 'review';
  end if;
  -- Never recover a claimed workspace, reuse another account by email, or
  -- transfer ownership of any existing company, site or subscription.
  if r.claimed_at is not null or r.existing_account
    or exists(select 1 from auth.users where lower(email)=r.email)
    or exists(select 1 from public.profiles where id in (account_id,r.actor_id))
    or exists(select 1 from public.organization_memberships where profile_id in (account_id,r.actor_id))
    or exists(select 1 from public.organizations where id=r.organization_id or created_by=r.actor_id)
    or exists(select 1 from public.projects where id=r.project_id or organization_id=r.organization_id or created_by=r.actor_id)
    or exists(select 1 from public.razorpay_test_subscriptions where id=r.link_id or subscription_id=r.subscription_id)
    or exists(select 1 from public.razorpay_live_subscriptions where id=r.link_id or subscription_id=r.subscription_id)
  then return 'review'; end if;
  if exists(select 1 from private.auth_actor_history where id=account_id) then
    if r.account_started_at is not null and r.recovery_user_id is null
      and exists(select 1 from private.auth_actor_history where id=account_id and deleted_at is not null)
    then return 'recover'; end if;
    return 'review';
  end if;
  return 'setup';
end;
$$;

create function public.issue_registration_recovery(customer_email text, target_plan text, token_digest text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare target uuid;
begin
  perform private.require_registration_backend();
  select id into target from public.registration_checkouts
    where provider_mode=private.payment_mode() and email=customer_email and plan_id=target_plan
      and subscription_id is not null and verified_at is not null and review_at is null;
  if not found or token_digest is null then return false; end if;
  insert into private.registration_recovery as tickets (checkout_id,digest,sent_at,window_start,sends)
    values(target,token_digest,now(),now(),1)
    on conflict (checkout_id) do update set digest=excluded.digest, sent_at=now(),
      window_start=case when tickets.window_start <= now()-interval '1 hour' then now() else tickets.window_start end,
      sends=case when tickets.window_start <= now()-interval '1 hour' then 1 else tickets.sends+1 end
    where tickets.sent_at <= now()-interval '1 minute'
      and (tickets.sends < 4 or tickets.window_start <= now()-interval '1 hour');
  return found;
end;
$$;

create function public.consume_registration_recovery(target_plan text, token_digest text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  r public.registration_checkouts%rowtype;
  step text;
begin
  perform private.require_registration_backend();
  select c.* into r from private.registration_recovery t
    join public.registration_checkouts c on c.id=t.checkout_id
    where t.digest=token_digest and t.sent_at > now()-interval '15 minutes'
      and c.provider_mode=private.payment_mode() and c.plan_id=target_plan
    for update of t,c;
  if not found then return null; end if;
  update private.registration_recovery set digest=null where checkout_id=r.id;
  step := public.registration_account_step(r.id);
  if step='review' then return null; end if;
  if step='recover' then
    update public.registration_checkouts set recovery_user_id=gen_random_uuid()
      where id=r.id returning recovery_user_id into r.recovery_user_id;
  end if;
  -- Rotate the cookie identifier for a deleted identity. A browser holding
  -- the original checkout cookie cannot set the replacement's password.
  return coalesce(r.recovery_user_id,r.id);
end;
$$;
revoke all on function public.registration_account_step(uuid),
  public.issue_registration_recovery(text,text,text),public.consume_registration_recovery(text,text)
  from public,anon,authenticated;
grant execute on function public.registration_account_step(uuid),
  public.issue_registration_recovery(text,text,text),public.consume_registration_recovery(text,text)
  to service_role;

create or replace function public.begin_registration_account(target_checkout uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare r public.registration_checkouts%rowtype; step text;
begin
  perform private.require_registration_backend();
  select * into r from public.registration_checkouts where id=target_checkout for update;
  perform private.check_registration_payment(r,r.verified_facts,r.verified_at);
  if r.existing_account or r.claimed_at is not null then
    raise exception 'Use the confirmed existing account.' using errcode='22023';
  end if;
  step := public.registration_account_step(r.id);
  if step in ('confirm','login') then return false; end if;
  if step is distinct from 'setup' then
    raise exception 'Resume the verified signup or contact support.' using errcode='42501';
  end if;
  if r.account_started_at is null then
    update public.registration_checkouts set account_started_at=now() where id=r.id;
  end if;
  return true;
end;
$$;

-- Match Auth to the effective account without changing the evidence check.
create or replace function private.assert_registration_auth_evidence(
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
      or coalesce(checkout.recovery_user_id,checkout.actor_id) is distinct from target_id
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

-- Workspace ownership uses the confirmed identity. Billing attribution stays
-- with the original actor recorded in the provider notes.
create or replace function public.claim_registration_checkout(target_checkout uuid, actor uuid,
  facts jsonb, checked timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.registration_checkouts%rowtype; u auth.users%rowtype; result text;
begin
  perform private.require_registration_backend();
  select * into r from public.registration_checkouts where id=target_checkout for update;
  select * into u from auth.users where id=actor;
  if r.id is null or u.id is null or actor is distinct from coalesce(r.recovery_user_id,r.actor_id)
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
      values(r.link_id,r.organization_id,r.actor_id,array[r.project_id],r.plan_id,1,299900,r.subscription_id,r.created_at,r.linked_at);
    insert into public.razorpay_test_subscription_sites(link_id,organization_id,project_id)
      values(r.link_id,r.organization_id,r.project_id);
    result := public.recover_razorpay_test_charge(r.link_id,facts,checked);
  else
    insert into public.razorpay_live_subscriptions(id,organization_id,created_by,project_ids,plan_id,quantity,
      expected_amount_paise,subscription_id,created_at,linked_at)
      values(r.link_id,r.organization_id,r.actor_id,array[r.project_id],r.plan_id,1,299900,r.subscription_id,r.created_at,r.linked_at);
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
