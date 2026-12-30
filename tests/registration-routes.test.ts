import { createHash, createHmac } from "node:crypto";
import { NextRequest } from "next/server";
import { RazorpayTestRequestError } from "@/lib/razorpay/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("next/server", async importOriginal => ({
  ...await importOriginal<typeof import("next/server")>(),
  after: (callback: () => Promise<void>) => { void callback(); },
}));
const m = vi.hoisted(() => ({
  config: vi.fn(),
  mode: vi.fn(),
  step: vi.fn(),
  get: vi.fn(),
  getByActor: vi.fn(),
  reserve: vi.fn(),
  bind: vi.fn(),
  observe: vi.fn(),
  inspect: vi.fn(),
  plan: vi.fn(),
  subscription: vi.fn(),
  create: vi.fn(),
  rpc: vi.fn(),
  user: vi.fn(),
  createUser: vi.fn(),
  getUser: vi.fn(),
  resend: vi.fn(),
}));
vi.mock("@/lib/registration-backend", () => ({
  registrationConfiguration: m.config,
  registrationStore: () => ({
    mode: m.mode,
    step: m.step,
    get: m.get,
    getByActor: m.getByActor,
    reserve: m.reserve,
    bind: m.bind,
    observe: m.observe,
    inspect: m.inspect,
    db: {
      rpc: m.rpc,
      auth: { admin: { createUser: m.createUser, getUserById: m.getUser } },
    },
  }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: m.user, resend: m.resend } }),
}));
import {
  POST as start,
  GET as status,
} from "@/app/api/registration/checkout/route";
import { POST as recover } from "@/app/api/registration/recovery/route";
import { POST as verify } from "@/app/api/registration/checkout/verify/route";
import { POST as observe } from "@/app/api/registration/checkout/state/route";
import { POST as signup } from "@/app/api/registration/signup/route";
import { POST as claim } from "@/app/api/registration/claim/route";
import { INBOX_SCOPE, REGISTRATION_COOKIE, sealRegistration } from "@/lib/registration";
import { checkout, details, confirmedUser } from "./fixtures/registration";
import * as f from "./fixtures/razorpay";
const secret = "fixture-signing-secret";
const origin = "https://staging.example.test";
const signupDetails = {
  email: checkout.email,
  fullName: "Test contractor",
  username: "contractor_fixture",
  password: "Fixture123",
  confirmPassword: "Fixture123",
};
const cookie = () =>
  `${REGISTRATION_COOKIE}=${sealRegistration(checkout.id, Date.now() + 60000, secret, INBOX_SCOPE)}`;
const request = (
  body: unknown = {},
  headers: Record<string, string> = {},
  method = "POST",
) =>
  new NextRequest(origin + "/api/registration/checkout", {
    method,
    headers: {
      host: "staging.example.test",
      origin,
      cookie: cookie(),
      ...headers,
    },
    ...(method === "GET" ? {} : { body: JSON.stringify(body) }),
  });
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://database.example.test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "public-fixture-key");
  m.config.mockReturnValue({
    mode: "test",
    keyId: "rzp_test_Fixture",
    planId: f.plan.id,
    secret,
    create: m.create,
    provider: { plan: m.plan, subscription: m.subscription },
  });
  m.user.mockResolvedValue({ data: { user: null }, error: null });
  m.get.mockResolvedValue(checkout);
  m.getByActor.mockResolvedValue(null);
  m.mode.mockResolvedValue(undefined);
  m.step.mockResolvedValue("setup");
  m.plan.mockResolvedValue(f.plan);
  m.create.mockResolvedValue({ ...f.subscription, status: "created", paid_count: 0 });
  m.subscription.mockResolvedValue({ ...f.subscription, status: "created", paid_count: 0 });
  m.reserve.mockResolvedValue({
    created: true,
    checkout: { ...checkout, subscription_id: null, linked_at: null },
  });
  m.inspect.mockResolvedValue({
    state: "paid",
    facts: { fixture: true },
    checked: new Date().toISOString(),
    periodEnd: "2026-02-01",
  });
  m.rpc.mockResolvedValue({ data: true, error: null });
  m.createUser.mockResolvedValue({
    data: { user: { ...confirmedUser, email_confirmed_at: null } },
    error: null,
  });
  m.getUser.mockResolvedValue({
    data: { user: { ...confirmedUser, email_confirmed_at: null } },
    error: null,
  });
  m.resend.mockResolvedValue({ error: null });
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValue({
        ok: true,
        json: async () => ({ mailer_autoconfirm: false }),
      }),
  );
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
describe("staging tester signup", () => {
  const tester = {
    ...confirmedUser,
    id: "0af92ad1-1d76-4a56-a8b0-00ba10cd4de7",
    email: "tester@example.test",
    app_metadata: {},
  };
  beforeEach(() => {
    vi.stubEnv("CONSTAT_DEPLOYMENT_ENV", "staging");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://ckyhjqyswmswewmkwcnb.supabase.co");
    m.user.mockResolvedValue({ data: { user: tester } });
  });

  it("prefills an editable account address and reserves a new identity for a different inbox", async () => {
    const fresh = await status(request({}, {}, "GET"));
    expect(await fresh.json()).toMatchObject({
      state: "empty", accountEmail: tester.email, canChangeEmail: true,
    });
    const response = await start(request(details));
    expect(response.status).toBe(200);
    expect(m.reserve).toHaveBeenCalledWith(
      expect.any(String), expect.objectContaining({ email: details.email }), "test", f.plan.id, null,
    );
    expect(m.reserve.mock.calls[0][0]).not.toBe(checkout.id);
    expect(m.get).not.toHaveBeenCalled();
  });

  it("a staging tester’s callback session cannot read another inbox’s details or set its password", async () => {
    const response = await start(request(details));
    const saved = response.cookies.get(REGISTRATION_COOKIE)!.value;
    const headers = { cookie: REGISTRATION_COOKIE + "=" + saved };
    const reserved = { ...checkout, id: m.reserve.mock.calls[0][0] };
    m.get.mockResolvedValue(reserved);
    const resumed = await status(request({}, headers, "GET"));
    expect(await resumed.json()).toEqual({
      state: "empty", hasSavedSignup: true, accountEmail: tester.email, canChangeEmail: true, mode: "test",
    });
    expect(m.inspect).not.toHaveBeenCalled();
    expect((await signup(request(signupDetails, headers))).status).toBe(403);
    expect((await claim(request({}, headers))).status).toBe(403);
    expect(m.createUser).not.toHaveBeenCalled();
    for (const user of [null, { ...tester, id: confirmedUser.id }]) {
      m.user.mockResolvedValue({ data: { user } });
      const differentSession = await status(request({}, headers, "GET"));
      expect(await differentSession.json()).toMatchObject({ state: "empty", hasSavedSignup: false });
      expect((await signup(request(signupDetails, headers))).status).toBe(403);
    }
  });

  it("a verified inbox resumes its locked details even during a provider outage", async () => {
    m.user.mockResolvedValue({ data: { user: null } });
    m.inspect.mockResolvedValueOnce({ state: "abandoned" });
    expect(await (await status(request({}, {}, "GET"))).json()).toMatchObject({ state: "abandoned", email: checkout.email });
    m.inspect.mockRejectedValueOnce(new Error("provider unavailable"));
    const offline = await status(request({}, {}, "GET"));
    expect(offline.status).toBe(503);
    expect(await offline.json()).toMatchObject({ state: "unavailable", email: checkout.email });
    expect((await start(request({ ...details, email: tester.email }))).status).toBe(403);
    expect(m.reserve).not.toHaveBeenCalled();
  });

  it("does not override the signed-in account's own reservation", async () => {
    m.getByActor.mockResolvedValue({ ...checkout, existing_account: true, actor_id: tester.id, email: tester.email });
    m.inspect.mockResolvedValue({ state: "created" });
    const response = await status(request({}, {}, "GET"));
    expect(await response.json()).toMatchObject({ state: "created", email: tester.email });
    expect((await start(request(details))).status).toBe(403);
    expect(m.plan).not.toHaveBeenCalled();
  });

  it.each(["production", "other project", "unconfirmed", "live"])("rejects a different address for %s", async reason => {
    if (reason === "production") vi.stubEnv("CONSTAT_DEPLOYMENT_ENV", "production");
    if (reason === "other project") vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://other.supabase.co");
    if (reason === "unconfirmed") m.user.mockResolvedValue({ data: { user: { ...tester, email_confirmed_at: null } } });
    if (reason === "live") m.config.mockReturnValue({ mode: "live", secret });
    expect((await start(request(details))).status).toBe(403);
    expect(m.reserve).not.toHaveBeenCalled();
  });
});

describe("public subscription checkout", () => {
  it("keeps a failed plan read retryable without reserving or disclosing provider details", async () => {
    const log = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      m.plan.mockRejectedValueOnce(new RazorpayTestRequestError(401));
      const response = await start(request(details));
      expect(response.status).toBe(503);
      expect(await response.text()).toContain("verify the monthly price");
      expect(log).toHaveBeenCalledWith("Registration plan lookup failed", {
        mode: "test", status: 401,
      });
      expect(m.reserve).not.toHaveBeenCalled();
      expect(m.create).not.toHaveBeenCalled();
      expect((await start(request(details))).status).toBe(200);
      expect(m.create).toHaveBeenCalledTimes(1);
    } finally {
      log.mockRestore();
    }
  });
  it("stops before contacting the provider if the database mode cannot be verified", async () => {
    m.mode.mockRejectedValueOnce(new Error("private database error"));
    const response = await start(request(details));
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("private");
    expect(m.plan).not.toHaveBeenCalled();
    expect(m.reserve).not.toHaveBeenCalled();
  });
  it("reserves and binds once, without creating an account or billing entitlement", async () => {
    const response = await start(request(details, { cookie: "" }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      mode: "test",
      amountPaise: 299900,
      subscriptionId: f.subscription.id,
      email: checkout.email,
    });
    expect(m.create).toHaveBeenCalledWith({
      plan_id: f.plan.id,
      quantity: 1,
      total_count: 120,
      notes: f.subscription.notes,
    });
    expect(m.bind).toHaveBeenCalledExactlyOnceWith(
      m.reserve.mock.calls[0][0],
      f.subscription.id,
    );
    expect(response.cookies.get(REGISTRATION_COOKIE)).toMatchObject({
      httpOnly: true,
      sameSite: "lax",
      path: "/",
    });
    expect(m.createUser).not.toHaveBeenCalled();
    expect(m.rpc).not.toHaveBeenCalled();
  });
  it("offers a generic continuation without a binding cookie or provider write on conflict", async () => {
    m.reserve.mockResolvedValue({ conflict: true });
    const callback = sealRegistration(checkout.id, Date.now() + 60000, secret);
    for (const value of ["", REGISTRATION_COOKIE + "=" + callback]) {
      const headers = { cookie: value };
      const response = await start(request(details, headers));
      expect(response.status).toBe(409);
      expect(response.cookies.get(REGISTRATION_COOKIE)).toBeUndefined();
      expect(await response.json()).toEqual({ canRecover: true });
      expect((await signup(request(signupDetails, headers))).status).toBe(403);
      expect(await (await status(request({}, headers, "GET"))).json()).not.toHaveProperty("email");
    }
    expect(m.inspect).not.toHaveBeenCalled();
    expect(m.create).not.toHaveBeenCalled();
    expect(m.createUser).not.toHaveBeenCalled();
  });

  it("ignores an archived cookie and uses a new checkout id after release", async () => {
    m.get.mockResolvedValue(null);
    expect(await (await status(request({}, {}, "GET"))).json()).toMatchObject({ state: "empty", hasSavedSignup: false });
    expect((await start(request(details))).status).toBe(200);
    expect(m.reserve.mock.calls[0][0]).not.toBe(checkout.id);
    expect(m.create).toHaveBeenCalledTimes(1);
  });

  it("resumes the exact existing checkout without a provider POST", async () => {
    m.reserve.mockResolvedValue({ created: false, checkout });
    expect((await start(request(details))).status).toBe(200);
    expect(m.create).not.toHaveBeenCalled();
    expect(m.bind).not.toHaveBeenCalled();
  });
  it("allows a confirmed account with no company to reserve its own first checkout", async () => {
    const existing = { ...checkout, existing_account: true };
    m.user.mockResolvedValue({ data: { user: confirmedUser }, error: null });
    m.reserve.mockResolvedValue({ created: true, checkout: { ...existing, subscription_id: null, linked_at: null } });
    const response = await start(request(details));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ existingAccount: true });
    expect(m.reserve).toHaveBeenCalledWith(
      expect.any(String), expect.objectContaining({ email: checkout.email }),
      "test", f.plan.id, confirmedUser.id,
    );
    expect(m.createUser).not.toHaveBeenCalled();
  });
  it("ignores another account's checkout cookie when a confirmed user starts checkout", async () => {
    const ownId = "0af92ad1-1d76-4a56-a8b0-00ba10cd4de7";
    m.user.mockResolvedValue({ data: { user: confirmedUser }, error: null });
    m.getByActor.mockResolvedValue({ ...checkout, id: ownId, existing_account: true });
    m.reserve.mockResolvedValue({ created: false, checkout: { ...checkout, id: ownId, existing_account: true } });
    const response = await start(request(details));
    expect(response.status).toBe(200);
    expect(m.reserve).toHaveBeenCalledWith(ownId, expect.any(Object), "test", f.plan.id, confirmedUser.id);
  });
  it("never repeats a subscription POST after an uncertain creation or bind", async () => {
    m.create.mockRejectedValueOnce(new Error("private network error"));
    const first = await start(request(details));
    expect(first.status).toBe(409);
    expect(await first.text()).not.toContain("private network");
    m.reserve.mockResolvedValue({
      created: false,
      checkout: { ...checkout, subscription_id: null, linked_at: null },
    });
    expect((await start(request(details))).status).toBe(409);
    expect(m.create).toHaveBeenCalledTimes(1);
  });
  it.each([
    "origin",
    "demo",
    "wrong signed-in email",
    "wrong plan",
    "disabled",
    "auth failure",
  ])("blocks %s before creation", async (reason) => {
    let headers = {};
    let code = 403;
    if (reason === "origin") headers = { origin: "https://other.example.test" };
    if (reason === "demo") headers = { cookie: "constat_auth_mode=1" };
    if (reason === "wrong signed-in email") {
      m.user.mockResolvedValue({ data: { user: { ...confirmedUser, email: "different@example.test" } } });
      code = 403;
    }
    if (reason === "wrong plan") {
      m.plan.mockResolvedValue({
        ...f.plan,
        item: { ...f.plan.item, amount: 100 },
      });
      code = 409;
    }
    if (reason === "disabled") {
      m.config.mockImplementation(() => {
        throw Error("disabled");
      });
      code = 404;
    }
    if (reason === "auth failure") {
      m.user.mockRejectedValue(Error("private error"));
      code = 503;
    }
    if (reason === "demo") {
      // Use the actual cookie name from the application.
      const { DEMO_MODE_COOKIE } = await import("@/lib/auth-mode");
      headers = { cookie: `${DEMO_MODE_COOKIE}=1` };
    }
    expect((await start(request(details, headers))).status).toBe(code);
    expect(m.create).not.toHaveBeenCalled();
  });
  it("reports abandoned and failed checkout, without granting access", async () => {
    for (const state of ["abandoned", "failed"]) {
      expect((await observe(request({ state }))).status).toBe(200);
      expect(m.observe).toHaveBeenCalledWith(checkout.id, state);
    }
    expect((await observe(request({ state: "paid" }))).status).toBe(400);
    expect(m.createUser).not.toHaveBeenCalled();
    expect(m.rpc).not.toHaveBeenCalled();
  });
  it("rejects tampered sessions and mismatched signed callbacks, then independently verifies paid status", async () => {
    const callback = {
      razorpay_subscription_id: f.subscription.id,
      razorpay_payment_id: f.payment.id,
      razorpay_signature: createHmac("sha256", secret)
        .update(`${f.payment.id}|${f.subscription.id}`)
        .digest("hex"),
    };
    expect(
      (
        await verify(
          request({ ...callback, razorpay_subscription_id: "sub_Other" }),
        )
      ).status,
    ).toBe(400);
    expect(
      (await verify(request(callback, { cookie: cookie() + "extra" }))).status,
    ).toBe(400);
    expect(m.inspect).not.toHaveBeenCalled();
    expect((await verify(request(callback))).status).toBe(200);
    m.inspect.mockResolvedValue({ state: "pending" });
    expect((await verify(request(callback))).status).toBe(202);
    expect(m.createUser).not.toHaveBeenCalled();
  });
  it("exposes only curated, no-store checkout state", async () => {
    const response = await status(request({}, {}, "GET"));
    expect(response.headers.get("cache-control")).toContain("no-store");
    const body = await response.text();
    expect(body).toContain(checkout.email);
    expect(body).not.toContain(checkout.actor_id);
    expect(body).not.toContain("fixture-signing-secret");
    expect(body).not.toContain("verified_facts");
  });
});
describe("paid signup and atomic attachment", () => {
  it("rejects signup without checkout and for an existing-account checkout", async () => {
    m.get.mockResolvedValueOnce(null);
    expect((await signup(request(signupDetails))).status).toBe(403);
    m.get.mockResolvedValueOnce({ ...checkout, existing_account: true });
    expect((await signup(request(signupDetails))).status).toBe(403);
    expect(m.createUser).not.toHaveBeenCalled();
  });
  it.each(["created", "failed", "abandoned", "pending", "expired", "review"])(
    "prevents %s from creating an account",
    async (state) => {
      m.inspect.mockResolvedValue({ state });
      expect((await signup(request(signupDetails))).status).toBe(409);
      expect(m.rpc).not.toHaveBeenCalled();
      expect(m.createUser).not.toHaveBeenCalled();
      expect(m.resend).not.toHaveBeenCalled();
    },
  );
  it("requires the checkout email and enabled email confirmation", async () => {
    expect(
      (await signup(request({ ...signupDetails, email: "other@example.test" })))
        .status,
    ).toBe(403);
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue({
          ok: true,
          json: async () => ({ mailer_autoconfirm: true }),
        }),
    );
    expect((await signup(request(signupDetails))).status).toBe(503);
    expect(m.createUser).not.toHaveBeenCalled();
  });
  it("creates only the reserved identity after fresh verification, uses existing confirmation flow, grants no site yet", async () => {
    const response = await signup(request(signupDetails));
    expect(response.status).toBe(200);
    expect(m.createUser).toHaveBeenCalledWith(
      expect.objectContaining({
        id: checkout.actor_id,
        email: checkout.email,
        email_confirm: false,
        app_metadata: { constat_registration: checkout.id },
      }),
    );
    expect(m.resend).toHaveBeenCalledWith({
      type: "signup",
      email: checkout.email,
      options: {
        emailRedirectTo: origin + "/auth/callback?next=/subscribe/complete",
      },
    });
    expect(m.rpc).toHaveBeenCalledExactlyOnceWith(
      "begin_registration_account",
      { target_checkout: checkout.id },
    );
  });
  it("resends confirmation for the same reserved account without creating a second one", async () => {
    m.rpc.mockResolvedValue({ data: false, error: null });
    expect((await signup(request(signupDetails))).status).toBe(200);
    expect(m.createUser).not.toHaveBeenCalled();
    expect(m.getUser).toHaveBeenCalledWith(checkout.actor_id);
  });
  it("reports uncertain account creation or delayed email without suggesting another payment", async () => {
    m.createUser.mockResolvedValueOnce({
      data: { user: null },
      error: { message: "unknown" },
    });
    m.getUser.mockResolvedValueOnce({ data: { user: null }, error: null });
    expect((await signup(request(signupDetails))).status).toBe(503);
    m.resend.mockResolvedValueOnce({ error: { message: "mail limited" } });
    const response = await signup(request(signupDetails));
    expect(response.status).toBe(202);
    expect(await response.json()).toMatchObject({
      confirmationRequired: true,
      emailSent: false,
    });
  });
  it("recovers a created account after the admin creation response is lost", async () => {
    m.createUser.mockResolvedValueOnce({ data: { user: null }, error: { message: "timeout" } });
    const response = await signup(request(signupDetails));
    expect(response.status).toBe(200);
    expect(m.getUser).toHaveBeenCalledWith(checkout.actor_id);
    expect(m.resend).toHaveBeenCalledOnce();
    expect(m.createUser).toHaveBeenCalledOnce();
  });
  it.each([
    "unauthenticated",
    "wrong email",
    "unconfirmed",
    "wrong metadata",
    "pending",
  ])("denies %s at claim", async (reason) => {
    let user: unknown = confirmedUser;
    let code = 403;
    if (reason === "unauthenticated") {
      user = null;
      code = 401;
    }
    if (reason === "wrong email")
      user = { ...confirmedUser, email: "other@example.test" };
    if (reason === "unconfirmed")
      user = { ...confirmedUser, email_confirmed_at: null };
    if (reason === "wrong metadata")
      user = {
        ...confirmedUser,
        app_metadata: { constat_registration: "other" },
      };
    if (reason === "pending") {
      m.inspect.mockResolvedValue({ state: "pending" });
      code = 409;
    }
    m.user.mockResolvedValue({ data: { user }, error: null });
    expect((await claim(request())).status).toBe(code);
    expect(m.rpc).not.toHaveBeenCalled();
  });
  it("recovers email confirmation in another browser using server-owned metadata and confirmed identity", async () => {
    m.user.mockResolvedValue({ data: { user: confirmedUser }, error: null });
    expect((await claim(request({}, { cookie: "" }))).status).toBe(200);
    expect(m.get).toHaveBeenCalledExactlyOnceWith(checkout.id);
    expect(m.rpc).toHaveBeenCalledExactlyOnceWith(
      "claim_registration_checkout",
      expect.objectContaining({
        target_checkout: checkout.id,
        actor: checkout.actor_id,
      }),
    );
  });
  it("claims a paid checkout for a pre-existing confirmed account without creating another Auth user", async () => {
    m.user.mockResolvedValue({ data: { user: { ...confirmedUser, app_metadata: {} } }, error: null });
    m.getByActor.mockResolvedValue({ ...checkout, existing_account: true });
    expect((await claim(request())).status).toBe(200);
    expect(m.rpc).toHaveBeenCalledWith("claim_registration_checkout", expect.objectContaining({ actor: checkout.actor_id }));
    expect(m.createUser).not.toHaveBeenCalled();
  });
  it("returns an already attached account without creating or settling again", async () => {
    m.user.mockResolvedValue({ data: { user: confirmedUser }, error: null });
    m.get.mockResolvedValue({ ...checkout, claimed_at: "2026-01-02Z" });
    expect((await claim(request())).status).toBe(200);
    expect(m.rpc).not.toHaveBeenCalled();
    expect(m.inspect).not.toHaveBeenCalled();
  });
});

describe("returning to a verified signup", () => {
  const host = "constat-staging.yadavrishik22.workers.dev";
  const recoveryRequest = (body: unknown) => request(body, { cookie: "", host, origin: "https://" + host });
  const replacement = "2bca6617-c98a-4d18-980c-f8a65bf94328";
  const paid = { ...checkout, verified_at: "2026-01-01Z", account_started_at: "2026-01-01Z" };
  beforeEach(() => {
    vi.stubEnv("CONSTAT_DEPLOYMENT_ENV", "staging");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://ckyhjqyswmswewmkwcnb.supabase.co");
    vi.stubEnv("RESEND_API_KEY", "fixture-only");
  });

  it("never discloses a lookup or sends mail for an unknown or throttled address", async () => {
    const body = { email: checkout.email };
    m.rpc.mockResolvedValueOnce({ data: false });
    const unknown = await recover(recoveryRequest(body));
    expect(unknown.status).toBe(202);
    expect(fetch).not.toHaveBeenCalled();
    const found = await recover(recoveryRequest(body));
    expect(await unknown.text()).toBe(await found.text());
    expect(found.cookies.get(REGISTRATION_COOKIE)).toBeUndefined();
    expect(fetch).toHaveBeenCalledWith("https://api.resend.com/emails",
      expect.objectContaining({ method: "POST", redirect: "manual" }));
    const message = JSON.parse(vi.mocked(fetch).mock.calls[0][1]!.body as string);
    const token = message.text.match(/#resume=([\w-]{43})/)[1];
    expect(message.to).toEqual([checkout.email]);
    expect(message.text).toContain("https://" + host + "/subscribe#resume=");
    expect(m.rpc).toHaveBeenLastCalledWith("issue_registration_recovery", {
      customer_email: checkout.email, target_plan: checkout.plan_id,
      token_digest: createHash("sha256").update(token).digest("hex"),
    });
    expect(m.create).not.toHaveBeenCalled();
    expect(m.createUser).not.toHaveBeenCalled();
  });

  it("refuses foreign origins, live deployments and signed-in redemption before consuming the link", async () => {
    const token = "a".repeat(43);
    expect((await recover(request({ token }))).status).toBe(403);
    m.user.mockResolvedValue({ data: { user: confirmedUser } });
    expect((await recover(recoveryRequest({ token }))).status).toBe(409);
    vi.stubEnv("CONSTAT_DEPLOYMENT_ENV", "production");
    expect((await recover(recoveryRequest({ token }))).status).toBe(404);
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("rotates the deleted user's session and rechecks payment, without starting a second checkout", async () => {
    const token = "c".repeat(43);
    m.rpc.mockResolvedValueOnce({ data: null }).mockResolvedValueOnce({ data: replacement });
    expect((await recover(recoveryRequest({ token }))).status).toBe(400);
    const redeemed = await recover(recoveryRequest({ token }));
    const saved = redeemed.cookies.get(REGISTRATION_COOKIE)!;
    expect(saved).toMatchObject({ httpOnly: true, sameSite: "lax", secure: true });
    expect(await redeemed.json()).toEqual({ resumed: true });
    const headers = { cookie: REGISTRATION_COOKIE + "=" + saved.value };
    m.get.mockResolvedValue({ ...paid, recovery_user_id: replacement });
    expect((await signup(request(signupDetails))).status).toBe(403);
    expect((await start(request(details, headers))).status).toBe(409);
    m.inspect.mockResolvedValueOnce({ state: "review" });
    expect((await signup(request(signupDetails, headers))).status).toBe(409);
    expect(m.createUser).not.toHaveBeenCalled();
    m.createUser.mockResolvedValue({ data: { user: { ...confirmedUser, id: replacement, email_confirmed_at: null } } });
    expect((await signup(request(signupDetails, headers))).status).toBe(200);
    expect(m.createUser).toHaveBeenCalledWith(expect.objectContaining({ id: replacement, email_confirm: false }));
    expect(m.reserve).not.toHaveBeenCalled();
    expect(m.create).not.toHaveBeenCalled();
    m.user.mockResolvedValue({ data: { user: { ...confirmedUser, id: replacement } } });
    expect((await claim(request({}, { cookie: "" }))).status).toBe(200);
    expect(m.rpc).toHaveBeenLastCalledWith("claim_registration_checkout", expect.objectContaining({
      actor: replacement, target_checkout: checkout.id,
    }));
  });

  it("requires the inbox link after deletion and only resends for the original unconfirmed identity", async () => {
    m.get.mockResolvedValue(paid);
    m.step.mockResolvedValueOnce("recover");
    expect(await (await status(request({}, {}, "GET"))).json()).toMatchObject({ state: "recover" });
    expect((await signup(request({ resend: true }))).status).toBe(200);
    expect(m.createUser).not.toHaveBeenCalled();
    expect(m.rpc).not.toHaveBeenCalled();
    m.getUser.mockResolvedValueOnce({ data: { user: { ...confirmedUser, app_metadata: {} } } });
    expect((await signup(request({ resend: true }))).status).toBe(409);
    m.getUser.mockResolvedValueOnce({ data: { user: confirmedUser } });
    expect(await (await signup(request({ resend: true }))).json()).toMatchObject({ loginRequired: true });
    expect(m.resend).toHaveBeenCalledOnce();
  });
});
