-- Reopening changes construction status, never payment evidence or a mandate.
alter table public.project_completions
  add column reopened_at timestamptz,
  add column reopened_by uuid references public.profiles(id),
  add constraint project_reopening_actor check ((reopened_at is null)=(reopened_by is null));
-- Completion receipts have a project_id primary key, not the id expected by
-- the generic audit trigger. Preserve earlier receipts using that stable key.
create function private.audit_site_lifecycle() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into public.audit_events(organization_id,project_id,table_name,record_id,action,actor_id,
    changed_fields,before_data,after_data)
  values(new.organization_id,new.project_id,tg_table_name,new.project_id,lower(tg_op)::public.audit_action,
    coalesce(auth.uid(),new.reopened_by,new.completed_by),
    array['completed_at','completed_by','renewal_stops_at','subscription_id','reopened_at','reopened_by'],
    case when tg_op='UPDATE' then private.sanitize_audit_payload(to_jsonb(old)) else null end,
    private.sanitize_audit_payload(to_jsonb(new)));
  return new;
end;
$$;
revoke all on function private.audit_site_lifecycle() from public,anon,authenticated,service_role;
create trigger project_completion_history_audit after insert or update on public.project_completions
  for each row execute function private.audit_site_lifecycle();

create function private.site_renewal_requires_payment(target uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.projects p where p.id=target and
    (p.requires_payment or exists(select 1 from public.project_completions c
      where c.project_id=p.id and c.subscription_id is not null and c.reopened_at is not null)));
$$;
revoke all on function private.site_renewal_requires_payment(uuid) from public,anon,authenticated,service_role;

-- The original free-access flag is not changed. A voluntarily reopened site
-- with a subscription uses verified periods; other legacy sites are unchanged.
do $$ declare definition text; begin
  select pg_get_functiondef('private.billing_project_covered(uuid)'::regprocedure) into definition;
  if position('not p.requires_payment' in definition)=0 then raise exception 'Review billing coverage before migrating'; end if;
  execute replace(definition,'not p.requires_payment','not private.site_renewal_requires_payment(p.id)');
end $$;

create or replace function private.can_access_project(target_project_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select private.can_view_billing_project(target_project_id)
    and (private.billing_project_covered(target_project_id)
      or exists(select 1 from public.project_completions where project_id=target_project_id));
$$;

create or replace function public.project_billing_access_status(target_project_id uuid)
returns text language plpgsql stable security definer set search_path='' as $$
begin
  if not private.can_view_billing_project(target_project_id) then
    raise exception 'Project access is not available.' using errcode='42501'; end if;
  if private.project_is_completed(target_project_id) then return 'completed'; end if;
  if not private.site_renewal_requires_payment(target_project_id) then return 'legacy'; end if;
  if private.billing_project_covered(target_project_id) then return 'covered'; end if;
  if exists(select 1 from public.project_completions where project_id=target_project_id) then return 'history'; end if;
  if private.payment_mode()='test' and exists(select 1 from public.razorpay_test_entitlement_periods e
    join public.razorpay_test_subscription_sites s on s.link_id=e.link_id where s.project_id=target_project_id) then return 'expired'; end if;
  if private.payment_mode()='live' and exists(select 1 from public.razorpay_live_entitlement_periods e
    join public.razorpay_live_subscription_sites s on s.link_id=e.link_id where s.project_id=target_project_id) then return 'expired'; end if;
  return 'uncovered';
end;
$$;

-- The expanded read entitlement must never expand writes, including SECURITY
-- DEFINER entry RPCs and storage. Reuse the existing 18 table triggers.
create or replace function private.guard_completed_site_records() returns trigger
language plpgsql security definer set search_path='' as $$
declare target uuid; targets uuid[] := '{}'; site_status public.project_status;
begin
  if tg_op<>'INSERT' then targets:=array_append(targets,old.project_id); end if;
  if tg_op<>'DELETE' then targets:=array_append(targets,new.project_id); end if;
  for target in select distinct x from unnest(targets) x order by x loop
    select status into site_status from public.projects where id=target for share;
    if site_status='completed' or (exists(select 1 from public.project_completions where project_id=target)
      and not private.billing_project_covered(target)) then
      raise exception 'This site is read-only. Renew verified paid access to resume tracking.' using errcode='42501';
    end if;
  end loop;
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$$;
create or replace function private.media_site_writable(object_name text) returns boolean
language plpgsql stable security definer set search_path='' as $$
begin
  if not private.can_access_media_object(object_name) then return false; end if;
  return exists(select 1 from public.projects where id=(storage.foldername(object_name))[2]::uuid
    and status<>'completed' and private.billing_project_covered(id));
exception when invalid_text_representation then return false;
end;
$$;
do $$ declare definition text; begin
  select pg_get_functiondef('public.save_technical_attendance_day(uuid,date,jsonb)'::regprocedure) into definition;
  if position('and project.status <> ''completed'' and private.can_access_project(project.id);' in definition)=0 then
    raise exception 'Review attendance access before migrating'; end if;
  execute replace(definition,'and project.status <> ''completed'' and private.can_access_project(project.id);',
    'and project.status <> ''completed'' and private.can_access_project(project.id) and private.billing_project_covered(project.id);');
end $$;

create or replace function private.guard_completed_site_status() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_op<>'INSERT' and old.status='completed' then
    if tg_op='DELETE' then raise exception 'Completed sites are read-only.' using errcode='42501'; end if;
    if new.status<>'active' or (to_jsonb(new)-'status'-'updated_at') is distinct from (to_jsonb(old)-'status'-'updated_at')
      or not exists(select 1 from public.project_completions where project_id=old.id and reopened_at is not null) then
      raise exception 'Use Renew site to reopen this site.' using errcode='42501'; end if;
  end if;
  if tg_op<>'DELETE' and new.status='completed' and not exists
    (select 1 from public.project_completions where project_id=new.id and reopened_at is null) then
    raise exception 'Use Complete site to confirm subscription cancellation first.' using errcode='42501';
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$$;

create function private.site_renewal_details(target uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare c public.project_completions%rowtype; p public.projects%rowtype; paid_end timestamptz; payment_required boolean; writable boolean;
begin
  select * into p from public.projects where id=target;
  select * into c from public.project_completions where project_id=target;
  -- Preview must evaluate the same paid rule that will apply after reopening.
  payment_required:=p.requires_payment or c.subscription_id is not null;
  if private.payment_mode() in ('test','live') then
    execute format('select max(e.period_end) from public.razorpay_%s_entitlement_periods e
      join public.razorpay_%s_subscription_sites s on s.link_id=e.link_id and s.organization_id=e.organization_id
      where s.project_id=$1 and s.organization_id=$2 and e.period_start<=now() and e.period_end>now() and e.refund_review_at is null',
      private.payment_mode(),private.payment_mode()) into paid_end using p.id,p.organization_id;
  end if;
  writable:=not payment_required or paid_end is not null;
  return jsonb_build_object('projectId',p.id,'completed',p.status='completed','reopened',c.reopened_at is not null,
    'hasCompletion',c.project_id is not null,'periodEnd',paid_end,'requiresPayment',payment_required,
    'canTrack',p.status<>'completed' and writable,'renewalNeeded',not writable);
end;
$$;
revoke all on function private.site_renewal_details(uuid) from public,anon,authenticated,service_role;

create function public.project_renewal_status(target_project_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not private.can_view_billing_project(target_project_id) then raise exception 'Site access is not available.' using errcode='42501'; end if;
  return private.site_renewal_details(target_project_id) || jsonb_build_object('access',public.project_billing_access_status(target_project_id));
end;
$$;
revoke all on function public.project_renewal_status(uuid) from public,anon;
grant execute on function public.project_renewal_status(uuid) to authenticated;

create function public.reopen_completed_site(target_project uuid, actor uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare p public.projects%rowtype; c public.project_completions%rowtype;
begin
  select * into p from public.projects where id=target_project;
  perform 1 from public.organizations where id=p.organization_id and status='active' for update;
  if not found or not exists(select 1 from public.organization_memberships where organization_id=p.organization_id
    and profile_id=actor and role='super_admin' and status='approved') then
    raise exception 'Company Super Admin required.' using errcode='42501'; end if;
  select * into p from public.projects where id=target_project for update;
  select * into c from public.project_completions where project_id=p.id;
  if c.project_id is null then raise exception 'This site has no confirmed completion.' using errcode='22023'; end if;
  if c.payment_mode is distinct from private.payment_mode() then raise exception 'Payment mode mismatch.' using errcode='42501'; end if;
  if p.status='completed' then
    update public.project_completions set reopened_at=now(),reopened_by=actor where project_id=p.id;
    update public.projects set status='active' where id=p.id;
  elsif c.reopened_at is null then
    raise exception 'Site completion needs review.' using errcode='22023';
  end if;
  -- No subscription, charge, payment-method or entitlement writes occur here.
  return private.site_renewal_details(p.id);
end;
$$;
revoke all on function public.reopen_completed_site(uuid,uuid) from public,anon,authenticated;
grant execute on function public.reopen_completed_site(uuid,uuid) to service_role;

-- Re-completion still requires provider confirmation. Retain the old receipt in
-- the audit log and clear reopening only after the new cancellation is verified.
do $$ declare definition text; begin
  select pg_get_functiondef('public.finish_site_completion(uuid,uuid,jsonb,timestamptz)'::regprocedure) into definition;
  if position('if found then return result; end if;' in definition)=0 or position('returning * into result;' in definition)=0 then
    raise exception 'Review completion before migrating'; end if;
  definition:=replace(definition,'if found then return result; end if;',
    'if found and p.status=''completed'' and result.reopened_at is null then return result; end if;');
  definition:=replace(definition,'returning * into result;',
    'on conflict(project_id) do update set completed_by=excluded.completed_by,completed_at=excluded.completed_at,
      renewal_stops_at=excluded.renewal_stops_at,subscription_id=excluded.subscription_id,payment_mode=excluded.payment_mode,
      reopened_at=null,reopened_by=null returning * into result;');
  execute definition;
end $$;

-- Let the existing checkout and idempotent replacement reservation handle a
-- reopened subscription site, while preserving its original free-access flag.
do $$ declare definition text; mode text; fn text; begin
  foreach mode in array array['test','live'] loop
    fn:=format('public.project_%s_entitlement_status(uuid)',mode);
    select pg_get_functiondef(fn::regprocedure) into definition;
    if position('(select requires_payment from public.projects where id=target_project_id)' in definition)=0 then
      raise exception 'Review entitlement status before migrating'; end if;
    execute replace(definition,'(select requires_payment from public.projects where id=target_project_id)',
      'private.site_renewal_requires_payment(target_project_id)');
    fn:=format('public.replace_razorpay_%s_subscription(uuid,uuid,jsonb,timestamptz)',mode);
    select pg_get_functiondef(fn::regprocedure) into definition;
    if position('and status=''active'' and requires_payment' in definition)=0 then raise exception 'Review replacement before migrating'; end if;
    execute replace(definition,'and status=''active'' and requires_payment',
      'and status=''active'' and private.site_renewal_requires_payment(id)');
  end loop;
end $$;
