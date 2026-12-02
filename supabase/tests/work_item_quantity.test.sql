-- Disposable local-only records. The transaction rolls back every change.
\set ON_ERROR_STOP on
begin;
create function pg_temp.assert(ok boolean, message text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'FAIL: %', message; end if;
  raise notice 'PASS: %', message; end $$;
create function pg_temp.rejects_negative(command text) returns void language plpgsql as $$
declare state text; message text;
begin
  begin execute command; exception when others then
    get stacked diagnostics state = returned_sqlstate, message = message_text;
  end;
  perform pg_temp.assert(state = '23514' and message = 'Quantity executed must be 0 or greater',
    'a direct work-item write rejects -6 with the quantity message');
end $$;

select gen_random_uuid() owner, gen_random_uuid() org, gen_random_uuid() site,
  gen_random_uuid() item, gen_random_uuid() negative_row, gen_random_uuid() zero_row,
  gen_random_uuid() decimal_row \gset
insert into auth.users(id,email,raw_user_meta_data)
  values(:'owner','work-quantity-'||:'owner'||'@example.invalid','{"full_name":"Quantity fixture"}');
insert into public.organizations(id,name) values(:'org','Local quantity fixture');
insert into public.organization_memberships(organization_id,profile_id,role,status)
  values(:'org',:'owner','super_admin','approved');
insert into public.projects(id,organization_id,name,site_name,location,start_date)
  values(:'site',:'org','Quantity fixture','Fixture','Local',current_date);
select set_config('request.jwt.claims',jsonb_build_object('sub',:'owner','role','authenticated')::text,true);
\set work_fields '[{"id":"work_sheet_quantity","name":"Quantity executed","dataType":"number","unit":"running ft","required":true,"showOnDashboard":false},{"id":"work_sheet_remarks","name":"Remarks","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"work_sheet_removed","name":"Removed","dataType":"yes_no","unit":"","required":false,"showOnDashboard":false}]'
set local role authenticated;
select public.create_work_item_with_rate(:'site',:'item','Quantity QA','',:'work_fields',
  'Daily Work','active','create',null,null,'activity','running ft',0) is not null as created;

select pg_temp.rejects_negative(format(
  'insert into public.custom_tracking_entries(id,organization_id,project_id,definition_id,record_date,parameter_values) values(%L,%L,%L,%L,current_date,%L::jsonb)',
  :'negative_row',:'org',:'site',:'item','{"work_sheet_quantity":"-6","work_sheet_remarks":"","work_sheet_removed":"No"}'));
insert into public.custom_tracking_entries(id,organization_id,project_id,definition_id,record_date,parameter_values)
  values(:'zero_row',:'org',:'site',:'item',current_date,
    '{"work_sheet_quantity":"0","work_sheet_remarks":"","work_sheet_removed":"No"}');
insert into public.custom_tracking_entries(id,organization_id,project_id,definition_id,record_date,parameter_values)
  values(:'decimal_row',:'org',:'site',:'item',current_date,
    '{"work_sheet_quantity":"0.25","work_sheet_remarks":"","work_sheet_removed":"No"}');
select pg_temp.assert((select count(*) = 2 and sum((parameter_values->>'work_sheet_quantity')::numeric) = 0.25
  from public.custom_tracking_entries where definition_id = :'item'), 'zero and 0.25 save without a duplicate');
select pg_temp.rejects_negative(format(
  'update public.custom_tracking_entries set parameter_values=jsonb_set(parameter_values,''{work_sheet_quantity}'',''"-6"''::jsonb) where id=%L',
  :'decimal_row'));
select pg_temp.assert((select parameter_values->>'work_sheet_quantity' = '0.25'
  from public.custom_tracking_entries where id = :'decimal_row'), 'rejected edit preserves the original quantity');
reset role;
rollback;
