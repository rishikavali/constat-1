-- Keep immutable actor identities for operational and billing history without
-- retaining an Auth account, profile, or any membership/access assignment.
create table private.auth_actor_history (
  id uuid primary key,
  recorded_at timestamptz not null default now(),
  deleted_at timestamptz
);
revoke all on private.auth_actor_history from public, anon, authenticated, service_role;
insert into private.auth_actor_history (id)
select id from auth.users;

create function private.record_auth_actor()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into private.auth_actor_history (id) values (new.id);
  return new;
end;
$$;
revoke all on function private.record_auth_actor() from public, anon, authenticated, service_role;
create trigger auth_users_record_actor
after insert on auth.users for each row execute function private.record_auth_actor();

-- Supabase Storage keeps uploader ownership in metadata. Detach that metadata
-- before the Auth row is deleted, retaining the actual site attachment and its
-- path. Site-scoped Storage RLS remains responsible for reading the object.
create function private.detach_deleted_auth_actor()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update private.auth_actor_history
  set deleted_at = now()
  where id = old.id;

  update storage.objects
  set owner_id = null, owner = null
  where owner_id = old.id::text or owner = old.id;

  return old;
end;
$$;
revoke all on function private.detach_deleted_auth_actor() from public, anon, authenticated, service_role;
create trigger auth_users_detach_actor
before delete on auth.users for each row execute function private.detach_deleted_auth_actor();

-- Access requests made by an account and all its memberships are account
-- links. They disappear with its profile; company and site rows do not.
alter table public.project_access_requests
  drop constraint project_access_requests_organization_membership_fk,
  add constraint project_access_requests_organization_membership_fk
    foreign key (organization_id, requested_by)
    references public.organization_memberships (organization_id, profile_id)
    on delete cascade;
alter table public.project_access_requests
  drop constraint project_access_requests_requested_by_fkey,
  add constraint project_access_requests_requested_by_fkey
    foreign key (requested_by) references public.profiles (id) on delete cascade;
alter table public.project_memberships
  drop constraint project_memberships_organization_membership_fk,
  add constraint project_memberships_organization_membership_fk
    foreign key (organization_id, profile_id)
    references public.organization_memberships (organization_id, profile_id)
    on delete cascade;
alter table public.project_memberships
  drop constraint project_memberships_profile_id_fkey,
  add constraint project_memberships_profile_id_fkey
    foreign key (profile_id) references public.profiles (id) on delete cascade;
alter table public.organization_memberships
  drop constraint organization_memberships_profile_id_fkey,
  add constraint organization_memberships_profile_id_fkey
    foreign key (profile_id) references public.profiles (id) on delete cascade;

-- Historic actor columns retain their UUID and a real FK to the private actor
-- ledger. The check constraints on invitation acceptance, request resolution,
-- and site reopening remain unchanged and continue to require an actor ID.
alter table public.employee_invitations
  drop constraint employee_invitations_accepted_by_fkey,
  add constraint employee_invitations_accepted_by_fkey
    foreign key (accepted_by) references private.auth_actor_history (id);
alter table public.project_access_requests
  drop constraint project_access_requests_resolved_by_fkey,
  add constraint project_access_requests_resolved_by_fkey
    foreign key (resolved_by) references private.auth_actor_history (id);
alter table public.project_completions
  drop constraint project_completions_completed_by_fkey,
  add constraint project_completions_completed_by_fkey
    foreign key (completed_by) references private.auth_actor_history (id),
  drop constraint project_completions_reopened_by_fkey,
  add constraint project_completions_reopened_by_fkey
    foreign key (reopened_by) references private.auth_actor_history (id);
alter table public.project_tracking_workspaces
  drop constraint project_tracking_workspaces_created_by_fkey,
  add constraint project_tracking_workspaces_created_by_fkey
    foreign key (created_by) references private.auth_actor_history (id),
  drop constraint project_tracking_workspaces_updated_by_fkey,
  add constraint project_tracking_workspaces_updated_by_fkey
    foreign key (updated_by) references private.auth_actor_history (id);
alter table public.razorpay_live_subscriptions
  drop constraint razorpay_live_subscriptions_created_by_fkey,
  add constraint razorpay_live_subscriptions_created_by_fkey
    foreign key (created_by) references private.auth_actor_history (id);
alter table public.razorpay_test_subscriptions
  drop constraint razorpay_test_subscriptions_created_by_fkey,
  add constraint razorpay_test_subscriptions_created_by_fkey
    foreign key (created_by) references private.auth_actor_history (id);
alter table public.razorpay_live_subscription_management
  drop constraint razorpay_live_subscription_management_cancellation_actor_fkey,
  add constraint razorpay_live_subscription_management_cancellation_actor_fkey
    foreign key (cancellation_actor) references private.auth_actor_history (id);
alter table public.razorpay_test_subscription_management
  drop constraint razorpay_test_subscription_management_cancellation_actor_fkey,
  add constraint razorpay_test_subscription_management_cancellation_actor_fkey
    foreign key (cancellation_actor) references private.auth_actor_history (id);
alter table public.site_deletions
  drop constraint site_deletions_actor_id_fkey,
  add constraint site_deletions_actor_id_fkey
    foreign key (actor_id) references private.auth_actor_history (id);
alter table public.site_subscription_holds
  drop constraint site_subscription_holds_actor_fkey,
  add constraint site_subscription_holds_actor_fkey
    foreign key (actor) references private.auth_actor_history (id);
alter table public.subscription_payment_method_updates
  drop constraint subscription_payment_method_updates_actor_fkey,
  add constraint subscription_payment_method_updates_actor_fkey
    foreign key (actor) references private.auth_actor_history (id);

-- Keep the application-level last-admin guard for ordinary membership edits.
-- A membership cascading from an already deleted Auth row is different: the
-- privileged Auth deletion must be allowed to leave an ownerless company.
create or replace function private.protect_last_organization_admin()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  target_organization_id uuid;
  was_active_admin boolean := false;
  remains_active_admin boolean := false;
  other_active_admins integer;
begin
  target_organization_id := case
    when tg_op = 'DELETE' then old.organization_id
    else new.organization_id
  end;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'constat:last-organization-admin:' || target_organization_id::text, 0
    )
  );
  if tg_op in ('UPDATE', 'DELETE') then
    was_active_admin := old.role = 'super_admin' and old.status = 'approved';
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    remains_active_admin := new.role = 'super_admin' and new.status = 'approved';
  end if;
  if was_active_admin and not remains_active_admin then
    select count(*) into other_active_admins
    from public.organization_memberships membership
    where membership.organization_id = target_organization_id
      and membership.id <> old.id
      and membership.role = 'super_admin'
      and membership.status = 'approved';
    if other_active_admins = 0
      and not (
        tg_op = 'DELETE'
        and not exists (select 1 from auth.users where id = old.profile_id)
      )
    then
      raise exception 'The last active approved organization Super Admin cannot be removed, deactivated, or demoted.';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

-- A deleted account must lose its project assignment even when the site is in
-- a deletion workflow. Ordinary writes remain covered by the existing guard.
create or replace function private.guard_site_deletion()
returns trigger language plpgsql security definer set search_path = '' as $$
declare target uuid; targets uuid[] := '{}';
begin
  if tg_op = 'DELETE' and tg_table_name = 'project_memberships'
    and not exists (select 1 from auth.users where id = old.profile_id)
  then return old; end if;
  if tg_op <> 'INSERT' then
    targets := array_append(targets, (to_jsonb(old)->>case when tg_table_name='projects' then 'id' else 'project_id' end)::uuid);
  end if;
  if tg_op <> 'DELETE' then
    targets := array_append(targets, (to_jsonb(new)->>case when tg_table_name='projects' then 'id' else 'project_id' end)::uuid);
  end if;
  for target in select distinct x from unnest(targets) x order by x loop
    perform 1 from public.projects where id = target for share;
    if private.site_deletion_started(target)
      and not (tg_op = 'DELETE' and private.site_purge_authorized(target))
    then
      raise exception 'Site deletion is in progress or complete. No site changes are allowed.' using errcode='42501';
    end if;
  end loop;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
