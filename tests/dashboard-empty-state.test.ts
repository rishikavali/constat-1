import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { emptyDatabase, type Database } from "../src/lib/models";
import { createDemoSeed, createSeed } from "../src/lib/seed";
import { defaultMetricConfiguration } from "../src/lib/default-tracking";
import { businessDay } from "../src/lib/entry-edit-window";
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
  role: "Super Admin",
  readOnly: false,
  user: { id: "admin" },
  workspace: { authUser: { id: "admin" }, organizationMemberships: [], projectMemberships: [] },
  memberships: [] as { projectId: string; userId: string; status: string; trackingMetricIds: string[] }[],
  users: [] as { id: string; role: string; status: string }[],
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
const preference = vi.hoisted(() => ({ selected: null as string[] | null }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(location.query) }));
vi.mock("../src/components/dashboard-total-preference", () => ({
  useDashboardTotalPreference: () => ({ ready: true,
    record: preference.selected === null ? null : { legacySelected: preference.selected, updatedAt: null,
      dailySelected: null, dailyOffered: null, standingSelected: null, standingOffered: null },
    error: "", saveError: "", saving: false, save: vi.fn(), retry: vi.fn(), clearSaveError: vi.fn() }),
}));
import { Dashboard } from "../src/components/dashboard";
import { ReportingPeriodProvider } from "../src/components/reporting-period";

const site = "project-demo";
const photo = "data:image/png;base64,test";
let standingSelection: string | null = '{"preset":"Today"}';
function render(projectId = site, storage: Record<string, string> = {}) {
  vi.stubGlobal("window", {
    localStorage: { getItem: (key: string) => key.includes("dashboard-standing-period") ? standingSelection : storage[key] ?? null },
    sessionStorage: { getItem: () => null },
  });
  try {
    return renderToStaticMarkup(createElement(ReportingPeriodProvider, {
      actorId: "admin", companyId: store.selection.companyId, projectId, mode: store.mode,
    }, createElement(Dashboard, { projectId })));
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
  preference.selected = null;
  location.query = "";
  store.db = {
    ...emptyDatabase(),
    companies: seed.companies,
    projects: seed.projects,
  };
  store.mode = "demo";
  store.role = "Super Admin";
  store.user.id = "admin";
  store.readOnly = false;
  store.memberships = [];
  store.users = [];
  store.trackingViewMetricIds = null;
  store.trackingMetricIds = null;
  store.cloudDailyWork.error = null;
  store.cloudDailyWork.loading = false;
  store.cloudDomains = Object.fromEntries(
    ["costs", "workforce", "materials", "customTracking", "issues", "machinery"].map(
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
  it("identifies the selected site in the standing header even when project names match", () => {
    const first = store.db.projects[0];
    store.db.projects.push({ ...first, id: "second-site", location: "Veenavanka" });
    const header = (id: string) => text(render(id).split('id="site-standing"')[1].split("</header>")[0]);
    expect(header(site)).toContain(`${first.name} — ${first.location}`);
    expect(header("second-site")).toContain(`${first.name} — Veenavanka`);
    expect(header("second-site")).not.toContain(first.location);
  });

  it("shows the daily panel before Site standing and defaults its range to the verified site start", () => {
    standingSelection = null;
    const html = render();
    expect(html).not.toContain('role="tablist"');
    expect(html.indexOf('class="site-setup-shortcut"')).toBeGreaterThan(-1);
    expect(html.indexOf('class="site-setup-shortcut"')).toBeLessThan(html.indexOf('id="today-on-site-title"'));
    expect(html).toContain("0 of 4 steps complete");
    expect(html).toContain('id="site-setup"');
    expect(html.indexOf('id="today-on-site-title"')).toBeLessThan(html.indexOf("Site standing"));
    expect(html).toContain('<h1 id="today-on-site-title">Today on site</h1>');
    expect(html).toContain('class="group-summary-card dashboard-daily-report dashboard-daily-report--overview"');
    expect(html).toContain('Site standing date range: All time');
    expect(html).toContain(displayDate(store.db.projects[0].startDate));
    expect(html).toContain(displayDate(today()));
  });
  it.each([1, 2, 3])("shows compact progress at %i steps and ignores saved choices on read-only sites", count => {
    store.db.trackingWorkspaces = [siteTrackingWorkspace(store.db, site)];
    if (count >= 2) store.db.labour = createSeed(photo).labour;
    if (count === 3) {
      store.users = [{ id: "employee", role: "employee", status: "approved" }];
      store.memberships = [{ projectId: site, userId: "employee", status: "active", trackingMetricIds: ["attendance"] }];
    }
    const html = render();
    expect(html).toContain(`${count} of 4 steps complete`);
    expect(html).toContain('class="site-setup-shortcut" aria-expanded="false"');
    expect(html).not.toContain('id="site-setup"');

    const saved = { [`constat.dashboard-site-setup.v1.demo.admin.${site}`]: "expanded" };
    expect(render(site, saved)).toContain('id="site-setup"');
    store.readOnly = true;
    expect(render(site, saved)).not.toContain("dashboard-site-setup");
  });
  it("keeps manual choices separate for each signed-in user and lets My Sites open a collapsed checklist", () => {
    const saved = { [`constat.dashboard-site-setup.v1.demo.admin.${site}`]: "collapsed" };
    expect(render(site, saved)).not.toContain('id="site-setup"');
    location.query = `siteSetup=${site}`;
    expect(render(site, saved)).toContain('id="site-setup"');
    location.query = "";
    store.user.id = "another-admin";
    expect(render(site, saved)).toContain('id="site-setup"');
  });
  it("hides completed setup even with a saved choice and keeps every step actionable from My Sites", () => {
    store.db = createSeed(photo);
    store.db.trackingWorkspaces = [{ ...siteTrackingWorkspace(store.db, site),
      hiddenItems: ["daily-machinery-usage", "diesel", "work-log", "stores"] }];
    store.users = [{ id: "employee", role: "employee", status: "approved" }];
    store.memberships = [{ projectId: site, userId: "employee", status: "active", trackingMetricIds: ["attendance"] }];

    expect(render()).not.toContain("dashboard-site-setup");
    expect(render(site, { [`constat.dashboard-site-setup.v1.demo.admin.${site}`]: "expanded" })).not.toContain("dashboard-site-setup");
    location.query = "siteSetup=another-site";
    expect(render()).not.toContain("dashboard-site-setup");
    location.query = `siteSetup=${site}`;
    const checklist = render();
    expect(checklist).toContain("Site setup complete");
    expect(checklist).toContain("4 of 4 steps complete");
    expect(checklist).toContain('<ol class="site-setup-steps">');
    expect(checklist).toContain('href="/users?reportSite=project-demo"');
    expect(checklist.match(/href="\/custom-tracking\?reportSite=project-demo"/g)).toHaveLength(2);
    expect(checklist).toContain('href="/on-site?reportSite=project-demo"');
    store.readOnly = true;
    expect(render()).not.toContain("dashboard-site-setup");
  });
  it("withholds the shortcut and explicit checklist from staff and restricted or completed sites", () => {
    location.query = `siteSetup=${site}`;
    const restricted = () => expect(render()).not.toMatch(/site-setup-shortcut|id="site-setup"/);
    store.role = "Employee";
    restricted();
    store.role = "Co-admin";
    restricted();
    store.role = "Super Admin";
    store.readOnly = true;
    restricted();
    store.readOnly = false;
    store.db.projects[0].status = "Completed";
    restricted();
  });
  it("keeps a linked daily date independent of a saved Site standing preset", () => {
    location.query = "tab=daily-report&reportSite=project-demo&reportDate=2026-11-09";
    standingSelection = '{"preset":"30 days"}';
    const html = render();
    expect(html).toContain('<h1 id="today-on-site-title">On site</h1>');
    expect(html).toContain('<span class="daily-report-date-value">9 Nov 2026</span>');
    expect(html).toContain('Site standing date range: 30 days');
    expect(html).not.toContain('role="tablist"');
    expect(text(html)).toContain("Site standing");
  });
  it("shows the applied Site standing dates once when the site starts partway through the selection", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2027-01-03T06:30:00Z"));
      store.db.projects[0].startDate = "2026-12-31";
      const trigger = () => text(render().match(/<button [^>]*aria-label="Site standing date range:[^>]*>(.*?)<\/button>/)?.[1] ?? "");
      standingSelection = JSON.stringify({ preset: "7 days" });
      expect(trigger()).toBe("Last 7 days · 31 Dec 2026 – 3 Jan 2027");
      standingSelection = JSON.stringify({ preset: "Custom", from: "2026-12-20", to: "2027-01-02" });
      expect(trigger()).toBe("31 Dec 2026 – 2 Jan 2027");
      store.db.projects[0].startDate = "2027-01-03";
      standingSelection = JSON.stringify({ preset: "30 days" });
      expect(trigger()).toBe("Last 30 days · 3 Jan 2027");
      standingSelection = null;
      expect(trigger()).toBe("All time");
    } finally { vi.useRealTimers(); }
  });
  it("uses a saved creation date for an older demo site without a start date", () => {
    standingSelection = null;
    store.db.projects[0].startDate = "";
    const html = render();
    expect(html).toContain('Site standing date range: All time');
    expect(text(html)).not.toContain("The site&#x27;s reporting start date is unavailable.");
  });
  it("does not guess a start date when neither saved site date is valid", () => {
    standingSelection = null;
    store.db.projects[0].startDate = "";
    store.db.projects[0].createdAt = "invalid";
    const html = render();
    expect(text(html)).toContain("The site&#x27;s reporting start date is unavailable.");
    expect(text(html)).not.toContain("No work items yet.");
  });
  it("shows compact missing sections and distinguishes missing workforce from zero", () => {
    const html = render();
    expect(text(html)).toContain("Work done in selected periodNo work items yet.");
    expect(text(html)).toContain("Attendance not marked. No labour count recorded.");
    expect(html).toContain('aria-label="Attendance not recorded">—');
    expect(html).toContain('aria-label="Labour count not recorded">—');
    expect(html).toContain('aria-label="No diesel entries in this period">—');
    expect(html).not.toContain('class="period-label"');
    expect(html).toContain('href="/attendance?');
    expect(html).toContain('href="/labour?');
    expect(html).toContain('href="/work-log?');
    expect(text(html)).toContain(displayDate(today()));
    expect(html).not.toContain('date-custom-controls');
    expect(html.indexOf('id="dashboard-work-executed-title"')).toBeLessThan(html.indexOf('aria-label="Workforce and diesel totals"'));
    expect(html).not.toContain("Diesel trend");
    expect(html).toContain("Material inventory");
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
    expect(render()).toContain('aria-label="Labour count not recorded">—');
  });
  it("shows the daily labour count below absences for the selected site, day, and view permission", () => {
    const currentDay = today();
    const earlier = shiftDay(currentDay, -1);
    const noEntry = shiftDay(currentDay, -2);
    const secondSite = "second-site";
    const seed = createSeed(photo).labour[0];
    store.db.projects.push({ ...store.db.projects[0], id: secondSite });
    store.db.labour = [
      { ...seed, id: "saved", projectId: site, date: currentDay, count: 5 },
      { ...seed, id: "zero", projectId: site, date: earlier, count: 0 },
      { ...seed, id: "elsewhere", projectId: secondSite, date: currentDay, count: 9 },
    ];

    const workforce = (date: string, projectId = site) => {
      location.query = `reportSite=${projectId}&reportDate=${date}`;
      return render(projectId).split('aria-labelledby="daily-report-workforce"')[1]?.split("</section>")[0] ?? "";
    };

    expect(text(workforce(currentDay))).toContain("Employees present—Employees absent—Labourers5Attendance not marked.");
    expect(text(workforce(earlier))).toContain("Employees present—Employees absent—Labourers0Attendance not marked.");
    expect(workforce(earlier)).toContain('aria-label="Labourers: 0"');
    expect(workforce(earlier)).toContain("View labour count");
    expect(workforce(earlier)).not.toContain("Record labour count");
    expect(workforce(noEntry)).toContain('aria-label="No labour count recorded">—</span>');
    expect(workforce(noEntry)).not.toContain("View labour count");
    expect(workforce(noEntry)).toMatch(/<button[^>]*aria-haspopup="dialog">Record labour count<\/button>/);
    expect(text(workforce(currentDay, secondSite))).toContain("Employees present—Employees absent—Labourers9Attendance not marked.");

    store.trackingViewMetricIds = ["attendance"];
    expect(workforce(currentDay)).not.toContain("View labour count");
    expect(text(workforce(currentDay))).toContain("Employees present—Employees absent—Attendance not marked.");
    expect(text(workforce(currentDay))).not.toContain("No labour count recorded.");
    store.trackingViewMetricIds = ["labour"];
    expect(text(workforce(currentDay))).toContain("Labourers5");
    expect(text(workforce(currentDay))).not.toContain("Attendance not marked.");
    store.trackingMetricIds = [];
    expect(workforce(currentDay)).toContain("View labour count");
    expect(workforce(noEntry)).not.toContain("Record labour count");
  });
  it("shows the daily machinery sheet for the selected site and date with permission-aware actions", () => {
    const usedDay = today();
    const unusedDay = shiftDay(usedDay, -1);
    const emptyDay = shiftDay(usedDay, -2);
    const otherSite = "second-site";
    store.db.projects.push({ ...store.db.projects[0], id: otherSite });
    const usage = (projectId: string, date: string, machineName: string, status: string, quantity: string, unit: string) => ({
      id: `${projectId}:${date}`, projectId, date, metricId: "daily-machinery-usage" as const,
      definition: defaultMetricConfiguration(store.db, projectId, "daily-machinery-usage"),
      values: { machineId: projectId, machineName, status, quantity, unit },
      createdAt: `${usedDay}T12:00:00Z`, updatedAt: `${usedDay}T12:00:00Z`,
    });
    store.db.defaultTrackingEntries = [
      usage(site, usedDay, "QA Mixer", "Used", "8", "Hours"),
      usage(site, unusedDay, "QA Mixer", "Not used", "", ""),
      usage(otherSite, usedDay, "QA Loader", "Used", "14", "Kilometres"),
    ];

    const card = (date: string, projectId = site) => {
      location.query = `reportSite=${projectId}&reportDate=${date}`;
      return render(projectId).split('id="today-on-site-title"')[1].split('id="site-standing"')[0];
    };
    const saved = card(usedDay);
    expect(saved).toMatch(/^>Today on site<\/h1>/);
    expect(saved).toMatch(/class="daily-report-section-heading"><h2 id="daily-report-machinery"[^>]*>[\s\S]*?Machinery Usage[\s\S]*?<\/h2><a[^>]*>View usage sheet/);
    expect(saved).toContain('aria-label="1 machine used">1</span>');
    expect(saved).toMatch(/daily-report-workforce[\s\S]*View usage sheet[\s\S]*QA Mixer[\s\S]*>8<.*>h<[\s\S]*daily-report-diary/);
    expect(saved).toContain(`viewDate=${usedDay}&amp;reportSite=${site}&amp;reportDate=${usedDay}`);
    expect(saved).not.toContain("QA Loader");
    expect(card(unusedDay)).toContain("0 machines marked used.");
    expect(card(unusedDay)).toContain(`viewDate=${unusedDay}`);
    expect(card(emptyDay)).toContain("No machinery usage recorded for this day.");
    expect(card(emptyDay)).toMatch(/class="daily-report-section-heading"><h2 id="daily-report-machinery"[^>]*>[\s\S]*?Machinery Usage[\s\S]*?<\/h2><button[^>]*aria-haspopup="dialog">Record usage<\/button>/);
    expect(card(emptyDay)).not.toContain("View usage sheet");
    expect(card(usedDay, otherSite)).toMatch(/QA Loader[\s\S]*>14<.*>km</);

    store.trackingViewMetricIds = ["attendance", "daily-machinery-usage"];
    store.trackingMetricIds = [];
    expect(card(usedDay)).toContain("View usage sheet");
    expect(card(emptyDay)).not.toContain("Record usage");
    store.trackingViewMetricIds = ["attendance"];
    expect(card(usedDay)).not.toContain('id="daily-report-machinery"');
  });
  it("keeps a saved zero labour headcount without fabricating other totals or chart points", () => {
    store.db.labour = [
      { ...createSeed(photo).labour[0], date: today(), count: 0 },
    ];
    const html = render();
    expect(text(html)).toContain("Labourers0");
    expect(html).toContain('aria-label="No diesel entries in this period">—');
    expect(text(html)).toContain("Employees present—");
    expect(text(html)).toContain("Labourers0");
    expect(html).not.toContain('class="chart"');
    expect(html.indexOf('href="/attendance?')).toBeLessThan(html.indexOf('href="/diesel?'));
    expect(html).not.toContain("Custom site metrics");
  });
  it("explains missing labour while keeping a saved zero attendance value", () => {
    store.db.attendance = [
      { ...createSeed(photo).attendance[0], date: today(), status: "Absent" },
    ];
    const page = text(render());
    expect(page).toContain("Employees present0");
    expect(page).toContain("Employees absent1");
    expect(page).toContain("Workforce attendanceView attendance Record labour countEmployees present0");
    expect(page).toContain("Labourers—");
    expect(page).toContain("No labour count recorded.");
    expect(page).not.toContain("Attendance not marked.");
    const html = render();
    expect(html).toContain('aria-label="Employees present: 0"');
    expect(html).toContain("attendanceStatus=Present");
    expect(html).toContain("attendanceStatus=Absent");
    expect(html).toContain('aria-label="Labour count not recorded">—');
  });
  it("shows attendance and labour separately when both are saved", () => {
    const seed = createSeed(photo);
    store.db.attendance = [{ ...seed.attendance[0], date: today(), status: "Present" }];
    store.db.labour = [{ ...seed.labour[0], date: today(), count: 0 }];
    const page = text(render());
    expect(page).toContain("Labourers0");
    expect(page).not.toContain("No labour count recorded.");
    expect(page).not.toContain("Attendance not marked.");
    expect(render()).not.toContain('aria-label="Labour count not recorded"');
  });
  it("uses the compact future state only for a date-locked employee with write access and no saved activity", () => {
    const current = businessDay();
    const future = shiftDay(current, 1);
    const onSite = () => render().split('id="today-on-site-title"')[1].split('id="site-standing"')[0];
    const selectDay = (date: string) => { location.query = `reportSite=${site}&reportDate=${date}`; };
    const notice = 'class="daily-report-date-notice">Future date';
    for (const date of [current, shiftDay(current, -1)]) {
      selectDay(date);
      expect(onSite()).not.toContain("Future date");
    }
    selectDay(future);
    expect(onSite()).toContain(notice);
    expect(onSite()).not.toContain('id="daily-report-future"');
    expect(onSite()).toContain("Record usage");
    store.role = "Employee";
    store.trackingViewMetricIds = ["attendance", "labour", "accounts"];
    store.trackingMetricIds = ["attendance"];
    const compact = onSite();
    expect(text(compact)).toContain("Future dateYou can start recording activity on the selected date.");
    expect(compact).not.toContain(notice);
    expect(text(compact)).toContain("Other registers with activity0");
    expect(compact).toContain("Today</button>");
    expect(compact).not.toContain("Workforce attendance");

    store.db.labour = [{ ...createSeed(photo).labour[0], date: future, count: 0 }];
    expect(text(onSite())).toContain("Labourers0");
    expect(onSite()).toContain(notice);
    expect(onSite()).not.toContain('id="daily-report-future"');
    expect(onSite()).not.toContain("Mark attendance");

    store.db.labour = [];
    store.db.accounts = [{ ...createSeed(photo).accounts[1], date: future }];
    expect(text(onSite())).toContain("Other registers with activity1");
    expect(onSite()).toContain(notice);
    expect(onSite()).not.toContain('id="daily-report-future"');
    store.db.accounts = [];

    store.trackingMetricIds = [];
    expect(onSite()).toContain(notice);
    expect(onSite()).not.toContain('id="daily-report-future"');
    expect(onSite()).toContain("Attendance not marked.");
    expect(onSite()).not.toContain("Mark attendance");
  });
  it("keeps depleted stock at zero and lists configured materials before their first transaction", () => {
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
    expect(html).toMatch(/<td><a[^>]*href="\/steel\?period=All\+time&amp;reportSite=project-demo"[^>]*>Steel.*?<\/td>.*?<td class="numeric-column"><strong>0<\/strong><\/td>/s);
    expect(html).toContain("Material inventory");
    expect(html).toContain("Cement");
    expect(html).toContain("Coarse Aggregate");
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
    const steelRow = render().match(/<tr><td><a[^>]*href="\/steel\?[^"]*"[^>]*>Steel[\s\S]*?<\/tr>/)?.[0];
    expect(steelRow).toContain('aria-label="No consumption entries">—');
    expect(steelRow).not.toContain('aria-label="No receipt entries">—');
  });
  it("omits additional totals even when a site tracks them", () => {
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
    for (const label of ["Other selected totals", "Measured waste", "Concrete tests", "Equipment usage", "Recorded workforce", "Steel consumed"])
      expect(html).not.toContain(label);
  });
  it("rounds only the displayed diesel totals after summing the selected period", () => {
    const [fill] = createSeed(photo).diesel;
    store.db.diesel = [
      { ...fill, id: "first", date: today(), litres: 64.00025, amount: 6400.03 },
      { ...fill, id: "second", date: today(), litres: 534, amount: 55218 },
      { ...fill, id: "earlier", date: shiftDay(today(), -1), litres: 600.0049, amount: 61838.48 },
    ];
    const daily = text(render());
    expect(daily).toContain("Diesel filled598.00 L");
    expect(daily).toContain("Diesel cost₹61,618From Diesel Log");
    standingSelection = '{"preset":"7 days"}';
    const weekly = text(render());
    expect(weekly).toContain("Diesel filled1,198.01 L");
    expect(weekly).toContain("Diesel cost₹1,23,457From Diesel Log");
    const totals = statistics(store.db, site, shiftDay(today(), -6), today());
    expect(totals.litres).toBeCloseTo(1198.00515, 6);
    expect(totals.cost).toBeCloseTo(123456.51, 2);
  });
  it("keeps Diesel Log and Daily Expenses totals separate for the selected day and permitted registers", () => {
    const db = createSeed(photo);
    store.db = db;
    const [fill] = db.diesel;
    db.diesel = [
      { ...fill, id: "saved", date: today(), amount: 6400.03 },
      { ...fill, id: "legacy", date: today(), litres: 10, costPerLitre: 90 },
      { ...fill, id: "older", date: shiftDay(today(), -1), amount: 300 },
    ];
    // Even an expense labelled "Diesel purchase" belongs to Daily Expenses.
    db.accounts = db.accounts.map(row => ({ ...row, date: today() }));
    const both = text(render());
    expect(both).toContain("Diesel cost₹7,300From Diesel Log");
    expect(statistics(db, site, today(), today()).cost).toBeCloseTo(7300.03, 2);
    expect(both).toContain("Recorded daily expenses₹7,600From the Daily Expenses register");
    expect(both).not.toContain("Recorded site expenses");
    store.role = "Employee";
    store.trackingViewMetricIds = ["accounts"];
    const expenses = text(render());
    expect(expenses).toContain("Recorded daily expenses₹7,600");
    expect(expenses).not.toContain("From Diesel Log");
    store.trackingViewMetricIds = ["diesel"];
    const diesel = text(render());
    expect(diesel).toContain("Diesel cost₹7,300From Diesel Log");
    expect(diesel).not.toContain("From the Daily Expenses register");
  });
  it("keeps current open issues independent of the selected period and keeps populated calculations", () => {
    const seed = createSeed(photo);
    store.db = seed;
    store.db.issues = [
      { ...seed.issues[0], date: shiftDay(today(), -40), status: "Open" },
    ];
    const calculated = statistics(store.db, site, today(), today());
    const html = render();
    expect(text(html)).toContain(`Diesel cost${money(calculated.cost)}`);
    expect(text(html)).toContain("Currently open issues1");
    expect(html).not.toContain('class="chart"');
    expect(html).not.toContain('class="operations-overview"');
  });
  it("ignores an empty legacy selection for Site standing while keeping it for On site", () => {
    const seed = createSeed(photo);
    const base = seed.issues[0];
    store.db.issues = [
      { ...base, id: "open", date: today(), status: "Open" },
      { ...base, id: "progress", date: today(), status: "In Progress" },
      { ...base, id: "resolved", date: today(), status: "Resolved" },
    ];
    let html = render();
    expect(text(html)).toContain("Currently open issues2");
    expect(html).toContain('href="/issues?');
    expect(html.match(/href="\/issues\?/g)).toHaveLength(1);
    expect(html).not.toContain("Critical unresolved");
    preference.selected = [];
    html = render();
    expect(html).toContain("No daily report items selected.");
    expect(html).not.toContain('href="/dashboard/totals?');
    expect(html.match(/href="\/issues\?/g)).toHaveLength(1);
    expect(html).toContain('aria-label="Workforce and diesel totals"');
    expect(html).toContain("Material inventory");
    expect(html).not.toContain("Other selected totals");
    expect(html).not.toContain("Diesel trend");
  });
  it("keeps Workforce attendance, Machinery Usage, and Work Diary on the Dashboard daily card", () => {
    store.db = createDemoSeed(photo);
    const html = render();
    const headings = ["daily-report-workforce", "daily-report-machinery", "daily-report-diary"];
    const positions = headings.map(id => html.indexOf(`id="${id}"`));
    expect(positions.every(position => position >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(html).not.toContain('id="daily-report-work"');
    expect(text(html)).toContain("Other registers with activity");
    expect(html).not.toContain('href="/dashboard/totals?');
    expect(html).not.toContain("Reporting period ·");
  });
  it("places permitted Work Sheet item quantities first and labels workforce range totals as person-days", () => {
    store.db = createDemoSeed(photo);
    standingSelection = '{"preset":"7 days"}';
    const html = render();
    expect(html.indexOf('id="dashboard-work-executed-title"')).toBeLessThan(html.indexOf('aria-label="Workforce and diesel totals"'));
    expect(html).toContain('href="/work-log?item=demo-earth-work');
    expect(text(html)).toMatch(/Earth Work39\.5\s?m³/);
    expect(text(html)).toMatch(/Employees present\d+ person-days/);
    expect(text(html)).toContain("Labourers");
    store.trackingViewMetricIds = ["attendance", "labour"];
    expect(render()).not.toContain('href="/work-log?item=demo-earth-work');
    store.trackingViewMetricIds = null;
  });
  it("does not call a previously used site new just because the selected date is empty", () => {
    store.db.diesel = [
      { ...createSeed(photo).diesel[0], date: shiftDay(today(), -2) },
    ];
    const html = render();
    expect(html).toContain('aria-label="No diesel entries in this period">—');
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
    expect(text(render())).not.toContain("No work items yet.");
    store.db.labour = [{ ...createSeed(photo).labour[0], id: "today-record", projectId: site, date: today(), count: 7 }];
    const standing = () => render().split('id="site-standing"')[1];
    expect(standing()).not.toContain('href="/labour?');
    boundary.loading = false; boundary.error = "Verified site date unavailable";
    expect(render()).toContain('role="alert"');
    expect(text(render())).toContain("Retry date options");
    expect(standing()).not.toContain('href="/labour?');
    boundary.ready = true; boundary.error = null;
    expect(standing()).toContain('href="/labour?');
  });
  it("waits for scoped cloud reads before claiming the site is empty", () => {
    store.mode = "supabase";
    store.cloudDomains.costs.loading = true;
    expect(text(render())).toContain("Loading diesel…");
    expect(render()).not.toContain('aria-label="No diesel entries in this period">—');
    store.cloudDomains.costs.loading = false;
    store.cloudDomains.costs.projectId = "previous-site";
    expect(render()).not.toContain('aria-label="No diesel entries in this period">—');
    store.cloudDomains.costs.projectId = site;
    expect(render()).toContain('aria-label="No diesel entries in this period">—');
  });
  it("reports failed reads with a retry rather than claiming no records", () => {
    store.mode = "supabase";
    store.cloudDomains.materials.error = "Unavailable";
    const html = render();
    expect(html).toContain('role="alert"');
    expect(html).toContain("Retry Materials");
    expect(text(html)).not.toContain("No material receipts or consumption entries yet.");
    store.cloudDomains.materials.error = null;
    store.cloudDomains.customTracking.error = "Unavailable";
    expect(render()).toContain("Retry Work items");
    expect(text(render())).not.toContain("No work items yet.");
  });
});
