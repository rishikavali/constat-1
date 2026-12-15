set local lock_timeout = '5s';

-- Keep media outside field_values so older register clients leave it intact.
alter table public.default_tracking_entries
  add column meter_photos jsonb not null default '{}'::jsonb;

create function private.meter_photo_site(object_name text)
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare
  folders text[] := storage.foldername(object_name);
  site uuid;
  organization uuid;
begin
  if cardinality(folders) <> 4 or folders[3] <> 'machinery-usage'
    or object_name !~ '/(openingPhoto|closingPhoto)-[0-9a-f-]{36}\.jpg$' then return null; end if;
  organization := folders[1]::uuid;
  site := folders[2]::uuid;
  perform folders[4]::uuid;
  if exists (select 1 from public.projects p where p.id = site and p.organization_id = organization
    and private.can_view_tracking_metric(p.id, 'daily-machinery-usage')) then return site; end if;
  return null;
exception when invalid_text_representation then return null;
end $$;

create function private.meter_photo_linked(object_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.default_tracking_entries e
    where e.id = split_part(object_name, '/', 4)::uuid and e.metric_id = 'daily-machinery-usage'
    and object_name in (e.meter_photos->>'openingPhoto', e.meter_photos->>'closingPhoto'));
$$;

create function private.meter_photo_writable(object_name text)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare site uuid := private.meter_photo_site(object_name); work_day date;
begin
  if site is null then return false; end if;
  perform 1 from public.projects where id = site for share;
  if private.site_deletion_started(site) or not private.can_enter_tracking_metric(site, 'daily-machinery-usage')
    then return false; end if;
  if private.is_project_admin(site) then return true; end if;
  select e.record_date into work_day from public.default_tracking_entries e
    where e.id = split_part(object_name, '/', 4)::uuid and e.project_id = site and e.metric_id = 'daily-machinery-usage';
  return work_day is null or private.entry_work_date_open(work_day, clock_timestamp());
end $$;

create function private.meter_photo_cleanup_allowed(object_id uuid, object_name text, object_owner text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  return $3 = auth.uid()::text or exists (select 1 from private.media_cleanup_authorizations c
    where c.object_id = $1 and c.object_name = $2 and c.actor_id = auth.uid());
end $$;

create function private.meter_photo_readable(object_id uuid, object_name text, object_owner text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  if private.meter_photo_site($2) is null then return false; end if;
  return private.meter_photo_linked($2) or private.meter_photo_cleanup_allowed($1, $2, $3);
end $$;

create function private.meter_photo_deletable(object_id uuid, object_name text, object_owner text)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
begin
  if not private.meter_photo_writable($2) then return false; end if;
  return not private.meter_photo_linked($2) and private.meter_photo_cleanup_allowed($1, $2, $3);
end $$;

revoke all on function private.meter_photo_site(text), private.meter_photo_linked(text),
  private.meter_photo_cleanup_allowed(uuid,text,text), private.meter_photo_writable(text),
  private.meter_photo_readable(uuid,text,text), private.meter_photo_deletable(uuid,text,text) from public, anon, authenticated;
grant execute on function private.meter_photo_writable(text), private.meter_photo_readable(uuid,text,text),
  private.meter_photo_deletable(uuid,text,text) to authenticated;

create policy machinery_meter_photo_select on storage.objects for select to authenticated
using (bucket_id = 'constat-private-media' and private.meter_photo_readable(id, name, owner_id));
create policy machinery_meter_photo_insert on storage.objects for insert to authenticated
with check (bucket_id = 'constat-private-media' and owner_id = auth.uid()::text and private.meter_photo_writable(name));
create policy machinery_meter_photo_delete on storage.objects for delete to authenticated
using (bucket_id = 'constat-private-media' and private.meter_photo_deletable(id, name, owner_id));

-- The meter-photo policies enforce site, metric and date together. The older
-- bucket-wide restrictions only recognize their original record folders.
alter policy completed_site_media_insert on storage.objects
  with check (bucket_id <> 'constat-private-media' or (storage.foldername(name))[3] = 'machinery-usage' or private.media_site_writable(name));
alter policy completed_site_media_delete on storage.objects
  using (bucket_id <> 'constat-private-media' or (storage.foldername(name))[3] = 'machinery-usage' or private.media_site_writable(name));
alter policy tracking_access_media_insert on storage.objects
  with check (bucket_id <> 'constat-private-media' or (storage.foldername(name))[3] = 'machinery-usage' or private.media_tracking_writable(name));
alter policy tracking_access_media_delete on storage.objects
  using (bucket_id <> 'constat-private-media' or (storage.foldername(name))[3] = 'machinery-usage' or private.media_tracking_writable(name));
alter policy employee_entry_media_insert on storage.objects
  with check (bucket_id <> 'constat-private-media' or (storage.foldername(name))[3] = 'machinery-usage' or private.media_entry_window_open(name));
alter policy employee_entry_media_delete on storage.objects
  using (bucket_id <> 'constat-private-media' or (storage.foldername(name))[3] = 'machinery-usage' or private.media_entry_window_open(name));

create function private.validate_machinery_meter_photos()
returns trigger language plpgsql security definer set search_path = '' as $$
declare slot text; path text; prefix text;
begin
  if jsonb_typeof(new.meter_photos) <> 'object' then
    raise exception 'Meter photos must be assigned to opening or closing.' using errcode = '23514'; end if;
  if new.meter_photos <> '{}'::jsonb and new.metric_id <> 'daily-machinery-usage' then
    raise exception 'Meter photos belong only to Machinery Usage.' using errcode = '23514'; end if;
  if tg_op = 'UPDATE' and new.meter_photos is distinct from old.meter_photos
    and not private.can_enter_tracking_metric(new.project_id, 'daily-machinery-usage') then
    raise exception 'You do not have permission to change these meter photos.' using errcode = '42501'; end if;
  for slot, path in select * from jsonb_each_text(new.meter_photos) loop
    prefix := new.organization_id || '/' || new.project_id || '/machinery-usage/' || new.id || '/' || slot || '-';
    if slot not in ('openingPhoto', 'closingPhoto') or path is null or left(path, length(prefix)) <> prefix
      or substr(path, length(prefix) + 1) !~ '^[0-9a-f-]{36}\.jpg$' then
      raise exception 'The meter photo must belong to this entry and meter field.' using errcode = '23514'; end if;
    if tg_op = 'UPDATE' and path = old.meter_photos->>slot then continue; end if;
    if not exists (select 1 from storage.objects o where o.bucket_id = 'constat-private-media'
      and o.name = path and o.owner_id = auth.uid()::text) then
      raise exception 'A new meter photo must be an existing upload owned by you.' using errcode = '23514'; end if;
  end loop;
  return new;
end $$;

create function private.authorize_machinery_meter_photo_cleanup()
returns trigger language plpgsql security definer set search_path = '' as $$
declare slot text; path text;
begin
  if auth.uid() is null or old.metric_id <> 'daily-machinery-usage' then return null; end if;
  for slot, path in select * from jsonb_each_text(old.meter_photos) loop
    if tg_op = 'UPDATE' and path = new.meter_photos->>slot then continue; end if;
    insert into private.media_cleanup_authorizations (object_id, object_name, actor_id)
      select o.id, o.name, auth.uid() from storage.objects o
      where o.bucket_id = 'constat-private-media' and o.name = path
      on conflict (object_id, actor_id) do nothing;
  end loop;
  return null;
end $$;

revoke all on function private.validate_machinery_meter_photos(),
  private.authorize_machinery_meter_photo_cleanup() from public, anon, authenticated;
create trigger default_tracking_entries_meter_photos_validate
  before insert or update of meter_photos, project_id, organization_id, metric_id, id on public.default_tracking_entries
  for each row execute function private.validate_machinery_meter_photos();
create trigger default_tracking_entries_meter_photos_cleanup
  after update of meter_photos or delete on public.default_tracking_entries
  for each row execute function private.authorize_machinery_meter_photo_cleanup();
