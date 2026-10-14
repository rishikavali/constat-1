-- Preserve protected diesel photos when templates switch to JSONB entries.
-- No existing records or Storage objects are modified by this migration.
create function private.validate_versioned_media() returns trigger language plpgsql security definer set search_path='' as $$
declare field text;value text;
begin
 if new.metric_id<>'diesel' then return new;end if;
 if auth.uid() is null or not private.can_access_project(new.project_id) then raise exception 'Entry access denied.' using errcode='42501';end if;
 foreach field in array array['photo','billPhoto'] loop
  if exists(select 1 from jsonb_array_elements(new.definition->'parameters') p where p->>'id'=field and p->>'dataType'='text') then
   value:=new.field_values->>field;
   if coalesce(value,'')<>'' and not private.is_record_media_path(value,new.organization_id,new.project_id,'diesel',new.id) then
    raise exception 'Photo must belong to this site and entry.' using errcode='23514';end if;
  end if;
 end loop;
 return new;
end $$;
revoke all on function private.validate_versioned_media() from public,anon,authenticated;
create trigger default_tracking_entries_media_validate before insert or update on public.default_tracking_entries for each row execute function private.validate_versioned_media();

create function private.authorize_versioned_media_cleanup() returns trigger language plpgsql security definer set search_path='' as $$
declare field text;path text;actor uuid:=auth.uid();
begin
 if actor is null or old.metric_id<>'diesel' then return null;end if;
 foreach field in array array['photo','billPhoto'] loop
  path:=old.field_values->>field;
  if tg_op='UPDATE' and path is not distinct from new.field_values->>field then continue;end if;
  if private.is_record_media_path(path,old.organization_id,old.project_id,'diesel',old.id) then
   insert into private.media_cleanup_authorizations(object_id,object_name,actor_id)
   select id,name,actor from storage.objects where bucket_id='constat-private-media' and name=path
   on conflict(object_id,actor_id) do nothing;
  end if;
 end loop;
 return null;
end $$;
revoke all on function private.authorize_versioned_media_cleanup() from public,anon,authenticated;
create trigger default_tracking_entries_media_cleanup after update of field_values or delete on public.default_tracking_entries for each row execute function private.authorize_versioned_media_cleanup();

create or replace function private.can_delete_media_object(
  target_object_id uuid,
  target_object_name text,
  object_owner_id text
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.can_access_media_object(target_object_name) then
    return false;
  end if;

  if exists (
    select 1 from public.diesel_logs
    where meter_photo = target_object_name or bill_photo = target_object_name
  ) or exists (
    select 1 from public.account_entries where photo = target_object_name
  ) or exists (
    select 1 from public.site_issues where photo = target_object_name
  ) or exists (
    select 1 from public.default_tracking_entries e, lateral jsonb_each_text(e.field_values) f(key,value)
    where e.metric_id='diesel' and f.key in ('photo','billPhoto') and f.value=target_object_name
  ) then
    return false;
  end if;

  return object_owner_id = auth.uid()::text or exists (
    select 1 from private.media_cleanup_authorizations cleanup
    where cleanup.object_id = target_object_id
      and cleanup.object_name = target_object_name
      and cleanup.actor_id = auth.uid()
  );
end;
$$;


CREATE OR REPLACE FUNCTION private.permanently_delete_tracking (
  site               uuid,
  target_kind        text,
  target_id          text,
  expected_signature text,
  confirm_erase      boolean
)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
 w public.project_tracking_workspaces;
 org uuid;
 plan jsonb;
 ds jsonb;
 purge_table text;
 ids uuid[];
 definition_ids uuid[];
 defaults text[];
 files text[] := '{}';
 more_files text[];
 default_group boolean;
begin
 if auth.uid() is null or not private.is_project_admin(site) then
  raise exception 'Only an approved Super Admin can permanently delete tracking items.' using errcode='42501'; end if;
 if confirm_erase is distinct from true then raise exception 'Explicit permanent deletion confirmation is required.' using errcode='23514'; end if;
 select * into w from public.project_tracking_workspaces where id=site for update;
 org:=w.organization_id;
 -- Match metric configuration/entry lock order, then prevent new site FK inserts.
 perform id from public.custom_tracking_definitions where project_id=site and organization_id=org order by id for update;
 perform id from public.projects where id=site and organization_id=org for update;
 plan:=private.tracking_deletion_plan(site,target_kind,target_id);
 ds:=plan->'datasets';
 for purge_table in select key from jsonb_each(ds) order by key loop
  select coalesce(array_agg(value::uuid),'{}') into ids from jsonb_array_elements_text(ds->purge_table);
  execute format('select id from public.%I where project_id=$1 and organization_id=$2 and id=any($3) order by id for update',purge_table) using site,org,ids;
 end loop;
 plan:=private.tracking_deletion_plan(site,target_kind,target_id);
 if expected_signature is distinct from plan->>'signature' then
  raise exception 'These records or settings changed. Review permanent deletion again.' using errcode='23514'; end if;
 ds:=plan->'datasets';
 select coalesce(array_agg(value::uuid),'{}') into definition_ids from jsonb_array_elements_text(plan->'definitions');
 select coalesce(array_agg(value),'{}') into defaults from jsonb_array_elements_text(plan->'defaults');
 insert into private.tracking_delete_authorizations(transaction_id,definition_id,project_id,actor_id)
  select txid_current(),d,site,auth.uid() from unnest(definition_ids) d;
 -- Return only authorized paths. Existing delete triggers authorize Storage cleanup.
 select coalesce(array_agg(distinct p),'{}') into files from public.diesel_logs d,
  lateral unnest(array[d.meter_photo,d.bill_photo]) p where d.project_id=site and d.organization_id=org
  and d.id in(select value::uuid from jsonb_array_elements_text(coalesce(ds->'diesel_logs','[]')))
  and private.is_record_media_path(p,org,site,'diesel',d.id);
 select coalesce(array_agg(photo),'{}') into more_files from public.account_entries d where d.project_id=site and d.organization_id=org
  and d.id in(select value::uuid from jsonb_array_elements_text(coalesce(ds->'account_entries','[]')))
  and private.is_record_media_path(photo,org,site,'accounts',d.id); files:=files || more_files;
 select coalesce(array_agg(photo),'{}') into more_files from public.site_issues d where d.project_id=site and d.organization_id=org
  and d.id in(select value::uuid from jsonb_array_elements_text(coalesce(ds->'site_issues','[]')))
  and private.is_record_media_path(photo,org,site,'issues',d.id); files:=files || more_files;
 select coalesce(array_agg(distinct f.value),'{}') into more_files
 from public.default_tracking_entries d cross join lateral jsonb_each_text(d.field_values) f(key,value)
 where d.project_id=site and d.organization_id=org and d.metric_id='diesel'
 and d.id in(select value::uuid from jsonb_array_elements_text(coalesce(ds->'default_tracking_entries','[]')))
 and f.key in ('photo','billPhoto') and private.is_record_media_path(f.value,org,site,'diesel',d.id);
 files:=files || more_files;
 if 'machinery'=any(defaults) then update public.site_issues set machine_id=null where project_id=site and organization_id=org and machine_id is not null; end if;
 if 'stores'=any(defaults) then update public.site_issues set store_item_id=null where project_id=site and organization_id=org and store_item_id is not null; end if;
 -- Children first. Table names come only from the fixed plan whitelist above.
 foreach purge_table in array array['default_tracking_entries','custom_tracking_entries','diesel_logs','technical_attendance','labour_attendance','material_transactions','concrete_consumption','store_usage','work_logs','account_entries','site_issues','custom_tracking_definitions','machines','technical_employees','store_items','work_activities','account_categories'] loop
  if not(ds ? purge_table) then continue; end if;
  select coalesce(array_agg(value::uuid),'{}') into ids from jsonb_array_elements_text(ds->purge_table);
  if purge_table='material_transactions' then
   delete from public.material_transactions where project_id=site and organization_id=org and id=any(ids) and transaction_type='consumed';
  end if;
  execute format('delete from public.%I where project_id=$1 and organization_id=$2 and id=any($3)',purge_table) using site,org,ids;
  update public.audit_events set before_data=case when before_data is null then null else '{}'::jsonb end, after_data=case when after_data is null then null else '{}'::jsonb end, changed_fields='{}' where organization_id=org and project_id=site and audit_events.table_name=purge_table and record_id=any(ids);
 end loop;
 default_group:=target_kind='group' and target_id in ('Machinery','Attendance','Materials','Accounts','Daily Work','Site Operations');
 update public.project_tracking_workspaces set
  default_metric_overrides=(select coalesce(jsonb_agg(item),'[]') from jsonb_array_elements(w.default_metric_overrides) item where not(item->>'id'=any(defaults))),
  default_group_overrides=(select coalesce(jsonb_agg(g),'[]') from jsonb_array_elements(w.default_group_overrides) g where target_kind<>'group' or g->>'id'<>target_id),
  custom_items=(select coalesce(jsonb_agg(item),'[]') from jsonb_array_elements(w.custom_items) item where not((item->>'definitionId')::uuid=any(definition_ids))),
  tracking_groups=(select coalesce(jsonb_agg(g),'[]') from jsonb_array_elements(w.tracking_groups) g where target_kind<>'group' or g->>'id'<>target_id),
  hidden_items=(select coalesce(array_agg(distinct i),'{}') from unnest(w.hidden_items || defaults) i),
  deleted_items=(select coalesce(array_agg(distinct i),'{}') from unnest(w.deleted_items || defaults) i),
  hidden_groups=case when target_kind='group' and not default_group then array_remove(w.hidden_groups,target_id) else w.hidden_groups end,
  deleted_groups=case when default_group then (select array_agg(distinct i) from unnest(w.deleted_groups || array[target_id]) i) else w.deleted_groups end
  where id=site returning * into w;
 delete from private.tracking_delete_authorizations where transaction_id=txid_current() and actor_id=auth.uid();
 return jsonb_build_object('workspace',to_jsonb(w),'deleted_definition_ids',definition_ids,'media_paths',files);
end;
$function$;
