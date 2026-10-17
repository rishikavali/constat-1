import { beforeEach, afterEach, it, expect, vi } from "vitest";
import { NextRequest } from "next/server";
vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({ auth: vi.fn(), scope: vi.fn(), manage: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/razorpay/test-auth", () => ({ authenticatedCompanyAdmin: m.auth }));
vi.mock("@/lib/razorpay/settlement", () => ({ testEntitlementScope: m.scope }));
vi.mock("@/lib/razorpay/payment-method-server", () => ({ managePaymentMethod: m.manage, MethodError: class extends Error {} }));
import { POST } from "@/app/api/razorpay/test-payment-method/route";
const company = "00000000-0000-4000-8000-000000000001", project = "00000000-0000-4000-8000-000000000002";
const body = { organizationId: company, projectId: project, action: "start" };
const req = (data = body, origin = "https://staging.test") => new NextRequest("https://staging.test/api/razorpay/test-payment-method", { method: "POST", headers: { origin, host: "staging.test" }, body: JSON.stringify(data) });
beforeEach(() => { vi.resetAllMocks(); vi.stubEnv("RAZORPAY_TEST_SITE_BILLING_ENABLED", "true"); m.scope.mockReturnValue({});
  m.auth.mockResolvedValue({ user: { id: "actor" }, supabase: { rpc: m.rpc } });
  m.rpc.mockResolvedValue({ data: { projectId: project, completed: false, reopened: false, hasCompletion: false, requiresPayment: true, canTrack: true, renewalNeeded: false, periodEnd: null }, error: null });
  m.manage.mockResolvedValue({});
});
afterEach(() => vi.unstubAllEnvs());
it("rejects employee, unauthenticated and cross-origin requests", async () => {
  expect((await POST(req(body, "https://other.test"))).status).toBe(403);
  m.auth.mockResolvedValue(null); expect((await POST(req())).status).toBe(403); expect(m.manage).not.toHaveBeenCalled();
});
it("cannot supply a provider subscription or payment data in start", async () => {
  expect((await POST(req({ ...body, subscriptionId: "sub_Foreign" } as typeof body))).status).toBe(400);
  expect((await POST(req({ ...body, action: "verify" }))).status).toBe(400);
  expect(m.manage).not.toHaveBeenCalled();
});
it("uses the signed-in actor and user-scoped access, never client permissions", async () => {
  expect((await POST(req())).status).toBe(200);
  expect(m.rpc).toHaveBeenCalledWith("project_renewal_status", { target_project_id: project });
  expect(m.manage.mock.calls[0].slice(0,3)).toEqual([body,"actor","test"]);
});
it("blocks inaccessible sites and disabled billing", async () => {
  m.rpc.mockResolvedValue({ error: { message: "denied" } }); expect((await POST(req())).status).toBe(403);
  m.scope.mockReturnValue(null); expect((await POST(req())).status).toBe(404); expect(m.manage).not.toHaveBeenCalled();
});
it("does not expose provider errors", async () => {
  m.manage.mockRejectedValue(new Error("secret provider response")); const r = await POST(req());
  expect(r.status).toBe(503); expect(await r.text()).not.toContain("secret");
});
