"""Run against a disposable local Supabase stack with the ConStat migrations."""

import argparse
import contextlib
import json
import re
import subprocess
import sys
import time
import uuid


def new_id():
    return str(uuid.uuid4())


def print_event(**values):
    print(json.dumps(values), flush=True)


def run_tests(container, repeats):
    assert re.fullmatch(r"supabase_db_constat-expense-[a-z0-9-]+", container), "Use an isolated expense QA stack"
    psql = ["docker", "exec", "-i", container, "psql", "-XqAt", "-U", "postgres",
            "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose"]

    def sql(query):
        result = subprocess.run(psql, input=query, capture_output=True, text=True, timeout=20)
        if result.returncode:
            raise RuntimeError(result.stderr.strip())
        return result.stdout.strip()

    def authenticated(actor):
        return ("begin; set local statement_timeout = '15s'; set local deadlock_timeout = '2s'; "
                f"set local request.jwt.claims = '{{\"sub\":\"{actor}\",\"role\":\"authenticated\"}}'; "
                "set local role authenticated;\n")

    org, outsider_org = new_id(), new_id()
    actors = [new_id() for _ in range(5)]
    a, b, reader, outsider, owner = actors
    sql("create extension if not exists pgrowlocks with schema extensions;")
    sql(f"insert into public.organizations(id,name) values ('{org}','Expense Lock QA'), ('{outsider_org}','Other Lock QA');")
    for actor in actors:
        company = outsider_org if actor == outsider else org
        role = "super_admin" if actor == owner else "employee"
        email = f"lock-{actor}@example.test"
        sql(f"""
        insert into public.employee_invitations(organization_id, invitee_email, expires_at)
          values ('{company}', '{email}', now() + interval '1 day');
        insert into auth.users(id,aud,role,email,encrypted_password,email_confirmed_at,
          raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
        values ('{actor}', 'authenticated', 'authenticated', '{email}', '', now(),
          '{{"provider":"email","providers":["email"]}}', '{{"full_name":"Expense Lock QA"}}', now(), now());
        insert into public.organization_memberships(organization_id,profile_id,role,status,approved_at)
          values ('{company}','{actor}','{role}','approved',now());
        """)

    def make_site(legacy_number):
        site = new_id()
        sql(f"""
        insert into public.projects (id,organization_id,name,site_name,location,requires_payment,next_account_number,created_by)
          values ('{site}','{org}','Expense Lock QA {site[:8]}','Expense Lock QA {site[:8]}','Local',false,{legacy_number},'{owner}');
        begin;
        set local session_replication_role = replica;
        update public.projects set start_date = (now() at time zone 'Asia/Kolkata')::date where id='{site}';
        commit;
        """)
        sql(authenticated(owner) + f"""
        insert into public.project_memberships (organization_id,project_id,profile_id,status,tracking_view_metric_ids,tracking_metric_ids)
        select '{org}','{site}', actor, 'active', array['accounts'],
          case when actor='{reader}' then '{{}}'::text[] else array['accounts'] end
        from unnest(array['{a}','{b}','{reader}']::uuid[]) actor;
        commit;
        """)
        return site

    def expense(site, actor, description, amount):
        expense_id = new_id()
        bill = f"{org}/{site}/accounts/{expense_id}/bill.jpg"
        sql(f"insert into storage.objects(bucket_id,name,owner_id) values ('constat-private-media','{bill}','{actor}');")
        statement = (f"insert into public.account_entries(id,organization_id,project_id,record_date,entry_type,description,amount,photo) "
                     f"values ('{expense_id}','{org}','{site}',(now() at time zone 'Asia/Kolkata')::date,"
                     f"'expense','{description}',{amount},'{bill}') returning id;")
        return {"id": expense_id, "creator": actor, "description": description, "amount": amount, "bill": bill}, statement

    def run_pair(site, statements):
        label = f"expense-qa-{site[:8]}"
        writer_labels = [f"{label}-{index}" for index in (1, 2)]
        with contextlib.ExitStack() as stack:
            def child(name):
                process = stack.enter_context(subprocess.Popen(
                    psql, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True))
                process.stdin.write(f"set application_name = '{name}';\n")
                process.stdin.flush()
                stack.callback(lambda: process.kill() if process.poll() is None else None)
                return process

            gate = child(label + "-gate")
            gate.stdin.write(f"begin; select pg_advisory_xact_lock(hashtextextended('default-tracking:{site}',0)); select 'locked';\n")
            gate.stdin.flush()
            assert gate.stdout.readline().strip() == ""
            assert gate.stdout.readline().strip() == "locked"
            workers = []
            started = time.monotonic()
            for actor, name, statement in zip((a, b), writer_labels, statements):
                writer = child(name)
                writer.stdin.write(authenticated(actor) + statement + "\ncommit;\n")
                writer.stdin.close()
                writer.stdin = None
                workers.append(writer)

            deadline = time.monotonic() + 8
            while time.monotonic() < deadline:
                waiting = sql(f"""select count(*) from pg_locks l join pg_stat_activity a using (pid)
                  where a.application_name in ('{writer_labels[0]}','{writer_labels[1]}') and l.locktype='advisory' and not l.granted;""")
                if waiting == "2":
                    break
                if any(worker.poll() is not None for worker in workers):
                    raise AssertionError([worker.communicate(timeout=17) if worker.poll() is not None else "waiting" for worker in workers])
                time.sleep(0.025)
            else:
                raise AssertionError("Both inserts must reach the real definition advisory lock")

            row_locks = json.loads(sql(f"""select coalesce(json_agg(json_build_object('mode', m.mode, 'pid', m.pid)), '[]')
              from extensions.pgrowlocks('public.projects') p
              cross join lateral unnest(p.modes,p.pids) as m(mode,pid)
              join pg_stat_activity a on a.pid=m.pid
              where p.locked_row=(select ctid from public.projects where id='{site}')
              and a.application_name in ('{writer_labels[0]}','{writer_labels[1]}');"""))
            print_event(phase="both-waiting-for-definition-lock", project_row_locks=row_locks)
            assert sorted(lock["mode"] for lock in row_locks) == ["For Share", "For Share"], row_locks
            gate.communicate(input="commit;\n", timeout=5)
            assert gate.returncode == 0

            waits = []
            while not all(worker.poll() is not None for worker in workers) and time.monotonic() - started < 18:
                waits = json.loads(sql(f"""select coalesce(json_agg(json_build_object('pid',pid,'event',wait_event,
                  'blocking',pg_blocking_pids(pid))), '[]') from pg_stat_activity
                  where application_name in ('{writer_labels[0]}','{writer_labels[1]}') and wait_event_type='Lock';"""))
                if {row["event"] for row in waits} >= {"advisory", "transactionid"}:
                    print_event(phase="lock-cycle-observed", waits=waits)
                    break
                time.sleep(0.015)
            results = []
            for worker in workers:
                out, error = worker.communicate(timeout=17)
                match = re.search(r"ERROR:\s+([0-9A-Z]{5}): ([^\n]+)", error)
                results.append({"exit": worker.returncode, "id": out.strip(),
                                "sqlstate": match[1] if match else None, "error": match[2] if match else None})
            return results, round((time.monotonic() - started) * 1000, 2)

    passed = True
    for repeat in range(1, repeats + 1):
        for existing in (False, True):
            start = 31 if existing else 1
            site = make_site(start)
            state = "existing" if existing else "fresh"
            if existing:
                sql(authenticated(owner) + f"""insert into public.project_tracking_workspaces(id,organization_id,project_id,default_metric_overrides)
                  values ('{site}','{org}','{site}',jsonb_build_array(
                    private.default_template_snapshot('{site}','accounts') || '{{"name":"QA Daily Expenses"}}'::jsonb));commit;""")
                _, statement = expense(site, a, "Historical fixture", 50)
                sql(authenticated(a) + statement + "commit;")
                start += 1
            else:
                assert sql(f"select count(*) from public.project_tracking_workspaces where project_id='{site}';") == "0"
            expected, statements = zip(expense(site, a, "Aggregate", 125.25), expense(site, b, "Transport", 248.75))
            initial = int(sql(f"select count(*) from public.account_entries where project_id='{site}';"))
            results, elapsed_ms = run_pair(site, statements)
            saved = json.loads(sql(f"""select coalesce(json_agg(json_build_object('id',id,'creator',created_by,
              'description',description,'amount',amount,'bill',photo,'number',entry_number,
              'snapshot_matches',tracking_definition=private.default_template_snapshot('{site}','accounts')) order by entry_number), '[]')
              from public.account_entries where project_id='{site}';"""))
            print_event(phase="result", repeat=repeat, definitions=state, initial_rows=initial, final_rows=len(saved),
                        elapsed_ms=elapsed_ms, writes=results, numbers=[row["number"] for row in saved])
            if any(result["exit"] != 0 for result in results):
                passed = False
                continue
            assert len(saved) == initial + 2
            assert [row["number"] for row in saved[initial:]] == [f"SITE-{start:04}", f"SITE-{start + 1:04}"]
            assert all(row["snapshot_matches"] for row in saved)
            for wanted in expected:
                actual = next(row for row in saved if row["id"] == wanted["id"])
                assert {key: actual[key] for key in wanted} == wanted

            assert sql(authenticated(reader) + f"select count(*) from public.account_entries where project_id='{site}';commit;") == str(len(saved))
            assert sql(authenticated(outsider) + f"select count(*) from public.account_entries where project_id='{site}';commit;") == "0"
            for actor, check in ((reader, "view-only"), (outsider, "other company"), (a, "expired"), (b, "completed")):
                if check in ("expired", "completed"):
                    status = "status='completed'" if check == "completed" else "requires_payment=true"
                    sql(f"begin; set local session_replication_role = replica; update public.projects set {status} where id='{site}'; commit;")
                _, statement = expense(site, actor, "Denied " + check, 100)
                denial = subprocess.run(psql, input=authenticated(actor) + statement + "commit;", capture_output=True, text=True, timeout=20)
                assert denial.returncode != 0 and "42501" in denial.stderr, (check, denial.stderr)
            assert int(sql(f"select count(*) from public.account_entries where project_id='{site}';")) == len(saved)
            print_event(phase="access-checks", definitions=state, denied=["view-only", "other company", "expired", "completed"])
    return passed


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("container")
    parser.add_argument("--repeats", type=int, default=1, choices=range(1, 6))
    args = parser.parse_args()
    sys.exit(0 if run_tests(args.container, args.repeats) else 1)
