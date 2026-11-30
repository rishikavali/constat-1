-- Keep this signature so an already-open website receives useful guidance
-- and can retain its form, without a write or a misleading schema-cache error.
create or replace function public.save_technical_attendance_day(target_project_id uuid, target_date date, attendance_entries jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  raise exception 'This attendance form is out of date. Keep a copy of your changes, refresh the page, and review the saved attendance before editing again.'
    using errcode = 'PT428';
end;
$$;
