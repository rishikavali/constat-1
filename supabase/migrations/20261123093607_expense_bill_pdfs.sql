set local lock_timeout = '5s';

update storage.buckets
set allowed_mime_types = array['image/jpeg', 'application/pdf']
where id = 'constat-private-media';

-- Expense bills share the existing record-scoped private media bucket.
create or replace function private.is_record_media_path(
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
    and (pg_catalog.string_to_array(media_path, '/'))[5] ~
      case when record_kind = 'accounts' then '^[A-Za-z0-9_-]+\.(jpg|pdf)$'
        else '^[A-Za-z0-9_-]+\.jpg$' end;
$$;

create or replace function private.can_access_media_object(object_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  folders text[] := storage.foldername(object_name);
  target_organization_id uuid;
  target_project_id uuid;
  target_record_id uuid;
begin
  if cardinality(folders) <> 4 or folders[3] not in ('diesel', 'accounts', 'issues') then
    return false;
  end if;
  begin
    target_organization_id := folders[1]::uuid;
    target_project_id := folders[2]::uuid;
    target_record_id := folders[4]::uuid;
  exception when invalid_text_representation then
    return false;
  end;
  if not private.is_record_media_path(object_name, target_organization_id,
    target_project_id, folders[3], target_record_id) then
    return false;
  end if;
  return exists (
    select 1 from public.projects project
    where project.id = target_project_id
      and project.organization_id = target_organization_id
      and private.can_view_tracking_metric(project.id, folders[3])
  );
end;
$$;

create or replace function private.require_new_expense_bill()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.entry_type = 'expense'
    and (tg_op = 'INSERT' or old.entry_type <> new.entry_type)
    and nullif(btrim(new.photo), '') is null
  then
    raise exception 'Upload a bill before recording an expense.'
      using errcode = '23514';
  end if;
  return new;
end;
$$;
