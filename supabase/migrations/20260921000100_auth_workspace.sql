-- Phase 2: Supabase authentication and workspace onboarding.
--
-- This migration is intentionally additive. Operational records remain in the
-- browser until a later phase; this slice establishes authenticated identity,
-- atomic organization ownership, and the existing project-access model.

-- Phase 1 declared this JSON helper immutable, but jsonb_build_object is
-- classified stable by PostgreSQL. Match the strictest valid volatility so
-- local schema linting and planner assumptions remain correct.
alter function private.sanitize_audit_payload(jsonb) stable;

create function private.ensure_profile_record(
  target_user_id uuid,
  target_email text,
  target_metadata jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  requested_full_name text;
  requested_username text;
  fallback_username text;
begin
  requested_full_name := btrim(coalesce(target_metadata ->> 'full_name', ''));
  if requested_full_name = '' then
    requested_full_name := btrim(split_part(coalesce(target_email, ''), '@', 1));
  end if;
  if requested_full_name = '' then
    requested_full_name := 'ConStat user';
  end if;
  requested_full_name := left(requested_full_name, 100);

  requested_username := lower(btrim(coalesce(target_metadata ->> 'username', '')));
  if requested_username !~ '^[a-z0-9_.-]{3,40}$' then
    requested_username := 'user_' || substr(replace(target_user_id::text, '-', ''), 1, 12);
  end if;

  fallback_username := 'user_' || substr(replace(target_user_id::text, '-', ''), 1, 32);

  begin
    insert into public.profiles (id, full_name, username)
    values (target_user_id, requested_full_name, requested_username)
    on conflict (id) do nothing;
  exception
    when unique_violation then
      insert into public.profiles (id, full_name, username)
      values (target_user_id, requested_full_name, fallback_username)
      on conflict (id) do nothing;
  end;
end;
$$;

revoke all on function private.ensure_profile_record(uuid, text, jsonb)
from public, anon, authenticated;

create function private.handle_auth_user_created()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.ensure_profile_record(new.id, new.email, new.raw_user_meta_data);
  return new;
end;
$$;

revoke all on function private.handle_auth_user_created()
from public, anon, authenticated;

create trigger auth_users_create_profile
after insert on auth.users
for each row execute function private.handle_auth_user_created();

do $$
declare
  existing_user record;
begin
  for existing_user in
    select id, email, raw_user_meta_data
    from auth.users
  loop
    perform private.ensure_profile_record(
      existing_user.id,
      existing_user.email,
      existing_user.raw_user_meta_data
    );
  end loop;
end;
$$;

create function public.ensure_my_profile()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_record record;
begin
  if auth.uid() is null then
    raise exception 'Authentication is required.' using errcode = '42501';
  end if;

  select id, email, raw_user_meta_data
  into current_user_record
  from auth.users
  where id = auth.uid();

  if current_user_record.id is null then
    raise exception 'Authenticated user was not found.' using errcode = '42501';
  end if;

  perform private.ensure_profile_record(
    current_user_record.id,
    current_user_record.email,
    current_user_record.raw_user_meta_data
  );
end;
$$;

revoke all on function public.ensure_my_profile() from public, anon;
grant execute on function public.ensure_my_profile() to authenticated;

drop policy profiles_insert_self on public.profiles;
revoke insert on public.profiles from authenticated;

create function public.create_organization_with_owner(organization_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  normalized_name text := btrim(organization_name);
  actor_user record;
  new_organization_id uuid;
begin
  if actor_id is null then
    raise exception 'Authentication is required.' using errcode = '42501';
  end if;

  if normalized_name = '' or char_length(normalized_name) > 200 then
    raise exception 'Company name must contain between 1 and 200 characters.'
      using errcode = '22023';
  end if;

  -- Serialize onboarding for one account so concurrent requests cannot create
  -- multiple owner companies for the same user.
  perform pg_advisory_xact_lock(hashtextextended(actor_id::text, 0));

  select id, email, raw_user_meta_data
  into actor_user
  from auth.users
  where id = actor_id;

  if actor_user.id is null then
    raise exception 'Authenticated user was not found.' using errcode = '42501';
  end if;

  perform private.ensure_profile_record(
    actor_user.id,
    actor_user.email,
    actor_user.raw_user_meta_data
  );

  if exists (
    select 1
    from public.organization_memberships membership
    where membership.profile_id = actor_id
  ) then
    raise exception 'This account already belongs to a company.' using errcode = '23505';
  end if;

  insert into public.organizations (name, created_by, updated_by)
  values (normalized_name, actor_id, actor_id)
  returning id into new_organization_id;

  insert into public.organization_memberships (
    organization_id,
    profile_id,
    role,
    status,
    approved_at,
    approved_by,
    created_by,
    updated_by
  ) values (
    new_organization_id,
    actor_id,
    'super_admin',
    'approved',
    now(),
    actor_id,
    actor_id,
    actor_id
  );

  return new_organization_id;
end;
$$;

revoke all on function public.create_organization_with_owner(text) from public, anon;
grant execute on function public.create_organization_with_owner(text) to authenticated;
revoke insert on public.organizations from authenticated;

comment on function public.ensure_my_profile() is
  'Idempotently creates the current authenticated user profile from auth metadata.';

comment on function public.create_organization_with_owner(text) is
  'Atomically creates an organization and an approved super-admin membership for a user with no existing organization membership.';
