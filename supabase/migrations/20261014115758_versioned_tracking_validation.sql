-- Correct the verified parameter alias ambiguity and reject unauthorized saves before inspecting definitions.
create or replace function private.validate_versioned_entry() returns trigger language plpgsql security invoker set search_path='' as $$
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
   select coalesce(sum(case when transaction_type='received' then quantity else -quantity end),0) into balance from public.material_transactions r where r.project_id=new.project_id and replace(r.material::text,'_','-')=new.metric_id and quantity_unit=private.default_tracking_catalog()->new.metric_id->'parameters'->1->>'unit';
   select balance+coalesce(sum(case when e.field_values->>'type'='Received' then (e.field_values->>'quantity')::numeric else -(e.field_values->>'quantity')::numeric end),0) into balance from public.default_tracking_entries e where e.project_id=new.project_id and e.metric_id=new.metric_id and e.id<>new.id and exists(select 1 from jsonb_array_elements(e.definition->'parameters') p where p->>'id'='quantity' and p->>'dataType'='number' and p->>'unit'=quantity_unit) and e.field_values->>'type' in ('Received','Consumed') and coalesce(e.field_values->>'quantity','')<>'';
   if balance+(case when new.field_values->>'type'='Received' then (new.field_values->>'quantity')::numeric else -(new.field_values->>'quantity')::numeric end) < -0.000001 then raise exception 'Insufficient stock in %. Incompatible units are kept separate.',quantity_unit using errcode='23514';end if;
  end if;
 end if;
 new.created_at:=case when tg_op='UPDATE' then old.created_at else now() end;new.updated_at:=now();return new;
end $$;
