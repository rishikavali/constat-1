-- Run as one transaction against the existing isolated Test Mode fixtures.
-- With psql use -v ON_ERROR_STOP=1 in a dedicated connection: failure closes
-- the connection and rolls back. No provider API or payment write is used.
begin;
\ir fixtures/paid-workspaces.psql
create function pg_temp.assert(ok boolean, message text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'FAIL: %',message; end if; end $$;
select set_config('fixture.site',id::text,true),set_config('fixture.org',organization_id::text,true),
  set_config('fixture.owner',created_by::text,true) from public.projects where name='Local QA primary site';
select set_config('fixture.other',id::text,true),set_config('fixture.other_owner',created_by::text,true)
  from public.projects where name='Local QA other company site';
select pg_temp.assert(private.payment_mode()='test','Test Mode required');
select pg_temp.assert(current_setting('fixture.site',true) is not null and current_setting('fixture.other',true) is not null,'isolated fixtures required');
select pg_temp.assert((select status='active' and requires_payment from public.projects where id=current_setting('fixture.site')::uuid)
  and not exists(select 1 from public.project_completions where project_id=current_setting('fixture.site')::uuid),'fixture must be an active, uncompleted paid site');
select pg_temp.assert(private.billing_project_covered(current_setting('fixture.site')::uuid),'unexpired fixture required');
create function pg_temp.billing_snapshot() returns jsonb language sql as $$
  select jsonb_build_object(
    'subscriptions',(select md5(string_agg(to_jsonb(t)::text,',' order by id)) from public.razorpay_test_subscriptions t),
    'periods',(select md5(string_agg(to_jsonb(t)::text,',' order by payment_id)) from public.razorpay_test_entitlement_periods t),
    'management',(select md5(string_agg(to_jsonb(t)::text,',' order by link_id)) from public.razorpay_test_subscription_management t));
$$;
create temp table renewal_before as select pg_temp.billing_snapshot() billing,
  (select to_jsonb(p) from public.projects p where id=current_setting('fixture.other')::uuid) other_site;
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('fixture.owner'),'role','authenticated')::text,true);
set local role authenticated;
do $$ declare site uuid:=current_setting('fixture.site')::uuid; r uuid; d date:=date '2001-01-01'; begin
  while exists(select 1 from public.labour_attendance where project_id=site and record_date=d) loop d:=d+1; end loop;
  insert into public.project_tracking_workspaces(id,organization_id,project_id) values(site,current_setting('fixture.org')::uuid,site) on conflict(project_id) do nothing;
  insert into public.labour_attendance(project_id,organization_id,record_date,labour_count)
    values(site,current_setting('fixture.org')::uuid,d,0) returning id into r;
  perform set_config('fixture.record',r::text,true);
  insert into storage.objects(bucket_id,name,owner_id) values('constat-private-media',current_setting('fixture.org')||'/'||site||'/issues/'||r||'/photo.jpg',auth.uid()::text);
  begin
    perform public.reopen_completed_site(site,auth.uid());
    raise exception 'FAIL: browser can call service-only reopen';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
create temp table renewal_history as select
  (select to_jsonb(w) from public.project_tracking_workspaces w where project_id=current_setting('fixture.site')::uuid) configuration,
  (select to_jsonb(r) from public.labour_attendance r where id=current_setting('fixture.record')::uuid) record;
-- Mock already-confirmed provider cancellation; do not cancel a real mandate.
create function pg_temp.complete_fixture() returns void language plpgsql as $$
declare site uuid:=current_setting('fixture.site')::uuid; l public.razorpay_test_subscriptions%rowtype; begin
  select * into l from public.razorpay_test_subscriptions where site=any(project_ids) and superseded_at is null;
  perform public.finish_site_completion(site,current_setting('fixture.owner')::uuid,
    jsonb_build_object('mode','test','outcome','ended','status','cancelled','link',l.id,'subscription',l.subscription_id,'effective',now()-interval '1 day'),now());
end $$;
set local role service_role;
select pg_temp.complete_fixture();
reset role;
set local role authenticated;
do $$ declare s jsonb:=public.project_renewal_status(current_setting('fixture.site')::uuid); begin
  perform pg_temp.assert(s->>'access'='completed' and not (s->>'canTrack')::boolean,'completion is immediately read-only');
  perform pg_temp.assert((s->>'periodEnd')::timestamptz>now() and not (s->>'renewalNeeded')::boolean,'preview reuses verified period');
  perform set_config('fixture.paid_end',s->>'periodEnd',true);
end $$;
reset role;
set local role service_role;
do $$ declare site uuid:=current_setting('fixture.site')::uuid; a jsonb; b jsonb; stamp timestamptz; begin
  begin
    perform public.reopen_completed_site(site,current_setting('fixture.other_owner')::uuid);
    raise exception 'FAIL: other company reopened site';
  exception when insufficient_privilege then null; end;
  a:=public.reopen_completed_site(site,current_setting('fixture.owner')::uuid);
  select reopened_at into stamp from public.project_completions where project_id=site;
  b:=public.reopen_completed_site(site,current_setting('fixture.owner')::uuid);
  perform pg_temp.assert(a=b and (a->>'canTrack')::boolean and (a->>'reopened')::boolean,'duplicate reopen returns same state');
  perform pg_temp.assert(a->>'projectId'=site::text and a->>'periodEnd'=current_setting('fixture.paid_end'),'same site and exact existing expiry');
  perform pg_temp.assert((select reopened_at=stamp from public.project_completions where project_id=site),'duplicate did not change receipt');
end $$;
reset role;
set local role authenticated;
select pg_temp.assert(public.project_billing_access_status(current_setting('fixture.site')::uuid)='covered','paid reopened access');
-- An unchanged zero can be edited while the original paid period is valid.
update public.labour_attendance set labour_count=0 where id=current_setting('fixture.record')::uuid;
reset role;
-- Simulate expiry without changing any ledger or provider record. Only this
-- fixture is affected; both function replacements roll back with the test.
do $$ declare definition text; begin
  select pg_get_functiondef('private.billing_project_covered(uuid)'::regprocedure) into definition;
  if position('select exists(' in definition)=0 then raise exception 'Review coverage mock'; end if;
  execute replace(definition,'select exists(',format('select target_project_id<>%L::uuid and exists(',current_setting('fixture.site')));
  select pg_get_functiondef('private.site_renewal_details(uuid)'::regprocedure) into definition;
  if position('writable:=not payment_required or paid_end is not null;' in definition)=0 then raise exception 'Review expiry mock'; end if;
  execute replace(definition,'writable:=not payment_required or paid_end is not null;',
    format('if target=%L::uuid then paid_end:=null; end if; writable:=not payment_required or paid_end is not null;',current_setting('fixture.site')));
end $$;
set local role authenticated;
do $$ declare site uuid:=current_setting('fixture.site')::uuid; r uuid:=current_setting('fixture.record')::uuid; s jsonb:=public.project_renewal_status(site); begin
  perform pg_temp.assert(s->>'access'='history' and (s->>'renewalNeeded')::boolean and not (s->>'canTrack')::boolean,'expiry retains read-only history');
  perform pg_temp.assert((select status='active' from public.projects where id=site),'expiry does not complete construction');
  perform pg_temp.assert(exists(select 1 from public.labour_attendance where id=r and labour_count=0 and tracking_definition is not null),'history and original configuration still readable');
  perform pg_temp.assert(exists(select 1 from storage.objects where name=current_setting('fixture.org')||'/'||site||'/issues/'||r||'/photo.jpg'),'historical attachment still readable');
  perform pg_temp.assert(not private.media_site_writable(current_setting('fixture.org')||'/'||site||'/issues/'||r||'/photo.jpg'),'no expired attachment writes');
  begin
    update public.labour_attendance set labour_count=1 where id=r;
    raise exception 'FAIL: expired update accepted';
  exception when insufficient_privilege then null; end;
  begin
    delete from public.labour_attendance where id=r;
    raise exception 'FAIL: expired delete accepted';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.labour_attendance(project_id,organization_id,record_date,labour_count) values(site,current_setting('fixture.org')::uuid,date '2000-01-01',1);
    raise exception 'FAIL: expired insert accepted';
  exception when insufficient_privilege then null; end;
  begin
    perform public.save_web_technical_attendance_day(site,current_date,repeat('0',64),gen_random_uuid(),'[]');
    raise exception 'FAIL: expired attendance RPC accepted';
  exception when insufficient_privilege or check_violation then null; end;
  update public.project_tracking_workspaces set hidden_items=hidden_items where project_id=site;
  if found then raise exception 'FAIL: expired configuration update accepted'; end if;
end $$;
reset role;
-- Re-completion still uses the existing provider-confirmed path; renewing an
-- already-expired completion does not grant access or lose either receipt.
set local role service_role;
select pg_temp.complete_fixture();
do $$ declare s jsonb:=public.reopen_completed_site(current_setting('fixture.site')::uuid,current_setting('fixture.owner')::uuid); begin
  perform pg_temp.assert((s->>'reopened')::boolean and not (s->>'canTrack')::boolean and (s->>'renewalNeeded')::boolean,'expired reopen requires payment');
end $$;
reset role;
select pg_temp.assert((select count(*) from public.project_completions where project_id=current_setting('fixture.site')::uuid)=1,'one current lifecycle receipt');
select pg_temp.assert((select count(*) from public.audit_events where table_name='project_completions' and project_id=current_setting('fixture.site')::uuid)>=4,'prior lifecycle receipts audited');
select pg_temp.assert(pg_temp.billing_snapshot()=(select billing from renewal_before),'no subscription, management or entitlement record changed');
select pg_temp.assert((select to_jsonb(p) from public.projects p where id=current_setting('fixture.other')::uuid)=(select other_site from renewal_before),'other site unchanged');
select pg_temp.assert(private.billing_project_covered(current_setting('fixture.other')::uuid),'other site coverage unchanged');
select pg_temp.assert((select to_jsonb(w) from public.project_tracking_workspaces w where project_id=current_setting('fixture.site')::uuid)=(select configuration from renewal_history),'configuration versions unchanged');
select pg_temp.assert((select to_jsonb(r)-'updated_at'-'updated_by' from public.labour_attendance r where id=current_setting('fixture.record')::uuid)=(select record-'updated_at'-'updated_by' from renewal_history),'historical values unchanged');
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('fixture.other_owner'),'role','authenticated')::text,true);
set local role authenticated;
do $$ begin
  begin
    perform public.project_renewal_status(current_setting('fixture.site')::uuid);
    raise exception 'FAIL: cross-company renewal metadata exposed';
  exception when insufficient_privilege then null; end;
end $$;
select pg_temp.assert(not private.can_access_project(current_setting('fixture.site')::uuid),'historical access remains isolated');
select pg_temp.assert(not exists(select 1 from public.labour_attendance where id=current_setting('fixture.record')::uuid),'record remains isolated');
reset role;
select 'PASS: paid/expired reopening, idempotency, original expiry, blocked writes, preserved history, auditing and isolation; all changes roll back' result;
rollback;
