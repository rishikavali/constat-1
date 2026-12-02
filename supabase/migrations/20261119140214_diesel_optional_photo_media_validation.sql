set local lock_timeout = '5s';

create or replace function private.validate_operational_media_paths()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  meter_path text;
  bill_path text;
  newly_attached_paths text[];
  new_path text;
begin
  if tg_table_name = 'diesel_logs' then
    -- The client still stores an empty meter photo for photo-free entries.
    meter_path := case when btrim(new.meter_photo) <> '' then new.meter_photo end;
    bill_path := case when btrim(new.bill_photo) <> '' then new.bill_photo end;
    if meter_path is not null and not private.is_record_media_path(
      meter_path, new.organization_id, new.project_id, 'diesel', new.id
    ) then
      raise exception 'The meter photo must belong to this diesel record.'
        using errcode = '23514';
    end if;
    if bill_path is not null and not private.is_record_media_path(
      bill_path, new.organization_id, new.project_id, 'diesel', new.id
    ) then
      raise exception 'The bill photo must belong to this diesel record.'
        using errcode = '23514';
    end if;
    if tg_op = 'INSERT' then
      newly_attached_paths := array[meter_path, bill_path];
    else
      newly_attached_paths := array[
        case when new.meter_photo is distinct from old.meter_photo
          then meter_path end,
        case when new.bill_photo is distinct from old.bill_photo
          then bill_path end
      ];
    end if;
  elsif tg_table_name = 'account_entries' then
    if new.photo is not null and not private.is_record_media_path(
      new.photo, new.organization_id, new.project_id, 'accounts', new.id
    ) then
      raise exception 'The receipt photo must belong to this account record.'
        using errcode = '23514';
    end if;
    if tg_op = 'INSERT' then
      newly_attached_paths := array[new.photo];
    else
      newly_attached_paths := array[
        case when new.photo is distinct from old.photo then new.photo end
      ];
    end if;
  elsif tg_table_name = 'site_issues' then
    if new.photo is not null and not private.is_record_media_path(
      new.photo, new.organization_id, new.project_id, 'issues', new.id
    ) then
      raise exception 'The issue photo must belong to this issue record.'
        using errcode = '23514';
    end if;
    if tg_op = 'INSERT' then
      newly_attached_paths := array[new.photo];
    else
      newly_attached_paths := array[
        case when new.photo is distinct from old.photo then new.photo end
      ];
    end if;
  end if;

  -- Path shape alone does not prove attachment authority. Otherwise a project
  -- member could attach and detach another user's upload to gain cleanup
  -- permission. Existing paths remain valid for another authorized editor.
  foreach new_path in array newly_attached_paths loop
    if new_path is not null and not exists (
      select 1 from storage.objects object
      where object.bucket_id = 'constat-private-media'
        and object.name = new_path
        and object.owner_id = auth.uid()::text
    ) then
      raise exception 'A newly attached photo must be an existing upload owned by you.'
        using errcode = '23514';
    end if;
  end loop;
  return new;
end;
$$;
