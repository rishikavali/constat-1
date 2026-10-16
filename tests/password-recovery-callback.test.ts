import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({ exchange: vi.fn(), verify: vi.fn(), claims: vi.fn() }));
vi.mock("@supabase/ssr", () => ({ createServerClient: () => ({ auth: { exchangeCodeForSession: m.exchange, verifyOtp: m.verify, getClaims: m.claims } }) }));
import { GET } from "@/app/auth/callback/route";
import { RECOVERY_COOKIE, validRecovery } from "@/lib/password-recovery";
const origin = "https://constat-staging-app.vercel.app";
const user = { id: "fixture", updated_at: "2026-10-16T00:00:00Z" };
beforeEach(() => {
  vi.clearAllMocks(); vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-secret");
  m.exchange.mockResolvedValue({ data: { user, redirectType: "recovery" }, error: null });
  m.verify.mockResolvedValue({ data: { user }, error: null });
  m.claims.mockResolvedValue({ data: { claims: { session_id: "session" } }, error: null });
});
describe("recovery callback", () => {
  it("exchanges PKCE and issues a short-lived, protected receipt on the same origin", async () => {
    const result = await GET(new NextRequest(`${origin}/auth/callback?next=/reset-password&code=disposable-code&sb_flow_id=test-flow`));
    expect(m.exchange).toHaveBeenCalledWith("disposable-code", { flowId: "test-flow" });
    expect(result.headers.get("location")).toBe(`${origin}/reset-password`);
    const cookie = result.cookies.get(RECOVERY_COOKIE)!;
    expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: "lax", maxAge: 900 });
    expect(validRecovery(cookie.value, user, "session", "test-secret")).toBe(true);
    expect(result.cookies.get("constat-demo")?.maxAge).toBe(0);
    expect(result.headers.get("cache-control")).toContain("no-store");
  });
  it("supports a provider recovery token hash without accepting other verification types", async () => {
    const result = await GET(new NextRequest(`${origin}/auth/callback?token_hash=test&type=recovery`));
    expect(m.verify).toHaveBeenCalledWith({ type: "recovery", token_hash: "test" });
    expect(result.headers.get("location")).toBe(`${origin}/reset-password`);
    const nonRecovery = await GET(new NextRequest(`${origin}/auth/callback?token_hash=test&type=email&next=/reset-password`));
    expect(nonRecovery.headers.get("location")).toBe(`${origin}/forgot-password?error=invalid-link`);
  });
  it.each(["expired", "already-used", "invalid", "different-browser"])("provides a new-link path for %s codes", async message => {
    m.exchange.mockResolvedValue({ data: { user: null }, error: new Error(message) });
    const result = await GET(new NextRequest(`${origin}/auth/callback?next=/reset-password&code=bad`));
    expect(result.headers.get("location")).toBe(`${origin}/forgot-password?error=invalid-link`);
    expect(result.cookies.get(RECOVERY_COOKIE)?.maxAge).toBe(0);
  });
  it("rejects ordinary sign-in codes on the reset route", async () => {
    m.exchange.mockResolvedValue({ data: { user, redirectType: null }, error: null });
    const result = await GET(new NextRequest(`${origin}/auth/callback?next=/reset-password&code=sign-in-code&type=recovery`));
    expect(result.headers.get("location")).toBe(`${origin}/forgot-password?error=invalid-link`);
  });
});
