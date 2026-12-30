begin;
-- Rollback-only service/RLS integration test. All fixture IDs are generated;
-- no provider calls, hosted accounts, subscriptions or existing rows are edited.
do $$
declare
  checkout_id uuid:=gen_random_uuid(); other_id uuid:=gen_random_uuid();
  email text:='registration-sql-'||gen_random_uuid()::text||'@example.test';
  r public.registration_checkouts%rowtype; answer jsonb; facts jsonb; bad jsonb;
  starts bigint:=floor(extract(epoch from clock_timestamp()))::bigint;
  account_count bigint; company_count bigint; site_count bigint; charge_count bigint;
  original_bindings jsonb; fn record; label text; actual bigint;
begin
  if private.payment_mode()<>'test' then raise exception 'Test Mode database required.'; end if;
  select count(*) into account_count from auth.users;
  select count(*) into company_count from public.organizations;
  select count(*) into site_count from public.projects;
  select count(*) into charge_count from public.razorpay_test_charges;
  select coalesce(jsonb_agg(to_jsonb(s) order by s.id),'[]') into original_bindings from public.razorpay_test_subscriptions s;

  if has_table_privilege('anon','public.registration_checkouts','select')
    or has_table_privilege('authenticated','public.registration_checkouts','select')
    or has_table_privilege('service_role','public.registration_checkouts','insert')
    or has_table_privilege('service_role','public.registration_checkouts','update') then
    raise exception 'Registration table grants leaked.';
  end if;
  if not (select relrowsecurity from pg_class where oid='public.registration_checkouts'::regclass)
    or not has_table_privilege('service_role','public.registration_checkouts','select') then
    raise exception 'Registration RLS/service read missing.';
  end if;
  for fn in select p.oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname in ('reserve_registration_checkout','bind_registration_checkout',
      'observe_registration_checkout','verify_registration_payment','begin_registration_account','claim_registration_checkout',
      'issue_registration_recovery','consume_registration_recovery','registration_account_step') loop
    if has_function_privilege('anon',fn.oid,'execute') or has_function_privilege('authenticated',fn.oid,'execute')
      or not has_function_privilege('service_role',fn.oid,'execute') then raise exception 'Registration RPC grant leaked.'; end if;
  end loop;
  perform set_config('request.jwt.claim.role','authenticated',true);
  begin
    perform public.reserve_registration_checkout(checkout_id,email,'SQL company','SQL site','SQL location',current_date,'test','plan_RegistrationSql');
    raise exception 'Untrusted backend accepted.';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.role','service_role',true);
  answer:=public.reserve_registration_checkout(checkout_id,email,'SQL company','SQL site','SQL location',current_date,'test','plan_RegistrationSql');
  if answer->>'created'<>'true' then raise exception 'Reservation not created.'; end if;
  select * into r from public.registration_checkouts where registration_checkouts.id=checkout_id;
  answer:=public.reserve_registration_checkout(checkout_id,email,'SQL company','SQL site','SQL location',current_date,'test','plan_RegistrationSql');
  if answer->>'created'<>'false' or (answer#>>'{checkout,actor_id}')::uuid<>r.actor_id then raise exception 'Reservation replay changed identity.'; end if;
  begin
    perform public.reserve_registration_checkout(other_id,email,'SQL company','SQL site','SQL location',current_date,'test','plan_RegistrationSql');
    raise exception 'Duplicate email created a second checkout.';
  exception when unique_violation then null; end;
  begin
    perform public.reserve_registration_checkout(checkout_id,email,'SQL company','Changed site','SQL location',current_date,'test','plan_RegistrationSql');
    raise exception 'Mutable reservation accepted.';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.reserve_registration_checkout(other_id,email,'SQL company','SQL site','SQL location',current_date,'live','plan_RegistrationSql');
    raise exception 'Cross-mode reservation accepted.';
  exception when invalid_parameter_value then null; end;
  if (select count(*) from auth.users)<>account_count or (select count(*) from public.organizations)<>company_count
    or (select count(*) from public.projects)<>site_count or (select count(*) from public.razorpay_test_charges)<>charge_count then
    raise exception 'Reservation created account, site or paid access.';
  end if;
  begin
    perform public.begin_registration_account(checkout_id); raise exception 'Unpaid account began.';
  exception when invalid_parameter_value then null; end;
  begin
    perform private.assert_registration_auth_evidence(r.actor_id,email,
      jsonb_build_object('constat_registration',checkout_id::text,'role','super_admin','payment_status','paid'),null);
    raise exception 'Spoofed payment metadata created an unpaid Auth account.';
  exception when insufficient_privilege then null; end;
  perform public.bind_registration_checkout(checkout_id,'sub_RegistrationSql');
  perform public.bind_registration_checkout(checkout_id,'sub_RegistrationSql');
  begin
    perform public.bind_registration_checkout(checkout_id,'sub_OtherRegistrationSql'); raise exception 'Subscription binding replaced.';
  exception when invalid_parameter_value then null; end;
  perform public.observe_registration_checkout(checkout_id,'abandoned');
  perform public.observe_registration_checkout(checkout_id,'failed');
  select * into r from public.registration_checkouts where registration_checkouts.id=checkout_id;
  if r.attempt_state<>'failed' or r.account_started_at is not null or r.verified_facts is not null then raise exception 'Failed checkout created access.'; end if;
  facts:=jsonb_build_object(
    'binding',jsonb_build_object('subscription',r.subscription_id,'plan',r.plan_id,'quantity',1,'company',r.organization_id,
      'actor',r.actor_id,'link',r.link_id,'sites_digest',encode(sha256(convert_to(r.project_id::text,'UTF8')),'hex')),
    'plan',jsonb_build_object('period','monthly','interval',1,'amount',299900,'currency','INR'),
    'invoice',jsonb_build_object('id','inv_RegistrationSql','subscription',r.subscription_id,'payment','pay_RegistrationSql',
      'status','paid','amount',299900,'paid',299900,'due',0,'currency','INR','quantity',1,'unit_amount',299900,
      'line_type','plan','line_count',1,'start',starts,'end',starts+30*86400),
    'payment',jsonb_build_object('id','pay_RegistrationSql','invoice','inv_RegistrationSql','amount',299900,'currency','INR',
      'status','captured','captured',true,'refunded',0),'subscription_status','active','paid_count',1);
  for label,bad in select * from (values
    ('authorization',jsonb_set(facts,'{payment,status}','"authorized"')),
    ('uncaptured',jsonb_set(facts,'{payment,captured}','false')),
    ('nominal payment',jsonb_set(facts,'{payment,amount}','100')),
    ('pending invoice',jsonb_set(facts,'{invoice,status}','"issued"')),
    ('missing invoice',facts-'invoice'),
    ('unpaid mandate',jsonb_set(facts,'{paid_count}','0')),
    ('refunded',jsonb_set(facts,'{payment,refunded}','1')),
    ('wrong quantity',jsonb_set(facts,'{binding,quantity}','2')),
    ('expired',jsonb_set(facts,'{invoice,end}',to_jsonb(starts-1))),
    ('wrong company',jsonb_set(facts,'{binding,company}',to_jsonb(other_id)))
  ) scenarios(label,bad) loop
    begin
      perform public.verify_registration_payment(checkout_id,bad,clock_timestamp()); raise exception 'Invalid evidence accepted: %',label;
    exception when invalid_parameter_value then null; end;
  end loop;
  begin
    perform public.verify_registration_payment(checkout_id,facts,clock_timestamp()-interval '3 minutes'); raise exception 'Stale payment accepted.';
  exception when invalid_parameter_value then null; end;
  perform public.verify_registration_payment(checkout_id,facts,clock_timestamp());
  if not public.issue_registration_recovery(email,r.plan_id,repeat('b',64)) then
    raise exception 'Verified checkout recovery was unavailable.';
  end if;
  update private.registration_recovery t set sent_at=now()-interval '16 minutes' where t.checkout_id=r.id;
  if public.consume_registration_recovery(r.plan_id,repeat('b',64)) is not null then
    raise exception 'Expired link was accepted.';
  end if;
  if not public.issue_registration_recovery(email,r.plan_id,repeat('c',64))
    or public.consume_registration_recovery(r.plan_id,repeat('c',64)) is distinct from checkout_id then
    raise exception 'A valid link did not restore the original checkout.';
  end if;
  if public.consume_registration_recovery(r.plan_id,repeat('c',64)) is not null
    or public.registration_account_step(checkout_id)<>'setup' then raise exception 'Replayed link or wrong paid step.'; end if;
  begin
    perform public.reserve_registration_checkout(other_id,upper(email),'Other','Other','Other',null,'test',r.plan_id,null);
    raise exception 'Duplicate paid signup allowed.';
  exception when unique_violation then null; end;
  bad:=jsonb_set(jsonb_set(jsonb_set(jsonb_set(facts,'{payment,id}','"pay_ReplacementSql"'),'{invoice,payment}','"pay_ReplacementSql"'),
    '{payment,invoice}','"inv_ReplacementSql"'),'{invoice,id}','"inv_ReplacementSql"');
  begin
    perform public.verify_registration_payment(checkout_id,bad,clock_timestamp()); raise exception 'First paid period replaced.';
  exception when invalid_parameter_value then null; end;
  if not public.begin_registration_account(checkout_id) or not public.begin_registration_account(checkout_id) then
    raise exception 'Interrupted account creation cannot be retried.';
  end if;
  perform private.assert_registration_auth_evidence(r.actor_id,email,
    jsonb_build_object('constat_registration',checkout_id::text),null);
  if (select count(*) from auth.users)<>account_count or (select count(*) from public.projects)<>site_count then raise exception 'Payment verification created Auth user or site.'; end if;

  -- Synthetic Auth row exercises the installed profile trigger. No confirmation
  -- is sent; the entire row and every downstream effect are rolled back.
  insert into auth.users(instance_id,id,aud,role,email,raw_user_meta_data,raw_app_meta_data,created_at,updated_at)
    values('00000000-0000-0000-0000-000000000000',r.actor_id,'authenticated','authenticated',email,
      jsonb_build_object('full_name','SQL registration','username','reg_sql_'||left(checkout_id::text,8)),
      jsonb_build_object('constat_registration',checkout_id::text),now(),now());
  if public.registration_account_step(checkout_id)<>'confirm' then raise exception 'Expected confirmation.'; end if;
  if public.begin_registration_account(checkout_id) then raise exception 'Existing account was recreated.'; end if;
  begin
    perform public.claim_registration_checkout(checkout_id,r.actor_id,facts,clock_timestamp()); raise exception 'Unconfirmed email claimed.';
  exception when insufficient_privilege then null; end;
  update auth.users set email_confirmed_at=now(),raw_app_meta_data='{}' where auth.users.id=r.actor_id;
  begin
    perform public.claim_registration_checkout(checkout_id,r.actor_id,facts,clock_timestamp()); raise exception 'Untrusted account claimed.';
  exception when insufficient_privilege then null; end;
  update auth.users set raw_app_meta_data=jsonb_build_object('constat_registration',checkout_id::text) where auth.users.id=r.actor_id;
  begin
    perform public.claim_registration_checkout(checkout_id,other_id,facts,clock_timestamp()); raise exception 'Wrong user claimed.';
  exception when insufficient_privilege then null; end;
  begin
    perform public.claim_registration_checkout(checkout_id,r.actor_id,jsonb_set(facts,'{payment,refunded}','1'),clock_timestamp());
    raise exception 'Refunded payment claimed.';
  exception when invalid_parameter_value then null; end;
  if (select count(*) from public.organizations)<>company_count or (select count(*) from public.projects)<>site_count then raise exception 'Rejected claim left partial workspace.'; end if;
  answer:=public.claim_registration_checkout(checkout_id,r.actor_id,facts,clock_timestamp());
  if answer->>'alreadyClaimed'<>'false' then raise exception 'First claim was not attached.'; end if;
  answer:=public.claim_registration_checkout(checkout_id,r.actor_id,facts,clock_timestamp());
  if public.registration_account_step(checkout_id)<>'login' or
    answer->>'organizationId' is distinct from r.organization_id::text or
    answer->>'projectId' is distinct from r.project_id::text
    then raise exception 'Recovery changed the claimed destination.'; end if;
  if answer->>'alreadyClaimed'<>'true' then raise exception 'Replay was not idempotent.'; end if;
  if (select count(*) from public.organizations)<>company_count+1 or (select count(*) from public.projects)<>site_count+1
    or (select count(*) from public.razorpay_test_charges)<>charge_count+1
    or (select count(*) from public.razorpay_test_entitlement_periods where link_id=r.link_id)<>1
    or (select count(*) from public.company_billing_verified_events where provider_payment_id='pay_RegistrationSql')<>1
    or not (select requires_payment from public.projects where projects.id=r.project_id) then raise exception 'Exactly one paid site expected.'; end if;

  perform set_config('request.jwt.claim.sub',r.actor_id::text,true);
  perform set_config('request.jwt.claim.role','authenticated',true);
  set local role authenticated;
  if public.project_billing_access_status(r.project_id)<>'covered' then raise exception 'Claimed site not accessible through RLS.'; end if;
  select count(*) into actual from public.projects where projects.id=r.project_id;
  if actual<>1 then raise exception 'Matching admin cannot read own paid site.'; end if;
  begin
    perform public.begin_registration_account(checkout_id); raise exception 'Authenticated caller reached backend RPC.';
  exception when insufficient_privilege then null; end;
  begin
    select count(*) into actual from public.registration_checkouts; raise exception 'Authenticated caller read private checkout.';
  exception when insufficient_privilege then null; end;
  reset role;
  if original_bindings is distinct from (select coalesce(jsonb_agg(to_jsonb(s) order by s.id),'[]') from public.razorpay_test_subscriptions s where s.id<>r.link_id)
    then raise exception 'Existing billing bindings changed.'; end if;
end;
$$;
rollback;
