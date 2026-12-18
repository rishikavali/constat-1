begin;
\ir fixtures/paid-workspaces.psql
create function pg_temp.assert(ok boolean, message text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'FAIL: %',message; end if; end $$;
create function pg_temp.actor(id uuid) returns void language plpgsql as $$ begin
 perform set_config('request.jwt.claim.sub',id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',id,'role','authenticated')::text,true);
end $$;
select set_config('fixture.org',organization_id::text,true),set_config('fixture.owner',created_by::text,true)
 from public.projects where name='Local QA primary site';
select set_config('fixture.other_owner',created_by::text,true) from public.projects where name='Local QA other company site';
select set_config('fixture.employee',profile_id::text,true) from public.organization_memberships
 where organization_id=current_setting('fixture.org')::uuid and role='employee' and status='approved' limit 1;
create temp table before_company as select to_jsonb(o) as value from public.organizations o where id=current_setting('fixture.org')::uuid;
create temp table before_related as select
 (select md5(string_agg(to_jsonb(p)::text,',' order by p.id)) from public.projects p where organization_id=current_setting('fixture.org')::uuid) as sites,
 (select md5(string_agg(to_jsonb(m)::text,',' order by m.id)) from public.organization_memberships m where organization_id=current_setting('fixture.org')::uuid) as members,
 (select md5(string_agg(to_jsonb(s)::text,',' order by s.id)) from public.razorpay_test_subscriptions s where organization_id=current_setting('fixture.org')::uuid) as subscriptions;
grant select on before_company to authenticated;
select pg_temp.actor(current_setting('fixture.owner')::uuid);
set local role authenticated;
do $$ declare affected integer; company uuid:=current_setting('fixture.org')::uuid; begin
 update public.organizations set name='Rollback company rename' where id=company;
 get diagnostics affected=row_count; perform pg_temp.assert(affected=1,'owner can rename own company');
 perform pg_temp.assert((select name='Rollback company rename' from public.organizations where id=company),'saved name persists across reads');
 perform pg_temp.assert((select to_jsonb(o)-array['name','updated_at','updated_by']=(select value-array['name','updated_at','updated_by'] from before_company) from public.organizations o where id=company),'identity and other columns preserved');
 begin update public.organizations set name=' ' where id=company;raise exception 'FAIL: blank name';exception when check_violation then null;end;
 begin update public.organizations set name=repeat('x',201) where id=company;raise exception 'FAIL: long name';exception when check_violation then null;end;
 begin update public.organizations set id=gen_random_uuid() where id=company;raise exception 'FAIL: editable id';exception when insufficient_privilege then null;end;
 begin update public.organizations set status='active' where id=company;raise exception 'FAIL: editable status';exception when insufficient_privilege then null;end;
 perform pg_temp.actor(current_setting('fixture.employee')::uuid);
 update public.organizations set name='Forbidden employee edit' where id=company;get diagnostics affected=row_count;perform pg_temp.assert(affected=0,'employee denied');
 perform pg_temp.actor(current_setting('fixture.other_owner')::uuid);
 update public.organizations set name='Forbidden company edit' where id=company;get diagnostics affected=row_count;perform pg_temp.assert(affected=0,'other company denied');
end $$;
reset role;
select pg_temp.assert(sites is not distinct from (select md5(string_agg(to_jsonb(p)::text,',' order by p.id)) from public.projects p where organization_id=current_setting('fixture.org')::uuid)
 and members is not distinct from (select md5(string_agg(to_jsonb(m)::text,',' order by m.id)) from public.organization_memberships m where organization_id=current_setting('fixture.org')::uuid)
 and subscriptions is not distinct from (select md5(string_agg(to_jsonb(s)::text,',' order by s.id)) from public.razorpay_test_subscriptions s where organization_id=current_setting('fixture.org')::uuid),'sites, memberships and subscriptions unchanged') from before_related;
rollback;
select 'PASS: company rename, validation, exact columns, employee/company isolation and related-history preservation; rolled back' as result;
