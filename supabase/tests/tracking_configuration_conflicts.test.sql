-- Run ONLY in an isolated, disposable database with the current application schema.
-- No customer rows/payment evidence are loaded. Each statement commits independently
-- so updated_at revisions reflect separate requests, rather than one transaction's now().
\set ON_ERROR_STOP on
create function pg_temp.assert(ok boolean, message text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'FAIL: %',message; end if; raise notice 'PASS: %',message; end $$;
create function pg_temp.rejects(command text, expected_state text, message text) returns void language plpgsql as $$
declare actual text;
begin
 begin execute command; exception when others then get stacked diagnostics actual=returned_sqlstate; end;
 perform pg_temp.assert(actual=expected_state,message||' (SQLSTATE '||coalesce(actual,'no error')||')');
end $$;
select gen_random_uuid() as owner_a,gen_random_uuid() as owner_b,gen_random_uuid() as employee,
 gen_random_uuid() as org_a,gen_random_uuid() as org_b,gen_random_uuid() as site_a,
 gen_random_uuid() as site_a2,gen_random_uuid() as site_b,gen_random_uuid() as metric,
 gen_random_uuid() as group_a,gen_random_uuid() as group_b \gset
insert into auth.users(id,email,raw_user_meta_data) values
 (:'owner_a','owner-a-'||:'owner_a'||'@example.invalid','{"full_name":"Isolated owner A"}'),
 (:'owner_b','owner-b-'||:'owner_b'||'@example.invalid','{"full_name":"Isolated owner B"}'),
 (:'employee','employee-'||:'employee'||'@example.invalid','{"full_name":"Isolated employee"}');
insert into public.organizations(id,name) values(:'org_a','Isolated conflict A'),(:'org_b','Isolated conflict B');
insert into public.organization_memberships(organization_id,profile_id,role,status) values
 (:'org_a',:'owner_a','super_admin','approved'),(:'org_b',:'owner_b','super_admin','approved'),(:'org_a',:'employee','employee','approved');
insert into public.projects(id,organization_id,name,site_name,location,start_date) values
 (:'site_a',:'org_a','Conflict A','Conflict A','Local only',current_date),
 (:'site_a2',:'org_a','Conflict A second','Conflict A second','Local only',current_date),
 (:'site_b',:'org_b','Conflict B','Conflict B','Local only',current_date);
select set_config('request.jwt.claims',jsonb_build_object('sub',:'owner_a','role','authenticated')::text,false);
insert into public.project_memberships(organization_id,project_id,profile_id,status,tracking_metric_ids)
 values(:'org_a',:'site_a',:'employee','active','{}');
\set params '[{"id":"amount","name":"Amount","dataType":"number","unit":"kg","required":false,"showOnDashboard":true}]'
select set_config('request.jwt.claims',jsonb_build_object('sub',:'owner_a','role','authenticated')::text,false);
select jsonb_build_array(jsonb_build_object('id','labour','name','Labour Count / Day','description','',
 'group',:'group_a','parameters',private.default_tracking_catalog()->'labour'->'parameters')) as default_move \gset
set role authenticated;
select public.save_tracking_metric(:'site_a',:'metric','Isolated metric','',:'params','Materials','active','create',null,null);
select pg_temp.assert((select name='Isolated metric' from public.custom_tracking_definitions where id=:'metric'),'normal create');
update public.project_memberships
 set tracking_metric_ids=array['custom:'||:'metric'], tracking_view_metric_ids=array['custom:'||:'metric']
 where project_id=:'site_a' and profile_id=:'employee';
select updated_at as metric_revision from public.custom_tracking_definitions where id=:'metric' \gset
select updated_at as workspace_revision from public.project_tracking_workspaces where id=:'site_a' \gset
select public.save_tracking_metric(:'site_a',:'metric','First editor saved','',:'params','Accounts','active','edit',:'metric_revision',:'workspace_revision');
select pg_temp.assert((select name='First editor saved' from public.custom_tracking_definitions where id=:'metric'),'normal edit and RPC move');
select pg_temp.rejects(format('select public.save_tracking_metric(%L,%L,%L,%L,%L,%L,%L,%L,%L,%L)',:'site_a',:'metric','Stale edit','',:'params','Materials','active','edit',:'metric_revision',:'workspace_revision'),'PT409','competing editor cannot overwrite');
select pg_temp.rejects(format('select public.save_tracking_metric(%L,%L,%L,%L,%L,%L,%L,%L,null,null)',:'site_a',:'metric','Duplicate create','',:'params','Materials','active','create'),'PT409','create cannot overwrite existing ID');
-- Direct workspace-only placement, default overrides, remove/restore and defaults saves
-- all use UPDATE plus the original workspace revision. The metric timestamp is unchanged.
select updated_at as metric_revision from public.custom_tracking_definitions where id=:'metric' \gset
select updated_at as workspace_revision from public.project_tracking_workspaces where id=:'site_a' \gset
update public.project_tracking_workspaces set tracking_groups=jsonb_build_array(jsonb_build_object('id',:'group_a','name','Local group A','description','')),
 custom_items=jsonb_build_array(jsonb_build_object('definitionId',:'metric','group',:'group_a','hidden',false))
 where id=:'site_a' and updated_at=:'workspace_revision';
select pg_temp.assert((select updated_at=:'metric_revision' from public.custom_tracking_definitions where id=:'metric'),'workspace-only move leaves metric revision unchanged');
select pg_temp.rejects(format('select public.save_tracking_metric(%L,%L,%L,%L,%L,%L,%L,%L,%L,%L)',:'site_a',:'metric','Stale placement','',:'params','Accounts','active','edit',:'metric_revision',:'workspace_revision'),'PT409','workspace-only placement conflict detected');
with changed as (update public.project_tracking_workspaces set custom_items='[]' where id=:'site_a' and updated_at=:'workspace_revision' returning id)
 select pg_temp.assert((select count(*)=0 from changed),'stale workspace save changes zero rows');
select updated_at as workspace_revision from public.project_tracking_workspaces where id=:'site_a' \gset
select public.save_tracking_metric(:'site_a',:'metric','Fresh placement','',:'params',:'group_a','active','edit',:'metric_revision',:'workspace_revision');
select pg_temp.assert((select custom_items->0->>'group'=:'group_a' from public.project_tracking_workspaces where id=:'site_a'),'fresh edit after placement reload');
-- Default template moves are workspace-only and must use the same CAS path.
select updated_at as metric_revision from public.custom_tracking_definitions where id=:'metric' \gset
select updated_at as workspace_revision from public.project_tracking_workspaces where id=:'site_a' \gset
update public.project_tracking_workspaces set default_metric_overrides=:'default_move' where id=:'site_a' and updated_at=:'workspace_revision';
select pg_temp.assert((select default_metric_overrides->0->>'group'=:'group_a' from public.project_tracking_workspaces where id=:'site_a'),'default metric move to custom group');
with changed as (update public.project_tracking_workspaces set default_metric_overrides='[]' where id=:'site_a' and updated_at=:'workspace_revision' returning id)
 select pg_temp.assert((select count(*)=0 from changed),'competing default placement save rejected');
select pg_temp.rejects(format('select public.save_tracking_metric(%L,%L,%L,%L,%L,%L,%L,%L,%L,%L)',:'site_a',:'metric','Stale default move','',:'params','Accounts','active','edit',:'metric_revision',:'workspace_revision'),'PT409','default workspace move invalidates open custom editor');
-- Supported remove/restore/default-workspace updates cannot be overwritten by an open metric form.
select updated_at as metric_revision from public.custom_tracking_definitions where id=:'metric' \gset
select updated_at as workspace_revision from public.project_tracking_workspaces where id=:'site_a' \gset
update public.project_tracking_workspaces set custom_items=jsonb_set(custom_items,'{0,hidden}','true'), hidden_groups=array[:'group_a'] where id=:'site_a';
select pg_temp.rejects(format('select public.save_tracking_metric(%L,%L,%L,%L,%L,%L,%L,%L,%L,%L)',:'site_a',:'metric','Stale remove','',:'params','Accounts','active','edit',:'metric_revision',:'workspace_revision'),'PT409','remove/group hide conflict');
select updated_at as workspace_revision from public.project_tracking_workspaces where id=:'site_a' \gset
update public.project_tracking_workspaces set custom_items=jsonb_set(custom_items,'{0,hidden}','false'),hidden_groups='{}',default_metric_overrides='[]' where id=:'site_a';
select pg_temp.rejects(format('select public.save_tracking_metric(%L,%L,%L,%L,%L,%L,%L,%L,%L,%L)',:'site_a',:'metric','Stale restore','',:'params','Accounts','active','edit',:'metric_revision',:'workspace_revision'),'PT409','restore/default reset conflict');
-- Permanent deletion (no records) while an editor is open must not resurrect the metric.
select updated_at as workspace_revision from public.project_tracking_workspaces where id=:'site_a' \gset
update public.project_tracking_workspaces set custom_items=jsonb_set(custom_items,'{0,hidden}','true') where id=:'site_a';
select public.preview_tracking_deletion(:'site_a','metric','custom:'||:'metric')->>'signature' as signature \gset
select public.permanently_delete_tracking(:'site_a','metric','custom:'||:'metric',:'signature',true);
select pg_temp.rejects(format('select public.save_tracking_metric(%L,%L,%L,%L,%L,%L,%L,%L,%L,%L)',:'site_a',:'metric','Resurrected','',:'params','Materials','active','edit',:'metric_revision',:'workspace_revision'),'PT409','deletion while editing rejected');
select pg_temp.assert(not exists(select 1 from public.custom_tracking_definitions where id=:'metric'),'deleted metric remains absent');
-- Employee and other-company writes; neither a valid revision nor create mode grants authority.
select set_config('request.jwt.claims',jsonb_build_object('sub',:'employee','role','authenticated')::text,false);
select pg_temp.rejects(format('select public.save_tracking_metric(%L,%L,%L,%L,%L,%L,%L,%L,null,null)',:'site_a',gen_random_uuid(),'Employee metric','',:'params','Materials','active','create'),'42501','employee denied configuration despite entry grant');
select set_config('request.jwt.claims',jsonb_build_object('sub',:'owner_b','role','authenticated')::text,false);
select pg_temp.rejects(format('select public.save_tracking_metric(%L,%L,%L,%L,%L,%L,%L,%L,null,null)',:'site_a',gen_random_uuid(),'Other company','',:'params','Materials','active','create'),'42501','other company denied');
select pg_temp.assert(not exists(select 1 from public.project_tracking_workspaces where id=:'site_a'),'other company cannot read workspace');
select public.save_tracking_metric(:'site_b',gen_random_uuid(),'Company B metric','',:'params','Materials','active','create',null,null);
select pg_temp.assert((select count(*)=1 from public.custom_tracking_definitions where project_id=:'site_b'),'other company normal create independently works');
select set_config('request.jwt.claims',jsonb_build_object('sub',:'owner_a','role','authenticated')::text,false);
select pg_temp.assert(not exists(select 1 from public.project_tracking_workspaces where id=:'site_a2'),'other same-company site remains unchanged');
select pg_temp.rejects(format('select public.save_tracking_metric(%L,%L,%L,%L,%L,%L,%L,%L,null,null)',:'site_a2',gen_random_uuid(),'Cross site group','',:'params',:'group_a','active','create'),'23514','foreign site group placement denied');
reset role;
select pg_temp.assert(
  not exists(select 1 from public.razorpay_test_subscriptions where organization_id in (:'org_a',:'org_b'))
  and not exists(select 1 from public.company_billing_verified_events where organization_id in (:'org_a',:'org_b')),
  'configuration requests create no subscriptions or payment evidence for either test company'
);
