import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import postgres from "postgres";
import { createMobileHandler } from "./api";
import { localStack, makeFixture } from "./local-fixture";
import { PostgresMobileSessions } from "./postgres-sessions";
import { sessionKey } from "./session-state";

const url = process.env.MOBILE_SESSION_QA_DB_URL;

test("hosted session storage encrypts state and serializes refreshes across workers", { skip: !url }, async t => {
  assert.ok(url);
  assert.equal(new URL(url).hostname, "127.0.0.1", "Only run against the disposable local database.");
  const stack = localStack();
  const fixture = await makeFixture(stack, "Hosted mobile session QA");
  const key = randomBytes(32).toString("hex");
  const first = new PostgresMobileSessions(url, key);
  const second = new PostgresMobileSessions(url, key);
  const db = postgres(url, { max: 1 });
  t.after(async () => { await Promise.all([first.close(), second.close(), db.end()]); });

  const route = "/constat-mobile";
  const one = createMobileHandler({ ...stack, sessions: first }, route);
  const two = createMobileHandler({ ...stack, sessions: second }, route);
  const request = (path: string, options?: RequestInit) => new Request("https://edge.example.test" + route + path, options);
  const login = await one(request("/v1/session", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: fixture.employee.email, password: fixture.employee.password }),
  }));
  assert.equal(login.status, 201);
  const { token } = await login.json() as { token: string };
  const id = sessionKey(stack.supabaseUrl, token);
  const headers = { Authorization: "Bearer " + token };
  const read = (api: typeof one) => api(request("/v1/workspace", { headers }));

  // An ordinary request must authorize while a healthy session row is locked
  // by another worker. Refresh and deletion still wait on that row.
  let entered!: () => void;
  let release!: () => void;
  const holding = new Promise<void>(resolve => { entered = resolve; });
  const released = new Promise<void>(resolve => { release = resolve; });
  const hold = first.withSession(id, async () => { entered(); await released; });
  await holding;
  const healthy = read(two);
  const deadline = new Promise<null>(resolve => {
    const timer = setTimeout(() => resolve(null), 2_500);
    void healthy.then(() => clearTimeout(timer), () => clearTimeout(timer));
  });
  try {
    const response = await Promise.race([healthy, deadline]);
    assert.equal(response?.status, 200, "A valid read must not wait for the session row lock.");
  } finally {
    release();
    await hold;
    await healthy;
  }

  let previousRefresh = "";
  await first.withSession(id, async access => {
    const storage = access.storage(id);
    const state = JSON.parse((await storage.getItem(id))!) as { access_token: string; refresh_token: string; expires_at: number };
    previousRefresh = state.refresh_token;
    assert.ok(state.access_token);
    state.expires_at = 1;
    await storage.setItem(id, JSON.stringify(state));
  });
  const [row] = await db<{ auth_state: Buffer }[]>`select auth_state from constat_mobile.sessions where id = ${id}`;
  assert.ok(row.auth_state.length > 28);
  assert.ok(!row.auth_state.includes(Buffer.from(previousRefresh)));

  const responses = await Promise.all([read(one), read(two)]);
  assert.deepEqual(responses.map(response => response.status), [200, 200]);
  await second.withSession(id, async access => {
    const state = JSON.parse((await access.storage(id).getItem(id))!) as { refresh_token: string };
    assert.notEqual(state.refresh_token, previousRefresh);
  });
  assert.equal((await two(request("/v1/session", { method: "DELETE", headers }))).status, 204);
  await first.withSession(id, async access => {
    await access.storage(id).setItem(id, "{}");
    assert.equal(await access.storage(id).getItem(id), null);
  });
  assert.equal((await read(one)).status, 401);
  assert.equal((await two(request("/v1/reports", { headers }))).status, 404);
});
