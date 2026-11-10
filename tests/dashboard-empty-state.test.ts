import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { emptyDatabase, type Database } from "../src/lib/models";
import { createSeed } from "../src/lib/seed";
import { displayDate, money, shiftDay, today } from "../src/lib/format";
import { inventory, statistics } from "../src/lib/statistics";
import { siteTrackingWorkspace } from "../src/lib/tracking-workspace";
import {
  dashboardPresence,
  dashboardTrend,
} from "../src/lib/dashboard-presence";

const store = vi.hoisted(() => ({
  db: null as unknown as Database,
  mode: "demo",
  user: { id: "admin" },
  workspace: { authUser: { id: "admin" } },
  trackingViewMetricIds: null as string[] | null,
  trackingMetricIds: null as string[] | null,
  selection: { companyId: "company-demo", projectId: "project-demo" },
  cloudDomains: {} as Record<
    string,
    {
      organizationId: string;
      projectId: string;
      loading: boolean;
      error: string | null;
    }
  >,
  cloudDailyWork: {
    organizationId: "company-demo",
    projectId: "project-demo",
    loading: false,
    error: null as string | null,
  },
  refreshDailyWork: vi.fn(),
  refreshCloudDomain: vi.fn(),
}));
vi.mock("../src/components/store", () => ({ useStore: () => store }));
const boundary = vi.hoisted(() => ({ ready: true, minimumDate: null as string | null, loading: false, showLoading: false, error: null as string | null, retry: vi.fn() }));
vi.mock("../src/components/site-date-boundary", () => ({ useSiteDateBoundary: () => boundary, useKolkataToday: () => today() }));
const location = vi.hoisted(() => ({ query: "" }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(location.query) }));
vi.mock("../src/components/dashboard-total-preference", () => ({
  useDashboardTotalPreference: () => ({ ready: true, selected: null, error: "", saveError: "", saving: false, save: vi.fn(), retry: vi.fn(), clearSaveError: vi.fn() }),
}));
import { Dashboard } from "../src/components/dashboard";
import { ReportingPeriodProvider } from "../src/components/reporting-period";

const site = "project-demo";
const photo = "data:image/png;base64,test";
const emptyActivity = "No activity recorded for this period.";
let standingSelection: string | null = '{"preset":"Today"}';
function render() {
  vi.stubGlobal("window", {
    localStorage: { getItem: (key: string) => key.includes("dashboard-standing-period") ? standingSelection : null },
    sessionStorage: { getItem: () => null },
  });
  try {
    return renderToStaticMarkup(createElement(ReportingPeriodProvider, {
      actorId: "admin", companyId: store.selection.companyId, projectId: site, mode: store.mode,
    }, createElement(Dashboard, { projectId: site })));
  } finally { vi.unstubAllGlobals(); }
}
function text(html: string) {
  return html.replace(/<[^>]+>/g, "");
}
beforeEach(() => {
  boundary.ready = true; boundary.minimumDate = null; boundary.loading = false; boundary.showLoading = false; boundary.error = null;
  const seed = createSeed(photo);
  boundary.minimumDate = seed.projects[0].startDate;
  standingSelection = '{"preset":"Today"}';
  location.query = "";
  store.db = {
    ...emptyDatabase(),
    companies: seed.companies,
    projects: seed.projects,
  };
  store.mode = "demo";
  store.cloudDailyWork.error = null;
  store.cloudDailyWork.loading = false;
  store.cloudDomains = Object.fromEntries(
    ["costs", "workforce", "materials", "customTracking", "issues"].map(
      (domain) => [
        domain,
        {
          organizationId: "company-demo",
          projectId: site,
          loading: false,
          error: null,
        },
      ],
    ),
  );
});

describe("dashboard record-aware empty states", () => {
  it("shows the daily panel before Site standing and defaults its range to the verified site start", () => {
    standingSelection = null;
    const html = render();
    expect(html).not.toContain('role="tablist"');
    expect(html.indexOf('id="today-on-site-title"')).toBeLessThan(html.indexOf("Site standing"));
    expect(html).toContain('class="panel dashboard-daily-report"');
    expect(html).toContain('<option selected="">Since site start</option>');
    expect(text(html)).toContain(displayDate(store.db.projects[0].startDate));
    expect(text(html)).toContain(displayDate(today()));
  });
  it("keeps a linked daily date independent of a saved Site standing preset", () => {
    location.query = "tab=daily-report&reportSite=project-demo&reportDate=2026-11-09";
    standingSelection = '{"preset":"30 days"}';
    const html = render();
    expect(html).toContain("On site · 9 Nov 2026");
    expect(html).toContain('<option selected="">30 days</option>');
    expect(html).not.toContain('role="tablist"');
    expect(text(html)).toContain("Site standing");
  });
  it("does not guess a Site standing range when the selected site's start date is missing", () => {
    standingSelection = null;
    store.db.projects[0].startDate = "";
    const html = render();
    expect(text(html)).toContain("The site&#x27;s reporting start date is unavailable.");
    expect(html).not.toContain('class="dashboard-standing-date"');
    expect(text(html)).not.toContain(emptyActivity);
  });
  it("shows compact missing sections and distinguishes missing workforce from zero", () => {
    const html = render();
    expect(text(html)).toContain(emptyActivity);
    expect(text(html)).toContain("Employees present—Attendance not recorded.");
    expect(text(html)).toContain("Labourers present—Labour count not recorded.");
    expect(text(html)).toContain("Recorded workforce—");
    expect(text(html)).toContain("No workforce records for this day.");
    expect(html).not.toContain('class="period-label"');
    expect(html).toContain('href="/attendance"');
    expect(html).toContain('href="/labour"');
    expect(html).not.toContain('href="/work-activities"');
    expect(text(html)).toContain(displayDate(today()));
    const inactiveDates = html.match(
      /<div[^>]*class="[^"]*date-custom-controls[^"]*"[^>]*>/,
    )?.[0];
    expect(inactiveDates).toContain('aria-hidden="true"');
    expect(inactiveDates).toContain('inert=""');
    expect(html.match(/class="stat"/g)).toHaveLength(4);
    expect(html).not.toContain("Diesel trend");
    expect(html).not.toContain("Material inventory");
    expect(html).not.toContain("All caught up");
    expect(html).not.toContain("dashboard-section-illustrated");
    expect(html).not.toContain("No numeric metrics");
  });
  it("does not mistake site setup or another site's entries for this site's activity", () => {
    const seed = createSeed(photo);
    store.db.machines = seed.machines;
    store.db.employees = seed.employees;
    store.db.workActivities = seed.workActivities;
    store.db.labour = [
      { ...seed.labour[0], projectId: "another-site", count: 0 },
    ];
    expect(text(render())).toContain(emptyActivity);
  });
  it("keeps a saved zero labour headcount without fabricating other totals or chart points", () => {
    store.db.labour = [
      { ...createSeed(photo).labour[0], date: today(), count: 0 },
    ];
    const html = render();
    expect(text(html)).toContain("Labourers present0People on selected day");
    expect(text(html)).toContain("Recorded workforce0Only saved records included");
    expect(html).not.toContain(emptyActivity);
    expect(html).not.toContain('class="stat-label">Diesel filled');
    expect(text(html)).toContain("Employees present—");
    expect(text(html)).toContain("Labourers present0People on selected day");
    expect(html).toContain('href="/diesel"');
    expect(html).not.toContain('class="chart"');
    expect(html.indexOf('class="dashboard-workforce-stats"')).toBeLessThan(html.indexOf('class="dashboard-primary-grid"'));
    expect(html).not.toContain("Custom site metrics");
  });
  it("explains missing labour while keeping a saved zero attendance value", () => {
    store.db.attendance = [
      { ...createSeed(photo).attendance[0], date: today(), status: "Absent" },
    ];
    const page = text(render());
    expect(page).toContain("Employees present0");
    expect(page).toContain("Employees absent1");
    expect(page).toContain("Labourers present—Labour count not recorded.");
    expect(page).toContain("Recorded workforce0Only saved records included");
  });
  it("uses the complete single-day label when attendance and labour are both saved", () => {
    const seed = createSeed(photo);
    store.db.attendance = [{ ...seed.attendance[0], date: today(), status: "Present" }];
    store.db.labour = [{ ...seed.labour[0], date: today(), count: 0 }];
    const page = text(render());
    expect(page).toContain("Labourers present0People on selected day");
    expect(page).toContain("Recorded workforce1Employees present + labourers");
    expect(page).not.toContain("Labour count not recorded.");
  });
  it("keeps depleted stock at zero but omits materials with no transactions", () => {
    const base = createSeed(photo).transactions[0];
    store.db.transactions = [
      {
        ...base,
        id: "received",
        material: "Steel",
        type: "Received",
        quantity: 10,
      },
      {
        ...base,
        id: "consumed",
        material: "Steel",
        type: "Consumed",
        area: "Foundation",
        quantity: 10,
      },
    ];
    const html = render();
    expect(text(html)).toContain("Steel available stock0 tonnesCurrent stock · all dates");
    expect(html).toContain("Material inventory");
    expect(html).not.toContain("Cement");
    expect(html).not.toContain("Coarse Aggregate");
    expect(inventory(store.db, site)[0].available).toBe(0);
  });
  it("uses a missing-data mark for an inventory column with no source entries", () => {
    store.db.transactions = [
      {
        ...createSeed(photo).transactions[0],
        material: "Steel",
        type: "Received",
        quantity: 10,
      },
    ];
    const html = render();
    expect(html).toContain('aria-label="No consumption entries">—');
    expect(html).not.toContain('aria-label="No receipt entries">—');
  });
  it("displays a saved custom value of zero and names a configured metric without entries", () => {
    const base = {
      id: "metric-zero",
      projectId: site,
      createdAt: "2026-10-11T00:00:00Z",
      updatedAt: "2026-10-11T00:00:00Z",
    };
    store.db.customTrackingDefinitions = [
      {
        ...base,
        name: "Measured waste",
        description: "",
        dataType: "number",
        unit: "kg",
        showOnDashboard: true,
        status: "Active",
      },
      {
        ...base,
        id: "missing",
        name: "Concrete tests",
        description: "",
        dataType: "number",
        unit: "",
        showOnDashboard: true,
        status: "Active",
      },
    ];
    store.db.customTrackingEntries = [
      {
        ...base,
        id: "entry-zero",
        definitionId: base.id,
        date: today(),
        value: "0",
      },
    ];
    store.db.trackingWorkspaces = [{
      ...siteTrackingWorkspace(store.db, site),
      customItems: store.db.customTrackingDefinitions.map((definition) => ({
        definitionId: definition.id, group: "Materials", hidden: false,
      })),
    }];
    const html = render();
    expect(text(html)).toContain("Measured waste0 kg1 entry");
    expect(text(html)).toContain(
      "No entries in this period for Concrete tests.",
    );
    expect(html).not.toContain('class="stat-label">Concrete tests');
  });
  it("uses current custom placement and group visibility, restoring totals without changing history", () => {
    const definition = {
      id: "custom-visible", projectId: site,
      createdAt: "2026-10-14T00:00:00Z", updatedAt: "2026-10-14T00:00:00Z",
      name: "Measured output", description: "", dataType: "number" as const,
      unit: "kg", showOnDashboard: true, status: "Active" as const,
    };
    store.db.customTrackingDefinitions = [definition];
    store.db.customTrackingEntries = [{
      ...definition, id: "recorded-zero", definitionId: definition.id,
      date: today(), value: "0",
    }];
    const history = JSON.stringify(store.db.customTrackingEntries);
    const definitions = JSON.stringify(store.db.customTrackingDefinitions);
    const settings = {
      ...siteTrackingWorkspace(store.db, site),
      groups: [{ id: "custom-group", name: "Renamed group", description: "" }],
      customItems: [{ definitionId: definition.id, group: "Materials", hidden: false }],
      hiddenGroups: [] as string[], deletedGroups: [] as "Materials"[],
    };
    store.db.trackingWorkspaces = [settings];
    const visible = () => expect(text(render())).toContain("Measured output0 kg1 entry");
    const hidden = () => expect(text(render())).not.toContain("Measured output");
    visible();
    settings.customItems[0].hidden = true; hidden();
    settings.customItems[0].hidden = false; visible();
    settings.hiddenGroups = ["Materials"]; hidden();
    settings.customItems[0].group = "custom-group"; visible();
    settings.hiddenGroups.push("custom-group"); hidden();
    settings.hiddenGroups = []; visible();
    settings.customItems[0].group = "Materials";
    settings.deletedGroups = ["Materials"]; hidden();
    settings.deletedGroups = []; visible();
    expect(JSON.stringify(store.db.customTrackingEntries)).toBe(history);
    expect(JSON.stringify(store.db.customTrackingDefinitions)).toBe(definitions);
  });
  it("requires a visible placement, this site, Active status and an eligible dashboard total", () => {
    const base = {
      projectId: site, createdAt: "2026-10-14T00:00:00Z", updatedAt: "2026-10-14T00:00:00Z",
      description: "", dataType: "number" as const, unit: "kg",
      showOnDashboard: true, status: "Active" as const,
    };
    store.db.customTrackingDefinitions = [
      { ...base, id: "unplaced", name: "Unplaced measurement" },
      { ...base, id: "inactive", name: "Inactive measurement", status: "Inactive" },
      { ...base, id: "no-total", name: "No dashboard measurement", showOnDashboard: false },
      { ...base, id: "other-site", name: "Other site measurement", projectId: "another-site" },
    ];
    store.db.trackingWorkspaces = [{
      ...siteTrackingWorkspace(store.db, site),
      customItems: store.db.customTrackingDefinitions.filter((d) => d.id !== "unplaced")
        .map((d) => ({ definitionId: d.id, group: "Materials", hidden: false })),
    }];
    const html = render();
    for (const definition of store.db.customTrackingDefinitions)
      expect(html).not.toContain(definition.name);
    expect(html).not.toContain("Custom site metrics");
  });
  it("keeps recorded equipment non-use at zero", () => {
    store.db.storeUsage = [
      {
        ...createSeed(photo).storeUsage[0],
        date: today(),
        used: "No",
        quantity: null,
      },
    ];
    expect(text(render())).toContain("Equipment usage0Items marked used");
  });
  it("retains current issues outside the selected period and populated calculations", () => {
    const seed = createSeed(photo);
    store.db = seed;
    store.db.issues = [
      { ...seed.issues[0], date: shiftDay(today(), -40), status: "Open" },
    ];
    const calculated = statistics(store.db, site, today(), today());
    const html = render();
    expect(text(html)).toContain(`Diesel cost${money(calculated.cost)}`);
    expect(text(html)).toContain(`Recorded workforce${calculated.workforce}`);
    expect(text(html)).toContain("Open site issues1Current");
    expect(html).not.toContain(emptyActivity);
    expect(html).not.toContain('class="chart"');
    expect(html.indexOf('class="dashboard-primary-grid"')).toBeLessThan(html.indexOf('class="operations-overview"'));
  });
  it("does not call a previously used site new just because the selected date is empty", () => {
    store.db.diesel = [
      { ...createSeed(photo).diesel[0], date: shiftDay(today(), -2) },
    ];
    const html = render();
    expect(text(html)).toContain(emptyActivity);
    expect(html).toContain('href="/diesel"');
    expect(html).not.toContain('class="chart"');
  });
  it("keeps missing trend days null and a recorded zero as zero without changing statistics", () => {
    store.db.labour = [
      { ...createSeed(photo).labour[0], date: today(), count: 0 },
    ];
    const from = shiftDay(today(), -1);
    const raw = statistics(store.db, site, from, today()).trend;
    const before = JSON.stringify(raw);
    const trend = dashboardTrend(
      raw,
      dashboardPresence(store.db, site, from, today()),
    );
    expect(trend[0].workforce).toBeNull();
    expect(trend[0].labour).toBeNull();
    expect(trend[1].workforce).toBe(0);
    expect(trend[1].labour).toBe(0);
    expect(trend[1].present).toBeNull();
    expect(trend[1].litres).toBeNull();
    expect(JSON.stringify(raw)).toBe(before);
  });
  it("holds results while the selected site's date boundary loads", () => {
    store.mode = "supabase";
    boundary.ready = false; boundary.loading = true;
    expect(text(render())).toContain("Loading reporting dates…");
    expect(text(render())).toContain("Site standing");
    expect(render()).not.toContain('aria-label="Date range"');
    expect(text(render())).not.toContain(emptyActivity);
    store.db.labour = [{ ...createSeed(photo).labour[0], id: "today-record", projectId: site, date: today(), count: 7 }];
    expect(text(render())).not.toContain("Labourers present7");
    boundary.loading = false; boundary.error = "Verified site date unavailable";
    expect(render()).toContain('role="alert"');
    expect(text(render())).toContain("Retry date options");
    expect(text(render())).not.toContain("Labourers present7");
    boundary.ready = true; boundary.error = null;
    expect(text(render())).toContain("Labourers present7");
  });
  it("waits for scoped cloud reads before claiming the site is empty", () => {
    store.mode = "supabase";
    store.cloudDomains.costs.loading = true;
    expect(text(render())).toContain("Loading site activity…");
    expect(text(render())).not.toContain(emptyActivity);
    store.cloudDomains.costs.loading = false;
    store.cloudDomains.costs.projectId = "previous-site";
    expect(text(render())).not.toContain(emptyActivity);
    store.cloudDomains.costs.projectId = site;
    expect(text(render())).toContain(emptyActivity);
  });
  it("reports failed reads with a retry rather than claiming no records", () => {
    store.mode = "supabase";
    store.cloudDomains.materials.error = "Unavailable";
    const html = render();
    expect(html).toContain('role="alert"');
    expect(html).toContain("Retry Materials");
    expect(text(html)).not.toContain(emptyActivity);
    store.cloudDomains.materials.error = null;
    store.cloudDailyWork.error = "Unavailable";
    expect(render()).toContain("Retry Daily Work");
    expect(text(render())).not.toContain(emptyActivity);
  });
});
