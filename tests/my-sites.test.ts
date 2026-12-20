import { createElement, type ComponentProps, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSeed } from "../src/lib/seed";
import type { Database } from "../src/lib/models";
import config from "../next.config";
import { searchSites, siteDirectoryPage, sitesInTab } from "../src/lib/my-sites-directory";

const store = vi.hoisted(() => ({
  mode: "supabase",
  role: "Super Admin",
  selection: { companyId: "company", projectId: "selected" },
  workspace: {
    organizations: [{ id: "company", name: "Test company" }],
    projects: [] as Array<{
      id: string;
      name: string;
      organization_id: string;
      status: string;
      site_name: string;
      location: string;
      start_date: string;
    }>,
  },
  db: null as unknown as Database,
  repo: {
    getSiteDirectory: vi.fn(() => [
      { id: "available", name: "Available site", siteName: "Another site" },
    ]),
  },
  user: { id: "employee" },
  requests: [],
  memberships: [{ userId: "employee", projectId: "selected", status: "active" }, { userId: "employee", projectId: "finished", status: "active" }],
  auth: {},
  selectWorkspace: vi.fn(),
  createProject: vi.fn(),
}));
const links = vi.hoisted(
  () =>
    [] as Array<{ href: string; children?: ReactNode; onClick?: () => void }>,
);
const completionRows = vi.hoisted(() => [] as string[]);
const route = vi.hoisted(() => ({ subscription: "" }));
vi.mock("../src/components/store", () => ({ useStore: () => store }));
vi.mock("../src/components/site-action-menu", () => ({ SiteActionMenu: ({ name, children }: { name: string; children: ReactNode }) => createElement("div", { "aria-label": `Manage site: ${name}` }, "Manage site", children) }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams({ subscription: route.subscription }),
}));
vi.mock("next/link", () => ({
  default: (props: (typeof links)[number]) => {
    links.push(props);
    return createElement("a", { href: props.href }, props.children);
  },
}));
vi.mock("../src/components/complete-site", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../src/components/complete-site")>();
  return {
    ...actual,
    CompleteSiteButton: (
      props: ComponentProps<typeof actual.CompleteSiteButton>,
    ) => {
      completionRows.push(props.project.id);
      return createElement(actual.CompleteSiteButton, props);
    },
  };
});
import { MySites } from "../src/components/site-access";

const props = {
  companyId: "company",
  projectId: "selected",
  onSelectCompany: vi.fn(),
};
const render = () => renderToStaticMarkup(createElement(MySites, props));
const project = (
  id: string,
  status = "active",
  organization_id = "company",
) => ({
  id,
  name: `Site ${id}`,
  status,
  organization_id,
  site_name: `Location ${id}`,
  location: "Test location",
  start_date: "2026-10-01",
});

beforeEach(() => {
  vi.clearAllMocks();
  links.length = 0;
  completionRows.length = 0;
  route.subscription = "";
  store.role = "Super Admin";
  store.mode = "supabase";
  store.workspace.projects = [
    project("selected"),
    project("other"),
    project("finished", "completed"),
    project("unrelated", "active", "another-company"),
  ];
  const seed = createSeed("data:image/png;base64,test");
  store.db = {
    ...seed,
    companies: [{ ...seed.companies[0], id: "company" }],
    projects: [
      {
        ...seed.projects[0],
        companyId: "company",
        id: "selected",
        name: "Site selected",
      },
      {
        ...seed.projects[0],
        companyId: "company",
        id: "finished",
        name: "Site finished",
        status: "Completed",
      },
    ],
  };
});

describe("consolidated My Sites", () => {
  it("groups the location with its site and keeps access, dates and actions in order", () => {
    const headings = (markup: string) => Array.from(
      markup.split("</thead>")[0].matchAll(/<th\b[^>]*>([^<]+)<\/th>/g), match => match[1],
    );
    const html = render();
    expect(headings(html)).toEqual(["Site", "Access", "First payment date", "Actions"]);
    expect(html).toContain('<div class="site-location">Test location</div>');
    expect(html).not.toMatch(/Location selected|Location other|Location finished/);
    for (const role of ["Super Admin", "Employee"]) {
      store.mode = "demo";
      store.role = role;
      const demo = render();
      expect(headings(demo)).toEqual(["Site", "Access", "Reporting start date", "Actions"]);
      expect(demo).toContain(`<div class="site-location">${store.db.projects[0].location}</div>`);
      expect(demo).not.toContain("Block A · Hyderabad");
      expect(demo).not.toContain("Another site");
      expect(demo).not.toContain("<th>Company</th>");
    }
  });

  it("keeps management attached to each row, independent of the selected site", () => {
    const html = render();
    expect(html).toContain("My Sites");
    expect(html).toContain("Add Site");
    expect(completionRows).toEqual(["selected", "other"]);
    expect(html).toContain('id="subscription-selected"');
    expect(html).toContain('id="subscription-other"');
    expect(html).not.toContain('id="subscription-finished"');
    expect(html).toContain('id="my-sites-tab-completed"');
    expect(html).toContain('my-sites-tab-count">1</span>');
    expect(html).not.toContain("Site unrelated");
    expect(html).toContain("Current site");
    expect(html).not.toMatch(
      /Select project|Open site|<th>Selection<\/th>|>Selected</,
    );
    expect(links.filter((link) => link.href === "/dashboard")).toHaveLength(0);
    expect(store.selectWorkspace).not.toHaveBeenCalled();
  });

  it("lists each active site once with its subscription and completion controls in the same row", () => {
    const html = render();
    expect(html).not.toContain("₹2,999 per site per month");
    for (const id of ["selected", "other"]) {
      const row = html.match(/<tr>[\s\S]*?<\/tr>/g)?.find(row => row.includes(`id="subscription-${id}"`));
      expect(row).toContain(`<strong>Site ${id}</strong>`);
      expect(row).not.toMatch(new RegExp(`<strong>Site ${id}</strong><span[^>]*class="badge`));
      expect(row).toContain("Manage subscription");
      expect(row).toContain("Complete site");
      expect(row).toContain("Edit site");
      expect(row).toContain("View checklist"); // Fallback while tracking access is unresolved.
      expect(html.match(new RegExp(`<strong>Site ${id}</strong>`, "g"))).toHaveLength(1);
      expect(html).not.toContain(`<h3>Site ${id}</h3>`);
    }
    expect(html).not.toContain('aria-label="Site subscriptions"');
    expect(html).not.toContain("Check payment evidence");
  });

  it("paginates large active lists while retaining their full category count", () => {
    store.workspace.projects = Array.from({ length: 16 }, (_, i) => project(`site-${i}`));
    const html = render();
    expect(html).toContain('id="subscription-site-14"');
    expect(html).not.toContain('id="subscription-site-15"');
    expect(html).toContain('my-sites-tab-count">16</span>');
    expect(html).toContain("Page 1 of 2");
    expect(completionRows).toHaveLength(15);
  });

  it("opens the directory page containing the requested subscription", () => {
    store.workspace.projects = Array.from({ length: 16 }, (_, i) => project(`site-${i}`));
    route.subscription = "site-15";
    const html = render();
    expect(html).toContain('id="subscription-site-15"');
    expect(html).toContain("Page 2 of 2");
    expect(html).not.toContain('id="subscription-site-14"');
  });

  it("finds completed subscriptions without surfacing other companies or employee billing controls", () => {
    route.subscription = "finished";
    expect(render()).toContain('id="subscription-finished"');
    expect(render()).not.toContain("Site setup");
    route.subscription = "unrelated";
    expect(render()).not.toContain("Site unrelated");
    store.role = "Employee";
    route.subscription = "finished";
    const html = render();
    expect(html).not.toContain('id="subscription-finished"');
    expect(html).toContain("Site selected");
  });

  it("puts only lifecycle-completed sites in the Completed category", () => {
    const projects = store.workspace.projects;
    expect(sitesInTab(projects, "completed").map((site) => site.id)).toEqual(["finished"]);
    expect(sitesInTab(projects, "active").map((site) => site.id)).toEqual(["selected", "other", "unrelated"]);
    const restricted = project("restricted", "read_only") as unknown as typeof projects[number];
    expect(sitesInTab([restricted], "active")).toHaveLength(1);
    expect(sitesInTab([restricted], "completed")).toHaveLength(0);
  });

  it("shows employees their sites/history without creation, completion, renewal or billing controls", () => {
    store.role = "Employee";
    const html = render();
    expect(html).toContain("Site other");
    expect(html).toContain("Completed");
    expect(html).not.toMatch(
      /Add Site|Edit site|Complete site|Renew site|Manage subscription|Site subscriptions|Site setup|View checklist|<th>Completion<\/th>|Open site|Selected/,
    );
    expect(completionRows).toEqual([]);
  });

  it("does not offer employees Add Site through the empty state", () => {
    store.role = "Employee";
    store.workspace.projects = [];
    const html = render();
    expect(html).toContain("No ongoing construction sites assigned yet.");
    expect(html).not.toContain("Add Site");
  });

  it("keeps Completed available when no active sites remain", () => {
    store.workspace.projects = [project("finished", "completed")];
    const html = render();
    expect(html).toContain("No ongoing sites.");
    expect(html).toContain('my-sites-tab-count">1</span>');
    expect(html).not.toContain("Site finished");
    expect(completionRows).toEqual([]);
  });

  it("searches project name and location without changing counts and clamps pagination", () => {
    const sites = store.workspace.projects;
    expect(searchSites(sites, "  SITE OTHER ").map((site) => site.id)).toEqual(["other"]);
    expect(searchSites(sites, "test LOCATION").map((site) => site.id)).toHaveLength(4);
    expect(searchSites(sites, "no match")).toHaveLength(0);
    expect(siteDirectoryPage(16, 4, 15)).toBe(1);
    expect(siteDirectoryPage(0, 4, 15)).toBe(0);
    expect(siteDirectoryPage(16, -1, 15)).toBe(0);
  });

  it("uses the shared demo site directory with local management controls", () => {
    store.mode = "demo";
    const html = render();
    expect(html).toContain("Add Site");
    expect(html).toContain("Manage site");
    expect(html).toContain("Site setup");
    expect(html).not.toContain("View checklist");
    expect(html).toContain("Edit site");
    expect(html).toContain("Complete site");
    expect(html).toContain("Current site");
    expect(html).toContain("Sample · ");
    expect(html).not.toContain("Add company");
    expect(html).not.toContain("Add project");
    expect(html).not.toMatch(/Select project|Open site/);
  });

  it("retains demo employee access requests and completed history", () => {
    store.mode = "demo";
    store.role = "Employee";
    const html = render();
    expect(html).toContain("Request Access");
    expect(html).toContain("My Requests");
    expect(html).toContain('id="my-sites-tab-completed"');
    expect(html).toContain('my-sites-tab-count">1</span>');
    expect(html).not.toMatch(/Add Site|Edit site|Complete site|Open site/);
  });

  it("redirects the legacy route to My Sites before auth routing", async () => {
    expect(await config.redirects?.()).toContainEqual({
      source: "/projects",
      destination: "/my-sites",
      permanent: true,
    });
  });
});
