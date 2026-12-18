-- Dedicated transaction: only disposable identities/entries, never provider calls.
-- All changes roll back on success; a failure aborts the transaction.
begin;
\ir fixtures/current-tracking-editor.psql
\ir fixtures/paid-workspaces.psql
create function pg_temp.assert(ok boolean, message text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'FAIL: %', message; end if; end $$;
create function pg_temp.actor(id uuid) returns void language plpgsql as $$ begin
 perform set_config('request.jwt.claim.sub',id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',id,'role','authenticated')::text,true);
end $$;
create function pg_temp.denied(statement text) returns void language plpgsql as $$ begin
 begin execute statement; exception when insufficient_privilege then return; end;
 raise exception 'FAIL: unauthorized statement succeeded';
end $$;
select set_config('fixture.a',id::text,true),set_config('fixture.org',organization_id::text,true),set_config('fixture.owner',created_by::text,true)
 from public.projects where name='Local QA primary site';
with site as (
  insert into public.projects (organization_id,name,site_name,location,requires_payment,created_by,legacy_material_defaults)
  values (current_setting('fixture.org')::uuid,'Second local site','Second local site','QA',false,current_setting('fixture.owner')::uuid,true)
  returning id
) select set_config('fixture.b',id::text,true) from site;
select pg_temp.assert(private.payment_mode()='test','Test Mode required');
select pg_temp.assert(private.billing_project_covered(current_setting('fixture.a')::uuid) and private.billing_project_covered(current_setting('fixture.b')::uuid),'existing covered fixtures required');
do $$ declare actor uuid:=gen_random_uuid(); begin
 perform set_config('fixture.employee',actor::text,true);
 insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
 values('00000000-0000-0000-0000-000000000000',actor,'authenticated','authenticated',actor::text||'@example.invalid','',now(),'{"provider":"email","providers":["email"]}',jsonb_build_object('full_name','Rollback site access dialogs','username','access_'||substr(actor::text,1,8)),now(),now());
 insert into public.organization_memberships(organization_id,profile_id,role,status,approved_at,approved_by) values(current_setting('fixture.org')::uuid,actor,'employee','approved',now(),current_setting('fixture.owner')::uuid);
end $$;
select pg_temp.actor(current_setting('fixture.owner')::uuid);
set local role authenticated;
do $$
#variable_conflict use_column
declare a uuid:=current_setting('fixture.a')::uuid; b uuid:=current_setting('fixture.b')::uuid; org uuid:=current_setting('fixture.org')::uuid;
 employee uuid:=current_setting('fixture.employee')::uuid; owner_id uuid:=current_setting('fixture.owner')::uuid;
 metric uuid:=gen_random_uuid(); entry uuid; changed integer;
begin
 insert into public.project_memberships(organization_id,project_id,profile_id,status,granted_by) values(org,a,employee,'active',owner_id),(org,b,employee,'active',owner_id);
 perform pg_temp.assert((select bool_and(cardinality(tracking_metric_ids)=0) from public.project_memberships where profile_id=employee),'new project assignments grant no metrics');
 perform pg_temp.save_metric(b,metric,'Rollback site access metric','','[{"id":"amount","name":"Amount","dataType":"number","unit":"kg","required":false,"showOnDashboard":false}]','Materials');
 update public.project_memberships set tracking_metric_ids=array['accounts'],tracking_view_metric_ids=array['accounts'] where project_id=a and profile_id=employee;
 update public.project_memberships set tracking_metric_ids=array['cement','custom:'||metric],tracking_view_metric_ids=array['cement','custom:'||metric] where project_id=b and profile_id=employee;
 perform pg_temp.actor(employee);
 perform pg_temp.assert(private.can_enter_tracking_metric(a,'accounts') and not private.can_enter_tracking_metric(a,'cement'),'site A grants independent');
 perform pg_temp.assert(private.can_enter_tracking_metric(b,'cement') and not private.can_enter_tracking_metric(b,'accounts'),'site B grants independent');
 insert into public.custom_tracking_entries(project_id,organization_id,definition_id,record_date,parameter_values) values(b,org,metric,timezone('Asia/Kolkata',now())::date,'{"amount":"2"}') returning id into entry;
 perform pg_temp.denied(format('insert into public.material_transactions(organization_id,project_id,material,transaction_type,record_date,quantity) values(%L,%L,''cement'',''received'',timezone(''Asia/Kolkata'',now())::date,1)',org,a));
 insert into public.material_transactions(organization_id,project_id,material,transaction_type,record_date,quantity) values(org,b,'cement','received',timezone('Asia/Kolkata',now())::date,1);
 update public.project_memberships set tracking_metric_ids=array['accounts'] where project_id=b and profile_id=employee;
 get diagnostics changed=row_count; perform pg_temp.assert(changed=0,'employee cannot change own grants');
 perform pg_temp.actor(owner_id);
 update public.project_memberships set tracking_metric_ids='{}' where project_id=a and profile_id=employee;
 perform pg_temp.assert((select tracking_metric_ids=array['cement','custom:'||metric] from public.project_memberships where project_id=b and profile_id=employee),'editing site A leaves site B unchanged');
 update public.project_memberships set status='revoked' where project_id=b and profile_id=employee;
 perform pg_temp.assert((select tracking_metric_ids=array['cement','custom:'||metric] from public.project_memberships where project_id=b and profile_id=employee),'project revocation preserves stored grants');
 perform pg_temp.actor(employee);
 perform pg_temp.assert(not private.can_enter_tracking_metric(b,'cement') and not private.can_enter_tracking_metric(b,'custom:'||metric),'revoked project overrides stored grants');
 perform pg_temp.denied(format('insert into public.material_transactions(organization_id,project_id,material,transaction_type,record_date,quantity) values(%L,%L,''cement'',''received'',timezone(''Asia/Kolkata'',now())::date,1)',org,b));
 -- An already-open form cannot update a record after project access is revoked.
 update public.custom_tracking_entries set parameter_values='{"amount":"999"}' where id=entry;
 get diagnostics changed=row_count; perform pg_temp.assert(changed=0,'revoked old form cannot see/update its row');
 perform pg_temp.actor(owner_id);
 perform pg_temp.assert((select parameter_values='{"amount":"2"}'::jsonb from public.custom_tracking_entries where id=entry),'historical record unchanged');
 update public.project_memberships set status='active' where project_id=b and profile_id=employee;
 perform pg_temp.actor(employee);
 perform pg_temp.assert(private.can_enter_tracking_metric(b,'cement') and private.can_enter_tracking_metric(b,'custom:'||metric),'restoration retains original explicit grants');
 perform pg_temp.assert(not private.can_enter_tracking_metric(a,'accounts'),'other site revocation survives restoration');
 update public.custom_tracking_entries set parameter_values='{"amount":"3"}' where id=entry;
 perform pg_temp.assert((select parameter_values='{"amount":"3"}'::jsonb from public.custom_tracking_entries where id=entry),'restored grant allows own site entry');
end $$;
reset role;
rollback;
select 'PASS: independent per-site grants, default/custom writes, self-grant denial, revocation and restoration; all fixtures rolled back' result;
