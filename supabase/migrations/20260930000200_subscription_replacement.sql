-- Preserve every historical subscription, invoice, refund and entitlement.
alter table public.razorpay_test_subscriptions
  add column superseded_at timestamptz,
  add column replaces_link_id uuid unique references public.razorpay_test_subscriptions(id) on delete restrict,
  add column terminal_status text check (terminal_status in ('cancelled','completed','expired')),
  add column terminal_verified_at timestamptz;
drop index public.razorpay_one_reservation_per_site;
create unique index razorpay_one_reservation_per_site on public.razorpay_test_subscriptions ((project_ids[1]))
  where superseded_at is null;

create or replace function public.reserve_razorpay_site_subscription(target_organization uuid, actor uuid, target_plan text, target_project uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.razorpay_test_subscriptions%rowtype;
begin
  perform 1 from public.organizations where id=target_organization and status='active' for update;
  if not found or not exists(select 1 from public.organization_memberships where organization_id=target_organization
    and profile_id=actor and role='super_admin' and status='approved') or not exists(select 1 from public.projects
    where id=target_project and organization_id=target_organization and status='active') then
    raise exception 'Company Super Admin and its active site required.' using errcode='42501'; end if;
  if target_plan is null or target_plan !~ '^plan_[A-Za-z0-9]+$' then raise exception 'Invalid plan.' using errcode='22023'; end if;
  select * into r from public.razorpay_test_subscriptions where project_ids=array[target_project] and superseded_at is null;
  if found then
    if r.organization_id<>target_organization or r.plan_id<>target_plan then
      raise exception 'Existing checkout binding mismatch.' using errcode='22023'; end if;
    return jsonb_build_object('created',false,'link',to_jsonb(r));
  end if;
  if not exists(select 1 from public.projects where id=target_project and requires_payment) then
    raise exception 'Existing free sites do not need a new checkout.' using errcode='22023'; end if;
  insert into public.razorpay_test_subscriptions(organization_id,created_by,project_ids,plan_id,quantity,expected_amount_paise)
    values(target_organization,actor,array[target_project],target_plan,1,299900) returning * into r;
  insert into public.razorpay_test_subscription_sites(link_id,organization_id,project_id) values(r.id,target_organization,target_project);
  insert into public.company_billing_site_selections(organization_id,project_id) values(target_organization,target_project) on conflict(project_id) do nothing;
  return jsonb_build_object('created',true,'link',to_jsonb(r));
end;
$$;

-- Only the trusted server can attest fresh provider terminal-state checks.
-- This reserves a checkout; it never settles a payment or grants access.
create function public.replace_razorpay_test_subscription(target_link uuid, actor uuid, facts jsonb, checked timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare old_link public.razorpay_test_subscriptions%rowtype; r public.razorpay_test_subscriptions%rowtype;
begin
  select * into old_link from public.razorpay_test_subscriptions where id=target_link;
  perform 1 from public.organizations where id=old_link.organization_id and status='active' for update;
  if not found or not exists(select 1 from public.organization_memberships where organization_id=old_link.organization_id
    and profile_id=actor and status='approved' and role='super_admin') or not exists(select 1 from public.projects
    where id=old_link.project_ids[1] and organization_id=old_link.organization_id and status='active' and requires_payment) then
    raise exception 'Company Super Admin and paid-only site required.' using errcode='42501'; end if;
  -- Re-read AFTER the company lock. Concurrent requests see the same successor.
  select * into old_link from public.razorpay_test_subscriptions where id=target_link;
  select * into r from public.razorpay_test_subscriptions where replaces_link_id=target_link;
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
  if exists(select 1 from public.razorpay_test_entitlement_periods e
    join public.razorpay_test_subscriptions l on l.id=e.link_id
    where l.project_ids=old_link.project_ids and e.period_end>now()) then
    raise exception 'Wait until all existing paid periods have ended.' using errcode='22023'; end if;
  update public.razorpay_test_subscriptions set superseded_at=now(),terminal_status=facts->>'status',terminal_verified_at=checked where id=target_link;
  insert into public.razorpay_test_subscriptions(organization_id,created_by,project_ids,plan_id,quantity,expected_amount_paise,replaces_link_id)
    values(old_link.organization_id,actor,old_link.project_ids,old_link.plan_id,1,299900,target_link) returning * into r;
  insert into public.razorpay_test_subscription_sites(link_id,organization_id,project_id) values(r.id,r.organization_id,r.project_ids[1]);
  return jsonb_build_object('created',true,'link',to_jsonb(r));
end;
$$;
revoke all on function public.replace_razorpay_test_subscription(uuid,uuid,jsonb,timestamptz) from public,anon,authenticated;
grant execute on function public.replace_razorpay_test_subscription(uuid,uuid,jsonb,timestamptz) to service_role;
create trigger test_subscription_history_audit after insert or update on public.razorpay_test_subscriptions
  for each row execute function private.capture_audit_event();

-- Serialize with replacement and settlement (both lock the company first), and
-- deny a late old invoice from overlapping ANY generation of this site's ledger.
create function private.guard_test_site_period()
returns trigger language plpgsql security definer set search_path = '' as $$
declare l public.razorpay_test_subscriptions%rowtype;
begin
  select * into l from public.razorpay_test_subscriptions where id=new.link_id;
  perform 1 from public.organizations where id=l.organization_id for update;
  if l.superseded_at is not null and new.period_end>l.superseded_at then
    raise exception 'Replaced subscription cannot fund a new period.' using errcode='22023'; end if;
  if exists(select 1 from public.razorpay_test_entitlement_periods e
    join public.razorpay_test_subscriptions other on other.id=e.link_id
    where other.project_ids=l.project_ids and e.payment_id<>new.payment_id
      and tstzrange(e.period_start,e.period_end,'[)') && tstzrange(new.period_start,new.period_end,'[)')) then
    raise exception 'Overlapping site periods require reconciliation.' using errcode='22023'; end if;
  return new;
end;
$$;
revoke all on function private.guard_test_site_period() from public,anon,authenticated,service_role;
create trigger test_site_period_guard before insert or update on public.razorpay_test_entitlement_periods
  for each row execute function private.guard_test_site_period();
