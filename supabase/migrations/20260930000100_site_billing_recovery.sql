-- Additive Test Mode recovery/management. No provider writes or settlement on apply.
-- Recovery is independently API-verified, NEVER represented as a signed webhook.
alter table public.razorpay_test_charges alter column first_event_id drop not null;
create table public.razorpay_test_api_recoveries (
  id uuid not null unique default gen_random_uuid(),
  payment_id text primary key,
  link_id uuid not null,
  organization_id uuid not null,
  facts_sha256 text not null check (facts_sha256 ~ '^[a-f0-9]{64}$'),
  verified_at timestamptz not null,
  created_at timestamptz not null default now(),
  foreign key(payment_id,link_id) references public.razorpay_test_charges(payment_id,link_id) on delete restrict,
  foreign key(link_id,organization_id) references public.razorpay_test_subscriptions(id,organization_id) on delete restrict
);
alter table public.razorpay_test_api_recoveries enable row level security;
revoke all on public.razorpay_test_api_recoveries from public,anon,authenticated,service_role;
grant select on public.razorpay_test_api_recoveries to service_role;
create trigger test_recovery_audit after insert on public.razorpay_test_api_recoveries
  for each row execute function private.capture_audit_event();

create table public.razorpay_test_subscription_management (
  id uuid not null unique default gen_random_uuid(),
  link_id uuid primary key references public.razorpay_test_subscriptions(id) on delete restrict,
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
  foreign key(link_id,organization_id) references public.razorpay_test_subscriptions(id,organization_id) on delete restrict
);
alter table public.razorpay_test_subscription_management enable row level security;
revoke all on public.razorpay_test_subscription_management from public,anon,authenticated,service_role;
grant select on public.razorpay_test_subscription_management to service_role;
create trigger test_management_audit after insert or update on public.razorpay_test_subscription_management
  for each row execute function private.capture_audit_event();

create or replace function public.settle_razorpay_test_charge(provider_payment text, facts jsonb, checked timestamptz)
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
  if not (exists (select 1 from public.razorpay_test_webhook_events e
    where e.event_id=c.first_event_id and e.result='verified' and e.event_kind='subscription.charged'
      and e.link_id=l.id and e.subscription_id=l.subscription_id)
    or exists(select 1 from public.razorpay_test_api_recoveries r
      where r.payment_id=c.payment_id and r.link_id=l.id))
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

-- Insert evidence and settle in ONE transaction. Any mismatch rolls back both.
create function public.recover_razorpay_test_charge(target_link uuid, facts jsonb, checked timestamptz)
returns text language plpgsql security definer set search_path = '' as $$
declare l public.razorpay_test_subscriptions%rowtype; c public.razorpay_test_charges%rowtype; payment text; invoice text;
begin
  select * into l from public.razorpay_test_subscriptions where id=target_link;
  if not found or l.subscription_id is null then raise exception 'Durable checkout required.' using errcode='22023'; end if;
  perform 1 from public.organizations where id=l.organization_id and status='active' for update;
  if not found then raise exception 'Active company required.' using errcode='22023'; end if;
  payment:=facts#>>'{payment,id}'; invoice:=facts#>>'{invoice,id}';
  if payment is null or payment !~ '^pay_[A-Za-z0-9]+$' or invoice is null or invoice !~ '^inv_[A-Za-z0-9]+$' then
    raise exception 'Invalid provider identifiers.' using errcode='22023'; end if;
  insert into public.razorpay_test_charges(payment_id,invoice_id,link_id,first_event_id,amount_paise,currency,period_start,period_end)
    values(payment,invoice,l.id,null,(facts#>>'{invoice,amount}')::bigint,'INR',
      to_timestamp((facts#>>'{invoice,start}')::double precision),to_timestamp((facts#>>'{invoice,end}')::double precision))
    on conflict(payment_id) do nothing;
  select * into c from public.razorpay_test_charges where payment_id=payment;
  if c.link_id<>l.id or c.invoice_id<>invoice then raise exception 'Payment binding mismatch.' using errcode='22023'; end if;
  insert into public.razorpay_test_api_recoveries(payment_id,link_id,organization_id,facts_sha256,verified_at)
    values(payment,l.id,l.organization_id,encode(sha256(convert_to(facts::text,'UTF8')),'hex'),checked)
    on conflict(payment_id) do nothing;
  return public.settle_razorpay_test_charge(payment,facts,checked);
end;
$$;
revoke all on function public.recover_razorpay_test_charge(uuid,jsonb,timestamptz) from public,anon,authenticated;
grant execute on function public.recover_razorpay_test_charge(uuid,jsonb,timestamptz) to service_role;

-- Serialise the external cancel request. An uncertain provider response is
-- retained for support review; never blindly send another cancellation POST.
create function public.request_razorpay_test_cancellation(target_link uuid, actor uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare company uuid; claimed uuid;
begin
  select organization_id into company from public.razorpay_test_subscriptions where id=target_link and subscription_id is not null;
  perform 1 from public.organizations where id=company and status='active' for update;
  if not found or not exists(select 1 from public.organization_memberships
    where organization_id=company and profile_id=actor and status='approved' and role='super_admin') then
    raise exception 'Company Super Admin required.' using errcode='42501'; end if;
  insert into public.razorpay_test_subscription_management(link_id,organization_id) values(target_link,company) on conflict do nothing;
  update public.razorpay_test_subscription_management set cancellation_state='requested',cancellation_actor=actor,
    cancellation_requested_at=now(),updated_at=now() where link_id=target_link and cancellation_state='none'
    returning link_id into claimed;
  return claimed is not null;
end;
$$;
create function public.finish_razorpay_test_cancellation(target_link uuid, accepted boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if accepted is null then raise exception 'Outcome required.' using errcode='22023'; end if;
  update public.razorpay_test_subscription_management
    set cancellation_state=case when accepted then 'accepted' else 'review' end,updated_at=now()
    where link_id=target_link and cancellation_state='requested';
end;
$$;
revoke all on function public.request_razorpay_test_cancellation(uuid,uuid),public.finish_razorpay_test_cancellation(uuid,boolean)
  from public,anon,authenticated;
grant execute on function public.request_razorpay_test_cancellation(uuid,uuid),public.finish_razorpay_test_cancellation(uuid,boolean) to service_role;

-- Per-subscription lease: worker crashes can retry after expiry. An old worker
-- cannot advance a newer worker's cursor. Every invoice remains idempotent.
create function public.claim_razorpay_test_reconciliation(target_link uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.razorpay_test_subscription_management%rowtype;
begin
  if not exists(select 1 from public.razorpay_test_subscriptions where id=target_link and subscription_id is not null) then
    raise exception 'Bound subscription required.' using errcode='22023'; end if;
  insert into public.razorpay_test_subscription_management(link_id,organization_id)
    select id,organization_id from public.razorpay_test_subscriptions where id=target_link on conflict do nothing;
  update public.razorpay_test_subscription_management set lease_id=gen_random_uuid(),lease_until=now()+interval '3 minutes'
    where link_id=target_link and (lease_until is null or lease_until<now()) returning * into r;
  if not found then return null; end if;
  return jsonb_build_object('lease',r.lease_id,'cursor',r.reconciliation_cursor);
end;
$$;
create function public.finish_razorpay_test_reconciliation(target_link uuid, lease uuid, next_cursor integer, succeeded boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if succeeded is null or next_cursor is null or next_cursor<0 or next_cursor>10000 then
    raise exception 'Valid cursor required.' using errcode='22023'; end if;
  update public.razorpay_test_subscription_management set
    reconciliation_cursor=case when succeeded then next_cursor else reconciliation_cursor end,
    last_checked_at=case when succeeded then now() else last_checked_at end,
    next_check_at=now()+case when succeeded then interval '15 minutes' else interval '2 minutes' end,
    last_result=case when succeeded then 'ok' else 'retry' end,lease_id=null,lease_until=null,updated_at=now()
    where link_id=target_link and lease_id=lease;
end;
$$;
revoke all on function public.claim_razorpay_test_reconciliation(uuid),public.finish_razorpay_test_reconciliation(uuid,uuid,integer,boolean)
  from public,anon,authenticated;
grant execute on function public.claim_razorpay_test_reconciliation(uuid),public.finish_razorpay_test_reconciliation(uuid,uuid,integer,boolean) to service_role;

create function public.due_razorpay_test_reconciliations()
returns setof public.razorpay_test_subscriptions language sql stable security definer set search_path = '' as $$
  select l.* from public.razorpay_test_subscriptions l
    join public.organizations o on o.id=l.organization_id and o.status='active'
    left join public.razorpay_test_subscription_management m on m.link_id=l.id
    where l.subscription_id is not null and (m.next_check_at is null or m.next_check_at<=now())
      and (m.lease_until is null or m.lease_until<now())
    order by coalesce(m.next_check_at,l.created_at),l.id limit 3;
$$;
revoke all on function public.due_razorpay_test_reconciliations() from public,anon,authenticated;
grant execute on function public.due_razorpay_test_reconciliations() to service_role;
