-- These audit columns record who performed a change. Their ON DELETE SET NULL
-- actions conflict with private.set_audit_fields(), which correctly protects
-- created_by and updated_by from ordinary UPDATEs. Keep the actor UUID and
-- point the FKs at the private, access-free history ledger instead.
insert into private.auth_actor_history (id)
select id from auth.users
on conflict (id) do nothing;

do $$
declare
  reference record;
  converted integer := 0;
begin
  for reference in
    select constraint_row.conrelid::regclass as relation,
           constraint_row.conname,
           column_row.attname as column_name,
           constraint_row.confdeltype
    from pg_catalog.pg_constraint constraint_row
    join pg_catalog.pg_class table_row
      on table_row.oid = constraint_row.conrelid
    join pg_catalog.pg_namespace schema_row
      on schema_row.oid = table_row.relnamespace
    join pg_catalog.pg_attribute column_row
      on column_row.attrelid = constraint_row.conrelid
     and column_row.attnum = constraint_row.conkey[1]
    where constraint_row.contype = 'f'
      and constraint_row.confrelid = 'auth.users'::regclass
      and pg_catalog.array_length(constraint_row.conkey, 1) = 1
      and schema_row.nspname = 'public'
      and column_row.attname in ('created_by', 'updated_by', 'approved_by', 'granted_by')
    order by constraint_row.conrelid, column_row.attname
  loop
    if reference.confdeltype <> 'n' then
      raise exception 'Unexpected delete action on %.%', reference.relation, reference.column_name;
    end if;

    execute pg_catalog.format(
      'alter table %s drop constraint %I, add constraint %I foreign key (%I) references private.auth_actor_history (id)',
      reference.relation,
      reference.conname,
      reference.conname,
      reference.column_name
    );
    converted := converted + 1;
  end loop;

  if converted <> 50 then
    raise exception 'Expected 50 Auth actor references; found %', converted;
  end if;
end;
$$;

-- The last-admin guard still protects ordinary membership changes. An Auth
-- deletion cascades its membership after the Auth row is gone; that privileged
-- path is already allowed and must not take a company advisory lock. Taking
-- that lock during FK cleanup caused a deadlock between concurrent deletions.
create or replace function private.protect_last_organization_admin()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  target_organization_id uuid;
  was_active_admin boolean := false;
  remains_active_admin boolean := false;
  other_active_admins integer;
begin
  if tg_op = 'DELETE'
    and not exists (select 1 from auth.users where id = old.profile_id)
  then
    return old;
  end if;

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
    if other_active_admins = 0 then
      raise exception 'The last active approved organization Super Admin cannot be removed, deactivated, or demoted.';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
