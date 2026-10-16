import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({ getUser: vi.fn(), getClaims: vi.fn(), signInWithPassword: vi.fn(), updateUser: vi.fn(), signOut: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: m }) }));
import { POST } from "@/app/api/account/password/route";
import { companyNameSchema, passwordChangeSchema, recoveryRedirect, recoveryNotice, requestPasswordReset, updateCompanyName } from "@/lib/account-settings";
import { RECOVERY_COOKIE, sealRecovery, validRecovery } from "@/lib/password-recovery";
const user = { id: "owner", email: "fixture@example.test", updated_at: "2026-10-16T00:00:00Z" };
const secret = "disposable-test-key";
const password = "ExampleOnly123";
const payload = { mode: "change", currentPassword: "OldExample123", password, confirmPassword: password };
const origin = "https://constat-staging-app.vercel.app";
function request(body: unknown = payload, cookie = "", requestOrigin = origin) {
  return new NextRequest(`${origin}/api/account/password`, { method: "POST", headers: { origin: requestOrigin, "Content-Type": "application/json", cookie }, body: JSON.stringify(body) });
}
beforeEach(() => {
  vi.clearAllMocks(); vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", secret);
  m.getUser.mockResolvedValue({ data: { user }, error: null });
  m.getClaims.mockResolvedValue({ data: { claims: { sub: user.id, session_id: "session-a" } }, error: null });
  m.signInWithPassword.mockResolvedValue({ data: { user }, error: null });
  m.updateUser.mockResolvedValue({ data: { user }, error: null });
  m.signOut.mockResolvedValue({ error: null });
});
describe("company name edits", () => {
  it("reuses validation and updates only the selected company name", async () => {
    expect(companyNameSchema.safeParse({ name: " " }).success).toBe(false);
    expect(companyNameSchema.safeParse({ name: "x".repeat(201) }).success).toBe(false);
    const q = { update: vi.fn(), eq: vi.fn(), select: vi.fn(), maybeSingle: vi.fn() };
    for (const method of ["update", "eq", "select"] as const) q[method].mockReturnValue(q);
    q.maybeSingle.mockResolvedValue({ data: { id: "company-a", name: "Renamed" }, error: null });
    const client = { from: vi.fn(() => q) } as unknown as Parameters<typeof updateCompanyName>[0];
    await updateCompanyName(client, "company-a", { name: " Renamed ", id: "other", status: "inactive" });
    expect(q.update).toHaveBeenCalledWith({ name: "Renamed" }); expect(q.eq).toHaveBeenCalledWith("id", "company-a");
    q.maybeSingle.mockResolvedValue({ data: null, error: null });
    await expect(updateCompanyName(client, "company-a", { name: "Renamed" })).rejects.toThrow("Super Admin");
  });
});
describe("password controls", () => {
  it.each(["short", "lowercase123", "UPPERCASE123", "NoNumberHere"])("keeps existing password rules: %s", value => {
    expect(passwordChangeSchema.safeParse({ password: value, confirmPassword: value }).success).toBe(false);
  });
  it("rejects mismatched confirmation before contacting Auth", async () => {
    expect((await POST(request({ ...payload, confirmPassword: "different" }))).status).toBe(400);
    expect(m.getUser).not.toHaveBeenCalled();
  });
  it("reauthenticates only the signed-in user, changes password, and signs out globally", async () => {
    const result = await POST(request({ ...payload, email: "other@example.test", id: "other" }));
    expect(result.status).toBe(200);
    expect(m.signInWithPassword).toHaveBeenCalledWith({ email: user.email, password: payload.currentPassword });
    expect(m.updateUser).toHaveBeenCalledWith({ password, current_password: payload.currentPassword });
    expect(m.signOut).toHaveBeenCalledWith({ scope: "global" });
    expect(await result.json()).toEqual({ success: true, signOutComplete: true });
  });
  it("blocks an incorrect current password and unauthenticated requests", async () => {
    m.signInWithPassword.mockResolvedValue({ data: { user: null }, error: { message: "Invalid credentials" } });
    expect((await POST(request())).status).toBe(400); expect(m.updateUser).not.toHaveBeenCalled();
    m.getUser.mockResolvedValue({ data: { user: null }, error: null });
    expect((await POST(request())).status).toBe(401);
  });
  it("rejects cross-origin and demo requests", async () => {
    expect((await POST(request(payload, "", "https://other.test"))).status).toBe(403);
    expect((await POST(request(payload, "constat-demo=1"))).status).toBe(403);
    expect(m.getUser).not.toHaveBeenCalled();
  });
  it("does not claim an update succeeded when the provider rejects it", async () => {
    m.updateUser.mockResolvedValue({ error: { message: "New password must be different" } });
    expect((await POST(request())).status).toBe(400); expect(m.signOut).not.toHaveBeenCalled();
  });
  it("reports an already successful change separately from a sign-out failure", async () => {
    m.signOut.mockRejectedValue(new Error("Network unavailable"));
    expect(await (await POST(request())).json()).toEqual({ success: true, signOutComplete: false });
  });
});
describe("password recovery", () => {
  it("uses neutral public responses for known/unknown emails and shows signed-in send failures", async () => {
    const send = vi.fn().mockResolvedValue({ error: null });
    const client = { auth: { resetPasswordForEmail: send } } as unknown as Parameters<typeof requestPasswordReset>[0];
    expect(await requestPasswordReset(client, " Known@example.test ", origin)).toBe(recoveryNotice);
    expect(send).toHaveBeenCalledWith("known@example.test", { redirectTo: `${origin}/auth/callback?next=/reset-password` });
    send.mockResolvedValue({ error: { message: "Account not found" } });
    expect(await requestPasswordReset(client, "missing@example.test", origin)).toBe(recoveryNotice);
    await expect(requestPasswordReset(client, user.email, origin, true)).rejects.toThrow("could not be sent");
    send.mockRejectedValue(new Error("Network failed"));
    await expect(requestPasswordReset(client, user.email, origin)).rejects.toThrow("Network failed");
  });
  it.each([origin, "http://localhost:3000", "https://example-production.test"])("returns recovery to its own origin: %s", value => {
    expect(recoveryRedirect(value)).toBe(`${value}/auth/callback?next=/reset-password`);
  });
  it("requires a valid provider recovery receipt bound to the user/session", async () => {
    const recovery = { mode: "reset", password, confirmPassword: password };
    expect((await POST(request(recovery))).status).toBe(403);
    const proof = sealRecovery(user, "session-a", secret);
    expect((await POST(request(recovery, `${RECOVERY_COOKIE}=${proof}`))).status).toBe(200);
    expect(m.signInWithPassword).not.toHaveBeenCalled(); expect(m.updateUser).toHaveBeenCalledWith({ password });
  });
  it("rejects expired, tampered, other-user/session and used receipts", () => {
    const now = Date.now(), proof = sealRecovery(user, "session-a", secret, now);
    expect(validRecovery(proof, user, "session-a", secret, now)).toBe(true);
    expect(validRecovery(proof, user, "session-a", secret, now + 900_001)).toBe(false);
    expect(validRecovery(`${proof}a`, user, "session-a", secret, now)).toBe(false);
    expect(validRecovery(proof, { ...user, id: "other" }, "session-a", secret, now)).toBe(false);
    expect(validRecovery(proof, user, "session-b", secret, now)).toBe(false);
    expect(validRecovery(proof, { ...user, updated_at: "2026-10-16T01:00:00Z" }, "session-a", secret, now)).toBe(false);
  });
});
