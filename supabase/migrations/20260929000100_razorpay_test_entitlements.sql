-- Test Mode entitlements only. Applying this migration settles NOTHING.
-- Never call the company-wide cutover RPC: all legacy/free access stays intact.
-- Independent single-site subscriptions supersede the company renewal draft.
-- Existing rows retain their free-access bit. Ordinary clients cannot set or
-- change it; ALL new authenticated projects require a paid entitlement.
alter table public.projects add column requires_payment boolean not null default false;
drop policy projects_insert_admin on public.projects;
create policy projects_insert_admin on public.projects for insert to authenticated
  with check (private.is_organization_admin(organization_id) and requires_payment);
create function private.protect_project_payment_mode()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.requires_payment is distinct from old.requires_payment then
    raise exception 'Existing site payment mode cannot be changed.' using errcode='23514';
  end if;
  return new;
end;
$$;
revoke all on function private.protect_project_payment_mode() from public,anon,authenticated,service_role;
create trigger projects_payment_mode before update on public.projects
for each row execute function private.protect_project_payment_mode();

-- Abort rather than guess how any historical multi-site checkout should split.
alter table public.razorpay_test_subscriptions add constraint razorpay_one_site
  check (quantity=1 and cardinality(project_ids)=1 and expected_amount_paise=299900);
alter table public.razorpay_test_subscriptions drop constraint razorpay_test_subscriptions_organization_id_key;
create unique index razorpay_one_reservation_per_site on public.razorpay_test_subscriptions ((project_ids[1]));
create function public.reserve_razorpay_site_subscription(target_organization uuid, actor uuid, target_plan text, target_project uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.razorpay_test_subscriptions%rowtype;
begin
  perform 1 from public.organizations where id=target_organization and status='active' for update;
  if not found or not exists(select 1 from public.organization_memberships where organization_id=target_organization
    and profile_id=actor and role='super_admin' and status='approved') or not exists(select 1 from public.projects
    where id=target_project and organization_id=target_organization) then
    raise exception 'Company Super Admin and its exact site required.' using errcode='42501';
  end if;
  if target_plan is null or target_plan !~ '^plan_[A-Za-z0-9]+$' then raise exception 'Invalid Test Mode plan.' using errcode='22023'; end if;
  select * into r from public.razorpay_test_subscriptions where project_ids=array[target_project];
  if found then
    if r.organization_id<>target_organization or r.plan_id<>target_plan then
      raise exception 'Existing checkout binding mismatch.' using errcode='22023'; end if;
    return jsonb_build_object('created',false,'link',to_jsonb(r));
  end if;
  -- New checkout is only for a new, locked site. Legacy North uses its existing
  -- immutable reservation; no second charge or new legacy-site reservation.
  if not exists(select 1 from public.projects where id=target_project and requires_payment) then
    raise exception 'Existing free sites do not need a new checkout.' using errcode='22023'; end if;
  insert into public.razorpay_test_subscriptions(organization_id,created_by,project_ids,plan_id,quantity,expected_amount_paise)
    values(target_organization,actor,array[target_project],target_plan,1,299900) returning * into r;
  insert into public.razorpay_test_subscription_sites(link_id,organization_id,project_id)
    values(r.id,target_organization,target_project);
  insert into public.company_billing_site_selections(organization_id,project_id) values(target_organization,target_project)
    on conflict(project_id) do nothing;
  return jsonb_build_object('created',true,'link',to_jsonb(r));
end;
$$;
revoke all on function public.reserve_razorpay_site_subscription(uuid,uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.reserve_razorpay_site_subscription(uuid,uuid,text,uuid) to service_role;
-- Retain historical function for migration history, but close its aggregate path.
revoke all on function public.reserve_razorpay_test_subscription(uuid,uuid,text) from public,anon,authenticated,service_role;
alter table public.razorpay_test_charges add constraint razorpay_test_charge_link_key
  unique (payment_id, link_id);

create table public.razorpay_test_entitlement_periods (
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
  constraint test_entitlement_charge_fk foreign key (payment_id, link_id)
    references public.razorpay_test_charges(payment_id, link_id) on delete restrict,
  constraint test_entitlement_company_fk foreign key (link_id, organization_id)
    references public.razorpay_test_subscriptions(id, organization_id) on delete restrict,
  constraint test_entitlement_month check (period_end >= period_start + interval '27 days'
    and period_end <= period_start + interval '32 days'),
  constraint test_entitlement_refund check ((refund_amount_paise = 0) = (refund_review_at is null))
);
create index test_entitlement_company_period_idx
  on public.razorpay_test_entitlement_periods(organization_id, period_start, period_end);
alter table public.razorpay_test_entitlement_periods enable row level security;
revoke all on public.razorpay_test_entitlement_periods from public, anon, authenticated, service_role;
grant select on public.razorpay_test_entitlement_periods to service_role;
create trigger test_entitlement_audit after insert or update or delete
  on public.razorpay_test_entitlement_periods for each row execute function private.capture_audit_event();


-- Facts are a whitelisted fresh Test Mode GET snapshot supplied ONLY by the
-- server verifier. IDs, scope, amount and period must ALSO match stored signed
-- charge evidence. No caller-supplied company, site allocation or new period.
create function public.settle_razorpay_test_charge(provider_payment text, facts jsonb, checked timestamptz)
returns text language plpgsql security definer set search_path = '' as $$
declare c public.razorpay_test_charges%rowtype; l public.razorpay_test_subscriptions%rowtype;
  prior public.razorpay_test_entitlement_periods%rowtype;
  selected uuid[]; site_digest text; refunded bigint; first_settlement boolean;
begin
  if checked is null or checked < clock_timestamp()-interval '2 minutes'
    or checked > clock_timestamp()+interval '5 seconds' then
    raise exception 'Fresh provider verification required.' using errcode='22023';
  end if;
  select * into c from public.razorpay_test_charges where payment_id=provider_payment;
  if not found then raise exception 'Verified charge evidence required.' using errcode='22023'; end if;
  select * into l from public.razorpay_test_subscriptions where id=c.link_id;
  -- Same first lock as draft changes and every other billing writer.
  perform 1 from public.organizations where id=l.organization_id and status='active' for update;
  if not found then raise exception 'Active company required.' using errcode='22023'; end if;
  if not exists (select 1 from public.razorpay_test_webhook_events e
    where e.event_id=c.first_event_id and e.result='verified' and e.event_kind='subscription.charged'
      and e.link_id=l.id and e.subscription_id=l.subscription_id)
    or l.subscription_id is null or c.amount_paise<>l.expected_amount_paise or c.currency<>'INR'
    or l.unit_amount_paise<>299900 or l.expected_amount_paise<>l.quantity::bigint*299900
    or l.quantity<>cardinality(l.project_ids) then
    raise exception 'Verified charge binding mismatch.' using errcode='22023';
  end if;
  select array_agg(project_id order by project_id) into selected
    from public.razorpay_test_subscription_sites where link_id=l.id and organization_id=l.organization_id;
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
  if exists(select 1 from public.razorpay_test_entitlement_periods e where e.link_id=l.id
    and e.payment_id<>c.payment_id and tstzrange(e.period_start,e.period_end,'[)') && tstzrange(c.period_start,c.period_end,'[)')) then
    raise exception 'Overlapping invoice periods require reconciliation.' using errcode='22023';
  end if;
  first_settlement := not exists(select 1 from public.company_billing_verified_events
    where organization_id=l.organization_id and project_ids=l.project_ids and state='applied');
  select * into prior from public.razorpay_test_entitlement_periods where payment_id=c.payment_id;
  -- Stale reads cannot clear a refund or replace a more recent status. A
  -- positively observed refund is monotonic even if the GET completed late.
  insert into public.razorpay_test_entitlement_periods(payment_id,link_id,organization_id,period_start,period_end,
    refund_amount_paise,refund_review_at,subscription_status,checked_at)
  values(c.payment_id,l.id,l.organization_id,c.period_start,c.period_end,refunded,
    case when refunded>0 then now() end,facts->>'subscription_status',checked)
  on conflict(payment_id) do update set
    refund_amount_paise=greatest(razorpay_test_entitlement_periods.refund_amount_paise,excluded.refund_amount_paise),
    refund_review_at=coalesce(razorpay_test_entitlement_periods.refund_review_at,excluded.refund_review_at),
    subscription_status=case when excluded.checked_at>razorpay_test_entitlement_periods.checked_at
      then excluded.subscription_status else razorpay_test_entitlement_periods.subscription_status end,
    checked_at=greatest(razorpay_test_entitlement_periods.checked_at,excluded.checked_at), updated_at=now();

  if refunded=0 and prior.refund_review_at is null then
    if not exists(select 1 from public.company_billing_verified_events where provider_payment_id=c.payment_id) then
      insert into public.company_billing_verified_events(organization_id,provider_event_id,provider_payment_id,
        event_kind,state,amount_paise,currency,project_ids,period_start,period_end,authorized_next_monthly_paise,applied_at)
      values(l.organization_id,'test_charge:'||c.payment_id,c.payment_id,
        case when first_settlement then 'initial_paid' else 'renewal_paid' end,'applied',c.amount_paise,'INR',
        l.project_ids,c.period_start,c.period_end,l.expected_amount_paise,now());
    elsif not exists(select 1 from public.company_billing_verified_events where provider_payment_id=c.payment_id
      and provider_event_id='test_charge:'||c.payment_id and organization_id=l.organization_id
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
revoke all on function public.settle_razorpay_test_charge(text,jsonb,timestamptz) from public, anon, authenticated;
grant execute on function public.settle_razorpay_test_charge(text,jsonb,timestamptz) to service_role;

-- Effective entitlement is derived from exact invoice intervals and DB time,
-- NOT the reporting snapshot's historical slot count or a provider status.
create function public.project_test_entitlement_status(target_project_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare e public.razorpay_test_entitlement_periods%rowtype; result text;
begin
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
revoke all on function public.project_test_entitlement_status(uuid) from public, anon;
grant execute on function public.project_test_entitlement_status(uuid) to authenticated;

-- This is the real access gate used by ALL operational RLS and private media.
-- No flag, browser success, company status, or another site's invoice grants it.
create or replace function private.billing_project_covered(target_project_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.projects p where p.id=target_project_id and
    (not p.requires_payment or exists(select 1 from public.razorpay_test_entitlement_periods e
      join public.razorpay_test_subscription_sites s on s.link_id=e.link_id and s.organization_id=e.organization_id
      where s.project_id=p.id and s.organization_id=p.organization_id
        and e.period_start<=now() and e.period_end>now() and e.refund_review_at is null)));
$$;
revoke all on function private.billing_project_covered(uuid) from public,anon,authenticated;
create or replace function public.project_billing_access_status(target_project_id uuid)
returns text language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.can_view_billing_project(target_project_id) then
    raise exception 'Project access is not available.' using errcode='42501'; end if;
  if not (select requires_payment from public.projects where id=target_project_id) then return 'legacy'; end if;
  if private.billing_project_covered(target_project_id) then return 'covered'; end if;
  if exists(select 1 from public.razorpay_test_entitlement_periods e
    join public.razorpay_test_subscription_sites s on s.link_id=e.link_id where s.project_id=target_project_id) then
    return 'expired'; end if;
  return 'uncovered';
end;
$$;
-- Disable the superseded aggregate settlement writer; no company paywall.
revoke all on function public.apply_trusted_company_billing_event(uuid,text,text,text,uuid[],bigint,text,timestamptz,timestamptz,bigint) from service_role;

create function public.create_pending_paid_site(request_id uuid, target_organization uuid, project_name text,
  site_label text, site_location text, starts date, details text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare p public.projects%rowtype;
begin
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
revoke all on function public.create_pending_paid_site(uuid,uuid,text,text,text,date,text) from public,anon,authenticated;
grant execute on function public.create_pending_paid_site(uuid,uuid,text,text,text,date,text) to authenticated;
