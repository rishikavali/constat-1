-- Employee onboarding stays within an existing active organization. Codes are
-- bound to a verified Auth email and require a separate Super Admin approval.
create table public.employee_invitations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  invitee_email text not null,
  status text not null default 'pending',
  expires_at timestamptz not null,
  accepted_at timestamptz,
  accepted_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  updated_by uuid references auth.users (id) on delete set null default auth.uid(),
  constraint employee_invitations_email_check check (
    invitee_email = lower(btrim(invitee_email))
    and char_length(invitee_email) between 3 and 320
    and invitee_email ~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
  ),
  constraint employee_invitations_status_check check (
    status in ('pending', 'accepted', 'expired')
  ),
  constraint employee_invitations_acceptance_check check (
    (status = 'accepted' and accepted_at is not null and accepted_by is not null)
    or (status <> 'accepted' and accepted_at is null and accepted_by is null)
  )
);

create unique index employee_invitations_one_pending_key
  on public.employee_invitations (organization_id, invitee_email)
  where status = 'pending';
create index employee_invitations_organization_status_idx
  on public.employee_invitations (organization_id, status, expires_at);

create trigger employee_invitations_set_audit_fields
before insert or update on public.employee_invitations
for each row execute function private.set_audit_fields();

create trigger employee_invitations_capture_audit_event
after insert or update or delete on public.employee_invitations
for each row execute function private.capture_audit_event();

alter table public.employee_invitations enable row level security;
create policy employee_invitations_select_admin
on public.employee_invitations for select to authenticated
using (private.is_organization_admin(organization_id));

revoke all on table public.employee_invitations from anon, authenticated;
grant select on table public.employee_invitations to authenticated;

create function public.create_employee_invitation(
  target_organization_id uuid,
  target_email text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  normalized_email text := pg_catalog.lower(pg_catalog.btrim(target_email));
  existing_id uuid;
  invitation_id uuid;
begin
  if actor_id is null or not private.is_organization_admin(target_organization_id) then
    raise exception 'Only a company Super Admin can invite employees.'
      using errcode = '42501';
  end if;
  if normalized_email is null
    or pg_catalog.char_length(normalized_email) not between 3 and 320
    or normalized_email !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
  then
    raise exception 'Enter a valid employee email.' using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'constat:employee-invite:' || target_organization_id::text || ':' || normalized_email,
      0
    )
  );

  select id into existing_id
  from public.employee_invitations
  where organization_id = target_organization_id
    and invitee_email = normalized_email
    and status = 'pending'
    and expires_at > pg_catalog.now();
  if existing_id is not null then return existing_id; end if;

  update public.employee_invitations
  set status = 'expired'
  where organization_id = target_organization_id
    and invitee_email = normalized_email
    and status = 'pending'
    and expires_at <= pg_catalog.now();

  insert into public.employee_invitations (
    organization_id, invitee_email, expires_at
  ) values (
    target_organization_id, normalized_email, pg_catalog.now() + interval '7 days'
  ) returning id into invitation_id;
  return invitation_id;
end;
$$;

create function public.accept_employee_invitation(invitation_code uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  actor_record record;
  invitation_record public.employee_invitations%rowtype;
  membership_id uuid;
begin
  if actor_id is null then
    raise exception 'Authentication is required.' using errcode = '42501';
  end if;

  -- Match the account lock used by company creation. Claiming an invitation
  -- cannot race a self-service company creation for the same Auth user.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(actor_id::text, 0)
  );
  select id, email, email_confirmed_at, raw_user_meta_data
  into actor_record from auth.users where id = actor_id;
  if actor_record.id is null or actor_record.email_confirmed_at is null then
    raise exception 'Confirm your email before accepting an invitation.'
      using errcode = '42501';
  end if;

  select * into invitation_record
  from public.employee_invitations
  where id = invitation_code
  for update;
  if invitation_record.id is null
    or invitation_record.status <> 'pending'
    or invitation_record.expires_at <= pg_catalog.now()
    or invitation_record.invitee_email is distinct from
      pg_catalog.lower(pg_catalog.btrim(actor_record.email))
    or not exists (
      select 1 from public.organizations organization
      where organization.id = invitation_record.organization_id
        and organization.status = 'active'
    )
  then
    raise exception 'This invitation is invalid or expired.'
      using errcode = '22023';
  end if;

  if exists (
    select 1 from public.organization_memberships membership
    where membership.profile_id = actor_id
  ) then
    raise exception 'This account already has a company membership.'
      using errcode = '23505';
  end if;

  perform private.ensure_profile_record(
    actor_id, actor_record.email, actor_record.raw_user_meta_data
  );
  insert into public.organization_memberships (
    organization_id, profile_id, role, status
  ) values (
    invitation_record.organization_id, actor_id, 'employee', 'pending'
  ) returning id into membership_id;

  update public.employee_invitations
  set status = 'accepted', accepted_at = pg_catalog.now(), accepted_by = actor_id
  where id = invitation_record.id;
  return membership_id;
end;
$$;

create function public.approve_employee_membership(
  target_membership_id uuid,
  target_project_ids uuid[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  membership_record public.organization_memberships%rowtype;
  requested_count integer := pg_catalog.cardinality(target_project_ids);
  valid_count integer;
begin
  if actor_id is null then
    raise exception 'Authentication is required.' using errcode = '42501';
  end if;
  select * into membership_record
  from public.organization_memberships
  where id = target_membership_id
  for update;
  if membership_record.id is null
    or not private.is_organization_admin(membership_record.organization_id)
  then
    raise exception 'Only a company Super Admin can approve employees.'
      using errcode = '42501';
  end if;
  if membership_record.role <> 'employee' or membership_record.status <> 'pending' then
    raise exception 'Only a pending Employee can be approved.'
      using errcode = '22023';
  end if;
  if requested_count is null or requested_count < 1 or requested_count > 50 then
    raise exception 'Choose between 1 and 50 projects.' using errcode = '22023';
  end if;
  select pg_catalog.count(distinct project.id) into valid_count
  from public.projects project
  where project.organization_id = membership_record.organization_id
    and project.status = 'active'
    and project.id = any(target_project_ids);
  if valid_count <> requested_count then
    raise exception 'Each selected project must be active and belong to this company.'
      using errcode = '22023';
  end if;

  update public.organization_memberships
  set status = 'approved', approved_at = pg_catalog.now(), approved_by = actor_id
  where id = target_membership_id;
  insert into public.project_memberships (
    organization_id, project_id, profile_id, status, granted_by
  )
  select membership_record.organization_id, project.id,
    membership_record.profile_id, 'active', actor_id
  from public.projects project
  where project.organization_id = membership_record.organization_id
    and project.id = any(target_project_ids);
end;
$$;

revoke all on function public.create_employee_invitation(uuid, text)
from public, anon, authenticated;
revoke all on function public.accept_employee_invitation(uuid)
from public, anon, authenticated;
revoke all on function public.approve_employee_membership(uuid, uuid[])
from public, anon, authenticated;
grant execute on function public.create_employee_invitation(uuid, text)
to authenticated;
grant execute on function public.accept_employee_invitation(uuid)
to authenticated;
grant execute on function public.approve_employee_membership(uuid, uuid[])
to authenticated;

comment on function public.create_employee_invitation(uuid, text) is
  'Issues or returns a seven-day email-bound invitation for an active company Super Admin.';
comment on function public.accept_employee_invitation(uuid) is
  'Creates a pending Employee membership only for the verified email on this invitation.';
comment on function public.approve_employee_membership(uuid, uuid[]) is
  'Atomically approves one pending Employee and assigns active projects in the same company.';
