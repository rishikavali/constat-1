import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { emptyDatabase, type Database } from "../src/lib/models";
import { createSeed } from "../src/lib/seed";
import {
  resolveDemoProjectSelection,
  resolveProjectSelection,
  selectableProjects,
} from "../src/lib/project-selection";

const store = vi.hoisted(() => ({
  db: null as unknown as Database,
  ready: true,
  error: "",
  mode: "demo",
  role: "Super Admin",
  canViewSummaries: true,
  summaryAccess: "allowed",
  selection: { companyId: "company-demo", projectId: "project-demo" },
  selectWorkspace: vi.fn(),
  trackingMetricIds: null,
}));
vi.mock("../src/components/store", () => ({ useStore: () => store }));
vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard", useSearchParams: () => new URLSearchParams() }));
vi.mock("../src/components/account-menu", () => ({ AccountMenu: () => null }));
vi.mock("../src/components/dashboard", () => ({
  Dashboard: ({ projectId }: { projectId: string }) =>
    createElement("p", null, `History for ${projectId}`),
  InventoryPage: () => null,
}));
import { AppShell } from "../src/components/app-shell";

const active = { id: "active", status: "active" };
const completed = { id: "completed", status: "completed" };
const held = { id: "held", status: "on_hold" };

describe("site selector completion handling", () => {
  it("uses the visible demo site for a missing saved selection and changes it on a site switch", () => {
    const catalog = {
      companies: [{ id: "demo-company" }],
      projects: [
        { id: "first-site", companyId: "demo-company", status: "Active" },
        { id: "second-site", companyId: "demo-company", status: "Active" },
        { id: "other-site", companyId: "other-company", status: "Active" },
      ],
    };
    const displayedSite = resolveDemoProjectSelection(catalog, {
      companyId: "demo-company",
      projectId: "",
    });
    expect(displayedSite).toBe("first-site");
    expect(resolveDemoProjectSelection(catalog, {
      companyId: "demo-company",
      projectId: "other-site",
    })).toBe("first-site");
    expect(resolveDemoProjectSelection(catalog, {
      companyId: "demo-company",
      projectId: "second-site",
    })).toBe("second-site");
    expect(displayedSite).not.toBe(resolveDemoProjectSelection(catalog, {
      companyId: "demo-company",
      projectId: "second-site",
    }));
  });

  it("excludes only completed sites, preserving order and billing-independent visibility", () => {
    const cancelled = {
      id: "cancelled",
      status: "active",
      subscriptionStatus: "cancelled",
    };
    const expired = { id: "expired", status: "active", access: "expired" };
    const projects = [completed, held, cancelled, active, expired];
    expect(selectableProjects(projects)).toEqual([
      held,
      cancelled,
      active,
      expired,
    ]);
    expect(projects).toHaveLength(5);
    expect(selectableProjects([{ id: "local", status: "Completed" }])).toEqual(
      [],
    );
  });

  it("falls back on newly confirmed completion using only the accessible company's catalog", () => {
    const previous = [{ ...completed, status: "active" }, active];
    expect(
      resolveProjectSelection([completed, active], completed.id, previous),
    ).toBe(active.id);
    expect(
      resolveProjectSelection([completed], completed.id, [...previous, held]),
    ).toBe("");
    expect(resolveProjectSelection(previous, completed.id, previous)).toBe(
      completed.id,
    );
  });

  it("keeps the fallback after a saved selection is restored", () => {
    const projects = [completed, active];
    const projectId = resolveProjectSelection(projects, completed.id, [
      { ...completed, status: "active" },
    ]);
    const restored = JSON.parse(JSON.stringify({ projectId }));
    expect(resolveProjectSelection(projects, restored.projectId)).toBe(
      active.id,
    );
    expect(selectableProjects(projects)).toEqual([active]);
  });

  it("uses the existing empty selection when the last site completes, including after reload", () => {
    const id = resolveProjectSelection([completed], completed.id, [
      { ...completed, status: "active" },
    ]);
    expect(id).toBe("");
    expect(resolveProjectSelection([completed], id)).toBe("");
  });

  it("preserves explicit completed-history selection through refresh and reload", () => {
    expect(
      resolveProjectSelection([completed, active], completed.id, [
        completed,
        active,
      ]),
    ).toBe(completed.id);
    expect(resolveProjectSelection([completed, active], completed.id)).toBe(
      completed.id,
    );
    expect(resolveProjectSelection([completed], completed.id)).toBe(
      completed.id,
    );
    expect(
      resolveProjectSelection([completed, active], active.id, [
        { ...completed, status: "active" },
        active,
      ]),
    ).toBe(active.id);
  });

  it("never automatically chooses a completed site for a missing or inaccessible selection", () => {
    expect(
      resolveProjectSelection([completed, held, active], "unassigned"),
    ).toBe(held.id);
    expect(resolveProjectSelection([completed], "unassigned")).toBe("");
  });
});

describe("rendered project selector", () => {
  beforeEach(() => {
    const seed = createSeed("data:image/png;base64,test");
    const project = seed.projects[0];
    store.db = {
      ...emptyDatabase(),
      companies: seed.companies,
      projects: [
        {
          ...project,
          id: "completed",
          name: "Finished site",
          status: "Completed",
        },
        { ...project, id: "active", name: "Open site", status: "Active" },
        {
          ...project,
          id: "other-company",
          companyId: "unrelated",
          name: "Other company",
          status: "Active",
        },
      ],
    };
    store.selection = { companyId: project.companyId, projectId: "active" };
  });
  const render = () => renderToStaticMarkup(createElement(AppShell));
  const selector = (html: string) =>
    html.match(/<select aria-label="Current project"[\s\S]*?<\/select>/)?.[0] ??
    "";

  it("omits completed and other-company options without deleting the site catalog", () => {
    const html = render();
    expect(selector(html)).toContain('value="active"');
    expect(selector(html)).not.toContain('value="completed"');
    expect(selector(html)).not.toContain('value="other-company"');
    expect(store.db.projects).toHaveLength(3);
  });

  it("offers only My Sites in the settings navigation", () => {
    const html = render();
    const navigation = html.match(/<nav[\s\S]*?<\/nav>/)?.[0] ?? "";
    expect(navigation.match(/href="\/my-sites"/g)).toHaveLength(1);
    expect(html).not.toContain('href="/projects"');
    expect(html).not.toContain("Manage Projects");
  });

  it("keeps completed history open while the dropdown offers active sites", () => {
    store.selection.projectId = "completed";
    const html = render();
    expect(selector(html)).toContain("Viewing completed site history");
    expect(selector(html)).not.toContain('value="completed"');
    expect(html).toContain("History for completed");
    expect(html).not.toContain("History for active");
  });

  it("renders the existing empty state after the last site's completion", () => {
    store.db.projects = store.db.projects.filter((p) => p.id === "completed");
    store.selection.projectId = "";
    const html = render();
    expect(selector(html)).toContain("No project selected");
    expect(html).toContain("Create your first project");
    expect(html).not.toContain("History for completed");
  });
});
