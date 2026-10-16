-- Operational deletion retains the site identity solely for billing/audit FKs.
-- No payment, refund, invoice, paid-period or subscription evidence is deleted.
create table public.site_deletions (
 project_id uuid primary key references public.projects(id),
 organization_id uuid not null references public.organizations(id),
 actor_id uuid not null references public.profiles(id),
 site_name text not null,
 subscriptions jsonb not null default '[]',
 started_at timestamptz not null default now(),
 deleted_at timestamptz
);
alter table public.site_deletions enable row level security;
revoke all on public.site_deletions from anon,authenticated;
grant select on public.site_deletions to authenticated;
grant all on public.site_deletions to service_role;
create policy site_deletions_admin_read on public.site_deletions for select to authenticated
 using (private.is_organization_admin(organization_id));

create table private.site_delete_attempts (
 id uuid primary key default gen_random_uuid(), actor_id uuid not null,
 project_id uuid not null, created_at timestamptz not null default now(), verified_at timestamptz
);
create index site_delete_attempts_rate on private.site_delete_attempts(actor_id,created_at);
alter table private.site_delete_attempts enable row level security;
revoke all on private.site_delete_attempts from public,anon,authenticated,service_role;
create table private.site_purge_authorizations (transaction_id bigint not null, project_id uuid not null, primary key(transaction_id,project_id));
alter table private.site_purge_authorizations enable row level security;
revoke all on private.site_purge_authorizations from public,anon,authenticated,service_role;

create function private.site_deletion_started(target uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.site_deletions where project_id=target);
$$;
create function private.site_deleted(target uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.site_deletions where project_id=target and deleted_at is not null);
$$;
create function private.site_purge_authorized(target uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from private.site_purge_authorizations where transaction_id=txid_current() and project_id=target);
$$;
revoke all on function private.site_purge_authorized(uuid) from public,anon,authenticated,service_role;

-- Preserve function OIDs and all existing entitlement/permission rules.
do $migration$
declare definition text; signature text; marker text;
begin
 for signature,marker in values
 ('private.can_view_billing_project(uuid)','where p.id = target_project_id'),
 ('private.billing_project_covered(uuid)','where p.id=target_project_id') loop
  definition:=pg_get_functiondef(signature::regprocedure);
  if position(marker in definition)=0 then raise exception 'Review deletion guard: %',signature; end if;
  execute replace(definition,marker,marker || case when signature like '%can_view%' then ' and not private.site_deleted(p.id)' else ' and not private.site_deletion_started(p.id)' end);
 end loop;
 -- Only this transaction's service-only finalizer can bypass historical record
 -- deletion/stock guards. Ordinary metric deletion retains all existing rules.
 for signature in select unnest(array['private.guard_completed_site_records()','private.protect_custom_tracking_definition()','private.validate_combined_material_stock()']) loop
  definition:=pg_get_functiondef(signature::regprocedure);
  if position(E'begin\n' in definition)=0 then raise exception 'Review purge guard: %',signature; end if;
  execute replace(definition,E'begin\n',E'begin\n  if tg_op=''DELETE'' and private.site_purge_authorized(old.project_id) then return old; end if;\n');
 end loop;
 definition:=pg_get_functiondef('public.due_site_subscription_holds()'::regprocedure);
 execute replace(definition,'where p.status=','where not private.site_deletion_started(p.id) and p.status=');
end $migration$;

create function private.guard_site_deletion() returns trigger language plpgsql security definer set search_path='' as $$
declare target uuid; targets uuid[]:='{}';
begin
 if tg_op<>'INSERT' then targets:=array_append(targets,(to_jsonb(old)->>case when tg_table_name='projects' then 'id' else 'project_id' end)::uuid); end if;
 if tg_op<>'DELETE' then targets:=array_append(targets,(to_jsonb(new)->>case when tg_table_name='projects' then 'id' else 'project_id' end)::uuid); end if;
 for target in select distinct x from unnest(targets) x order by x loop
  perform 1 from public.projects where id=target for share;
  if private.site_deletion_started(target) and not (tg_op='DELETE' and private.site_purge_authorized(target)) then
   raise exception 'Site deletion is in progress or complete. No site changes are allowed.' using errcode='42501';
  end if;
 end loop;
 return case when tg_op='DELETE' then old else new end;
end $$;
do $$ declare t text; begin
 foreach t in array array['projects','machines','diesel_logs','technical_employees','technical_attendance','labour_attendance','material_transactions','store_items','store_usage','work_activities','work_logs','account_categories','account_entries','site_issues','concrete_consumption','custom_tracking_definitions','custom_tracking_entries','project_tracking_workspaces','default_tracking_entries','project_memberships','project_access_requests','project_completions','site_subscription_holds'] loop
  execute format('create trigger a0_site_deletion before insert or update or delete on public.%I for each row execute function private.guard_site_deletion()',t);
 end loop;
end $$;

-- Serialize new checkout bindings with deletion. Payment/event evidence updates
 -- to an existing binding remain allowed, but can never resurrect the site.
create function private.guard_deleted_subscription_binding() returns trigger language plpgsql security definer set search_path='' as $$
declare target uuid;
begin
 if tg_op='INSERT' or new.project_ids is distinct from old.project_ids or new.subscription_id is distinct from old.subscription_id then
  foreach target in array new.project_ids loop
   perform 1 from public.projects where id=target for share;
   if private.site_deletion_started(target) then raise exception 'This site is being deleted.' using errcode='42501'; end if;
  end loop;
 end if;
 return new;
end $$;
create trigger a0_site_deletion before insert or update on public.razorpay_test_subscriptions for each row execute function private.guard_deleted_subscription_binding();
create trigger a0_site_deletion before insert or update on public.razorpay_live_subscriptions for each row execute function private.guard_deleted_subscription_binding();

create function private.guard_deleted_site_cancellation() returns trigger language plpgsql security definer set search_path='' as $$
declare target uuid; ids uuid[];
begin
 if new.cancellation_state='requested' and (tg_op='INSERT' or old.cancellation_state is distinct from new.cancellation_state) then
  execute format('select project_ids from public.razorpay_%s_subscriptions where id=$1',case when tg_table_name='razorpay_test_subscription_management' then 'test' else 'live' end) into ids using new.link_id;
  foreach target in array coalesce(ids,'{}') loop
   perform 1 from public.projects where id=target for share;
   if private.site_deletion_started(target) then raise exception 'Deletion owns this subscription operation. Retry Delete site.' using errcode='42501'; end if;
  end loop;
 end if;
 return new;
end $$;
create trigger a0_site_deletion before insert or update on public.razorpay_test_subscription_management for each row execute function private.guard_deleted_site_cancellation();
create trigger a0_site_deletion before insert or update on public.razorpay_live_subscription_management for each row execute function private.guard_deleted_site_cancellation();

-- Authenticated clients cannot create proofs or call deletion steps. The route
 -- authenticates the session, then verifies its own user's password with Auth.
create function public.reserve_site_delete_attempt(target_project uuid, actor uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
 perform pg_advisory_xact_lock(hashtextextended('site-delete-password:'||actor::text,0));
 if not exists(select 1 from public.projects p join public.organizations o on o.id=p.organization_id and o.status='active'
  join public.organization_memberships m on m.organization_id=p.organization_id and m.profile_id=actor and m.role='super_admin' and m.status='approved'
  where p.id=target_project) then raise exception 'Only the company Super Admin can delete this site.' using errcode='42501'; end if;
 if (select count(*) from private.site_delete_attempts where actor_id=actor and created_at>now()-interval '15 minutes' and verified_at is null)>=5 then
  raise exception 'Too many password attempts. Wait 15 minutes before trying again.' using errcode='P0001'; end if;
 insert into private.site_delete_attempts(actor_id,project_id) values(actor,target_project) returning id into result;
 return result;
end $$;

create function public.site_deletion_step(target_project uuid, actor uuid, proof uuid, action text, subscription_key text default null, provider_status text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare p public.projects%rowtype; d public.site_deletions%rowtype; links jsonb; item jsonb; mode text; row_link record; t text; media jsonb; uncertain_cancel boolean;
begin
 -- Same lock order as subscription reservation: company, then site.
 perform 1 from public.organizations where id=(select organization_id from public.projects where id=target_project) for update;
 select * into p from public.projects where id=target_project for update;
 if not found or not exists(select 1 from public.organization_memberships m join public.organizations o on o.id=m.organization_id and o.status='active'
   where m.organization_id=p.organization_id and m.profile_id=actor and m.role='super_admin' and m.status='approved') then
  raise exception 'Only the company Super Admin can delete this site.' using errcode='42501'; end if;
 if not exists(select 1 from private.site_delete_attempts where id=proof and actor_id=actor and project_id=target_project
   and created_at>now()-interval '10 minutes' and (action='verify' or verified_at is not null)) then
  raise exception 'Fresh password verification is required.' using errcode='42501'; end if;
 if action='verify' then
  update private.site_delete_attempts set verified_at=now() where id=proof and verified_at is null;
  return '{}'::jsonb;
 end if;
 select * into d from public.site_deletions where project_id=target_project for update;
 if action='begin' then
  if d.project_id is null then
   if exists(select 1 from public.site_subscription_holds where project_id=target_project and phase in ('pausing','resuming','ending')) then
    raise exception 'A billing operation is still pending. Resolve its status in Manage subscription before deleting.'; end if;
   links:='[]';
   foreach mode in array array['test','live'] loop
    for row_link in execute format('select * from public.razorpay_%s_subscriptions where $1=any(project_ids) order by created_at',mode) using target_project loop
     if row_link.subscription_id is null then raise exception 'A checkout creation is unresolved. Its provider status must be reconciled before deletion.'; end if;
     if cardinality(row_link.project_ids)<>1 then raise exception 'This legacy subscription covers other sites. Support must separate its billing before deletion.'; end if;
     execute format('select cancellation_state in (''requested'',''review'') from public.razorpay_%s_subscription_management where link_id=$1',mode) into uncertain_cancel using row_link.id;
     links:=links||jsonb_build_array(jsonb_build_object('key',mode||':'||row_link.subscription_id,'mode',mode,'linkId',row_link.id,'subscriptionId',row_link.subscription_id,'planId',row_link.plan_id,'quantity',row_link.quantity,'dispatched',coalesce(uncertain_cancel,false),'confirmed',false));
    end loop;
   end loop;
   insert into public.site_deletions(project_id,organization_id,actor_id,site_name,subscriptions) values(p.id,p.organization_id,actor,p.name,links) returning * into d;
  end if;
 elsif d.project_id is null then raise exception 'Deletion has not been requested.';
 end if;
 if d.deleted_at is not null then return to_jsonb(d); end if;
 if action in ('claim','rejected','confirmed') then
  select value into item from jsonb_array_elements(d.subscriptions) where value->>'key'=subscription_key;
  if item is null then raise exception 'Subscription does not belong to this deletion.'; end if;
  if action='claim' and ((item->>'dispatched')::boolean or (item->>'confirmed')::boolean) then return jsonb_build_object('claimed',false); end if;
  if action='confirmed' and provider_status not in ('cancelled','completed','expired') then raise exception 'Provider has not ended the subscription.'; end if;
  item:=item||case action when 'claim' then '{"dispatched":true}'::jsonb when 'rejected' then '{"dispatched":false}'::jsonb else jsonb_build_object('confirmed',true,'status',provider_status,'checkedAt',now()) end;
  select jsonb_agg(case when value->>'key'=subscription_key then item else value end) into links from jsonb_array_elements(d.subscriptions);
  update public.site_deletions set subscriptions=links where project_id=target_project returning * into d;
  if action='claim' then return jsonb_build_object('claimed',true); end if;
 elsif action in ('media','finish') then
  if exists(select 1 from jsonb_array_elements(d.subscriptions) s where not (s->>'confirmed')::boolean) then raise exception 'Billing has not been confirmed stopped. The site has not been deleted.'; end if;
  select coalesce(jsonb_agg(name),'[]') into media from (select name from storage.objects where bucket_id='constat-private-media' and starts_with(name,p.organization_id::text||'/'||p.id::text||'/') order by name limit 100) q;
  if action='media' then return media; end if;
  if jsonb_array_length(media)>0 then raise exception 'Attachment cleanup is incomplete. Retry deletion.'; end if;
  insert into private.site_purge_authorizations values(txid_current(),target_project);
  -- Child records first; historical audit rows and all billing evidence remain.
  foreach t in array array['custom_tracking_entries','default_tracking_entries','technical_attendance','diesel_logs','store_usage','work_logs','account_entries','site_issues','material_transactions','concrete_consumption','labour_attendance','technical_employees','machines','store_items','work_activities','account_categories','custom_tracking_definitions','project_tracking_workspaces','project_memberships','project_access_requests'] loop
   execute format('delete from public.%I where project_id=$1',t) using target_project;
  end loop;
  delete from private.material_inventory_balances where project_id=target_project;
  delete from private.site_purge_authorizations where transaction_id=txid_current() and project_id=target_project;
  update public.site_deletions set deleted_at=now() where project_id=target_project returning * into d;
 elsif action not in ('begin','read') then raise exception 'Unknown deletion action.';
 end if;
 return to_jsonb(d);
end $$;
revoke all on function public.reserve_site_delete_attempt(uuid,uuid),public.site_deletion_step(uuid,uuid,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.reserve_site_delete_attempt(uuid,uuid),public.site_deletion_step(uuid,uuid,uuid,text,text,text) to service_role;
create function private.audit_site_deletion() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.audit_events(organization_id,project_id,table_name,record_id,action,actor_id,changed_fields,before_data,after_data)
 values(new.organization_id,new.project_id,'site_deletions',new.project_id,lower(tg_op)::public.audit_action,new.actor_id,array['subscriptions','deleted_at'],case when tg_op='UPDATE' then to_jsonb(old) end,to_jsonb(new));
 return new;
end $$;
create trigger site_deletions_audit after insert or update on public.site_deletions for each row execute function private.audit_site_deletion();

create or replace function public.project_renewal_status(target_project_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare h public.site_subscription_holds%rowtype; result jsonb;
begin
 if not private.can_view_billing_project(target_project_id) then raise exception 'Site access is not available.' using errcode='42501'; end if;
 select * into h from public.site_subscription_holds where project_id=target_project_id;
 result:=private.site_renewal_details(target_project_id)||jsonb_build_object('access',public.project_billing_access_status(target_project_id),
  'billingHold',case when h.phase='active' and exists(select 1 from public.projects where id=target_project_id and status='completed') then null else h.phase end,'billingHoldError',h.last_error,'originalBillingDate',h.next_charge_at);
 if private.site_deletion_started(target_project_id) then
  result:=result||jsonb_build_object('deleting',true,'access','history','canTrack',false,'renewalNeeded',false);
 end if;
 return result;
end $$;

-- An upload authorized just before deletion must finish its database transaction
-- before the finalizer lists/removes objects. New uploads see the deletion guard.
create or replace function private.media_site_writable(object_name text) returns boolean
language plpgsql volatile security definer set search_path='' as $$
declare target uuid;
begin
 if not private.can_access_media_object(object_name) then return false; end if;
 target:=(storage.foldername(object_name))[2]::uuid;
 perform 1 from public.projects where id=target for share;
 return exists(select 1 from public.projects where id=target and status<>'completed' and private.billing_project_covered(id));
exception when invalid_text_representation then return false;
end $$;
