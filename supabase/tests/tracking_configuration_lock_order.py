# Local-only two-connection regression. Run after tracking_configuration_conflicts.test.sql.
# This never connects to staging. All rows belong to the isolated fixture database.
import subprocess,json,time,uuid
DB='constat_conflict_audit_20261017'
BASE=['docker','exec','-i','supabase_db_constat-1','psql','-X','-U','supabase_admin','-d',DB,'-v','ON_ERROR_STOP=1','-At']
def sql(q):
 r=subprocess.run(BASE,input=q,text=True,capture_output=True,timeout=20)
 if r.returncode: raise RuntimeError(r.stderr)
 return r.stdout.strip()
f=json.loads(sql("select json_build_object('site',p.id,'owner',m.profile_id) from public.projects p join public.organization_memberships m on m.organization_id=p.organization_id and m.role='super_admin' where p.name='Conflict B' order by p.created_at desc limit 1;"))
metric=str(uuid.uuid4()); site=f['site']
auth="select set_config('request.jwt.claims','{\"sub\":\"%s\",\"role\":\"authenticated\"}',false);set role authenticated;"%f['owner']
params='[{"id":"n","name":"Number","dataType":"number","unit":"kg","required":false,"showOnDashboard":false}]'
workspace=sql("select updated_at from public.project_tracking_workspaces where id='%s';"%site)
sql(auth+f"select public.save_tracking_metric('{site}','{metric}','Concurrent fixture','','{params}','Materials','active','create',null,'{workspace}');")
sql(auth+f"update public.project_tracking_workspaces set custom_items=(select jsonb_agg(case when e->>'definitionId'='{metric}' then e||'{{\"hidden\":true}}'::jsonb else e end) from jsonb_array_elements(custom_items)e) where id='{site}';")
snapshot=json.loads(sql(f"select json_build_object('metric',d.updated_at,'workspace',w.updated_at) from public.custom_tracking_definitions d join public.project_tracking_workspaces w on w.id=d.project_id where d.id='{metric}';"))
delete=auth+f"begin;select id from public.project_tracking_workspaces where id='{site}' for update;select pg_sleep(1);select public.permanently_delete_tracking('{site}','metric','custom:{metric}',public.preview_tracking_deletion('{site}','metric','custom:{metric}')->>'signature',true);commit;"
save=auth+f"select public.save_tracking_metric('{site}','{metric}','Stale concurrent editor','','{params}','Materials','active','edit','{snapshot['metric']}','{snapshot['workspace']}');"
p=subprocess.Popen(BASE,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
p.stdin.write(delete);p.stdin.close();time.sleep(.25)
r=subprocess.run(BASE,input=save,text=True,capture_output=True,timeout=20)
p.wait(timeout=20);d=p.stderr.read()
remaining=sql(f"select count(*) from public.custom_tracking_definitions where id='{metric}';")
print(json.dumps({'deletion_exit':p.returncode,'save_exit':r.returncode,'save_error':r.stderr.strip(),'deletion_error':d.strip(),'remaining':remaining}))
if p.returncode or 'deadlock' in r.stderr.lower() or 'deleted in another session' not in r.stderr or remaining!='0':raise SystemExit(1)
