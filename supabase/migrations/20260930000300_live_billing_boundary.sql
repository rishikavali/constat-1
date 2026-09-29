-- Separate Live ledger. This migration DOES NOT enable Live Mode or settle anything.
-- The deployment mode is owner-managed, not a browser/service-role setting.
create table private.billing_deployment_mode (
  singleton boolean primary key default true check(singleton),
  mode text not null default 'test' check(mode in ('test','live'))
);
insert into private.billing_deployment_mode(singleton) values(true);
alter table private.billing_deployment_mode enable row level security;
revoke all on private.billing_deployment_mode from public,anon,authenticated,service_role;
create function private.payment_mode() returns text language sql stable security definer set search_path='' as $$
  select mode from private.billing_deployment_mode where singleton;
$$;
revoke all on function private.payment_mode() from public,anon,authenticated,service_role;
create function public.billing_runtime_mode() returns text language sql stable security definer set search_path='' as $$
  select private.payment_mode();
$$;
revoke all on function public.billing_runtime_mode() from public,anon;
grant execute on function public.billing_runtime_mode() to authenticated,service_role;
create function private.require_payment_mode() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if private.payment_mode() is distinct from tg_argv[0] then
    raise exception 'Payment mode does not match this database.' using errcode='42501';
  end if;
  return new;
end;
$$;
revoke all on function private.require_payment_mode() from public,anon,authenticated,service_role;
alter table public.razorpay_test_subscriptions add column provider_mode text not null default 'test' check(provider_mode='test');

create table public.razorpay_live_subscriptions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  created_by uuid not null references public.profiles(id) on delete restrict,
  project_ids uuid[] not null check (cardinality(project_ids) > 0),
  plan_id text not null check (plan_id ~ '^plan_[A-Za-z0-9]+$'),
  quantity integer not null check (quantity > 0 and quantity = cardinality(project_ids)),
  unit_amount_paise bigint not null default 299900 check (unit_amount_paise = 299900),
  expected_amount_paise bigint not null check (expected_amount_paise = quantity::bigint * 299900),
  currency text not null default 'INR' check (currency = 'INR'),
  subscription_id text unique check (subscription_id ~ '^sub_[A-Za-z0-9]+$'),
  created_at timestamptz not null default now(),
  linked_at timestamptz,
  provider_mode text not null default 'live' check(provider_mode='live'),
  superseded_at timestamptz,
  replaces_link_id uuid unique references public.razorpay_live_subscriptions(id) on delete restrict,
  terminal_status text check(terminal_status in ('cancelled','completed','expired')),
  terminal_verified_at timestamptz,
  constraint razorpay_live_one_site check(quantity=1 and cardinality(project_ids)=1 and expected_amount_paise=299900),
  unique (id, organization_id),
  check ((subscription_id is null) = (linked_at is null))
);
alter table public.razorpay_live_subscriptions enable row level security;
revoke all on public.razorpay_live_subscriptions from public,anon,authenticated,service_role;
grant select on public.razorpay_live_subscriptions to service_role;

create table public.razorpay_live_subscription_sites (
  link_id uuid not null,
  organization_id uuid not null,
  project_id uuid not null,
  primary key (link_id, project_id),
  constraint razorpay_live_sites_link_fk foreign key (link_id, organization_id) references public.razorpay_live_subscriptions(id, organization_id) on delete restrict,
  constraint razorpay_live_sites_project_fk foreign key (organization_id, project_id) references public.projects(organization_id, id) on delete restrict
);
alter table public.razorpay_live_subscription_sites enable row level security;
revoke all on public.razorpay_live_subscription_sites from public,anon,authenticated,service_role;
grant select on public.razorpay_live_subscription_sites to service_role;

create table public.razorpay_live_webhook_events (
  event_id text primary key check (length(event_id) between 1 and 200),
  body_sha256 text not null check (body_sha256 ~ '^[a-f0-9]{64}$'),
  event_kind text not null check (length(event_kind) between 1 and 100),
  subscription_id text check (subscription_id ~ '^sub_[A-Za-z0-9]+$'),
  occurred_at timestamptz not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  result text not null default 'received' check (result in ('received','unlinked','observed','rejected','verified','ignored')),
  link_id uuid references public.razorpay_live_subscriptions(id) on delete restrict
);
alter table public.razorpay_live_webhook_events enable row level security;
revoke all on public.razorpay_live_webhook_events from public,anon,authenticated,service_role;
grant select on public.razorpay_live_webhook_events to service_role;

create table public.razorpay_live_charges (
  payment_id text primary key check (payment_id ~ '^pay_[A-Za-z0-9]+$'),
  invoice_id text not null unique check (invoice_id ~ '^inv_[A-Za-z0-9]+$'),
  link_id uuid not null references public.razorpay_live_subscriptions(id) on delete restrict,
  first_event_id text references public.razorpay_live_webhook_events(event_id) on delete restrict,
  amount_paise bigint not null check (amount_paise > 0),
  currency text not null default 'INR' check (currency = 'INR'),
  period_start timestamptz not null,
  period_end timestamptz not null check (period_end > period_start),
  verified_at timestamptz not null default now(),
  unique (payment_id,link_id),
  unique (link_id, period_start, period_end)
);
alter table public.razorpay_live_charges enable row level security;
revoke all on public.razorpay_live_charges from public,anon,authenticated,service_role;
grant select on public.razorpay_live_charges to service_role;

create table public.razorpay_live_entitlement_periods (
  id uuid primary key default gen_random_uuid(),
  payment_id text not null unique,
  link_id uuid not null,
  organization_id uuid not null,
  period_start timestamptz not null,
  period_end timestamptz not null,
  refund_amount_paise bigint not null default 0 check (refund_amount_paise >= 0),
  refund_review_at timestamptz,
  subscription_status text not null check (subscription_status in
    ('created','authenticated','active','pending','halted','cancelled','completed','paused','expired')),
  checked_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint live_entitlement_charge_fk foreign key (payment_id, link_id)
    references public.razorpay_live_charges(payment_id, link_id) on delete restrict,
  constraint live_entitlement_company_fk foreign key (link_id, organization_id)
    references public.razorpay_live_subscriptions(id, organization_id) on delete restrict,
  constraint live_entitlement_month check (period_end >= period_start + interval '27 days'
    and period_end <= period_start + interval '32 days'),
  constraint live_entitlement_refund check ((refund_amount_paise = 0) = (refund_review_at is null))
);
alter table public.razorpay_live_entitlement_periods enable row level security;
revoke all on public.razorpay_live_entitlement_periods from public,anon,authenticated,service_role;
grant select on public.razorpay_live_entitlement_periods to service_role;

create table public.razorpay_live_api_recoveries (
  id uuid not null unique default gen_random_uuid(),
  payment_id text primary key,
  link_id uuid not null,
  organization_id uuid not null,
  facts_sha256 text not null check (facts_sha256 ~ '^[a-f0-9]{64}$'),
  verified_at timestamptz not null,
  created_at timestamptz not null default now(),
  foreign key(payment_id,link_id) references public.razorpay_live_charges(payment_id,link_id) on delete restrict,
  foreign key(link_id,organization_id) references public.razorpay_live_subscriptions(id,organization_id) on delete restrict
);
alter table public.razorpay_live_api_recoveries enable row level security;
revoke all on public.razorpay_live_api_recoveries from public,anon,authenticated,service_role;
grant select on public.razorpay_live_api_recoveries to service_role;

create table public.razorpay_live_subscription_management (
  id uuid not null unique default gen_random_uuid(),
  link_id uuid primary key references public.razorpay_live_subscriptions(id) on delete restrict,
  organization_id uuid not null,
  cancellation_state text not null default 'none' check (cancellation_state in ('none','requested','accepted','review')),
  cancellation_actor uuid references public.profiles(id) on delete restrict,
  cancellation_requested_at timestamptz,
  reconciliation_cursor integer not null default 0 check (reconciliation_cursor between 0 and 10000),
  lease_id uuid,
  lease_until timestamptz,
  next_check_at timestamptz not null default now(),
  last_checked_at timestamptz,
  last_result text check (last_result in ('ok','retry')),
  updated_at timestamptz not null default now(),
  foreign key(link_id,organization_id) references public.razorpay_live_subscriptions(id,organization_id) on delete restrict
);
alter table public.razorpay_live_subscription_management enable row level security;
revoke all on public.razorpay_live_subscription_management from public,anon,authenticated,service_role;
grant select on public.razorpay_live_subscription_management to service_role;

create unique index razorpay_live_one_reservation_per_site on public.razorpay_live_subscriptions ((project_ids[1])) where superseded_at is null;
create index razorpay_live_sites_project_idx on public.razorpay_live_subscription_sites(project_id);
create index razorpay_live_charges_link_idx on public.razorpay_live_charges(link_id);
create index razorpay_live_events_retry_idx on public.razorpay_live_webhook_events(result,received_at);
create index live_entitlement_company_period_idx on public.razorpay_live_entitlement_periods(organization_id,period_start,period_end);

create or replace function public.reserve_razorpay_live_site_subscription(target_organization uuid, actor uuid, target_plan text, target_project uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.razorpay_live_subscriptions%rowtype;
begin
  perform 1 from public.organizations where id=target_organization and status='active' for update;
  if not found or not exists(select 1 from public.organization_memberships where organization_id=target_organization
    and profile_id=actor and role='super_admin' and status='approved') or not exists(select 1 from public.projects
    where id=target_project and organization_id=target_organization and status='active') then
    raise exception 'Company Super Admin and its active site required.' using errcode='42501'; end if;
  if target_plan is null or target_plan !~ '^plan_[A-Za-z0-9]+$' then raise exception 'Invalid plan.' using errcode='22023'; end if;
  select * into r from public.razorpay_live_subscriptions where project_ids=array[target_project] and superseded_at is null;
  if found then
    if r.organization_id<>target_organization or r.plan_id<>target_plan then
      raise exception 'Existing checkout binding mismatch.' using errcode='22023'; end if;
    return jsonb_build_object('created',false,'link',to_jsonb(r));
  end if;
  if not exists(select 1 from public.projects where id=target_project and requires_payment) then
    raise exception 'Existing free sites do not need a new checkout.' using errcode='22023'; end if;
  insert into public.razorpay_live_subscriptions(organization_id,created_by,project_ids,plan_id,quantity,expected_amount_paise)
    values(target_organization,actor,array[target_project],target_plan,1,299900) returning * into r;
  insert into public.razorpay_live_subscription_sites(link_id,organization_id,project_id) values(r.id,target_organization,target_project);
  insert into public.company_billing_site_selections(organization_id,project_id) values(target_organization,target_project) on conflict(project_id) do nothing;
  return jsonb_build_object('created',true,'link',to_jsonb(r));
end;
$$;
revoke all on function public.reserve_razorpay_live_site_subscription(uuid,uuid,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.reserve_razorpay_live_site_subscription(uuid,uuid,text,uuid) to service_role;

create function public.bind_razorpay_live_subscription(target_link uuid, provider_subscription text)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.razorpay_live_subscriptions%rowtype;
begin
  select * into r from public.razorpay_live_subscriptions where id = target_link for update;
  if not found or provider_subscription is null or provider_subscription !~ '^sub_[A-Za-z0-9]+$' then
    raise exception 'Invalid subscription binding.' using errcode = '22023';
  end if;
  if r.subscription_id is not null and r.subscription_id <> provider_subscription then
    raise exception 'Subscription binding is immutable.' using errcode = '22023';
  end if;
  if r.subscription_id is null then
    update public.razorpay_live_subscriptions set subscription_id = provider_subscription, linked_at = now() where id = target_link;
  end if;
end;
$$;
revoke all on function public.bind_razorpay_live_subscription(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.bind_razorpay_live_subscription(uuid,text) to service_role;

create function public.receive_razorpay_live_event(provider_event text, body_hash text, kind text, provider_subscription text, occurred timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.razorpay_live_webhook_events%rowtype;
begin
  insert into public.razorpay_live_webhook_events(event_id, body_sha256, event_kind, subscription_id, occurred_at)
  values(provider_event, body_hash, kind, provider_subscription, occurred) on conflict (event_id) do nothing;
  select * into r from public.razorpay_live_webhook_events where event_id = provider_event for update;
  if r.body_sha256 <> body_hash or r.event_kind <> kind
    or r.subscription_id is distinct from provider_subscription or r.occurred_at <> occurred then
    raise exception 'Webhook event identity collision.' using errcode = '22023';
  end if;
  return to_jsonb(r);
end;
$$;
revoke all on function public.receive_razorpay_live_event(text,text,text,text,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.receive_razorpay_live_event(text,text,text,text,timestamptz) to service_role;

create function public.finish_razorpay_live_event(provider_event text, body_hash text, outcome text, target_link uuid,
  provider_payment text default null, provider_invoice text default null, paid_amount bigint default null,
  period_from timestamptz default null, period_to timestamptz default null)
returns text language plpgsql security definer set search_path = '' as $$
declare e public.razorpay_live_webhook_events%rowtype; r public.razorpay_live_subscriptions%rowtype;
  c public.razorpay_live_charges%rowtype;
begin
  select * into e from public.razorpay_live_webhook_events where event_id = provider_event for update;
  if not found or e.body_sha256 <> body_hash then raise exception 'Unknown event.' using errcode = '22023'; end if;
  if e.result not in ('received','unlinked') then return e.result; end if;
  if outcome is null or outcome not in ('unlinked','observed','rejected','verified','ignored') then
    raise exception 'Invalid event result.' using errcode = '22023';
  end if;
  if target_link is not null then
    select * into r from public.razorpay_live_subscriptions where id = target_link for update;
    if not found or r.subscription_id is null or r.subscription_id is distinct from e.subscription_id then
      raise exception 'Event does not match the durable subscription.' using errcode = '22023';
    end if;
  end if;
  if outcome = 'verified' then
    if r.id is null or paid_amount is distinct from r.expected_amount_paise
      or provider_payment is null or provider_payment !~ '^pay_[A-Za-z0-9]+$'
      or provider_invoice is null or provider_invoice !~ '^inv_[A-Za-z0-9]+$'
      or period_from is null or period_to is null or period_to <= period_from then
      raise exception 'Captured charge does not match the durable request.' using errcode = '22023';
    end if;
    insert into public.razorpay_live_charges(payment_id, invoice_id, link_id, first_event_id, amount_paise, period_start, period_end)
      values(provider_payment, provider_invoice, r.id, provider_event, paid_amount, period_from, period_to)
      on conflict (payment_id) do nothing;
    select * into c from public.razorpay_live_charges where payment_id = provider_payment;
    if c.invoice_id <> provider_invoice or c.link_id <> r.id or c.amount_paise <> paid_amount
      or c.period_start <> period_from or c.period_end <> period_to then
      raise exception 'Payment was already bound to different facts.' using errcode = '22023';
    end if;
  end if;
  update public.razorpay_live_webhook_events set result = outcome, link_id = target_link,
    processed_at = case when outcome = 'unlinked' then null else now() end where event_id = provider_event;
  return outcome;
end;
$$;
revoke all on function public.finish_razorpay_live_event(text,text,text,uuid,text,text,bigint,timestamptz,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.finish_razorpay_live_event(text,text,text,uuid,text,text,bigint,timestamptz,timestamptz) to service_role;

create or replace function public.settle_razorpay_live_charge(provider_payment text, facts jsonb, checked timestamptz)
returns text language plpgsql security definer set search_path = '' as $$
declare c public.razorpay_live_charges%rowtype; l public.razorpay_live_subscriptions%rowtype;
  prior public.razorpay_live_entitlement_periods%rowtype;
  selected uuid[]; site_digest text; refunded bigint; first_settlement boolean;
begin
  if checked is null or checked < clock_timestamp()-interval '2 minutes'
    or checked > clock_timestamp()+interval '5 seconds' then
    raise exception 'Fresh provider verification required.' using errcode='22023';
  end if;
  select * into c from public.razorpay_live_charges where payment_id=provider_payment;
  if not found then raise exception 'Verified charge evidence required.' using errcode='22023'; end if;
  select * into l from public.razorpay_live_subscriptions where id=c.link_id;
  -- Same first lock as draft changes and every other billing writer.
  perform 1 from public.organizations where id=l.organization_id and status='active' for update;
  if not found then raise exception 'Active company required.' using errcode='22023'; end if;
  if not (exists (select 1 from public.razorpay_live_webhook_events e
    where e.event_id=c.first_event_id and e.result='verified' and e.event_kind='subscription.charged'
      and e.link_id=l.id and e.subscription_id=l.subscription_id)
    or exists(select 1 from public.razorpay_live_api_recoveries r
      where r.payment_id=c.payment_id and r.link_id=l.id))
    or l.subscription_id is null or c.amount_paise<>l.expected_amount_paise or c.currency<>'INR'
    or l.unit_amount_paise<>299900 or l.expected_amount_paise<>l.quantity::bigint*299900
    or l.quantity<>cardinality(l.project_ids) then
    raise exception 'Verified charge binding mismatch.' using errcode='22023';
  end if;
  select array_agg(project_id order by project_id) into selected
    from public.razorpay_live_subscription_sites where link_id=l.id and organization_id=l.organization_id;
  site_digest := encode(sha256(convert_to(array_to_string(l.project_ids,','),'UTF8')),'hex');
  if selected is distinct from l.project_ids or facts is null or
    (facts->'binding') is distinct from jsonb_build_object('subscription',l.subscription_id,
      'plan',l.plan_id,'quantity',l.quantity,'company',l.organization_id,'actor',l.created_by,
      'link',l.id,'sites_digest',site_digest) or
    (facts->'plan') is distinct from jsonb_build_object('period','monthly','interval',1,'amount',299900,'currency','INR') or
    (facts->'invoice') is distinct from jsonb_build_object('id',c.invoice_id,'subscription',l.subscription_id,
      'payment',c.payment_id,'status','paid','amount',c.amount_paise,'paid',c.amount_paise,'due',0,
      'currency','INR','quantity',l.quantity,'unit_amount',299900,'line_type','plan','line_count',1,
      'start',extract(epoch from c.period_start)::bigint,'end',extract(epoch from c.period_end)::bigint) or
    facts#>>'{payment,id}' is distinct from c.payment_id or
    facts#>>'{payment,invoice}' is distinct from c.invoice_id or
    facts#>>'{payment,currency}' is distinct from 'INR' or
    (facts#>>'{payment,amount}')::bigint is distinct from c.amount_paise or
    (facts#>>'{payment,captured}')::boolean is distinct from true or
    facts->>'subscription_status' is null or facts->>'subscription_status' not in
      ('created','authenticated','active','pending','halted','cancelled','completed','paused','expired') then
    raise exception 'Provider facts do not match durable charge evidence.' using errcode='22023';
  end if;
  refunded := (facts#>>'{payment,refunded}')::bigint;
  if refunded is null or refunded<0 or refunded>c.amount_paise
    or (refunded=0 and facts#>>'{payment,status}' is distinct from 'captured')
    or (refunded>0 and coalesce(facts#>>'{payment,status}','') not in ('captured','refunded')) then
    raise exception 'Captured payment or refund evidence required.' using errcode='22023';
  end if;
  if c.period_end<c.period_start+interval '27 days' or c.period_end>c.period_start+interval '32 days'
    or c.period_start<l.created_at-interval '5 minutes'
    or c.period_start>clock_timestamp()+interval '32 days' then
    raise exception 'Unsupported invoice billing period; reconciliation required.' using errcode='22023';
  end if;
  -- No two different payments can cover overlapping periods. Exact replay uses
  -- the original PK. Gaps stay gaps; late delivery never adds duration to now().
  if exists(select 1 from public.razorpay_live_entitlement_periods e where e.link_id=l.id
    and e.payment_id<>c.payment_id and tstzrange(e.period_start,e.period_end,'[)') && tstzrange(c.period_start,c.period_end,'[)')) then
    raise exception 'Overlapping invoice periods require reconciliation.' using errcode='22023';
  end if;
  first_settlement := not exists(select 1 from public.company_billing_verified_events
    where organization_id=l.organization_id and project_ids=l.project_ids and state='applied');
  select * into prior from public.razorpay_live_entitlement_periods where payment_id=c.payment_id;
  -- Stale reads cannot clear a refund or replace a more recent status. A
  -- positively observed refund is monotonic even if the GET completed late.
  insert into public.razorpay_live_entitlement_periods(payment_id,link_id,organization_id,period_start,period_end,
    refund_amount_paise,refund_review_at,subscription_status,checked_at)
  values(c.payment_id,l.id,l.organization_id,c.period_start,c.period_end,refunded,
    case when refunded>0 then now() end,facts->>'subscription_status',checked)
  on conflict(payment_id) do update set
    refund_amount_paise=greatest(razorpay_live_entitlement_periods.refund_amount_paise,excluded.refund_amount_paise),
    refund_review_at=coalesce(razorpay_live_entitlement_periods.refund_review_at,excluded.refund_review_at),
    subscription_status=case when excluded.checked_at>razorpay_live_entitlement_periods.checked_at
      then excluded.subscription_status else razorpay_live_entitlement_periods.subscription_status end,
    checked_at=greatest(razorpay_live_entitlement_periods.checked_at,excluded.checked_at), updated_at=now();

  if refunded=0 and prior.refund_review_at is null then
    if not exists(select 1 from public.company_billing_verified_events where provider_payment_id='live:'||c.payment_id) then
      insert into public.company_billing_verified_events(organization_id,provider_event_id,provider_payment_id,
        event_kind,state,amount_paise,currency,project_ids,period_start,period_end,authorized_next_monthly_paise,applied_at)
      values(l.organization_id,'live_charge:'||c.payment_id,'live:'||c.payment_id,
        case when first_settlement then 'initial_paid' else 'renewal_paid' end,'applied',c.amount_paise,'INR',
        l.project_ids,c.period_start,c.period_end,l.expected_amount_paise,now());
    elsif not exists(select 1 from public.company_billing_verified_events where provider_payment_id='live:'||c.payment_id
      and provider_event_id='live_charge:'||c.payment_id and organization_id=l.organization_id
      and period_start=c.period_start and period_end=c.period_end and project_ids=l.project_ids
      and amount_paise=c.amount_paise and state='applied') then
      raise exception 'Payment already belongs to another settlement.' using errcode='23505';
    end if;
    insert into public.company_billing_site_selections(organization_id,project_id,status)
      values(l.organization_id,l.project_ids[1],'paid') on conflict(project_id) do update set status='paid';
  end if;
  return case when refunded>0 or prior.refund_review_at is not null then 'refund_review'
    when prior.payment_id is not null then 'already_settled' else 'settled' end;
end;
$$;
revoke all on function public.settle_razorpay_live_charge(text,jsonb,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.settle_razorpay_live_charge(text,jsonb,timestamptz) to service_role;

create function public.recover_razorpay_live_charge(target_link uuid, facts jsonb, checked timestamptz)
returns text language plpgsql security definer set search_path = '' as $$
declare l public.razorpay_live_subscriptions%rowtype; c public.razorpay_live_charges%rowtype; payment text; invoice text;
begin
  select * into l from public.razorpay_live_subscriptions where id=target_link;
  if not found or l.subscription_id is null then raise exception 'Durable checkout required.' using errcode='22023'; end if;
  perform 1 from public.organizations where id=l.organization_id and status='active' for update;
  if not found then raise exception 'Active company required.' using errcode='22023'; end if;
  payment:=facts#>>'{payment,id}'; invoice:=facts#>>'{invoice,id}';
  if payment is null or payment !~ '^pay_[A-Za-z0-9]+$' or invoice is null or invoice !~ '^inv_[A-Za-z0-9]+$' then
    raise exception 'Invalid provider identifiers.' using errcode='22023'; end if;
  insert into public.razorpay_live_charges(payment_id,invoice_id,link_id,first_event_id,amount_paise,currency,period_start,period_end)
    values(payment,invoice,l.id,null,(facts#>>'{invoice,amount}')::bigint,'INR',
      to_timestamp((facts#>>'{invoice,start}')::double precision),to_timestamp((facts#>>'{invoice,end}')::double precision))
    on conflict(payment_id) do nothing;
  select * into c from public.razorpay_live_charges where payment_id=payment;
  if c.link_id<>l.id or c.invoice_id<>invoice then raise exception 'Payment binding mismatch.' using errcode='22023'; end if;
  insert into public.razorpay_live_api_recoveries(payment_id,link_id,organization_id,facts_sha256,verified_at)
    values(payment,l.id,l.organization_id,encode(sha256(convert_to(facts::text,'UTF8')),'hex'),checked)
    on conflict(payment_id) do nothing;
  return public.settle_razorpay_live_charge(payment,facts,checked);
end;
$$;
revoke all on function public.recover_razorpay_live_charge(uuid,jsonb,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.recover_razorpay_live_charge(uuid,jsonb,timestamptz) to service_role;

create function public.request_razorpay_live_cancellation(target_link uuid, actor uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare company uuid; claimed uuid;
begin
  select organization_id into company from public.razorpay_live_subscriptions where id=target_link and subscription_id is not null;
  perform 1 from public.organizations where id=company and status='active' for update;
  if not found or not exists(select 1 from public.organization_memberships
    where organization_id=company and profile_id=actor and status='approved' and role='super_admin') then
    raise exception 'Company Super Admin required.' using errcode='42501'; end if;
  insert into public.razorpay_live_subscription_management(link_id,organization_id) values(target_link,company) on conflict do nothing;
  update public.razorpay_live_subscription_management set cancellation_state='requested',cancellation_actor=actor,
    cancellation_requested_at=now(),updated_at=now() where link_id=target_link and cancellation_state='none'
    returning link_id into claimed;
  return claimed is not null;
end;
$$;
revoke all on function public.request_razorpay_live_cancellation(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.request_razorpay_live_cancellation(uuid,uuid) to service_role;

create function public.finish_razorpay_live_cancellation(target_link uuid, accepted boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if accepted is null then raise exception 'Outcome required.' using errcode='22023'; end if;
  update public.razorpay_live_subscription_management
    set cancellation_state=case when accepted then 'accepted' else 'review' end,updated_at=now()
    where link_id=target_link and cancellation_state='requested';
end;
$$;
revoke all on function public.finish_razorpay_live_cancellation(uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function public.finish_razorpay_live_cancellation(uuid,boolean) to service_role;

create function public.claim_razorpay_live_reconciliation(target_link uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.razorpay_live_subscription_management%rowtype;
begin
  if not exists(select 1 from public.razorpay_live_subscriptions where id=target_link and subscription_id is not null) then
    raise exception 'Bound subscription required.' using errcode='22023'; end if;
  insert into public.razorpay_live_subscription_management(link_id,organization_id)
    select id,organization_id from public.razorpay_live_subscriptions where id=target_link on conflict do nothing;
  update public.razorpay_live_subscription_management set lease_id=gen_random_uuid(),lease_until=now()+interval '3 minutes'
    where link_id=target_link and (lease_until is null or lease_until<now()) returning * into r;
  if not found then return null; end if;
  return jsonb_build_object('lease',r.lease_id,'cursor',r.reconciliation_cursor);
end;
$$;
revoke all on function public.claim_razorpay_live_reconciliation(uuid) from public,anon,authenticated,service_role;
grant execute on function public.claim_razorpay_live_reconciliation(uuid) to service_role;

create function public.finish_razorpay_live_reconciliation(target_link uuid, lease uuid, next_cursor integer, succeeded boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if succeeded is null or next_cursor is null or next_cursor<0 or next_cursor>10000 then
    raise exception 'Valid cursor required.' using errcode='22023'; end if;
  update public.razorpay_live_subscription_management set
    reconciliation_cursor=case when succeeded then next_cursor else reconciliation_cursor end,
    last_checked_at=case when succeeded then now() else last_checked_at end,
    next_check_at=now()+case when succeeded then interval '15 minutes' else interval '2 minutes' end,
    last_result=case when succeeded then 'ok' else 'retry' end,lease_id=null,lease_until=null,updated_at=now()
    where link_id=target_link and lease_id=lease;
end;
$$;
revoke all on function public.finish_razorpay_live_reconciliation(uuid,uuid,integer,boolean) from public,anon,authenticated,service_role;
grant execute on function public.finish_razorpay_live_reconciliation(uuid,uuid,integer,boolean) to service_role;

create function public.due_razorpay_live_reconciliations()
returns setof public.razorpay_live_subscriptions language sql stable security definer set search_path = '' as $$
  select l.* from public.razorpay_live_subscriptions l
    join public.organizations o on o.id=l.organization_id and o.status='active'
    left join public.razorpay_live_subscription_management m on m.link_id=l.id
    where l.subscription_id is not null and (m.next_check_at is null or m.next_check_at<=now())
      and (m.lease_until is null or m.lease_until<now())
    order by coalesce(m.next_check_at,l.created_at),l.id limit 3;
$$;
revoke all on function public.due_razorpay_live_reconciliations() from public,anon,authenticated,service_role;
grant execute on function public.due_razorpay_live_reconciliations() to service_role;

create function public.replace_razorpay_live_subscription(target_link uuid, actor uuid, facts jsonb, checked timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare old_link public.razorpay_live_subscriptions%rowtype; r public.razorpay_live_subscriptions%rowtype;
begin
  select * into old_link from public.razorpay_live_subscriptions where id=target_link;
  perform 1 from public.organizations where id=old_link.organization_id and status='active' for update;
  if not found or not exists(select 1 from public.organization_memberships where organization_id=old_link.organization_id
    and profile_id=actor and status='approved' and role='super_admin') or not exists(select 1 from public.projects
    where id=old_link.project_ids[1] and organization_id=old_link.organization_id and status='active' and requires_payment) then
    raise exception 'Company Super Admin and paid-only site required.' using errcode='42501'; end if;
  -- Re-read AFTER the company lock. Concurrent requests see the same successor.
  select * into old_link from public.razorpay_live_subscriptions where id=target_link;
  select * into r from public.razorpay_live_subscriptions where replaces_link_id=target_link;
  if found then return jsonb_build_object('created',false,'link',to_jsonb(r)); end if;
  if old_link.subscription_id is null or old_link.superseded_at is not null or checked is null
    or checked<clock_timestamp()-interval '2 minutes' or checked>clock_timestamp()+interval '5 seconds'
    or facts is null or facts->>'subscription' is distinct from old_link.subscription_id
    or facts->>'plan' is distinct from old_link.plan_id or facts->>'link' is distinct from old_link.id::text
    or facts->>'company' is distinct from old_link.organization_id::text
    or (facts->>'quantity')::integer is distinct from 1
    or coalesce(facts->>'status','') not in ('cancelled','completed','expired')
    or (facts->>'invoices_checked')::boolean is distinct from true
    or (facts->>'latest_paid_end') is null or to_timestamp((facts->>'latest_paid_end')::double precision)>now()
    or (facts->>'ended_at') is null or to_timestamp((facts->>'ended_at')::double precision)>now()
    or (facts->>'ended_at')::double precision<0 or (facts->>'latest_paid_end')::double precision<0 then
    raise exception 'Fresh, fully ended subscription evidence required.' using errcode='22023'; end if;
  if exists(select 1 from public.razorpay_live_entitlement_periods e
    join public.razorpay_live_subscriptions l on l.id=e.link_id
    where l.project_ids=old_link.project_ids and e.period_end>now()) then
    raise exception 'Wait until all existing paid periods have ended.' using errcode='22023'; end if;
  update public.razorpay_live_subscriptions set superseded_at=now(),terminal_status=facts->>'status',terminal_verified_at=checked where id=target_link;
  insert into public.razorpay_live_subscriptions(organization_id,created_by,project_ids,plan_id,quantity,expected_amount_paise,replaces_link_id)
    values(old_link.organization_id,actor,old_link.project_ids,old_link.plan_id,1,299900,target_link) returning * into r;
  insert into public.razorpay_live_subscription_sites(link_id,organization_id,project_id) values(r.id,r.organization_id,r.project_ids[1]);
  return jsonb_build_object('created',true,'link',to_jsonb(r));
end;
$$;
revoke all on function public.replace_razorpay_live_subscription(uuid,uuid,jsonb,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.replace_razorpay_live_subscription(uuid,uuid,jsonb,timestamptz) to service_role;

create function private.guard_live_site_period()
returns trigger language plpgsql security definer set search_path = '' as $$
declare l public.razorpay_live_subscriptions%rowtype;
begin
  select * into l from public.razorpay_live_subscriptions where id=new.link_id;
  perform 1 from public.organizations where id=l.organization_id for update;
  if l.superseded_at is not null and new.period_end>l.superseded_at then
    raise exception 'Replaced subscription cannot fund a new period.' using errcode='22023'; end if;
  if exists(select 1 from public.razorpay_live_entitlement_periods e
    join public.razorpay_live_subscriptions other on other.id=e.link_id
    where other.project_ids=l.project_ids and e.payment_id<>new.payment_id
      and tstzrange(e.period_start,e.period_end,'[)') && tstzrange(new.period_start,new.period_end,'[)')) then
    raise exception 'Overlapping site periods require reconciliation.' using errcode='22023'; end if;
  return new;
end;
$$;
revoke all on function private.guard_live_site_period() from public,anon,authenticated,service_role;

create function public.project_live_entitlement_status(target_project_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare e public.razorpay_live_entitlement_periods%rowtype; result text;
begin
  if private.payment_mode() <> 'live' then raise exception 'Payment mode does not match this database.' using errcode='42501'; end if;
  if not private.can_view_billing_project(target_project_id) then
    raise exception 'Project access is not available.' using errcode='42501';
  end if;
  select p.* into e from public.razorpay_live_entitlement_periods p
    join public.razorpay_live_subscription_sites s on s.link_id=p.link_id and s.organization_id=p.organization_id
    where s.project_id=target_project_id and p.period_start<=now()
    order by p.period_end desc limit 1;
  result := case when e.payment_id is null then 'none'
    when e.period_end<=now() then 'expired' when e.refund_review_at is not null then 'refund_review' else 'paid' end;
  return jsonb_build_object('status',result,'effective_slots',case when result='paid' then 1 else 0 end,
    'period_start',e.period_start,'period_end',e.period_end,'subscription_status',e.subscription_status,
    'requires_payment',(select requires_payment from public.projects where id=target_project_id));
end;
$$;
revoke all on function public.project_live_entitlement_status(uuid) from public,anon,authenticated,service_role;
grant execute on function public.project_live_entitlement_status(uuid) to authenticated;

create function public.create_pending_live_paid_site(request_id uuid, target_organization uuid, project_name text,
  site_label text, site_location text, starts date, details text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare p public.projects%rowtype;
begin
  if private.payment_mode() <> 'live' then raise exception 'Payment mode does not match this database.' using errcode='42501'; end if;
  if not private.is_organization_admin(target_organization) or request_id is null then
    raise exception 'Company Super Admin required.' using errcode='42501'; end if;
  perform 1 from public.organizations where id=target_organization for update;
  select * into p from public.projects where id=request_id;
  if found then
    if p.organization_id<>target_organization or p.created_by is distinct from auth.uid()
      or not p.requires_payment or p.name<>btrim(project_name) or p.site_name<>btrim(site_label)
      or p.location<>btrim(site_location) or p.start_date<>starts or p.description is distinct from nullif(btrim(details),'') then
      raise exception 'Site request identity mismatch.' using errcode='22023'; end if;
    return p.id;
  end if;
  insert into public.projects(id,organization_id,name,site_name,location,start_date,description,requires_payment)
    values(request_id,target_organization,btrim(project_name),btrim(site_label),btrim(site_location),starts,nullif(btrim(details),''),true);
  return request_id;
end;
$$;
revoke all on function public.create_pending_live_paid_site(uuid,uuid,text,text,text,date,text) from public,anon,authenticated,service_role;
grant execute on function public.create_pending_live_paid_site(uuid,uuid,text,text,text,date,text) to authenticated;

create trigger require_live_mode before insert or update on public.razorpay_live_subscriptions for each row execute function private.require_payment_mode('live');

create trigger require_test_mode before insert or update on public.razorpay_test_subscriptions for each row execute function private.require_payment_mode('test');

create trigger require_live_mode before insert or update on public.razorpay_live_subscription_sites for each row execute function private.require_payment_mode('live');

create trigger require_test_mode before insert or update on public.razorpay_test_subscription_sites for each row execute function private.require_payment_mode('test');

create trigger require_live_mode before insert or update on public.razorpay_live_webhook_events for each row execute function private.require_payment_mode('live');

create trigger require_test_mode before insert or update on public.razorpay_test_webhook_events for each row execute function private.require_payment_mode('test');

create trigger require_live_mode before insert or update on public.razorpay_live_charges for each row execute function private.require_payment_mode('live');

create trigger require_test_mode before insert or update on public.razorpay_test_charges for each row execute function private.require_payment_mode('test');

create trigger require_live_mode before insert or update on public.razorpay_live_entitlement_periods for each row execute function private.require_payment_mode('live');

create trigger require_test_mode before insert or update on public.razorpay_test_entitlement_periods for each row execute function private.require_payment_mode('test');

create trigger require_live_mode before insert or update on public.razorpay_live_api_recoveries for each row execute function private.require_payment_mode('live');

create trigger require_test_mode before insert or update on public.razorpay_test_api_recoveries for each row execute function private.require_payment_mode('test');

create trigger require_live_mode before insert or update on public.razorpay_live_subscription_management for each row execute function private.require_payment_mode('live');

create trigger require_test_mode before insert or update on public.razorpay_test_subscription_management for each row execute function private.require_payment_mode('test');

create trigger live_site_period_guard before insert or update on public.razorpay_live_entitlement_periods for each row execute function private.guard_live_site_period();
create trigger live_subscription_history_audit after insert or update on public.razorpay_live_subscriptions for each row execute function private.capture_audit_event();
create trigger live_entitlement_audit after insert or update or delete on public.razorpay_live_entitlement_periods for each row execute function private.capture_audit_event();
create trigger live_management_audit after insert or update on public.razorpay_live_subscription_management for each row execute function private.capture_audit_event();
create trigger live_recovery_audit after insert on public.razorpay_live_api_recoveries for each row execute function private.capture_audit_event();

create or replace function private.billing_project_covered(target_project_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.projects p where p.id=target_project_id and
  (not p.requires_payment or case private.payment_mode()
    when 'test' then exists(select 1 from public.razorpay_test_entitlement_periods e
      join public.razorpay_test_subscription_sites s on s.link_id=e.link_id and s.organization_id=e.organization_id
      where s.project_id=p.id and s.organization_id=p.organization_id and e.period_start<=now() and e.period_end>now() and e.refund_review_at is null)
    when 'live' then exists(select 1 from public.razorpay_live_entitlement_periods e
      join public.razorpay_live_subscription_sites s on s.link_id=e.link_id and s.organization_id=e.organization_id
      where s.project_id=p.id and s.organization_id=p.organization_id and e.period_start<=now() and e.period_end>now() and e.refund_review_at is null)
    else false end));
$$;
revoke all on function private.billing_project_covered(uuid) from public,anon,authenticated,service_role;

-- Only a database owner can configure an EMPTY deployment as live. This guard
-- prevents turning a Test database containing payment history into production.
create function private.lock_payment_environment() returns trigger language plpgsql set search_path='' as $$
begin
 if new.mode is distinct from old.mode and (exists(select 1 from public.razorpay_test_subscriptions)
   or exists(select 1 from public.razorpay_live_subscriptions)) then
   raise exception 'Use a separate empty billing deployment; payment history cannot change mode.' using errcode='23514';
 end if;
 return new;
end;
$$;
revoke all on function private.lock_payment_environment() from public,anon,authenticated,service_role;
create trigger lock_payment_environment before update on private.billing_deployment_mode for each row execute function private.lock_payment_environment();

create or replace function public.project_test_entitlement_status(target_project_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare e public.razorpay_test_entitlement_periods%rowtype; result text;
begin
  if private.payment_mode() <> 'test' then raise exception 'Payment mode does not match this database.' using errcode='42501'; end if;
  if not private.can_view_billing_project(target_project_id) then
    raise exception 'Project access is not available.' using errcode='42501';
  end if;
  select p.* into e from public.razorpay_test_entitlement_periods p
    join public.razorpay_test_subscription_sites s on s.link_id=p.link_id and s.organization_id=p.organization_id
    where s.project_id=target_project_id and p.period_start<=now()
    order by p.period_end desc limit 1;
  result := case when e.payment_id is null then 'none'
    when e.period_end<=now() then 'expired' when e.refund_review_at is not null then 'refund_review' else 'paid' end;
  return jsonb_build_object('status',result,'effective_slots',case when result='paid' then 1 else 0 end,
    'period_start',e.period_start,'period_end',e.period_end,'subscription_status',e.subscription_status,
    'requires_payment',(select requires_payment from public.projects where id=target_project_id));
end;
$$;

create or replace function public.project_billing_access_status(target_project_id uuid)
returns text language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.can_view_billing_project(target_project_id) then
    raise exception 'Project access is not available.' using errcode='42501'; end if;
  if not (select requires_payment from public.projects where id=target_project_id) then return 'legacy'; end if;
  if private.billing_project_covered(target_project_id) then return 'covered'; end if;
  if private.payment_mode()='test' and exists(select 1 from public.razorpay_test_entitlement_periods e
    join public.razorpay_test_subscription_sites s on s.link_id=e.link_id where s.project_id=target_project_id) then
    return 'expired'; end if;
  if private.payment_mode()='live' and exists(select 1 from public.razorpay_live_entitlement_periods e
    join public.razorpay_live_subscription_sites s on s.link_id=e.link_id where s.project_id=target_project_id) then return 'expired'; end if;
  return 'uncovered';
end;
$$;

create or replace function public.create_pending_paid_site(request_id uuid, target_organization uuid, project_name text,
  site_label text, site_location text, starts date, details text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare p public.projects%rowtype;
begin
  if private.payment_mode() <> 'test' then raise exception 'Payment mode does not match this database.' using errcode='42501'; end if;
  if not private.is_organization_admin(target_organization) or request_id is null then
    raise exception 'Company Super Admin required.' using errcode='42501'; end if;
  perform 1 from public.organizations where id=target_organization for update;
  select * into p from public.projects where id=request_id;
  if found then
    if p.organization_id<>target_organization or p.created_by is distinct from auth.uid()
      or not p.requires_payment or p.name<>btrim(project_name) or p.site_name<>btrim(site_label)
      or p.location<>btrim(site_location) or p.start_date<>starts or p.description is distinct from nullif(btrim(details),'') then
      raise exception 'Site request identity mismatch.' using errcode='22023'; end if;
    return p.id;
  end if;
  insert into public.projects(id,organization_id,name,site_name,location,start_date,description,requires_payment)
    values(request_id,target_organization,btrim(project_name),btrim(site_label),btrim(site_location),starts,nullif(btrim(details),''),true);
  return request_id;
end;
$$;
