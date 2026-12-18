-- All temporary entries/configurations stay inside this rollback transaction.
begin;
\ir fixtures/paid-workspaces.psql
select set_config('constat.test_site',p.id::text,true),set_config('constat.test_org',p.organization_id::text,true),set_config('constat.test_owner',p.created_by::text,true),set_config('request.jwt.claims',jsonb_build_object('sub',p.created_by,'role','authenticated')::text,true) from public.projects p where p.name='Local QA primary site';
do $$ declare actor uuid:=gen_random_uuid();site uuid:=current_setting('constat.test_site')::uuid;org uuid:=current_setting('constat.test_org')::uuid;owner_id uuid:=current_setting('constat.test_owner')::uuid;begin
 perform set_config('constat.test_employee',actor::text,true);
 insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values('00000000-0000-0000-0000-000000000000',actor,'authenticated','authenticated',actor::text||'@example.invalid','',now(),'{"provider":"email","providers":["email"]}',jsonb_build_object('full_name','Rollback employee','username','version_'||substr(actor::text,1,8)),now(),now());
 insert into public.organization_memberships(organization_id,profile_id,role,status,approved_at,approved_by) values(org,actor,'employee','approved',now(),owner_id);
 insert into public.project_memberships(organization_id,project_id,profile_id,status,granted_by) values(org,site,actor,'active',owner_id);
end $$;
set local role authenticated;
do $$
#variable_conflict use_column
declare site uuid:=current_setting('constat.test_site')::uuid;org uuid:=current_setting('constat.test_org')::uuid;owner_id uuid:=current_setting('constat.test_owner')::uuid;config jsonb;original jsonb;old_id uuid;new_id uuid;bag_id uuid;kg_id uuid;metric text;w public.project_tracking_workspaces;day date:=(now() at time zone 'Asia/Kolkata')::date;before_custom jsonb;before_groups jsonb;plan jsonb;values_json jsonb;technical uuid;nontechnical uuid;sheet jsonb;attendance_ids uuid[];changed_rows integer;photo_path text;photo_id uuid;photo_object uuid;purged jsonb;
begin
 insert into public.project_tracking_workspaces(id,organization_id,project_id) values(site,org,site) on conflict(id) do nothing;
 select * into w from public.project_tracking_workspaces where id=site;before_custom:=w.custom_items;before_groups:=w.tracking_groups;
 while exists(select 1 from public.labour_attendance where project_id=site and record_date=day) loop day:=day-1;end loop;
 insert into public.labour_attendance(organization_id,project_id,record_date,labour_count,notes) values(org,site,day,0,'Rollback original zero') returning id,tracking_definition into old_id,original;
 config:=jsonb_set(original,'{parameters}',(select jsonb_agg(case when p->>'id'='count' then p||'{"name":"Crew notes","dataType":"text","unit":"","required":false}'::jsonb else p end order by ordinal desc) from jsonb_array_elements(original->'parameters') with ordinality x(p,ordinal)));
 update public.project_tracking_workspaces set default_metric_overrides=jsonb_build_array(config) where id=site;
 config:=private.default_template_snapshot(site,'labour');
 if config->>'version'<>'2' then raise exception 'Expected version 2';end if;
 insert into public.default_tracking_entries(organization_id,project_id,metric_id,definition,field_values,record_date) values(org,site,'labour',config,jsonb_build_object('date',(day-2)::text,'count','Many','notes',''),day-2) returning id into new_id;
 config:=jsonb_set(config,'{parameters}',(select jsonb_agg(p) from jsonb_array_elements(config->'parameters') p where p->>'id'<>'count'));
 update public.project_tracking_workspaces set default_metric_overrides=jsonb_build_array(config) where id=site;
 if (select tracking_definition from public.labour_attendance where id=old_id)<>original or (select labour_count from public.labour_attendance where id=old_id)<>0 then raise exception 'Original zero or definition changed';end if;
 update public.default_tracking_entries set field_values=field_values||'{"count":"Few"}' where id=new_id;
 if (select definition->>'version' from public.default_tracking_entries where id=new_id)<>'2' then raise exception 'Historical version changed';end if;
 begin update public.default_tracking_entries set definition=private.default_template_snapshot(site,'labour') where id=new_id;raise exception 'Historical graft accepted';exception when check_violation then null;end;
 update public.labour_attendance set notes='Rollback original edit' where id=old_id;
 if (select tracking_definition from public.labour_attendance where id=old_id)<>original then raise exception 'Historical edit changed structure';end if;
 -- Historical bags must never fund kilogram consumption.
 insert into public.material_transactions(organization_id,project_id,material,transaction_type,record_date,quantity) values(org,site,'cement','received',day,20) returning id into bag_id;
 config:=private.default_template_snapshot(site,'cement');config:=jsonb_set(config,'{parameters}',(select jsonb_agg(case when p->>'id'='quantity' then p||'{"unit":"kg","showOnDashboard":true}'::jsonb else p end) from jsonb_array_elements(config->'parameters') p));
 update public.project_tracking_workspaces set default_metric_overrides=default_metric_overrides||jsonb_build_array(config) where id=site;
 config:=private.default_template_snapshot(site,'cement');
 insert into public.default_tracking_entries(organization_id,project_id,metric_id,definition,field_values,record_date) values(org,site,'cement',config,jsonb_build_object('date',day::text,'type','Received','quantity','10'),day) returning id into kg_id;
 begin insert into public.default_tracking_entries(organization_id,project_id,metric_id,definition,field_values,record_date) values(org,site,'cement',config,jsonb_build_object('date',day::text,'type','Consumed','quantity','11'),day);raise exception 'Bags were reinterpreted as kilograms';exception when check_violation then null;end;
 insert into public.default_tracking_entries(organization_id,project_id,metric_id,definition,field_values,record_date) values(org,site,'cement',config,jsonb_build_object('date',day::text,'type','Consumed','quantity','5'),day);
 begin update public.default_tracking_entries set field_values=field_values||'{"quantity":"4"}' where id=kg_id;raise exception 'Negative stock edit accepted';exception when check_violation then null;end;
 if (select quantity from public.material_transactions where id=bag_id)<>20 then raise exception 'Historical quantity changed';end if;
 if not exists(select 1 from public.material_transactions r,jsonb_array_elements(r.tracking_definition->'parameters') p where r.id=bag_id and p->>'id'='quantity' and p->>'unit'='bags') then raise exception 'Historical bag unit changed';end if;
 -- Historical combined sheets stay editable even after a structural attendance edit.
 insert into public.technical_employees(organization_id,project_id,name,designation,employee_type) values(org,site,'Rollback technical','Engineer','technical') returning id into technical;
 insert into public.technical_employees(organization_id,project_id,name,designation,employee_type) values(org,site,'Rollback nontechnical','Helper','non_technical') returning id into nontechnical;
 sheet:=jsonb_build_array(jsonb_build_object('employee_id',technical,'status','present','notes',''),jsonb_build_object('employee_id',nontechnical,'status','present','notes',''));
 perform public.save_web_technical_attendance_day(site,day,public.read_technical_attendance_day(site,day)->>'revision',gen_random_uuid(),sheet);
 select array_agg(id order by id) into attendance_ids from public.technical_attendance where project_id=site and record_date=day;
 config:=private.default_template_snapshot(site,'attendance');config:=jsonb_set(config,'{parameters}','[{"id":"date","name":"Day","dataType":"date","unit":"","required":true,"showOnDashboard":false}]');
 update public.project_tracking_workspaces set default_metric_overrides=default_metric_overrides||jsonb_build_array(config) where id=site;
 insert into public.technical_employees(organization_id,project_id,name,designation) values(org,site,'Rollback later employee','Supervisor');
 perform public.save_web_technical_attendance_day(site,day,public.read_technical_attendance_day(site,day)->>'revision',gen_random_uuid(),sheet);
 if (select array_agg(id order by id) from public.technical_attendance where project_id=site and record_date=day)<>attendance_ids then raise exception 'Historical attendance IDs changed';end if;
 if exists(select 1 from public.technical_attendance where project_id=site and record_date=day and tracking_definition->>'version'<>'1') then raise exception 'Historical attendance version changed';end if;
 -- Exercise the four field types on registers that accept generic entries.
 -- Dedicated guards for machinery usage, Work Diary and Work Log have their own suites.
 for metric in select jsonb_object_keys(private.default_tracking_catalog()-array['work','daily-machinery-usage','work-log','daily-work-notes']) loop
  config:=private.default_template_snapshot(site,metric);
  config:=jsonb_set(config,'{parameters}','[{"id":"a","name":"Notes","dataType":"text","unit":"","required":false,"showOnDashboard":false},{"id":"b","name":"Quantity","dataType":"number","unit":"kg","required":true,"showOnDashboard":true},{"id":"c","name":"Ready","dataType":"yes_no","unit":"","required":false,"showOnDashboard":false},{"id":"d","name":"Day","dataType":"date","unit":"","required":false,"showOnDashboard":false}]');
  update public.project_tracking_workspaces set default_metric_overrides=(select coalesce(jsonb_agg(p),'[]') from jsonb_array_elements(default_metric_overrides) p where p->>'id'<>metric)||jsonb_build_array(config) where id=site;
  config:=private.default_template_snapshot(site,metric);
  insert into public.default_tracking_entries(organization_id,project_id,metric_id,definition,field_values,record_date) values(org,site,metric,config,'{"a":"Text","b":"0","c":"No","d":"2026-10-14"}',case when metric='labour' then day-3 else day end);
  begin insert into public.default_tracking_entries(organization_id,project_id,metric_id,definition,field_values,record_date) values(org,site,metric,config,'{"b":"invalid"}',day);raise exception 'Invalid typed field accepted';exception when check_violation then null;end;
 end loop;
 if (select custom_items from public.project_tracking_workspaces where id=site)<>before_custom or (select tracking_groups from public.project_tracking_workspaces where id=site)<>before_groups then raise exception 'Custom settings changed';end if;
 update public.project_tracking_workspaces set hidden_items=array['labour'] where id=site;
 plan:=private.tracking_deletion_plan(site,'metric','labour');
 if not(plan->'datasets' ? 'default_tracking_entries') or jsonb_array_length(plan->'datasets'->'default_tracking_entries')<>2 then raise exception 'Versioned deletion boundary incomplete';end if;
 -- Versioned photos remain scoped, protected while referenced, and cleanable after detach/purge.
 config:=private.default_template_snapshot(site,'diesel');
 config:=jsonb_set(config,'{parameters}',(config->'parameters')||'[{"id":"photo","name":"Photo","dataType":"text","unit":"","required":false,"showOnDashboard":false}]'::jsonb);
 update public.project_tracking_workspaces set default_metric_overrides=(select jsonb_agg(p) from jsonb_array_elements(default_metric_overrides) p where p->>'id'<>'diesel')||jsonb_build_array(config) where id=site;
 config:=private.default_template_snapshot(site,'diesel');photo_id:=gen_random_uuid();photo_object:=gen_random_uuid();
 photo_path:=org::text||'/'||site::text||'/diesel/'||photo_id::text||'/photo-test.jpg';
 insert into storage.objects(id,bucket_id,name,owner_id) values(photo_object,'constat-private-media',photo_path,owner_id::text);
 insert into public.default_tracking_entries(id,organization_id,project_id,metric_id,definition,field_values,record_date) values(photo_id,org,site,'diesel',config,jsonb_build_object('b','0','photo',photo_path),day);
 if private.can_delete_media_object(photo_object,photo_path,owner_id::text) then raise exception 'Live versioned photo can be deleted';end if;
 begin insert into public.default_tracking_entries(organization_id,project_id,metric_id,definition,field_values,record_date) values(org,site,'diesel',config,jsonb_build_object('b','0','photo',photo_path),day);raise exception 'Other record photo accepted';exception when check_violation then null;end;
 update public.default_tracking_entries set field_values=field_values||'{"photo":""}' where id=photo_id;
 if not private.can_delete_media_object(photo_object,photo_path,gen_random_uuid()::text) then raise exception 'Detached photo cleanup not authorized';end if;
 update public.default_tracking_entries set field_values=field_values||jsonb_build_object('photo',photo_path) where id=photo_id;
 update public.project_tracking_workspaces set hidden_items=hidden_items||array['diesel'] where id=site;
 plan:=private.tracking_deletion_plan(site,'metric','diesel');
 purged:=private.permanently_delete_tracking(site,'metric','diesel',plan->>'signature',true);
 if not (purged->'media_paths' @> jsonb_build_array(photo_path)) then raise exception 'Scoped versioned photo omitted from purge cleanup';end if;
 if exists(select 1 from public.default_tracking_entries where id=photo_id) then raise exception 'Temporary versioned entry not purged';end if;
 -- Approved employees need explicit grants; master/configuration privileges remain unchanged.
 update public.project_memberships set tracking_metric_ids=array['labour'],tracking_view_metric_ids=array['labour'] where project_id=site and profile_id=current_setting('constat.test_employee')::uuid;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('constat.test_employee')::uuid,'role','authenticated')::text,true);
 if not exists(select 1 from public.default_tracking_entries where project_id=site) then raise exception 'Approved employee could not read entries';end if;
 config:=private.default_template_snapshot(site,'labour');
 insert into public.default_tracking_entries(organization_id,project_id,metric_id,definition,field_values,record_date) values(org,site,'labour',config,'{"b":"0"}',day-1);
 update public.project_tracking_workspaces set default_metric_overrides='[]' where id=site;get diagnostics changed_rows=row_count;if changed_rows<>0 then raise exception 'Employee configured a site';end if;
 begin insert into public.default_tracking_entries(organization_id,project_id,metric_id,definition,field_values,record_date) values(org,site,'machinery',private.default_template_snapshot(site,'machinery'),'{"b":"0"}',day);raise exception 'Employee wrote master records';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
 -- A non-member cannot read entries or configure a site.
 perform set_config('request.jwt.claims',jsonb_build_object('sub',gen_random_uuid(),'role','authenticated')::text,true);
 if exists(select 1 from public.default_tracking_entries where project_id=site) then raise exception 'Unrelated identity could read entries';end if;
 begin insert into public.default_tracking_entries(organization_id,project_id,metric_id,definition,field_values,record_date) values(org,site,'labour',config,'{"b":"0"}',day-1);raise exception 'Unrelated identity could write';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
end $$;
reset role;
rollback;
