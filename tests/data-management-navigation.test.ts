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
import { ReportsPage } from "../src/components/management";

beforeEach(() => {
  session.mode = "supabase";
  session.path = "/data";
  session.role = "Super Admin";
});

describe("Reports access", () => {
  it("renders the report page for approved registered users without demo backup controls", () => {
    const html = renderToStaticMarkup(createElement(AuthGuard, null, createElement(ReportsPage)));
    expect(html).toContain("<h1>Reports</h1>");
    expect(html).toContain("Preview and export reports for this site.");
    expect(html).toContain("Select a site to configure a report.");
    expect(html).not.toContain("Export All Data");
  });

  it("keeps the isolated demo backup tools available at the old route", () => {
    session.mode = "demo";
    expect(renderToStaticMarkup(createElement(AuthGuard, null, createElement(ReportsPage)))).toContain("Export All Data");
    expect(renderToStaticMarkup(createElement(ReportsPage))).toContain("Import Data");
    expect(renderToStaticMarkup(createElement(ReportsPage))).toContain("Load Sample Data");
  });

  it("allows employees to reach Reports without gaining backup access", () => {
    session.mode = "demo";
    session.role = "Employee";
    const html = renderToStaticMarkup(createElement(AuthGuard, null, createElement(ReportsPage)));
    expect(html).toContain("<h1>Reports</h1>");
    expect(html).toContain("Preview and export reports for this site.");
    expect(html).not.toContain("Export All Data");
    expect(html).not.toContain("Import Data");
  });
});
