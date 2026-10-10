-- Payment-before-account onboarding. No Auth user, company or project is
-- created by reserving or authorizing checkout. Existing billing ledgers and
-- settlement functions remain authoritative after an email-confirmed claim.
create table public.registration_checkouts (
  id uuid primary key,
  email text not null check(email = lower(btrim(email)) and length(email) <= 254 and email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  provider_mode text not null check(provider_mode in ('test','live')),
  plan_id text not null check(plan_id ~ '^plan_[A-Za-z0-9]+$'),
  actor_id uuid not null unique default gen_random_uuid(),
  organization_id uuid not null unique default gen_random_uuid(),
  project_id uuid not null unique default gen_random_uuid(),
  link_id uuid not null unique default gen_random_uuid(),
  company_name text not null check(length(btrim(company_name)) between 1 and 200),
  site_name text not null check(length(btrim(site_name)) between 1 and 200),
  location text not null check(length(btrim(location)) between 1 and 200),
  start_date date not null,
  subscription_id text unique check(subscription_id ~ '^sub_[A-Za-z0-9]+$'),
  created_at timestamptz not null default now(),
  linked_at timestamptz,
  attempt_state text not null default 'created' check(attempt_state in ('created','abandoned','failed')),
  verified_facts jsonb,
  verified_at timestamptz,
  account_started_at timestamptz,
  claimed_at timestamptz,
  review_at timestamptz,
  unique(provider_mode,email),
  check((subscription_id is null) = (linked_at is null)),
  check((verified_facts is null) = (verified_at is null))
);
alter table public.registration_checkouts enable row level security;
revoke all on public.registration_checkouts from public,anon,authenticated,service_role;
grant select on public.registration_checkouts to service_role;

create function private.require_registration_backend() returns void
language plpgsql security definer set search_path='' as $$
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Registration backend required.' using errcode='42501';
  end if;
end;
$$;
revoke all on function private.require_registration_backend() from public,anon,authenticated,service_role;

create function public.reserve_registration_checkout(request_id uuid, customer_email text,
  company text, site text, site_location text, starts date, payment_mode text, target_plan text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.registration_checkouts%rowtype; normalized text := lower(btrim(customer_email));
begin
  perform private.require_registration_backend();
  if request_id is null or payment_mode is distinct from private.payment_mode() then
    raise exception 'Invalid registration mode.' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('registration:'||payment_mode||':'||normalized,0));
  select * into r from public.registration_checkouts where id=request_id for update;
  if found then
    if r.email is distinct from normalized or r.provider_mode is distinct from payment_mode
      or r.plan_id is distinct from target_plan or r.company_name is distinct from btrim(company)
      or r.site_name is distinct from btrim(site) or r.location is distinct from btrim(site_location)
      or r.start_date is distinct from starts then
      raise exception 'Checkout details are immutable.' using errcode='22023';
    end if;
    return jsonb_build_object('created',false,'checkout',to_jsonb(r));
  end if;
  if exists(select 1 from auth.users where lower(email)=normalized)
    or exists(select 1 from public.registration_checkouts where provider_mode=payment_mode and email=normalized) then
    raise exception 'Use the existing account or checkout; a second subscription will not be created.' using errcode='23505';
  end if;
  insert into public.registration_checkouts(id,email,provider_mode,plan_id,company_name,site_name,location,start_date)
    values(request_id,normalized,payment_mode,target_plan,btrim(company),btrim(site),btrim(site_location),starts)
    returning * into r;
  return jsonb_build_object('created',true,'checkout',to_jsonb(r));
end;
$$;

create function public.bind_registration_checkout(target_checkout uuid, provider_subscription text)
returns void language plpgsql security definer set search_path='' as $$
declare r public.registration_checkouts%rowtype;
begin
  perform private.require_registration_backend();
  select * into r from public.registration_checkouts where id=target_checkout for update;
  if not found or r.provider_mode is distinct from private.payment_mode()
    or provider_subscription is null or provider_subscription !~ '^sub_[A-Za-z0-9]+$'
    or r.subscription_id is not null and r.subscription_id<>provider_subscription then
    raise exception 'Invalid or changed subscription binding.' using errcode='22023';
  end if;
  if r.subscription_id is null then
    update public.registration_checkouts set subscription_id=provider_subscription,linked_at=now() where id=r.id;
  end if;
end;
$$;

create function public.observe_registration_checkout(target_checkout uuid, state text)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform private.require_registration_backend();
  if state is null or state not in ('abandoned','failed','review') then
    raise exception 'Invalid observation.' using errcode='22023';
  end if;
  update public.registration_checkouts set
    attempt_state=case when state='review' then attempt_state else state end,
    review_at=case when state='review' then coalesce(review_at,now()) else review_at end
    where id=target_checkout and provider_mode=private.payment_mode() and claimed_at is null;
end;
$$;

create function private.check_registration_payment(r public.registration_checkouts, facts jsonb, checked timestamptz)
returns void language plpgsql security definer set search_path='' as $$
declare starts timestamptz; ends timestamptz;
begin
  if r.id is null or r.review_at is not null or r.subscription_id is null
    or r.provider_mode is distinct from private.payment_mode() or checked is null
    or checked < clock_timestamp()-interval '2 minutes' or checked > clock_timestamp()+interval '5 seconds'
    or facts is null then
    raise exception 'Fresh registration payment verification required.' using errcode='22023';
  end if;
  starts := to_timestamp((facts#>>'{invoice,start}')::double precision);
  ends := to_timestamp((facts#>>'{invoice,end}')::double precision);
  if (facts->'binding') is distinct from jsonb_build_object('subscription',r.subscription_id,
      'plan',r.plan_id,'quantity',1,'company',r.organization_id,'actor',r.actor_id,'link',r.link_id,
      'sites_digest',encode(sha256(convert_to(r.project_id::text,'UTF8')),'hex'))
    or (facts->'plan') is distinct from jsonb_build_object('period','monthly','interval',1,'amount',299900,'currency','INR')
    or facts#>>'{invoice,subscription}' is distinct from r.subscription_id
    or facts#>>'{invoice,payment}' is distinct from facts#>>'{payment,id}'
    or facts#>>'{invoice,id}' is distinct from facts#>>'{payment,invoice}'
    or facts#>>'{invoice,status}' is distinct from 'paid'
    or facts#>>'{invoice,currency}' is distinct from 'INR'
    or facts#>>'{payment,currency}' is distinct from 'INR'
    or facts#>>'{payment,status}' is distinct from 'captured'
    or (facts#>>'{payment,captured}')::boolean is distinct from true
    or (facts#>>'{payment,refunded}')::bigint is distinct from 0
    or (facts#>>'{payment,amount}')::bigint is distinct from 299900
    or (facts#>>'{invoice,amount}')::bigint is distinct from 299900
    or (facts#>>'{invoice,paid}')::bigint is distinct from 299900
    or (facts#>>'{invoice,due}')::bigint is distinct from 0
    or (facts#>>'{invoice,quantity}')::integer is distinct from 1
    or (facts#>>'{invoice,unit_amount}')::bigint is distinct from 299900
    or facts#>>'{invoice,line_type}' is distinct from 'plan'
    or (facts#>>'{invoice,line_count}')::integer is distinct from 1
    or facts#>>'{payment,id}' is null or facts#>>'{payment,id}' !~ '^pay_[A-Za-z0-9]+$'
    or facts#>>'{invoice,id}' is null or facts#>>'{invoice,id}' !~ '^inv_[A-Za-z0-9]+$'
    or coalesce((facts->>'paid_count')::integer,0)<1
    or starts is null or ends is null or starts > clock_timestamp() or ends <= clock_timestamp()
    or starts < r.created_at-interval '5 minutes' or ends < starts+interval '27 days' or ends > starts+interval '32 days'
    or facts->>'subscription_status' is null or facts->>'subscription_status' not in
      ('authenticated','active','pending','halted','cancelled','completed','paused') then
    raise exception 'A captured, unrefunded first paid monthly period is required.' using errcode='22023';
  end if;
end;
$$;
revoke all on function private.check_registration_payment(public.registration_checkouts,jsonb,timestamptz) from public,anon,authenticated,service_role;

create function public.verify_registration_payment(target_checkout uuid, facts jsonb, checked timestamptz)
returns void language plpgsql security definer set search_path='' as $$
declare r public.registration_checkouts%rowtype;
begin
  perform private.require_registration_backend();
  select * into r from public.registration_checkouts where id=target_checkout for update;
  perform private.check_registration_payment(r,facts,checked);
  if r.verified_facts is not null and
    (r.verified_facts#>>'{payment,id}' is distinct from facts#>>'{payment,id}'
      or r.verified_facts#>>'{invoice,id}' is distinct from facts#>>'{invoice,id}') then
    raise exception 'The first paid period binding is immutable.' using errcode='22023';
  end if;
  update public.registration_checkouts set verified_facts=facts,verified_at=checked where id=r.id;
end;
$$;

create function public.begin_registration_account(target_checkout uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare r public.registration_checkouts%rowtype;
begin
  perform private.require_registration_backend();
  select * into r from public.registration_checkouts where id=target_checkout for update;
  perform private.check_registration_payment(r,r.verified_facts,r.verified_at);
  if r.account_started_at is not null then return false; end if;
  if exists(select 1 from auth.users where lower(email)=r.email or id=r.actor_id) then
    raise exception 'An account already exists. Use Login.' using errcode='23505';
  end if;
  update public.registration_checkouts set account_started_at=now() where id=r.id;
  return true;
end;
$$;

create function public.claim_registration_checkout(target_checkout uuid, actor uuid, facts jsonb, checked timestamptz)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.registration_checkouts%rowtype; u auth.users%rowtype; result text;
begin
  perform private.require_registration_backend();
  select * into r from public.registration_checkouts where id=target_checkout for update;
  select * into u from auth.users where id=actor;
  if r.id is null or u.id is null or actor is distinct from r.actor_id or lower(u.email) is distinct from r.email
    or u.email_confirmed_at is null or u.raw_app_meta_data->>'constat_registration' is distinct from r.id::text
    or r.account_started_at is null then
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
    values(r.project_id,r.organization_id,r.site_name,r.site_name,r.location,r.start_date,true,actor,actor);
  if r.provider_mode='test' then
    insert into public.razorpay_test_subscriptions(id,organization_id,created_by,project_ids,plan_id,quantity,
      expected_amount_paise,subscription_id,created_at,linked_at)
      values(r.link_id,r.organization_id,actor,array[r.project_id],r.plan_id,1,299900,r.subscription_id,r.created_at,r.linked_at);
    insert into public.razorpay_test_subscription_sites(link_id,organization_id,project_id) values(r.link_id,r.organization_id,r.project_id);
    result := public.recover_razorpay_test_charge(r.link_id,facts,checked);
  else
    insert into public.razorpay_live_subscriptions(id,organization_id,created_by,project_ids,plan_id,quantity,
      expected_amount_paise,subscription_id,created_at,linked_at)
      values(r.link_id,r.organization_id,actor,array[r.project_id],r.plan_id,1,299900,r.subscription_id,r.created_at,r.linked_at);
    insert into public.razorpay_live_subscription_sites(link_id,organization_id,project_id) values(r.link_id,r.organization_id,r.project_id);
    result := public.recover_razorpay_live_charge(r.link_id,facts,checked);
  end if;
  if result not in ('settled','already_settled') then
    raise exception 'Verified paid access could not be attached.' using errcode='22023';
  end if;
  update public.registration_checkouts set claimed_at=now() where id=r.id;
  return jsonb_build_object('organizationId',r.organization_id,'projectId',r.project_id,'alreadyClaimed',false);
end;
$$;

revoke all on function public.reserve_registration_checkout(uuid,text,text,text,text,date,text,text),
  public.bind_registration_checkout(uuid,text),public.observe_registration_checkout(uuid,text),
  public.verify_registration_payment(uuid,jsonb,timestamptz),public.begin_registration_account(uuid),
  public.claim_registration_checkout(uuid,uuid,jsonb,timestamptz) from public,anon,authenticated;
grant execute on function public.reserve_registration_checkout(uuid,text,text,text,text,date,text,text),
  public.bind_registration_checkout(uuid,text),public.observe_registration_checkout(uuid,text),
  public.verify_registration_payment(uuid,jsonb,timestamptz),public.begin_registration_account(uuid),
  public.claim_registration_checkout(uuid,uuid,jsonb,timestamptz) to service_role;
