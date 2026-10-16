-- Preserve ledger/history. Change only lifecycle coordination and record validation.
-- Native inventory is a subtotal: compatible versioned receipts may fund native
-- consumption. The combined AFTER guard below is now the nonnegative invariant.
alter table private.material_inventory_balances drop constraint material_inventory_balances_nonnegative_check;
CREATE OR REPLACE FUNCTION private.apply_material_inventory_delta(target_organization_id uuid, target_project_id uuid, target_material material_kind, quantity_delta numeric)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  insert into private.material_inventory_balances (
    organization_id, project_id, material, available_quantity
  ) values (
    target_organization_id, target_project_id, target_material, quantity_delta
  )
  on conflict (organization_id, project_id, material)
  do update set available_quantity =
    private.material_inventory_balances.available_quantity + quantity_delta;
  -- This table tracks the native subtotal only. The AFTER trigger validates
  -- the complete stock bucket, including compatible versioned records.
end;
$function$;

create function private.lock_tracking_record_sites() returns trigger
language plpgsql security definer set search_path='' as $$
declare site uuid;
begin
 for site in select distinct id from unnest(array[
   case when tg_op<>'INSERT' then old.project_id end,
   case when tg_op<>'DELETE' then new.project_id end]) id where id is not null order by id loop
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('default-tracking:'||site::text,0));
 end loop;
 return case when tg_op='DELETE' then old else new end;
end $$;
revoke all on function private.lock_tracking_record_sites() from public,anon,authenticated,service_role;
create trigger a_tracking_record_lock before insert or update or delete on public.material_transactions
 for each row execute function private.lock_tracking_record_sites();
create trigger a_tracking_record_lock before insert or update or delete on public.default_tracking_entries
 for each row execute function private.lock_tracking_record_sites();
create trigger a_tracking_record_lock before insert or update or delete on public.labour_attendance
 for each row execute function private.lock_tracking_record_sites();

create function private.material_stock_bucket(row_data jsonb, versioned boolean) returns jsonb
language sql immutable set search_path='' as $$
 select case when versioned then
  (select jsonb_build_object('site',row_data->>'project_id','metric',row_data->>'metric_id','unit',p->>'unit')
   from jsonb_array_elements(row_data->'definition'->'parameters') p
   where row_data->>'metric_id' in ('steel','cement','fine-aggregate','coarse-aggregate')
    and p->>'id'='quantity' and p->>'dataType'='number'
    and exists(select 1 from jsonb_array_elements(row_data->'definition'->'parameters') t where t->>'id'='type' and t->>'dataType'='text')
   limit 1)
 else (select jsonb_build_object('site',row_data->>'project_id','metric',replace(row_data->>'material','_','-'),'unit',p->>'unit')
  from jsonb_array_elements(private.default_tracking_catalog()->replace(row_data->>'material','_','-')->'parameters') p where p->>'id'='quantity') end;
$$;
revoke all on function private.material_stock_bucket(jsonb,boolean) from public,anon,authenticated,service_role;

create function private.assert_combined_stock(bucket jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare balance numeric; site uuid:=(bucket->>'site')::uuid; metric text:=bucket->>'metric'; unit_name text:=bucket->>'unit';
begin
 if bucket is null then return; end if;
 -- All writers hold this lock before changing data. VOLATILE PL/pgSQL queries
 -- get a fresh READ COMMITTED snapshot after a waiting writer acquires it.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('default-tracking:'||site::text,0));
 select coalesce(sum(case when r.transaction_type='received' then r.quantity else -r.quantity end),0) into balance
 from public.material_transactions r where r.project_id=site and replace(r.material::text,'_','-')=metric
 and exists(select 1 from jsonb_array_elements(private.default_tracking_catalog()->metric->'parameters') p where p->>'id'='quantity' and p->>'unit'=unit_name);
 select balance+coalesce(sum(case when e.field_values->>'type'='Received' then (e.field_values->>'quantity')::numeric else -(e.field_values->>'quantity')::numeric end),0) into balance
 from public.default_tracking_entries e where e.project_id=site and e.metric_id=metric
 and private.material_stock_bucket(to_jsonb(e),true)=bucket
 and e.field_values->>'type' in ('Received','Consumed') and coalesce(e.field_values->>'quantity','')<>'';
 if balance < -0.000001 then raise exception 'Insufficient stock in %. Incompatible units are kept separate.',unit_name using errcode='23514'; end if;
end $$;
revoke all on function private.assert_combined_stock(jsonb) from public,anon,authenticated,service_role;

create or replace function private.validate_combined_material_stock() returns trigger
language plpgsql security definer set search_path='' as $$
declare previous jsonb; current_bucket jsonb;
begin
 if tg_op<>'INSERT' then previous:=private.material_stock_bucket(to_jsonb(old),tg_table_name='default_tracking_entries'); end if;
 if tg_op<>'DELETE' then current_bucket:=private.material_stock_bucket(to_jsonb(new),tg_table_name='default_tracking_entries'); end if;
 perform private.assert_combined_stock(previous);
 if current_bucket is distinct from previous then perform private.assert_combined_stock(current_bucket); end if;
 return case when tg_op='DELETE' then old else new end;
end $$;
revoke all on function private.validate_combined_material_stock() from public,anon,authenticated,service_role;
drop trigger z_combined_material_stock on public.material_transactions;
create trigger z_combined_material_stock after insert or update or delete on public.material_transactions
 for each row execute function private.validate_combined_material_stock();
create trigger z_combined_material_stock after insert or update or delete on public.default_tracking_entries
 for each row execute function private.validate_combined_material_stock();
CREATE OR REPLACE FUNCTION private.validate_versioned_entry()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare config jsonb;p jsonb;pair record;val text;quantity_unit text;balance numeric;begin
 if auth.uid() is null or not private.can_access_project(new.project_id) or (new.metric_id in ('machinery','employees','non-technical-employees') and not private.is_project_admin(new.project_id)) then raise exception 'Entry access denied.' using errcode='42501';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('default-tracking:'||new.project_id::text,0));
 if tg_op='UPDATE' then
  if new.project_id<>old.project_id or new.organization_id<>old.organization_id or new.metric_id<>old.metric_id or new.definition<>old.definition or new.id<>old.id then raise exception 'Historical identity and configuration cannot change.' using errcode='23514';end if;
  config:=old.definition;
 else
  config:=private.default_template_snapshot(new.project_id,new.metric_id);
  if new.definition<>config then raise exception 'The configuration changed. Reopen the entry form.' using errcode='23514';end if;
 end if;
 if jsonb_typeof(new.field_values)<>'object' or (select count(*) from jsonb_each(new.field_values))>50 then raise exception 'Provide an object with up to 50 fields.' using errcode='23514';end if;
 for pair in select * from jsonb_each(new.field_values) loop
  select value into p from jsonb_array_elements(config->'parameters') where value->>'id'=pair.key;
  if p is null or jsonb_typeof(pair.value)<>'string' or length(pair.value#>>'{}')>2000 then raise exception 'Unknown or invalid field value.' using errcode='23514';end if;
  val:=btrim(pair.value#>>'{}');
  if val<>'' then
   begin
    if p->>'dataType'='number' and (val !~ '^[-+]?([0-9]+([.][0-9]*)?|[.][0-9]+)([eE][-+]?[0-9]+)?$' or abs(val::numeric)>1000000000000) then raise exception 'Invalid number';end if;
    if p->>'dataType'='yes_no' and val not in ('Yes','No') then raise exception 'Invalid yes/no';end if;
    if p->>'dataType'='date' and (val !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or to_char(val::date,'YYYY-MM-DD')<>val) then raise exception 'Invalid date';end if;
   exception when others then raise exception 'Invalid value for %.',p->>'name' using errcode='23514';end;
  end if;
 end loop;
 for p in select value from jsonb_array_elements(config->'parameters') where value->>'required'='true' loop
  if new.metric_id in ('steel','cement','fine-aggregate','coarse-aggregate') and new.field_values->>'type'='Consumed' and p->>'id' in ('supplier','reference','vehicle') then continue;end if;
  if length(btrim(coalesce(new.field_values->>(p->>'id'),'')))=0 then raise exception '% is required.',p->>'name' using errcode='23514';end if;
 end loop;
 -- The record's filter day is metadata, not an editable identity. If Date is removed,
 -- retain an edit's original day or use the calendar day of creation in India.
 if exists(select 1 from jsonb_array_elements(config->'parameters') p where p->>'id'='date' and p->>'dataType'='date') and coalesce(new.field_values->>'date','')<>'' then new.record_date:=(new.field_values->>'date')::date;
 else new.record_date:=case when tg_op='UPDATE' then old.record_date else (now() at time zone 'Asia/Kolkata')::date end;end if;
 if new.metric_id in ('steel','cement','fine-aggregate','coarse-aggregate') then
  select p->>'unit' into quantity_unit from jsonb_array_elements(config->'parameters') p where p->>'id'='quantity' and p->>'dataType'='number';
  if quantity_unit is not null and exists(select 1 from jsonb_array_elements(config->'parameters') p where p->>'id'='type' and p->>'dataType'='text') and coalesce(new.field_values->>'quantity','')<>'' then
   if (new.field_values->>'quantity')::numeric<=0 then raise exception 'Quantity must be positive when stock calculation is enabled.' using errcode='23514';end if;
   if new.field_values->>'type' not in ('Received','Consumed') then raise exception 'Choose Received or Consumed for stock calculation.' using errcode='23514';end if;
   -- Stock is checked by the shared AFTER trigger, including the old bucket.

  end if;
 end if;
 new.created_at:=case when tg_op='UPDATE' then old.created_at else now() end;new.updated_at:=now();return new;
end $function$;

-- Compatibility follows stable field IDs/types/units, never display names.
create function private.daily_labour_compatible(definition jsonb) returns boolean
language sql immutable set search_path='' as $$
 select exists(select 1 from jsonb_array_elements(definition->'parameters') p where p->>'id'='count' and p->>'dataType'='number' and p->>'unit'='people')
 and exists(select 1 from jsonb_array_elements(definition->'parameters') p where p->>'id'='date' and p->>'dataType'='date' and coalesce(p->>'unit','')='');
$$;
revoke all on function private.daily_labour_compatible(jsonb) from public,anon,authenticated,service_role;
create function private.validate_daily_labour_count() returns trigger
language plpgsql security definer set search_path='' as $$
declare total integer; value numeric;
begin
 if tg_table_name='default_tracking_entries' then
  if new.metric_id<>'labour' or not private.daily_labour_compatible(new.definition) or coalesce(new.field_values->>'count','')='' then return new; end if;
  value:=(new.field_values->>'count')::numeric;
  if value<0 or value>100000 or trunc(value)<>value then raise exception 'Daily labour count must be a whole number from 0 to 100000.' using errcode='23514'; end if;
 end if;
 select count(*) into total from (
  select id from public.labour_attendance where project_id=new.project_id and record_date=new.record_date
  union all
  select id from public.default_tracking_entries where project_id=new.project_id and record_date=new.record_date
   and metric_id='labour' and private.daily_labour_compatible(definition) and coalesce(field_values->>'count','')<>''
 ) entries;
 if total>1 then raise exception 'Labour count already exists for this site and date. Edit the existing count.' using errcode='23505'; end if;
 return new;
end $$;
revoke all on function private.validate_daily_labour_count() from public,anon,authenticated,service_role;
create trigger z_daily_labour_count after insert or update on public.labour_attendance
 for each row execute function private.validate_daily_labour_count();
create trigger z_daily_labour_count after insert or update on public.default_tracking_entries
 for each row execute function private.validate_daily_labour_count();

CREATE OR REPLACE FUNCTION public.begin_site_subscription_hold(target_project uuid, actor uuid, action text, facts jsonb, expected_generation uuid DEFAULT NULL::uuid)
 RETURNS site_subscription_holds
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare p public.projects%rowtype; h public.site_subscription_holds%rowtype; l record; cancellation text; mode text:=private.payment_mode();
  ending timestamptz; starting timestamptz; charging timestamptz; verified boolean;
begin
  select * into p from public.projects where id=target_project;
  perform 1 from public.organizations where id=p.organization_id and status='active' for update;
  if not found then raise exception 'Company unavailable.' using errcode='42501'; end if;
  if action<>'expire' and not exists(select 1 from public.organization_memberships m where m.organization_id=p.organization_id
    and m.profile_id=actor and m.role='super_admin' and m.status='approved') then
    raise exception 'Company Super Admin required.' using errcode='42501'; end if;
  select * into p from public.projects where id=target_project for update;
  select * into h from public.site_subscription_holds where project_id=p.id for update;
  if h.project_id is not null and h.payment_mode<>mode then raise exception 'Billing mode changed.'; end if;
  if action='expire' then
    if h.project_id is null or h.generation is distinct from expected_generation or p.status<>'completed'
      or h.phase not in ('pausing','paused','resuming','ending') or h.period_end>now() then return null; end if;
  elsif action='complete' then
    if h.project_id is not null and p.status='completed' then return h; end if;
    if h.project_id is not null and h.phase not in ('active','ended') then raise exception 'Billing operation still pending.'; end if;
    if p.status='completed' then raise exception 'Existing completion uses the earlier cancellation policy.'; end if;
    execute format('select * from public.razorpay_%s_subscriptions where organization_id=$1 and $2=any(project_ids) and superseded_at is null',mode)
      into l using p.organization_id,p.id;
    if l.id is null or l.project_ids<>array[p.id] or l.subscription_id is null or facts->>'subscription' is distinct from l.subscription_id
      or facts->>'link' is distinct from l.id::text or facts->>'mode' is distinct from mode or facts->>'status' is distinct from 'active' then
      raise exception 'Site subscription binding mismatch.' using errcode='22023'; end if;
    execute format('select cancellation_state from public.razorpay_%s_subscription_management where link_id=$1',mode) into cancellation using l.id;
    if coalesce(cancellation,'none')<>'none' then raise exception 'A prior cancellation cannot be undone by pausing.'; end if;
    if facts->>'checked' is null or (facts->>'checked')::timestamptz<now()-interval '30 seconds' or (facts->>'checked')::timestamptz>now()+interval '5 seconds' then raise exception 'Fresh provider evidence required.'; end if;
    starting:=(facts->>'start')::timestamptz; ending:=(facts->>'end')::timestamptz; charging:=(facts->>'charge')::timestamptz;
    if starting is null or ending is null or charging is null or starting>now() or ending<=now() or charging<>ending then
      raise exception 'The current provider cycle must be verified before completion.'; end if;
    -- A genuine, current paid invoice must match the provider cycle. Never infer
    -- paid access from active/paused status or a mandate authorization.
    execute format('select exists(select 1 from public.razorpay_%s_entitlement_periods where link_id=$1 and period_start=$2 and period_end=$3 and private.paid_period_refund_eligible(private.payment_mode(),payment_id))',mode)
      into verified using l.id,starting,ending;
    if not verified then raise exception 'A matching verified paid period is required.'; end if;
    insert into public.site_subscription_holds(project_id,organization_id,payment_mode,link_id,subscription_id,phase,
      period_start,period_end,next_charge_at,paid_count,actor)
    values(p.id,p.organization_id,mode,l.id,l.subscription_id,'pausing',starting,ending,charging,(facts->>'paidCount')::integer,actor)
    on conflict(project_id) do update set generation=gen_random_uuid(),operation_id=gen_random_uuid(),dispatched=false,
      phase='pausing',link_id=excluded.link_id,subscription_id=excluded.subscription_id,payment_mode=excluded.payment_mode,
      period_start=excluded.period_start,period_end=excluded.period_end,next_charge_at=excluded.next_charge_at,
      paid_count=excluded.paid_count,actor=excluded.actor,last_error=null,updated_at=now()
    returning * into h;
    insert into public.project_completions(project_id,organization_id,completed_by,renewal_stops_at,subscription_id,payment_mode)
    values(p.id,p.organization_id,actor,ending,l.subscription_id,mode)
    on conflict(project_id) do update set completed_by=excluded.completed_by,completed_at=now(),renewal_stops_at=excluded.renewal_stops_at,
      subscription_id=excluded.subscription_id,payment_mode=excluded.payment_mode,reopened_at=null,reopened_by=null;
    update public.projects set status='completed' where id=p.id;
    return h;
  elsif action='reopen' then
    if h.project_id is null then return null; end if;
    if h.phase='active' and p.status='active' then return h; end if;
    if h.phase in ('ending','ended','pausing') or (h.phase='resuming' and (h.dispatched or h.period_end>now())) then return h; end if;
    if h.phase not in ('paused','resuming') or p.status<>'completed' then raise exception 'Completion state changed. Refresh and retry.'; end if;
    if h.period_end>now() and not private.billing_project_covered(p.id) then
      raise exception 'No eligible current paid access. Review the separate payment restriction.'; end if;
  else raise exception 'Invalid lifecycle action.' using errcode='22023';
  end if;
  if h.phase in ('pausing','ending') or (h.phase='resuming' and h.dispatched) then return h; end if;
  update public.site_subscription_holds set phase=case when period_end<=now() then 'ending' else 'resuming' end,
    operation_id=gen_random_uuid(),dispatched=false,last_error=null,actor=case when action='expire' then h.actor else begin_site_subscription_hold.actor end,updated_at=now()
    where project_id=p.id returning * into h;
  return h;
end $function$;
CREATE OR REPLACE FUNCTION public.finish_site_subscription_hold(target_project uuid, operation uuid, facts jsonb, checked timestamp with time zone)
 RETURNS site_subscription_holds
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare h public.site_subscription_holds%rowtype; p public.projects%rowtype;
begin
  select * into p from public.projects where id=target_project for update;
  select * into h from public.site_subscription_holds where project_id=p.id for update;
  if h.project_id is null or h.operation_id is distinct from operation or not h.dispatched then raise exception 'Stale lifecycle operation.'; end if;
  if checked is null or checked<now()-interval '30 seconds' or checked>now()+interval '5 seconds'
    or facts->>'subscription' is distinct from h.subscription_id or h.payment_mode<>private.payment_mode() then raise exception 'Fresh provider confirmation required.'; end if;
  if h.phase in ('paused','active','ended') then return h; end if;
  if p.status<>'completed' then raise exception 'Completion state changed.'; end if;
  -- Late confirmation of an already dispatched resume releases the lifecycle
  -- mutex; it never grants paid time. Entitlement guards still decide access.
  if h.phase='resuming' and h.period_end<=now() then
    if facts->>'status' in ('cancelled','completed','expired') then
      update public.site_subscription_holds set phase='ended',last_error=null,updated_at=now() where project_id=p.id returning * into h;
      return h;
    end if;
    if facts->>'status'='active' and (
      ((facts->>'start')::timestamptz=h.period_start and (facts->>'end')::timestamptz=h.period_end and (facts->>'paidCount')::integer=h.paid_count and (facts->>'charge')::timestamptz=h.next_charge_at)
      or ((facts->>'start')::timestamptz>=h.period_end and (facts->>'end')::timestamptz>(facts->>'start')::timestamptz and (facts->>'paidCount')::integer>h.paid_count and (facts->>'charge')::timestamptz=(facts->>'end')::timestamptz)
    ) then
      update public.site_subscription_holds set phase='active',last_error=null,updated_at=now() where project_id=p.id returning * into h;
      update public.project_completions set reopened_at=now(),reopened_by=h.actor where project_id=p.id;
      update public.projects set status='active' where id=p.id;
      return h;
    end if;
    raise exception 'Resume outcome remains uncertain. No further billing request was sent.';
  end if;
  if h.phase='ending' then
    if facts->>'status' is null or facts->>'status' not in ('cancelled','completed','expired') or h.period_end>now() then raise exception 'Subscription ending is not confirmed.'; end if;
  else
    if (facts->>'start')::timestamptz is distinct from h.period_start or (facts->>'end')::timestamptz is distinct from h.period_end
      or (facts->>'paidCount')::integer is distinct from h.paid_count then raise exception 'Provider cycle changed. No access was restored.'; end if;
    if h.phase='pausing' and (facts->>'status' is distinct from 'paused' or facts->>'charge' is not null) then raise exception 'Billing pause is not confirmed.'; end if;
    if h.phase='resuming' and (h.period_end<=now() or not private.billing_project_covered(p.id) or facts->>'status' is distinct from 'active' or (facts->>'charge')::timestamptz is distinct from h.next_charge_at) then
      raise exception 'Original billing schedule was not restored.'; end if;
  end if;
  update public.site_subscription_holds set phase=case h.phase when 'pausing' then 'paused' when 'resuming' then 'active' else 'ended' end,
    last_error=null,updated_at=now() where project_id=p.id returning * into h;
  if h.phase='active' then
    update public.project_completions set reopened_at=now(),reopened_by=h.actor where project_id=p.id;
    update public.projects set status='active' where id=p.id;
  end if;
  return h;
end $function$;

create or replace function public.due_site_subscription_holds() returns setof public.site_subscription_holds
language sql stable security definer set search_path='' as $$
 select h.* from public.site_subscription_holds h join public.projects p on p.id=h.project_id
 where p.status='completed' and h.payment_mode=private.payment_mode()
 and h.phase in ('pausing','paused','resuming','ending') and h.period_end<=now()
 order by h.updated_at,h.project_id limit 10;
$$;
-- Existing service-role-only grants on replaced lifecycle functions are retained.

create or replace function public.dispatch_site_subscription_hold(target_project uuid, operation uuid) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 update public.site_subscription_holds set dispatched=true,last_error=null,updated_at=now()
 where project_id=target_project and operation_id=operation and not dispatched
 and phase in ('pausing','resuming','ending') and (phase<>'resuming' or period_end>clock_timestamp());
 return found;
end $$;
