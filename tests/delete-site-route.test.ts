import { beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
const m = vi.hoisted(() => ({ auth: vi.fn(), site: vi.fn(), rpc: vi.fn(), verify: vi.fn(), signOut: vi.fn(), remove: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/razorpay/test-auth", () => ({ authenticatedCompanyAdmin: m.auth }));
vi.mock("@/lib/site-subscription-hold-server", () => ({ holdDatabase: () => {
  const q = { select: () => q, eq: () => q, single: m.site }; return { from: () => q, rpc: m.rpc };
} }));
vi.mock("@/lib/site-deletion-server", () => ({ deleteVerifiedSite: m.remove }));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({ auth: { signInWithPassword: m.verify, signOut: m.signOut } }) }));
import { POST } from "../src/app/api/sites/[projectId]/delete/route";
const site = "91499a0b-1f64-4483-9155-4947930bc13a", company = "267656d7-80f8-4793-9c8b-61d2f5b26056";
const request = (body: object = { organizationId: company, password: "test-only-password" }, origin = "https://constat-staging-app.vercel.app") => POST(new NextRequest(`${origin}/api/sites/${site}/delete`, {
  method: "POST", headers: { origin, "Content-Type": "application/json" }, body: JSON.stringify(body),
}), { params: Promise.resolve({ projectId: site }) });
beforeEach(() => {
  vi.resetAllMocks(); m.auth.mockResolvedValue({ user: { id: "owner", email: "owner@example.test" } });
  m.site.mockResolvedValue({ data: { organization_id: company } }); m.rpc.mockResolvedValue({ data: "proof" });
  m.verify.mockResolvedValue({ data: { user: { id: "owner" } } }); m.signOut.mockResolvedValue({ error: null });
});
it("binds provider password verification and deletion to the session user and row site", async () => {
  const r = await request(); expect(r.status).toBe(200);
  expect(m.verify).toHaveBeenCalledWith({ email: "owner@example.test", password: "test-only-password" });
  expect(m.remove).toHaveBeenCalledWith(site, "owner", "proof"); expect(m.signOut).toHaveBeenCalledWith({ scope: "local" });
  expect(r.headers.get("set-cookie")).toBeNull();
});
it("incorrect passwords do not start deletion", async () => {
  m.verify.mockResolvedValue({ error: { message: "wrong" }, data: {} });
  expect((await request()).status).toBe(400); expect(m.remove).not.toHaveBeenCalled();
});
it("requires identity match even if the provider returns a user", async () => {
  m.verify.mockResolvedValue({ data: { user: { id: "someone-else" } } });
  expect((await request()).status).toBe(400); expect(m.remove).not.toHaveBeenCalled();
});
it("rejects employees and sites outside the authorized company before password verification", async () => {
  m.auth.mockResolvedValueOnce(null); expect((await request()).status).toBe(403);
  m.site.mockResolvedValue({ data: { organization_id: "different" } }); expect((await request()).status).toBe(403);
  expect(m.verify).not.toHaveBeenCalled(); expect(m.remove).not.toHaveBeenCalled();
});
it("rate-limits failures before contacting Auth", async () => {
  m.rpc.mockResolvedValue({ error: { message: "Too many password attempts. Wait 15 minutes before trying again." } });
  expect((await request()).status).toBe(429); expect(m.verify).not.toHaveBeenCalled();
});
it("rejects a forged actor or proof and never passes a client-supplied password proof", async () => {
  expect((await request({ organizationId: company, password: "x", proof: "forged" })).status).toBe(400);
  expect(m.remove).not.toHaveBeenCalled();
});
it("reports uncertain provider/cleanup outcomes instead of success", async () => {
  m.remove.mockRejectedValue(new Error("Cancellation confirmation pending"));
  const r = await request(); expect(r.status).toBe(503); expect(await r.json()).toEqual({ error: "Cancellation confirmation pending" });
});
