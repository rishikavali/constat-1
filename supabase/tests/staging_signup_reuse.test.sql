-- Isolated reservations only. No Auth creation, mail, external requests or
-- changes to existing checkouts. Roll back even if a client strips ROLLBACK.
begin;
do $$
declare
  first_id uuid := gen_random_uuid();
  next_id uuid := gen_random_uuid();
  address text := 'reuse-'||first_id||'@example.test';
  plan text := 'plan_ReuseTest';
  subscription text := 'sub_'||replace(first_id::text,'-','');
  ticket text := encode(sha256(convert_to(gen_random_uuid()::text,'UTF8')),'hex');
  c public.registration_checkouts%rowtype;
  preview jsonb; proof jsonb; result jsonb; bad jsonb;
  stamp bigint := floor(extract(epoch from now()));
  saved jsonb;
begin
  if private.payment_mode() is distinct from 'test' then raise exception 'Expected Test Mode'; end if;
  if not exists(select 1 from vault.decrypted_secrets where name='constat_staging_website_origin') then
    -- Only seed the origin in a disposable local DB, within this rollback.
    if exists(select 1 from pg_roles where rolname='supabase_admin') and
      current_setting('app.settings.constat_local_test',true)='on' then
      perform vault.create_secret('https://constat-staging.yadavrishik22.workers.dev','constat_staging_website_origin');
    else raise exception 'Missing staging origin'; end if;
  end if;
  if exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='private' and p.proname in ('staging_signup_preview','release_staging_signup')
      and (has_function_privilege('anon',p.oid,'execute') or has_function_privilege('authenticated',p.oid,'execute')
        or has_function_privilege('service_role',p.oid,'execute'))) then raise exception 'Admin permission leaked'; end if;
  perform set_config('request.jwt.claim.role','service_role',true);
  if private.staging_signup_preview(address)->>'checkout' is not null then raise exception 'Unexpected reservation'; end if;
  result := public.reserve_registration_checkout(first_id,upper(address),'Fixture','First site','Pune',null,'test',plan,null);
  if result->>'created' is distinct from 'true' then raise exception 'Fresh signup blocked'; end if;
  perform public.bind_registration_checkout(first_id,subscription);
  if not public.issue_registration_recovery(address,plan,ticket)
    or public.consume_registration_recovery(plan,ticket) is distinct from first_id
    or public.consume_registration_recovery(plan,ticket) is not null then raise exception 'Unpaid recovery or replay'; end if;
  result := public.reserve_registration_checkout(first_id,address,'Fixture','First site','Pune',null,'test',plan,null);
  if result->>'created' is distinct from 'false' or result#>>'{checkout,subscription_id}' is distinct from subscription then
    raise exception 'Checkout replaced'; end if;
  select * into c from public.registration_checkouts where id=first_id;
  -- Synthetic past paid cycle for archival checks only. No entitlement or claim.
  saved := jsonb_build_object('invoice',jsonb_build_object('id','inv_ReuseFixture','end',stamp-100),
    'payment',jsonb_build_object('id','pay_ReuseFixture'),'subscription_status','cancelled');
  update public.registration_checkouts set created_at=now()-interval '35 days',
    verified_at=now()-interval '30 days',verified_facts=saved where id=first_id;
  update private.registration_recovery set sent_at=now()-interval '2 minutes' where checkout_id=first_id;
  if not public.issue_registration_recovery(address,plan,ticket) then raise exception 'Ticket required'; end if;
  preview := private.staging_signup_preview(address);
  proof := jsonb_build_object('checked',now(),'facts',jsonb_build_object('subscription',subscription,'plan',plan,
    'link',c.link_id,'company',c.organization_id,'quantity',1,'status','cancelled',
    'ended_at',stamp-100,'latest_paid_end',stamp-100,'invoices_checked',true));
  for bad in select * from (values
    (jsonb_set(proof,'{facts,status}','"active"')),
    (jsonb_set(proof,'{facts,latest_paid_end}',to_jsonb(stamp+60))),
    (jsonb_set(proof,'{facts,latest_paid_end}','0')),
    (jsonb_set(proof,'{facts,subscription}','"sub_wrong"')),
    (jsonb_set(proof,'{checked}',to_jsonb(now()-interval '5 minutes'))),
    (jsonb_set(proof,'{facts,invoices_checked}','false'))
  ) cases(value) loop
    begin
      perform private.release_staging_signup(address,first_id,preview,bad,'fixture-only');
      raise exception 'Unsafe release';
    exception when invalid_parameter_value then null; end;
  end loop;
  begin
    perform private.release_staging_signup(address,first_id,preview-'account',proof,'fixture-only');
    raise exception 'Stale preview accepted';
  exception when insufficient_privilege then null; end;
  begin
    perform public.reserve_registration_checkout(next_id,address,'Fixture','Next site','Pune',null,'test',plan,null);
    raise exception 'Ended but unreleased checkout allowed a duplicate';
  exception when unique_violation then null; end;
  perform private.release_staging_signup(address,first_id,preview,proof,'fixture-only');
  if public.consume_registration_recovery(plan,ticket) is not null
    or public.issue_registration_recovery(address,plan,ticket)
    or public.registration_account_step(first_id)<>'review'
    then raise exception 'Old link or checkout remained usable'; end if;
  begin
    perform public.reserve_registration_checkout(first_id,address,'Fixture','First site','Pune',null,'test',plan,null);
    raise exception 'Archived ID reused';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.observe_registration_checkout(first_id,'review');
    raise exception 'Archive modified';
  exception when insufficient_privilege then null; end;
  result := public.reserve_registration_checkout(next_id,address,'Fixture','Next site','Pune',null,'test',plan,null);
  if result->>'created' is distinct from 'true' or result#>>'{checkout,subscription_id}' is not null
    or result#>>'{checkout,actor_id}'=c.actor_id::text or result#>>'{checkout,project_id}'=c.project_id::text
    or not exists(select 1 from public.registration_checkouts where id=first_id and closed_at is not null
      and verified_facts=saved and subscription_id=subscription and email=address)
    or not exists(select 1 from private.staging_signup_releases where checkout_id=first_id and evidence=proof)
    then raise exception 'Release did not isolate new and historical records'; end if;
  raise exception using errcode='ZX001',message='Discard isolated signup fixtures';
exception when sqlstate 'ZX001' then null;
end;
$$;
rollback;
