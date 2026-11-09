-- Match the site's deletion lock/guard already used by other private media.
create or replace function private.diary_photo_writable(object_name text)
returns boolean language plpgsql volatile security definer set search_path='' as $$
declare folders text[] := storage.foldername(object_name); site uuid; record uuid; work_day date;
begin
  if not private.diary_photo_scope(object_name) then return false; end if;
  site := folders[2]::uuid; record := folders[4]::uuid;
  perform 1 from public.projects where id=site for share;
  if private.site_deletion_started(site)
    or not private.can_enter_tracking_metric(site,'daily-work-notes') then return false; end if;
  if private.is_project_admin(site) then return true; end if;
  select e.record_date into work_day from public.default_tracking_entries e
    where e.id=record and e.project_id=site and e.metric_id='daily-work-notes';
  return work_day is null or private.entry_work_date_open(work_day,clock_timestamp());
exception when invalid_text_representation then return false;
end $$;
