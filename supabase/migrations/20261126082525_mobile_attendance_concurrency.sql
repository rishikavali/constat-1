-- Serialize every attendance writer for a site/day, including the deployed
-- website's whole-day RPC, direct single-mark corrections and clear-day action.
create table private.attendance_day_revisions (
  project_id uuid not null references public.projects(id) on delete cascade,
  record_date date not null,
  revision uuid not null default gen_random_uuid(),
  primary key (project_id, record_date)
);

create table private.attendance_day_submissions (
  project_id uuid not null references public.projects(id) on delete cascade,
  record_date date not null,
  actor_id uuid not null,
  submission_id uuid not null,
  request_hash bytea not null,
  primary key (project_id, record_date, actor_id, submission_id)
);

alter table private.attendance_day_revisions enable row level security;
alter table private.attendance_day_submissions enable row level security;
revoke all on private.attendance_day_revisions, private.attendance_day_submissions from public, anon, authenticated, service_role;

-- Use the existing website RPC's key, with a canonical date format.
create function private.attendance_day_lock_key(site uuid, work_day date)
returns bigint language sql stable strict set search_path = '' set datestyle = 'ISO, YMD' as $$
  select pg_catalog.hashtextextended(site::text || ':' || work_day::text, 0);
$$;

create function private.track_attendance_day_write(site uuid, work_day date, bump boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  -- A direct update or delete can already hold a row lock. Do not wait
  -- behind a whole-day save that may need that row to finish. Check again
  -- after the write in case another trigger changed the effective work date.
  if not pg_catalog.pg_try_advisory_xact_lock(private.attendance_day_lock_key(site, work_day)) then
    raise exception 'Attendance is being saved. Review the saved attendance before trying again.' using errcode = 'PT409';
  end if;
  if not bump then return; end if;
  -- Project deletion cascades both marks and their revisions.
  insert into private.attendance_day_revisions (project_id, record_date)
  select p.id, work_day from public.projects p where p.id = site
  on conflict (project_id, record_date) do update set revision = excluded.revision;
end;
$$;

create function private.track_attendance_day() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  old_attendance boolean := tg_op <> 'INSERT' and (tg_table_name = 'technical_attendance' or to_jsonb(old)->>'metric_id' = 'attendance');
  new_attendance boolean := tg_op <> 'DELETE' and (tg_table_name = 'technical_attendance' or to_jsonb(new)->>'metric_id' = 'attendance');
begin
  if old_attendance and (new_attendance is not true or (old.project_id, old.record_date) is distinct from (new.project_id, new.record_date)) then
    perform private.track_attendance_day_write(old.project_id, old.record_date, tg_when = 'AFTER');
  end if;
  if new_attendance then
    perform private.track_attendance_day_write(new.project_id, new.record_date, tg_when = 'AFTER');
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

create trigger b_attendance_day_lock before insert or update or delete on public.technical_attendance
for each row execute function private.track_attendance_day();
create trigger attendance_day_revision after insert or update or delete on public.technical_attendance
for each row execute function private.track_attendance_day();
create trigger b_attendance_day_lock before insert or update or delete on public.default_tracking_entries
for each row execute function private.track_attendance_day();
create trigger attendance_day_revision after insert or update or delete on public.default_tracking_entries
for each row execute function private.track_attendance_day();

create function private.attendance_day_revision(site uuid, work_day date)
returns text language sql stable set search_path = '' set datestyle = 'ISO, YMD' as $$
  select pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
    pg_catalog.jsonb_build_array(site, work_day, private.default_template_snapshot(site, 'attendance')->>'version',
      (select r.revision from private.attendance_day_revisions r where r.project_id = site and r.record_date = work_day))::text,
    'UTF8')), 'hex');
$$;

-- The invoker reads mark data through the existing RLS policies. This helper
-- exposes only the authorized revision and the caller's own submission status.
create function private.attendance_day_metadata(site uuid, work_day date, submission uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or private.can_view_tracking_metric(site, 'attendance') is not true then
    raise exception 'You don’t have access to attendance at this site.' using errcode = '42501';
  end if;
  if work_day is null then
    raise exception 'Choose an attendance date.' using errcode = '23514';
  end if;
  return pg_catalog.jsonb_build_object(
    'revision', private.attendance_day_revision(site, work_day),
    'submissionApplied', exists(
      select 1 from private.attendance_day_submissions s
      where s.project_id = site and s.record_date = work_day
        and s.actor_id = auth.uid() and s.submission_id = submission));
end;
$$;

create function public.read_technical_attendance_day(target_project_id uuid, target_date date, target_submission_id uuid default null)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select private.attendance_day_metadata(target_project_id, target_date, target_submission_id)
    || pg_catalog.jsonb_build_object(
      'legacy', coalesce((select pg_catalog.jsonb_agg(a order by a.id) from public.technical_attendance a
        where a.project_id = target_project_id and a.record_date = target_date), '[]'::jsonb),
      'configured', coalesce((select pg_catalog.jsonb_agg(a order by a.id) from public.default_tracking_entries a
        where a.project_id = target_project_id and a.record_date = target_date and a.metric_id = 'attendance'), '[]'::jsonb));
$$;

create function public.save_mobile_technical_attendance_day(
  target_project_id uuid, target_date date, expected_revision text, target_submission_id uuid, attendance_entries jsonb
)
returns void language plpgsql volatile security definer set search_path = '' set datestyle = 'ISO, YMD' as $$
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
    or expected_revision !~ '^[0-9a-f]{64}$' or jsonb_typeof(attendance_entries) is distinct from 'array' then
    raise exception 'Open the attendance day before saving.' using errcode = '23514';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(private.attendance_day_lock_key(target_project_id, target_date));
  -- The template and the existing attendance write both use this site lock.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('default-tracking:' || target_project_id::text, 0));

  submitted_hash := pg_catalog.sha256(pg_catalog.convert_to(
    pg_catalog.jsonb_build_array(expected_revision, attendance_entries)::text, 'UTF8'));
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
  if exists (select 1 from public.default_tracking_entries a
    where a.project_id = target_project_id and a.record_date = target_date and a.metric_id = 'attendance') then
    raise exception 'This day now uses configured attendance. Review the saved attendance.' using errcode = 'PT409';
  end if;

  -- Reuse the existing permission, roster, historical field and date rules.
  perform public.save_technical_attendance_day(target_project_id, target_date, attendance_entries);
  insert into private.attendance_day_submissions (project_id, record_date, actor_id, submission_id, request_hash)
    values (target_project_id, target_date, actor, target_submission_id, submitted_hash);
end;
$$;

revoke all on function private.attendance_day_lock_key(uuid, date) from public, anon, authenticated;
revoke all on function private.track_attendance_day_write(uuid, date, boolean) from public, anon, authenticated;
revoke all on function private.track_attendance_day() from public, anon, authenticated;
revoke all on function private.attendance_day_revision(uuid, date) from public, anon, authenticated;
revoke all on function private.attendance_day_metadata(uuid, date, uuid) from public, anon, authenticated;
grant execute on function private.attendance_day_metadata(uuid, date, uuid) to authenticated;

revoke all on function public.read_technical_attendance_day(uuid, date, uuid) from public, anon, authenticated;
revoke all on function public.save_mobile_technical_attendance_day(uuid, date, text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.read_technical_attendance_day(uuid, date, uuid) to authenticated;
grant execute on function public.save_mobile_technical_attendance_day(uuid, date, text, uuid, jsonb) to authenticated;
