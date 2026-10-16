-- Dedicated request/connection; every fixture and any mocked access function rolls
-- back even on error. No billing evidence, provider calls or customer edits.
begin;
create function pg_temp.assert(ok boolean, message text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'FAIL: %',message; end if; end $$;
create function pg_temp.actor(id uuid) returns void language plpgsql as $$ begin
 perform set_config('request.jwt.claim.sub',id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',id,'role','authenticated')::text,true);
end $$;
create function pg_temp.denied(statement text) returns void language plpgsql as $$ declare affected integer; begin
 begin execute statement; get diagnostics affected=row_count; if affected=0 then return; end if; exception when insufficient_privilege then return; end;
 raise exception 'FAIL: unauthorized statement succeeded: %',statement;
end $$;
create temp table original_sites as select id,to_jsonb(p) body from public.projects p;
select set_config('qa.org',organization_id::text,true),set_config('qa.owner',created_by::text,true) from public.projects where name='Staging paid-site test 2026-09-29';
select set_config('qa.other',id::text,true) from public.projects where name='Staging isolation B — 2026-09-30';
select pg_temp.assert(private.payment_mode()='test','staging Test Mode');
select pg_temp.assert(private.entry_window_open('2026-10-15 12:00:00Z','2026-10-16 11:59:59.999Z'),'just before deadline');
select pg_temp.assert(not private.entry_window_open('2026-10-15 12:00:00Z','2026-10-16 12:00:00Z'),'exact deadline');
select pg_temp.assert(not private.entry_window_open('2026-10-15 12:00:00Z','2026-10-16 12:00:00.001Z'),'after deadline');
select pg_temp.assert(not private.entry_window_open(null,clock_timestamp()),'missing evidence fails closed');
select pg_temp.assert(('2026-10-16 18:29:59Z'::timestamptz at time zone 'Asia/Kolkata')::date='2026-10-16','before IST midnight');
select pg_temp.assert(('2026-10-16 18:30:00Z'::timestamptz at time zone 'Asia/Kolkata')::date='2026-10-17','IST midnight');

do $$ declare employee uuid:=gen_random_uuid();site uuid;other_site uuid;org uuid:=current_setting('qa.org')::uuid; owner_id uuid:=current_setting('qa.owner')::uuid; begin
 insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
 values('00000000-0000-0000-0000-000000000000',employee,'authenticated','authenticated',employee||'@example.invalid','',now(),'{"provider":"email","providers":["email"]}',jsonb_build_object('full_name','Rollback entry window','username','window_'||substr(employee::text,1,8)),now(),now());
 insert into public.organization_memberships(organization_id,profile_id,role,status,approved_at,approved_by) values(org,employee,'employee','approved',now(),owner_id);
 insert into public.projects(organization_id,name,site_name,location,requires_payment,created_by,updated_by) values(org,'Entry window rollback','Rollback','Test',false,owner_id,owner_id) returning id into site;
 insert into public.projects(organization_id,name,site_name,location,requires_payment,created_by,updated_by) values(org,'Entry window other rollback','Rollback','Test',false,owner_id,owner_id) returning id into other_site;
 insert into public.project_memberships(organization_id,project_id,profile_id,status,granted_by) values(org,site,employee,'active',owner_id);
 perform set_config('qa.site',site::text,true);perform set_config('qa.site2',other_site::text,true);perform set_config('qa.employee',employee::text,true);
end $$;
select pg_temp.actor(current_setting('qa.owner')::uuid);
set local role authenticated;
do $$ declare site uuid:=current_setting('qa.site')::uuid;org uuid:=current_setting('qa.org')::uuid;metric uuid:=gen_random_uuid(); person uuid; day date:=(clock_timestamp() at time zone 'Asia/Kolkata')::date; begin
 perform public.save_tracking_metric(site,metric,'Window QA activity','', '[{"id":"quantity","name":"Quantity","dataType":"number","unit":"m","required":true,"showOnDashboard":true}]','Daily Work');
 perform set_config('qa.metric',metric::text,true);
 update public.project_memberships set tracking_metric_ids=array['labour','attendance','cement','issues','work','custom:'||metric] where project_id=site and profile_id=current_setting('qa.employee')::uuid;
 insert into public.technical_employees(organization_id,project_id,name,designation) values(org,site,'Window QA','Test') returning id into person;
 perform set_config('qa.person',person::text,true);
 -- Admin exemption: past and future dates both allowed without relaxing other guards.
 insert into public.labour_attendance(organization_id,project_id,record_date,labour_count) values(org,site,day-20,0),(org,site,day+20,1);
end $$;
select pg_temp.actor(current_setting('qa.employee')::uuid);
do $$ declare site uuid:=current_setting('qa.site')::uuid;org uuid:=current_setting('qa.org')::uuid;metric uuid:=current_setting('qa.metric')::uuid; entry_id uuid; stamp timestamptz;day date:=(clock_timestamp() at time zone 'Asia/Kolkata')::date;sheet jsonb;begin
 insert into public.labour_attendance(organization_id,project_id,record_date,labour_count,created_at,entry_created_at)
 values(org,site,day,0,'2099-01-01','2099-01-01') returning labour_attendance.id,entry_created_at into entry_id,stamp;
 perform set_config('qa.record',entry_id::text,true);
 perform pg_temp.assert(stamp between clock_timestamp()-interval '5 seconds' and clock_timestamp(),'insert uses server time');
 update public.labour_attendance set labour_count=2,created_at='2099-01-01',entry_created_at='2099-01-01' where labour_attendance.id=entry_id;
 perform pg_temp.assert((select entry_created_at=stamp and created_at=stamp from public.labour_attendance r where r.id=entry_id),'editing cannot reset timestamps');
 perform pg_temp.denied(format('update public.labour_attendance set record_date=%L where id=%L',day+1,entry_id));
 perform pg_temp.denied(format('insert into public.labour_attendance(organization_id,project_id,record_date,labour_count) values(%L,%L,%L,0)',org,site,day-1));
 perform pg_temp.denied(format('insert into public.labour_attendance(organization_id,project_id,record_date,labour_count) values(%L,%L,%L,0)',org,site,day+1));
 insert into public.custom_tracking_entries(organization_id,project_id,definition_id,record_date,parameter_values) values(org,site,metric,day,'{"quantity":"0"}') returning custom_tracking_entries.id into entry_id;
 perform set_config('qa.custom',entry_id::text,true);
 update public.custom_tracking_entries set parameter_values='{"quantity":"2"}' where custom_tracking_entries.id=entry_id;
 perform pg_temp.denied(format('insert into public.custom_tracking_entries(organization_id,project_id,definition_id,record_date,parameter_values) values(%L,%L,%L,%L,''{"quantity":"1"}'')',org,site,metric,day-1));
 insert into public.material_transactions(organization_id,project_id,material,transaction_type,quantity,record_date) values(org,site,'cement','received',10,day);
 insert into public.material_transactions(organization_id,project_id,material,transaction_type,quantity,record_date) values(org,site,'cement','consumed',1,day);
 sheet:=jsonb_build_array(jsonb_build_object('employee_id',current_setting('qa.person'),'status','present','notes',''));
 perform public.save_technical_attendance_day(site,day,sheet);
 select min(entry_created_at) into stamp from public.technical_attendance where project_id=site;
 perform public.save_technical_attendance_day(site,day,replace(sheet::text,'present','absent')::jsonb);
 perform pg_temp.assert((select min(entry_created_at)=stamp from public.technical_attendance where project_id=site),'attendance upsert preserves creation');
 begin
  perform public.save_technical_attendance_day(site,day-1,sheet);
  raise exception 'FAIL: backdated attendance creation succeeded';
 exception when check_violation then null; end;
 perform pg_temp.assert(not exists(select 1 from public.projects where projects.id=current_setting('qa.site2')::uuid),'no other-site assignment');
end $$;
-- An existing yesterday sheet remains editable within its original window,
-- even when another employee has been added since that sheet was created.
select pg_temp.actor(current_setting('qa.owner')::uuid);
do $$ declare site uuid:=current_setting('qa.site')::uuid; org uuid:=current_setting('qa.org')::uuid; begin
 perform public.save_technical_attendance_day(site,(clock_timestamp() at time zone 'Asia/Kolkata')::date-1,
 jsonb_build_array(jsonb_build_object('employee_id',current_setting('qa.person'),'status','present','notes','')));
 insert into public.technical_employees(organization_id,project_id,name,designation,status) values(org,site,'Later employee','Test','inactive');
 -- Active would also be included on today's whole sheet; activate only during
 -- this check so subsequent today's-sheet fixtures remain deliberately small.
 update public.technical_employees set status='active' where project_id=site and name='Later employee';
end $$;
select pg_temp.actor(current_setting('qa.employee')::uuid);
select public.save_technical_attendance_day(current_setting('qa.site')::uuid,(clock_timestamp() at time zone 'Asia/Kolkata')::date-1,
 jsonb_build_array(jsonb_build_object('employee_id',current_setting('qa.person'),'status','absent','notes','edited yesterday within original window')));
select pg_temp.assert((select status='absent' from public.technical_attendance where project_id=current_setting('qa.site')::uuid and record_date=(clock_timestamp() at time zone 'Asia/Kolkata')::date-1),'yesterday edit does not require new backdated rows');
select pg_temp.actor(current_setting('qa.owner')::uuid);
update public.technical_employees set status='inactive' where project_id=current_setting('qa.site')::uuid and name='Later employee';
select pg_temp.actor(current_setting('qa.employee')::uuid);
-- Attachment modification is governed by the same original-entry deadline.
do $$ declare entry_id uuid; path text; org uuid:=current_setting('qa.org')::uuid; site uuid:=current_setting('qa.site')::uuid; begin
 insert into public.site_issues(organization_id,project_id,record_date,type,title,description,severity,status)
 values(org,site,(clock_timestamp() at time zone 'Asia/Kolkata')::date,'other','Window QA','Disposable issue','low','open') returning id into entry_id;
 perform set_config('qa.issue',entry_id::text,true);
 path:=org||'/'||site||'/issues/'||entry_id||'/photo.jpg';
 perform set_config('qa.media',path,true);
 insert into storage.objects(bucket_id,name,owner_id) values('constat-private-media',path,current_setting('qa.employee'));
end $$;
-- Simulate old entries ONLY in newly generated disposable records, within rollback.
reset role;
alter table public.labour_attendance disable trigger user;
update public.labour_attendance set entry_created_at=clock_timestamp()-interval '24 hours' where project_id=current_setting('qa.site')::uuid;
alter table public.labour_attendance enable trigger user;
alter table public.custom_tracking_entries disable trigger user;
update public.custom_tracking_entries set entry_created_at=clock_timestamp()-interval '25 hours' where project_id=current_setting('qa.site')::uuid;
alter table public.custom_tracking_entries enable trigger user;
alter table public.technical_attendance disable trigger user;
update public.technical_attendance set entry_created_at=clock_timestamp()-interval '25 hours' where project_id=current_setting('qa.site')::uuid;
alter table public.technical_attendance enable trigger user;
alter table public.site_issues disable trigger user;
update public.site_issues set entry_created_at=clock_timestamp()-interval '25 hours' where id=current_setting('qa.issue')::uuid;
alter table public.site_issues enable trigger user;
set local role authenticated;
do $$ declare site uuid:=current_setting('qa.site')::uuid;sheet jsonb;begin
 perform pg_temp.denied(format('update public.labour_attendance set labour_count=4,entry_created_at=clock_timestamp() where id=%L',current_setting('qa.record')));
 perform pg_temp.denied(format('delete from public.labour_attendance where id=%L',current_setting('qa.record')));
 perform pg_temp.denied(format('update public.custom_tracking_entries set parameter_values=''{"quantity":"3"}'' where id=%L',current_setting('qa.custom')));
 select jsonb_agg(jsonb_build_object('employee_id',employee_id,'status',status,'notes',coalesce(notes,''),'tracking_values',tracking_values)) into sheet from public.technical_attendance where project_id=site and record_date=(clock_timestamp() at time zone 'Asia/Kolkata')::date;
 perform public.save_technical_attendance_day(site,(clock_timestamp() at time zone 'Asia/Kolkata')::date,sheet);
 perform pg_temp.denied(format('select public.save_technical_attendance_day(%L,%L,%L::jsonb)',site,(clock_timestamp() at time zone 'Asia/Kolkata')::date,replace(sheet::text,'absent','present')::jsonb));
 perform pg_temp.assert(exists(select 1 from public.labour_attendance where id=current_setting('qa.record')::uuid),'locked history remains readable');
 perform pg_temp.assert(not private.media_entry_window_open(current_setting('qa.media')),'locked attachment cannot be modified');
 perform pg_temp.denied(format('insert into storage.objects(bucket_id,name,owner_id) values(''constat-private-media'',%L,%L)',replace(current_setting('qa.media'),'photo.jpg','replacement.jpg'),current_setting('qa.employee')));
 perform pg_temp.denied(format('delete from storage.objects where name=%L',current_setting('qa.media')));
 perform pg_temp.assert(exists(select 1 from storage.objects where name=current_setting('qa.media')),'locked media delete is denied by RLS');
end $$;
select pg_temp.actor(current_setting('qa.owner')::uuid);
update public.labour_attendance set labour_count=5 where id=current_setting('qa.record')::uuid;
-- Versioned defaults use the same guard, including final mapped work date.
do $$ declare site uuid:=current_setting('qa.site')::uuid;org uuid:=current_setting('qa.org')::uuid;config jsonb;entry_id uuid;day date:=(clock_timestamp() at time zone 'Asia/Kolkata')::date;begin
 config:=private.default_template_snapshot(site,'labour');
 config:=jsonb_set(config,'{parameters}','[{"id":"date","name":"Work date","dataType":"date","unit":"","required":true,"showOnDashboard":false},{"id":"notes","name":"Notes","dataType":"text","unit":"","required":false,"showOnDashboard":false}]');
 update public.project_tracking_workspaces set default_metric_overrides=jsonb_build_array(config) where project_id=site;
 config:=private.default_template_snapshot(site,'labour');
 perform pg_temp.actor(current_setting('qa.employee')::uuid);
 insert into public.default_tracking_entries(organization_id,project_id,metric_id,definition,field_values,record_date) values(org,site,'labour',config,jsonb_build_object('date',day,'notes','QA'),day) returning default_tracking_entries.id into entry_id;
 perform set_config('qa.versioned',entry_id::text,true);
 update public.default_tracking_entries set field_values=jsonb_build_object('date',day,'notes','Edited') where default_tracking_entries.id=entry_id;
 perform pg_temp.denied(format('update public.default_tracking_entries set field_values=%L::jsonb where id=%L',jsonb_build_object('date',day+1,'notes','Moved'),entry_id));
 perform pg_temp.denied(format('insert into public.default_tracking_entries(organization_id,project_id,metric_id,definition,field_values,record_date) values(%L,%L,''labour'',%L::jsonb,%L::jsonb,%L)',org,site,config,jsonb_build_object('date',day-1),day));
end $$;
reset role;
alter table public.default_tracking_entries disable trigger user;
update public.default_tracking_entries set entry_created_at=clock_timestamp()-interval '24 hours' where id=current_setting('qa.versioned')::uuid;
alter table public.default_tracking_entries enable trigger user;
set local role authenticated;
select pg_temp.denied(format('update public.default_tracking_entries set field_values=field_values where id=%L',current_setting('qa.versioned')));
select pg_temp.actor(current_setting('qa.owner')::uuid);
update public.default_tracking_entries set field_values=field_values where id=current_setting('qa.versioned')::uuid;
-- Existing completion and expiry restrictions still bind Super Admins.
reset role;
insert into public.project_completions(project_id,organization_id,completed_by,payment_mode) values(current_setting('qa.site')::uuid,current_setting('qa.org')::uuid,current_setting('qa.owner')::uuid,'test');
update public.projects set status='completed' where id=current_setting('qa.site')::uuid;
set local role authenticated;
select pg_temp.denied(format('update public.labour_attendance set labour_count=8 where id=%L',current_setting('qa.record')));
reset role;
do $$ declare entry_id uuid;begin
 insert into public.labour_attendance(organization_id,project_id,record_date,labour_count)
 values(current_setting('qa.org')::uuid,current_setting('qa.site2')::uuid,current_date,1) returning id into entry_id;
 perform set_config('qa.expired_record',entry_id::text,true);
end $$;
insert into public.project_completions(project_id,organization_id,completed_by,payment_mode,reopened_at,reopened_by) values(current_setting('qa.site2')::uuid,current_setting('qa.org')::uuid,current_setting('qa.owner')::uuid,'test',now(),current_setting('qa.owner')::uuid);
create or replace function private.billing_project_covered(target_project_id uuid) returns boolean language sql stable security definer set search_path='' as $$select false$$;
set local role authenticated;
select pg_temp.denied(format('update public.labour_attendance set labour_count=8 where id=%L',current_setting('qa.expired_record')));
select pg_temp.assert(exists(select 1 from public.labour_attendance where id=current_setting('qa.expired_record')::uuid),'expiry preserves viewing');
reset role;
select pg_temp.assert(not exists(select 1 from original_sites b join public.projects p using(id) where to_jsonb(p)<>b.body),'all existing sites unchanged');
select 'PASS: employee/admin windows, current IST work date, immutable timestamps, attendance upserts, native/custom/versioned entries, direct SQL authorization, history, completion, expiry and isolation. All fixtures rolled back.' result;
rollback;
