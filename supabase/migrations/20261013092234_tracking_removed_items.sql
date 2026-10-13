-- Ordinary removal keeps records. Permanent deletion requires a fresh, site-scoped confirmation.
SET local check_function_bodies = off;

CREATE TABLE "private"."tracking_delete_authorizations" (
  "transaction_id" bigint NOT NULL,
  "definition_id"  uuid   NOT NULL,
  "project_id"     uuid   NOT NULL,
  "actor_id"       uuid   NOT NULL,
  CONSTRAINT "tracking_delete_authorizations_pkey" PRIMARY KEY (transaction_id, definition_id)
);

ALTER TABLE "private"."tracking_delete_authorizations"
  ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."project_tracking_workspaces"
  ADD COLUMN "deleted_items" text[] NOT NULL DEFAULT '{}'::text[];

ALTER TABLE "public"."project_tracking_workspaces"
  ADD COLUMN "deleted_groups" text[] NOT NULL DEFAULT '{}'::text[];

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
 if 'machinery'=any(defaults) then update public.site_issues set machine_id=null where project_id=site and organization_id=org and machine_id is not null; end if;
 if 'stores'=any(defaults) then update public.site_issues set store_item_id=null where project_id=site and organization_id=org and store_item_id is not null; end if;
 -- Children first. Table names come only from the fixed plan whitelist above.
 foreach purge_table in array array['custom_tracking_entries','diesel_logs','technical_attendance','labour_attendance','material_transactions','concrete_consumption','store_usage','work_logs','account_entries','site_issues','custom_tracking_definitions','machines','technical_employees','store_items','work_activities','account_categories'] loop
  if not(ds ? purge_table) then continue; end if;
  select coalesce(array_agg(value::uuid),'{}') into ids from jsonb_array_elements_text(ds->purge_table);
  if purge_table='material_transactions' then
   delete from public.material_transactions where project_id=site and organization_id=org and id=any(ids) and transaction_type='consumed';
  end if;
  execute format('delete from public.%I where project_id=$1 and organization_id=$2 and id=any($3)',purge_table) using site,org,ids;
  update public.audit_events set before_data=case when before_data is null then null else '{}'::jsonb end, after_data=case when after_data is null then null else '{}'::jsonb end, changed_fields='{}' where organization_id=org and project_id=site and audit_events.table_name=purge_table and record_id=any(ids);
 end loop;
 default_group:=target_kind='group' and target_id in ('Machinery','Attendance','Materials','Site Operations');
 update public.project_tracking_workspaces set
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

CREATE OR REPLACE FUNCTION private.protect_custom_tracking_definition()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
  has_history boolean;
  parameter jsonb;
  previous_parameters jsonb;
  replacement jsonb;
begin
  if tg_op = 'DELETE' then
    if (old.has_recorded_history or exists(select 1 from public.custom_tracking_entries where definition_id=old.id)) and not exists(select 1 from private.tracking_delete_authorizations a where a.transaction_id=txid_current() and a.definition_id=old.id and a.project_id=old.project_id and a.actor_id=auth.uid()) then
      raise exception 'Definitions with historical entries cannot be deleted.';
    end if;
    return old;
  end if;
  if jsonb_typeof(new.parameters) is distinct from 'array' or jsonb_array_length(new.parameters)>20 then
    raise exception 'Provide up to 20 parameters.' using errcode='23514';
  end if;
  if jsonb_array_length(new.parameters) <> (select count(distinct p->>'id') from jsonb_array_elements(new.parameters) p)
     or jsonb_array_length(new.parameters) <> (select count(distinct lower(btrim(p->>'name'))) from jsonb_array_elements(new.parameters) p) then
    raise exception 'Parameter names and IDs must be unique.' using errcode='23514';
  end if;
  for parameter in select * from jsonb_array_elements(new.parameters) loop
    if jsonb_typeof(parameter) is distinct from 'object'
       or jsonb_typeof(parameter->'id') is distinct from 'string'
       or coalesce(parameter->>'id','') !~ '^[a-zA-Z0-9_-]{1,80}$'
       or jsonb_typeof(parameter->'name') is distinct from 'string'
       or length(btrim(parameter->>'name')) not between 1 and 200
       or coalesce(parameter->>'dataType','') not in ('number','text','yes_no','date')
       or jsonb_typeof(parameter->'required') is distinct from 'boolean'
       or jsonb_typeof(parameter->'showOnDashboard') is distinct from 'boolean'
       or jsonb_typeof(parameter->'unit') is distinct from 'string'
       or length(parameter->>'unit')>50
       or (parameter->>'dataType'<>'number' and (parameter->>'unit'<>'' or (parameter->>'showOnDashboard')::boolean)) then
      raise exception 'Invalid tracking parameter configuration.' using errcode='23514';
    end if;
  end loop;
  if tg_op = 'INSERT' then return new; end if;
  if new.id <> old.id or new.organization_id <> old.organization_id or new.project_id <> old.project_id then
    raise exception 'Metrics cannot move to another site.' using errcode='23514';
  end if;
  has_history := old.has_recorded_history or exists(select 1 from public.custom_tracking_entries where definition_id=old.id);
  if has_history then
    if new.data_type is distinct from old.data_type or coalesce(new.unit,'')<>coalesce(old.unit,'') then
      raise exception 'Type and unit cannot change after values have been recorded.';
    end if;
    previous_parameters := case when jsonb_array_length(old.parameters)>0 then old.parameters else
      jsonb_build_array(jsonb_build_object('id','value','dataType',old.data_type,'unit',coalesce(old.unit,''))) end;
    for parameter in select * from jsonb_array_elements(previous_parameters) loop
      if jsonb_array_length(new.parameters)=0 and jsonb_array_length(old.parameters)=0 then continue; end if;
      select p into replacement from jsonb_array_elements(new.parameters) p where p->>'id'=parameter->>'id';
      if replacement is null or replacement->>'dataType'<>parameter->>'dataType'
        or replacement->>'unit'<>parameter->>'unit' then
        raise exception 'Recorded parameters must be kept with the same type and unit. Add a new parameter instead.';
      end if;
    end loop;
    new.has_recorded_history := true;
  end if;
  if old.has_recorded_history and not new.has_recorded_history then
    raise exception 'Recorded-history state cannot be cleared.';
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION private.tracking_deletion_plan (
  site        uuid,
  target_kind text,
  target_id   text
)
  RETURNS jsonb
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
declare
 w public.project_tracking_workspaces;
 org uuid;
 known jsonb := '{"diesel":{"name":"Diesel Log","group":"Machinery","tables":["diesel_logs"]},"machinery":{"name":"Machinery","group":"Machinery","tables":["diesel_logs","machines"]},"employees":{"name":"Technical Employees","group":"Attendance","tables":["technical_attendance","technical_employees"]},"attendance":{"name":"Daily Attendance","group":"Attendance","tables":["technical_attendance"]},"labour":{"name":"Labour Attendance","group":"Attendance","tables":["labour_attendance"]},"materials":{"name":"Material Log","group":"Materials","tables":["material_transactions"]},"inventory":{"name":"Inventory","group":"Materials","tables":[]},"steel":{"name":"Steel Consumption","group":"Materials","tables":["material_transactions"]},"concrete":{"name":"Concrete Consumption","group":"Materials","tables":["concrete_consumption"]},"stores":{"name":"Stores","group":"Site Operations","tables":["store_usage","store_items"]},"work":{"name":"Daily Work","group":"Site Operations","tables":["work_logs","work_activities"]},"accounts":{"name":"Site Accounts","group":"Site Operations","tables":["account_entries","account_categories"]},"issues":{"name":"Reports / Issues","group":"Site Operations","tables":["site_issues"]}}'::jsonb;
 label text;
 group_ref text;
 definition uuid;
 defaults text[] := '{}';
 definitions uuid[] := '{}';
 tables text[] := '{}';
 table_name text;
 row_ids uuid[];
 row_hash text;
 predicate text;
 datasets jsonb := '{}';
 signature text;
 total integer := 0;
 details text := 'The selected item and its configuration will be permanently deleted for this site only. Erased records cannot be restored. Audit metadata is kept without recorded values.';
begin
 if auth.uid() is null or not private.is_project_admin(site) then
  raise exception 'Only an approved Super Admin can permanently delete tracking items.' using errcode='42501';
 end if;
 select organization_id into org from public.projects where id=site;
 select * into w from public.project_tracking_workspaces where id=site and organization_id=org;
 if w.id is null then raise exception 'Remove this item from the active layout before permanently deleting it.' using errcode='23514'; end if;
 if target_kind='group' then
  if not (target_id=any(w.hidden_groups)) or target_id=any(w.deleted_groups) then
   raise exception 'Remove this item from the active layout before permanently deleting it.' using errcode='23514';
  end if;
  select g->>'name' into label from jsonb_array_elements(w.tracking_groups) g where g->>'id'=target_id;
  if target_id in ('Machinery','Attendance','Materials','Site Operations') then label:=target_id; end if;
  if label is null then raise exception 'Tracking group not found for this site.' using errcode='23514'; end if;
  select coalesce(array_agg(key),'{}') into defaults from jsonb_each(known) where value->>'group'=target_id;
  select coalesce(array_agg(d.id),'{}') into definitions from public.custom_tracking_definitions d
   where d.project_id=site and d.organization_id=org and coalesce((select item->>'group' from jsonb_array_elements(w.custom_items) item where item->>'definitionId'=d.id::text),'Site Operations')=target_id;
 elsif target_kind='metric' and known ? target_id then
  label:=known->target_id->>'name'; group_ref:=known->target_id->>'group';
  if target_id=any(w.deleted_items) or group_ref=any(w.deleted_groups) or not(target_id=any(w.hidden_items) or group_ref=any(w.hidden_groups)) then
   raise exception 'Remove this item from the active layout before permanently deleting it.' using errcode='23514';
  end if;
  defaults:=array[target_id];
 elsif target_kind='metric' and target_id ~* '^custom:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
  definition:=substring(target_id from 8)::uuid;
  select name into label from public.custom_tracking_definitions where id=definition and project_id=site and organization_id=org;
  if label is null then raise exception 'Tracking metric not found for this site.' using errcode='23514'; end if;
  if exists(select 1 from jsonb_array_elements(w.custom_items) item where item->>'definitionId'=definition::text and not coalesce((item->>'hidden')::boolean,false) and not(item->>'group'=any(w.hidden_groups))) then
   raise exception 'Remove this item from the active layout before permanently deleting it.' using errcode='23514';
  end if;
  definitions:=array[definition];
 else raise exception 'Choose a tracking item belonging to this site.' using errcode='23514'; end if;
 select coalesce(array_agg(distinct t order by t),'{}') into tables from jsonb_each(known) k,
  lateral jsonb_array_elements_text(k.value->'tables') t where k.key=any(defaults);
 if cardinality(definitions)>0 then tables:=tables || array['custom_tracking_definitions','custom_tracking_entries']; end if;
 signature:=to_jsonb(w)::text || target_kind || target_id;
 foreach table_name in array tables loop
  predicate:='';
  if table_name='material_transactions' and not('materials'=any(defaults)) then predicate:=' and material=''steel'' and transaction_type=''consumed'''; end if;
  if table_name='custom_tracking_definitions' then predicate:=' and id=any($3)'; end if;
  if table_name='custom_tracking_entries' then predicate:=' and definition_id=any($3)'; end if;
  execute format('select coalesce(array_agg(id order by id),''{}''),md5(coalesce(string_agg(id::text || md5(to_jsonb(r)::text),'','' order by id),'''')) from public.%I r where project_id=$1 and organization_id=$2%s',table_name,predicate)
   into row_ids,row_hash using site,org,definitions;
  datasets:=datasets || jsonb_build_object(table_name,to_jsonb(row_ids));
  signature:=signature || table_name || row_hash;
  if table_name<>'custom_tracking_definitions' then total:=total+cardinality(row_ids); end if;
 end loop;
 if 'machinery'=any(defaults) then details:=details || ' Machinery and its diesel entries will be erased; machinery references on reports will be cleared.'; end if;
 if 'employees'=any(defaults) then details:=details || ' Technical employee details and attendance will be erased.'; end if;
 if 'stores'=any(defaults) then details:=details || ' Store items and usage will be erased; store references on reports will be cleared.'; end if;
 if 'inventory'=any(defaults) and not('materials'=any(defaults)) then details:=details || ' Inventory has no independent records. Its source Material Log records will be kept.'; end if;
 if 'steel'=any(defaults) and not('materials'=any(defaults)) then details:=details || ' Only Steel consumption entries will be erased; receipts will be kept.'; end if;
 if cardinality(defaults)>0 or target_id in ('Machinery','Attendance','Materials','Site Operations') then details:=details || ' Default templates can be added again with Load defaults, but erased data will not return.'; end if;
 return jsonb_build_object('label',label,'recordCount',total,'signature',md5(signature),'details',details,'datasets',datasets,'defaults',defaults,'definitions',definitions);
end;
$function$;

CREATE OR REPLACE FUNCTION public.permanently_delete_tracking (
  target_project_id  uuid,
  target_kind        text,
  target_id          text,
  expected_signature text,
  confirm_erase      boolean
)
  RETURNS jsonb
  LANGUAGE sql
  SET search_path TO ''
  AS $function$
 select private.permanently_delete_tracking(target_project_id,target_kind,target_id,expected_signature,confirm_erase);
$function$;

CREATE OR REPLACE FUNCTION public.preview_tracking_deletion (
  target_project_id uuid,
  target_kind       text,
  target_id         text
)
  RETURNS jsonb
  LANGUAGE sql
  SET search_path TO ''
  AS $function$
 select private.tracking_deletion_plan(target_project_id,target_kind,target_id)-'datasets'-'defaults'-'definitions';
$function$;

CREATE OR REPLACE FUNCTION public.save_tracking_metric (
  target_project_id  uuid,
  metric_id          uuid,
  metric_name        text,
  metric_description text,
  metric_parameters  jsonb,
  sidebar_group      text,
  metric_status      public.active_status DEFAULT 'active'::public.active_status
)
  RETURNS jsonb
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
declare
  organization uuid;
  definition public.custom_tracking_definitions;
  workspace public.project_tracking_workspaces;
begin
  if auth.uid() is null or not private.is_project_admin(target_project_id) then
    raise exception 'Only an approved Super Admin can configure tracking metrics.' using errcode='42501';
  end if;
  if jsonb_typeof(metric_parameters) is distinct from 'array' or jsonb_array_length(metric_parameters)=0 then
    raise exception 'Add at least one parameter.' using errcode='23514';
  end if;
  select organization_id into organization from public.projects where id=target_project_id;
  insert into public.project_tracking_workspaces(id,organization_id,project_id)
    values(target_project_id,organization,target_project_id) on conflict(id) do nothing;
  select * into workspace from public.project_tracking_workspaces where id=target_project_id for update;
  if sidebar_group=any(workspace.deleted_groups) then raise exception 'Restore the default group before adding metrics.' using errcode='23514'; end if;
  -- Serialize group configuration with placement; reject references to another site's groups.
  if sidebar_group is null or (sidebar_group not in ('Machinery','Attendance','Materials','Site Operations')
    and not exists (select 1 from jsonb_array_elements(workspace.tracking_groups) g where g->>'id'=sidebar_group)) then
    raise exception 'Choose a tracking group belonging to this site.' using errcode='23514';
  end if;
  select * into definition from public.custom_tracking_definitions where id=metric_id for update;
  if definition.id is null then
    insert into public.custom_tracking_definitions(id,organization_id,project_id,name,description,data_type,parameters,status)
    values(metric_id,organization,target_project_id,btrim(metric_name),nullif(btrim(metric_description),''),'text',metric_parameters,metric_status)
    returning * into definition;
  else
    if definition.project_id<>target_project_id or definition.organization_id<>organization then
      raise exception 'Metrics cannot move to another site.' using errcode='23514';
    end if;
    update public.custom_tracking_definitions set name=btrim(metric_name),description=nullif(btrim(metric_description),''),
      parameters=metric_parameters,status=metric_status,
      show_on_dashboard=case when metric_status='inactive' then false else show_on_dashboard end
      where id=metric_id returning * into definition;
  end if;
  update public.project_tracking_workspaces set custom_items=(
    select coalesce(jsonb_agg(item),'[]') from jsonb_array_elements(workspace.custom_items) item
    where item->>'definitionId'<>metric_id::text
  ) || jsonb_build_array(jsonb_build_object('definitionId',metric_id,'group',sidebar_group,'hidden',coalesce((
    select (item->>'hidden')::boolean from jsonb_array_elements(workspace.custom_items) item
    where item->>'definitionId'=metric_id::text
  ),false))) where id=target_project_id returning * into workspace;
  return jsonb_build_object('definition',to_jsonb(definition),'workspace',to_jsonb(workspace));
end;
$function$;

ALTER TABLE "public"."project_tracking_workspaces"
  ADD CONSTRAINT "tracking_deleted_groups_valid"
    CHECK (((deleted_groups <@ hidden_groups) AND (deleted_groups <@ ARRAY['Machinery'::text, 'Attendance'::text, 'Materials'::text, 'Site Operations'::text])));

ALTER TABLE "public"."project_tracking_workspaces"
  ADD CONSTRAINT "tracking_deleted_items_valid" CHECK ((deleted_items <@ hidden_items));

CREATE POLICY "tracking_delete_authorizations_deny" ON "private"."tracking_delete_authorizations"
  FOR ALL
  TO "authenticated"
  USING (false)
  WITH CHECK (false);

REVOKE ALL ON FUNCTION "private"."permanently_delete_tracking"(uuid, text, text, text, boolean) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "private"."permanently_delete_tracking"(uuid, text, text, text, boolean) TO "authenticated", "postgres";

REVOKE ALL ON FUNCTION "private"."tracking_deletion_plan"(uuid, text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "private"."tracking_deletion_plan"(uuid, text, text) TO "authenticated", "postgres";

REVOKE ALL ON FUNCTION "public"."permanently_delete_tracking"(uuid, text, text, text, boolean) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."permanently_delete_tracking"(uuid, text, text, text, boolean) TO "authenticated", "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."preview_tracking_deletion"(uuid, text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."preview_tracking_deletion"(uuid, text, text) TO "authenticated", "postgres", "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "private"."tracking_delete_authorizations" TO "postgres";
