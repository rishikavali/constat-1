import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { createMobileHandler } from "./api";
import { MobileSessions } from "./sessions";
import { sessionKey } from "./session-state";

const origin = "https://supabase.qa.invalid";
const prefix = "/constat-mobile";
const user = { id: "230f7d46-03e3-460d-9309-a6e21a247194", email: "private-account@example.test" };
const site = "af4d18cb-5dd8-431c-9f82-c4699bd9120c";
const authRequestId = "94874c06-aebc-4961-a34f-e5c23ea62e67";
const membershipRequestId = "3fa6ebcf-1e76-4fae-9620-09091df54ea7";
const opaqueToken = "A".repeat(43);

function fixture(t: TestContext, upstream: (route: string) => Response | undefined) {
  const now = 1_795_999_000;
  t.mock.method(Date, "now", () => now * 1000);
  const payload = Buffer.from(JSON.stringify({
    iss: origin + "/auth/v1", sub: user.id, email: user.email, exp: now + 3599, iat: now - 1, nbf: now - 2,
  })).toString("base64url");
  const token = "eyJhbGciOiJFUzI1NiJ9." + payload + ".private-qa-signature";
  const directory = mkdtempSync(join(tmpdir(), "constat-startup-auth-"));
  const sessions = new MobileSessions(directory);
  t.after(() => { sessions.close(); rmSync(directory, { recursive: true, force: true }); });
  const key = sessionKey(origin, opaqueToken);
  assert.ok(sessions.add(key, JSON.stringify({
    access_token: token, expires_at: now + 3599, refresh_token: "private-qa-refresh-token",
  })));
  const routes: string[] = [], logs: string[] = [];
  t.mock.method(console, "warn", (line: string) => logs.push(line));
  t.mock.method(console, "error", (...parts: string[]) => logs.push(parts.join(" ")));
  t.mock.method(globalThis, "fetch", async (input: Request | URL | string, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input);
    assert.equal(url.origin, origin);
    assert.equal(new Headers(init?.headers).get("authorization") === `Bearer ${token}`, true, "both services use the selected JWT");
    routes.push(url.pathname);
    const response = upstream(url.pathname);
    if (response) return response;
    if (url.pathname === "/auth/v1/user") return Response.json(user, { headers: { "sb-request-id": authRequestId } });
    if (url.pathname === "/rest/v1/rpc/project_renewal_status") return Response.json({ code: "42501", message: user.email }, { status: 403 });
    return Response.json([], { headers: { "content-range": "*/0" } });
  });
  const handle = createMobileHandler({ sessions, supabaseUrl: origin, publishableKey: "sb_publishable_test" }, prefix);
  const call = (path = "/v1/startup", bearer = opaqueToken) => handle(new Request("https://mobile.qa.invalid" + prefix + path, {
    headers: { Authorization: `Bearer ${bearer}`, "X-Constat-Request-Id": user.email },
  }));
  return { call, logs, routes, token, payload, active: () => sessions.has(key) };
}

test("reports the membership rejection without ending the mobile session or retrying automatically", async t => {
  let failing = true;
  const { call, logs, routes, token, payload, active } = fixture(t, route => {
    if (route !== "/rest/v1/organization_memberships" || !failing) return;
    return Response.json({
      code: "PGRST303", message: "JWT issued at future", details: user.email, hint: user.id,
    }, { status: 401, headers: { "sb-request-id": membershipRequestId } });
  });
  const failure = await call();
  assert.equal(failure.status, 503);
  assert.deepEqual(await failure.json(), { error: "Could not load or save site data. Try again." });
  assert.equal(active(), true);
  assert.deepEqual(routes.toSorted(), [
    "/auth/v1/user", "/rest/v1/organization_memberships", "/rest/v1/profiles", "/rest/v1/project_memberships", "/rest/v1/projects",
  ]);
  assert.equal(logs.length, 1);
  const event = JSON.parse(logs[0]);
  assert.equal(event.event, "mobile.startup_auth_failure");
  assert.equal(event.status, 503);
  assert.match(event.correlationId, /^[a-f0-9-]{36}$/);
  assert.equal(failure.headers.get("x-constat-request-id"), event.correlationId);
  assert.ok(Number.isInteger(event.durationMs) && event.durationMs >= 0);
  const timing = { ageSeconds: 1, notBeforeInSeconds: -2, expiresInSeconds: 3599, issuerMatches: true };
  assert.deepEqual(event.stages.auth, { status: 200, durationMs: event.stages.auth.durationMs, attempts: 1, requestId: authRequestId, token: timing });
  assert.deepEqual(event.stages.membership, {
    status: 401, durationMs: event.stages.membership.durationMs, attempts: 1, requestId: membershipRequestId,
    code: "PGRST303", reason: "jwt_issued_in_future", token: timing, matchesAuthToken: true,
  });
  assert.ok(Number.isInteger(event.stages.auth.durationMs) && event.stages.auth.durationMs >= 0);
  assert.ok(Number.isInteger(event.stages.membership.durationMs) && event.stages.membership.durationMs >= 0);
  assert.equal(event.stages.refresh, undefined);
  for (const privateValue of [user.email, user.id, opaqueToken, token, payload, origin, "private-qa-refresh-token", "JWT issued at future"]) {
    assert.equal(logs[0].includes(privateValue), false);
  }

  failing = false;
  routes.length = 0;
  const retry = await call();
  assert.equal(retry.status, 200);
  assert.equal((await retry.json()).profile.id, user.id);
  assert.equal(active(), true);
  assert.equal(retry.headers.get("x-constat-request-id"), null);
  assert.equal(routes.filter(route => route === "/auth/v1/user").length, 1);
  assert.ok(!routes.includes("/auth/v1/token"));
  assert.equal(logs.length, 1);
});

test("keeps invalid sessions signed out and does not attempt membership reads", async t => {
  const { call, logs, routes, active } = fixture(t, route => route === "/auth/v1/user" ?
    Response.json({ code: "session_not_found", message: user.email }, { status: 403, headers: {
      "sb-request-id": authRequestId, "x-sb-error-code": "session_not_found", "x-supabase-api-version": "2024-01-01",
    } }) : undefined);
  const invalid = await call();
  assert.equal(invalid.status, 401);
  assert.deepEqual(await invalid.json(), { error: "Sign in to continue." });
  assert.deepEqual(routes, ["/auth/v1/user"]);
  assert.equal(active(), false);
  assert.equal(logs.length, 1);
  const event = JSON.parse(logs[0]);
  assert.equal(event.correlationId, invalid.headers.get("x-constat-request-id"));
  assert.equal(event.stages.auth.status, 403);
  assert.equal(event.stages.auth.code, "session_not_found");
  assert.equal(event.stages.auth.reason, "session_invalid");
  assert.equal(event.stages.auth.requestId, authRequestId);
  assert.equal(event.stages.membership, undefined);
  assert.equal(logs[0].includes(user.email), false);
  assert.equal((await call()).status, 401);
  assert.deepEqual(routes, ["/auth/v1/user"]);
  assert.equal(logs.length, 1);
});

test("a denied site still cannot be returned during startup or accessed directly", async t => {
  const { call, logs, active } = fixture(t, () => undefined);
  const startup = await call("/v1/startup?site=" + site);
  assert.equal(startup.status, 200);
  const result = await startup.json();
  assert.equal(result.site, null);
  assert.deepEqual(result.sites, []);
  assert.equal(result.activity, undefined);
  const access = await call("/v1/sites/" + site + "/access");
  assert.equal(access.status, 403);
  assert.equal((await access.json()).code, "site_unavailable");
  assert.equal(active(), true);
  assert.deepEqual(logs, []);
});

test("discards unrecognized error and ID text, and survives a failing log sink", async t => {
  const { call, logs, active } = fixture(t, route => route === "/rest/v1/organization_memberships" ?
    Response.json({ code: user.email, message: user.email, hint: "JWT expired" }, { status: 401, headers: {
      "proxy-status": "PostgREST; error=PGRST303", "sb-request-id": user.email,
    } }) : undefined);
  assert.equal((await call()).status, 503);
  assert.equal(logs.length, 1);
  const membership = JSON.parse(logs[0]).stages.membership;
  assert.equal(membership.requestId, undefined);
  assert.equal(membership.code, "PGRST303");
  assert.equal(membership.reason, "jwt_claims_rejected");
  assert.equal(logs[0].includes(user.email), false);
  t.mock.method(console, "warn", () => { throw new Error("Test log sink unavailable"); });
  t.mock.method(console, "error", () => { throw new Error("Test log sink unavailable"); });
  const result = await call();
  assert.equal(result.status, 503);
  assert.deepEqual(await result.json(), { error: "Could not load or save site data. Try again." });
  assert.equal(active(), true);
});
