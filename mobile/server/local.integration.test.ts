import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import type { SupabaseClient } from "@supabase/supabase-js";
import { dailyRecordHref } from "@/lib/daily-report-navigation";
import { displayDate, shiftDay } from "@/lib/format";
import type { AttendanceDay, AttendanceSave, DailyActivity, MetricGroup, RecordsDay, ReferenceRegister, Startup, Workspace } from "../shared/contracts";
import { createMobileApi } from "./node-api";
import { localStack, makeFixture } from "./local-fixture";
import { MobileSessions } from "./sessions";

test("the mobile API scopes access and persists an attendance sheet on the website backend", { timeout: 90000 }, async t => {
  const stack = localStack();
  const fixture = await makeFixture(stack);
  const sessionDirectory = mkdtempSync(join(tmpdir(), "constat-permission-"));
  const sessions = new MobileSessions(sessionDirectory);
  const api = createMobileApi({ ...stack, sessions });
  let dropAttendanceReply = false;
  let droppedReplies = 0;
  const server = createServer((request, response) => {
    if (dropAttendanceReply && request.method === "PUT" && request.url?.includes("/attendance?")) {
      const end = response.end.bind(response);
      response.end = ((...args: Parameters<typeof end>) => {
        if (dropAttendanceReply && response.statusCode === 200) {
          dropAttendanceReply = false;
          droppedReplies++;
          response.write("{", () => response.destroy());
          return response;
        }
        return end(...args);
      }) as typeof response.end;
    }
    api(request, response);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    const closed = once(server, "close");
    server.close();
    await closed;
    sessions.close();
    rmSync(sessionDirectory, { recursive: true, force: true });
  });
  const url = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  const { date, north, south, history, unassigned, otherCompanySite, workItem } = fixture;

  async function request<T>(path: string, token?: string, method = "GET", body?: unknown, timing = false) {
    const response = await fetch(url + path, { method, headers: {
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(timing ? { "x-constat-timing": "1" } : {}),
    }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, data: response.status === 204 ? undefined as T : await response.json() as T,
      timing: response.headers.get("server-timing") };
  }
  async function login(account: { email: string; password: string }) {
    const result = await request<{ token: string }>("/v1/session", undefined, "POST", { email: account.email, password: account.password });
    assert.equal(result.status, 201, JSON.stringify(result.data?.token ? { status: result.status } : result.data));
    assert.match(result.data.token, /^[A-Za-z0-9_-]{43}$/);
    return result.data.token;
  }
  async function get<T>(path: string, token: string) {
    const result = await request<T>(path, token);
    assert.equal(result.status, 200, JSON.stringify(result.data));
    return result.data;
  }
  const resource = (siteId: string, suffix: string) => "/v1/sites/" + siteId + "/" + suffix;
  const sheet = (siteId: string, day = date) => resource(siteId, "attendance?date=" + day);
  const daily = (siteId: string, day = date) => resource(siteId, "on-site?date=" + day);
  const metrics = (siteId: string) => resource(siteId, "metrics");
  const tokens = await Promise.all([login(fixture.owner), login(fixture.employee), login(fixture.coAdmin)]);
  const [owner, employee, coAdmin] = tokens;

  await t.test("the app session can only use operational routes for every role", async () => {
    assert.equal((await request("/v1/workspace")).status, 401);
    assert.equal((await request("/v1/startup?site=" + north)).status, 401);
    assert.equal((await request("/v1/session", undefined, "POST", { email: fixture.employee.email, password: "Wrong password" })).status, 401);
    for (const [token, role] of [[owner, "Super Admin"], [employee, "Employee"], [coAdmin, "Co-admin"]] as const) {
      const self = await get<Workspace>("/v1/workspace", token);
      assert.equal(self.today, date);
      assert.ok(self.profile.email.endsWith("@example.test"));
      assert.ok(self.sites.every(site => /^Mobile QA /.test(site.companyName ?? "")));
      assert.equal(self.sites.find(site => site.id === north)?.role, role);
      for (const path of ["/dashboard", "/v1/reports", "/v1/sites/" + north + "/summary",
        "/v1/sites/" + north + "/rates", "/v1/users", "/v1/billing"]) {
        assert.equal((await request(path, token)).status, 404);
      }
      assert.equal((await request(resource(north, "references?metric=employees"), token, "PUT", {})).status, 404);
    }
  });

  await t.test("returning startup loads only the authorized selected site and handles missing hints", async () => {
    const saved = await request<Startup>("/v1/startup?site=" + north, employee, "GET", undefined, true);
    assert.equal(saved.status, 200);
    assert.equal(saved.data.profile.id, fixture.employee.id);
    assert.equal(saved.data.today, date);
    assert.equal(saved.data.site?.id, north);
    assert.match(saved.data.site?.companyName ?? "", /^Mobile QA /);
    assert.equal(saved.data.sites, undefined);
    assert.deepEqual(saved.data.activity, await get<DailyActivity>(daily(north), employee));
    const legacy = await request<Workspace>("/v1/workspace?initialSite=" + north, employee, "GET", undefined, true);
    assert.equal(legacy.status, 200);
    const reads = (value: string | null) => {
      const match = /data-http;dur=[\d.]+;desc="(\d+)"/.exec(value ?? "");
      assert.ok(match);
      return Number(match[1]);
    };
    assert.ok(reads(saved.timing) < reads(legacy.timing));

    for (const hint of [otherCompanySite, unassigned, "invalid-id", null]) {
      const fallback = await get<Startup>("/v1/startup" + (hint ? "?site=" + hint : ""), coAdmin);
      assert.equal(fallback.site?.id, north);
      assert.deepEqual(fallback.sites?.map(site => site.id), [north]);
      assert.deepEqual(fallback.activity, await get<DailyActivity>(daily(north), coAdmin));
    }
    const readOnly = await get<Startup>("/v1/startup?site=" + history, employee);
    assert.equal(readOnly.site?.id, history);
    assert.equal(readOnly.site?.readOnly, true);
    assert.equal(readOnly.activity?.workforce?.attendanceWritable, false);
  });

  await t.test("sites, tracking definitions and daily data stay scoped when switching", async () => {
    const employeeSites = (await get<Workspace>("/v1/workspace", employee)).sites;
    assert.deepEqual(new Set(employeeSites.map(site => site.id)), new Set([north, south, history]));
    assert.equal(employeeSites.find(site => site.id === history)?.readOnly, true);
    assert.deepEqual((await get<Workspace>("/v1/workspace", coAdmin)).sites.map(site => site.id), [north]);
    for (const site of [unassigned, otherCompanySite]) {
      assert.equal((await request(daily(site), employee)).status, 403);
      assert.equal((await request(sheet(site), employee, "PUT", {})).status, 403);
    }
    assert.equal((await request(daily(south), coAdmin)).status, 403);
    assert.equal((await request(daily(otherCompanySite), owner)).status, 403);
    assert.deepEqual((await get<MetricGroup[]>(metrics(north), employee)).flatMap(group => group.metrics.map(item => item.id)), ["attendance"]);
    const workSheet = (await get<MetricGroup[]>(metrics(north), owner)).flatMap(group => group.metrics).find(item => item.id === "work-log");
    assert.equal(workSheet?.screen, "records");
    const work = await get<RecordsDay>(resource(north, "records?metric=work-log&date=" + date), owner);
    assert.ok(work.workItems?.some(item => item.id === "custom:" + workItem && item.detail === "m³"));
    assert.equal((await request(resource(north, "references?metric=employees"), employee)).status, 403);
    const staff = await get<DailyActivity>(daily(north), employee);
    const startup = await get<Workspace>("/v1/workspace?initialSite=" + north, employee);
    assert.deepEqual(startup.initialActivity, { siteId: north, day: date, activity: staff });
    assert.equal((await get<Workspace>("/v1/workspace?initialSite=" + history, employee)).initialActivity?.siteId, history);
    const deniedHint = await get<Workspace>("/v1/workspace?initialSite=" + otherCompanySite, coAdmin);
    assert.deepEqual(deniedHint.sites.map(site => site.id), [north]);
    assert.equal(deniedHint.initialActivity?.siteId, north);
    const { quickActions, ...sections } = staff;
    assert.deepEqual(Object.keys(sections), ["workforce"]);
    assert.equal(staff.workforce?.attendanceWritable, true);
    assert.deepEqual(quickActions, [{ id: "attendance", label: "Daily Attendance" }]);
    for (const [site, day] of [[south, date], [history, date], [north, shiftDay(date, -2)]] as const) {
      const viewOnly = await get<DailyActivity>(daily(site, day), employee);
      assert.equal(viewOnly.workforce?.attendanceWritable, false);
      assert.deepEqual(viewOnly.quickActions, []);
    }
    assert.deepEqual((await get<DailyActivity>(daily(north) + "&view=report", owner)).work,
      [{ id: "custom:" + workItem + ":m³", itemId: "custom:" + workItem, label: "Mobile QA excavation", quantity: 9, unit: "m³" }]);
    assert.doesNotMatch(JSON.stringify(await get<DailyActivity>(daily(north), owner)), /48731|438579/);
    const southDay = await get<AttendanceDay>(sheet(south), employee);
    assert.deepEqual(southDay.rows.map(row => row.name), ["South Engineer"]);
    assert.deepEqual((await get<AttendanceDay>(sheet(north), employee)).rows.map(row => row.name), ["North Engineer", "North Operator"]);
    assert.equal(southDay.canEdit, false);
    assert.equal((await get<AttendanceDay>(sheet(north), coAdmin)).canEdit, false);
    const northDay = await get<AttendanceDay>(sheet(north), coAdmin);
    assert.equal((await request(sheet(north), coAdmin, "PUT", { revision: northDay.revision, submissionId: randomUUID(),
      entries: [{ employeeId: fixture.roster[0].id, status: "present", notes: "", values: {} }] })).status, 403);
    const historyDay = await get<AttendanceDay>(sheet(history), employee);
    assert.equal(historyDay.rows[0].saved?.status, "present");
    assert.equal((await request(sheet(history), employee, "PUT", { revision: historyDay.revision, submissionId: randomUUID(),
      entries: [{ employeeId: fixture.roster[3].id, status: "present", notes: "", values: {} }] })).status, 403);
    assert.equal((await get<AttendanceDay>(sheet(north, shiftDay(date, -2)), employee)).canEdit, false);
  });

  await t.test("whole-day validation, save, refresh and retry share the website’s records", async () => {
    const before = await get<AttendanceDay>(sheet(north), employee);
    assert.equal(before.rows.length, 2);
    assert.ok(before.canEdit);
    assert.ok(before.rows.every(row => row.saved === null));
    const entries = before.rows.map((row, index) => ({
      employeeId: row.employeeId,
      status: index === 0 ? "present" : "absent",
      notes: index === 0 ? "Saved via ConStat mobile QA" : "",
      values: {},
    }));
    const submission = { revision: before.revision, submissionId: randomUUID(), entries };
    const olderClient = await request<{ error: string }>(sheet(north), employee, "PUT", { entries });
    assert.equal(olderClient.status, 428);
    assert.match(olderClient.data.error, /Update ConStat/);
    assert.equal((await request(sheet(north), employee, "PUT", { ...submission, entries: entries.slice(1) })).status, 409);
    const unchanged = await get<AttendanceDay>(sheet(north), employee);
    assert.equal(unchanged.revision, before.revision);
    assert.ok(unchanged.rows.every(row => row.saved === null));
    const committed = await request<AttendanceDay>(sheet(north), employee, "PUT", submission);
    assert.equal(committed.status, 200, JSON.stringify(committed.data));
    assert.deepEqual(committed.data.rows.map(row => row.saved?.status), ["present", "absent"]);
    assert.notEqual(committed.data.revision, before.revision);
    assert.equal(committed.data.submissionApplied, true);
    assert.deepEqual((await request<AttendanceDay>(sheet(north), employee, "PUT", submission)).data, committed.data);
    assert.equal((await request(sheet(north), employee, "PUT", { ...submission,
      entries: entries.map(entry => ({ ...entry, notes: "Different request using the same ID" })) })).status, 409);
    assert.deepEqual((await get<AttendanceDay>(sheet(north), employee)).rows, committed.data.rows);
    assert.deepEqual((await get<DailyActivity>(daily(north), employee)).workforce?.attendance, { present: 1, absent: 1 });
    const webActor = fixture.client();
    assert.equal((await webActor.auth.signInWithPassword({ email: fixture.employee.email, password: fixture.employee.password })).error, null);
    const records = await webActor.from("technical_attendance").select("employee_id,status,notes")
      .eq("project_id", north).eq("record_date", date);
    assert.equal(records.error, null);
    assert.equal(records.data?.length, 2);
    assert.equal(records.data?.find(row => row.status === "present")?.notes, "Saved via ConStat mobile QA");
  });

  const webBase = process.env.MOBILE_QA_WEB_URL;
  if (webBase) await t.test("a signed-in employee sees the saved sheet on the local website", async () => {
    const web = new URL(webBase);
    assert.equal(web.protocol, "http:");
    assert.ok(["localhost", "127.0.0.1"].includes(web.hostname));
    const { chromium } = await import("playwright");
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 390, height: 850 } });
      await page.goto(new URL("/login", web).href);
      await page.getByRole("textbox", { name: /Email Address/ }).fill(fixture.employee.email);
      await page.locator('input[name="password"]').fill(fixture.employee.password);
      await page.getByRole("button", { name: "Login", exact: true }).click();
      await page.waitForURL(/\/on-site/);
      const link = dailyRecordHref("/attendance", north, date, { viewDate: date });
      await page.goto(new URL(link, web).href);
      await page.getByRole("heading", { name: displayDate(date), exact: true }).waitFor();
      await page.getByRole("row").filter({ hasText: "North Engineer" }).getByText("Present", { exact: true }).waitFor();
      await page.getByText("Saved via ConStat mobile QA", { exact: true }).waitFor();
      await page.getByRole("row").filter({ hasText: "North Operator" }).getByText("Absent", { exact: true }).waitFor();
    } finally {
      await browser.close();
    }
  });

  function daySubmission(day: AttendanceDay, status: "present" | "absent", notes: string): AttendanceSave {
    return { revision: day.revision, submissionId: randomUUID(), entries: day.rows.map(row =>
      ({ employeeId: row.employeeId, status, notes, values: row.saved?.values ?? {} })) };
  }

  // Hold the winning transaction open until PostgREST is waiting on its
  // advisory lock. This exercises the database guard after both API reads
  // have seen the same committed revision, without relying on request timing.
  async function overlap(day: string) {
    const [ownerDay, employeeDay] = await Promise.all([
      get<AttendanceDay>(sheet(north, day), owner), get<AttendanceDay>(sheet(north, day), employee),
    ]);
    assert.equal(ownerDay.revision, employeeDay.revision);
    const winner = daySubmission(ownerDay, "present", "First client");
    const loser = daySubmission(employeeDay, "absent", "Stale client");
    const docker = ["exec", "-i", stack.container, "psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "postgres"];
    const child = spawn("docker", docker, { stdio: ["pipe", "pipe", "pipe"], timeout: 20_000 });
    const closed = once(child, "close");
    let stderr = "";
    child.stderr.setEncoding("utf8").on("data", chunk => { stderr += chunk; });
    const quote = (value: string) => "'" + value.replaceAll("'", "''") + "'";
    const entries = winner.entries.map(entry => ({
      employee_id: entry.employeeId, status: entry.status, notes: entry.notes, tracking_values: entry.values,
    }));

    let contender: Promise<Awaited<ReturnType<typeof request<{ error: string }>>>> | undefined;
    try {
      const ready = new Promise<number>((resolve, reject) => {
        let output = "";
        child.stdout.setEncoding("utf8").on("data", chunk => {
          output += chunk;
          const match = /ready:(\d+)\n/.exec(output);
          if (match) resolve(Number(match[1]));
        });
        child.once("error", reject);
        child.once("close", () => reject(new Error(stderr || "The first attendance transaction ended early.")));
      });
      child.stdin.write(`begin;
        set local idle_in_transaction_session_timeout = '15s';
        set local role authenticated;
        select set_config('request.jwt.claims', ${quote(JSON.stringify({ sub: fixture.owner.id, role: "authenticated" }))}, true);
        select public.save_mobile_technical_attendance_day(
          ${quote(north)}, ${quote(day)}, ${quote(winner.revision)}, ${quote(winner.submissionId)}, ${quote(JSON.stringify(entries))});
        select 'ready:' || pg_backend_pid();
      `);
      const pid = await ready;
      contender = request<{ error: string }>(sheet(north, day), employee, "PUT", loser);
      const deadline = Date.now() + 7000;
      let blocked = false;
      while (!blocked && Date.now() < deadline) {
        blocked = execFileSync("docker", [...docker, "-c", `select exists (
          select from pg_stat_activity where wait_event = 'advisory' and ${pid} = any(pg_blocking_pids(pid))
        );`], { encoding: "utf8", timeout: 3000 }).trim() === "t";
        if (!blocked) await pause(50);
      }
      assert.ok(blocked, "The competing API write must reach the database lock before the first one commits.");
      child.stdin.end("commit;\n");
      assert.equal((await closed)[0], 0, stderr);
      const rejected = await contender;
      assert.equal(rejected.status, 409);
      assert.match(rejected.data.error, /Newer attendance was saved/);

      const current = await get<AttendanceDay>(sheet(north, day), employee);
      assert.notEqual(current.revision, winner.revision);
      assert.deepEqual(current.rows.map(row => [row.saved?.status, row.saved?.notes]), [
        ["present", "First client"], ["present", "First client"],
      ]);
      assert.equal((await get<AttendanceDay>(sheet(north, day) + "&submissionId=" + winner.submissionId, owner)).submissionApplied, true);
      assert.equal((await get<AttendanceDay>(sheet(north, day) + "&submissionId=" + winner.submissionId, employee)).submissionApplied, false);
      assert.equal((await get<AttendanceDay>(sheet(north, day) + "&submissionId=" + loser.submissionId, employee)).submissionApplied, false);
    } finally {
      if (!child.stdin.writableEnded) child.stdin.end("rollback;\n");
      await closed.catch(() => {});
      await contender?.catch(() => {});
    }
  }

  await t.test("two overlapping first saves of an empty day produce exactly one complete set of marks", async () => {
    const previous = shiftDay(date, -1);
    assert.ok((await get<AttendanceDay>(sheet(north, previous), employee)).rows.every(row => row.saved === null));
    await overlap(previous);
  });

  await t.test("two overlapping corrections cannot replace each other's marks", async () => {
    await overlap(date);
  });

  await t.test("website corrections invalidate a mobile draft and a lost response still has a receipt", async () => {
    const before = await get<AttendanceDay>(sheet(north), employee);
    const lost = daySubmission(before, "absent", "Committed with a lost reply");
    dropAttendanceReply = true;
    await assert.rejects(request(sheet(north), employee, "PUT", lost));
    assert.equal(droppedReplies, 1);
    const after = await get<AttendanceDay>(sheet(north), employee);
    const stale = daySubmission(after, "absent", "Would overwrite website notes");
    const { error } = await fixture.ownerClient.from("technical_attendance")
      .update({ status: "present", notes: "Website single-mark correction" }).eq("id", after.rows[0].recordId!);
    assert.equal(error, null);
    assert.equal((await request(sheet(north), employee, "PUT", stale)).status, 409);

    const confirmation = await get<AttendanceDay>(sheet(north) + "&submissionId=" + lost.submissionId, employee);
    assert.equal(confirmation.submissionApplied, true);
    assert.notEqual(confirmation.revision, after.revision);
    assert.deepEqual(confirmation.rows.map(row => row.saved?.notes), ["Website single-mark correction", "Committed with a lost reply"]);
    const retry = await request<AttendanceDay>(sheet(north), employee, "PUT", lost);
    assert.equal(retry.status, 200);
    assert.deepEqual(retry.data, confirmation);
  });

  await t.test("the website's versioned whole-day save and clear both invalidate a stale mobile revision", async () => {
    const threeDaysAgo = shiftDay(date, -3);
    const current = await get<AttendanceDay>(sheet(north, threeDaysAgo), owner);
    const stale = daySubmission(current, "absent", "Old empty day");
    assert.ok(current.rows.every(row => row.saved === null));
    // The website staging migrations add these RPCs independently of the mobile branch's generated types.
    const website = fixture.ownerClient as SupabaseClient;
    const target = { target_project_id: north, target_date: threeDaysAgo };
    const entries = current.rows.map(row => ({ employee_id: row.employeeId, status: "present", notes: "Website day" }));
    const legacy = await website.rpc("save_technical_attendance_day", { ...target, attendance_entries: entries });
    assert.equal(legacy.error?.code, "PT428");
    const wholeDay = await website.rpc("save_web_technical_attendance_day", {
      ...target, expected_revision: current.revision, target_submission_id: randomUUID(), attendance_entries: entries,
    });
    assert.equal(wholeDay.error, null);
    assert.equal((await request(sheet(north, threeDaysAgo), owner, "PUT", stale)).status, 409);

    const direct = await fixture.ownerClient.from("technical_attendance").delete()
      .eq("project_id", north).eq("organization_id", fixture.companyId).eq("record_date", threeDaysAgo);
    assert.equal(direct.error?.code, "42501");
    const saved = await get<AttendanceDay>(sheet(north, threeDaysAgo), owner);
    assert.ok(saved.rows.every(row => row.saved?.notes === "Website day"));
    const cleared = await website.rpc("clear_technical_attendance_day", {
      ...target, expected_revision: saved.revision, target_submission_id: randomUUID(),
    });
    assert.equal(cleared.error, null);
    const emptyAgain = await get<AttendanceDay>(sheet(north, threeDaysAgo), owner);
    assert.ok(emptyAgain.rows.every(row => row.saved === null));
    assert.notEqual(emptyAgain.revision, current.revision);
    assert.equal((await request(sheet(north, threeDaysAgo), owner, "PUT", stale)).status, 409);
  });

  await t.test("the Employees register exposes only the permitted categories and is read-only", async () => {
    const employees = (site: string) => resource(site, "reference-register?metric=employees");
    assert.equal((await request(employees(north), employee)).status, 403);
    assert.equal((await request(employees(otherCompanySite), owner)).status, 403);
    assert.equal((await request(employees(north), owner, "PUT", {})).status, 404);
    const all = await get<ReferenceRegister>(employees(north), owner);
    assert.deepEqual(all.sections.map(section => section.heading), ["Technical employees", "Non-technical employees"]);
    assert.deepEqual(all.sections.map(section => section.records.map(row => row.cells.name)), [["North Engineer"], ["North Operator"]]);
    assert.deepEqual(all.sections[0].columns.map(column => column.label), ["Employee", "Designation", "Employee code", "Status"]);

    const granted = await fixture.ownerClient.from("project_memberships").update({ tracking_view_metric_ids: ["non-technical-employees"] })
      .eq("project_id", north).eq("profile_id", fixture.coAdmin.id);
    assert.equal(granted.error, null);
    const limited = await get<ReferenceRegister>(employees(north), coAdmin);
    assert.deepEqual(limited.sections.map(section => section.heading), ["Non-technical employees"]);
    assert.deepEqual(limited.sections[0].records.map(row => row.cells.name), ["North Operator"]);
    assert.equal((await request(employees(south), coAdmin)).status, 403);
  });

  await t.test("subsequent requests enforce assignment revocation and sign out", async () => {
    const revoke = await fixture.admin.from("project_memberships").delete().eq("project_id", north).eq("profile_id", fixture.coAdmin.id);
    assert.equal(revoke.error, null);
    assert.equal((await request(sheet(north), coAdmin)).status, 403);
    assert.equal((await request(resource(north, "reference-register?metric=employees"), coAdmin)).status, 403);
    assert.deepEqual((await get<Workspace>("/v1/workspace", coAdmin)).sites, []);
    assert.equal((await request<{ code: string }>(daily(north), coAdmin)).data.code, "site_unavailable");
    const revoked = await get<Startup>("/v1/startup?site=" + north, coAdmin);
    assert.equal(revoked.site, null);
    assert.deepEqual(revoked.sites, []);
    assert.equal(revoked.activity, undefined);
    assert.equal((await request("/v1/session", employee, "DELETE")).status, 204);
    assert.equal((await request(sheet(north), employee)).status, 401);
    assert.equal((await request("/v1/startup?site=" + north, employee)).status, 401);
    assert.equal((await request(sheet(north), owner)).status, 200);
  });
});
