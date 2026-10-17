-- Supersedes the rolling creation-time rule without rewriting any records.
-- The exclusive deadline is midnight IST two calendar days after the work date.
create function private.entry_work_date_deadline(work_day date) returns timestamptz
language sql immutable set search_path='' as $$
 select (work_day+2)::timestamp at time zone 'Asia/Kolkata';
$$;
revoke all on function private.entry_work_date_deadline(date) from public,anon,authenticated;

create function private.entry_work_date_open(work_day date, checked_at timestamptz) returns boolean
language sql immutable set search_path='' as $$
 select work_day is not null
  and work_day<=(checked_at at time zone 'Asia/Kolkata')::date
  and checked_at<private.entry_work_date_deadline(work_day);
$$;
revoke all on function private.entry_work_date_open(date,timestamptz) from public,anon,authenticated;

create or replace function private.guard_employee_entry_time() returns trigger
language plpgsql security definer set search_path='' as $$
declare site uuid:=case when tg_op='DELETE' then old.project_id else new.project_id end;
 checked_at timestamptz:=clock_timestamp();
begin
 -- Existing membership, metric, ownership and site lifecycle checks still run.
 if auth.uid() is not null and not private.is_project_admin(site) then
  if tg_op='INSERT' then
   if not private.entry_work_date_open(new.record_date,checked_at) then
    raise exception 'Employees can create entries only for today or yesterday in Asia/Kolkata.' using errcode='42501';
   end if;
  else
   if not private.entry_work_date_open(old.record_date,checked_at) then
    raise exception 'View only — contact your Super Admin for changes.' using errcode='42501';
   end if;
   if tg_op='UPDATE' and new.record_date is distinct from old.record_date then
    raise exception 'Employees cannot change an entry''s work date.' using errcode='42501';
   end if;
  end if;
 end if;
 return case when tg_op='DELETE' then old else new end;
end $$;

-- Yesterday is a valid new attendance sheet. Older sheets remain view-only for
-- employees; no-op rows continue to be skipped by the existing upsert.
do $$ declare definition text; old_scope text;
begin
 select pg_get_functiondef('public.save_technical_attendance_day(uuid,date,jsonb)'::regprocedure) into definition;
 old_scope:='historical_only:=(not private.is_project_admin(target_project_id) and target_date<>(clock_timestamp() at time zone ''Asia/Kolkata'')::date)';
 if position(old_scope in definition)=0 then raise exception 'Review attendance scope before migrating'; end if;
 execute replace(definition,old_scope,
  'historical_only:=(not private.is_project_admin(target_project_id) and not private.entry_work_date_open(target_date,clock_timestamp()))');
end $$;

-- The same work-date rule protects attachment replacement, upload and deletion.
-- Keep all existing storage ownership/site/metric policies in place.
create or replace function private.media_entry_window_open(object_name text) returns boolean
language plpgsql volatile security definer set search_path='' as $$
declare folders text[]:=storage.foldername(object_name); site uuid; record uuid;
 t text; work_day date; found_record boolean;
begin
 site:=folders[2]::uuid; record:=folders[4]::uuid;
 if private.is_project_admin(site) then return true; end if;
 t:=case folders[3] when 'diesel' then 'diesel_logs' when 'accounts' then 'account_entries' when 'issues' then 'site_issues' end;
 if t is null then return false; end if;
 execute format('select record_date,true from public.%I where id=$1 and project_id=$2',t) into work_day,found_record using record,site;
 if found_record then return private.entry_work_date_open(work_day,clock_timestamp()); end if;
 select record_date,true into work_day,found_record from public.default_tracking_entries where id=record and project_id=site;
 if found_record then return private.entry_work_date_open(work_day,clock_timestamp()); end if;
 -- New entries upload before their row exists. Saving that row must pass the
 -- date guard; no locked record can be attached to or changed through this path.
 return true;
exception when invalid_text_representation then return false;
end $$;
