import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({ admin: vi.fn(), scope: vi.fn(), manage: vi.fn(), due: vi.fn(), recover: vi.fn(), store: vi.fn() }));
vi.mock("@/lib/razorpay/test-auth", () => ({ authenticatedCompanyAdmin: m.admin }));
vi.mock("@/lib/razorpay/settlement", () => ({ testEntitlementScope: m.scope }));
vi.mock("@/lib/razorpay/site-management", () => ({ manageTestSite: m.manage, recoveryProvider: {} }));
vi.mock("@/lib/razorpay/backend", () => ({ dueTestSubscriptions: m.due, recoveryStore: m.store }));
vi.mock("@/lib/razorpay/recovery", () => ({ recoverSubscription: m.recover }));
import { POST } from "@/app/api/razorpay/test-site-management/route";
import { GET } from "@/app/api/razorpay/test-reconcile/route";
const company = "00000000-0000-4000-8000-000000000001", project = "00000000-0000-4000-8000-000000000002";
const expired = { projectId: project, completed: false, reopened: false, hasCompletion: false, periodEnd: null,
  requiresPayment: true, canTrack: false, renewalNeeded: true, accessReason: "no_current_period" };
const request = (body: unknown = { organizationId: company, projectId: project, action: "cancel" }, origin = "https://staging.example.test") => new NextRequest("https://staging.example.test/api/razorpay/test-site-management", {
  method: "POST", headers: { host: "staging.example.test", origin }, body: JSON.stringify(body),
});
beforeEach(() => { vi.resetAllMocks(); vi.stubEnv("RAZORPAY_TEST_SITE_BILLING_ENABLED", "true"); m.scope.mockReturnValue({ planId: "plan_Fixture" }); });
afterEach(() => vi.unstubAllEnvs());
describe("site management authorization boundary", () => {
  it("rejects cross-origin, unauthenticated, employee and arbitrary provider payloads", async () => {
    expect((await POST(request(undefined, "https://evil.test"))).status).toBe(403);
    m.admin.mockResolvedValue(null); expect((await POST(request())).status).toBe(403);
    expect((await POST(request({ organizationId: company, projectId: project, action: "cancel", subscriptionId: "sub_Foreign" }))).status).toBe(400);
    expect(m.manage).not.toHaveBeenCalled();
  });
  it("binds actor to verified identity and uses only the supplied company/site selector", async () => {
    m.admin.mockResolvedValue({ user: { id: "verified-actor" } }); m.manage.mockResolvedValue({ result: "accepted" });
    const response = await POST(request()); expect(response.status).toBe(200);
    expect(m.manage).toHaveBeenCalledExactlyOnceWith(company, project, "verified-actor", "cancel");
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
  it("rechecks paid access after recovery and never ends an already renewed subscription", async () => {
    const rpc = vi.fn().mockResolvedValueOnce({ data: expired, error: null })
      .mockResolvedValueOnce({ data: { ...expired, canTrack: true, renewalNeeded: false }, error: null });
    m.admin.mockResolvedValue({ user: { id: "verified-actor" }, supabase: { rpc } });
    m.manage.mockResolvedValue({ result: "checked", more: false, verified: 1 });
    const response = await POST(request({ organizationId: company, projectId: project, action: "prepare_renewal" }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ result: "payment_reconciled" });
    expect(m.manage).toHaveBeenCalledExactlyOnceWith(company, project, "verified-actor", "recover");
  });
  it("only ends a stalled subscription after a complete recovery check", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: expired, error: null });
    m.admin.mockResolvedValue({ user: { id: "verified-actor" }, supabase: { rpc } });
    m.manage.mockResolvedValueOnce({ result: "checked", more: false }).mockResolvedValueOnce({ result: "accepted" });
    const response = await POST(request({ organizationId: company, projectId: project, action: "prepare_renewal" }));
    expect(response.status).toBe(200);
    expect(m.manage).toHaveBeenNthCalledWith(2, company, project, "verified-actor", "end_stalled");
  });
  it("is disabled by flags and does not expose provider errors", async () => {
    m.scope.mockReturnValueOnce(null); expect((await POST(request())).status).toBe(404); expect(m.admin).not.toHaveBeenCalled();
    m.admin.mockResolvedValue({ user: { id: "actor" } }); m.manage.mockRejectedValue(new Error("sensitive provider body"));
    const response = await POST(request()); expect(response.status).toBe(503); expect(await response.text()).not.toContain("sensitive");
  });
});
describe("scheduler boundary", () => {
  const cron = (authorization?: string) => new NextRequest("https://staging.example.test/api/razorpay/test-reconcile", { headers: authorization ? { authorization } : {} });
  const secret = "local-unit-only-not-a-credential-fixture";
  it("requires at least 32 characters and accepts the dedicated bearer alone", async () => {
    vi.stubEnv("RAZORPAY_TEST_RECONCILE_ENABLED", "true");
    vi.stubEnv("RAZORPAY_TEST_RECONCILE_SECRET", secret.slice(0, 31));
    expect((await GET(cron(`Bearer ${secret.slice(0, 31)}`))).status).toBe(404);
    expect(m.due).not.toHaveBeenCalled();

    vi.stubEnv("RAZORPAY_TEST_RECONCILE_SECRET", secret.slice(0, 32));
    m.due.mockResolvedValue([]);
    const response = await GET(cron(`Bearer ${secret.slice(0, 32)}`));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ checked: 0, failed: 0 });
  });
  it("defaults off and cannot substitute a browser session for scheduler authentication", async () => {
    vi.stubEnv("RAZORPAY_TEST_RECONCILE_ENABLED", "false"); expect((await GET(cron())).status).toBe(404);
    vi.stubEnv("RAZORPAY_TEST_RECONCILE_ENABLED", "true"); vi.stubEnv("RAZORPAY_TEST_RECONCILE_SECRET", secret);
    expect((await GET(cron())).status).toBe(401); expect((await GET(cron("Bearer wrong"))).status).toBe(401);
    expect(m.due).not.toHaveBeenCalled();
  });
  it("processes only the bounded due queue, returning sanitized failure counts", async () => {
    vi.stubEnv("RAZORPAY_TEST_RECONCILE_ENABLED", "true"); vi.stubEnv("RAZORPAY_TEST_RECONCILE_SECRET", secret);
    m.due.mockResolvedValue([{ id: "one" }, { id: "two" }]); m.recover.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error("private"));
    const response = await GET(cron(`Bearer ${secret}`));
    expect(response.status).toBe(503); expect(await response.json()).toEqual({ checked: 1, failed: 1 });
    expect(m.recover).toHaveBeenCalledTimes(2);
  });
});
