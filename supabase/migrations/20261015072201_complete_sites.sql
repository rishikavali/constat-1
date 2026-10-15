-- Completion preserves ownership, all operational rows and subscription history.
-- Provider evidence is accepted only through the service-only completion RPC.
create table public.project_completions (
  project_id uuid primary key,
  organization_id uuid not null,
  completed_by uuid not null references public.profiles(id),
  completed_at timestamptz not null default now(),
  renewal_stops_at timestamptz,
  subscription_id text,
  payment_mode text not null check (payment_mode in ('test','live')),
  foreign key (organization_id,project_id) references public.projects(organization_id,id) on delete restrict
);
alter table public.project_completions enable row level security;
revoke all on public.project_completions from public,anon,authenticated;
grant select on public.project_completions to authenticated;
grant all on public.project_completions to service_role;
create policy project_completions_read on public.project_completions for select to authenticated
  using (private.can_view_billing_project(project_id));

create function private.project_is_completed(target uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.projects p join public.project_completions c on c.project_id=p.id
    where p.id=target and p.status='completed');
$$;
revoke all on function private.project_is_completed(uuid) from public,anon;
grant execute on function private.project_is_completed(uuid) to authenticated,service_role;

create or replace function private.can_access_project(target_project_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select private.can_view_billing_project(target_project_id)
    and (private.billing_project_covered(target_project_id) or private.project_is_completed(target_project_id));
$$;
-- Configuration/admin workflows stay locked; historical viewing is separate.
-- Row guards also cover security-definer RPCs that bypass RLS.
create or replace function private.is_project_admin(target_project_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.projects p where p.id=target_project_id
    and private.is_organization_admin(p.organization_id)
    and p.status<>'completed' and private.billing_project_covered(p.id));
$$;
create or replace function public.project_billing_access_status(target_project_id uuid)
returns text language plpgsql stable security definer set search_path='' as $$
begin
  if not private.can_view_billing_project(target_project_id) then
    raise exception 'Project access is not available.' using errcode='42501'; end if;
  if private.project_is_completed(target_project_id) then return 'completed'; end if;
  if not (select requires_payment from public.projects where id=target_project_id) then return 'legacy'; end if;
  if private.billing_project_covered(target_project_id) then return 'covered'; end if;
  if private.payment_mode()='test' and exists(select 1 from public.razorpay_test_entitlement_periods e
    join public.razorpay_test_subscription_sites s on s.link_id=e.link_id where s.project_id=target_project_id) then return 'expired'; end if;
  if private.payment_mode()='live' and exists(select 1 from public.razorpay_live_entitlement_periods e
    join public.razorpay_live_subscription_sites s on s.link_id=e.link_id where s.project_id=target_project_id) then return 'expired'; end if;
  return 'uncovered';
end;
$$;

create function private.guard_completed_site_records() returns trigger
language plpgsql security definer set search_path='' as $$
declare target uuid; targets uuid[] := '{}'; site_status public.project_status;
begin
  if tg_op<>'INSERT' then targets:=array_append(targets,old.project_id); end if;
  if tg_op<>'DELETE' then targets:=array_append(targets,new.project_id); end if;
  -- Share locks serialize concurrent entries against completion's project lock.
  for target in select distinct x from unnest(targets) x order by x loop
    select status into site_status from public.projects where id=target for share;
    if site_status='completed' then
      raise exception 'Completed sites are read-only. Historical records are preserved.' using errcode='42501';
    end if;
  end loop;
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function private.guard_completed_site_records() from public,anon,authenticated;
do $$ declare t text; begin
  foreach t in array array['machines','diesel_logs','technical_employees','technical_attendance','labour_attendance',
    'material_transactions','store_items','store_usage','concrete_consumption','account_categories','account_entries',
    'work_activities','work_logs','site_issues','custom_tracking_definitions','custom_tracking_entries',
    'project_tracking_workspaces','default_tracking_entries'] loop
    execute format('create trigger a_completed_site_read_only before insert or update or delete on public.%I for each row execute function private.guard_completed_site_records()',t);
  end loop;
end $$;

create function private.guard_completed_site_status() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_op<>'INSERT' and old.status='completed' then
    raise exception 'Completed sites are read-only.' using errcode='42501';
  end if;
  if tg_op<>'DELETE' and new.status='completed' and not exists
    (select 1 from public.project_completions where project_id=new.id) then
    raise exception 'Use Complete site to confirm subscription cancellation first.' using errcode='42501';
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function private.guard_completed_site_status() from public,anon,authenticated;
create trigger a_completed_site_status before insert or update or delete on public.projects
  for each row execute function private.guard_completed_site_status();

-- Reads keep the existing storage ownership/path checks. Writes also require an
-- active site, so expiry-independent history does not permit new/replaced media.
create function private.media_site_writable(object_name text) returns boolean
language plpgsql stable security definer set search_path='' as $$
begin
  if not private.can_access_media_object(object_name) then return false; end if;
  return exists(select 1 from public.projects where id=(storage.foldername(object_name))[2]::uuid and status<>'completed');
exception when invalid_text_representation then return false;
end;
$$;
revoke all on function private.media_site_writable(text) from public,anon;
grant execute on function private.media_site_writable(text) to authenticated;
create policy completed_site_media_insert on storage.objects as restrictive for insert to authenticated
  with check (bucket_id<>'constat-private-media' or private.media_site_writable(name));
create policy completed_site_media_update on storage.objects as restrictive for update to authenticated
  using (bucket_id<>'constat-private-media' or private.media_site_writable(name))
  with check (bucket_id<>'constat-private-media' or private.media_site_writable(name));
create policy completed_site_media_delete on storage.objects as restrictive for delete to authenticated
  using (bucket_id<>'constat-private-media' or private.media_site_writable(name));

create function public.finish_site_completion(target_project uuid, actor uuid, facts jsonb, checked timestamptz)
returns public.project_completions language plpgsql security definer set search_path='' as $$
declare p public.projects%rowtype; result public.project_completions%rowtype; link record; mode text:=private.payment_mode();
  management text; effective timestamptz;
begin
  select * into p from public.projects where id=target_project;
  perform 1 from public.organizations where id=p.organization_id and status='active' for update;
  if not found or not exists(select 1 from public.organization_memberships where organization_id=p.organization_id
    and profile_id=actor and role='super_admin' and status='approved') then
    raise exception 'Company Super Admin required.' using errcode='42501'; end if;
  select * into p from public.projects where id=target_project for update;
  select * into result from public.project_completions where project_id=p.id;
  if found then return result; end if;
  if checked is null or checked<now()-interval '2 minutes' or checked>now()+interval '5 seconds'
    or facts->>'mode' is distinct from mode then raise exception 'Fresh cancellation confirmation required.' using errcode='22023'; end if;
  execute format('select * from public.razorpay_%s_subscriptions where organization_id=$1 and $2=any(project_ids) and superseded_at is null',mode)
    into link using p.organization_id,p.id;
  if link.id is null then
    if p.requires_payment or facts->>'outcome' is distinct from 'no_subscription' then
      raise exception 'Site subscription must be verified first.' using errcode='22023'; end if;
  else
    if link.subscription_id is null or link.project_ids<>array[p.id] or facts->>'subscription' is distinct from link.subscription_id
      or facts->>'link' is distinct from link.id::text then raise exception 'Site subscription binding mismatch.' using errcode='22023'; end if;
    execute format('select cancellation_state from public.razorpay_%s_subscription_management where link_id=$1',mode) into management using link.id;
    if facts->>'outcome'='accepted' and management='accepted' then
      effective:=(facts->>'effective')::timestamptz;
      if effective is null then raise exception 'Cancellation date required.' using errcode='22023'; end if;
    elsif facts->>'outcome'='ended' and facts->>'status' in ('cancelled','completed','expired') then
      effective:=(facts->>'effective')::timestamptz;
      if effective is null or effective>now() then raise exception 'Ended subscription date required.' using errcode='22023'; end if;
    else raise exception 'Provider cancellation is not confirmed.' using errcode='22023'; end if;
  end if;
  insert into public.project_completions(project_id,organization_id,completed_by,renewal_stops_at,subscription_id,payment_mode)
    values(p.id,p.organization_id,actor,effective,link.subscription_id,mode) returning * into result;
  update public.projects set status='completed' where id=p.id;
  return result;
end;
$$;
revoke all on function public.finish_site_completion(uuid,uuid,jsonb,timestamptz) from public,anon,authenticated;
grant execute on function public.finish_site_completion(uuid,uuid,jsonb,timestamptz) to service_role;

-- Only a definite provider rejection can release a cancellation request for retry.
-- Timeouts, transport failures and ambiguous responses remain locked for review.
create function public.release_rejected_site_cancellation(target_link uuid, target_mode text)
returns void language plpgsql security definer set search_path='' as $$
begin
  if target_mode is distinct from private.payment_mode() then raise exception 'Payment mode mismatch.'; end if;
  execute format('update public.razorpay_%s_subscription_management set cancellation_state=''none'',updated_at=now() where link_id=$1 and cancellation_state=''requested''',target_mode) using target_link;
end;
$$;
revoke all on function public.release_rejected_site_cancellation(uuid,text) from public,anon,authenticated;
grant execute on function public.release_rejected_site_cancellation(uuid,text) to service_role;

-- Preserve the existing attendance implementation and validation, adding only
-- the lifecycle condition to its project authorization check (including [] saves).
do $$ declare definition text; begin
  select pg_get_functiondef('public.save_technical_attendance_day(uuid,date,jsonb)'::regprocedure) into definition;
  if position('and private.can_access_project(project.id);' in definition)=0 then
    raise exception 'Attendance authorization changed; review before migrating.';
  end if;
  execute replace(definition,'and private.can_access_project(project.id);',
    'and project.status <> ''completed'' and private.can_access_project(project.id);');
end $$;
