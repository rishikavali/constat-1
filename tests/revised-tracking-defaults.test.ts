import { createElement } from "react";
import { renderToStaticMarkup, renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSeed } from "../src/lib/seed";
import { employeeTypeOf, type Database } from "../src/lib/models";
import { Repository } from "../src/lib/repository";
import { today, shiftDay } from "../src/lib/format";
import {
  siteTrackingWorkspace,
  workspaceTrackingGroups,
  workspaceTrackingItems,
  upgradeTrackingWorkspace,
  loadTrackingDefaults,
} from "../src/lib/tracking-workspace";
import {
  trackingLayout,
  trackingDeletionPlan,
} from "../src/lib/tracking-removal";
const state = vi.hoisted(() => ({
  db: null as unknown as Database,
  role: "Super Admin",
  repo: {},
  saveOperationalRecord: vi.fn(),
  deleteOperationalRecord: vi.fn(),
  reportingFrom: "",
  reportingTo: "",
  reportingPreset: "Today",
  trackingMetricIds: null as string[] | null,
  trackingViewMetricIds: null as string[] | null,
  workspace: { authUser: null },
  selection: { companyId: "company-demo", projectId: "project-demo" },
}));
vi.mock("../src/components/store", () => ({ useStore: () => state }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: () => {} }),
  usePathname: () => "/register", useSearchParams: () => new URLSearchParams(),
}));
vi.mock("../src/components/reporting-period", () => ({
  useReportingPeriod: () => ({ from: state.reportingFrom, to: state.reportingTo, period: { preset: state.reportingPreset }, outsideBoundary: false }),
  ReportingDateRange: () => null,
  useLinkedReportingPeriod: () => {},
  openReportingPeriodSelector: () => {},
}));
import { RecordsPage } from "../src/components/records";
import { EmployeesPage } from "../src/components/employees";
import { AttendancePage } from "../src/components/attendance";
import { DailyExpensesPage } from "../src/components/daily-expenses";
const site = "project-demo",
  photo = "data:image/png;base64,test";
const text = (html: string) => html.replace(/<[^>]+>/g, "");
beforeEach(() => {
  state.db = createSeed(photo);
  state.role = "Super Admin";
  state.trackingMetricIds = null;
  state.trackingViewMetricIds = null;
  state.reportingFrom = today();
  state.reportingTo = today();
  state.reportingPreset = "Today";
});
function repo() {
  const r = new Repository({ read: () => null, write: () => {} });
  r.setAccessProvider(() => ({ role: "Super Admin", projectIds: [] }));
  r.replace(state.db);
  return r;
}
describe("revised tracking defaults", () => {
  it("shows Work Sheet and Work Diary inside the stable Daily Work group", () => {
    const groups = workspaceTrackingGroups(
      siteTrackingWorkspace(state.db, site),
    );
    expect(groups.map((g) => g.name)).toEqual([
      "Machinery",
      "Workforce",
      "Materials",
      "Accounts",
      "Work Log",
      "Site Operations",
    ]);
    const items = workspaceTrackingItems(state.db, site);
    expect(
      groups.map((g) =>
        items.filter((i) => i.group === g.id).map((i) => i.label),
      ),
    ).toEqual([
      ["Diesel Log", "Machinery", "Machinery Usage"],
      [
        "Technical Employees",
        "Non-Technical Employees",
        "Daily Attendance",
        "Labour Count / Day",
      ],
      ["Steel", "Cement", "Fine Aggregate", "Coarse Aggregate"],
      ["Daily Expenses"],
      ["Work Sheet", "Work Diary"],
      ["Stores", "Site issues"],
    ]);
    expect(items).toHaveLength(16);
  });
  it("upgrades old visibility choices once without moving custom groups or changing recorded data", () => {
    const old = {
      ...siteTrackingWorkspace(state.db, site),
      defaultsVersion: undefined,
      hiddenItems: ["employees", "materials"] as const,
      hiddenGroups: ["Attendance", "Site Operations"],
      groups: [
        { id: "legacy-custom", name: "Accounts", description: "Keep me" },
      ],
      customItems: [
        { definitionId: "custom", group: "Attendance", hidden: true },
      ],
    };
    const input = { ...old, hiddenItems: [...old.hiddenItems] },
      before = JSON.stringify(input),
      upgraded = upgradeTrackingWorkspace(input);
    expect(JSON.stringify(input)).toBe(before);
    expect(upgraded.hiddenGroups).toEqual([
      "Attendance",
      "Site Operations",
      "Accounts",
      "Daily Work",
    ]);
    expect(upgraded.hiddenItems).toEqual(
      expect.arrayContaining([
        "non-technical-employees",
        "cement",
        "fine-aggregate",
        "coarse-aggregate",
      ]),
    );
    expect(upgraded.customItems).toEqual(old.customItems);
    expect(upgraded.groups).toEqual(old.groups);
    expect(upgradeTrackingWorkspace(upgraded)).toBe(upgraded);
    const restored = loadTrackingDefaults(upgraded);
    expect(restored.hiddenGroups).toEqual([]);
    expect(restored.customItems[0].hidden).toBe(true);
  });
  it("shows the employee categories in separate tables on one page and attendance in daily records", () => {
    state.db.employees[0].name = "Technical fixture";
    state.db.employees[1] = {
      ...state.db.employees[1],
      name: "Nontechnical fixture",
      employeeType: "Non-Technical",
    };
    const html = renderToStaticMarkup(createElement(EmployeesPage, { projectId: site, companyId: "company-demo" }));
    const tables = html.match(/<table[\s\S]*?<\/table>/g) ?? [];
    expect(tables).toHaveLength(2);
    expect(tables[0]).toContain("Technical fixture");
    expect(tables[0]).not.toContain("Nontechnical fixture");
    expect(tables[1]).toContain("Nontechnical fixture");
    expect(tables[1]).not.toContain("Technical fixture");
    const attendance = text(
      renderToStaticMarkup(createElement(AttendancePage, { projectId: site })),
    );
    expect(attendance).toContain("Daily Attendance");
    expect(attendance).toContain("Sl. No.DateTotal presentTotal absent");
    expect(attendance).not.toContain("Technical employeesNon-technical employees");
    expect(attendance).toContain("Mark attendance");
    expect(attendance).not.toContain("Mark all present");
  });
  it("keeps a non-technical view grant separate from access to the technical register", () => {
    state.db.employees[0].name = "Technical fixture";
    state.db.employees[1].name = "Nontechnical fixture";
    state.db.employees[1].employeeType = "Non-Technical";
    state.role = "Employee";
    state.trackingMetricIds = [];
    state.trackingViewMetricIds = ["non-technical-employees"];
    const html = renderToStaticMarkup(createElement(EmployeesPage, { projectId: site, companyId: "company-demo" }));
    expect(html).toContain("Nontechnical fixture");
    expect(html).not.toContain("Technical fixture");
    expect(html).not.toContain("Add technical employee");
    expect(html).not.toContain("Add non-technical employee");
  });
  it("preserves old employee classification, saves both types on one day and retains a saved zero labour count", () => {
    const r = repo(),
      employee = r.getSnapshot().employees[0];
    expect(employeeTypeOf(employee)).toBe("Technical");
    expect(() =>
      r.save("employees", { ...employee, employeeType: "Non-Technical" }),
    ).toThrow("cannot change");
    r.save("employees", {
      ...employee,
      id: "nontech-new",
      name: "New nontechnical employee",
      employeeType: "Non-Technical",
    });
    const entries = r
      .getSnapshot()
      .employees.filter((e) => e.projectId === site)
      .map((e) => ({
        employeeId: e.id,
        status: "Present" as const,
        notes: "",
      }));
    r.saveAttendance(site, today(), entries);
    expect(
      r.getSnapshot().attendance.filter((a) => a.date === today()),
    ).toHaveLength(entries.length);
    const labour = r.getSnapshot().labour.find((row) => row.date === today())!;
    r.save("labour", { ...labour, count: 0 });
    expect(
      r.getSnapshot().labour.find((row) => row.id === labour.id)?.count,
    ).toBe(0);
    r.setAccessProvider(() => ({ role: "Employee", projectIds: [site] }));
    expect(() =>
      r.save("employees", { ...employee, id: "forbidden" }),
    ).toThrow();
  });
  it("isolates each material screen and keeps the appropriate quantity unit", () => {
    const base = state.db.transactions[0];
    state.db.transactions = [
      "Steel",
      "Cement",
      "Fine Aggregate",
      "Coarse Aggregate",
    ].map((material, i) => ({
      ...base,
      id: `material-${i}`,
      material: material as typeof base.material,
      type: "Received",
      quantity: 10,
      date: today(),
      area: "",
      supplier: `Only ${material}`,
      notes: `Only ${material}`,
    }));
    for (const [material, unit] of [
      ["Steel", "tonnes"],
      ["Cement", "bags"],
      ["Fine Aggregate", "m³"],
      ["Coarse Aggregate", "m³"],
    ] as const) {
      const html = text(
        renderToStaticMarkup(
          createElement(RecordsPage, {
            kind: "transactions",
            projectId: site,
            companyId: "company-demo",
            materialType: material,
          }),
        ),
      );
      expect(html).toContain(`${material}RecordsRecord dated ${material.toLowerCase()} receipts and consumption in ${unit}.`);
      expect(html).toContain(`Received10${unit}`);
      expect(html).not.toContain(`Only ${material}`);
      for (const other of state.db.transactions.filter(
        (row) => row.material !== material,
      ))
        expect(html).not.toContain(other.notes);
    }
  });
  it("filters Daily Expenses without modifying historical receipts", () => {
    const base = state.db.accounts[0];
    state.db.accounts = [
      {
        ...base,
        id: "current",
        date: today(),
        type: "Expense",
        amount: 350,
        description: "Current expense",
      },
      {
        ...base,
        id: "receipt",
        date: today(),
        type: "Receipt",
        amount: 2000,
        description: "Historical receipt",
      },
      {
        ...base,
        id: "older",
        date: shiftDay(today(), -1),
        amount: 100,
        type: "Expense",
        description: "Older expense",
      },
    ];
    const render = () => text(renderToString(createElement(DailyExpensesPage, { projectId: site, companyId: "company-demo" })));
    const current = render();
    expect(current).toContain("Total expenses₹350");
    expect(current).toContain("Current expense");
    expect(current).not.toContain("Older expense");
    expect(current).not.toContain("Historical receipt");
    state.reportingFrom = "";
    state.reportingTo = "";
    state.reportingPreset = "All time";
    const allExpenses = render();
    expect(allExpenses).toContain("Total expenses₹450");
    expect(allExpenses).toContain("Older expense");
    expect(allExpenses).not.toContain("Historical receipt");
    expect(state.db.accounts.find(row => row.id === "receipt")).toMatchObject({ type: "Receipt", amount: 2000 });
    expect(allExpenses).not.toContain("Invalid Date");
  });
  it("keeps retired material history and excludes moved workflows from Site Operations deletion", () => {
    const before = JSON.stringify(state.db),
      settings = siteTrackingWorkspace(state.db, site);
    state.db.trackingWorkspaces = [
      { ...settings, hiddenGroups: ["Site Operations"] },
    ];
    const plan = trackingDeletionPlan(state.db, site, {
      kind: "group",
      id: "Site Operations",
    });
    expect(plan.recordCount).toBe(
      state.db.storeItems.length +
        state.db.storeUsage.length +
        state.db.issues.length,
    );
    expect(
      workspaceTrackingItems(state.db, site).some((i) => i.id === "accounts"),
    ).toBe(true);
    expect(
      workspaceTrackingItems(state.db, site).some((i) => i.id === "work"),
    ).toBe(false);
    expect(
      trackingLayout(state.db, site)
        .groups.flatMap((g) => g.items)
        .some((i) => ["materials", "inventory", "concrete"].includes(i.id)),
    ).toBe(false);
    state.db.trackingWorkspaces = [];
    expect(JSON.stringify(state.db)).toBe(before);
  });
});
