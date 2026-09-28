-- Test-only evidence, NOT billing settlement. No backfill, access-policy change,
-- paid-site update, or call to apply_trusted_company_billing_event is permitted.
create table public.razorpay_test_subscriptions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null unique references public.organizations(id) on delete restrict,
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
  unique (id, organization_id),
  check ((subscription_id is null) = (linked_at is null))
);
create table public.razorpay_test_subscription_sites (
  link_id uuid not null,
  organization_id uuid not null,
  project_id uuid not null,
  primary key (link_id, project_id),
  constraint razorpay_test_sites_link_fk foreign key (link_id, organization_id) references public.razorpay_test_subscriptions(id, organization_id) on delete restrict,
  constraint razorpay_test_sites_project_fk foreign key (organization_id, project_id) references public.projects(organization_id, id) on delete restrict
);
create index razorpay_test_sites_project_idx on public.razorpay_test_subscription_sites(project_id);
create table public.razorpay_test_webhook_events (
  event_id text primary key check (length(event_id) between 1 and 200),
  body_sha256 text not null check (body_sha256 ~ '^[a-f0-9]{64}$'),
  event_kind text not null check (length(event_kind) between 1 and 100),
  subscription_id text check (subscription_id ~ '^sub_[A-Za-z0-9]+$'),
  occurred_at timestamptz not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  result text not null default 'received' check (result in ('received','unlinked','observed','rejected','verified','ignored')),
  link_id uuid references public.razorpay_test_subscriptions(id) on delete restrict
);
create index razorpay_test_events_retry_idx on public.razorpay_test_webhook_events(result, received_at);
create table public.razorpay_test_charges (
  payment_id text primary key check (payment_id ~ '^pay_[A-Za-z0-9]+$'),
  invoice_id text not null unique check (invoice_id ~ '^inv_[A-Za-z0-9]+$'),
  link_id uuid not null references public.razorpay_test_subscriptions(id) on delete restrict,
  first_event_id text not null references public.razorpay_test_webhook_events(event_id) on delete restrict,
  amount_paise bigint not null check (amount_paise > 0),
  currency text not null default 'INR' check (currency = 'INR'),
  period_start timestamptz not null,
  period_end timestamptz not null check (period_end > period_start),
  verified_at timestamptz not null default now(),
  unique (link_id, period_start, period_end)
);
create index razorpay_test_charges_link_idx on public.razorpay_test_charges(link_id);

alter table public.razorpay_test_subscriptions enable row level security;
alter table public.razorpay_test_subscription_sites enable row level security;
alter table public.razorpay_test_webhook_events enable row level security;
alter table public.razorpay_test_charges enable row level security;
-- No browser policies or grants. All mutations are narrow service-role RPCs.
revoke all on public.razorpay_test_subscriptions, public.razorpay_test_subscription_sites,
  public.razorpay_test_webhook_events, public.razorpay_test_charges from public, anon, authenticated, service_role;
grant select on public.razorpay_test_subscriptions, public.razorpay_test_subscription_sites,
  public.razorpay_test_webhook_events, public.razorpay_test_charges to service_role;

create function public.reserve_razorpay_test_subscription(target_organization uuid, actor uuid, target_plan text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.razorpay_test_subscriptions%rowtype; selected uuid[];
begin
  if target_plan is null or target_plan !~ '^plan_[A-Za-z0-9]+$' then
    raise exception 'Invalid Test Mode plan.' using errcode = '22023';
  end if;
  -- Same company lock as set_company_billing_site_request. Captures one coherent
  -- selection; one permanent reservation per company prevents cross-tab races.
  perform 1 from public.organizations where id = target_organization and status = 'active' for update;
  if not found or not exists (select 1 from public.organization_memberships
    where organization_id = target_organization and profile_id = actor
      and status = 'approved' and role = 'super_admin') then
    raise exception 'Company Super Admin required.' using errcode = '42501';
  end if;
  if exists(select 1 from public.company_billing_accounts where organization_id = target_organization
      and (status <> 'draft' or enforcement_started_at is not null))
    or exists(select 1 from public.company_billing_site_selections where organization_id = target_organization and status = 'paid') then
    raise exception 'Only a fresh draft company is supported.' using errcode = '22023';
  end if;
  select array_agg(s.project_id order by s.project_id) into selected
  from public.company_billing_site_selections s join public.projects p
    on p.id = s.project_id and p.organization_id = s.organization_id
  where s.organization_id = target_organization and s.status = 'requested';
  if coalesce(cardinality(selected), 0) = 0 then
    raise exception 'Choose a test site first.' using errcode = '22023';
  end if;
  select * into r from public.razorpay_test_subscriptions where organization_id = target_organization;
  if found then
    if r.created_by <> actor or r.plan_id <> target_plan or r.project_ids <> selected then
      raise exception 'Existing checkout requires reconciliation; its selection is immutable.' using errcode = '22023';
    end if;
    return jsonb_build_object('created', false, 'link', to_jsonb(r));
  end if;
  insert into public.razorpay_test_subscriptions(organization_id, created_by, project_ids, plan_id, quantity, expected_amount_paise)
    values(target_organization, actor, selected, target_plan, cardinality(selected), cardinality(selected)::bigint * 299900)
    returning * into r;
  insert into public.razorpay_test_subscription_sites(link_id, organization_id, project_id)
    select r.id, target_organization, unnest(selected);
  return jsonb_build_object('created', true, 'link', to_jsonb(r));
end;
$$;

create function public.bind_razorpay_test_subscription(target_link uuid, provider_subscription text)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.razorpay_test_subscriptions%rowtype;
begin
  select * into r from public.razorpay_test_subscriptions where id = target_link for update;
  if not found or provider_subscription is null or provider_subscription !~ '^sub_[A-Za-z0-9]+$' then
    raise exception 'Invalid subscription binding.' using errcode = '22023';
  end if;
  if r.subscription_id is not null and r.subscription_id <> provider_subscription then
    raise exception 'Subscription binding is immutable.' using errcode = '22023';
  end if;
  if r.subscription_id is null then
    update public.razorpay_test_subscriptions set subscription_id = provider_subscription, linked_at = now() where id = target_link;
  end if;
end;
$$;

create function public.receive_razorpay_test_event(provider_event text, body_hash text, kind text, provider_subscription text, occurred timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.razorpay_test_webhook_events%rowtype;
begin
  insert into public.razorpay_test_webhook_events(event_id, body_sha256, event_kind, subscription_id, occurred_at)
  values(provider_event, body_hash, kind, provider_subscription, occurred) on conflict (event_id) do nothing;
  select * into r from public.razorpay_test_webhook_events where event_id = provider_event for update;
  if r.body_sha256 <> body_hash or r.event_kind <> kind
    or r.subscription_id is distinct from provider_subscription or r.occurred_at <> occurred then
    raise exception 'Webhook event identity collision.' using errcode = '22023';
  end if;
  return to_jsonb(r);
end;
$$;

create function public.finish_razorpay_test_event(provider_event text, body_hash text, outcome text, target_link uuid,
  provider_payment text default null, provider_invoice text default null, paid_amount bigint default null,
  period_from timestamptz default null, period_to timestamptz default null)
returns text language plpgsql security definer set search_path = '' as $$
declare e public.razorpay_test_webhook_events%rowtype; r public.razorpay_test_subscriptions%rowtype;
  c public.razorpay_test_charges%rowtype;
begin
  select * into e from public.razorpay_test_webhook_events where event_id = provider_event for update;
  if not found or e.body_sha256 <> body_hash then raise exception 'Unknown event.' using errcode = '22023'; end if;
  if e.result not in ('received','unlinked') then return e.result; end if;
  if outcome is null or outcome not in ('unlinked','observed','rejected','verified','ignored') then
    raise exception 'Invalid event result.' using errcode = '22023';
  end if;
  if target_link is not null then
    select * into r from public.razorpay_test_subscriptions where id = target_link for update;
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
    insert into public.razorpay_test_charges(payment_id, invoice_id, link_id, first_event_id, amount_paise, period_start, period_end)
      values(provider_payment, provider_invoice, r.id, provider_event, paid_amount, period_from, period_to)
      on conflict (payment_id) do nothing;
    select * into c from public.razorpay_test_charges where payment_id = provider_payment;
    if c.invoice_id <> provider_invoice or c.link_id <> r.id or c.amount_paise <> paid_amount
      or c.period_start <> period_from or c.period_end <> period_to then
      raise exception 'Payment was already bound to different facts.' using errcode = '22023';
    end if;
  end if;
  update public.razorpay_test_webhook_events set result = outcome, link_id = target_link,
    processed_at = case when outcome = 'unlinked' then null else now() end where event_id = provider_event;
  return outcome;
end;
$$;

revoke all on function public.reserve_razorpay_test_subscription(uuid,uuid,text),
 public.bind_razorpay_test_subscription(uuid,text), public.receive_razorpay_test_event(text,text,text,text,timestamptz),
 public.finish_razorpay_test_event(text,text,text,uuid,text,text,bigint,timestamptz,timestamptz) from public, anon, authenticated;
grant execute on function public.reserve_razorpay_test_subscription(uuid,uuid,text),
 public.bind_razorpay_test_subscription(uuid,text), public.receive_razorpay_test_event(text,text,text,text,timestamptz),
 public.finish_razorpay_test_event(text,text,text,uuid,text,text,bigint,timestamptz,timestamptz) to service_role;
