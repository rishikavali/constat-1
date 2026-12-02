import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSeed } from "@/lib/seed";
import { kolkataDay } from "@/lib/dashboard-date-range";
import { attendanceDayOverview, attendancePeriodOverview } from "@/lib/attendance-overview";
import { workforceAttendanceRows } from "@/lib/workforce-overview";
import { displayDate, shiftDay } from "@/lib/format";
import { defaultMetricConfiguration } from "@/lib/default-tracking";
import {
  customMetricSummaries,
  type CustomTrackingDefinition,
} from "@/lib/custom-tracking";
import {
  groupMetricStatistics,
  activeGroupMetrics,
} from "@/lib/tracking-group-statistics";
import { hasActivitySummary, visibleTrackingGroups } from "@/lib/tracking-group-navigation";
import { siteTrackingWorkspace } from "@/lib/tracking-workspace";
import { statistics } from "@/lib/statistics";
import { operationsStatistics } from "@/lib/operations-statistics";
import { configuredMaterialInventory } from "@/lib/versioned-tracking";
import type { CloudDomain } from "@/lib/supabase/operations";

const site = "project-demo",
  now = kolkataDay(),
  stamp = `${now}T06:00:00Z`;
const state = vi.hoisted(() => ({
  db: null as unknown as ReturnType<typeof createSeed>,
  role: "Super Admin",
  readOnly: false,
  trackingMetricIds: null as string[] | null,
  trackingViewMetricIds: null as string[] | null,
  mode: "demo",
  repo: { attendanceRoster: (projectId: string) => state.db.employees.filter(row => row.projectId === projectId) },
  user: { id: "admin" },
  selection: { companyId: "company-demo", projectId: "project-demo" },
  cloudDomains: {} as Record<
    CloudDomain,
    {
      organizationId: string;
      projectId: string;
      loading: boolean;
      error: string;
    }
  >,
  refreshCloudDomain: vi.fn(),
}));
vi.mock("@/components/store", () => ({ useStore: () => state }));
const boundary = vi.hoisted(() => ({
  ready: true, minimumDate: null as string | null, loading: false,
  showLoading: false, error: null as string | null, retry: vi.fn(),
}));
vi.mock("@/components/site-date-boundary", () => ({
  useSiteDateBoundary: () => boundary,
  useKolkataToday: () => kolkataDay(),
}));
import { TrackingGroupPage } from "@/components/tracking-group-page";
import { ReportingPeriodProvider } from "@/components/reporting-period";
import type { ReportingPeriod } from "@/lib/reporting-period";
const groups = () =>
  visibleTrackingGroups(
    state.db,
    site,
    state.trackingMetricIds,
    state.role === "Super Admin",
  );
const metric = (id: string) =>
  groups()
    .flatMap((g) => g.items)
    .find((i) => i.id === id)!;
const summary = (id: string, from = now, to = now, target = site) =>
  groupMetricStatistics(state.db, target, metric(id), from, to);
const render = (groupId: string) =>
  renderToStaticMarkup(
    createElement(ReportingPeriodProvider, {
      actorId: state.user.id,
      companyId: state.selection.companyId,
      projectId: site,
      mode: state.mode,
    }, createElement(TrackingGroupPage, { projectId: site, groupId })),
  );
const renderWithPeriod = (groupId: string, period: ReportingPeriod) => {
  vi.stubGlobal("window", { localStorage: { getItem: () => JSON.stringify(period) } });
  try { return render(groupId); }
  finally { vi.unstubAllGlobals(); }
};
const card = (html: string, href: string) =>
  [...html.matchAll(/<section class="group-summary-card[^"]*"[^>]*>(.*?)<\/section>/gs)]
    .find(([, content]) => content.includes(`href="${href}?period=`))?.[1] ?? "";
const visibleText = (html: string) => html.replace(/<[^>]+>/g, "");
const custom = (id: string, unit = "m³"): CustomTrackingDefinition => ({
  id,
  projectId: site,
  name: "Earthwork",
  description: "",
  status: "Active",
  dataType: "number",
  unit,
  showOnDashboard: true,
  createdAt: stamp,
  updatedAt: stamp,
  parameters: [
    {
      id: "quantity",
      name: "Quantity",
      dataType: "number",
      unit,
      required: true,
      showOnDashboard: true,
    },
    {
      id: "hours",
      name: "Hours",
      dataType: "number",
      unit: "hours",
      required: false,
      showOnDashboard: true,
    },
  ],
});
function addCustom() {
  const definition = custom("earthwork");
  state.db.customTrackingDefinitions.push(definition);
  state.db.trackingWorkspaces = [
    {
      ...siteTrackingWorkspace(state.db, site),
      groups: [{ id: "new-group", name: "Groundworks", description: "" }],
      customItems: [
        { definitionId: definition.id, group: "new-group", hidden: false },
      ],
    },
  ];
  return definition;
}
beforeEach(() => {
  boundary.ready = true;
  boundary.minimumDate = null;
  boundary.loading = false;
  boundary.error = null;
  state.db = createSeed("data:image/png;base64,test");
  state.role = "Super Admin";
  state.trackingMetricIds = null;
  state.trackingViewMetricIds = null;
  state.readOnly = false;
  state.mode = "demo";
  state.cloudDomains = Object.fromEntries(
    [
      "machinery",
      "workforce",
      "materials",
      "costs",
      "issues",
      "customTracking",
    ].map((d) => [
      d,
      {
        organizationId: "company-demo",
        projectId: site,
        loading: false,
        error: "",
      },
    ]),
  ) as typeof state.cloudDomains;
});

describe("tracking group summaries", () => {
  it("uses the compact overview and one date toolbar for all remaining default groups", () => {
    for (const id of ["Machinery", "Attendance", "Accounts", "Site Operations"]) {
      const html = render(id);
      expect(html).toContain('class="group-summary-page"');
      expect(html).toContain('class="workspace-page-label">Summary');
      expect(html).not.toContain("Selected period");
      expect(html).not.toContain("group-overview-note");
      expect(html).not.toContain(" · Latest ");
      for (const item of groups().find((group) => group.id === id)!.items.filter(item => hasActivitySummary(state.db, site, item.id))) {
        const href = item.id === "stores" ? "/stores?tab=usage&amp;period=Today"
          : `${item.href}?period=Today`;
        expect(html).toContain(`href="${href}&amp;reportSite=${site}"`);
      }
    }
    expect(render("Accounts").match(/class="group-summary-card group-stat-card"/g)).toHaveLength(1);
    expect(render("Materials")).toContain('class="group-overview materials-overview"');
  });

  it("keeps added-machinery, saved-workforce, expense and issue meanings in compact cards", () => {
    state.db.machines.push({ ...state.db.machines[0], id: "new-machine", createdAt: stamp, updatedAt: stamp });
    state.db.diesel.push({ ...state.db.diesel[0], id: "new-diesel", date: now });
    state.db.attendance.push({ ...state.db.attendance[0], id: "new-attendance", date: now });
    state.db.labour = [{ ...state.db.labour[0], id: "zero-labour", date: now, count: 0 }];
    state.db.accounts.push({ ...state.db.accounts[0], id: "new-expense", date: now, type: "Expense" });
    state.db.issues.push({ ...state.db.issues[0], id: "new-issue", date: now, status: "Open" });

    const machinery = render("Machinery");
    expect(machinery).not.toContain('href="/machinery"');
    expect(machinery).toContain("Total litres");
    expect(machinery).toContain("Total cost");
    expect(machinery).toContain('class="summary-figures machinery-overview-diesel-totals"');
    expect(machinery).toMatch(/₹[\d,]+/);
    expect(machinery).toContain("Machinery Usage");
    expect(machinery).toContain("Total usage");
    expect(machinery).not.toContain("Avg. mileage");
    expect(machinery.indexOf("Machinery Usage")).toBeLessThan(machinery.indexOf("Diesel Log"));
    expect(machinery).toContain('href="/daily-machinery-usage?period=Today&amp;reportSite=project-demo"');
    expect(machinery).toContain('href="/diesel?machineId=machine-1&amp;period=Today&amp;reportSite=project-demo"');
    expect(machinery).not.toContain("View usage records");
    expect(machinery).toContain("No usage recorded in this period.");

    const workforce = render("Attendance");
    expect(workforce).toContain("Employee attendance");
    expect(workforce).toContain("Technical");
    expect(workforce).toContain('href="/labour?period=Today&amp;reportSite=project-demo"');
    expect(workforce).not.toContain("View labour records");
    expect(workforce).toContain('href="/employees?reportSite=project-demo">Current active employees');
    expect(workforce).toContain('href="/employees?category=technical&amp;status=active"');
    expect(workforce).toContain("Current roster · independent of selected period");
    expect(workforce).toContain("Present (days)");
    expect(workforce).toContain("Absent (days)");
    expect(workforce).toContain("person-days");

    expect(card(render("Accounts"), "/accounts")).toMatch(/₹[\d,]+/);
    expect(card(render("Accounts"), "/accounts")).toContain('data-columns="1"');
    const operations = render("Site Operations");
    expect(operations).toContain("<dt>Recorded issues</dt><dd><span class=\"summary-measure\"><strong>2</strong>");
    expect(operations).toContain("<dt>Unresolved issues</dt><dd><span class=\"summary-measure\"><strong>2</strong>");
    expect(operations).toContain("Time open");
    expect(operations).toContain("Hydraulic pressure dropped");
    expect(operations).not.toContain(">Severity<");
  });

  it("shows single-day completion only with a known, permitted roster", () => {
    state.db.attendance = state.db.employees.slice(0, 5).map((employee, index) => ({
      ...state.db.attendance[index], employeeId: employee.id, date: now,
      status: "Present" as const,
    }));
    const rowsToday = workforceAttendanceRows(state.db, site, now, now, state.db.employees);
    expect(rowsToday.technical.filter(row => row.present === 1)).toHaveLength(5);
    expect(rowsToday.technical.filter(row => row.present === 0 && row.absent === 0)).toHaveLength(1);

    state.db.attendance[0].status = "Absent";
    state.db.attendance.push({ ...state.db.attendance[0], id: "duplicate", updatedAt: stamp });
    expect(attendanceDayOverview(state.db, site, now, true, now)).toMatchObject({
      marked: 5, present: 4, absent: 1, eligible: 6, notMarked: 1,
    });
    expect(workforceAttendanceRows(state.db, site, now, now, state.db.employees).technical.reduce((sum, row) => sum + row.present, 0)).toBe(4);
    state.db.attendance = [];
    expect(workforceAttendanceRows(state.db, site, now, now, state.db.employees).technical.every(row => row.present === 0 && row.absent === 0)).toBe(true);
    state.db.employees = [];
    expect(render("Attendance")).toContain("No attendance recorded in this period.");
  });

  it("counts an unmarked configured employee alongside marked standard employees", () => {
    state.db.employees = state.db.employees.slice(0, 5);
    state.db.attendance = state.db.employees.map((employee, index) => ({
      ...state.db.attendance[index], employeeId: employee.id, date: now,
      status: "Present" as const,
    }));
    state.db.defaultTrackingEntries.push({
      id: "configured-employee", projectId: site, metricId: "non-technical-employees",
      definition: defaultMetricConfiguration(state.db, site, "non-technical-employees"),
      date: now, createdAt: stamp, updatedAt: stamp,
      values: { name: "Site helper", designation: "Helper", status: "Active" },
    });

    const workforce = render("Attendance");
    expect(workforce).not.toContain("Site helper");
    expect(workforce).toContain("Category");
    expect(workforceAttendanceRows(state.db, site, now, now,
      [...state.db.employees, { ...state.db.employees[0], id: "configured-employee", name: "Site helper", employeeType: "Non-Technical", status: "Active" }]
    ).nonTechnical[0]).toMatchObject({ present: 0, absent: 0 });

    state.db.defaultTrackingEntries[0].definition.parameters = state.db.defaultTrackingEntries[0].definition.parameters
      .filter((field) => field.id !== "status");
    const incompleteRoster = render("Attendance");
    expect(incompleteRoster).not.toContain("Site helper");
    expect(incompleteRoster).not.toContain("of 6 marked");
  });

  it("does not infer an older or hidden employee roster from current status", () => {
    const older = shiftDay(now, -1);
    state.db.attendance = [{ ...state.db.attendance[0], date: older, status: "Absent" }];
    expect(attendanceDayOverview(state.db, site, older, true, now)).toMatchObject({
      present: 0, absent: 1, eligible: null, notMarked: null,
    });
    expect(attendanceDayOverview(state.db, site, older, false, now).eligible).toBeNull();
    expect(attendanceDayOverview(state.db, site, now, false, now).eligible).toBeNull();
    state.db.attendance = [{ ...state.db.attendance[0], date: now, employeeId: "removed-employee" }];
    expect(attendanceDayOverview(state.db, site, now, true, now)).toMatchObject({
      present: 0, absent: 1, eligible: null,
    });
    state.db.attendance = [{ ...state.db.attendance[0], date: now, employeeId: state.db.employees[0].id }];
    state.role = "Employee";
    state.trackingMetricIds = ["attendance"];
    state.trackingViewMetricIds = ["attendance"];
    const limitedOverview = render("Attendance");
    expect(limitedOverview).toContain("Absent (days)");
    expect(limitedOverview).not.toContain("of 6 marked");
  });

  it("counts viewable configured attendance without exposing a hidden employee roster", () => {
    const older = shiftDay(now, -1);
    state.db.employees = [];
    state.db.attendance = [];
    state.db.defaultTrackingEntries.push({
      id: "configured-attendance-today", projectId: site, metricId: "attendance",
      definition: defaultMetricConfiguration(state.db, site, "attendance"),
      date: now, createdAt: stamp, updatedAt: stamp,
      values: { date: now, employeeId: "employee-hidden", status: "Present" },
    }, {
      id: "configured-attendance-older", projectId: site, metricId: "attendance",
      definition: defaultMetricConfiguration(state.db, site, "attendance"),
      date: older, createdAt: stamp, updatedAt: stamp,
      values: { date: older, employeeId: "employee-hidden", status: "Absent" },
    });
    state.role = "Employee";
    state.trackingMetricIds = [];
    state.trackingViewMetricIds = ["attendance"];
    expect(workforceAttendanceRows(state.db, site, now, now, []).unknown).toMatchObject([{ present: 1, absent: 0 }]);
    expect(render("Attendance")).toContain("Employee details unavailable");
    expect(render("Attendance")).toContain("Unavailable");
    expect(attendanceDayOverview(state.db, site, older, false, now)).toMatchObject({
      present: 0, absent: 1, eligible: null,
    });
  });

  it("uses the same viewable, latest saved marks for two-day and all-time person-days", () => {
    const monday = "2026-11-02";
    const tuesday = "2026-11-03";
    const definition = defaultMetricConfiguration(state.db, site, "attendance");
    state.db.employees = [];
    state.db.attendance = [];
    state.db.defaultTrackingEntries = [
      {
        id: "monday-old", projectId: site, metricId: "attendance", definition,
        date: monday, createdAt: `${monday}T06:00:00Z`, updatedAt: `${monday}T06:00:00Z`,
        values: { date: monday, employeeId: "hidden-employee", status: "Absent" },
      },
      {
        id: "monday-updated", projectId: site, metricId: "attendance", definition,
        date: monday, createdAt: `${monday}T06:00:00Z`, updatedAt: `${monday}T07:00:00Z`,
        values: { date: monday, employeeId: "hidden-employee", status: "Present" },
      },
      {
        id: "tuesday", projectId: site, metricId: "attendance", definition,
        date: tuesday, createdAt: `${tuesday}T06:00:00Z`, updatedAt: `${tuesday}T06:00:00Z`,
        values: { date: tuesday, employeeId: "hidden-employee", status: "Absent" },
      },
    ];
    state.role = "Employee";
    state.trackingMetricIds = [];
    state.trackingViewMetricIds = ["attendance"];

    expect(attendanceDayOverview(state.db, site, monday, false, now)).toMatchObject({ present: 1, absent: 0, eligible: null });
    expect(attendanceDayOverview(state.db, site, tuesday, false, now)).toMatchObject({ present: 0, absent: 1, eligible: null });
    for (const [period, from, to] of [
      [{ preset: "Custom", from: monday, to: tuesday }, monday, tuesday],
      [{ preset: "All time" }, "", ""],
    ] as const) {
      expect(attendancePeriodOverview(state.db, site, from, to)).toMatchObject({ present: 1, absent: 1, marked: 2 });
      const rows = workforceAttendanceRows(state.db, site, from, to, []);
      expect(rows.unknown).toMatchObject([{ present: 1, absent: 1 }]);
      const overview = renderWithPeriod("Attendance", period);
      expect(overview).toContain("Present (days)");
      expect(overview).toContain("Absent (days)");
      expect(overview).not.toContain("of 6 marked");
    }
  });

  it("shows one custom card without inventing numerical values and keeps the empty-group path", () => {
    const definition: CustomTrackingDefinition = {
      ...custom("note"),
      name: "Very long inspection note with site-specific wording and no numerical summary",
      dataType: "text",
      unit: "",
      showOnDashboard: false,
      parameters: [{ id: "note", name: "Note", dataType: "text", unit: "", required: true, showOnDashboard: false }],
    };
    state.db.customTrackingDefinitions.push(definition);
    state.db.trackingWorkspaces = [{
      ...siteTrackingWorkspace(state.db, site),
      groups: [
        { id: "quality", name: "Quality checks", description: "" },
        { id: "empty", name: "Empty checks", description: "" },
      ],
      customItems: [{ definitionId: definition.id, group: "quality", hidden: false }],
    }];
    state.db.customTrackingEntries.push({
      id: "note-entry",
      projectId: site,
      definitionId: definition.id,
      date: now,
      value: "Checked",
      values: { note: "Checked" },
      definition,
      createdAt: stamp,
      updatedAt: stamp,
    });
    const html = render("quality");
    expect(html).toContain("Quality checks");
    expect(html.match(/class="group-summary-card group-stat-card"/g)).toHaveLength(1);
    expect(visibleText(card(html, "/custom-tracking/note"))).toContain("Records1");
    expect(card(html, "/custom-tracking/note")).toContain("View records");
    expect(html).not.toContain("Received");
    expect(render("empty")).toContain("No active metrics in this group");
  });

  it("reuses native diesel, attendance, labour, expense and stock calculations for the selected period", () => {
    const db = state.db,
      s = statistics(db, site, now, now),
      o = operationsStatistics(db, site, now, now);
    expect(summary("diesel").values).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: "litres", value: s.litres }),
        expect.objectContaining({ key: "cost", value: s.cost }),
      ]),
    );
    expect(summary("attendance").values).toContainEqual(
      expect.objectContaining({ key: "present", value: s.present }),
    );
    expect(summary("labour").values).toContainEqual(
      expect.objectContaining({ key: "count", value: s.labourers }),
    );
    expect(summary("accounts").values).toContainEqual(
      expect.objectContaining({ key: "amount", value: o.expenses }),
    );
    for (const row of configuredMaterialInventory(
      { ...db, transactions: db.transactions.filter((r) => r.date === now) },
      site,
    )) {
      const id = {
        Steel: "steel",
        Cement: "cement",
        "Fine Aggregate": "fine-aggregate",
        "Coarse Aggregate": "coarse-aggregate",
      }[row.material];
      expect(summary(id).values).toContainEqual(
        expect.objectContaining({
          key: `net:${row.unit}`,
          value: row.count ? row.available : null,
        }),
      );
    }
    expect(summary("machinery").count).toBe(db.machines.length);
    expect(summary("employees").note).toContain("date each record was added");
    expect(
      summary("diesel", shiftDay(now, -20), shiftDay(now, -20)).count,
    ).toBe(0);
    expect(summary("diesel", now, now, "other-site").count).toBe(0);
  });
  it("distinguishes a recorded zero, no values and no records", () => {
    state.db.labour = [{ ...state.db.labour[0], date: now, count: 0 }];
    expect(summary("labour")).toMatchObject({
      count: 1,
      latest: now,
      values: [
        { key: "count", label: "Labour count", unit: "people", value: 0 },
      ],
    });
    const d = addCustom();
    state.db.customTrackingEntries.push({
      id: "zero",
      projectId: site,
      definitionId: d.id,
      date: now,
      value: "",
      values: { quantity: "0" },
      definition: d,
      createdAt: stamp,
      updatedAt: stamp,
    });
    expect(summary("custom:earthwork").values).toEqual([
      expect.objectContaining({ unit: "m³", value: 0 }),
      expect.objectContaining({ unit: "hours", value: null }),
    ]);
    expect(render("new-group")).toContain("No values");
    expect(render("new-group")).not.toContain("No records in this period");
    expect(
      summary("custom:earthwork", shiftDay(now, -1), shiftDay(now, -1)).count,
    ).toBe(0);
  });
  it("keeps old/new configuration units and different fields separate, respecting enabled totals", () => {
    const old = addCustom(),
      current = {
        ...old,
        parameters: old.parameters!.map((p) => ({
          ...p,
          unit: p.id === "quantity" ? "kg" : p.unit,
        })),
      };
    state.db.customTrackingDefinitions = [current];
    for (const [id, definition, quantity, hours] of [
      ["old", old, "20", "2"],
      ["new", current, "30", "3"],
    ] as const)
      state.db.customTrackingEntries.push({
        id,
        projectId: site,
        definitionId: old.id,
        date: now,
        value: "",
        values: { quantity, hours },
        definition,
        createdAt: stamp,
        updatedAt: stamp,
      });
    const result = summary("custom:earthwork");
    expect(result.values.map((r) => [r.unit, r.value])).toEqual([
      ["kg", 30],
      ["m³", 20],
      ["hours", 5],
    ]);
    expect(result.values.map((r) => [r.unit, r.value])).toEqual(
      expect.arrayContaining(customMetricSummaries(state.db, site, now, now).map((r) => [r.unit, r.total])),
    );
    const html = render("new-group");
    expect(html.match(/<dt>Quantity<\/dt>/g)).toHaveLength(1);
    expect(visibleText(html)).toContain("30 kg");
    expect(visibleText(html)).toContain("20 m³");
    current.parameters.forEach((p) => (p.showOnDashboard = false));
    expect(summary("custom:earthwork")).toMatchObject({
      count: 2,
      latest: now,
      values: [],
    });
    expect(visibleText(card(render("new-group"), "/custom-tracking/earthwork"))).toContain("Records2");
  });
  it("keeps preloaded material versions separated by unit and does not reinterpret historical quantities", () => {
    state.db.transactions = [];
    const old = defaultMetricConfiguration(state.db, site, "cement"),
      current = {
        ...old,
        version: 2,
        parameters: old.parameters.map((p) =>
          p.id === "quantity" ? { ...p, unit: "kg", showOnDashboard: true } : p,
        ),
      };
    state.db.trackingWorkspaces = [
      {
        ...siteTrackingWorkspace(state.db, site),
        defaultMetricOverrides: [current],
      },
    ];
    for (const [id, definition, quantity] of [
      ["old", old, "20"],
      ["new", current, "30"],
    ] as const)
      state.db.defaultTrackingEntries.push({
        id,
        projectId: site,
        metricId: "cement",
        date: now,
        definition,
        values: { date: now, type: "Received", quantity },
        createdAt: stamp,
        updatedAt: stamp,
      });
    expect(summary("cement").values).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: "net:bags", value: 20 }),
        expect.objectContaining({ key: "net:kg", value: 30 }),
      ]),
    );
    expect(summary("cement").count).toBe(2);
    expect(summary("cement", now, now, "other-site").count).toBe(0);
    const figures = visibleText(card(render("Materials"), "/cement"));
    expect(figures).toContain("20 bags");
    expect(figures).toContain("30 kg");
    expect(figures).toContain("+20 bags");
    expect(figures).toContain("+30 kg");
  });
  it("shows Materials-only empty, saved-zero, renamed and custom cards without inventing movement", () => {
    state.db.transactions = [];
    state.db.defaultTrackingEntries = [];
    const definition = { ...custom("moisture"), name: "Moisture reading" };
    state.db.customTrackingDefinitions.push(definition);
    state.db.customTrackingEntries.push({
      id: "moisture-zero",
      projectId: site,
      definitionId: definition.id,
      date: now,
      value: "",
      values: { quantity: "0", hours: "3" },
      definition,
      createdAt: stamp,
      updatedAt: stamp,
    });
    const cement = defaultMetricConfiguration(state.db, site, "cement");
    state.db.defaultTrackingEntries.push({
      id: "cement-zero",
      projectId: site,
      metricId: "cement",
      date: now,
      definition: cement,
      values: { date: now, type: "Received", quantity: "0" },
      createdAt: stamp,
      updatedAt: stamp,
    });
    state.db.trackingWorkspaces = [{
      ...siteTrackingWorkspace(state.db, site),
      defaultMetricOverrides: [{ ...cement, name: "Binder" }],
      customItems: [{ definitionId: definition.id, group: "Materials", hidden: false }],
    }];
    const html = render("Materials");
    const cementCard = card(html, "/cement");
    const steelCard = card(html, "/steel");
    const customCard = card(html, "/custom-tracking/moisture");
    expect(cementCard).toContain('href="/cement?period=Today&amp;reportSite=project-demo">Binder');
    expect(visibleText(cementCard)).toContain("0 bags");
    expect(cementCard).toContain('data-columns="3"');
    expect(cementCard).not.toContain("Received (bags)");
    expect(cementCard).not.toContain("No records for this period.");
    expect(steelCard).toContain("No records for this period.");
    expect(steelCard).not.toContain("<dt>Received</dt>");
    expect(visibleText(steelCard)).toContain("Unavailable · tonnes");
    expect(visibleText(cementCard)).toContain(`Stock as of ${displayDate(now)}0 bags`);
    expect(customCard).toContain('href="/custom-tracking/moisture?period=Today&amp;reportSite=project-demo">Moisture reading');
    expect(customCard).toContain("Quantity (m³)");
    expect(customCard).toContain("<dt>Hours</dt>");
    expect(customCard).toContain('data-columns="2"');
    expect(customCard).not.toContain("Net movement");
    expect(html.match(/aria-label="Date range:/g)).toHaveLength(1);
  });
  it("refreshes names, placement, visibility, Active state and grants without changing records", () => {
    const d = addCustom();
    const workspace = state.db.trackingWorkspaces[0];
    workspace.defaultMetricOverrides = [
      {
        ...defaultMetricConfiguration(state.db, site, "cement"),
        name: "Binder stock",
        group: "new-group",
      },
    ];
    d.name = "Excavation";
    expect(render("new-group")).toContain("Binder stock");
    expect(render("Materials")).not.toContain("Binder stock");
    expect(render("new-group")).toContain("Excavation");
    state.role = "Employee";
    state.trackingMetricIds = ["custom:earthwork"];
    expect(render("new-group")).not.toContain("Binder stock");
    workspace.customItems[0].hidden = true;
    expect(render("new-group")).toContain("Tracking group unavailable");
    workspace.customItems[0].hidden = false;
    d.status = "Inactive";
    expect(
      activeGroupMetrics(
        state.db,
        groups().flatMap((g) => g.items),
      ),
    ).toHaveLength(0);
    d.status = "Active";
    workspace.hiddenGroups = ["new-group"];
    expect(render("new-group")).toContain("Tracking group unavailable");
  });
  it("refreshes after entries change and keeps another site's records out", () => {
    const d = addCustom();
    const before = summary("custom:earthwork").count;
    const entry = {
      id: "new",
      projectId: site,
      definitionId: d.id,
      date: now,
      value: "",
      values: { quantity: "7" },
      definition: d,
      createdAt: stamp,
      updatedAt: stamp,
    };
    state.db.customTrackingEntries.push(entry, {
      ...entry,
      id: "other",
      projectId: "other-site",
      values: { quantity: "999" },
    });
    expect(summary("custom:earthwork")).toMatchObject({
      count: before + 1,
      values: expect.arrayContaining([expect.objectContaining({ value: 7 })]),
    });
    expect(render("new-group")).not.toContain("999");
  });
  it("keeps Today available while paid limits load and displays loading/errors instead of false empty statistics", () => {
    state.mode = "supabase";
    boundary.ready = false;
    boundary.loading = true;
    let html = render("Materials");
    expect(html).toContain("Loading reporting dates");
    expect(html).toContain("Review material movement for your site.");
    expect(html).not.toContain("No records for this period.");
    expect(html).toContain("disabled");
    boundary.ready = true;
    boundary.loading = false;
    state.cloudDomains.materials.loading = true;
    html = render("Materials");
    expect(html).toContain("Loading materials");
    expect(html).not.toContain("No records in this period");
    state.cloudDomains.materials.loading = false;
    state.cloudDomains.materials.error = "Fixture load failure";
    html = render("Materials");
    expect(html).toContain("Materials could not be loaded");
    expect(html).toContain("Try again");
    expect(html).not.toContain("No records in this period");
    state.cloudDomains.materials.error = "";
    state.readOnly = true;
    html = render("Materials");
    expect(html).toContain('href="/cement?period=Today&amp;reportSite=project-demo"');
    expect(html).not.toContain("Selected period");
  });
});
