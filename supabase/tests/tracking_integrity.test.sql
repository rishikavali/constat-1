-- Disposable fixture only. Every record/configuration change rolls back, even on failure.
begin;
\ir fixtures/paid-workspaces.psql
create function pg_temp.assert(ok boolean, message text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'FAIL: %',message; end if; end $$;
select set_config('qa.site',p.id::text,true),set_config('qa.org',p.organization_id::text,true),set_config('qa.actor',p.created_by::text,true),
 set_config('request.jwt.claims',jsonb_build_object('sub',p.created_by,'role','authenticated')::text,true)
from public.projects p where name='Local QA primary site';
select pg_temp.assert(current_setting('qa.site',true) is not null,'disposable fixture required');
create temp table qa_preservation as select
 (select md5(string_agg(to_jsonb(e)::text,',' order by payment_id)) from public.razorpay_test_entitlement_periods e) periods,
 (select md5(string_agg(to_jsonb(s)::text,',' order by id)) from public.razorpay_test_subscriptions s) subscriptions;
-- Versioned history intentionally has no authenticated DELETE permission.
-- Exercise its database DELETE invariant using a transaction-local test helper,
-- restricted to this disposable fixture, without changing application grants.
create function pg_temp.delete_versioned(test_id uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 delete from public.default_tracking_entries
 where id=test_id and project_id=current_setting('qa.site')::uuid;
end $$;
set local role authenticated;
do $$
#variable_conflict use_column
declare site uuid:=current_setting('qa.site')::uuid; org uuid:=current_setting('qa.org')::uuid; config jsonb; id1 uuid;id2 uuid;id3 uuid;day date:='2026-10-16';
begin
 perform pg_temp.assert(not exists(select 1 from public.material_transactions where project_id=site),'fixture native stock starts empty');
 perform pg_temp.assert(not exists(select 1 from public.default_tracking_entries where project_id=site),'fixture versioned stock starts empty');
 insert into public.project_tracking_workspaces(id,organization_id,project_id) values(site,org,site) on conflict(id) do nothing;
 -- Test original catalog units without changing history.
 update public.project_tracking_workspaces set default_metric_overrides='[]' where project_id=site;
 config:=private.default_template_snapshot(site,'steel');
 insert into public.material_transactions(organization_id,project_id,material,transaction_type,record_date,quantity) values(org,site,'steel','received',day,10) returning id into id1;
 insert into public.default_tracking_entries(organization_id,project_id,metric_id,definition,record_date,field_values) values(org,site,'steel',config,day,jsonb_build_object('date',day,'type','Consumed','quantity','5')) returning id into id2;
 begin delete from public.material_transactions where id=id1; raise exception 'FAIL: deleted original receipt funding versioned use';exception when check_violation then null;end;
 begin update public.material_transactions set material='cement' where id=id1;raise exception 'FAIL: original old material bucket not checked';exception when check_violation then null;end;
 perform pg_temp.delete_versioned(id2);
 update public.material_transactions set quantity=5 where id=id1;
 insert into public.material_transactions(organization_id,project_id,material,transaction_type,record_date,quantity) values(org,site,'steel','consumed',day,5) returning id into id2;
 insert into public.default_tracking_entries(organization_id,project_id,metric_id,definition,record_date,field_values) values(org,site,'steel',config,day,jsonb_build_object('date',day,'type','Received','quantity','10')) returning id into id3;
 update public.material_transactions set quantity=10 where id=id2;
 perform pg_temp.assert((select quantity=10 from public.material_transactions where id=id2),'versioned receipt funds original consumption');
 begin perform pg_temp.delete_versioned(id3);raise exception 'FAIL: deleted versioned receipt funding original use';exception when check_violation then null;end;
 begin update public.default_tracking_entries set field_values=field_values||'{"quantity":"4"}' where id=id3;raise exception 'FAIL: versioned receipt reduction overspends';exception when check_violation then null;end;
 delete from public.material_transactions where id=id2;
 perform pg_temp.delete_versioned(id3);
 delete from public.material_transactions where id=id1;
 -- Distinct recorded units never subsidize one another.
 insert into public.material_transactions(organization_id,project_id,material,transaction_type,record_date,quantity) values(org,site,'cement','received',day,20);
 config:=private.default_template_snapshot(site,'cement');
 config:=jsonb_set(config,'{parameters}',(select jsonb_agg(case when p->>'id'='quantity' then p||'{"unit":"kg"}' else p end) from jsonb_array_elements(config->'parameters') p));
 update public.project_tracking_workspaces set default_metric_overrides=jsonb_build_array(config) where project_id=site;
 config:=private.default_template_snapshot(site,'cement');
 begin insert into public.default_tracking_entries(organization_id,project_id,metric_id,definition,record_date,field_values) values(org,site,'cement',config,day,jsonb_build_object('date',day,'type','Consumed','quantity','1'));raise exception 'FAIL: bags financed kilograms';exception when check_violation then null;end;
 insert into public.default_tracking_entries(organization_id,project_id,metric_id,definition,record_date,field_values) values(org,site,'cement',config,day,jsonb_build_object('date',day,'type','Received','quantity','10')) returning id into id1;
 insert into public.default_tracking_entries(organization_id,project_id,metric_id,definition,record_date,field_values) values(org,site,'cement',config,day,jsonb_build_object('date',day,'type','Consumed','quantity','5')) returning id into id2;
 begin perform pg_temp.delete_versioned(id1);raise exception 'FAIL: deleted kilogram receipt';exception when check_violation then null;end;
 -- Renaming alone cannot remove the original daily-count invariant.
 while exists(select 1 from public.labour_attendance where project_id=site and record_date in (day,day+1,day+2)) loop day:=day-3;end loop;
 config:=private.default_template_snapshot(site,'labour');
 config:=jsonb_set(config,'{parameters}',(select jsonb_agg(case when p->>'id'='count' then p||'{"name":"Crew count"}' else p end) from jsonb_array_elements(config->'parameters') p));
 update public.project_tracking_workspaces set default_metric_overrides=default_metric_overrides||jsonb_build_array(config) where project_id=site;
 config:=private.default_template_snapshot(site,'labour');
 insert into public.default_tracking_entries(organization_id,project_id,metric_id,definition,record_date,field_values) values(org,site,'labour',config,day,jsonb_build_object('date',day,'count','0')) returning id into id1;
 begin insert into public.default_tracking_entries(organization_id,project_id,metric_id,definition,record_date,field_values) values(org,site,'labour',config,day,jsonb_build_object('date',day,'count','10'));raise exception 'FAIL: duplicate versioned daily count';exception when unique_violation then null;end;
 begin insert into public.labour_attendance(organization_id,project_id,record_date,labour_count) values(org,site,day,10);raise exception 'FAIL: original count duplicated versioned';exception when unique_violation then null;end;
 update public.default_tracking_entries set field_values=field_values||'{"count":"10"}' where id=id1;
 insert into public.labour_attendance(organization_id,project_id,record_date,labour_count) values(org,site,day+1,10) returning id into id2;
 begin update public.default_tracking_entries set field_values=field_values||jsonb_build_object('date',day+1) where id=id1;raise exception 'FAIL: versioned edit duplicated native';exception when unique_violation then null;end;
 begin update public.labour_attendance set record_date=day where id=id2;raise exception 'FAIL: native edit duplicated versioned';exception when unique_violation then null;end;
 begin insert into public.default_tracking_entries(organization_id,project_id,metric_id,definition,record_date,field_values) values(org,site,'labour',config,day+2,jsonb_build_object('date',day+2,'count','0.5'));raise exception 'FAIL: fractional daily headcount';exception when check_violation then null;end;
 config:=jsonb_set(config,'{parameters}',(select jsonb_agg(case when p->>'id'='count' then p||'{"unit":"hours"}' else p end) from jsonb_array_elements(config->'parameters') p));
 update public.project_tracking_workspaces set default_metric_overrides=jsonb_build_array(config) where project_id=site;
 config:=private.default_template_snapshot(site,'labour');
 insert into public.default_tracking_entries(organization_id,project_id,metric_id,definition,record_date,field_values) values(org,site,'labour',config,day,jsonb_build_object('date',day,'count','10'));
 insert into public.default_tracking_entries(organization_id,project_id,metric_id,definition,record_date,field_values) values(org,site,'labour',config,day,jsonb_build_object('date',day,'count','10'));
 perform pg_temp.assert((select field_values->>'count'='10' from public.default_tracking_entries where id=id1),'original count survives semantic change');
 perform set_config('request.jwt.claims',jsonb_build_object('sub',gen_random_uuid(),'role','authenticated')::text,true);
 begin insert into public.default_tracking_entries(organization_id,project_id,metric_id,definition,record_date,field_values) values(org,site,'labour',config,day,jsonb_build_object('date',day,'count','10'));raise exception 'FAIL: cross-account entry';exception when insufficient_privilege then null;end;
end $$;
reset role;
select pg_temp.assert((select md5(string_agg(to_jsonb(e)::text,',' order by payment_id)) from public.razorpay_test_entitlement_periods e)=(select periods from qa_preservation),'paid periods preserved');
select pg_temp.assert((select md5(string_agg(to_jsonb(s)::text,',' order by id)) from public.razorpay_test_subscriptions s)=(select subscriptions from qa_preservation),'subscriptions preserved');
select 'PASS: original/versioned stock insert/update/delete, old buckets, units, compatible labour uniqueness/edits/zero, flexible semantics, authorization and billing preservation' result;
rollback;
