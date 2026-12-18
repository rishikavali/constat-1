-- Disposable local paid fixture with synthetic provider evidence.
-- All records, status changes and the expiry simulation roll back together.
begin;
\ir fixtures/paid-workspaces.psql
create function pg_temp.assert(ok boolean, message text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'FAIL: %',message; end if; end $$;
select set_config('fixture.site',id::text,true),set_config('fixture.org',organization_id::text,true),
  set_config('fixture.owner',created_by::text,true) from public.projects where name='Local QA primary site';
select set_config('fixture.other',id::text,true),set_config('fixture.other_owner',created_by::text,true)
  from public.projects where name='Local QA other company site';
select pg_temp.assert(current_setting('fixture.site',true) is not null,'existing isolated site is required');
create temp table completion_before(configuration jsonb);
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
    update public.projects set status='completed' where id=site;
    raise exception 'FAIL: direct completion accepted';
  exception when insufficient_privilege then null; end;
  begin
    perform public.finish_site_completion(site,auth.uid(),'{}',now());
    raise exception 'FAIL: browser can forge completion evidence';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
insert into completion_before select to_jsonb(w) from public.project_tracking_workspaces w where project_id=current_setting('fixture.site')::uuid;
-- Expiry mock: the isolated fixture no longer has paid coverage. No entitlement
-- or payment row is changed. Existing grants and all other sites stay intact.
do $$ declare definition text; begin
  select pg_get_functiondef('private.billing_project_covered(uuid)'::regprocedure) into definition;
  definition:=replace(definition,'select exists(',format('select target_project_id<>%L::uuid and exists(',current_setting('fixture.site')));
  execute definition;
end $$;
select pg_temp.assert(not private.billing_project_covered(current_setting('fixture.site')::uuid),'expiry mock has no paid coverage');
set local role service_role;
do $$ declare site uuid:=current_setting('fixture.site')::uuid; l public.razorpay_test_subscriptions%rowtype; facts jsonb; result public.project_completions; begin
  select * into l from public.razorpay_test_subscriptions where site=any(project_ids) and superseded_at is null;
  facts:=jsonb_build_object('mode','test','outcome','ended','status','cancelled','link',l.id,'subscription',l.subscription_id,'effective',now()-interval '1 day');
  begin
    perform public.finish_site_completion(site,current_setting('fixture.other_owner')::uuid,facts,now());
    raise exception 'FAIL: other company owner completed site';
  exception when insufficient_privilege then null; end;
  begin
    perform public.finish_site_completion(site,current_setting('fixture.owner')::uuid,facts||'{"status":"active"}',now());
    raise exception 'FAIL: unconfirmed cancellation accepted';
  exception when invalid_parameter_value then null; end;
  select * into result from public.finish_site_completion(site,current_setting('fixture.owner')::uuid,facts,now());
  perform pg_temp.assert(result.project_id=site,'completion saved');
  perform public.finish_site_completion(site,current_setting('fixture.owner')::uuid,facts,now());
end $$;
reset role;
set local role authenticated;
do $$ declare site uuid:=current_setting('fixture.site')::uuid; r uuid:=current_setting('fixture.record')::uuid; begin
  perform pg_temp.assert(public.project_billing_access_status(site)='completed','historical gate after expiry');
  perform pg_temp.assert(private.can_access_project(site),'historical RLS after expiry');
  perform pg_temp.assert(exists(select 1 from public.labour_attendance where id=r and labour_count=0 and tracking_definition is not null),'original record and configuration remain readable');
  perform pg_temp.assert(private.can_access_media_object(current_setting('fixture.org')||'/'||site||'/issues/'||r||'/photo.jpg'),'historical attachment reads');
  perform pg_temp.assert(exists(select 1 from storage.objects where bucket_id='constat-private-media' and name=current_setting('fixture.org')||'/'||site||'/issues/'||r||'/photo.jpg'),'historical storage object visible after expiry');
  perform pg_temp.assert(not private.media_site_writable(current_setting('fixture.org')||'/'||site||'/issues/'||r||'/photo.jpg'),'attachment writes blocked');
  begin
    insert into storage.objects(bucket_id,name,owner_id) values('constat-private-media',current_setting('fixture.org')||'/'||site||'/issues/'||r||'/new.jpg',auth.uid()::text);
    raise exception 'FAIL: completed attachment upload accepted';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.labour_attendance(project_id,organization_id,record_date,labour_count) values(site,current_setting('fixture.org')::uuid,date '2000-01-01',1);
    raise exception 'FAIL: completed site insert accepted';
  exception when insufficient_privilege then null; end;
  begin
    update public.labour_attendance set labour_count=1 where id=r;
    raise exception 'FAIL: completed site update accepted';
  exception when insufficient_privilege then null; end;
  begin
    delete from public.labour_attendance where id=r;
    raise exception 'FAIL: completed site delete accepted';
  exception when insufficient_privilege then null; end;
  begin
    update public.project_tracking_workspaces set hidden_items=hidden_items where project_id=site;
    if found then raise exception 'FAIL: completed configuration update accepted'; end if;
  exception when insufficient_privilege then null; end;
  begin
    perform public.save_web_technical_attendance_day(site,current_date,repeat('0',64),gen_random_uuid(),'[]');
    raise exception 'FAIL: attendance RPC accepted';
  exception when insufficient_privilege or check_violation then null; end;
end $$;
reset role;
select pg_temp.assert((select count(*) from public.project_completions where project_id=current_setting('fixture.site')::uuid)=1,'idempotent completion');
select pg_temp.assert((select to_jsonb(w) from public.project_tracking_workspaces w where project_id=current_setting('fixture.site')::uuid)
  is not distinct from (select configuration from completion_before),'all configuration versions unchanged');
select pg_temp.assert((select status from public.projects where id=current_setting('fixture.other')::uuid)='active','other site remains active');
select pg_temp.assert(private.billing_project_covered(current_setting('fixture.other')::uuid),'other site paid coverage unchanged');
select pg_temp.assert((select count(*) from pg_trigger where tgname='a_completed_site_read_only')=18,'every operational table guarded');
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('fixture.other_owner'),'role','authenticated')::text,true);
set local role authenticated;
select pg_temp.assert(not private.can_access_project(current_setting('fixture.site')::uuid),'other company cannot view completed history');
select pg_temp.assert(not exists(select 1 from storage.objects where name like current_setting('fixture.org')||'/'||current_setting('fixture.site')||'/%'),'attachment isolation');
select pg_temp.assert(not exists(select 1 from public.project_completions where project_id=current_setting('fixture.site')::uuid),'completion receipt isolated');
select pg_temp.assert(not exists(select 1 from public.labour_attendance where id=current_setting('fixture.record')::uuid),'historical record isolated');
reset role;
select 'PASS: completion, idempotency, expiry history, media access, blocked writes, configuration preservation and isolation; all changes rolled back' result;
rollback;
