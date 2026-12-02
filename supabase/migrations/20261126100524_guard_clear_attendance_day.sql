create function private.write_attendance_day_at_revision(
  target_project_id uuid, target_date date, expected_revision text, target_submission_id uuid,
  attendance_entries jsonb, reject_configured_day boolean, clear_day boolean
)
returns void language plpgsql volatile security invoker set search_path = '' set datestyle = 'ISO, YMD' as $$
declare
  actor uuid := auth.uid();
  submitted_hash bytea;
  saved_hash bytea;
begin
  if actor is null or private.can_view_tracking_metric(target_project_id, 'attendance') is not true
    or private.can_enter_tracking_metric(target_project_id, 'attendance') is not true then
    raise exception 'You don’t have edit access to attendance at this site.' using errcode = '42501';
  end if;
  if target_date is null or target_submission_id is null or expected_revision is null
    or expected_revision !~ '^[0-9a-f]{64}$'
    or (not clear_day and jsonb_typeof(attendance_entries) is distinct from 'array') then
    raise exception 'Open the attendance day before making changes.' using errcode = '23514';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(private.attendance_day_lock_key(target_project_id, target_date));
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('default-tracking:' || target_project_id::text, 0));

  -- The existing save hash stays unchanged. Clear has its own request shape.
  submitted_hash := pg_catalog.sha256(pg_catalog.convert_to(
    (case when clear_day then pg_catalog.jsonb_build_array('clear', expected_revision)
          else pg_catalog.jsonb_build_array(expected_revision, attendance_entries) end)::text, 'UTF8'));
  select s.request_hash into saved_hash from private.attendance_day_submissions s
    where s.project_id = target_project_id and s.record_date = target_date
      and s.actor_id = actor and s.submission_id = target_submission_id;
  if found then
    if saved_hash is distinct from submitted_hash then
      raise exception 'That attendance submission was already used. Review the saved attendance.' using errcode = 'PT409';
    end if;
    return;
  end if;

  if expected_revision is distinct from private.attendance_day_revision(target_project_id, target_date) then
    raise exception 'Newer attendance was saved. Review the saved attendance before trying again.' using errcode = 'PT409';
  end if;
  if reject_configured_day and exists (select 1 from public.default_tracking_entries a
    where a.project_id = target_project_id and a.record_date = target_date and a.metric_id = 'attendance') then
    raise exception 'This day now uses configured attendance. Review the saved attendance.' using errcode = 'PT409';
  end if;

  if clear_day then
    -- Match the original Clear day scope. Existing row triggers continue to
    -- enforce the employee window, site lifecycle and audit requirements.
    delete from public.technical_attendance
      where project_id = target_project_id and record_date = target_date;
  else
    perform private.apply_technical_attendance_day(target_project_id, target_date, attendance_entries);
  end if;
  insert into private.attendance_day_submissions (project_id, record_date, actor_id, submission_id, request_hash)
    values (target_project_id, target_date, actor, target_submission_id, submitted_hash);
end;
$$;
revoke all on function private.write_attendance_day_at_revision(uuid, date, text, uuid, jsonb, boolean, boolean)
  from public, anon, authenticated, service_role;

create or replace function public.save_mobile_technical_attendance_day(
  target_project_id uuid, target_date date, expected_revision text, target_submission_id uuid, attendance_entries jsonb
)
returns void language sql volatile security definer set search_path = '' as $$
  select private.write_attendance_day_at_revision(target_project_id, target_date, expected_revision,
    target_submission_id, attendance_entries, true, false);
$$;

create or replace function public.save_web_technical_attendance_day(
  target_project_id uuid, target_date date, expected_revision text, target_submission_id uuid, attendance_entries jsonb
)
returns void language sql volatile security definer set search_path = '' as $$
  select private.write_attendance_day_at_revision(target_project_id, target_date, expected_revision,
    target_submission_id, attendance_entries, false, false);
$$;

drop function private.save_attendance_day_at_revision(uuid, date, text, uuid, jsonb, boolean);

create function public.clear_technical_attendance_day(
  target_project_id uuid, target_date date, expected_revision text, target_submission_id uuid
)
returns void language sql volatile security definer set search_path = '' as $$
  select private.write_attendance_day_at_revision(target_project_id, target_date, expected_revision,
    target_submission_id, null, false, true);
$$;

-- Individual deletions keep their original behavior, with one project-scoped
-- record ID per request. The existing triggers still check the work date.
create function public.delete_technical_attendance_mark(target_project_id uuid, target_record_id uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  if auth.uid() is null or private.can_view_tracking_metric(target_project_id, 'attendance') is not true
    or private.can_enter_tracking_metric(target_project_id, 'attendance') is not true then
    raise exception 'You don’t have edit access to attendance at this site.' using errcode = '42501';
  end if;
  delete from public.technical_attendance
    where project_id = target_project_id and id = target_record_id;
  if not found then
    raise exception 'This attendance mark is unavailable.' using errcode = 'PT404';
  end if;
end;
$$;

revoke all on function public.clear_technical_attendance_day(uuid, date, text, uuid),
  public.delete_technical_attendance_mark(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.clear_technical_attendance_day(uuid, date, text, uuid),
  public.delete_technical_attendance_mark(uuid, uuid) to authenticated;
