import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

const migration = read(
  "../supabase/migrations/20260921000100_auth_workspace.sql",
);
const databaseTypes = read("../src/lib/supabase/database.types.ts");
const proxy = read("../src/lib/supabase/proxy.ts");
const authCallback = read("../src/app/auth/callback/route.ts");
const demoRoute = read("../src/app/auth/demo/route.ts");
const store = read("../src/components/store.tsx");
const phase2Document = read("../docs/supabase-phase2.md");
const databaseTest = read(
  "../supabase/tests/phase2_auth_workspace_rls.test.sql",
);
const supabaseConfig = read("../supabase/config.toml");

describe("Supabase Phase 2 identity and workspace foundation", () => {
  it("corrects the inherited audit sanitizer volatility without rewriting Phase 1", () => {
    expect(migration).toContain(
      "alter function private.sanitize_audit_payload(jsonb) stable",
    );
  });

  it("provisions a minimal profile through a fixed-search-path trigger and repair RPC", () => {
    expect(migration).toContain("create trigger auth_users_create_profile");
    expect(migration).toContain("create function private.ensure_profile_record");
    expect(migration).toMatch(
      /create function private\.ensure_profile_record[\s\S]*security definer[\s\S]*set search_path = ''/,
    );
    expect(migration).toContain("create function public.ensure_my_profile()");
    expect(migration).toContain("drop policy profiles_insert_self");
    expect(migration).toContain("revoke insert on public.profiles from authenticated");
  });

  it("creates the first company and Super Admin membership atomically", () => {
    expect(migration).toMatch(
      /create function public\.create_organization_with_owner[\s\S]*security definer[\s\S]*set search_path = ''/,
    );
    expect(migration).toContain("pg_advisory_xact_lock");
    expect(migration).toContain("insert into public.organizations");
    expect(migration).toContain("insert into public.organization_memberships");
    expect(migration).toContain("'super_admin'");
    expect(migration).toContain("'approved'");
    expect(migration).toContain(
      "revoke all on function public.create_organization_with_owner(text) from public, anon",
    );
  });

  it("refreshes verified sessions at the request boundary without a service key", () => {
    expect(proxy).toContain("supabase.auth.getUser()");
    expect(proxy).toContain("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
    expect(proxy).not.toMatch(/service.?role/i);
    expect(proxy).toContain('pathname === "/login"');
    expect(proxy).toContain("redirectWithSessionCookies(request, response, workspaceEntry)");
    expect(authCallback).toContain("exchangeCodeForSession");
    expect(authCallback).toContain("verifyOtp");
    expect(authCallback).toContain('!value.startsWith("//")');
    expect(demoRoute).toContain(
      'new URL(origin).host === request.headers.get("host")',
    );
  });

  it("keeps operational records local and isolated per registered account", () => {
    expect(store).toContain("operationalStorageKey(authUser.id)");
    expect(store).toContain("repo.syncWorkspaceCatalog");
    expect(store).toContain('modeRef.current === "demo"');
    expect(store).not.toMatch(/service.?role/i);
    expect(phase2Document).toContain(
      "leaving operational site records in browser storage",
    );
    expect(phase2Document).toMatch(
      /they are not inserted into Supabase by a migration or\s+seed/,
    );
    expect(supabaseConfig).toMatch(/\[db\.seed\][\s\S]*enabled = false/);
  });

  it("uses types generated from the locally applied Phase 2 schema", () => {
    expect(databaseTypes).toContain("create_organization_with_owner");
    expect(databaseTypes).toContain("ensure_my_profile");
    expect(databaseTypes).toContain(
      'foreignKeyName: "project_memberships_organization_membership_fk"',
    );
  });

  it("contains focused executable RLS regression coverage", () => {
    expect(databaseTest).toMatch(/select plan\([1-9]\d*\);/);
    expect(databaseTest).toContain("authenticated clients cannot use the retired onboarding RPC");
    expect(databaseTest).toContain("anonymous users have no organization SELECT privilege");
    expect(databaseTest).toContain("Alpha owner cannot read a Bravo project");
    expect(databaseTest).toContain("employee can read only an assigned project");
    expect(databaseTest).toContain("employee cannot elevate their own company role");
  });
});
