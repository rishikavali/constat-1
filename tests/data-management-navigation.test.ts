import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ mode: "supabase", path: "/data", role: "Super Admin" }));
vi.mock("next/navigation", () => ({
  usePathname: () => session.path,
  useRouter: () => ({ replace: vi.fn() }),
}));
vi.mock("../src/components/store", () => ({
  useStore: () => ({
    ready: true,
    mode: session.mode,
    role: session.role,
    user: { role: session.role === "Super Admin" ? "super_admin" : "employee", status: "approved" },
    workspace: {
      authUser: { id: "fixture-user" },
      organizationMemberships: [{ profile_id: "fixture-user", status: "approved" }],
    },
    authError: null,
    db: { companies: [], projects: [] },
    repo: { replace: vi.fn() },
    clearError: vi.fn(),
  }),
}));

import { AuthGuard } from "../src/components/auth-guard";
import { DataManagement } from "../src/components/management";

beforeEach(() => {
  session.mode = "supabase";
  session.path = "/data";
  session.role = "Super Admin";
});

describe("legacy Data Management route", () => {
  it("does not render the retired cloud screen while redirecting registered users", () => {
    const html = renderToStaticMarkup(createElement(AuthGuard, null, createElement("p", null, "Private data page")));
    expect(html).toContain("Opening ConStat…");
    expect(html).not.toContain("Private data page");
    session.path = "/help/about-your-data";
    expect(renderToStaticMarkup(createElement(AuthGuard, null, createElement("p", null, "About your data")))).toContain("About your data");
  });

  it("keeps the isolated demo backup tools available at the old route", () => {
    session.mode = "demo";
    expect(renderToStaticMarkup(createElement(AuthGuard, null, createElement(DataManagement)))).toContain("Export All Data");
    expect(renderToStaticMarkup(createElement(DataManagement))).toContain("Import Data");
    expect(renderToStaticMarkup(createElement(DataManagement))).toContain("Load Sample Data");
  });

  it("does not expose the demo backup page to Employee accounts", () => {
    session.mode = "demo";
    session.role = "Employee";
    const html = renderToStaticMarkup(createElement(AuthGuard, null, createElement(DataManagement)));
    expect(html).toContain("Opening ConStat…");
    expect(html).not.toContain("Export All Data");
  });
});
