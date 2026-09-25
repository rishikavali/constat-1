-- Phase 5: migrate the remaining operational modules to Supabase.
-- Browser-local records remain untouched and are not imported by this migration.

-- The privilege-hardening migration makes future tables deny-by-default. These
-- are the exact existing tables now used by authenticated browser workflows.
grant select, insert, update, delete on table
  public.technical_employees,
  public.labour_attendance,
  public.material_transactions,
  public.store_items,
  public.store_usage,
  public.concrete_consumption,
  public.account_categories,
  public.account_entries,
  public.diesel_logs,
  public.site_issues,
  public.custom_tracking_definitions
to authenticated;

-- Whole-day attendance writes must go through the atomic RPC below. Direct
-- Data API inserts and updates would allow a partial attendance sheet.
grant select, delete on table public.technical_attendance to authenticated;

grant select, insert, update on table public.custom_tracking_entries
to authenticated;

-- Phase 1 established a serialized material-balance row, but its negative
-- INSERT candidate was checked before ON CONFLICT could apply consumption to
-- an existing positive balance. Use a nonnegative candidate for the first
-- insert and apply the real delta only on conflict. The unique row remains the
-- concurrency lock for simultaneous receipts and consumption.
create or replace function private.apply_material_inventory_delta(
  target_organization_id uuid,
  target_project_id uuid,
  target_material public.material_kind,
  quantity_delta numeric
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  resulting_quantity numeric;
  inserted_new_balance boolean;
begin
  insert into private.material_inventory_balances (
    organization_id,
    project_id,
    material,
    available_quantity
  ) values (
    target_organization_id,
    target_project_id,
    target_material,
    greatest(quantity_delta, 0::numeric)
  )
  on conflict (organization_id, project_id, material)
  do update set
    available_quantity =
      private.material_inventory_balances.available_quantity + quantity_delta
  returning available_quantity, (xmax = 0)
    into resulting_quantity, inserted_new_balance;

  if (inserted_new_balance and quantity_delta < 0)
    or resulting_quantity < 0
  then
    raise exception 'Material inventory cannot fall below zero.';
  end if;
end;
$$;

-- Save the entire technical-attendance sheet as one transaction. The submitted
-- employee set must exactly match the active employees plus any inactive
-- employees that already have attendance on the selected date.
create function public.save_technical_attendance_day(
  target_project_id uuid,
  target_date date,
  attendance_entries jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_organization_id uuid;
  submitted_count integer;
  expected_count integer;
begin
  if auth.uid() is null then
    raise exception 'Authentication is required.' using errcode = '42501';
  end if;
  if target_date is null then
    raise exception 'Attendance date is required.' using errcode = '23514';
  end if;
  if jsonb_typeof(attendance_entries) <> 'array' then
    raise exception 'Attendance entries must be an array.' using errcode = '23514';
  end if;

  -- Serialize whole-day replacements so concurrent saves cannot interleave
  -- different attendance sheets for the same project and date.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(target_project_id::text || ':' || target_date::text, 0)
  );

  select project.organization_id
    into target_organization_id
  from public.projects project
  where project.id = target_project_id
    and private.can_access_project(project.id);

  if target_organization_id is null then
    raise exception 'Project not found or access denied.' using errcode = '42501';
  end if;

  select count(*), count(distinct parsed.employee_id)
    into submitted_count, expected_count
  from jsonb_to_recordset(attendance_entries)
    as parsed(employee_id uuid, status text, notes text);

  if submitted_count <> expected_count then
    raise exception 'Attendance contains duplicate employees.' using errcode = '23514';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(attendance_entries)
      as parsed(employee_id uuid, status text, notes text)
    where parsed.employee_id is null
      or parsed.status not in ('present', 'absent')
      or char_length(coalesce(parsed.notes, '')) > 2000
  ) then
    raise exception 'Attendance contains an invalid employee, status, or note.'
      using errcode = '23514';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(attendance_entries)
      as parsed(employee_id uuid, status text, notes text)
    left join public.technical_employees employee
      on employee.id = parsed.employee_id
      and employee.organization_id = target_organization_id
      and employee.project_id = target_project_id
    where employee.id is null
      or (
        employee.status <> 'active'
        and not exists (
          select 1
          from public.technical_attendance attendance
          where attendance.organization_id = target_organization_id
            and attendance.project_id = target_project_id
            and attendance.employee_id = employee.id
            and attendance.record_date = target_date
        )
      )
  ) then
    raise exception 'Attendance includes an employee outside the intended day sheet.'
      using errcode = '23514';
  end if;

  select count(*) into expected_count
  from public.technical_employees employee
  where employee.organization_id = target_organization_id
    and employee.project_id = target_project_id
    and (
      employee.status = 'active'
      or exists (
        select 1
        from public.technical_attendance attendance
        where attendance.organization_id = target_organization_id
          and attendance.project_id = target_project_id
          and attendance.employee_id = employee.id
          and attendance.record_date = target_date
      )
    );

  if submitted_count <> expected_count then
    raise exception 'Attendance must include every employee shown for this date.'
      using errcode = '23514';
  end if;

  insert into public.technical_attendance (
    organization_id,
    project_id,
    employee_id,
    record_date,
    status,
    notes,
    created_by,
    updated_by
  )
  select
    target_organization_id,
    target_project_id,
    parsed.employee_id,
    target_date,
    parsed.status::public.attendance_status,
    nullif(btrim(coalesce(parsed.notes, '')), ''),
    auth.uid(),
    auth.uid()
  from jsonb_to_recordset(attendance_entries)
    as parsed(employee_id uuid, status text, notes text)
  on conflict (project_id, employee_id, record_date)
  do update set
    status = excluded.status,
    notes = excluded.notes,
    updated_by = auth.uid();
end;
$$;

revoke execute on function public.save_technical_attendance_day(uuid, date, jsonb)
from public, anon, authenticated;
grant execute on function public.save_technical_attendance_day(uuid, date, jsonb)
to authenticated;

-- Account defaults are kept separate from Daily Work defaults. Retries are
-- idempotent through the existing project/lower(name) unique index.
create function public.initialize_default_account_categories(
  target_project_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_organization_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication is required.' using errcode = '42501';
  end if;
  if not private.is_project_admin(target_project_id) then
    raise exception 'Only a Super Admin can initialize account categories.'
      using errcode = '42501';
  end if;

  select project.organization_id
    into target_organization_id
  from public.projects project
  where project.id = target_project_id;

  if target_organization_id is null then
    raise exception 'Project not found.' using errcode = 'P0002';
  end if;

  insert into public.account_categories (
    organization_id,
    project_id,
    name,
    status,
    created_by,
    updated_by
  )
  select
    target_organization_id,
    target_project_id,
    category.name,
    'active'::public.active_status,
    auth.uid(),
    auth.uid()
  from unnest(array[
    'Diesel',
    'Material Purchase',
    'Labour',
    'Machinery',
    'Maintenance',
    'Transport',
    'Site Expense',
    'Advance',
    'Other'
  ]) as category(name)
  on conflict (project_id, lower(name)) do nothing;
end;
$$;

revoke execute on function public.initialize_default_account_categories(uuid)
from public, anon, authenticated;
grant execute on function public.initialize_default_account_categories(uuid)
to authenticated;

-- Cloud record rows may reference only the private object path belonging to
-- that same organization, project, record type and record id. This prevents a
-- manipulated payload from attaching another project's object to a record.
create function private.is_record_media_path(
  media_path text,
  target_organization_id uuid,
  target_project_id uuid,
  record_kind text,
  target_record_id uuid
)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select
    media_path is not null
    and pg_catalog.array_length(pg_catalog.string_to_array(media_path, '/'), 1) = 5
    and (pg_catalog.string_to_array(media_path, '/'))[1] = target_organization_id::text
    and (pg_catalog.string_to_array(media_path, '/'))[2] = target_project_id::text
    and (pg_catalog.string_to_array(media_path, '/'))[3] = record_kind
    and (pg_catalog.string_to_array(media_path, '/'))[4] = target_record_id::text
    and (pg_catalog.string_to_array(media_path, '/'))[5]
      ~ '^[A-Za-z0-9_-]+\.jpg$'
$$;

revoke execute on function private.is_record_media_path(text, uuid, uuid, text, uuid)
from public, anon, authenticated;

create function private.validate_operational_media_paths()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_table_name = 'diesel_logs' then
    if not private.is_record_media_path(
      new.meter_photo, new.organization_id, new.project_id, 'diesel', new.id
    ) then
      raise exception 'The meter photo must belong to this diesel record.'
        using errcode = '23514';
    end if;
    if new.bill_photo is not null and not private.is_record_media_path(
      new.bill_photo, new.organization_id, new.project_id, 'diesel', new.id
    ) then
      raise exception 'The bill photo must belong to this diesel record.'
        using errcode = '23514';
    end if;
  elsif tg_table_name = 'account_entries' then
    if new.photo is not null and not private.is_record_media_path(
      new.photo, new.organization_id, new.project_id, 'accounts', new.id
    ) then
      raise exception 'The receipt photo must belong to this account record.'
        using errcode = '23514';
    end if;
  elsif tg_table_name = 'site_issues' then
    if new.photo is not null and not private.is_record_media_path(
      new.photo, new.organization_id, new.project_id, 'issues', new.id
    ) then
      raise exception 'The issue photo must belong to this issue record.'
        using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

revoke execute on function private.validate_operational_media_paths()
from public, anon, authenticated;

create trigger diesel_logs_validate_media_paths
before insert or update of meter_photo, bill_photo on public.diesel_logs
for each row execute function private.validate_operational_media_paths();

create trigger account_entries_validate_media_paths
before insert or update of photo on public.account_entries
for each row execute function private.validate_operational_media_paths();

create trigger site_issues_validate_media_paths
before insert or update of photo on public.site_issues
for each row execute function private.validate_operational_media_paths();

-- Browser photos are stored in one private bucket. Paths have the form:
-- organization/project/record-kind/record-id/random-file.jpg
insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
) values (
  'constat-private-media',
  'constat-private-media',
  false,
  1048576,
  array['image/jpeg']
);

create function private.can_access_media_object(object_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  folders text[];
  target_organization_id uuid;
  target_project_id uuid;
begin
  folders := storage.foldername(object_name);
  if cardinality(folders) <> 4
    or folders[3] not in ('diesel', 'accounts', 'issues')
    or object_name !~ '\.jpg$'
  then
    return false;
  end if;

  begin
    target_organization_id := folders[1]::uuid;
    target_project_id := folders[2]::uuid;
    perform folders[4]::uuid;
  exception when invalid_text_representation then
    return false;
  end;

  return exists (
    select 1
    from public.projects project
    where project.id = target_project_id
      and project.organization_id = target_organization_id
      and private.can_access_project(project.id)
  );
end;
$$;

revoke execute on function private.can_access_media_object(text)
from public, anon, authenticated;
grant execute on function private.can_access_media_object(text)
to authenticated;

create policy constat_private_media_select
on storage.objects for select
to authenticated
using (
  bucket_id = 'constat-private-media'
  and private.can_access_media_object(name)
);

create policy constat_private_media_insert
on storage.objects for insert
to authenticated
with check (
  bucket_id = 'constat-private-media'
  and owner_id = auth.uid()::text
  and private.can_access_media_object(name)
);

create policy constat_private_media_delete
on storage.objects for delete
to authenticated
using (
  bucket_id = 'constat-private-media'
  and private.can_access_media_object(name)
);

-- Default privileges remain deny-by-default. No new application table or
-- sequence was introduced by this migration.
