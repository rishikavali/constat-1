-- Work Diary photos use their own private bucket and site/metric policies.
-- Existing record and media policies are unchanged.
set local lock_timeout = '5s';

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('constat-work-diary-photos','constat-work-diary-photos',false,1048576,array['image/jpeg']);

alter table public.default_tracking_entries
  add column diary_photos jsonb not null default '[]'::jsonb;

create function private.diary_photo_scope(object_name text)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare folders text[] := storage.foldername(object_name); site uuid; organization uuid;
begin
  if cardinality(folders) <> 4 or folders[3] <> 'diary'
    or object_name !~ '/photo-[0-9a-f-]{36}\.jpg$' then return false; end if;
  organization := folders[1]::uuid; site := folders[2]::uuid;
  perform folders[4]::uuid;
  return exists(select 1 from public.projects p where p.id=site
    and p.organization_id=organization
    and private.can_view_tracking_metric(site,'daily-work-notes'));
exception when invalid_text_representation then return false;
end $$;
revoke all on function private.diary_photo_scope(text) from public,anon;
grant execute on function private.diary_photo_scope(text) to authenticated;

create function private.diary_photo_writable(object_name text)
returns boolean language plpgsql volatile security definer set search_path='' as $$
declare folders text[] := storage.foldername(object_name); site uuid; record uuid; work_day date;
begin
  if not private.diary_photo_scope(object_name) then return false; end if;
  site := folders[2]::uuid; record := folders[4]::uuid;
  if not private.can_enter_tracking_metric(site,'daily-work-notes') then return false; end if;
  if private.is_project_admin(site) then return true; end if;
  select e.record_date into work_day from public.default_tracking_entries e
    where e.id=record and e.project_id=site and e.metric_id='daily-work-notes';
  return work_day is null or private.entry_work_date_open(work_day,clock_timestamp());
exception when invalid_text_representation then return false;
end $$;
revoke all on function private.diary_photo_writable(text) from public,anon;
grant execute on function private.diary_photo_writable(text) to authenticated;

create function private.diary_photo_deletable(object_id uuid,object_name text,object_owner text)
returns boolean language plpgsql volatile security definer set search_path='' as $$
begin
  if not private.diary_photo_writable(object_name) then return false; end if;
  if exists(select 1 from public.default_tracking_entries e,
    lateral jsonb_array_elements(e.diary_photos) p
    where e.metric_id='daily-work-notes' and p->>'path'=object_name) then return false; end if;
  return object_owner=auth.uid()::text or exists(
    select 1 from private.media_cleanup_authorizations c
    where c.object_id=object_id and c.object_name=object_name and c.actor_id=auth.uid());
end $$;
revoke all on function private.diary_photo_deletable(uuid,text,text) from public,anon;
grant execute on function private.diary_photo_deletable(uuid,text,text) to authenticated;

create policy work_diary_photos_select on storage.objects for select to authenticated
using (bucket_id='constat-work-diary-photos' and private.diary_photo_scope(name));
create policy work_diary_photos_insert on storage.objects for insert to authenticated
with check (bucket_id='constat-work-diary-photos' and owner_id=auth.uid()::text
  and private.diary_photo_writable(name));
create policy work_diary_photos_delete on storage.objects for delete to authenticated
using (bucket_id='constat-work-diary-photos'
  and private.diary_photo_deletable(id,name,owner_id));

create function private.validate_work_diary_photos() returns trigger
language plpgsql security definer set search_path='' as $$
declare photo jsonb; path text; old_paths text[] := '{}'; seen text[] := '{}';
begin
  if jsonb_typeof(new.diary_photos) <> 'array'
    or jsonb_array_length(new.diary_photos) > 8 then
    raise exception 'Choose up to eight diary photos.' using errcode='23514'; end if;
  if new.metric_id <> 'daily-work-notes' and new.diary_photos <> '[]'::jsonb then
    raise exception 'Photos of work done belong only to Work Diary.' using errcode='23514'; end if;
  if tg_op='UPDATE' then
    select coalesce(array_agg(p->>'path'),'{}') into old_paths
      from jsonb_array_elements(old.diary_photos) p;
  end if;
  for photo in select value from jsonb_array_elements(new.diary_photos) loop
    path := photo->>'path';
    if jsonb_typeof(photo) <> 'object'
      or jsonb_typeof(photo->'id') <> 'string'
      or jsonb_typeof(photo->'path') <> 'string'
      or jsonb_typeof(photo->'caption') <> 'string'
      or (photo->>'id') !~ '^[0-9a-f-]{36}$'
      or length(photo->>'caption') > 160
      or not private.is_record_media_path(path,new.organization_id,new.project_id,'diary',new.id)
      or path = any(seen) then
      raise exception 'A diary photo is invalid or belongs to another entry.' using errcode='23514'; end if;
    seen := array_append(seen,path);
    if not (path = any(old_paths)) and not exists (
      select 1 from storage.objects object
      where object.bucket_id='constat-work-diary-photos' and object.name=path
        and object.owner_id=auth.uid()::text) then
      raise exception 'A new diary photo must be an upload owned by you.' using errcode='23514'; end if;
  end loop;
  return new;
end $$;
revoke all on function private.validate_work_diary_photos() from public,anon,authenticated;
create trigger default_tracking_entries_diary_photos_validate
before insert or update of diary_photos on public.default_tracking_entries
for each row execute function private.validate_work_diary_photos();

create function private.authorize_diary_photo_cleanup() returns trigger
language plpgsql security definer set search_path='' as $$
declare photo jsonb; actor uuid := auth.uid();
begin
  if actor is null or old.metric_id <> 'daily-work-notes' then return null; end if;
  for photo in select value from jsonb_array_elements(old.diary_photos) loop
    if tg_op='UPDATE' and exists(select 1 from jsonb_array_elements(new.diary_photos) p
      where p->>'path'=photo->>'path') then continue; end if;
    insert into private.media_cleanup_authorizations(object_id,object_name,actor_id)
      select id,name,actor from storage.objects
      where bucket_id='constat-work-diary-photos' and name=photo->>'path'
      on conflict(object_id,actor_id) do nothing;
  end loop;
  return null;
end $$;
revoke all on function private.authorize_diary_photo_cleanup() from public,anon,authenticated;
create trigger default_tracking_entries_diary_photos_cleanup
after update of diary_photos or delete on public.default_tracking_entries
for each row execute function private.authorize_diary_photo_cleanup();
