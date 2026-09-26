-- Provider-independent company billing foundation. No checkout, payment
-- mutation, or automatic activation is introduced here. Existing companies
-- remain in legacy-access mode until a trusted, explicit paid-site cutover.

create table public.company_billing_accounts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null unique references public.organizations(id) on delete restrict,
  status text not null default 'draft'
    check (status in ('draft', 'active', 'past_due', 'cancelled')),
  renewal_at timestamptz,
  paid_through timestamptz,
  cancel_at_period_end boolean not null default false,
  authorized_site_count integer not null default 0 check (authorized_site_count >= 0),
  enforcement_started_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  updated_by uuid references auth.users(id) on delete set null default auth.uid(),
  constraint company_billing_period_check check (
    renewal_at is null or paid_through is not null
  ),
  constraint company_billing_enforcement_check check (
    enforcement_started_at is null or
    (authorized_site_count > 0 and renewal_at is not null and paid_through is not null)
  )
);

create table public.company_billing_site_selections (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null unique,
  organization_id uuid not null,
  status text not null default 'requested'
    check (status in ('requested', 'paid', 'inactive')),
  ever_paid boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  updated_by uuid references auth.users(id) on delete set null default auth.uid(),
  constraint company_billing_site_project_fk
    foreign key (organization_id, project_id)
    references public.projects(organization_id, id) on delete restrict
);
create index company_billing_site_selections_org_status_idx
  on public.company_billing_site_selections(organization_id, status);

create function private.lock_billing_organization()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    perform 1 from public.organizations where id = old.organization_id for update;
    return old;
  end if;
  perform 1 from public.organizations where id = new.organization_id for update;
  return new;
end;
$$;
revoke all on function private.lock_billing_organization()
from public, anon, authenticated;
create trigger company_billing_account_lock
before insert or update or delete on public.company_billing_accounts
for each row execute function private.lock_billing_organization();
create trigger company_billing_site_lock
before insert or update or delete on public.company_billing_site_selections
for each row execute function private.lock_billing_organization();

-- The account and its site choices are serialized on their organization row.
-- A deferred check permits a trusted writer to change count and paid rows in
-- either order within one transaction, but rejects a mismatched COMMIT.
create function private.check_company_billing_allocation(target_organization_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  account_row public.company_billing_accounts%rowtype;
  paid_count integer;
begin
  select * into account_row from public.company_billing_accounts
  where organization_id = target_organization_id;
  if account_row.enforcement_started_at is null then return; end if;
  select count(*) into paid_count from public.company_billing_site_selections
  where organization_id = target_organization_id and status = 'paid';
  if paid_count <> account_row.authorized_site_count then
    raise exception 'Paid site count does not match authorized site slots.'
      using errcode = '23514';
  end if;
end;
$$;
revoke all on function private.check_company_billing_allocation(uuid)
from public, anon, authenticated;

create function private.check_company_billing_allocation_trigger()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    perform private.check_company_billing_allocation(old.organization_id);
  else
    perform private.check_company_billing_allocation(new.organization_id);
  end if;
  return null;
end;
$$;
revoke all on function private.check_company_billing_allocation_trigger()
from public, anon, authenticated;
create constraint trigger company_billing_account_allocation
after insert or update on public.company_billing_accounts
deferrable initially deferred for each row
execute function private.check_company_billing_allocation_trigger();
create constraint trigger company_billing_site_allocation
after insert or update or delete on public.company_billing_site_selections
deferrable initially deferred for each row
execute function private.check_company_billing_allocation_trigger();

create function private.protect_company_billing_account()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.organization_id is distinct from old.organization_id then
    raise exception 'Billing company cannot be reassigned.';
  end if;
  if old.enforcement_started_at is not null and
     new.enforcement_started_at is distinct from old.enforcement_started_at then
    raise exception 'Paid-site enforcement cannot be turned off or restarted.';
  end if;
  if old.enforcement_started_at is null and new.enforcement_started_at is not null
     and (new.status <> 'active' or new.paid_through <= now()
          or new.renewal_at <= now()) then
    raise exception 'Cutover requires an active paid period and future renewal.';
  end if;
  return new;
end;
$$;
revoke all on function private.protect_company_billing_account()
from public, anon, authenticated;
create trigger company_billing_account_protect_scope
before update on public.company_billing_accounts for each row
execute function private.protect_company_billing_account();

create function private.prevent_paid_billing_deletion()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_table_name = 'company_billing_accounts' then
    raise exception 'Paid billing history cannot be deleted.';
  end if;
  if old.ever_paid then
    raise exception 'Paid billing history cannot be deleted.';
  end if;
  return old;
end;
$$;
revoke all on function private.prevent_paid_billing_deletion()
from public, anon, authenticated;
create trigger company_billing_account_prevent_delete
before delete on public.company_billing_accounts for each row
execute function private.prevent_paid_billing_deletion();
create trigger company_billing_site_prevent_paid_delete
before delete on public.company_billing_site_selections for each row
execute function private.prevent_paid_billing_deletion();

create function private.mark_paid_billing_history()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old.ever_paid and not new.ever_paid then
    raise exception 'Paid site history cannot be cleared.';
  end if;
  if new.status = 'paid' then new.ever_paid := true; end if;
  return new;
end;
$$;
revoke all on function private.mark_paid_billing_history()
from public, anon, authenticated;
create trigger company_billing_site_mark_history
before insert or update on public.company_billing_site_selections
for each row execute function private.mark_paid_billing_history();

-- Metadata remains selectable by existing members so owners can explicitly
-- choose their legacy projects. Operational rows are gated separately.
create function private.can_view_billing_project(target_project_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.projects p
    join public.organizations o on o.id = p.organization_id and o.status = 'active'
    join public.organization_memberships m on m.organization_id = p.organization_id
      and m.profile_id = auth.uid() and m.status = 'approved'
    left join public.project_memberships pm on pm.project_id = p.id
      and pm.profile_id = auth.uid() and pm.status = 'active'
    where p.id = target_project_id
      and (m.role = 'super_admin' or pm.id is not null)
  );
$$;
revoke all on function private.can_view_billing_project(uuid)
from public, anon, authenticated;
grant execute on function private.can_view_billing_project(uuid) to authenticated;

create function private.billing_project_covered(target_project_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.projects p
    left join public.company_billing_accounts a on a.organization_id = p.organization_id
    where p.id = target_project_id
      and (
        a.enforcement_started_at is null
        or (
          a.status in ('active', 'cancelled')
          and a.paid_through > now()
          and exists (
            select 1 from public.company_billing_site_selections s
            where s.project_id = p.id and s.organization_id = p.organization_id
              and s.status = 'paid'
          )
        )
      )
  );
$$;
revoke all on function private.billing_project_covered(uuid)
from public, anon, authenticated;

create or replace function private.can_access_project(target_project_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.can_view_billing_project(target_project_id)
    and private.billing_project_covered(target_project_id);
$$;

create or replace function private.is_project_admin(target_project_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.projects p
    where p.id = target_project_id
      and private.is_organization_admin(p.organization_id)
      and private.billing_project_covered(p.id)
  );
$$;

drop policy projects_select on public.projects;
create policy projects_select on public.projects for select to authenticated
using (private.can_view_billing_project(id));

-- Operational before/after snapshots must not bypass the paid-site boundary.
drop policy audit_events_select_admin on public.audit_events;
create policy audit_events_select_admin on public.audit_events for select
to authenticated using (
  private.is_organization_admin(organization_id)
  and (project_id is null or private.can_access_project(project_id)
    or table_name = 'company_billing_site_selections')
);

-- Safe, non-mutating state for the selected project. This RPC does not expose
-- another company's project existence or grant an entitlement.
create function public.project_billing_access_status(target_project_id uuid)
returns text language plpgsql stable security definer set search_path = '' as $$
declare account_row public.company_billing_accounts%rowtype;
begin
  if not private.can_view_billing_project(target_project_id) then
    raise exception 'Project access is not available.' using errcode = '42501';
  end if;
  select a.* into account_row from public.company_billing_accounts a
  join public.projects p on p.organization_id = a.organization_id
  where p.id = target_project_id;
  if account_row.enforcement_started_at is null then return 'legacy'; end if;
  if account_row.status not in ('active', 'cancelled')
     or account_row.paid_through <= now() then return 'expired'; end if;
  if private.billing_project_covered(target_project_id) then return 'covered'; end if;
  return 'uncovered';
end;
$$;
revoke all on function public.project_billing_access_status(uuid)
from public, anon, authenticated;
grant execute on function public.project_billing_access_status(uuid) to authenticated;

alter table public.company_billing_accounts enable row level security;
alter table public.company_billing_site_selections enable row level security;

create policy company_billing_accounts_select_admin
on public.company_billing_accounts for select to authenticated
using (private.is_organization_admin(organization_id));
create policy company_billing_site_selections_select_admin
on public.company_billing_site_selections for select to authenticated
using (private.is_organization_admin(organization_id));

-- Ordinary clients receive no table write grant. Only this scoped RPC can
-- add/remove an uncharged request. Neither it nor a browser can mark a site
-- paid, set a renewal date, or change an existing paid allocation.
grant select on public.company_billing_accounts,
  public.company_billing_site_selections to authenticated;
grant select, insert, update, delete on public.company_billing_accounts,
  public.company_billing_site_selections to service_role;
revoke all on public.company_billing_accounts,
  public.company_billing_site_selections from anon;

create function public.set_company_billing_site_request(
  target_project_id uuid,
  requested boolean
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  target_project public.projects%rowtype;
  current_status text;
begin
  if auth.uid() is null or requested is null then
    raise exception 'Authentication and a selection are required.'
      using errcode = '42501';
  end if;

  select * into target_project from public.projects
  where id = target_project_id;
  if target_project.id is null
     or not private.is_organization_admin(target_project.organization_id) then
    raise exception 'Only this company Super Admin can choose its sites.'
      using errcode = '42501';
  end if;

  -- Serialize choices for this company so concurrent toggles cannot observe
  -- or overwrite an inconsistent draft. This never grants paid access.
  perform 1 from public.organizations
    where id = target_project.organization_id for update;

  select status into current_status
  from public.company_billing_site_selections
  where project_id = target_project_id for update;
  if requested then
    if current_status is null then
      insert into public.company_billing_site_selections
        (project_id, organization_id, status)
      values (target_project_id, target_project.organization_id, 'requested');
    elsif current_status = 'inactive' then
      update public.company_billing_site_selections set status = 'requested'
      where project_id = target_project_id;
    end if;
  elsif current_status = 'requested' then
    delete from public.company_billing_site_selections
    where project_id = target_project_id;
  elsif current_status = 'paid' then
    raise exception 'A paid site cannot be removed through draft selection.'
      using errcode = '22023';
  end if;
end;
$$;
revoke all on function public.set_company_billing_site_request(uuid, boolean)
from public, anon, authenticated;
grant execute on function public.set_company_billing_site_request(uuid, boolean)
to authenticated;

create function private.protect_company_billing_scope()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.organization_id is distinct from old.organization_id
     or new.project_id is distinct from old.project_id then
    raise exception 'Billing site scope cannot be reassigned.';
  end if;
  return new;
end;
$$;
revoke all on function private.protect_company_billing_scope()
from public, anon, authenticated;
create trigger company_billing_site_protect_scope
before update on public.company_billing_site_selections
for each row execute function private.protect_company_billing_scope();

do $$
declare t text;
begin
  foreach t in array array['company_billing_accounts', 'company_billing_site_selections'] loop
    execute format('create trigger %I before insert or update on public.%I for each row execute function private.set_audit_fields()',
      t || '_audit_fields', t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function private.capture_audit_event()',
      t || '_audit_event', t);
  end loop;
end;
$$;
