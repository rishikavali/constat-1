-- A provider pause prevents charging immediately. Expiry cleanup is never the
-- mechanism that prevents a charge. No payment/period/record rows are modified.
create table public.site_subscription_holds (
  project_id uuid primary key,
  organization_id uuid not null,
  payment_mode text not null check(payment_mode in ('test','live')),
  link_id uuid not null,
  subscription_id text not null,
  generation uuid not null default gen_random_uuid(),
  phase text not null check(phase in ('pausing','paused','resuming','active','ending','ended')),
  operation_id uuid not null default gen_random_uuid(),
  dispatched boolean not null default false,
  period_start timestamptz not null,
  period_end timestamptz not null,
  next_charge_at timestamptz not null,
  paid_count integer not null check(paid_count>0),
  actor uuid not null references public.profiles(id),
  last_error text,
  updated_at timestamptz not null default now(),
  foreign key(organization_id,project_id) references public.projects(organization_id,id),
  check(period_end>period_start and next_charge_at=period_end)
);
alter table public.site_subscription_holds enable row level security;
revoke all on public.site_subscription_holds from public,anon,authenticated;
grant select on public.site_subscription_holds to authenticated;
grant select on public.site_subscription_holds to service_role;
create policy site_subscription_holds_read on public.site_subscription_holds for select to authenticated
  using(private.can_view_billing_project(project_id));
create index site_subscription_holds_due on public.site_subscription_holds(period_end) where phase in ('paused','ending');
create function private.audit_site_subscription_hold() returns trigger language plpgsql security definer set search_path='' as $$
begin
  insert into public.audit_events(organization_id,project_id,table_name,record_id,action,actor_id,changed_fields,before_data,after_data)
  values(new.organization_id,new.project_id,tg_table_name,new.project_id,lower(tg_op)::public.audit_action,new.actor,
    array['generation','phase','operation_id','dispatched','last_error'],
    case when tg_op='UPDATE' then to_jsonb(old) else null end,to_jsonb(new));
  return new;
end $$;
revoke all on function private.audit_site_subscription_hold() from public,anon,authenticated,service_role;
create trigger site_subscription_holds_audit after insert or update on public.site_subscription_holds
  for each row execute function private.audit_site_subscription_hold();

-- Service only. The application authenticates the actor; every mutation also
-- rechecks company ownership here. A worker must present the exact generation.
create function public.begin_site_subscription_hold(target_project uuid, actor uuid, action text, facts jsonb, expected_generation uuid default null)
returns public.site_subscription_holds language plpgsql security definer set search_path='' as $$
declare p public.projects%rowtype; h public.site_subscription_holds%rowtype; l record; cancellation text; mode text:=private.payment_mode();
  ending timestamptz; starting timestamptz; charging timestamptz; verified boolean;
begin
  select * into p from public.projects where id=target_project;
  perform 1 from public.organizations where id=p.organization_id and status='active' for update;
  if not found then raise exception 'Company unavailable.' using errcode='42501'; end if;
  if action<>'expire' and not exists(select 1 from public.organization_memberships m where m.organization_id=p.organization_id
    and m.profile_id=actor and m.role='super_admin' and m.status='approved') then
    raise exception 'Company Super Admin required.' using errcode='42501'; end if;
  select * into p from public.projects where id=target_project for update;
  select * into h from public.site_subscription_holds where project_id=p.id for update;
  if h.project_id is not null and h.payment_mode<>mode then raise exception 'Billing mode changed.'; end if;
  if action='expire' then
    if h.project_id is null or h.generation is distinct from expected_generation or p.status<>'completed'
      or h.phase not in ('paused','ending') or h.period_end>now() then return null; end if;
  elsif action='complete' then
    if h.project_id is not null and p.status='completed' then return h; end if;
    if h.project_id is not null and h.phase not in ('active','ended') then raise exception 'Billing operation still pending.'; end if;
    if p.status='completed' then raise exception 'Existing completion uses the earlier cancellation policy.'; end if;
    execute format('select * from public.razorpay_%s_subscriptions where organization_id=$1 and $2=any(project_ids) and superseded_at is null',mode)
      into l using p.organization_id,p.id;
    if l.id is null or l.project_ids<>array[p.id] or l.subscription_id is null or facts->>'subscription' is distinct from l.subscription_id
      or facts->>'link' is distinct from l.id::text or facts->>'mode' is distinct from mode or facts->>'status' is distinct from 'active' then
      raise exception 'Site subscription binding mismatch.' using errcode='22023'; end if;
    execute format('select cancellation_state from public.razorpay_%s_subscription_management where link_id=$1',mode) into cancellation using l.id;
    if coalesce(cancellation,'none')<>'none' then raise exception 'A prior cancellation cannot be undone by pausing.'; end if;
    if facts->>'checked' is null or (facts->>'checked')::timestamptz<now()-interval '30 seconds' or (facts->>'checked')::timestamptz>now()+interval '5 seconds' then raise exception 'Fresh provider evidence required.'; end if;
    starting:=(facts->>'start')::timestamptz; ending:=(facts->>'end')::timestamptz; charging:=(facts->>'charge')::timestamptz;
    if starting is null or ending is null or charging is null or starting>now() or ending<=now() or charging<>ending then
      raise exception 'The current provider cycle must be verified before completion.'; end if;
    -- A genuine, current paid invoice must match the provider cycle. Never infer
    -- paid access from active/paused status or a mandate authorization.
    execute format('select exists(select 1 from public.razorpay_%s_entitlement_periods where link_id=$1 and period_start=$2 and period_end=$3 and refund_review_at is null)',mode)
      into verified using l.id,starting,ending;
    if not verified then raise exception 'A matching verified paid period is required.'; end if;
    insert into public.site_subscription_holds(project_id,organization_id,payment_mode,link_id,subscription_id,phase,
      period_start,period_end,next_charge_at,paid_count,actor)
    values(p.id,p.organization_id,mode,l.id,l.subscription_id,'pausing',starting,ending,charging,(facts->>'paidCount')::integer,actor)
    on conflict(project_id) do update set generation=gen_random_uuid(),operation_id=gen_random_uuid(),dispatched=false,
      phase='pausing',link_id=excluded.link_id,subscription_id=excluded.subscription_id,payment_mode=excluded.payment_mode,
      period_start=excluded.period_start,period_end=excluded.period_end,next_charge_at=excluded.next_charge_at,
      paid_count=excluded.paid_count,actor=excluded.actor,last_error=null,updated_at=now()
    returning * into h;
    insert into public.project_completions(project_id,organization_id,completed_by,renewal_stops_at,subscription_id,payment_mode)
    values(p.id,p.organization_id,actor,ending,l.subscription_id,mode)
    on conflict(project_id) do update set completed_by=excluded.completed_by,completed_at=now(),renewal_stops_at=excluded.renewal_stops_at,
      subscription_id=excluded.subscription_id,payment_mode=excluded.payment_mode,reopened_at=null,reopened_by=null;
    update public.projects set status='completed' where id=p.id;
    return h;
  elsif action='reopen' then
    if h.project_id is null then return null; end if;
    if h.phase='active' and p.status='active' then return h; end if;
    if h.phase in ('resuming','ending','ended','pausing') then return h; end if;
    if h.phase<>'paused' or p.status<>'completed' then raise exception 'Completion state changed. Refresh and retry.'; end if;
    if h.period_end>now() and not private.billing_project_covered(p.id) then
      raise exception 'No eligible current paid access. Review the separate payment restriction.'; end if;
  else raise exception 'Invalid lifecycle action.' using errcode='22023';
  end if;
  if h.phase='ending' then return h; end if;
  update public.site_subscription_holds set phase=case when period_end<=now() then 'ending' else 'resuming' end,
    operation_id=gen_random_uuid(),dispatched=false,last_error=null,actor=case when action='expire' then h.actor else begin_site_subscription_hold.actor end,updated_at=now()
    where project_id=p.id returning * into h;
  return h;
end $$;
revoke all on function public.begin_site_subscription_hold(uuid,uuid,text,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.begin_site_subscription_hold(uuid,uuid,text,jsonb,uuid) to service_role;

-- There is deliberately no expiring lease: an old request must never be able
-- to pause/cancel a subscription after a newer resume. Only definitive provider
-- rejection releases dispatch. Unknown outcomes are reconciled by GET only.
create function public.dispatch_site_subscription_hold(target_project uuid, operation uuid) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  update public.site_subscription_holds set dispatched=true,last_error=null,updated_at=now()
  where project_id=target_project and operation_id=operation and not dispatched
    and phase in ('pausing','resuming','ending');
  return found;
end $$;
revoke all on function public.dispatch_site_subscription_hold(uuid,uuid) from public,anon,authenticated;
grant execute on function public.dispatch_site_subscription_hold(uuid,uuid) to service_role;

create function public.fail_site_subscription_hold(target_project uuid, operation uuid, rejected boolean) returns void
language sql security definer set search_path='' as $$
  update public.site_subscription_holds set dispatched=case when rejected then false else dispatched end,
    last_error=case when rejected then 'Provider rejected the request. Retry is available.' else 'Provider confirmation is pending. Retry checks its status without repeating the request.' end,updated_at=now()
  where project_id=target_project and operation_id=operation and phase in ('pausing','resuming','ending');
$$;
revoke all on function public.fail_site_subscription_hold(uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.fail_site_subscription_hold(uuid,uuid,boolean) to service_role;

create function public.finish_site_subscription_hold(target_project uuid, operation uuid, facts jsonb, checked timestamptz)
returns public.site_subscription_holds language plpgsql security definer set search_path='' as $$
declare h public.site_subscription_holds%rowtype; p public.projects%rowtype;
begin
  select * into p from public.projects where id=target_project for update;
  select * into h from public.site_subscription_holds where project_id=p.id for update;
  if h.project_id is null or h.operation_id is distinct from operation or not h.dispatched then raise exception 'Stale lifecycle operation.'; end if;
  if checked is null or checked<now()-interval '30 seconds' or checked>now()+interval '5 seconds'
    or facts->>'subscription' is distinct from h.subscription_id or h.payment_mode<>private.payment_mode() then raise exception 'Fresh provider confirmation required.'; end if;
  if h.phase in ('paused','active','ended') then return h; end if;
  if p.status<>'completed' then raise exception 'Completion state changed.'; end if;
  if h.phase='ending' then
    if facts->>'status' is null or facts->>'status' not in ('cancelled','completed','expired') or h.period_end>now() then raise exception 'Subscription ending is not confirmed.'; end if;
  else
    if (facts->>'start')::timestamptz is distinct from h.period_start or (facts->>'end')::timestamptz is distinct from h.period_end
      or (facts->>'paidCount')::integer is distinct from h.paid_count then raise exception 'Provider cycle changed. No access was restored.'; end if;
    if h.phase='pausing' and (facts->>'status' is distinct from 'paused' or facts->>'charge' is not null) then raise exception 'Billing pause is not confirmed.'; end if;
    if h.phase='resuming' and (h.period_end<=now() or not private.billing_project_covered(p.id) or facts->>'status' is distinct from 'active' or (facts->>'charge')::timestamptz is distinct from h.next_charge_at) then
      raise exception 'Original billing schedule was not restored.'; end if;
  end if;
  update public.site_subscription_holds set phase=case h.phase when 'pausing' then 'paused' when 'resuming' then 'active' else 'ended' end,
    last_error=null,updated_at=now() where project_id=p.id returning * into h;
  if h.phase='active' then
    update public.project_completions set reopened_at=now(),reopened_by=h.actor where project_id=p.id;
    update public.projects set status='active' where id=p.id;
  end if;
  return h;
end $$;
revoke all on function public.finish_site_subscription_hold(uuid,uuid,jsonb,timestamptz) from public,anon,authenticated;
grant execute on function public.finish_site_subscription_hold(uuid,uuid,jsonb,timestamptz) to service_role;

-- Old completion receipts stay compatible. New paused sites cannot use the old
-- reopening RPC to bypass provider resumption or the expiry-worker mutex.
do $$ declare definition text; begin
  select pg_get_functiondef('public.reopen_completed_site(uuid,uuid)'::regprocedure) into definition;
  if position('if p.status=''completed'' then' in definition)=0 then raise exception 'Review reopen function before applying'; end if;
  execute replace(definition,'if p.status=''completed'' then',
    'if exists(select 1 from public.site_subscription_holds h where h.project_id=p.id and h.phase not in (''active'',''ended'')) then raise exception ''Confirm subscription resumption or ending first.''; end if; if p.status=''completed'' then');
end $$;

create or replace function public.project_renewal_status(target_project_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare h public.site_subscription_holds%rowtype;
begin
  if not private.can_view_billing_project(target_project_id) then raise exception 'Site access is not available.' using errcode='42501'; end if;
  select * into h from public.site_subscription_holds where project_id=target_project_id;
  return private.site_renewal_details(target_project_id) || jsonb_build_object('access',public.project_billing_access_status(target_project_id),
    'billingHold',case when h.phase='active' and exists(select 1 from public.projects where id=target_project_id and status='completed') then null else h.phase end,'billingHoldError',h.last_error,'originalBillingDate',h.next_charge_at);
end $$;

create function public.due_site_subscription_holds() returns setof public.site_subscription_holds
language sql stable security definer set search_path='' as $$
  select h.* from public.site_subscription_holds h join public.projects p on p.id=h.project_id
  where p.status='completed' and h.payment_mode=private.payment_mode() and h.phase in ('paused','ending') and h.period_end<=now()
  order by h.updated_at,h.project_id limit 10;
$$;
revoke all on function public.due_site_subscription_holds() from public,anon,authenticated;
grant execute on function public.due_site_subscription_holds() to service_role;

-- Manual cancellation must serialize against a pending pause/resume/end.
-- The same company lock is held by begin_site_subscription_hold.
do $$ declare mode text; definition text; marker text; begin
  foreach mode in array array['test','live'] loop
    select pg_get_functiondef(format('public.request_razorpay_%s_cancellation(uuid,uuid)',mode)::regprocedure) into definition;
    marker:=format('insert into public.razorpay_%s_subscription_management',mode);
    if position(marker in definition)=0 then raise exception 'Review cancellation function'; end if;
    execute replace(definition,marker,
      'if exists(select 1 from public.site_subscription_holds where link_id=target_link and phase not in (''active'',''ended'')) then raise exception ''Resolve the site completion operation before cancelling separately.''; end if; '||marker);
  end loop;
end $$;

-- Staging scheduler. Pausing has already disabled collection; this worker only
-- closes the paused subscription after expiry. No last-second cancellation.
create extension if not exists pg_cron;
create extension if not exists pg_net;
do $$ begin
  if private.payment_mode()<>'test' then raise exception 'This scheduler is staging-only.'; end if;
  if not exists(select 1 from vault.secrets where name='constat_lifecycle_worker') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'constat_lifecycle_worker');
  end if;
end $$;
create function public.authorize_site_lifecycle_worker(token text) returns boolean
language sql stable security definer set search_path='' as $$
  select private.payment_mode()='test' and token is not null and exists(
    select 1 from vault.decrypted_secrets where name='constat_lifecycle_worker' and decrypted_secret=token);
$$;
revoke all on function public.authorize_site_lifecycle_worker(text) from public,anon,authenticated;
grant execute on function public.authorize_site_lifecycle_worker(text) to service_role;
select cron.schedule('constat-staging-site-lifecycle','* * * * *',$job$
  select net.http_post(
    url:='https://constat-staging-app.vercel.app/api/sites/lifecycle-expiry',
    headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||
      (select decrypted_secret from vault.decrypted_secrets where name='constat_lifecycle_worker')),
    body:='{}'::jsonb,timeout_milliseconds:=55000)
  where private.payment_mode()='test' and exists(select 1 from public.due_site_subscription_holds());
$job$);
