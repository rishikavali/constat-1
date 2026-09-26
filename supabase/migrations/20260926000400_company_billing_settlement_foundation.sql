-- Provider-independent settlement boundary. This is intentionally not wired to
-- checkout or webhooks. Only a future server-side verifier may call the RPC.
-- Existing organizations retain legacy access until a verified first payment.

create table public.company_billing_verified_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  provider_event_id text not null unique,
  provider_payment_id text unique,
  event_kind text not null check (event_kind in (
    'initial_paid', 'addition_paid', 'renewal_paid',
    'renewal_failed', 'cancelled'
  )),
  state text not null check (state in (
    'applied', 'deferred', 'stale', 'needs_reconciliation'
  )),
  amount_paise bigint not null check (amount_paise >= 0),
  currency text not null check (currency = 'INR'),
  project_ids uuid[] not null default '{}',
  period_start timestamptz,
  period_end timestamptz,
  authorized_next_monthly_paise bigint not null
    check (authorized_next_monthly_paise >= 0),
  received_at timestamptz not null default now(),
  applied_at timestamptz,
  constraint company_billing_verified_events_payment_shape check (
    (event_kind in ('initial_paid', 'addition_paid', 'renewal_paid')
      and provider_payment_id is not null and amount_paise > 0)
    or (event_kind in ('renewal_failed', 'cancelled')
      and provider_payment_id is null and amount_paise = 0
      and authorized_next_monthly_paise = 0)
  ),
  constraint company_billing_verified_events_applied_at check (
    (state = 'applied' and applied_at is not null)
    or (state <> 'applied' and applied_at is null)
  )
);
create index company_billing_verified_events_org_state_idx
  on public.company_billing_verified_events(organization_id, state, period_start);

alter table public.company_billing_verified_events enable row level security;
revoke all on public.company_billing_verified_events from public, anon, authenticated;
-- The existing billing tables are now mutated only inside guarded definer
-- functions. The service role cannot skip the settlement transaction with
-- direct Data API writes. Existing browser draft choices still use their RPC.
revoke insert, update, delete on public.company_billing_accounts,
  public.company_billing_site_selections from service_role;
-- Even the service role uses the guarded RPC, not direct ledger DML.
revoke insert, update, delete on public.company_billing_verified_events from service_role;
grant select on public.company_billing_verified_events to service_role;

create trigger company_billing_verified_events_audit
after insert or update on public.company_billing_verified_events
for each row execute function private.capture_audit_event();

-- A later verified renewal can arrive before its predecessor. Keep it inert
-- until the earlier paid cycle settles, then advance in period order. A
-- mismatched amount never extends access and requires explicit reconciliation.
create function private.apply_deferred_company_renewals(target_organization_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  account_row public.company_billing_accounts%rowtype;
  event_row public.company_billing_verified_events%rowtype;
  iterations integer := 0;
begin
  loop
    iterations := iterations + 1;
    if iterations > 120 then
      raise exception 'Too many deferred renewal events.' using errcode = '22023';
    end if;
    select * into account_row from public.company_billing_accounts
      where organization_id = target_organization_id for update;
    select * into event_row from public.company_billing_verified_events
      where organization_id = target_organization_id
        and event_kind in ('renewal_failed', 'cancelled')
        and state = 'deferred' and period_start = account_row.renewal_at
      order by received_at, id limit 1 for update;
    if event_row.id is not null then
      if event_row.event_kind = 'cancelled' then
        update public.company_billing_accounts set
          status = 'cancelled', cancel_at_period_end = true
          where id = account_row.id;
      elsif account_row.status = 'active' and account_row.paid_through <= now() then
        update public.company_billing_accounts set status = 'past_due'
          where id = account_row.id;
      end if;
      update public.company_billing_verified_events set
        state = 'applied', applied_at = now() where id = event_row.id;
      continue;
    end if;
    select * into event_row from public.company_billing_verified_events
      where organization_id = target_organization_id
        and event_kind = 'renewal_paid' and state = 'deferred'
        and period_start = account_row.renewal_at
      order by received_at, id limit 1 for update;
    exit when event_row.id is null;
    if account_row.status = 'cancelled'
       or event_row.amount_paise <> account_row.authorized_site_count::bigint * 299900
       or event_row.authorized_next_monthly_paise <> event_row.amount_paise then
      update public.company_billing_verified_events
        set state = 'needs_reconciliation' where id = event_row.id;
      exit;
    end if;
    update public.company_billing_accounts set
      status = 'active', paid_through = event_row.period_end,
      renewal_at = event_row.period_end, cancel_at_period_end = false
      where id = account_row.id;
    update public.company_billing_verified_events set
      state = 'applied', applied_at = now() where id = event_row.id;
  end loop;
  update public.company_billing_verified_events e set state = 'needs_reconciliation'
    where e.organization_id = target_organization_id
      and e.event_kind = 'renewal_paid' and e.state = 'deferred'
      and e.period_start < (
        select a.renewal_at from public.company_billing_accounts a
        where a.organization_id = target_organization_id
      );
  update public.company_billing_verified_events e set state = 'stale'
    where e.organization_id = target_organization_id
      and e.event_kind in ('renewal_failed', 'cancelled')
      and e.state = 'deferred' and e.period_start < (
        select a.renewal_at from public.company_billing_accounts a
        where a.organization_id = target_organization_id
      );
end;
$$;
revoke all on function private.apply_deferred_company_renewals(uuid)
from public, anon, authenticated;

-- The function's arguments are verified-provider facts, NOT browser claims.
-- It is not called anywhere in the running app and no browser role can invoke
-- it. A future adapter must verify signature, payment capture, subscription
-- identity, mandate amount, and company intent before using the service role.
create function public.apply_trusted_company_billing_event(
  target_organization_id uuid,
  external_event_id text,
  external_payment_id text,
  event_type text,
  selected_project_ids uuid[],
  captured_amount_paise bigint,
  captured_currency text,
  cycle_start timestamptz,
  cycle_end timestamptz,
  authorized_next_monthly_paise bigint
)
returns text language plpgsql security definer set search_path = '' as $$
declare
  account_row public.company_billing_accounts%rowtype;
  previous public.company_billing_verified_events%rowtype;
  result_state text := 'applied';
  site_count integer := pg_catalog.cardinality(selected_project_ids);
  matching_count integer;
begin
  if target_organization_id is null
     or external_event_id !~ '^[A-Za-z0-9_:-]{8,200}$'
     or event_type not in ('initial_paid', 'addition_paid', 'renewal_paid',
                           'renewal_failed', 'cancelled')
     or captured_currency <> 'INR'
     or selected_project_ids is null
     or pg_catalog.array_position(selected_project_ids, null) is not null
     or site_count <> (
       select pg_catalog.count(distinct site_id)
       from pg_catalog.unnest(selected_project_ids) as site_id
     )
     or captured_amount_paise is null or authorized_next_monthly_paise is null
     or captured_amount_paise < 0 or authorized_next_monthly_paise < 0 then
    raise exception 'Invalid verified billing event.' using errcode = '22023';
  end if;
  if (event_type in ('initial_paid', 'addition_paid', 'renewal_paid')
        and (external_payment_id is null
          or external_payment_id !~ '^[A-Za-z0-9_:-]{8,200}$'
          or captured_amount_paise = 0))
     or (event_type in ('renewal_failed', 'cancelled')
        and (external_payment_id is not null or captured_amount_paise <> 0
          or authorized_next_monthly_paise <> 0)) then
    raise exception 'Invalid payment evidence shape.' using errcode = '22023';
  end if;
  if event_type in ('initial_paid', 'renewal_paid') and (
       cycle_start is null or cycle_end is null
       or cycle_end < cycle_start + interval '27 days'
       or cycle_end > cycle_start + interval '32 days') then
    raise exception 'A monthly paid period is required.' using errcode = '22023';
  end if;
  if event_type = 'addition_paid' and (cycle_start is not null or cycle_end is null)
     or event_type in ('renewal_failed', 'cancelled') and
       (cycle_start is null or cycle_end is not null or site_count <> 0)
     or event_type = 'renewal_paid' and site_count <> 0 then
    raise exception 'Invalid billing event period or sites.' using errcode = '22023';
  end if;

  -- This organization lock serializes event replay, site allocation, and the
  -- existing draft-selection RPC. A failed transition rolls back its receipt.
  perform 1 from public.organizations
    where id = target_organization_id and status = 'active' for update;
  if not found then
    raise exception 'An active company is required.' using errcode = '22023';
  end if;
  select * into previous from public.company_billing_verified_events
    where provider_event_id = external_event_id;
  if previous.id is not null then
    if previous.organization_id is distinct from target_organization_id
       or previous.provider_payment_id is distinct from external_payment_id
       or previous.event_kind is distinct from event_type
       or previous.project_ids is distinct from selected_project_ids
       or previous.amount_paise is distinct from captured_amount_paise
       or previous.currency is distinct from captured_currency
       or previous.period_start is distinct from cycle_start
       or previous.period_end is distinct from cycle_end
       or previous.authorized_next_monthly_paise
          is distinct from authorized_next_monthly_paise then
      raise exception 'Conflicting event replay.' using errcode = '23505';
    end if;
    return previous.state;
  end if;
  if external_payment_id is not null and exists (
    select 1 from public.company_billing_verified_events
    where provider_payment_id = external_payment_id
  ) then
    raise exception 'Payment has already been settled.' using errcode = '23505';
  end if;

  select * into account_row from public.company_billing_accounts
    where organization_id = target_organization_id for update;
  if event_type = 'initial_paid' then
    if site_count < 1 or cycle_end <= now()
       or cycle_start > now() + interval '5 minutes'
       or account_row.enforcement_started_at is not null
       or (account_row.id is not null and
         (account_row.status <> 'draft' or account_row.authorized_site_count <> 0
          or account_row.renewal_at is not null or account_row.paid_through is not null))
       or captured_amount_paise <> site_count::bigint * 299900
       or authorized_next_monthly_paise <> captured_amount_paise then
      raise exception 'Initial payment does not match a fresh company period.'
        using errcode = '22023';
    end if;
    select pg_catalog.count(*) into matching_count
      from public.company_billing_site_selections s
      where s.organization_id = target_organization_id and s.status = 'requested'
        and s.project_id = any(selected_project_ids);
    if matching_count <> site_count or
       (select pg_catalog.count(*) from public.company_billing_site_selections s
        where s.organization_id = target_organization_id and s.status = 'requested')
          <> site_count then
      raise exception 'Paid sites must exactly match the requested sites.'
        using errcode = '22023';
    end if;
  elsif event_type = 'addition_paid' then
    if account_row.enforcement_started_at is null or account_row.status <> 'active'
       or account_row.paid_through <= now() or site_count < 1
       or cycle_end is distinct from account_row.renewal_at
       or captured_amount_paise <> site_count::bigint * 299900
       or authorized_next_monthly_paise <>
         (account_row.authorized_site_count + site_count)::bigint * 299900 then
      raise exception 'Addition charge or future mandate does not match the company period.'
        using errcode = '22023';
    end if;
    select pg_catalog.count(*) into matching_count
      from public.company_billing_site_selections s
      where s.organization_id = target_organization_id and s.status = 'requested'
        and s.project_id = any(selected_project_ids);
    if matching_count <> site_count then
      raise exception 'Every added site must be explicitly requested.'
        using errcode = '22023';
    end if;
  elsif event_type = 'renewal_paid' then
    if account_row.enforcement_started_at is null then
      result_state := 'deferred';
    elsif cycle_start < account_row.renewal_at then
      result_state := 'needs_reconciliation';
    elsif cycle_start > account_row.renewal_at then
      result_state := 'deferred';
    elsif account_row.status = 'cancelled' then
      result_state := 'needs_reconciliation';
    elsif captured_amount_paise <>
          account_row.authorized_site_count::bigint * 299900
       or authorized_next_monthly_paise <> captured_amount_paise then
      result_state := 'needs_reconciliation';
    end if;
  else
    if account_row.enforcement_started_at is null then
      raise exception 'No paid company period exists.' using errcode = '22023';
    end if;
    if cycle_start < account_row.renewal_at then
      result_state := 'stale';
    elsif cycle_start > account_row.renewal_at then
      result_state := 'deferred';
    end if;
  end if;

  insert into public.company_billing_verified_events (
    organization_id, provider_event_id, provider_payment_id, event_kind,
    state, amount_paise, currency, project_ids, period_start, period_end,
    authorized_next_monthly_paise, applied_at
  ) values (
    target_organization_id, external_event_id, external_payment_id, event_type,
    result_state, captured_amount_paise, captured_currency,
    selected_project_ids, cycle_start, cycle_end,
    authorized_next_monthly_paise,
    case when result_state = 'applied' then now() else null end
  );

  if result_state <> 'applied' then return result_state; end if;
  if event_type = 'initial_paid' then
    update public.company_billing_site_selections set status = 'paid'
      where organization_id = target_organization_id
        and project_id = any(selected_project_ids);
    if account_row.id is null then
      insert into public.company_billing_accounts (
        organization_id, status, authorized_site_count,
        renewal_at, paid_through, enforcement_started_at
      ) values (
        target_organization_id, 'active', site_count,
        cycle_end, cycle_end, now()
      );
    else
      update public.company_billing_accounts set
        status = 'active', authorized_site_count = site_count,
        renewal_at = cycle_end, paid_through = cycle_end,
        enforcement_started_at = now()
        where id = account_row.id;
    end if;
    perform private.apply_deferred_company_renewals(target_organization_id);
  elsif event_type = 'addition_paid' then
    update public.company_billing_site_selections set status = 'paid'
      where organization_id = target_organization_id
        and project_id = any(selected_project_ids);
    update public.company_billing_accounts set
      authorized_site_count = authorized_site_count + site_count
      where id = account_row.id;
  elsif event_type = 'renewal_paid' then
    update public.company_billing_accounts set
      status = 'active', paid_through = cycle_end, renewal_at = cycle_end,
      cancel_at_period_end = false where id = account_row.id;
    perform private.apply_deferred_company_renewals(target_organization_id);
  elsif event_type = 'renewal_failed' then
    if account_row.status = 'active' and account_row.paid_through <= now() then
      update public.company_billing_accounts set status = 'past_due'
        where id = account_row.id;
    end if;
  elsif event_type = 'cancelled' then
    update public.company_billing_accounts set
      status = 'cancelled', cancel_at_period_end = true
      where id = account_row.id;
  end if;
  return 'applied';
end;
$$;
revoke all on function public.apply_trusted_company_billing_event(
  uuid, text, text, text, uuid[], bigint, text, timestamptz, timestamptz, bigint
) from public, anon, authenticated;
grant execute on function public.apply_trusted_company_billing_event(
  uuid, text, text, text, uuid[], bigint, text, timestamptz, timestamptz, bigint
) to service_role;
