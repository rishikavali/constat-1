import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import type { Session } from "@supabase/supabase-js";
import type { AttendanceDay, Workspace } from "../shared/contracts";
import { localStack, makeFixture } from "./local-fixture";
import { MobileSessions, sessionKey } from "./sessions";

const run = promisify(execFile);
const appDirectory = join(__dirname, "..");

async function startApi(stack: ReturnType<typeof localStack>, sessionDirectory: string, port = "0") {
  const child = spawn(process.execPath, ["--import", "tsx", "server/index.ts"], {
    cwd: appDirectory,
    env: {
      ...process.env, TSX_TSCONFIG_PATH: "server/tsconfig.json",
      MOBILE_API_HOST: "127.0.0.1", MOBILE_API_PORT: port,
      MOBILE_TLS_CERT: "", MOBILE_TLS_KEY: "", MOBILE_SESSION_DIR: sessionDirectory,
      MOBILE_SUPABASE_URL: stack.supabaseUrl, MOBILE_SUPABASE_PUBLISHABLE_KEY: stack.publishableKey,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const stopped = once(child, "exit");
  let output = "";
  let startupTimer: ReturnType<typeof setTimeout> | undefined;
  const started = new Promise<string>((resolve, reject) => {
    startupTimer = setTimeout(() => reject(new Error("The test API did not start.")), 10000);
    child.once("error", reject);
    child.stdout.setEncoding("utf8").on("data", data => {
      output += data;
      const url = /ConStat mobile API listening on (http:\/\/127\.0\.0\.1:\d+)/.exec(output)?.[1];
      if (url) resolve(url);
    });
    // Drain stderr without logging any SDK response bodies.
    child.stderr.resume();
    void stopped.then(([code]) => reject(new Error("Test API exited before startup (" + code + ").")), reject);
  });
  const stop = async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM");
    await stopped;
  };
  try {
    return { url: await started, pid: child.pid, stop };
  } catch (error) {
    await stop().catch(() => {});
    throw error;
  } finally {
    clearTimeout(startupTimer);
  }
}

test("mobile sessions survive client and API restarts without reviving revoked access", { timeout: 90000 }, async t => {
  const stack = localStack();
  const fixture = await makeFixture(stack);
  const directory = mkdtempSync(join(tmpdir(), "constat-session-"));
  let api = await startApi(stack, directory);
  t.after(async () => {
    await api.stop();
    rmSync(directory, { recursive: true, force: true });
  });

  const attendance = "/v1/sites/" + fixture.north + "/attendance?date=" + fixture.date;

  async function request(path: string, token: string, method = "GET") {
    return fetch(api.url + path, { method, headers: { Authorization: "Bearer " + token } });
  }

  async function login(account: { email: string; password: string }) {
    const response = await fetch(api.url + "/v1/session", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: account.email, password: account.password }),
    });
    assert.equal(response.status, 201);
    const data = await response.json() as { token: string };
    assert.deepEqual(Object.keys(data), ["token"]);
    assert.ok(/^[A-Za-z0-9_-]{43}$/.test(data.token), "The phone receives only an opaque mobile session ID.");
    return data.token;
  }

  async function workspace(token: string) {
    const response = await request("/v1/workspace", token);
    assert.equal(response.status, 200);
    return await response.json() as Workspace;
  }

  function storedSession(token: string, edit?: (session: Session) => void) {
    const store = new MobileSessions(directory);
    try {
      const id = sessionKey(stack.supabaseUrl, token);
      const storage = store.storage(id);
      const value = storage.getItem(id);
      assert.ok(typeof value === "string", "Expected a saved Supabase session.");
      const session = JSON.parse(value) as Session;
      if (edit) {
        edit(session);
        void storage.setItem(id, JSON.stringify(session));
      }
      return session;
    } finally {
      store.close();
    }
  }

  async function restartApi() {
    const { pid, url } = api;
    await api.stop();
    api = await startApi(stack, directory, new URL(url).port);
    assert.notEqual(api.pid, pid);
    assert.equal(api.url, url);
  }

  const employee = await login(fixture.employee);
  const coAdmin = await login(fixture.coAdmin);

  await t.test("a fresh client process restores its saved mobile token on the same API", async () => {
    const appTokenFile = join(directory, "test-phone-token");
    writeFileSync(appTokenFile, employee, { mode: 0o600 });
    const pid = api.pid;
    const reopened = await run(process.execPath, ["-e", [
      "const token = require('node:fs').readFileSync(process.argv[1], 'utf8');",
      "fetch(process.argv[2] + '/v1/workspace', { headers: { Authorization: 'Bearer ' + token } })",
      ".then(async response => console.log(JSON.stringify({ status: response.status, profile: (await response.json()).profile?.id })))",
      ".catch(() => { process.exitCode = 1; });",
    ].join(" "), appTokenFile, api.url]);
    assert.deepEqual(JSON.parse(reopened.stdout), { status: 200, profile: fixture.employee.id });
    assert.equal(api.pid, pid);
  });

  await t.test("a new API process restores and rotates an expired access token", async () => {
    const before = storedSession(employee);
    const disk = readFileSync(join(directory, "sessions.sqlite"));
    assert.equal(statSync(directory).mode & 0o077, 0);
    assert.equal(statSync(join(directory, "session.key")).mode & 0o077, 0);
    assert.equal(statSync(join(directory, "sessions.sqlite")).mode & 0o077, 0);
    assert.ok(![employee, before.access_token, before.refresh_token, fixture.employee.password].some(value =>
      disk.includes(value)), "Credentials and mobile tokens must be absent from the database in plaintext.");

    storedSession(employee, session => { session.expires_at = 1; });
    await restartApi();

    const [self, day] = await Promise.all([workspace(employee), request(attendance, employee)]);
    assert.equal(self.profile.id, fixture.employee.id);
    assert.equal(day.status, 200);
    assert.equal((await day.json() as AttendanceDay).canEdit, true);
    const after = storedSession(employee);
    assert.ok(after.expires_at! * 1000 > Date.now());
    assert.ok(after.refresh_token !== before.refresh_token, "Supabase should rotate the saved refresh token.");

    // A second restart uses the newly persisted credentials. No password is sent.
    await restartApi();
    assert.equal((await workspace(employee)).profile.id, fixture.employee.id);
    assert.equal((await request("/v1/reports", employee)).status, 404);
  });

  await t.test("restored sessions recheck permissions and reject upstream revocation", async () => {
    assert.equal((await request(attendance, coAdmin)).status, 200);
    const revokeAccess = await fixture.admin.from("project_memberships").delete()
      .eq("project_id", fixture.north).eq("profile_id", fixture.coAdmin.id);
    assert.equal(revokeAccess.error, null);
    assert.equal((await request(attendance, coAdmin)).status, 403);
    assert.deepEqual((await workspace(coAdmin)).sites, []);

    const auth = fixture.client().auth;
    const session = storedSession(coAdmin);
    const restored = await auth.setSession({ access_token: session.access_token, refresh_token: session.refresh_token });
    assert.equal(restored.error, null);
    assert.equal((await auth.signOut({ scope: "local" })).error, null);
    assert.equal((await request("/v1/workspace", coAdmin)).status, 401);
  });

  await t.test("logout and invalid refresh tokens stay rejected after API restart", async () => {
    const invalid = await login(fixture.coAdmin);
    storedSession(invalid, session => {
      session.expires_at = 1;
      session.refresh_token = "invalid-local-test-token";
    });
    assert.equal((await request("/v1/workspace", invalid)).status, 401);

    const web = fixture.client();
    const loginOnWeb = await web.auth.signInWithPassword({ email: fixture.employee.email, password: fixture.employee.password });
    assert.equal(loginOnWeb.error, null);
    assert.equal((await request("/v1/session", employee, "DELETE")).status, 204);
    await restartApi();
    for (const token of [employee, coAdmin, invalid]) {
      assert.equal((await request("/v1/workspace", token)).status, 401);
    }
    const webIdentity = await web.auth.getUser();
    assert.equal(webIdentity.data.user?.id, fixture.employee.id);
  });
});
