begin;
do $$
begin
  assert (select relrowsecurity from pg_class where oid='public.subscription_payment_method_updates'::regclass), 'RLS required';
  assert not has_table_privilege('anon','public.subscription_payment_method_updates','SELECT'), 'anonymous read denied';
  assert not has_table_privilege('authenticated','public.subscription_payment_method_updates','SELECT'), 'browser read denied';
  assert not has_table_privilege('authenticated','public.subscription_payment_method_updates','INSERT'), 'browser cannot forge confirmation';
  assert not has_table_privilege('authenticated','public.subscription_payment_method_updates','UPDATE'), 'browser cannot change billing evidence';
  assert not has_table_privilege('authenticated','public.subscription_payment_method_updates','DELETE'), 'browser cannot delete evidence';
  assert has_table_privilege('service_role','public.subscription_payment_method_updates','SELECT,INSERT,UPDATE'), 'server access';
  assert (select count(*)=1 from pg_indexes where schemaname='public' and indexname='payment_method_one_open'), 'concurrent requests are constrained';
  assert (select count(*)=1 from pg_constraint where conrelid='public.subscription_payment_method_updates'::regclass and contype='f' and confrelid='public.projects'::regclass), 'site/company composite binding';
end $$;
select 'PASS: 9 permission/schema assertions; no operational or billing rows changed' as result;
rollback;
