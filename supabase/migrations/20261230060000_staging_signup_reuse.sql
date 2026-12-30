-- Keep every historical actor, provider binding and payment. Only a deliberately
-- closed Test Mode checkout stops reserving the normalized address.
alter table public.registration_checkouts add column closed_at timestamptz,
  add constraint registration_close_test_only check (closed_at is null or provider_mode='test');
create unique index registration_reserved_email on public.registration_checkouts(provider_mode,email)
  where closed_at is null;
alter table public.registration_checkouts drop constraint registration_checkouts_provider_mode_email_key;

create function private.protect_closed_signup() returns trigger
language plpgsql set search_path='' as $$
begin
  raise exception 'Closed signups are read-only.' using errcode='42501';
end;
$$;
create trigger protect_closed_signup before update or delete on public.registration_checkouts
  for each row when (old.closed_at is not null) execute function private.protect_closed_signup();

-- Use the same per-email lock for both reserve and release. Reject even
-- idempotent replays of an archived checkout ID.
create or replace function public.reserve_registration_checkout(request_id uuid, customer_email text,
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
    if r.closed_at is not null or r.email is distinct from normalized or r.provider_mode is distinct from payment_mode
      or r.plan_id is distinct from target_plan or r.company_name is distinct from btrim(company)
      or r.site_name is distinct from btrim(site) or r.location is distinct from btrim(site_location)
      or r.existing_account is distinct from (existing_actor is not null)
      or (existing_actor is not null and r.actor_id is distinct from existing_actor) then
      raise exception 'Checkout details are immutable.' using errcode = '22023';
    end if;
    return jsonb_build_object('created',false,'checkout',to_jsonb(r));
  end if;
  if exists(select 1 from public.registration_checkouts where provider_mode=payment_mode and email=normalized and closed_at is null)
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

create or replace function public.registration_account_step(target_checkout uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  r public.registration_checkouts%rowtype;
  u auth.users%rowtype;
  account_id uuid;
begin
  perform private.require_registration_backend();
  select * into r from public.registration_checkouts where id=target_checkout and closed_at is null;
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

create or replace function public.issue_registration_recovery(customer_email text, target_plan text, token_digest text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare target uuid;
begin
  perform private.require_registration_backend();
  select id into target from public.registration_checkouts
    where provider_mode=private.payment_mode() and email=customer_email and plan_id=target_plan
      and closed_at is null and (provider_mode='test' or
        (subscription_id is not null and review_at is null and verified_at is not null)) for update;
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

create or replace function public.consume_registration_recovery(target_plan text, token_digest text)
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
      and c.closed_at is null
    for update of c,t;
  if not found then return null; end if;
  update private.registration_recovery set digest=null where checkout_id=r.id;
  -- An inbox link permits viewing the original checkout, never account
  -- creation, site access, or starting a second subscription by itself.
  if r.review_at is not null or r.subscription_id is null then
    if r.provider_mode='test' then return coalesce(r.recovery_user_id,r.id); end if;
    return null;
  end if;
  if r.verified_at is null then
    if r.provider_mode='test' and r.account_started_at is null and r.claimed_at is null
      then return r.id; end if;
    return null;
  end if;
  step := public.registration_account_step(r.id);
  -- A confirmed inbox can see a support notice for an orphaned site.
  -- begin_registration_account still requires 'setup' and claim requires Auth.
  if step='review' and r.provider_mode<>'test' then return null; end if;
  if step='recover' then
    update public.registration_checkouts set recovery_user_id=gen_random_uuid()
      where id=r.id returning recovery_user_id into r.recovery_user_id;
  end if;
  -- Rotate the cookie identifier for a deleted identity. A browser holding
  -- the original checkout cookie cannot set the replacement's password.
  return coalesce(r.recovery_user_id,r.id);
end;
$$;
-- No Data API endpoint. Both operations require a project administrator
-- running the pinned CLI against the staging database.
create table private.staging_signup_releases (
  checkout_id uuid primary key references public.registration_checkouts(id),
  released_at timestamptz not null,
  released_by text not null default session_user,
  approval_reference text not null check (length(btrim(approval_reference)) between 5 and 160),
  preview jsonb not null,
  evidence jsonb not null
);
revoke all on private.staging_signup_releases from public, anon, authenticated, service_role;

create function private.staging_signup_preview(address text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  r public.registration_checkouts%rowtype;
  actor uuid;
  result jsonb;
begin
  if current_user <> 'postgres' or private.payment_mode() is distinct from 'test'
    or not exists(select 1 from vault.decrypted_secrets
      where name='constat_staging_website_origin'
        and decrypted_secret='https://constat-staging.yadavrishik22.workers.dev')
    then raise exception 'Pinned staging administrator required.' using errcode='42501'; end if;
  address := lower(btrim(address));
  select * into r from public.registration_checkouts
    where provider_mode='test' and email=address and closed_at is null;
  actor := coalesce(r.recovery_user_id, r.actor_id, (select id from auth.users where lower(email)=address));
  select jsonb_build_object(
    'email',address,'account',actor,
    'auth', (select jsonb_agg(jsonb_build_object('id',u.id,'confirmed',u.email_confirmed_at is not null,
      'email_matches',lower(u.email)=address) order by u.id) from auth.users u
      where lower(u.email)=address or u.id in (actor,r.actor_id)),
    'deleted_at',(select deleted_at from private.auth_actor_history where id=actor),
    'checkout',r.id,'claimed_at',r.claimed_at,'review_at',r.review_at,
    'subscription',r.subscription_id,'plan',r.plan_id,'last_verified_status',r.verified_facts->>'subscription_status',
    'terminal_status',s.terminal_status,'cancellation',mg.cancellation_state,
    'invoice',r.verified_facts#>>'{invoice,id}','payment',r.verified_facts#>>'{payment,id}',
    'paid_until',to_timestamp((r.verified_facts#>>'{invoice,end}')::double precision),
    'company',coalesce(o.name,r.company_name),'company_id',o.id,
    'site',coalesce(p.name,r.site_name),'site_id',p.id,'site_status',p.status,
    'members',m.members,'admins',m.admins,'only_admin',m.admins=1 and m.owns,
    'memberships',(select jsonb_agg(jsonb_build_object('company',a.organization_id,'role',a.role,
      'status',a.status,'only_admin',a.role='super_admin' and a.status='approved' and
      not exists(select 1 from public.organization_memberships other where other.organization_id=a.organization_id
        and other.role='super_admin' and other.status='approved' and other.profile_id<>a.profile_id))
      order by a.organization_id) from public.organization_memberships a where a.profile_id in (actor,r.actor_id)),
    'prior_releases',(select count(*) from public.registration_checkouts where provider_mode='test' and email=address and closed_at is not null),
    'binding',jsonb_build_object('actor_id',r.actor_id,'link_id',r.link_id,'organization_id',r.organization_id,
      'project_id',r.project_id,'plan_id',r.plan_id,'created_at',r.created_at,'linked_at',r.linked_at,
      'provider_mode',r.provider_mode,'subscription_id',r.subscription_id)
  ) into result
    from (select count(*) members, count(*) filter(where status='approved' and role='super_admin') admins,
          bool_or(profile_id=actor and status='approved' and role='super_admin') owns
          from public.organization_memberships where organization_id=r.organization_id) m
    left join public.organizations o on o.id=r.organization_id
    left join public.projects p on p.id=r.project_id
    left join public.razorpay_test_subscriptions s on s.id=r.link_id
    left join public.razorpay_test_subscription_management mg on mg.link_id=r.link_id;
  return result;
end;
$$;

create function private.release_staging_signup(address text, target uuid, expected jsonb,
  proof jsonb, approval text) returns uuid language plpgsql security invoker set search_path='' as $$
declare
  r public.registration_checkouts%rowtype;
  preview jsonb;
  facts jsonb := proof->'facts';
  checked timestamptz := (proof->>'checked')::timestamptz;
  ended timestamptz := to_timestamp((facts->>'ended_at')::double precision);
  paid_end timestamptz := to_timestamp((facts->>'latest_paid_end')::double precision);
begin
  address := lower(btrim(address));
  perform pg_advisory_xact_lock(hashtextextended('registration:test:'||address,0));
  select * into r from public.registration_checkouts where id=target and email=address
    and provider_mode='test' and closed_at is null for update;
  preview := private.staging_signup_preview(address);
  if r.id is null or preview is distinct from expected or r.review_at is not null
    or r.subscription_id is null or preview->>'auth' is not null or preview->>'memberships' is not null
    or (preview->>'members')::int<>0
    or exists(select 1 from public.profiles where id in (r.actor_id,r.recovery_user_id))
    or exists(select 1 from public.projects where (organization_id=r.organization_id or id=r.project_id)
      and (id<>r.project_id or status<>'completed' or organization_id<>r.organization_id))
    or exists(select 1 from public.razorpay_test_subscriptions where organization_id=r.organization_id and
      (id<>r.link_id or subscription_id is distinct from r.subscription_id))
    or (r.claimed_at is not null and (preview->>'site_status' is distinct from 'completed'
      or preview->>'company_id' is null or preview->>'deleted_at' is null))
    then raise exception 'Review changed, uncertain, active or shared signup.' using errcode='42501'; end if;

  if checked is null or checked not between clock_timestamp()-interval '2 minutes' and clock_timestamp()+interval '5 seconds'
    or facts->>'subscription' is distinct from r.subscription_id or facts->>'plan' is distinct from r.plan_id
    or facts->>'link' is distinct from r.link_id::text or facts->>'company' is distinct from r.organization_id::text
    or facts->'quantity' is distinct from '1'::jsonb or facts->'invoices_checked' is distinct from 'true'::jsonb
    or coalesce(facts->>'status','') not in ('expired','cancelled','completed')
    or ended is null or ended not between r.created_at-interval '1 second' and clock_timestamp()
    or paid_end is null or paid_end not between to_timestamp(0) and clock_timestamp()
    or (r.verified_at is not null and (preview->>'paid_until' is null or (preview->>'paid_until')::timestamptz>paid_end))
    or (r.verified_at is null and paid_end<>to_timestamp(0))
    or exists(select 1 from public.razorpay_test_charges where link_id=r.link_id and period_end>paid_end)
    then raise exception 'Fresh matching terminal subscription and ended periods required.' using errcode='22023'; end if;

  insert into private.staging_signup_releases(checkout_id,released_at,approval_reference,preview,evidence)
    values(r.id,now(),approval,preview,proof);
  update private.registration_recovery set digest=null where checkout_id=r.id;
  update public.registration_checkouts set closed_at=now() where id=r.id;
  return r.id;
end;
$$;
revoke all on function private.staging_signup_preview(text),
  private.release_staging_signup(text,uuid,jsonb,jsonb,text),private.protect_closed_signup()
  from public,anon,authenticated,service_role;
