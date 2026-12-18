-- Local fixture writes in a single rollback transaction.
-- An exception aborts the transaction; no fixture data is committed on failure.
begin;
\ir fixtures/paid-workspaces.psql
select set_config('constat.test_site', p.id::text, true),
       set_config('constat.test_org', p.organization_id::text, true),
       set_config('request.jwt.claims', jsonb_build_object('sub',p.created_by,'role','authenticated')::text,true)
from public.projects p where p.name='Local QA primary site';
set local role authenticated;
do $$
declare
  site uuid := current_setting('constat.test_site')::uuid;
  org uuid := current_setting('constat.test_org')::uuid;
  material_name public.material_kind;
  receipt uuid; consumed uuid; historical uuid;
  baseline numeric; available numeric;
begin
  foreach material_name in array array['steel','cement','fine_aggregate','coarse_aggregate']::public.material_kind[] loop
    select coalesce(sum(case transaction_type when 'received' then quantity else -quantity end),0)
      into baseline from public.material_transactions where project_id=site and material=material_name;
    insert into public.material_transactions(organization_id,project_id,material,transaction_type,quantity,record_date,supplier,reference,vehicle)
      values(org,site,material_name,'received',10,current_date,'Rollback supplier','Rollback challan','Rollback vehicle') returning id into receipt;
    insert into public.material_transactions(organization_id,project_id,material,transaction_type,quantity,record_date)
      values(org,site,material_name,'consumed',3,current_date) returning id into consumed;
    if not exists(select 1 from public.material_transactions where id=consumed and supplier is null and reference is null and vehicle is null and consumption_area is null) then
      raise exception 'Consumption without receipt details failed for %',material_name;
    end if;
    select coalesce(sum(case transaction_type when 'received' then quantity else -quantity end),0)
      into available from public.material_transactions where project_id=site and material=material_name;
    if available<>baseline+7 then raise exception 'Stock calculation changed for %',material_name; end if;
    begin
      insert into public.material_transactions(organization_id,project_id,material,transaction_type,quantity,record_date)
        values(org,site,material_name,'consumed',available+1,current_date);
      raise exception 'Insufficient stock incorrectly accepted';
    exception when check_violation then null; end;
    begin
      insert into public.material_transactions(organization_id,project_id,material,transaction_type,quantity,record_date)
        values(org,site,material_name,'consumed',0,current_date);
      raise exception 'Zero quantity incorrectly accepted';
    exception when check_violation then null; end;
    begin
      insert into public.material_transactions(organization_id,project_id,material,transaction_type,quantity,record_date)
        values(org,site,material_name,'consumed',1,null);
      raise exception 'Missing date incorrectly accepted';
    exception when not_null_violation then null; end;
    -- A receipt switched to consumption retains historical receipt metadata.
    insert into public.material_transactions(organization_id,project_id,material,transaction_type,quantity,record_date,supplier,reference,vehicle)
      values(org,site,material_name,'received',1,current_date,'Historical supplier','Historical reference','Historical vehicle') returning id into historical;
    update public.material_transactions set transaction_type='consumed',notes='Edited fixture' where id=historical;
    if not exists(select 1 from public.material_transactions where id=historical and supplier='Historical supplier' and reference='Historical reference' and vehicle='Historical vehicle') then
      raise exception 'Historical receipt metadata was erased';
    end if;
    if material_name='steel' then
      update public.material_transactions set consumption_area='foundation' where id=historical;
      update public.material_transactions set transaction_type='received' where id=historical;
      if (select consumption_area from public.material_transactions where id=historical)<>'foundation' then
        raise exception 'Historical steel area was erased';
      end if;
    end if;
  end loop;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',gen_random_uuid(),'role','authenticated')::text,true);
  if exists(select 1 from public.material_transactions where project_id=site) then
    raise exception 'Unrelated identity can read site material records';
  end if;
  begin
    insert into public.material_transactions(organization_id,project_id,material,transaction_type,quantity,record_date)
      values(org,site,'cement','received',1,current_date);
    raise exception 'Unrelated identity can write site material records';
  exception when insufficient_privilege then null; end;
end $$;
rollback;
select true as passed, 'Four materials: receipts, consumption without metadata, positive quantities, required dates, insufficient stock, historical metadata and site isolation; all writes rolled back' as coverage;
