"""Focused staging race test. Uses the existing empty disposable fixture only.
No payment/site configuration changes. Only generated record IDs are cleaned up.
Requires the authenticated Supabase CLI; invoke explicitly, outside unit tests.
"""
import concurrent.futures
import json
import subprocess
import tempfile
import threading
import time
import uuid

PROJECT = "ckyhjqyswmswewmkwcnb"
SITE = "91499a0b-1f64-4483-9155-4947930bc13a"
ORG = "267656d7-80f8-4793-9c8b-61d2f5b26056"
ACTOR = "23502eeb-7123-40fc-97bd-a0a04891f1dc"
ids = [str(uuid.uuid4()) for _ in range(5)]
claims = f"select set_config('request.jwt.claims','{{\"sub\":\"{ACTOR}\",\"role\":\"authenticated\"}}',true);"
auth = claims + "set local role authenticated;"

def query(sql):
    with tempfile.NamedTemporaryFile(mode="w", suffix=".sql") as f:
        f.write(sql)
        f.flush()
        return subprocess.run(["supabase", "db", "query", "--linked", "--project-ref", PROJECT, "--file", f.name], capture_output=True, text=True, timeout=60)

def require(result):
    if result.returncode:
        raise AssertionError(result.stdout + result.stderr)
    return result.stdout


def race(statements, error):
    barrier = threading.Barrier(2)
    def run(sql):
        barrier.wait()
        started = time.monotonic()
        result = query("begin;" + auth + sql + "select pg_sleep(5);commit;")
        return result, time.monotonic()-started
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(run, statements))
    successes = [r for r, _ in results if r.returncode == 0]
    failures = [r for r, _ in results if r.returncode != 0]
    assert len(successes) == len(failures) == 1, [(r.returncode,r.stdout,r.stderr) for r,_ in results]
    assert error in failures[0].stdout + failures[0].stderr, failures[0]
    print(json.dumps({"result":"PASS", "rejected_with":error, "seconds":[round(t,2) for _,t in results]}))

try:
    # Fail safely if this disposable fixture is no longer eligible/empty.
    require(query(f"""begin;{auth}
    do $$ begin
      if not exists(select 1 from public.projects where id='{SITE}' and organization_id='{ORG}' and name='Staging isolation A — 2026-09-30')
        or exists(select 1 from public.material_transactions where project_id='{SITE}')
        or exists(select 1 from public.default_tracking_entries where project_id='{SITE}')
      then raise exception 'Disposable empty fixture required';end if;
      if exists(select 1 from public.labour_attendance where project_id='{SITE}' and record_date=current_date)
      then raise exception 'Today already contains a labour record; choose another disposable fixture';end if;
    end $$;
    insert into public.material_transactions(id,organization_id,project_id,material,transaction_type,record_date,quantity,notes)
      values('{ids[0]}','{ORG}','{SITE}','steel','received',current_date,10,'Disposable concurrent integrity test');
    commit;"""))
    race([
      f"insert into public.material_transactions(id,organization_id,project_id,material,transaction_type,record_date,quantity,notes) values('{ids[1]}','{ORG}','{SITE}','steel','consumed',current_date,6,'Disposable concurrent integrity test');",
      f"insert into public.default_tracking_entries(id,organization_id,project_id,metric_id,definition,record_date,field_values) values('{ids[2]}','{ORG}','{SITE}','steel',private.default_template_snapshot('{SITE}','steel'),current_date,jsonb_build_object('date',current_date,'type','Consumed','quantity','6'));",
    ], 'Insufficient stock')
    require(query(f"""do $$ declare balance numeric;begin
      select sum(case when transaction_type='received' then quantity else -quantity end) into balance from public.material_transactions where project_id='{SITE}' and material='steel';
      select balance-coalesce(sum((field_values->>'quantity')::numeric),0) into balance from public.default_tracking_entries where id='{ids[2]}';
      if balance<>4 then raise exception 'Unexpected stock after race: %',balance;end if;
    end $$;"""))
    race([
      f"insert into public.labour_attendance(id,organization_id,project_id,record_date,labour_count,notes) values('{ids[3]}','{ORG}','{SITE}',current_date,0,'Disposable concurrent integrity test');",
      f"insert into public.default_tracking_entries(id,organization_id,project_id,metric_id,definition,record_date,field_values) values('{ids[4]}','{ORG}','{SITE}','labour',private.default_template_snapshot('{SITE}','labour'),current_date,jsonb_build_object('date',current_date,'count','10'));",
    ], 'Edit the existing count')
finally:
    # Versioned history is not browser-deletable. Only these generated QA IDs
    # are removed using the maintenance connection; application grants stay intact.
    require(query(f"""begin;{claims}
    delete from public.default_tracking_entries where project_id='{SITE}' and id in ('{ids[2]}','{ids[4]}');
    delete from public.labour_attendance where project_id='{SITE}' and id='{ids[3]}';
    delete from public.material_transactions where project_id='{SITE}' and id='{ids[1]}';
    delete from public.material_transactions where project_id='{SITE}' and id='{ids[0]}';
    commit;"""))
    print('Disposable concurrency records cleaned up; no paid dates or configuration changed.')
