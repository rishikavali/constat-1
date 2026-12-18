-- Entire check rolls back, including fixture updates, audit rows and draft sites.
begin;
\ir fixtures/paid-workspaces.psql
create function pg_temp.assert(ok boolean, message text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'FAIL: %',message; end if; end $$;
create function pg_temp.actor(id uuid) returns void language plpgsql as $$ begin
 perform set_config('request.jwt.claim.sub',id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',id,'role','authenticated')::text,true);
end $$;
select set_config('fixture.site',id::text,true),set_config('fixture.org',organization_id::text,true),set_config('fixture.owner',created_by::text,true)
 from public.projects where name='Local QA primary site';
select set_config('fixture.other_owner',created_by::text,true) from public.projects where name='Local QA other company site';
select set_config('fixture.employee',profile_id::text,true) from public.organization_memberships
 where organization_id=current_setting('fixture.org')::uuid and role='employee' and status='approved' limit 1;
select pg_temp.assert(private.payment_mode()='test','staging Test Mode required');
create temp table before_site as select to_jsonb(p) as value from public.projects p where id=current_setting('fixture.site')::uuid;
grant select on before_site to authenticated;
select pg_temp.actor(current_setting('fixture.owner')::uuid);
set local role authenticated;
do $$ declare affected integer; site uuid:=current_setting('fixture.site')::uuid; draft uuid:=gen_random_uuid(); begin
  update public.projects set name='Rollback edit fixture',location='Rollback location',description='Rollback description' where id=site;
  get diagnostics affected=row_count; perform pg_temp.assert(affected=1,'owner edits existing writable site');
  perform pg_temp.assert((select to_jsonb(p)-array['name','location','description','updated_at','updated_by']=(select value-array['name','location','description','updated_at','updated_by'] from before_site) from public.projects p where id=site),'legacy date, name, identity, ownership and billing flags preserved');
  begin update public.projects set start_date='2030-01-01' where id=site;raise exception 'FAIL: date was editable';exception when insufficient_privilege then null;end;
  begin update public.projects set site_name='Changed' where id=site;raise exception 'FAIL: legacy name was editable';exception when insufficient_privilege then null;end;
  begin update public.projects set requires_payment=false where id=site;raise exception 'FAIL: billing flag was editable';exception when insufficient_privilege then null;end;
  begin update public.projects set name='' where id=site;raise exception 'FAIL: empty name';exception when check_violation then null;end;
  perform pg_temp.actor(current_setting('fixture.employee')::uuid);
  update public.projects set name='Forbidden employee edit' where id=site;get diagnostics affected=row_count;perform pg_temp.assert(affected=0,'employee denied');
  perform pg_temp.actor(current_setting('fixture.other_owner')::uuid);
  update public.projects set name='Forbidden cross-company edit' where id=site;get diagnostics affected=row_count;perform pg_temp.assert(affected=0,'other company denied');
  perform pg_temp.actor(current_setting('fixture.owner')::uuid);
  perform public.create_pending_paid_site(draft,current_setting('fixture.org')::uuid,'Rollback draft','Rollback draft','Fixture',date '2030-01-01','');
  perform pg_temp.assert((select start_date is null from public.projects where id=draft),'injected manual start is ignored');
  perform public.create_pending_paid_site(draft,current_setting('fixture.org')::uuid,'Rollback draft','Rollback draft','Fixture',details=>'');
  perform pg_temp.assert((select count(*)=1 from public.projects where id=draft),'retry without date keeps the same site');
  update public.projects set name='Forbidden unpaid edit' where id=draft;get diagnostics affected=row_count;perform pg_temp.assert(affected=0,'unpaid write restrictions remain');
end $$;
reset role;
rollback;
select 'PASS: owner edit, exact columns, legacy preservation, employee/company isolation, date injection, idempotency and unpaid restrictions; all temporary changes rolled back' as result;
