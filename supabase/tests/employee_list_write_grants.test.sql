-- Disposable direct-write regression. Every identity, site and row rolls back.
begin;
create function pg_temp.actor(id uuid) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claim.sub', id::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub',id,'role','authenticated')::text, true);
end $$;
create function pg_temp.assert(ok boolean, message text) returns void language plpgsql as $$ begin
  if ok is distinct from true then raise exception 'FAIL: %', message; end if;
end $$;
create function pg_temp.denied(statement text) returns void language plpgsql as $$ declare changed integer; begin
  begin execute statement; get diagnostics changed=row_count; exception when insufficient_privilege then return; end;
  if changed=0 then return; end if;
  raise exception 'FAIL: unauthorized write succeeded: %', statement;
end $$;
do $$ declare owner_id uuid:=gen_random_uuid(); employee_id uuid:=gen_random_uuid();
  organization uuid:=gen_random_uuid(); site_a uuid:=gen_random_uuid(); site_b uuid:=gen_random_uuid(); begin
  perform set_config('qa.owner',owner_id::text,true);
  perform set_config('qa.employee',employee_id::text,true);
  perform set_config('qa.organization',organization::text,true);
  perform set_config('qa.site_a',site_a::text,true);
  perform set_config('qa.site_b',site_b::text,true);
  insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
    select '00000000-0000-0000-0000-000000000000',id,'authenticated','authenticated',id::text||'@example.invalid','',now(),
      '{"provider":"email","providers":["email"]}'::jsonb,jsonb_build_object('full_name','Rollback QA','username','qa_'||substr(id::text,1,8)),now(),now()
    from (values(owner_id),(employee_id)) people(id);
  insert into public.organizations(id,name,created_by) values(organization,'Rollback list permission QA',owner_id);
  insert into public.organization_memberships(organization_id,profile_id,role,status,approved_at,approved_by)
    values(organization,owner_id,'super_admin','approved',now(),owner_id),
      (organization,employee_id,'employee','approved',now(),owner_id);
  insert into public.projects(id,organization_id,name,site_name,location,start_date,created_by)
    values(site_a,organization,'Rollback site A','Site A','QA',current_date,owner_id),
      (site_b,organization,'Rollback site B','Site B','QA',current_date,owner_id);
  insert into public.project_memberships(organization_id,project_id,profile_id,status,granted_by)
    values(organization,site_a,employee_id,'active',owner_id),
      (organization,site_b,employee_id,'active',owner_id);
end $$;
set local role authenticated;
do $$ declare owner_id uuid:=current_setting('qa.owner')::uuid;
  employee_id uuid:=current_setting('qa.employee')::uuid;
  organization uuid:=current_setting('qa.organization')::uuid;
  site_a uuid:=current_setting('qa.site_a')::uuid;
  site_b uuid:=current_setting('qa.site_b')::uuid;
  machine uuid; item uuid; begin
  perform pg_temp.actor(owner_id);
  update public.project_memberships
    set tracking_view_metric_ids=array['machinery','diesel','stores','store-items'],
      tracking_metric_ids=array['diesel','stores']
    where project_id=site_a and profile_id=employee_id;
  perform pg_temp.actor(employee_id);
  perform pg_temp.assert(private.can_enter_tracking_metric(site_a,'diesel')
    and not private.can_enter_tracking_metric(site_a,'machinery')
    and not private.can_enter_tracking_metric(site_a,'store-items'),
    'activity grants do not imply List edit');
  perform pg_temp.denied(format('insert into public.machines(organization_id,project_id,name,type,identification) values(%L,%L,''Denied rig'',''Excavator'','''')',organization,site_a));
  perform pg_temp.denied(format('insert into public.store_items(organization_id,project_id,name,total_quantity,unit) values(%L,%L,''Denied pump'',1,''Nos'')',organization,site_a));
  perform pg_temp.actor(owner_id);
  update public.project_memberships
    set tracking_metric_ids=array['diesel','stores','machinery','store-items']
    where project_id=site_a and profile_id=employee_id;
  perform pg_temp.actor(employee_id);
  insert into public.machines(organization_id,project_id,name,type,identification)
    values(organization,site_a,'Allowed rig','Excavator','') returning id into machine;
  insert into public.store_items(organization_id,project_id,name,total_quantity,unit)
    values(organization,site_a,'Allowed pump',1,'Nos') returning id into item;
  update public.machines set name='Updated rig' where id=machine;
  update public.store_items set name='Updated pump' where id=item;
  perform pg_temp.denied(format('insert into public.machines(organization_id,project_id,name,type,identification) values(%L,%L,''Wrong site'',''Excavator'','''')',organization,site_b));
  perform pg_temp.denied(format('insert into public.store_items(organization_id,project_id,name,total_quantity,unit) values(%L,%L,''Wrong site'',1,''Nos'')',organization,site_b));
  perform pg_temp.actor(owner_id);
  update public.project_memberships
    set tracking_metric_ids=array['diesel','stores']
    where project_id=site_a and profile_id=employee_id;
  perform pg_temp.actor(employee_id);
  perform pg_temp.denied(format('update public.machines set name=''Revoked'' where id=%L',machine));
  perform pg_temp.denied(format('delete from public.store_items where id=%L',item));
  perform pg_temp.actor(owner_id);
  perform pg_temp.assert((select name='Updated rig' from public.machines where id=machine)
    and (select name='Updated pump' from public.store_items where id=item),
    'revocation leaves List records intact');
end $$;
reset role;
rollback;
select 'PASS: List writes require explicit per-site grants; all fixtures rolled back' result;
