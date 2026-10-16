-- Historical viewing is independent of current write entitlement. Read only
-- verified paid-period ledgers; never mutate periods, bindings or subscriptions.
create function private.site_has_paid_history(target uuid) returns boolean
language plpgsql stable security definer set search_path='' as $$
declare result boolean:=false; mode text:=private.payment_mode();
begin
  if mode in ('test','live') then
    execute format('select exists(select 1 from public.projects p
      join public.razorpay_%s_subscription_sites s on s.project_id=p.id and s.organization_id=p.organization_id
      join public.razorpay_%s_entitlement_periods e on e.link_id=s.link_id and e.organization_id=s.organization_id
      where p.id=$1 and e.period_start<=now())',mode,mode) into result using target;
  end if;
  return result;
end;
$$;
revoke all on function private.site_has_paid_history(uuid) from public,anon,authenticated,service_role;

create or replace function private.can_access_project(target_project_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select private.can_view_billing_project(target_project_id)
    and (private.billing_project_covered(target_project_id)
      or private.site_has_paid_history(target_project_id)
      or exists(select 1 from public.project_completions where project_id=target_project_id));
$$;

-- Retain all existing company/site membership checks. Expiry/refund suspension
-- locks writes but must not hide previously recorded data or attachments.
create or replace function public.project_billing_access_status(target_project_id uuid)
returns text language plpgsql stable security definer set search_path='' as $$
begin
  if not private.can_view_billing_project(target_project_id) then
    raise exception 'Project access is not available.' using errcode='42501'; end if;
  if private.project_is_completed(target_project_id) then return 'completed'; end if;
  if not private.site_renewal_requires_payment(target_project_id) then return 'legacy'; end if;
  if private.billing_project_covered(target_project_id) then return 'covered'; end if;
  if private.site_has_paid_history(target_project_id)
    or exists(select 1 from public.project_completions where project_id=target_project_id) then return 'history'; end if;
  return 'uncovered';
end;
$$;

-- All 18 operational/configuration tables already use this trigger. Expanding
-- SELECT must not expand INSERT/UPDATE/DELETE, including SECURITY DEFINER RPCs.
create or replace function private.guard_completed_site_records() returns trigger
language plpgsql security definer set search_path='' as $$
declare target uuid; targets uuid[] := '{}'; site_status public.project_status;
begin
  if tg_op<>'INSERT' then targets:=array_append(targets,old.project_id); end if;
  if tg_op<>'DELETE' then targets:=array_append(targets,new.project_id); end if;
  for target in select distinct x from unnest(targets) x order by x loop
    select status into site_status from public.projects where id=target for share;
    if site_status='completed' or not private.billing_project_covered(target) then
      raise exception 'This site is read-only. Renew verified paid access to resume tracking.' using errcode='42501';
    end if;
  end loop;
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$$;

create or replace function private.site_renewal_details(target uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare c public.project_completions%rowtype; p public.projects%rowtype; paid_end timestamptz;
  next_start timestamptz; refund_suspended boolean:=false; payment_required boolean; writable boolean;
begin
  select * into p from public.projects where id=target;
  select * into c from public.project_completions where project_id=target;
  -- Preview evaluates the paid rule that will apply after explicit reopening.
  payment_required:=p.requires_payment or c.subscription_id is not null;
  if private.payment_mode() in ('test','live') then
    execute format('select
      max(e.period_end) filter(where e.period_start<=now() and e.period_end>now() and e.refund_review_at is null),
      min(e.period_start) filter(where e.period_start>now() and e.refund_review_at is null),
      coalesce(bool_or(e.period_start<=now() and e.period_end>now() and e.refund_review_at is not null),false)
      from public.razorpay_%s_entitlement_periods e
      join public.razorpay_%s_subscription_sites s on s.link_id=e.link_id and s.organization_id=e.organization_id
      where s.project_id=$1 and s.organization_id=$2',private.payment_mode(),private.payment_mode())
      into paid_end,next_start,refund_suspended using p.id,p.organization_id;
  end if;
  writable:=not payment_required or paid_end is not null;
  return jsonb_build_object('projectId',p.id,'completed',p.status='completed','reopened',c.reopened_at is not null,
    'hasCompletion',c.project_id is not null,'periodEnd',paid_end,'requiresPayment',payment_required,
    'canTrack',p.status<>'completed' and writable,'renewalNeeded',not writable,
    'nextPeriodStart',next_start,'accessReason',case when writable then null
      when refund_suspended then 'refund_review' when next_start is not null then 'scheduled' else 'no_current_period' end);
end;
$$;
-- Existing function grants are retained. New private helper has no API grant.
