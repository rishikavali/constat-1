-- Entry grants belong to the existing employee/site assignment. Empty is deny
-- by default, including existing assignments and metrics created in the future.
alter table public.project_memberships add column tracking_metric_ids text[] not null default '{}';

create function private.validate_employee_tracking_access() returns trigger
language plpgsql security definer set search_path='' as $$
declare metric text; previous text[]:='{}'; begin
  if tg_op='INSERT' and cardinality(new.tracking_metric_ids)=0 then return new; end if;
  if tg_op='UPDATE' then previous:=old.tracking_metric_ids; end if;
  if tg_op='UPDATE' and new.tracking_metric_ids=previous then return new; end if;
  if not private.is_project_admin(new.project_id) then
    raise exception 'Only the company Super Admin can change tracking access for an editable site.' using errcode='42501'; end if;
  if not exists(select 1 from public.organization_memberships where organization_id=new.organization_id
    and profile_id=new.profile_id and role='employee' and status='approved') then
    raise exception 'Choose an approved Employee in this company.' using errcode='23514'; end if;
  if cardinality(new.tracking_metric_ids)<>(select count(distinct v) from unnest(new.tracking_metric_ids) v) then
    raise exception 'Tracking permissions cannot contain empty or duplicate IDs.' using errcode='23514'; end if;
  foreach metric in array new.tracking_metric_ids loop
    if metric=any(previous) then continue; end if;
    if not (private.default_tracking_catalog() ? metric) and not exists(select 1 from public.custom_tracking_definitions
      where project_id=new.project_id and organization_id=new.organization_id and 'custom:'||id::text=metric) then
      raise exception 'Choose a tracking metric belonging to this site.' using errcode='23514'; end if;
  end loop;
  return new;
end $$;
revoke all on function private.validate_employee_tracking_access() from public,anon,authenticated;
create trigger employee_tracking_access_validation before insert or update on public.project_memberships
  for each row execute function private.validate_employee_tracking_access();

-- Read access, company permissions, master-data privileges and delete policies
-- remain unchanged. This predicate only restricts existing write privileges.
create function private.can_enter_tracking_metric(site uuid, metric text) returns boolean
language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and private.can_access_project(site) and private.billing_project_covered(site)
    and exists(select 1 from public.projects where id=site and status<>'completed')
    and (private.is_project_admin(site) or exists(select 1 from public.project_memberships m
      join public.organization_memberships o on o.organization_id=m.organization_id and o.profile_id=m.profile_id
      where m.project_id=site and m.profile_id=auth.uid() and m.status='active' and o.role='employee' and o.status='approved'
        and metric=any(m.tracking_metric_ids)));
$$;
revoke all on function private.can_enter_tracking_metric(uuid,text) from public,anon;
grant execute on function private.can_enter_tracking_metric(uuid,text) to authenticated;

create function private.entry_metric_for_row(table_name text, data jsonb) returns text
language sql immutable set search_path='' as $$
 select case table_name
   when 'custom_tracking_entries' then 'custom:'||(data->>'definition_id')
   when 'default_tracking_entries' then data->>'metric_id'
   when 'store_items' then 'stores'
   when 'work_activities' then 'work'
   when 'account_categories' then 'accounts'
   when 'account_entries' then 'accounts' -- includes historical receipts
   when 'concrete_consumption' then 'concrete'
   else private.default_metric_for_row(table_name,data) end;
$$;
revoke all on function private.entry_metric_for_row(text,jsonb) from public,anon;

create function private.guard_tracking_entry_access() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  -- Trusted internal jobs without an end-user identity keep their existing
  -- privileges; browser and SECURITY DEFINER entry RPCs carry auth.uid().
  if auth.uid() is not null then
    if tg_op<>'INSERT' and private.can_enter_tracking_metric(old.project_id,private.entry_metric_for_row(tg_table_name,to_jsonb(old))) is not true then
      raise exception 'Tracking entry permission is not available for this metric. Contact your company Super Admin.' using errcode='42501'; end if;
    if tg_op<>'DELETE' and private.can_enter_tracking_metric(new.project_id,private.entry_metric_for_row(tg_table_name,to_jsonb(new))) is not true then
      raise exception 'Tracking entry permission is not available for this metric. Contact your company Super Admin.' using errcode='42501'; end if;
  end if;
  if tg_op='DELETE' then return old; end if; return new;
end $$;
revoke all on function private.guard_tracking_entry_access() from public,anon,authenticated;
do $$ declare t text; begin
 foreach t in array array['machines','diesel_logs','technical_employees','technical_attendance','labour_attendance',
   'material_transactions','store_items','store_usage','concrete_consumption','account_categories','account_entries',
   'work_activities','work_logs','site_issues','custom_tracking_entries','default_tracking_entries'] loop
   execute format('create trigger a_entry_metric_permission before insert or update or delete on public.%I for each row execute function private.guard_tracking_entry_access()',t);
 end loop;
end $$;

-- Attendance is a privileged whole-day replacement, including an empty sheet.
-- Retain its full implementation, lifecycle checks, validation and history.
do $$ declare definition text; begin
 select pg_get_functiondef('public.save_technical_attendance_day(uuid,date,jsonb)'::regprocedure) into definition;
 if position('and private.billing_project_covered(project.id);' in definition)=0 then raise exception 'Review attendance authorization before migrating'; end if;
 execute replace(definition,'and private.billing_project_covered(project.id);',
   'and private.billing_project_covered(project.id) and private.can_enter_tracking_metric(project.id,''attendance'');');
end $$;

-- Keep the existing storage read/ownership/lifecycle policies; add a write-only
-- restriction for uploads, replacements and cleanup. Versioned media uses the
-- same diesel/accounts/issues metric folders as the original workflows.
create function private.media_tracking_writable(object_name text) returns boolean
language plpgsql stable security definer set search_path='' as $$
declare folders text[]:=storage.foldername(object_name); begin
 if not private.can_access_media_object(object_name) then return false; end if;
 return private.can_enter_tracking_metric(folders[2]::uuid,folders[3]);
exception when invalid_text_representation then return false;
end $$;
revoke all on function private.media_tracking_writable(text) from public,anon;
grant execute on function private.media_tracking_writable(text) to authenticated;
create policy tracking_access_media_insert on storage.objects as restrictive for insert to authenticated
 with check(bucket_id<>'constat-private-media' or private.media_tracking_writable(name));
create policy tracking_access_media_update on storage.objects as restrictive for update to authenticated
 using(bucket_id<>'constat-private-media' or private.media_tracking_writable(name))
 with check(bucket_id<>'constat-private-media' or private.media_tracking_writable(name));
create policy tracking_access_media_delete on storage.objects as restrictive for delete to authenticated
 using(bucket_id<>'constat-private-media' or private.media_tracking_writable(name));
