import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { AuthRepository } from "@/lib/auth-repository";
import type { StorageAdapter } from "@/lib/repository";

vi.mock("server-only", () => ({}));
const auth = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth }) }));
import { POST } from "@/app/auth/demo/route";

function memory(): StorageAdapter {
  let value: string | null = null;
  return { read: () => value, write: (next) => { value = next; } };
}

describe("one-click sample workspace entry", () => {
  it("selects either seeded role with its existing site permissions and no password", async () => {
    const accounts = memory(), session = memory();
    const local = new AuthRepository(accounts, session, (id) => id === "project-demo");
    await local.hydrate("project-demo");
    const storedAccounts = accounts.read();
    local.enterDemo("super_admin");
    expect(local.getAccess()).toMatchObject({ role: "Super Admin", allProjects: true });
    local.enterDemo("employee");
    expect(local.getAccess()).toMatchObject({ role: "Employee", projectIds: ["project-demo"] });
    expect(local.getSnapshot().users).toEqual([]);
    expect(accounts.read()).toBe(storedAccounts);
    const restored = new AuthRepository(accounts, session, (id) => id === "project-demo");
    await restored.hydrate("project-demo");
    expect(restored.getSnapshot().user?.role).toBe("employee");
  });

  it("does not set a demo cookie when a registered session exists", async () => {
    auth.getSession.mockResolvedValue({ data: { session: { user: { id: "registered" } } }, error: null });
    const request = new NextRequest("https://staging.example.test/auth/demo", { method: "POST", headers: { origin: "https://staging.example.test", host: "staging.example.test" } });
    const response = await POST(request);
    expect(response.status).toBe(409);
    expect(response.cookies.get("constat-demo")).toBeUndefined();
  });

  it("starts only an isolated demo session when no registered session exists", async () => {
    auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
    const request = new NextRequest("https://staging.example.test/auth/demo", { method: "POST", headers: { origin: "https://staging.example.test", host: "staging.example.test" } });
    const response = await POST(request);
    expect(response.status).toBe(200);
    expect(response.cookies.get("constat-demo")?.value).toBe("1");
  });
});
