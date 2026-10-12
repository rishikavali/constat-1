-- Site-owned tracking groups; existing placements and records are not rewritten.
SET local check_function_bodies = off;

ALTER TABLE "public"."project_tracking_workspaces"
  ADD COLUMN "tracking_groups" jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE "public"."project_tracking_workspaces"
  ADD COLUMN "hidden_groups" text[] NOT NULL DEFAULT '{}'::text[];

CREATE OR REPLACE FUNCTION private.validate_tracking_workspace()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY INVOKER
  SET search_path TO ''
  AS $function$
declare
  group_ids text[];
begin
  if tg_op = 'UPDATE' and (new.id <> old.id or new.project_id <> old.project_id
    or new.organization_id <> old.organization_id) then
    raise exception 'Workspace settings cannot be moved to another site.' using errcode = '23514';
  end if;
  if jsonb_typeof(new.tracking_groups) is distinct from 'array'
    or jsonb_typeof(new.custom_items) is distinct from 'array' then
    raise exception 'Groups and tracking items must be lists.' using errcode = '23514';
  end if;
  if jsonb_array_length(new.tracking_groups)>50 or exists (
    select 1 from jsonb_array_elements(new.tracking_groups) g where
      jsonb_typeof(g) is distinct from 'object'
      or jsonb_typeof(g->'id') is distinct from 'string'
      or coalesce(g->>'id','') !~ '^[a-zA-Z0-9_-]{1,80}$'
      or jsonb_typeof(g->'name') is distinct from 'string'
      or length(btrim(coalesce(g->>'name',''))) not between 1 and 100
      or (g->'description' is not null and (jsonb_typeof(g->'description')<>'string' or length(g->>'description')>2000))
      or lower(btrim(g->>'name')) in ('machinery','attendance','materials','site operations','dashboard','site settings')
      or g->>'id' in ('Machinery','Attendance','Materials','Site Operations')
  ) or jsonb_array_length(new.tracking_groups)<>(
    select count(distinct g->>'id') from jsonb_array_elements(new.tracking_groups) g
  ) or jsonb_array_length(new.tracking_groups)<>(
    select count(distinct lower(btrim(g->>'name'))) from jsonb_array_elements(new.tracking_groups) g
  ) then
    raise exception 'Choose a unique tracking group name and ID.' using errcode='23514';
  end if;
  select array['Machinery','Attendance','Materials','Site Operations']::text[] ||
    coalesce(array_agg(g->>'id'),'{}') into group_ids from jsonb_array_elements(new.tracking_groups) g;
  if cardinality(new.hidden_items)<>(select count(distinct item) from unnest(new.hidden_items) item)
    or cardinality(new.hidden_groups)<>(select count(distinct item) from unnest(new.hidden_groups) item)
    or not (new.hidden_groups <@ group_ids)
    or jsonb_array_length(new.custom_items)>200
    or jsonb_array_length(new.custom_items)<>(
      select count(distinct item->>'definitionId') from jsonb_array_elements(new.custom_items) item
    ) then
    raise exception 'Tracking items and groups cannot be duplicated or empty.' using errcode='23514';
  end if;
  if exists (select 1 from jsonb_array_elements(new.custom_items) item where
    jsonb_typeof(item) is distinct from 'object'
    or jsonb_typeof(item->'group') is distinct from 'string'
    or not coalesce(item->>'group'=any(group_ids),false)
    or coalesce(item->>'definitionId','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    or (item->'hidden' is not null and jsonb_typeof(item->'hidden')<>'boolean')
  ) then
    raise exception 'Choose a custom metric and group belonging to this site.' using errcode='23514';
  end if;
  if exists (select 1 from jsonb_array_elements(new.custom_items) item where not exists (
    select 1 from public.custom_tracking_definitions definition where definition.id=(item->>'definitionId')::uuid
    and definition.project_id=new.project_id and definition.organization_id=new.organization_id
  )) then
    raise exception 'Choose a custom metric and group belonging to this site.' using errcode='23514';
  end if;
  return new;
end;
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
  SECURITY INVOKER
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
  ADD CONSTRAINT "tracking_workspace_groups_array" CHECK ((jsonb_typeof(tracking_groups) = 'array'::text));


revoke all on function private.validate_tracking_workspace() from public, anon, authenticated;
revoke all on function public.save_tracking_metric(uuid,uuid,text,text,jsonb,text,public.active_status) from public, anon;
grant execute on function public.save_tracking_metric(uuid,uuid,text,text,jsonb,text,public.active_status) to authenticated;
