-- Run against a disposable local Test Mode database with ON_ERROR_STOP=1. No provider calls or
-- payments. Every generated identity, record and configuration is rolled back.
begin;
create function pg_temp.assert(ok boolean, message text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'FAIL: %',message; end if; end $$;
create function pg_temp.actor(id uuid) returns void language plpgsql as $$ begin
 perform set_config('request.jwt.claim.sub',id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',id,'role','authenticated')::text,true);
end $$;
create function pg_temp.denied(statement text) returns void language plpgsql as $$ begin
 begin execute statement; exception when insufficient_privilege then return; end;
 raise exception 'FAIL: unauthorized statement succeeded: %',statement;
end $$;
-- Create both companies and a separate paid site in each using only local,
-- rollback-only fixtures. Payment processing is covered by the registration
-- and billing suites. This suite exercises authorization over the paid state.
select pg_temp.assert(private.payment_mode() = 'test', 'Test Mode required');
do $$
declare
  owner_id uuid := gen_random_uuid();
  other_owner_id uuid := gen_random_uuid();
  employee_id uuid := gen_random_uuid();
  company_id uuid := gen_random_uuid();
  other_company_id uuid := gen_random_uuid();
  site_id uuid := gen_random_uuid();
  other_site_id uuid := gen_random_uuid();
  fixture record;
begin
  insert into auth.users (id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data)
  select id, 'authenticated', 'authenticated', id::text || '@example.invalid', now(),
    '{"provider":"email","providers":["email"]}', jsonb_build_object('full_name', label)
  from (values (owner_id, 'Tracking test owner'), (other_owner_id, 'Other tracking test owner'),
    (employee_id, 'Tracking test employee')) as fixture(id, label);

  insert into public.organizations (id, name, created_by) values
    (company_id, 'Tracking access QA', owner_id),
    (other_company_id, 'Other tracking access QA', other_owner_id);
  insert into public.organization_memberships (organization_id, profile_id, role, status, approved_at, approved_by) values
    (company_id, owner_id, 'super_admin', 'approved', now(), owner_id),
    (other_company_id, other_owner_id, 'super_admin', 'approved', now(), other_owner_id),
    (company_id, employee_id, 'employee', 'approved', now(), owner_id);
  insert into public.projects (id, organization_id, name, site_name, location, requires_payment, created_by) values
    (site_id, company_id, 'Tracking access QA', 'Tracking access QA', 'Local QA', true, owner_id),
    (other_site_id, other_company_id, 'Other tracking access QA', 'Other tracking access QA', 'Local QA', true, other_owner_id);

  for fixture in select project.id, project.organization_id, project.created_by
    from public.projects project where project.id in (site_id, other_site_id)
  loop
    declare
      link_id uuid := gen_random_uuid();
      reference text := replace(link_id::text, '-', '');
      period_start timestamptz := date_trunc('second', now()) - interval '1 minute';
      period_end timestamptz := period_start + interval '30 days';
    begin
      insert into public.razorpay_test_subscriptions
        (id, organization_id, created_by, project_ids, plan_id, quantity, expected_amount_paise, subscription_id, linked_at)
      values (link_id, fixture.organization_id, fixture.created_by, array[fixture.id],
        'plan_TrackingAccessSql', 1, 299900, 'sub_' || reference, now());
      insert into public.razorpay_test_subscription_sites (link_id, organization_id, project_id)
      values (link_id, fixture.organization_id, fixture.id);
      insert into public.razorpay_test_charges (payment_id, invoice_id, link_id, amount_paise, period_start, period_end)
      values ('pay_' || reference, 'inv_' || reference, link_id, 299900, period_start, period_end);
      insert into public.razorpay_test_entitlement_periods
        (payment_id, link_id, organization_id, period_start, period_end, subscription_status, checked_at)
      values ('pay_' || reference, link_id, fixture.organization_id, period_start, period_end, 'active', now());
    end;
  end loop;

  perform pg_temp.assert(private.billing_project_covered(site_id) and private.billing_project_covered(other_site_id),
    'both sites require payment and have current coverage');
  insert into public.project_memberships (organization_id, project_id, profile_id, status, granted_by)
  values (company_id, site_id, employee_id, 'active', owner_id);
  perform set_config('fixture.site', site_id::text, true);
  perform set_config('fixture.org', company_id::text, true);
  perform set_config('fixture.owner', owner_id::text, true);
  perform set_config('fixture.employee', employee_id::text, true);
  perform set_config('fixture.other', other_site_id::text, true);
  perform set_config('fixture.other_org', other_company_id::text, true);
  perform set_config('fixture.other_owner', other_owner_id::text, true);
end $$;

create function pg_temp.save_metric(site_id uuid, metric_id uuid, label text, fields jsonb, group_name text, save_mode text)
returns void language sql as $$
  select public.save_tracking_metric_with_role(site_id, metric_id, label, '', fields, group_name, 'active', save_mode,
    (select updated_at from public.custom_tracking_definitions where id = metric_id and project_id = site_id),
    (select updated_at from public.project_tracking_workspaces where project_id = site_id),
    'register');
$$;
select pg_temp.actor(current_setting('fixture.owner')::uuid);
set local role authenticated;
do $$
#variable_conflict use_column
declare site uuid:=current_setting('fixture.site')::uuid;org uuid:=current_setting('fixture.org')::uuid;owner_id uuid:=current_setting('fixture.owner')::uuid;employee uuid:=current_setting('fixture.employee')::uuid;
 metric uuid:=gen_random_uuid();other_metric uuid:=gen_random_uuid();custom_record uuid;labour_record uuid;version_record uuid;sheet jsonb;config jsonb;old_definition jsonb;changed integer;roster_id uuid;view_metrics text[];
 day date:=(now() at time zone 'Asia/Kolkata')::date;photo_path text;photo_id uuid;target uuid;params jsonb:='[{"id":"quantity","name":"Quantity","dataType":"number","unit":"bags","required":true,"showOnDashboard":false}]';
begin
 perform pg_temp.save_metric(site,metric,'Rollback permission metric',params,'Materials','create');
 perform pg_temp.save_metric(site,other_metric,'Rollback unassigned metric',params,'Materials','create');
 insert into public.labour_attendance(project_id,organization_id,record_date,labour_count) values(site,org,day,0) returning id,tracking_definition into labour_record,old_definition;
 insert into public.custom_tracking_entries(project_id,organization_id,definition_id,record_date,parameter_values) values(site,org,metric,day,'{"quantity":"20"}') returning id into custom_record;
 insert into public.technical_employees(organization_id,project_id,name,designation)
   values(org,site,'Tracking QA roster','Site engineer') returning id into roster_id;
 sheet:=jsonb_build_array(jsonb_build_object('employee_id',roster_id,'status','present','notes',''));
 view_metrics:=array['labour','attendance','cement','issues','machinery','daily-machinery-usage','custom:'||metric];

 -- Site assignment alone gives no metric access. View-only grants allow history
 -- while both a direct update and the attendance write RPC remain restricted.
 perform pg_temp.actor(employee);
 perform pg_temp.assert(not exists(select 1 from public.labour_attendance where id=labour_record),'employee cannot view an ungranted metric');
 perform pg_temp.actor(owner_id);
 update public.project_memberships set tracking_view_metric_ids=view_metrics where project_id=site and profile_id=employee;
 perform pg_temp.actor(employee);
 perform pg_temp.assert(exists(select 1 from public.labour_attendance where id=labour_record),'view-only grants preserve historical reads');
 perform pg_temp.denied(format('update public.labour_attendance set labour_count=1 where id=%L',labour_record));
 perform pg_temp.denied(format('select public.save_technical_attendance_day(%L,%L,''[]'')',site,day));
 update public.project_memberships set tracking_metric_ids=array['labour'] where project_id=site and profile_id=employee;get diagnostics changed=row_count;
 perform pg_temp.assert(changed=0,'employee cannot self-assign');
 -- Super Admin saves explicit default and custom assignments; ID validation is site scoped.
 perform pg_temp.actor(owner_id);
 begin update public.project_memberships set tracking_metric_ids=array['made-up'],tracking_view_metric_ids=array['made-up'] where project_id=site and profile_id=employee;raise exception 'FAIL: unknown ID accepted';exception when check_violation then null;end;
 begin update public.project_memberships set tracking_metric_ids=array['labour','labour'],tracking_view_metric_ids=view_metrics where project_id=site and profile_id=employee;raise exception 'FAIL: duplicate ID accepted';exception when check_violation then null;end;
 update public.project_memberships set tracking_metric_ids=array_remove(view_metrics,'machinery') where project_id=site and profile_id=employee;
 perform pg_temp.assert((select tracking_metric_ids @> array['labour','custom:'||metric] from public.project_memberships where project_id=site and profile_id=employee),'assignment persisted');
 -- Usage edits do not grant Machines edits, configuration, or deletion of Custom Tracking entries.
 perform pg_temp.actor(employee);
 update public.labour_attendance set labour_count=0,notes='Allowed zero edit' where id=labour_record;
 perform pg_temp.assert((select tracking_definition=old_definition and notes='Allowed zero edit' from public.labour_attendance where id=labour_record),'permitted edit preserves the historical definition');
 update public.custom_tracking_entries set parameter_values='{"quantity":"21"}' where id=custom_record;
 insert into public.custom_tracking_entries(project_id,organization_id,definition_id,record_date,parameter_values) values(site,org,metric,day,'{"quantity":"0"}');
 perform pg_temp.denied(format('insert into public.custom_tracking_entries(project_id,organization_id,definition_id,record_date,parameter_values) values(%L,%L,%L,%L,''{"quantity":"1"}'')',site,org,other_metric,day));
 perform pg_temp.denied(format('delete from public.custom_tracking_entries where id=%L',custom_record));
 perform pg_temp.denied(format('insert into public.machines(organization_id,project_id,name,type,identification) values(%L,%L,''Forbidden'',''excavator'','''')',org,site));
 -- The current Machines policy allows its own explicit edit grant.
 perform pg_temp.actor(owner_id);
 update public.project_memberships set tracking_metric_ids=view_metrics where project_id=site and profile_id=employee;
 perform pg_temp.actor(employee);
 insert into public.machines(organization_id,project_id,name,type,identification)
   values(org,site,'Explicit Machines grant','Excavator','QA-TRACKING') returning id into target;
 perform pg_temp.assert(exists(select 1 from public.machines where id=target),'only the separate Machines edit grant allows a master record write');
 perform pg_temp.denied(format('select pg_temp.save_metric(%L,%L,''Forbidden'',%L::jsonb,''Materials'',''edit'')',site,metric,params));
 -- A material grant cannot be used to change a row into a different metric.
 insert into public.material_transactions(organization_id,project_id,material,transaction_type,record_date,quantity) values(org,site,'cement','received',day,10) returning id into target;
 perform pg_temp.denied(format('update public.material_transactions set material=''steel'' where id=%L',target));
 insert into public.material_transactions(organization_id,project_id,material,transaction_type,record_date,quantity) values(org,site,'cement','consumed',day,2);
 perform public.save_technical_attendance_day(site,day,sheet);
 perform pg_temp.assert(exists(select 1 from public.technical_attendance where project_id=site and employee_id=roster_id
   and record_date=day and status='present'),'attendance grant saves a real roster mark');
 -- Private media uses the same grant, retaining the old ownership policies.
 photo_path:=org||'/'||site||'/issues/'||gen_random_uuid()||'/photo.jpg';
 insert into storage.objects(bucket_id,name,owner_id) values('constat-private-media',photo_path,employee::text) returning id into photo_id;
 perform pg_temp.denied(format('insert into storage.objects(bucket_id,name,owner_id) values(''constat-private-media'',%L,%L)',org||'/'||site||'/diesel/'||gen_random_uuid()||'/photo.jpg',employee));
 -- Rename/move and structural versions keep the stable permission and old values.
 perform pg_temp.actor(owner_id);
 perform pg_temp.save_metric(site,metric,'Renamed metric',replace(params::text,'bags','kg')::jsonb,'Accounts','edit');
 config:=private.default_template_snapshot(site,'labour');
 config:=jsonb_set(config,'{parameters}','[{"id":"notes","name":"Notes","dataType":"text","unit":"","required":false,"showOnDashboard":false}]');
 update public.project_tracking_workspaces set default_metric_overrides=(select coalesce(jsonb_agg(p),'[]') from jsonb_array_elements(default_metric_overrides) p where p->>'id'<>'labour')||jsonb_build_array(config) where project_id=site;
 config:=private.default_template_snapshot(site,'labour');
 perform pg_temp.actor(employee);
 update public.custom_tracking_entries set parameter_values='{"quantity":"22"}' where id=custom_record;
 perform pg_temp.assert((select definition_snapshot->'parameters'->0->>'unit'='bags' and parameter_values->>'quantity'='22' from public.custom_tracking_entries where id=custom_record),'old bags remain bags after rename/move');
 insert into public.default_tracking_entries(project_id,organization_id,metric_id,definition,field_values,record_date) values(site,org,'labour',config,'{"notes":"Allowed"}',day) returning id into version_record;
 update public.default_tracking_entries set field_values='{"notes":"Updated"}' where id=version_record;
 -- Revocation must reject already-open forms, modifications and media writes immediately.
 perform pg_temp.actor(owner_id);
 update public.project_memberships set tracking_metric_ids='{}' where project_id=site and profile_id=employee;
 perform pg_temp.actor(employee);
 perform pg_temp.denied(format('update public.default_tracking_entries set field_values=''{}'' where id=%L',version_record));
 perform pg_temp.denied(format('update public.custom_tracking_entries set parameter_values=''{}'' where id=%L',custom_record));
 perform pg_temp.denied(format('delete from public.labour_attendance where id=%L',labour_record));
 perform pg_temp.denied(format('select public.save_technical_attendance_day(%L,%L,%L::jsonb)',site,day,sheet));
 perform pg_temp.denied(format('insert into storage.objects(bucket_id,name,owner_id) values(''constat-private-media'',%L,%L)',org||'/'||site||'/issues/'||gen_random_uuid()||'/photo.jpg',employee));
 perform pg_temp.assert(exists(select 1 from storage.objects where id=photo_id),'revocation preserves media viewing');
 perform pg_temp.assert(exists(select 1 from public.custom_tracking_entries where id=custom_record),'revocation preserves history');
 perform pg_temp.assert(not private.can_enter_tracking_metric(current_setting('fixture.other')::uuid,'labour'),'other site cannot use this grant');
 perform pg_temp.denied(format('insert into public.labour_attendance(organization_id,project_id,record_date,labour_count) values(%L,%L,%L,0)',current_setting('fixture.other_org'),current_setting('fixture.other'),day));
 perform pg_temp.actor(current_setting('fixture.other_owner')::uuid);
 update public.project_memberships set tracking_metric_ids=array['labour'] where project_id=site and profile_id=employee;get diagnostics changed=row_count;perform pg_temp.assert(changed=0,'other company admin cannot assign');
 perform pg_temp.actor(owner_id);
 update public.project_memberships set tracking_metric_ids=array['labour'] where project_id=site and profile_id=employee;
 perform set_config('fixture.version',version_record::text,true);
end $$;
reset role;
-- Shift only the synthetic charge and period to exercise the real expiry gate.
create function pg_temp.set_fixture_period(site_id uuid, starts timestamptz)
returns void language sql as $$
  with moved as (
    update public.razorpay_test_charges charge
    set period_start = starts, period_end = starts + interval '30 days'
    from public.razorpay_test_subscription_sites site
    where charge.link_id = site.link_id and site.project_id = site_id
    returning charge.payment_id, charge.period_start, charge.period_end
  )
  update public.razorpay_test_entitlement_periods period
  set period_start = moved.period_start, period_end = moved.period_end
  from moved where period.payment_id = moved.payment_id;
$$;
select pg_temp.set_fixture_period(current_setting('fixture.site')::uuid, now() - interval '31 days');
select pg_temp.assert(not private.billing_project_covered(current_setting('fixture.site')::uuid)
  and private.billing_project_covered(current_setting('fixture.other')::uuid), 'only the local fixture site has expired');
select pg_temp.actor(current_setting('fixture.employee')::uuid);
set local role authenticated;
select pg_temp.assert(not private.can_enter_tracking_metric(current_setting('fixture.site')::uuid,'labour'),'expired access cannot be bypassed by metric grants');
select pg_temp.assert(exists(select 1 from public.default_tracking_entries where id=current_setting('fixture.version')::uuid),'expired history remains readable');
reset role;

-- Restore active coverage so completion is tested independently of expiry.
select pg_temp.set_fixture_period(current_setting('fixture.site')::uuid, date_trunc('second', now()) - interval '1 minute');
set local role authenticated;
select pg_temp.assert(private.can_enter_tracking_metric(current_setting('fixture.site')::uuid,'labour'),'current coverage restores the assigned edit grant');
reset role;

set local role service_role;
do $$ declare site uuid:=current_setting('fixture.site')::uuid; link public.razorpay_test_subscriptions; begin
 select * into link from public.razorpay_test_subscriptions where site=any(project_ids) and superseded_at is null;
 perform public.finish_site_completion(site,current_setting('fixture.owner')::uuid,
 jsonb_build_object('mode','test','outcome','ended','status','cancelled','link',link.id,'subscription',link.subscription_id,'effective',now()-interval '1 day'),now());
 perform pg_temp.assert(exists(select 1 from public.project_completions where project_id=site),'site completion was recorded');
end $$;
reset role;
select pg_temp.assert(private.billing_project_covered(current_setting('fixture.site')::uuid),'completion retains the paid period');
select pg_temp.actor(current_setting('fixture.employee')::uuid);
set local role authenticated;
select pg_temp.assert(not private.can_enter_tracking_metric(current_setting('fixture.site')::uuid,'labour'),'completed sites remain read-only');
select pg_temp.assert(exists(select 1 from public.default_tracking_entries where id=current_setting('fixture.version')::uuid),'completed history remains readable');
reset role;
rollback;
