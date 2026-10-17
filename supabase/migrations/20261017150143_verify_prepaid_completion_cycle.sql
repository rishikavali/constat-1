-- Verify the provider billing cycle separately from access covering the current instant.
-- No payment, period, subscription, or operational record is changed by this migration.

CREATE OR REPLACE FUNCTION private.site_renewal_details(target uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c public.project_completions%rowtype; p public.projects%rowtype; paid_end timestamptz;
  next_start timestamptz; next_end timestamptz; refund_suspended boolean:=false; payment_required boolean; writable boolean;
begin
  select * into p from public.projects where id=target;
  select * into c from public.project_completions where project_id=target;
  -- Preview evaluates the paid rule that will apply after explicit reopening.
  payment_required:=p.requires_payment or c.subscription_id is not null;
  if private.payment_mode() in ('test','live') then
    execute format('select
      max(e.period_end) filter(where e.period_start<=now() and e.period_end>now() and private.paid_period_refund_eligible(private.payment_mode(),e.payment_id)),
      (array_agg(e.period_start order by e.period_start,e.period_end desc) filter(where e.period_start>now() and private.paid_period_refund_eligible(private.payment_mode(),e.payment_id)))[1],
      (array_agg(e.period_end order by e.period_start,e.period_end desc) filter(where e.period_start>now() and private.paid_period_refund_eligible(private.payment_mode(),e.payment_id)))[1],
      coalesce(bool_or(e.period_start<=now() and e.period_end>now() and not private.paid_period_refund_eligible(private.payment_mode(),e.payment_id)),false)
      from public.razorpay_%s_entitlement_periods e
      join public.razorpay_%s_subscription_sites s on s.link_id=e.link_id and s.organization_id=e.organization_id
      where s.project_id=$1 and s.organization_id=$2',private.payment_mode(),private.payment_mode())
      into paid_end,next_start,next_end,refund_suspended using p.id,p.organization_id;
  end if;
  writable:=not payment_required or paid_end is not null;
  return jsonb_build_object('projectId',p.id,'completed',p.status='completed','reopened',c.reopened_at is not null,
    'hasCompletion',c.project_id is not null,'periodEnd',paid_end,'requiresPayment',payment_required,
    'canTrack',p.status<>'completed' and writable,'renewalNeeded',not writable,
    'nextPeriodStart',next_start,'nextPeriodEnd',next_end,'accessReason',case when writable then null
      when refund_suspended then 'refund_review' when next_start is not null then 'scheduled' else 'no_current_period' end);
end;
$function$
;


CREATE OR REPLACE FUNCTION public.begin_site_subscription_hold(target_project uuid, actor uuid, action text, facts jsonb, expected_generation uuid DEFAULT NULL::uuid)
 RETURNS site_subscription_holds
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
      or h.phase not in ('pausing','paused','resuming','ending') or h.period_end>now() then return null; end if;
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
    if starting is null or ending is null or charging is null or starting>=ending or ending<=now() or charging<>ending then
      raise exception 'The provider billing cycle and next charge must be verified before completion.'; end if;
    -- Test Mode simulation (or prepayment) can advance the provider cycle ahead
    -- of today. Require current eligible coverage on this same bound subscription
    -- independently; future-only coverage never authorizes reopening or writes.
    execute format('select exists(select 1 from public.razorpay_%s_entitlement_periods where link_id=$1 and organization_id=$2 and period_start<=now() and period_end>now() and private.paid_period_refund_eligible(private.payment_mode(),payment_id))',mode)
      into verified using l.id,p.organization_id;
    if not verified then raise exception 'Current verified paid access is required before pausing this subscription.'; end if;
    -- The exact provider cycle must ALSO have verified, eligible payment evidence.
    -- Keep its schedule in the hold; neither this snapshot nor provider status grants access.
    execute format('select exists(select 1 from public.razorpay_%s_entitlement_periods where link_id=$1 and organization_id=$4 and period_start=$2 and period_end=$3 and private.paid_period_refund_eligible(private.payment_mode(),payment_id))',mode)
      into verified using l.id,starting,ending,p.organization_id;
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
    if h.phase in ('ending','ended','pausing') or (h.phase='resuming' and (h.dispatched or h.period_end>now())) then return h; end if;
    if h.phase not in ('paused','resuming') or p.status<>'completed' then raise exception 'Completion state changed. Refresh and retry.'; end if;
    if h.period_end>now() and not private.billing_project_covered(p.id) then
      raise exception 'No eligible current paid access. Review the separate payment restriction.'; end if;
  else raise exception 'Invalid lifecycle action.' using errcode='22023';
  end if;
  if h.phase in ('pausing','ending') or (h.phase='resuming' and h.dispatched) then return h; end if;
  update public.site_subscription_holds set phase=case when period_end<=now() then 'ending' else 'resuming' end,
    operation_id=gen_random_uuid(),dispatched=false,last_error=null,actor=case when action='expire' then h.actor else begin_site_subscription_hold.actor end,updated_at=now()
    where project_id=p.id returning * into h;
  return h;
end $function$;

-- Retain server-only lifecycle mutation and existing private-helper privileges.
revoke all on function public.begin_site_subscription_hold(uuid,uuid,text,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.begin_site_subscription_hold(uuid,uuid,text,jsonb,uuid) to service_role;
