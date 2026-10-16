-- Keep original record/audit timestamps and values intact. Native created_at
-- historically accepted supplied values; the INSERT audit is server evidence.
-- Versioned defaults have always assigned created_at on the server.
do $$ declare t text; begin
 foreach t in array array['diesel_logs','technical_attendance','labour_attendance',
  'material_transactions','store_usage','work_logs','account_entries','site_issues',
  'concrete_consumption','custom_tracking_entries','default_tracking_entries'] loop
  execute format('alter table public.%I add column entry_created_at timestamptz',t);
  -- Only new metadata is populated. Do not fire audit/update/stock triggers.
  execute format('alter table public.%I disable trigger user',t);
  if t='default_tracking_entries' then
   execute format('update public.%I set entry_created_at=created_at',t);
  else
   execute format('update public.%I r set entry_created_at=a.stamp from
    (select record_id,project_id,min(occurred_at) stamp from public.audit_events
     where table_name=%L and action=''insert'' group by record_id,project_id) a
    where r.id=a.record_id and r.project_id=a.project_id',t,t);
  end if;
  execute format('alter table public.%I enable trigger user',t);
 end loop;
end $$;

-- Shared strict boundary, also used by storage. No caller-supplied clock.
create function private.entry_window_open(created timestamptz, checked_at timestamptz) returns boolean
language sql immutable set search_path='' as $$
 select created is not null and created<=checked_at
  and checked_at<created+interval '24 hours';
$$;
revoke all on function private.entry_window_open(timestamptz,timestamptz) from public,anon,authenticated;

create function private.stamp_tracking_entry_time() returns trigger
language plpgsql set search_path='' as $$
begin
 if tg_op='INSERT' then
  new.entry_created_at:=clock_timestamp();
  new.created_at:=new.entry_created_at;
 else
  if new.id<>old.id then raise exception 'Record identity cannot change.' using errcode='23514'; end if;
  new.entry_created_at:=old.entry_created_at;
  new.created_at:=old.created_at;
 end if;
 return new;
end $$;
revoke all on function private.stamp_tracking_entry_time() from public,anon,authenticated;

create function private.guard_employee_entry_time() returns trigger
language plpgsql security definer set search_path='' as $$
declare site uuid:=case when tg_op='DELETE' then old.project_id else new.project_id end;
begin
 -- Existing role, metric, lifecycle and ownership checks are still mandatory.
 -- This trigger grants nothing and never exempts an admin from those checks.
 if auth.uid() is not null and not private.is_project_admin(site) then
  if tg_op='INSERT' then
   if new.record_date is distinct from (clock_timestamp() at time zone 'Asia/Kolkata')::date then
    raise exception 'Employees can create entries only for today in Asia/Kolkata.' using errcode='42501';
   end if;
  else
   if not private.entry_window_open(old.entry_created_at,clock_timestamp()) then
    raise exception 'Locked — contact your Super Admin to make changes' using errcode='42501';
   end if;
   if tg_op='UPDATE' and new.record_date is distinct from old.record_date then
    raise exception 'Employees cannot change an entry''s work date.' using errcode='42501';
   end if;
  end if;
 end if;
 return case when tg_op='DELETE' then old else new end;
end $$;
revoke all on function private.guard_employee_entry_time() from public,anon,authenticated;
do $$ declare t text; begin
 foreach t in array array['diesel_logs','technical_attendance','labour_attendance',
  'material_transactions','store_usage','work_logs','account_entries','site_issues',
  'concrete_consumption','custom_tracking_entries','default_tracking_entries'] loop
  -- Run after all existing BEFORE validators, including versioned date mapping.
  execute format('create trigger zz_entry_server_time before insert or update on public.%I
   for each row execute function private.stamp_tracking_entry_time()',t);
  -- AFTER checks the actual upsert operation, not its speculative INSERT.
  execute format('create trigger a_employee_entry_time after insert or update or delete on public.%I
   for each row execute function private.guard_employee_entry_time()',t);
 end loop;
end $$;

-- A whole-day save must not attempt to update unchanged locked attendance rows.
do $$ declare definition text; begin
 select pg_get_functiondef('public.save_technical_attendance_day(uuid,date,jsonb)'::regprocedure) into definition;
 if position('historical_only:=exists(' in definition)=0 then raise exception 'Review attendance day scope before migrating'; end if;
 definition:=replace(definition,'historical_only:=exists(',
  'historical_only:=(not private.is_project_admin(target_project_id) and target_date<>(clock_timestamp() at time zone ''Asia/Kolkata'')::date) or exists(');
 if position('updated_by = auth.uid();' in definition)=0 then raise exception 'Review attendance upsert before migrating'; end if;
 execute replace(definition,'updated_by = auth.uid();',
  'updated_by = auth.uid()
   where (technical_attendance.status,technical_attendance.notes,technical_attendance.tracking_values)
    is distinct from (excluded.status,excluded.notes,excluded.tracking_values);');
end $$;

-- Uploads/replacements/deletes cannot modify attachments on a locked entry.
-- New entries upload before the row exists; existing Storage ownership and
-- metric/site restrictions remain in force for these temporary objects.
create function private.media_entry_window_open(object_name text) returns boolean
language plpgsql volatile security definer set search_path='' as $$
declare folders text[]:=storage.foldername(object_name); site uuid; record uuid;
 t text; stamp timestamptz; found_record boolean;
begin
 site:=folders[2]::uuid; record:=folders[4]::uuid;
 if private.is_project_admin(site) then return true; end if;
 t:=case folders[3] when 'diesel' then 'diesel_logs' when 'accounts' then 'account_entries' when 'issues' then 'site_issues' end;
 if t is null then return false; end if;
 execute format('select entry_created_at,true from public.%I where id=$1 and project_id=$2',t) into stamp,found_record using record,site;
 if found_record then return private.entry_window_open(stamp,clock_timestamp()); end if;
 select entry_created_at,true into stamp,found_record from public.default_tracking_entries where id=record and project_id=site;
 if found_record then return private.entry_window_open(stamp,clock_timestamp()); end if;
 return true;
exception when invalid_text_representation then return false;
end $$;
revoke all on function private.media_entry_window_open(text) from public,anon;
grant execute on function private.media_entry_window_open(text) to authenticated;
create policy employee_entry_media_insert on storage.objects as restrictive for insert to authenticated
 with check(bucket_id<>'constat-private-media' or private.media_entry_window_open(name));
create policy employee_entry_media_update on storage.objects as restrictive for update to authenticated
 using(bucket_id<>'constat-private-media' or private.media_entry_window_open(name))
 with check(bucket_id<>'constat-private-media' or private.media_entry_window_open(name));
create policy employee_entry_media_delete on storage.objects as restrictive for delete to authenticated
 using(bucket_id<>'constat-private-media' or private.media_entry_window_open(name));

-- One small cached clock read keeps employee controls independent of local
-- computer time. Write authorization always evaluates clock_timestamp itself.
create function public.tracking_entry_clock() returns timestamptz
language sql volatile security invoker set search_path='' as $$ select clock_timestamp(); $$;
revoke all on function public.tracking_entry_clock() from public,anon;
grant execute on function public.tracking_entry_clock() to authenticated;
