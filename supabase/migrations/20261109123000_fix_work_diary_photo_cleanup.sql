-- Resolve the function argument explicitly; an ambiguous object_id prevented
-- detached Work Diary photos from being deleted by Storage.
create or replace function private.diary_photo_deletable(object_id uuid,object_name text,object_owner text)
returns boolean language plpgsql volatile security definer set search_path='' as $$
begin
  if not private.diary_photo_writable($2) then return false; end if;
  if exists(select 1 from public.default_tracking_entries e,
    lateral jsonb_array_elements(e.diary_photos) p
    where e.metric_id='daily-work-notes' and p->>'path'=$2) then return false; end if;
  return $3=auth.uid()::text or exists(
    select 1 from private.media_cleanup_authorizations c
    where c.object_id=$1 and c.object_name=$2 and c.actor_id=auth.uid());
end $$;
