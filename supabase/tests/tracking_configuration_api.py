"""Local PostgREST 14 integration: business conflicts return once, without retrying.
Run after tracking_configuration_conflicts.test.sql in the isolated Docker database.
No staging connection, user token, payment evidence or customer data is used.
"""
import base64, hashlib, hmac, json, secrets, subprocess, time
import urllib.request, urllib.error, urllib.parse
from contextlib import closing
import socket

DATABASE = 'constat_conflict_audit_20261017'
NAME = 'constat-conflict-postgrest-qa'
def command(*args):
    return subprocess.check_output(args, text=True).strip()
def sql(query):
    return command('docker','exec','supabase_db_constat-1','psql','-X','-U','supabase_admin','-d',DATABASE,'-Atc',query)
rest = json.loads(command('docker','inspect','supabase_rest_constat-1'))[0]
env = dict(v.split('=',1) for v in rest['Config']['Env'])
uri = urllib.parse.urlsplit(env['PGRST_DB_URI'])
uri = urllib.parse.urlunsplit((uri.scheme,uri.netloc,'/'+DATABASE,uri.query,uri.fragment))
secret=secrets.token_hex(32)
f=json.loads(sql("select json_build_object('site',p.id,'owner',m.profile_id,'metric',d.id) from public.projects p join public.organization_memberships m on m.organization_id=p.organization_id and m.role='super_admin' join public.custom_tracking_definitions d on d.project_id=p.id where p.name='Conflict B' order by p.created_at desc limit 1;"))
def encoded(value):return base64.urlsafe_b64encode(json.dumps(value,separators=(',',':')).encode()).rstrip(b'=')
parts=encoded({'alg':'HS256','typ':'JWT'})+b'.'+encoded({'sub':f['owner'],'role':'authenticated','exp':int(time.time())+120})
token=(parts+b'.'+base64.urlsafe_b64encode(hmac.new(secret.encode(),parts,hashlib.sha256).digest()).rstrip(b'=')).decode()
with closing(socket.socket()) as sock:
    sock.bind(('127.0.0.1',0)); port=sock.getsockname()[1]
try:
    command('docker','run','-d','--rm','--name',NAME,'--network',next(iter(rest['NetworkSettings']['Networks'])),
      '-p',f'127.0.0.1:{port}:3000','-e','PGRST_DB_URI='+uri,'-e','PGRST_DB_SCHEMAS=public',
      '-e','PGRST_DB_ANON_ROLE=anon','-e','PGRST_JWT_SECRET='+secret,rest['Config']['Image'])
    base=f'http://127.0.0.1:{port}'
    for attempt in range(40):
        try:
            urllib.request.urlopen(base,timeout=1).close(); break
        except (OSError,urllib.error.URLError):time.sleep(.1)
    payload={'target_project_id':f['site'],'metric_id':f['metric'],'metric_name':'Must not overwrite','metric_description':'',
      'metric_parameters':[{'id':'amount','name':'Amount','dataType':'number','unit':'kg','required':False,'showOnDashboard':True}],
      'sidebar_group':'Materials','metric_status':'active','save_mode':'edit',
      'expected_updated_at':'2000-01-01T00:00:00Z','expected_workspace_updated_at':'2000-01-01T00:00:00Z'}
    request=urllib.request.Request(base+'/rpc/save_tracking_metric',data=json.dumps(payload).encode(),headers={'Authorization':'Bearer '+token,'Content-Type':'application/json'})
    start=time.monotonic()
    try:urllib.request.urlopen(request,timeout=5);raise AssertionError('Stale save unexpectedly succeeded')
    except urllib.error.HTTPError as e:
        result=json.load(e);elapsed=time.monotonic()-start
        assert e.code==409 and result['code']=='PT409' and 'changed in another session' in result['message'],(e.code,result)
        print(json.dumps({'status':e.code,'code':result['code'],'seconds':round(elapsed,3),'message':result['message']}))
finally:
    subprocess.run(['docker','rm','-f',NAME],capture_output=True,check=False)
